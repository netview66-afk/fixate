"""Make input/photo.jpg speak input/voice.wav using SadTalker."""
import argparse, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
p = argparse.ArgumentParser()
p.add_argument("--photo", default=ROOT / "input/photo.jpg", type=Path)
p.add_argument("--voice", default=ROOT / "input/voice.wav", type=Path)
p.add_argument("--sadtalker", default=ROOT / "SadTalker", type=Path)
a = p.parse_args()

for f in (a.photo, a.voice, a.sadtalker / "inference.py"):
    if not f.exists():
        sys.exit(f"Missing: {f} (see README.md)")

subprocess.run([sys.executable, "inference.py",
                "--source_image", str(a.photo.resolve()),
                "--driven_audio", str(a.voice.resolve()),
                "--result_dir", str(ROOT / "output"),
                "--still", "--preprocess", "full", "--enhancer", "gfpgan"],
               cwd=a.sadtalker, check=True)
print("Done. Video is in", ROOT / "output")
