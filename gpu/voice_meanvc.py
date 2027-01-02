"""Real-time wrapper around MeanVC2 (https://github.com/ASLP-lab/MeanVC2, Apache-2.0) for voice_worker.py.

MeanVC2 has a streaming class of its own, VCRunner in runtime/run_rt.py: give it 16 kHz audio of any
length and it returns whatever converted audio is ready, keeping its own state between calls. This file
loads it once, gives each session the speaker's own sample, and does what the worker needs around it:
sample rates, silence, and not letting the delay grow if the machine falls behind.

Pick it with VOICE_ENGINE=meanvc2. Settings:
  MEANVC2_DIR           where MeanVC2 is cloned (default /workspace/MeanVC2)
  VOICE_MEANVC_MODEL    120ms (better quality, default) or 40ms (less delay)
  VOICE_DEVICE          cpu (default) or cuda
  VOICE_SILENCE_RMS     input level counted as speech (0.008)
  VOICE_HANG_S          keep the output this long after speech stops (0.7)
  VOICE_MAX_BEHIND_S    skip audio rather than be later than this (0.6)
"""
import os, subprocess, sys, tempfile, time

import numpy as np

RATE = 16000  # MeanVC2 takes and returns 16 kHz


def number(name, default):
    return float(os.environ.get(name, default))


class Resampler:
    """Linear resampling that carries on exactly where the last call stopped, so chunk joins do not click."""

    def __init__(self, rate_in, rate_out):
        self.ratio, self.buf, self.pos = rate_in / rate_out, np.zeros(0, np.float32), 0.0

    def __call__(self, x):
        if self.ratio == 1:
            return x
        buf = np.concatenate([self.buf, x])
        n = max(0, int(np.floor((len(buf) - 1 - self.pos) / self.ratio)) + 1)
        out = np.interp(self.pos + self.ratio * np.arange(n), np.arange(len(buf)), buf).astype(np.float32)
        self.pos += self.ratio * n
        drop = int(self.pos)
        self.buf, self.pos = buf[drop:], self.pos - drop
        return out


class Session:
    def __init__(self, reference):
        self.reference = reference
        self.heard = 0.0        # seconds of microphone audio taken in so far
        self.anchor = None      # clock reading that matches heard == 0, to tell when we are behind
        self.last_end = None    # clock reading when the previous call finished
        self.voiced_until = 0.0  # microphone time up to which the output is kept
        self.skipped = 0
        self.rates = {}         # one resampler per direction, made on first use


class Converter:
    def __init__(self, runner=None, clock=time.monotonic):
        self.clock, self.runner = clock, runner
        self.silence, self.hang = number("VOICE_SILENCE_RMS", 0.008), number("VOICE_HANG_S", 0.7)
        self.max_behind = number("VOICE_MAX_BEHIND_S", 0.6)
        if runner is None:
            self._load()

    # ---- loading ----

    def _load(self):
        root = os.path.abspath(os.environ.get("MEANVC2_DIR", "/workspace/MeanVC2"))
        self.model = os.environ.get("VOICE_MEANVC_MODEL", "120ms")
        if self.model not in ("120ms", "40ms"):
            raise ValueError("VOICE_MEANVC_MODEL must be 120ms or 40ms")
        self.device = os.environ.get("VOICE_DEVICE", "cpu")
        sys.path.insert(0, os.path.join(root, "runtime"))  # run_rt.py imports its own `src` package from there
        import torch
        import run_rt

        self.torch, self.mod = torch, run_rt
        # The runner needs a speaker to start, so load everything now with a stand-in voice and swap in
        # the real one per session. If that fails, the first session loads it (and shows the real error).
        t = np.arange(RATE * 3) / RATE
        voice = (0.1 * sum(np.sin(2 * np.pi * 120 * k * t) / k for k in range(1, 8))
                 + 0.01 * np.random.default_rng(0).standard_normal(len(t))).astype(np.float32)
        try:
            self.runner = self._build(voice)
            print(f"MeanVC2 {self.model} loaded on {self.device}.", flush=True)
        except Exception as err:
            print(f"MeanVC2 will load when the first session starts ({err!r}).", flush=True)

    def _build(self, reference):
        import soundfile

        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "reference.wav")
            soundfile.write(path, reference, RATE)
            return self.mod.VCRunner(target_wav=path, device=self.device, model=self.model)

    def _use_speaker(self, reference):
        """What VCRunner does for its target voice at start-up, repeated for a new voice."""
        r = self.runner
        with self.torch.no_grad():
            r.vc_spk_emb = self.mod.extract_embedding(r.spk_model, reference, device=r.device)
            r.vc_gtm_kv = r.vc.gtm(r.vc_spk_emb)
        r._init_cache()

    # ---- the worker's three calls ----

    def start(self, reference_clip_bytes):
        if not reference_clip_bytes:
            raise ValueError("The voice sample could not be read.")
        # The browser records webm or mp4; ffmpeg turns either into plain samples at 16 kHz.
        out = subprocess.run(["ffmpeg", "-v", "error", "-protocol_whitelist", "pipe", "-i", "pipe:0", "-t", "10",
                              "-ac", "1", "-ar", str(RATE), "-f", "f32le", "pipe:1"],
                             input=reference_clip_bytes, capture_output=True, check=True, timeout=30).stdout
        reference = np.frombuffer(out, np.float32).copy()
        if len(reference) < RATE:
            raise ValueError("The voice sample is shorter than one second.")
        if self.runner is None:
            self.runner = self._build(reference)
        self._use_speaker(reference)
        return Session(reference)

    def _rate(self, s, name, rate_in, rate_out):
        if name not in s.rates:
            s.rates[name] = Resampler(rate_in, rate_out)
        return s.rates[name]

    def convert(self, s, pcm_chunk, in_rate, out_rate):
        audio = np.frombuffer(pcm_chunk, np.int16).astype(np.float32) / 32768
        audio = self._rate(s, "in", in_rate, RATE)(audio)
        if not len(audio):
            return b""
        now = self.clock()
        s.heard += len(audio) / RATE
        # The sender sends in real time, so if we are later than the audio is long, we are behind.
        # A long idle gap means the sender paused (muted), not that we are behind, so start counting again.
        if s.anchor is None or now - s.last_end > 0.5:
            s.anchor = now - s.heard
        if np.sqrt(np.mean(audio ** 2)) >= self.silence:
            s.voiced_until = s.heard + self.hang
        if (now - s.anchor) - s.heard > self.max_behind:  # skip this piece rather than let the delay grow
            s.skipped += 1
            s.last_end = self.clock()
            return b""
        out = self.runner.process_chunk(audio)
        s.last_end = self.clock()
        if out is None or not len(out):
            return b""
        out = np.asarray(out, np.float32)
        if s.heard > s.voiced_until:  # do not let the model make sound in a long pause
            out = np.zeros_like(out)
        out = self._rate(s, "out", RATE, out_rate)(out)
        return (np.clip(out, -1, 1) * 32767).astype(np.int16).tobytes()

    def stop(self, s):
        s.reference = None
        if self.runner is not None:
            self.runner._init_cache()
