"""Checks the chunking and joining with a stand-in for the model: python3 test_voice_rt.py (needs numpy)."""
import numpy as np
from voice_rt import Converter, Session, ZC


class Stub(Converter):
    def __init__(self):
        self.configure(22050)
        self.position = 0

    def _infer(self, s):  # a steady tone, shifted a little on every call, as a real model's output is
        n = (self.block + self.fade + self.search) * self.out_zc
        start = self.position + (self.position // 1000) % 7
        self.position += self.block * self.out_zc
        return (0.5 * np.sin(2 * np.pi * 220 * (np.arange(n) + start) / self.rate)).astype(np.float32)


c = Stub()
s = Session(c, np.zeros(22050, np.float32), "x")
chunk = (np.random.default_rng(1).uniform(-0.3, 0.3, 1365) * 32767).astype(np.int16).tobytes()
out = b"".join(c.convert(s, chunk, 16000, 22050) for _ in range(60))
wave = np.frombuffer(out, np.int16) / 32767
blocks = 60 * 1365 // (c.block * ZC)
assert len(wave) == blocks * c.block * c.out_zc, "one block out for each block in"
assert np.abs(np.diff(wave[c.block * c.out_zc:])).max() < 0.05, "no clicks at the joins"
assert c.convert(s, bytes(1365 * 2 * 8), 16000, 22050)[-2000:] == bytes(2000), "silence stays silent"
assert len(c.convert(s, chunk * 40, 16000, 22050)) <= 3 * c.block * c.out_zc * 2, "old audio is dropped when behind"
print("ok")
