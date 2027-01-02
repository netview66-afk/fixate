"""frame() sizes, centring and stamp, with the model and web parts stubbed out. Run: python3 test_persona_frame.py"""
import io, os, sys, types
os.environ["WORKER_SECRET"] = "x" * 24
w = types.ModuleType("worker"); w.SECRET, w.check, w.report_failed = b"x", None, None
sys.modules["worker"] = w
for name in ("aiohttp",):
    m = types.ModuleType(name); m.web = types.SimpleNamespace(); m.WSMsgType = None; sys.modules[name] = m
import numpy as np
from PIL import Image
import persona_worker as p

face = np.zeros((512, 512, 3), np.uint8); face[:] = (200, 160, 120); face[200:300, 200:300] = (20, 20, 20)
for h, (W, H) in ((720, (1280, 720)), (480, (852, 480))):
    jpg = Image.open(io.BytesIO(p.frame(face, h))).convert("RGB")
    assert jpg.size == (W, H), jpg.size
    assert abs(np.array(jpg)[H // 2, W // 2].mean() - 20) < 25, "face centred"
    assert np.array(jpg)[H // 2, 5].mean() > 100, "side is the background colour"
    size = max(20, round(h / 24)); y = h - round(size * 2.6)
    assert np.array(jpg)[y + 4:y + 12, size + 3:size + 12].mean() < 60, "black label box"
    assert np.array(jpg)[y:y + round(size * 1.6), size:size * 6].max() > 200, "white label text"
print("ok")
