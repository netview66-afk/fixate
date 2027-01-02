"""Real-time wrapper around Seed-VC (https://github.com/Plachtaa/seed-vc, GPL-3.0) for voice_worker.py.

Follows the live loop in Seed-VC's real-time-gui.py: keep a rolling window of microphone audio, convert
the newest block with some audio before it for context, and cross-fade it onto the previous block.
"""
import hashlib, importlib.util, os, subprocess, sys, types

import numpy as np

ZC = 320  # 20 ms at 16 kHz, the model's frame step


def frames(name, default):
    """A length in seconds from the environment, as a whole number of 20 ms frames (at least one)."""
    return max(1, round(float(os.environ.get(name, default)) * 50))


class Session:
    def __init__(self, converter, reference, name):
        c = converter
        self.reference, self.name = reference, name
        self.window = np.zeros((c.context + c.fade + c.search + c.block + c.right) * ZC, np.float32)
        self.pending = np.zeros(0, np.float32)
        self.tail = np.zeros(c.fade * c.out_zc, np.float32)  # end of the last block, for the cross-fade


class Converter:
    def __init__(self):
        root = os.path.abspath(os.environ.get("SEED_VC_DIR", "/workspace/seed-vc"))
        sys.path.insert(0, root)
        os.chdir(root)  # Seed-VC finds its configs and downloads relative to its own folder
        import torch

        spec = importlib.util.spec_from_file_location("seed_rt", os.path.join(root, "real-time-gui.py"))
        self.seed = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.seed)
        self.seed.device = torch.device("cuda")
        self.model = self.seed.load_models(types.SimpleNamespace(checkpoint_path=None, config_path=None, fp16=True))
        self.torch = torch
        self.configure(self.model[-1]["sampling_rate"])

    def configure(self, model_rate):
        self.rate, self.out_zc = model_rate, model_rate // 50
        self.block, self.right = frames("VOICE_BLOCK_S", 0.26), frames("VOICE_RIGHT_S", 0.02)
        self.context, self.dit_context = frames("VOICE_CONTEXT_S", 2.5), frames("VOICE_DIT_CONTEXT_S", 0.5)
        self.fade, self.search = 2, 1
        self.steps = int(os.environ.get("VOICE_STEPS", 8))
        self.silence = float(os.environ.get("VOICE_SILENCE_RMS", 0.008))

    def start(self, reference_clip_bytes):
        if not reference_clip_bytes:
            raise ValueError("The voice sample could not be read.")
        # The browser records webm or mp4; ffmpeg turns either into plain samples at the model's rate.
        out = subprocess.run(["ffmpeg", "-v", "error", "-protocol_whitelist", "pipe", "-i", "pipe:0", "-t", "10",
                              "-ac", "1", "-ar", str(self.rate), "-f", "f32le", "pipe:1"],
                             input=reference_clip_bytes, capture_output=True, check=True, timeout=30).stdout
        reference = np.frombuffer(out, np.float32).copy()
        if len(reference) < self.rate:
            raise ValueError("The voice sample is shorter than one second.")
        return Session(self, reference, hashlib.sha256(reference_clip_bytes).hexdigest())

    def _infer(self, session):
        with self.torch.no_grad():
            wave = self.seed.custom_infer(
                self.model, session.reference, session.name, self.torch.from_numpy(session.window.copy()).cuda(),
                self.block * ZC, self.context, self.right, self.block + self.fade + self.search,
                self.steps, 0.7, 3.0, (self.context - self.dit_context) / 50)
        return wave.float().cpu().numpy()

    def _block(self, session, new):
        session.window = np.concatenate([session.window[len(new):], new])
        fade, search, size = self.fade * self.out_zc, self.search * self.out_zc, self.block * self.out_zc
        if np.sqrt(np.mean(new ** 2)) < self.silence:  # do not let the model invent sound in a pause
            session.tail[:] = 0
            return np.zeros(size, np.float32)
        wave = self._infer(session)
        # Start where the new audio lines up best with the end of the last block, so joins do not click.
        head = wave[: fade + search]
        match = np.correlate(head, session.tail, "valid")
        energy = np.sqrt(np.convolve(head ** 2, np.ones(fade), "valid") + 1e-8)
        wave = wave[int(np.argmax(match / energy)):].copy()
        ramp = np.sin(0.5 * np.pi * np.linspace(0, 1, fade, dtype=np.float32)) ** 2
        wave[:fade] = wave[:fade] * ramp + session.tail * (1 - ramp)
        session.tail = wave[size: size + fade].copy()
        return wave[:size]

    def convert(self, session, pcm_chunk, in_rate, out_rate):
        audio = np.frombuffer(pcm_chunk, np.int16).astype(np.float32) / 32768
        if in_rate != 16000 and len(audio):
            audio = np.interp(np.arange(0, len(audio), in_rate / 16000), np.arange(len(audio)), audio).astype(np.float32)
        step = self.block * ZC
        # If the GPU falls behind, drop old audio rather than let the delay grow.
        session.pending = np.concatenate([session.pending, audio])[-3 * step:]
        done = []
        while len(session.pending) >= step:
            new, session.pending = session.pending[:step], session.pending[step:]
            done.append(self._block(session, new))
        if not done:
            return b""
        out = np.concatenate(done)
        if out_rate != self.rate:
            out = np.interp(np.arange(0, len(out), self.rate / out_rate), np.arange(len(out)), out)
        return (np.clip(out, -1, 1) * 32767).astype(np.int16).tobytes()

    def stop(self, session):
        session.window = session.pending = session.tail = None
