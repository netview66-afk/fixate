"""Checks the OpenVoice wrapper with a stand-in for the model: python3 test_voice_openvoice.py (needs numpy and ffmpeg)."""
import io, wave
import numpy as np
from voice_openvoice import Converter, Session

RATE, HOP = 22050, 256


class Clock:
    t = 100.0
    def __call__(self):
        return self.t


class Stub:
    """Gives back exactly the sound it is given, so where the sound lands shows whether the windows line up."""
    rate, hop = RATE, HOP
    def __init__(self, clock, takes=0.0):
        self.clock, self.takes, self.embedded, self.sources = clock, takes, [], []
    def embed(self, audio):
        self.embedded.append(len(audio))
        return ("profile", len(audio))
    def convert(self, window, src, tgt):
        self.clock.t += self.takes
        self.sources.append(src)
        return window.copy()


def make(takes=0.0):
    clock = Clock()
    c = Converter(engine=Stub(clock, takes), clock=clock)
    c.silence, c.hang, c.max_behind = 0.008, 0.7, 0.6
    return c, clock


def pcm(n, level=0.3, seed=1):
    return (np.random.default_rng(seed).uniform(-level, level, n) * 32767).astype(np.int16)


def feed(c, s, clock, samples, size, in_rate=RATE, out_rate=RATE):
    out = []
    for i in range(0, len(samples), size):
        piece = samples[i:i + size]
        out.append(c.convert(s, piece.tobytes(), in_rate, out_rate))
        clock.t += len(piece) / in_rate
    return np.frombuffer(b"".join(out), np.int16)


# 1. Every block lands exactly where it belongs: the sound comes out unchanged and a fixed time later.
c, clock = make()
s = Session(c, "target")
signal = pcm(RATE * 3)
out = feed(c, s, clock, signal, 700)  # an odd chunk size, as the network gives
delay = (1 + c.right) * HOP
size = c.block * HOP
assert len(out) == (len(signal) // size) * size, (len(out), len(signal))
assert np.array_equal(out[size:], signal[size - delay: len(out) - delay]), "sound is where it should be, no gaps or repeats"

# 2. The live voice is measured from speech only, a few times, then left alone.
c, clock = make()
s = Session(c, "target")
assert s.source == c.base
feed(c, s, clock, pcm(RATE * 10, 0.0005), 1700)  # 10 seconds of quiet
assert s.source == c.base and c.engine.embedded == [], "quiet is not mistaken for a voice"
feed(c, s, clock, pcm(RATE * 4), 1700)
assert s.source != c.base, "measured once there is enough speech"
feed(c, s, clock, pcm(RATE * 30), 1700)
assert len(c.engine.embedded) == 4, c.engine.embedded  # at 1.5, 3, 6 and 10 seconds of speech
assert max(c.engine.embedded) <= 10 * RATE

# 3. A long pause goes silent, and speech returns at once.
c, clock = make()
s = Session(c, "target")
feed(c, s, clock, pcm(RATE), 1700)
quiet = feed(c, s, clock, pcm(RATE * 3, 0.0005), 1700)
assert np.abs(quiet[-RATE:]).max() == 0, "silence stays silent"
back = feed(c, s, clock, pcm(RATE // 2), 1700)
assert np.abs(back).max() > 1000, "speech comes back at once"

# 4. If the machine is slower than real time, work is skipped and the delay stops growing.
c, clock = make(takes=0.25)
s = Session(c, "target")
for _ in range(60):  # everything is already waiting: no idle time between calls
    c.convert(s, pcm(1700).tobytes(), RATE, RATE)
assert s.skipped > 0
assert (clock.t - s.anchor) - s.heard <= 0.6 + 0.25 + 0.001

# 4b. After a skip the old cross-fade tail is dropped, so stale sound is not blended into the next block.
s.tail[:] = 0.5
before = s.skipped
c.convert(s, pcm(1700).tobytes(), RATE, RATE)
assert s.skipped > before and not s.tail.any()

# 5. A mute (a long pause in sending) is not mistaken for being behind.
c, clock = make(takes=0.01)
s = Session(c, "target")
feed(c, s, clock, pcm(RATE), 1700)
clock.t += 30
feed(c, s, clock, pcm(RATE), 1700)
assert s.skipped == 0

# 6. The browser's 16 kHz in, the app's 22.05 kHz out.
c, clock = make()
s = Session(c, "target")
out = feed(c, s, clock, pcm(16000 * 4), 1365, in_rate=16000, out_rate=22050)
assert abs(len(out) - 4 * RATE) <= 2 * size + 10, len(out)

# 7. A real sample is decoded by ffmpeg at the model's rate; a short one is refused.
def wav(seconds):
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(44100)
        w.writeframes((0.3 * 32767 * np.sin(2 * np.pi * 200 * np.arange(int(44100 * seconds)) / 44100)).astype(np.int16).tobytes())
    return b.getvalue()

c, clock = make()
s = c.start(wav(3))
assert abs(c.engine.embedded[-1] - 3 * RATE) < 200 and s.target == ("profile", c.engine.embedded[-1])
try:
    c.start(wav(0.5)); raise SystemExit("a short sample was accepted")
except ValueError:
    pass
c.stop(s)
print("ok")
