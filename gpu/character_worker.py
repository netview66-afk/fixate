"""Character mode: a drawn character copies the face in the camera, using LivePortrait. Not yet tested on a real GPU.

LivePortrait ships with InsightFace face models, which are non-commercial only. They are never loaded here:
OpenCV's YuNet (MIT) finds faces. Do not download the insightface folder.

  git clone https://github.com/KwaiVGI/LivePortrait && cd LivePortrait && git checkout 9b294b3
  pip install -r requirements.txt aiohttp
  huggingface-cli download KwaiVGI/LivePortrait --local-dir pretrained_weights --exclude "insightface/*" "liveportrait_animals/*" "docs/*"
  wget https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx
  cp /path/to/worker.py /path/to/character_worker.py . && WORKER_SECRET=... python character_worker.py   (port 8004)
"""
import asyncio, base64, hashlib, hmac, io, os
from types import SimpleNamespace

import cv2, numpy as np, torch
from aiohttp import web, WSMsgType
from PIL import Image
from worker import SECRET, check, report_failed

class YuNetFaces:
    """Stands in for LivePortrait's InsightFace wrapper, returning five points per face."""
    centred = False  # set while reading a character: many cartoon faces are not detected
    def __init__(self, **_):
        self.net = cv2.FaceDetectorYN.create("face_detection_yunet_2023mar.onnx", "", (320, 320), 0.7)
    def prepare(self, **_): pass
    def warmup(self): pass
    def get(self, img_bgr, **_):
        h, w = img_bgr.shape[:2]
        self.net.setInputSize((w, h))
        found = self.net.detect(img_bgr)[1]
        points = [] if found is None else [f[4:14].reshape(5, 2).astype("float32") for f in found]
        if not points and YuNetFaces.centred:  # assume the face fills the middle of the picture
            points = [np.float32([[.36, .42], [.64, .42], [.5, .56], [.4, .68], [.6, .68]]) * [w, h]]
        return [SimpleNamespace(landmark_2d_106=p.astype("float32")) for p in points]

import src.utils.cropper as cropper_module
cropper_module.FaceAnalysisDIY = YuNetFaces
from src.config.crop_config import CropConfig
from src.config.inference_config import InferenceConfig
from src.live_portrait_pipeline import LivePortraitPipeline
from src.utils.camera import get_rotation_matrix
from src.utils.crop import paste_back, prepare_paste_back

pipeline = LivePortraitPipeline(inference_cfg=InferenceConfig(), crop_cfg=CropConfig())
model, cropper, crop_cfg = pipeline.live_portrait_wrapper, pipeline.cropper, pipeline.cropper.crop_cfg
lock = asyncio.Lock()

def motion(crop):
    info = model.get_kp_info(model.prepare_source(crop))
    return info, get_rotation_matrix(info["pitch"], info["yaw"], info["roll"])

def character(hello):
    """The picture must carry the app's signature, so only checked characters are used."""
    photo = str(hello.get("photo", ""))
    good = hmac.new(SECRET, f"character.{hashlib.sha256(photo.encode()).hexdigest()}".encode(), hashlib.sha256).hexdigest()
    # "portrait" signs a real photo (Styles Plus); its frames are labelled.
    real = hmac.new(SECRET, f"portrait.{hashlib.sha256(photo.encode()).hexdigest()}".encode(), hashlib.sha256).hexdigest()
    sig = str(hello.get("sig", ""))
    is_real = hmac.compare_digest(sig, real)
    if not is_real and not hmac.compare_digest(sig, good):
        return None
    image = Image.open(io.BytesIO(base64.b64decode(photo.split(",", 1)[1]))).convert("RGB")
    image.thumbnail((720, 720))
    rgb = np.array(image)
    YuNetFaces.centred = True
    try:
        crop = cropper.crop_source_image(rgb, crop_cfg)
    finally:
        YuNetFaces.centred = False
    source = model.prepare_source(crop["img_crop_256x256"])
    info, rotation = motion(crop["img_crop_256x256"])
    return SimpleNamespace(real=is_real, rgb=rgb, to_picture=crop["M_c2o"], info=info, rotation=rotation, first=None,
        feature=model.extract_feature_3d(source), points=model.transform_keypoint(info),
        mask=prepare_paste_back(model.inference_cfg.mask_crop, crop["M_c2o"], dsize=(rgb.shape[1], rgb.shape[0])))

@torch.no_grad()
def animate(c, jpeg):
    frame = np.array(Image.open(io.BytesIO(jpeg)).convert("RGB"))
    seen = cropper.crop_source_image(frame, crop_cfg)
    picture = c.rgb
    if seen is not None:  # no face in the camera: the character rests
        info, rotation = motion(seen["img_crop_256x256"])
        c.first = c.first or (info, rotation)
        start, start_rotation = c.first
        turned = (rotation @ start_rotation.permute(0, 2, 1)) @ c.rotation
        expression = c.info["exp"] + (info["exp"] - start["exp"])
        scale = c.info["scale"] * (info["scale"] / start["scale"])
        shift = c.info["t"] + (info["t"] - start["t"])
        shift[..., 2] = 0
        target = scale * (c.info["kp"] @ turned + expression) + shift
        out = model.warp_decode(c.feature, c.points, model.stitching(c.points, target))
        picture = paste_back(model.parse_output(out["out"])[0], c.to_picture, c.rgb, c.mask)
    # Centre the character in a frame the size of the camera's, so it is never stretched.
    h, w = frame.shape[:2]
    k = min(w / picture.shape[1], h / picture.shape[0])
    small = cv2.resize(picture, (int(picture.shape[1] * k), int(picture.shape[0] * k)))
    canvas = np.empty_like(frame)
    canvas[:] = c.rgb[2, 2]  # the character's own background colour
    x, y = (w - small.shape[1]) // 2, (h - small.shape[0]) // 2
    canvas[y:y + small.shape[0], x:x + small.shape[1]] = small
    if c.real:
        size = h / 600
        cv2.rectangle(canvas, (16, h - int(56 * size) - 8), (16 + int(150 * size), h - 16), (0, 0, 0), -1)
        cv2.putText(canvas, "AI-edited", (26, h - 24), cv2.FONT_HERSHEY_SIMPLEX, size, (255, 255, 255), 2, cv2.LINE_AA)
    buffer = io.BytesIO()
    Image.fromarray(canvas).save(buffer, "JPEG", quality=85)
    return buffer.getvalue()

async def socket(request):
    ws = web.WebSocketResponse(max_msg_size=8 * 1024 * 1024)
    await ws.prepare(request)
    hello = await ws.receive_json(timeout=10)
    seconds = check(str(hello.get("token", "")), "character")
    if not seconds or lock.locked():
        if seconds:
            await report_failed(hello["token"])
        await ws.close(message=b"busy" if seconds else b"bad token")
        return ws
    async with lock:
        loop, sent = asyncio.get_running_loop(), 0
        latest, ready = [None], asyncio.Event()
        try:
            chosen = [await loop.run_in_executor(None, character, hello)]
            if chosen[0] is None:
                raise ValueError("picture not approved")
            await ws.send_json({"stamps": True})

            async def send():
                nonlocal sent
                while True:
                    await ready.wait()
                    ready.clear()
                    data, latest[0] = latest[0], None
                    picture = await loop.run_in_executor(None, animate, chosen[0], data[8:])
                    await ws.send_bytes(data[:8] + picture)
                    sent += 1

            async def receive():
                async for msg in ws:
                    if msg.type == WSMsgType.TEXT:
                        new = await loop.run_in_executor(None, character, msg.json())
                        chosen[0] = new or chosen[0]
                    elif msg.type == WSMsgType.BINARY:
                        latest[0] = msg.data  # only the newest frame, so delay never builds up
                        ready.set()

            tasks = [asyncio.create_task(send()), asyncio.create_task(receive())]
            done, rest = await asyncio.wait(tasks, timeout=seconds, return_when=asyncio.FIRST_COMPLETED)
            for t in rest:
                t.cancel()
            for t in done:
                t.result()
        except Exception as e:
            print("Character session failed:", e)
        finally:
            if not sent:
                await report_failed(hello["token"])
            await ws.close()
    return ws

if __name__ == "__main__":
    app = web.Application()
    app.router.add_get("/ws", socket)
    web.run_app(app, port=int(os.environ.get("PORT", "8004")))
