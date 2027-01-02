"""Hear and time one voice engine on your own recordings, the way the live worker uses it.

Run it once per engine, each in that engine's own environment, with the same two files:
  VOICE_ENGINE=seedvc    python ab_test.py my-voice-sample.wav what-i-say.wav out-seedvc.wav
  VOICE_ENGINE=meanvc2   python ab_test.py my-voice-sample.wav what-i-say.wav out-meanvc2.wav
  VOICE_ENGINE=openvoice python ab_test.py my-voice-sample.wav what-i-say.wav out-openvoice.wav
(use the same environment variables as start-voice.sh sets for that engine, e.g. MEANVC2_DIR or OPENVOICE_DIR.)
arguments: voice sample (the voice to copy), speech to convert, output wav. Any format ffmpeg reads.

It sends the speech in 40 ms pieces at real speed, like the browser does, so the numbers are what a call would see:
  first sound   seconds from the first piece sent until the first converted sound came back
  slowest piece the longest time one piece took to convert
  behind        how far behind real time it ended (near 0 is good; growing means it cannot keep up)
Listen to the three outputs side by side to judge likeness and way of speaking.
"""
import os, subprocess, sys, time, wave

import numpy as np

RATE_IN, RATE_OUT, PIECE_MS = 16000, 22050, 40


def read(path, rate):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(rate), "-f", "s16le", "pipe:1"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.int16)


def main(sample, speech, out_path):
    engine = os.environ.get("VOICE_ENGINE", "seedvc").lower()
    if engine == "meanvc2":
        from voice_meanvc import Converter
    elif engine == "openvoice":
        from voice_openvoice import Converter
    elif engine == "seedvc":
        from voice_rt import Converter
    else:
        raise SystemExit("VOICE_ENGINE must be seedvc, meanvc2 or openvoice")
    converter = Converter()
    session = converter.start(open(sample, "rb").read())
    audio, size = read(speech, RATE_IN), RATE_IN * PIECE_MS // 1000
    out, first, slowest, begin = [], None, 0.0, time.monotonic()
    for i in range(0, len(audio), size):
        due = begin + i / RATE_IN  # send in real time
        time.sleep(max(0, due - time.monotonic()))
        t = time.monotonic()
        got = converter.convert(session, audio[i:i + size].tobytes(), RATE_IN, RATE_OUT)
        slowest = max(slowest, time.monotonic() - t)
        if got and first is None:
            first = time.monotonic() - begin
        out.append(got)
    behind = max(0.0, time.monotonic() - begin - len(audio) / RATE_IN)
    converter.stop(session)
    with wave.open(out_path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE_OUT)
        w.writeframes(b"".join(out))
    print(f"{engine}: first sound {first if first is None else round(first, 2)} s, slowest piece {slowest * 1000:.0f} ms, "
          f"behind at the end {behind:.2f} s. Wrote {out_path}")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
