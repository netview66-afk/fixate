"""Checks the MeanVC2 wrapper with a stand-in for the model: python3 test_voice_meanvc.py (needs numpy and ffmpeg)."""
import io, subprocess, wave
import numpy as np
from voice_meanvc import Converter, Resampler, Session, RATE


class Clock:
    t = 100.0
    def __call__(self):
        return self.t


class Runner:
    """Returns the same amount of sound it was given, a steady tone, after a start-up wait like the real one."""
    def __init__(self, clock, takes=0.0, wait=2):
        self.clock, self.takes, self.wait, self.calls, self.n = clock, takes, wait, 0, 0
    def _init_cache(self):
        self.resets = getattr(self, "resets", 0) + 1
    def process_chunk(self, audio):
        self.clock.t += self.takes
        self.calls += 1
        if self.calls <= self.wait:
            return None
        out = 0.5 * np.sin(2 * np.pi * 220 * (self.n + np.arange(len(audio))) / RATE).astype(np.float32)
        self.n += len(audio)
        return out


def make(takes=0.0, wait=2):
    clock = Clock()
    c = Converter(runner=Runner(clock, takes, wait), clock=clock)
    c.silence, c.hang, c.max_behind = 0.008, 0.7, 0.6
    return c, clock


def pcm(seconds, level=0.3, seed=1):
    x = np.random.default_rng(seed).uniform(-level, level, int(seconds * RATE))
    return (x * 32767).astype(np.int16).tobytes()


def feed(c, s, clock, chunk, n, out_rate=22050, send_every=None, in_rate=16000):
    """Send n chunks, one per chunk length of real time, returning the sound that came back."""
    out = []
    for _ in range(n):
        out.append(c.convert(s, chunk, in_rate, out_rate))
        clock.t += (len(chunk) / 2 / in_rate) if send_every is None else send_every
    return b"".join(out)


# 1. Sound comes out in the right amount, at the rate asked for, after the start-up wait.
c, clock = make()
s = Session(np.zeros(RATE, np.float32))
chunk = pcm(0.085)  # what the browser sends: about 85 ms
out = np.frombuffer(feed(c, s, clock, chunk, 40), np.int16)
expected = (40 - 2) * len(chunk) // 2 * 22050 / RATE
assert abs(len(out) - expected) <= 3, (len(out), expected)
assert s.skipped == 0

# 2. Chunk joins do not click, whatever the chunk sizes.
rng = np.random.default_rng(3)
tone = (0.5 * np.sin(2 * np.pi * 300 * np.arange(RATE * 2) / RATE)).astype(np.float32)
whole = Resampler(RATE, 22050)(tone)
r, parts, i = Resampler(RATE, 22050), [], 0
while i < len(tone):
    j = i + int(rng.integers(50, 3000)); parts.append(r(tone[i:j])); i = j
pieced = np.concatenate(parts)
assert abs(len(pieced) - len(whole)) <= 1 and np.abs(pieced[:len(whole)][:len(pieced)] - whole[:len(pieced)]).max() < 1e-5, "same result in pieces"
assert np.abs(np.diff(pieced)).max() < 0.1, "no steps at the joins"

# 3. A long pause goes silent, and speech returns at once.
c, clock = make(wait=0)
s = Session(np.zeros(RATE, np.float32))
feed(c, s, clock, chunk, 12)
quiet = np.frombuffer(feed(c, s, clock, pcm(0.085, 0.0005), 30), np.int16)
assert np.abs(quiet[-4000:]).max() == 0, "silence stays silent"
assert np.abs(quiet[:300]).max() > 0, "the end of a word is kept"
back = np.frombuffer(feed(c, s, clock, chunk, 3), np.int16)
assert np.abs(back).max() > 1000, "speech comes back at once"

# 4. If the machine is slower than real time, old audio is skipped and the delay stops growing.
c, clock = make(takes=0.25, wait=0)  # 250 ms to convert each 85 ms
s = Session(np.zeros(RATE, np.float32))
# everything is already waiting, as it would be on the socket: no idle time between calls
for _ in range(60):
    c.convert(s, chunk, 16000, 22050)
assert s.skipped > 0, "skips when behind"
assert (clock.t - s.anchor) - s.heard <= 0.6 + 0.25 + 0.001, "never far behind"

# 5. A mute (a long pause in sending) is not mistaken for being behind.
c, clock = make(takes=0.01, wait=0)
s = Session(np.zeros(RATE, np.float32))
feed(c, s, clock, chunk, 20)
clock.t += 30  # muted for 30 seconds, nothing sent
feed(c, s, clock, chunk, 20)
assert s.skipped == 0

# 6. A real sample is decoded by ffmpeg, a short one is refused, and the new voice is passed to the model.
def wav(seconds):
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(44100)
        w.writeframes((0.3 * 32767 * np.sin(2 * np.pi * 200 * np.arange(int(44100 * seconds)) / 44100)).astype(np.int16).tobytes())
    return b.getvalue()

class Voice(Converter):
    def _use_speaker(self, reference):
        self.heard_reference = reference
        self.runner._init_cache()

c, clock = make()
c.__class__ = Voice
s = c.start(wav(3))
assert abs(len(c.heard_reference) - 3 * RATE) < 200 and c.heard_reference.dtype == np.float32
try:
    c.start(wav(0.5)); raise SystemExit("a short sample was accepted")
except ValueError:
    pass
c.stop(s)
print("ok")
