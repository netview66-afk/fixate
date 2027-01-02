"""PersonaLive in Styles Plus: a photo copies the face in the camera. NOT YET RUN on a real GPU.

PersonaLive's authors release it "for academic research only" (the repo also has an Apache-2.0 licence).
Get their written permission before charging for it.

Run from the PersonaLive folder with worker.py copied beside it: WORKER_SECRET=... python persona_worker.py  (port 8005)
"""
import asyncio, base64, hashlib, hmac, io, os
import multiprocessing as mp
from types import SimpleNamespace

from aiohttp import web, WSMsgType
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from worker import SECRET, check, report_failed

lock = asyncio.Lock()


def approved_photo(hello):
    """Only a photo signed by the web app (a signed-in user) is accepted."""
    photo = str(hello.get("photo", ""))
    good = hmac.new(SECRET, f"persona.{hashlib.sha256(photo.encode()).hexdigest()}".encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(str(hello.get("sig", "")), good):
        return None
    return Image.open(io.BytesIO(base64.b64decode(photo.split(",", 1)[1]))).convert("RGB")


OUT_H = int(os.environ.get("PERSONA_OUT_H", 720))  # 720 = 1280x720 frames; 480 = the old 832x480
OUT_W = OUT_H * 16 // 9 // 2 * 2


def frame(img, height=None):
    """Centre the square result on a 16:9 frame, enlarge it gently from the model's 512 pixels, and stamp it.

    PersonaLive draws 512x512. Enlarging does not add detail, but a Lanczos resize and a light sharpen look
    much better than the browser stretching a small picture.
    """
    height = height or OUT_H
    width = height * 16 // 9 // 2 * 2
    if not isinstance(img, Image.Image):  # an array, 0..1 or 0..255
        if img.dtype != "uint8":
            img = (img.clip(0, 1) * 255).astype("uint8")
        img = Image.fromarray(img)
    img = img.convert("RGB")
    canvas = Image.new("RGB", (width, height), img.getpixel((2, 2)))
    img = img.resize((height, height), Image.LANCZOS)
    if height > 512:
        img = img.filter(ImageFilter.UnsharpMask(radius=1.2, percent=60, threshold=2))
    canvas.paste(img, ((width - height) // 2, 0))
    size = max(20, round(height / 24))
    draw, font = ImageDraw.Draw(canvas), ImageFont.load_default(size=size)
    y = height - round(size * 2.6)
    draw.rectangle((size, y, size * 2 + draw.textlength("AI-edited", font=font), y + round(size * 1.6)), fill=(0, 0, 0))
    draw.text((size * 1.5, y + round(size * 0.25)), "AI-edited", fill=(255, 255, 255), font=font)
    out = io.BytesIO()
    canvas.save(out, "JPEG", quality=85)
    return out.getvalue()


async def socket(request):
    from webcam.util import bytes_to_tensor
    pipe = request.app["pipe"]
    ws = web.WebSocketResponse(max_msg_size=8 * 1024 * 1024)
    await ws.prepare(request)
    hello = await ws.receive_json(timeout=10)
    seconds = check(str(hello.get("token", "")), "persona")
    if not seconds or lock.locked():
        if seconds:
            await report_failed(hello["token"])
        await ws.close(message=b"busy" if seconds else b"bad token")
        return ws
    async with lock:
        sent, waiting = 0, 0

        async def use(data):
            photo = approved_photo(data)
            if photo is None:
                raise ValueError("photo not approved")
            await asyncio.to_thread(pipe.reset)
            await asyncio.to_thread(pipe.fuse_reference, photo)

        async def send():
            nonlocal sent, waiting
            while True:
                images = await asyncio.to_thread(pipe.produce_outputs)
                for img in images:
                    await ws.send_bytes(frame(img))
                    sent, waiting = sent + 1, max(0, waiting - 1)
                    await asyncio.sleep(1 / 20)
                await asyncio.sleep(0.005)

        async def receive():
            nonlocal waiting
            async for msg in ws:
                if msg.type == WSMsgType.TEXT:
                    await use(msg.json())
                    waiting = 0
                elif msg.type == WSMsgType.BINARY and waiting < 24:  # drop frames so delay cannot build up
                    # centre square, so the face is not squashed
                    img = Image.open(io.BytesIO(msg.data)).convert("RGB")
                    w, h = img.size
                    side = min(w, h)
                    square = io.BytesIO()
                    img.crop(((w - side) // 2, (h - side) // 2, (w + side) // 2, (h + side) // 2)).resize((512, 512)).save(square, "JPEG", quality=90)
                    pipe.accept_new_params(SimpleNamespace(image=bytes_to_tensor(square.getvalue())))
                    waiting += 1

        try:
            await use(hello)
            tasks = [asyncio.create_task(send()), asyncio.create_task(receive())]
            done, rest = await asyncio.wait(tasks, timeout=seconds, return_when=asyncio.FIRST_COMPLETED)
            for t in rest:
                t.cancel()
            for t in done:
                t.result()
        except Exception as e:
            print("PersonaLive session failed:", e)
        finally:
            if not sent:
                await report_failed(hello["token"])
            await ws.close()
            await asyncio.to_thread(pipe.reset)
    return ws


if __name__ == "__main__":
    import sys, torch
    sys.path.insert(0, os.getcwd())
    mp.set_start_method("spawn", force=True)
    from webcam.config import config
    # PERSONA_ACCEL=tensorrt needs an engine built on this GPU (setup-all.sh does that).
    if os.environ.get("PERSONA_ACCEL") == "tensorrt":
        from webcam.vid2vid_trt import Pipeline
    else:
        from webcam.vid2vid import Pipeline
    print("PersonaLive acceleration:", os.environ.get("PERSONA_ACCEL", "none"))
    app = web.Application()
    app["pipe"] = Pipeline(config, torch.device("cuda:0"))
    app.router.add_get("/ws", socket)
    web.run_app(app, port=int(os.environ.get("PORT", "8005")))
