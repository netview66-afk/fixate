"""Gateway in front of the JoyAI server. Only style names, a reference photo and camera frames pass through."""
import asyncio, base64, io, json, os, time, uuid
import aiohttp
from aiohttp import web, WSMsgType
from PIL import Image, ImageDraw, ImageFont
from worker import check, encode, busy, report_failed

JOY = os.environ.get("JOY_URL", "ws://127.0.0.1:8080/ws")
WIDTH, HEIGHT, FPS = (int(os.environ.get(k, d)) for k, d in (("WIDTH", 1248), ("HEIGHT", 720), ("FPS", 16)))
STYLES = {
    "photo": "Replace me with the person in the reference picture, photorealistic. Keep the original background, lighting and camera movement unchanged.",
    "anime": "Turn the video into anime style with clean line art and cel shading.",
    "watercolor": "Turn the video into a soft watercolor painting.",
    "cinematic": "Give the video a warm cinematic film look with dramatic lighting.",
    "office": "Change the background to a bright modern office. Keep the person, their clothing and movement unchanged.",
    "studio": "Change the background to a warm evening studio. Keep the person, their clothing and movement unchanged.",
}


def clean_photo(data_url):
    """Accept a JPEG data URL from the web app and re-encode it, which drops metadata."""
    head, _, body = str(data_url or "").partition(",")
    if head != "data:image/jpeg;base64" or not body:
        return None
    try:
        img = Image.open(io.BytesIO(base64.b64decode(body, validate=True)))
        if img.width * img.height > 4_000_000:
            return None
        return "data:image/jpeg;base64," + base64.b64encode(encode(img)).decode()
    except (ValueError, OSError):
        return None


def label(img):
    """Photo sessions are stamped here, so a modified browser cannot leave the label off."""
    img = img.convert("RGB")
    draw = ImageDraw.Draw(img)
    size = round(img.height / 24)
    font = ImageFont.load_default(size=size)
    y = img.height - round(size * 2.6)
    draw.rectangle((size, y, size * 2 + draw.textlength("AI-edited", font=font), y + round(size * 1.6)), fill=(0, 0, 0))
    draw.text((size * 1.5, y + round(size * 0.25)), "AI-edited", fill=(255, 255, 255), font=font)
    return img


async def socket(request):
    ws = web.WebSocketResponse(max_msg_size=1_000_000)
    await ws.prepare(request)
    hello = await ws.receive_json(timeout=10)
    seconds = check(str(hello.get("token", "")), "joy")
    if not seconds or busy.locked():
        if seconds:
            await report_failed(hello["token"])
        await ws.close(message=b"busy" if seconds else b"bad token")
        return ws
    sent = 0
    try:
        async with busy, aiohttp.ClientSession() as http, http.ws_connect(JOY, max_msg_size=4_000_000) as joy:
            sid, ready, granted = "", asyncio.Event(), asyncio.Event()
            seq = acked = received = 0
            style, photo = hello.get("style"), clean_photo(hello.get("photo"))

            async def start():
                nonlocal sid, seq, acked, received
                ready.clear()
                sid, seq, acked, received = uuid.uuid4().hex, 0, 0, 0
                name = style if style in STYLES and (style != "photo" or photo) else "anime"
                payload = {"type": "start", "session_id": sid, "prompt": STYLES[name], "width": WIDTH, "height": HEIGHT,
                           "fps": FPS, "detection_mode": "near", "input_codec": "mjpeg", "output_codec": "mjpeg",
                           "use_pe": False}
                if name == "photo":
                    payload["ref_image"] = photo
                await joy.send_json(payload)

            async def from_joy():
                nonlocal sent, acked, received
                async for msg in joy:
                    if msg.type == WSMsgType.BINARY:
                        if not ready.is_set():
                            continue
                        img = Image.open(io.BytesIO(msg.data))
                        await ws.send_bytes(encode(label(img) if style in ("photo", "office", "studio") else img))
                        sent += 1
                        received += 1
                        if received % 4 == 0:
                            await joy.send_json({"type": "ack", "session_id": sid, "recv": received})
                    elif msg.type == WSMsgType.TEXT:
                        data = json.loads(msg.data)
                        kind = data.get("type")
                        if kind in ("error", "session_timeout"):
                            print("JoyAI:", data)
                            break
                        if kind == "session_granted":
                            granted.set()
                            await start()
                        elif data.get("session_id") not in (None, sid):
                            continue
                        elif kind == "started":
                            ready.set()
                        acked = max(acked, data.get("frames_in") or 0)
                await ws.close()

            async def from_browser():
                nonlocal style, photo, seq
                async for msg in ws:
                    if msg.type == WSMsgType.TEXT:
                        data = msg.json()
                        ready.clear()
                        style, photo = data.get("style"), clean_photo(data.get("photo"))
                        if granted.is_set():
                            await start()
                    elif (msg.type == WSMsgType.BINARY and ready.is_set() and seq - acked < 32
                          and msg.data[:3] == b"\xff\xd8\xff"):
                        seq += 1
                        await joy.send_json({"type": "frame_meta", "session_id": sid, "seq": seq,
                                             "t_capture_ms": int(time.time() * 1000)})
                        await joy.send_bytes(msg.data)

            reader = asyncio.create_task(from_joy())
            try:
                await asyncio.wait_for(from_browser(), seconds)
            except asyncio.TimeoutError:
                pass
            finally:
                reader.cancel()
                await ws.close()
    finally:
        if not sent:
            await report_failed(hello["token"])
    return ws


if __name__ == "__main__":
    app = web.Application()
    app.router.add_get("/ws", socket)
    web.run_app(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8000")))
