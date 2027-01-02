"""Real-time wrapper around OpenVoice V2's tone color converter (https://github.com/myshell-ai/OpenVoice, MIT)
for voice_worker.py. Pick it with VOICE_ENGINE=openvoice.

OpenVoice converts a finished recording, so this keeps a rolling window of the microphone, converts the whole
window each time, and keeps only the newest block, with a short look-ahead so the block has sound after it, and a
cross-fade onto the block before. The converter is all convolutions, so a few tenths of a second of earlier sound is
enough context.

OpenVoice needs a voice profile for the voice it is converting FROM as well as the one it is converting TO. The
target is your recorded sample. For the live voice it starts with a general English profile, and replaces it with
one measured from your own microphone once enough speech has been heard (it keeps improving for about ten seconds
of speech, then stays put).

Settings:
  OPENVOICE_DIR       where OpenVoice is cloned (default /workspace/OpenVoice)
  OPENVOICE_CKPT      folder holding converter/ and base_speakers/ses/ (default /workspace/openvoice-ckpt)
  VOICE_DEVICE        cuda or cpu (default: cuda when there is one)
  VOICE_OV_TAU        how much of the original voice's detail is kept, 0 to 1 (0.3)
  VOICE_OV_BLOCK_S    seconds converted per step (0.1; the minimum delay grows with it)
  VOICE_OV_CONTEXT_S  earlier sound given to each step (0.3)
  VOICE_OV_RIGHT_S    look-ahead after the block (0.045)
  VOICE_SILENCE_RMS, VOICE_HANG_S, VOICE_MAX_BEHIND_S   as for the other engines
"""
import os, subprocess, sys, time

import numpy as np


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


class Engine:
    """The part that needs PyTorch and OpenVoice's files. Tests replace it with a stand-in."""

    def __init__(self, root, ckpt, device, tau):
        sys.path.insert(0, root)
        import torch
        # Only the model files are imported, not openvoice.api, which pulls in the text-to-speech packages.
        from openvoice import utils
        from openvoice.models import SynthesizerTrn

        self.torch, self.tau = torch, tau
        self.device = device or ("cuda" if torch.cuda.is_available() else "cpu")
        hps = utils.get_hparams_from_file(os.path.join(ckpt, "converter", "config.json"))
        self.hps = hps
        self.rate, self.hop = hps.data.sampling_rate, hps.data.hop_length
        self.model = SynthesizerTrn(len(getattr(hps, "symbols", [])), hps.data.filter_length // 2 + 1,
                                    n_speakers=hps.data.n_speakers, **hps.model).to(self.device)
        self.model.eval()
        weights = torch.load(os.path.join(ckpt, "converter", "checkpoint.pth"), map_location=self.device, weights_only=True)
        missing, unexpected = self.model.load_state_dict(weights["model"], strict=False)
        print("OpenVoice converter loaded; missing/unexpected keys:", missing, unexpected, flush=True)
        self.window = torch.hann_window(hps.data.win_length).to(self.device)

    def spectrogram(self, y):
        """OpenVoice's own spectrogram (mel_processing.spectrogram_torch), without the deprecated torch option."""
        torch, d = self.torch, self.hps.data
        pad = int((d.filter_length - d.hop_length) / 2)
        y = torch.nn.functional.pad(y.unsqueeze(1), (pad, pad), mode="reflect").squeeze(1)
        spec = torch.view_as_real(torch.stft(y, d.filter_length, hop_length=d.hop_length, win_length=d.win_length,
                                             window=self.window, center=False, pad_mode="reflect", normalized=False,
                                             onesided=True, return_complex=True))
        return torch.sqrt(spec.pow(2).sum(-1) + 1e-6)

    def embed(self, audio):
        """A voice profile from sound at the model's rate (what OpenVoice's extract_se does for a file)."""
        with self.torch.no_grad():
            y = self.torch.from_numpy(np.ascontiguousarray(audio, np.float32)).to(self.device).unsqueeze(0)
            return self.model.ref_enc(self.spectrogram(y).transpose(1, 2)).unsqueeze(-1)

    def base_profile(self, ckpt, name):
        return self.torch.load(os.path.join(ckpt, "base_speakers", "ses", name + ".pth"), map_location=self.device)

    def convert(self, window, src, tgt):
        """OpenVoice's ToneColorConverter.convert, on sound in memory, without the watermark step."""
        with self.torch.no_grad():
            y = self.torch.from_numpy(np.ascontiguousarray(window, np.float32)).to(self.device).unsqueeze(0)
            spec = self.spectrogram(y)
            lengths = self.torch.LongTensor([spec.size(-1)]).to(self.device)
            out = self.model.voice_conversion(spec, lengths, sid_src=src, sid_tgt=tgt, tau=self.tau)[0][0, 0]
            return out.float().cpu().numpy()


class Session:
    def __init__(self, converter, target):
        c = converter
        self.target, self.source = target, c.base
        self.window = np.zeros(c.total * c.hop, np.float32)  # the newest sound, ending now
        self.pending = np.zeros(0, np.float32)
        self.tail = np.zeros(c.hop, np.float32)              # end of the last block, for the cross-fade
        self.heard, self.anchor, self.last_end = 0.0, None, None
        self.voiced_until, self.skipped = 0.0, 0
        self.voiced, self.voiced_len, self.learn_at = [], 0, 1.5  # speech kept to measure the live voice
        self.rates = {}


class Converter:
    def __init__(self, engine=None, clock=time.monotonic):
        self.clock = clock
        self.silence, self.hang = number("VOICE_SILENCE_RMS", 0.008), number("VOICE_HANG_S", 0.7)
        self.max_behind = number("VOICE_MAX_BEHIND_S", 0.6)
        self.ckpt = os.environ.get("OPENVOICE_CKPT", "/workspace/openvoice-ckpt")
        if engine is None:
            engine = Engine(os.path.abspath(os.environ.get("OPENVOICE_DIR", "/workspace/OpenVoice")), self.ckpt,
                            os.environ.get("VOICE_DEVICE"), number("VOICE_OV_TAU", 0.3))
        self.engine = engine
        self.rate, self.hop = engine.rate, engine.hop
        frames = lambda name, default, least: max(least, round(number(name, default) * self.rate / self.hop))
        self.block, self.context = frames("VOICE_OV_BLOCK_S", 0.1, 1), frames("VOICE_OV_CONTEXT_S", 0.3, 1)
        self.right = frames("VOICE_OV_RIGHT_S", 0.045, 0)
        self.total = self.context + self.block + 1 + self.right  # window length in frames; 1 frame is the cross-fade
        # The delay this adds, apart from the converter's own working time.
        self.delay_s = (1 + self.right + self.block) * self.hop / self.rate
        if hasattr(engine, "base_profile"):
            self.base = engine.base_profile(self.ckpt, os.environ.get("VOICE_OV_BASE_SE", "en-default"))
            engine.convert(np.zeros(self.total * self.hop, np.float32), self.base, self.base)  # warm up
            print(f"OpenVoice ready. Minimum delay about {self.delay_s * 1000:.0f} ms.", flush=True)
        else:
            self.base = "base"

    def start(self, reference_clip_bytes):
        if not reference_clip_bytes:
            raise ValueError("The voice sample could not be read.")
        out = subprocess.run(["ffmpeg", "-v", "error", "-protocol_whitelist", "pipe", "-i", "pipe:0", "-t", "10",
                              "-ac", "1", "-ar", str(self.rate), "-f", "f32le", "pipe:1"],
                             input=reference_clip_bytes, capture_output=True, check=True, timeout=30).stdout
        reference = np.frombuffer(out, np.float32).copy()
        if len(reference) < self.rate:
            raise ValueError("The voice sample is shorter than one second.")
        return Session(self, self.engine.embed(reference))

    def _rate(self, s, name, rate_in, rate_out):
        if name not in s.rates:
            s.rates[name] = Resampler(rate_in, rate_out)
        return s.rates[name]

    def _learn(self, s, audio):
        """Measure the live voice from its own speech: at 1.5, 3, 6 and 10 seconds of speech, then stop."""
        if s.learn_at is None:
            return
        s.voiced.append(audio)
        s.voiced_len += len(audio)
        if s.voiced_len / self.rate >= s.learn_at:
            sound = np.concatenate(s.voiced)[-10 * self.rate:]
            s.source = self.engine.embed(sound)
            s.learn_at = None if s.learn_at >= 10 else min(10, s.learn_at * 2)
            if s.learn_at is None:
                s.voiced = []

    def _block(self, s):
        hop, fade, size = self.hop, self.hop, self.block * self.hop
        wave = np.asarray(self.engine.convert(s.window, s.source, s.target), np.float32)
        wave = np.pad(wave, (0, max(0, len(s.window) - len(wave))))
        piece = wave[self.context * hop: self.context * hop + size + fade]
        ramp = np.sin(0.5 * np.pi * np.linspace(0, 1, fade, dtype=np.float32)) ** 2
        out = piece[:size].copy()
        out[:fade] = out[:fade] * ramp + s.tail * (1 - ramp)
        s.tail = piece[size:].copy()
        return out

    def convert(self, s, pcm_chunk, in_rate, out_rate):
        audio = np.frombuffer(pcm_chunk, np.int16).astype(np.float32) / 32768
        audio = self._rate(s, "in", in_rate, self.rate)(audio)
        if not len(audio):
            return b""
        now = self.clock()
        s.heard += len(audio) / self.rate
        # The sender sends in real time, so being later than the audio is long means being behind. A long idle
        # gap means the sender paused (muted), so start counting again.
        if s.anchor is None or now - s.last_end > 0.5:
            s.anchor = now - s.heard
        if np.sqrt(np.mean(audio ** 2)) >= self.silence:
            s.voiced_until = s.heard + self.hang
            self._learn(s, audio)
        behind = (now - s.anchor) - s.heard > self.max_behind
        s.pending = np.concatenate([s.pending, audio])
        size, done = self.block * self.hop, []
        while len(s.pending) >= size:
            new, s.pending = s.pending[:size], s.pending[size:]
            s.window = np.concatenate([s.window[size:], new])
            if behind:  # keep the window moving, but skip the work rather than let the delay grow
                s.skipped += 1
                s.tail[:] = 0
                continue
            done.append(self._block(s))
        s.last_end = self.clock()
        if not done:
            return b""
        out = np.concatenate(done)
        if s.heard > s.voiced_until:  # do not let the model make sound in a long pause
            out = np.zeros_like(out)
        out = self._rate(s, "out", self.rate, out_rate)(out)
        return np.clip(np.round(out * 32768), -32768, 32767).astype(np.int16).tobytes()

    def stop(self, s):
        s.window = s.pending = s.tail = None
        s.voiced = []
