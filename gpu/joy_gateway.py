"""Gateway in front of the JoyAI server. Only style names, a reference photo and camera frames pass through."""
import asyncio, base64, hashlib, hmac, io, json, os, time, uuid
from urllib.parse import urlsplit
import aiohttp
from aiohttp import web, WSMsgType
from PIL import Image, ImageDraw, ImageFont
from worker import check, encode, busy, report_failed

JOY = os.environ.get("JOY_URL", "ws://127.0.0.1:8080/ws")
WIDTH, HEIGHT, FPS = (int(os.environ.get(k, d)) for k, d in (("WIDTH", 840), ("HEIGHT", 480), ("FPS", 24)))
# More chunks in flight means fewer skipped frames but more delay. The video server's default is 2.
MAX_INFLIGHT = int(os.environ.get("MAX_INFLIGHT", 3))
MAX_WAITING = int(os.environ.get("MAX_WAITING", 12))  # camera frames sent but not yet taken; fewer means less delay
PROFILE = os.environ.get("PROFILE") == "1"
LABELLED = ("photo", "office", "studio", "background")
EXPRESSION = (" Follow the source video's facial expressions exactly: smiles, grins, open mouth, "
              "eyebrows, blinks and eye direction.")
STYLES = {
    "photo": "Replace me with the person in the reference picture, photorealistic. Keep the original background, lighting and camera movement unchanged.",
    "anime": "Turn the video into anime style with clean line art and cel shading.",
    "watercolor": "Turn the video into a soft watercolor painting.",
    "cinematic": "Give the video a warm cinematic film look with dramatic lighting.",
    "office": "Change the background to a bright modern office. Keep the person, their clothing and movement unchanged.",
    "studio": "Change the background to a warm evening studio. Keep the person, their clothing and movement unchanged.",
    "background": "Change the background to a bright modern office. Keep the person, their clothing and movement unchanged.",
}


def scene(name, data):
    """The style's instruction, with the person's own background when they typed one (checked and signed like other words)."""
    words = signed_words({"extra": data.get("background")}).strip()
    if words and name == "background":
        return f"Change the background to: {words}. Keep the person, their clothing and movement unchanged."
    if words and name == "photo":
        return STYLES[name].replace("Keep the original background, lighting and camera movement unchanged.",
                                    f"Change the background to: {words}. Keep the camera movement unchanged.")
    return STYLES[name]


def signed_words(data):
    """The user's own words, used only if the web app's safety check signed them."""
    try:
        words, exp, sig = data["extra"]["words"], int(data["extra"]["exp"]), str(data["extra"]["sig"])
        good = hmac.new(os.environ["WORKER_SECRET"].encode(), f"words.{exp}.{words}".encode(), hashlib.sha256).hexdigest()
        return " " + words if exp > time.time() and hmac.compare_digest(sig, good) else ""
    except (KeyError, TypeError, ValueError):
        return ""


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


def find(data, key):
    """The first value stored under `key`, however deeply JoyAI nests it."""
    if isinstance(data, dict):
        if key in data:
            return data[key]
        data = list(data.values())
    if isinstance(data, list):
        for item in data:
            found = find(item, key)
            if found is not None:
                return found
    return None


def stamp(data):
    return encode(label(Image.open(io.BytesIO(data))))


async def ready(request):
    """200 once JoyAI itself is listening, so the web app knows the pod can take a booking."""
    address = urlsplit(JOY)
    try:
        _, writer = await asyncio.wait_for(asyncio.open_connection(address.hostname, address.port), 3)
        writer.close()
        return web.Response(text="ready")
    except (OSError, asyncio.TimeoutError):
        return web.Response(status=503, text="starting")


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
    # Lip sync: the app puts its capture time in the first 8 bytes of each frame. It is returned
    # only when JoyAI sends back the matching t_capture_ms; otherwise zeros, and the app
    # keeps matching by movement.
    stamps = {} if hello.get("stamps") else None
    echo, last_ms, seen = None, 0, set()
    if stamps is not None:
        await ws.send_json({"stamps": True})
    try:
        async with busy, aiohttp.ClientSession() as http, http.ws_connect(JOY, max_msg_size=4_000_000) as joy:
            sid, ready, granted = "", asyncio.Event(), asyncio.Event()
            seq = acked = received = 0
            style, photo = hello.get("style"), clean_photo(hello.get("photo"))
            extra = signed_words(hello)
            chosen = hello  # the latest choices from the browser

            async def start():
                nonlocal sid, seq, acked, received, echo
                ready.clear()
                echo = None  # a time left over from the old session must not land on the new one
                stamps and stamps.clear()
                sid, seq, acked, received = uuid.uuid4().hex, 0, 0, 0
                name = style if style in STYLES and (style != "photo" or photo) else "anime"
                payload = {"type": "start", "session_id": sid, "prompt": scene(name, chosen) + EXPRESSION + extra, "width": WIDTH, "height": HEIGHT,
                           "fps": FPS, "detection_mode": "near", "input_codec": "mjpeg", "output_codec": "mjpeg",
                           "use_pe": False}
                if name == "photo":
                    payload["ref_image"] = photo
                # Smoothness: fewer resets, no freeze, and room for one more chunk before camera frames are dropped.
                payload.update(kv_reset_frames=600, freeze_kv_on_static=False, max_inflight_chunks=MAX_INFLIGHT,
                               profile_timings=PROFILE)
                await joy.send_json(payload)

            async def from_joy():
                nonlocal sent, acked, received, echo
                async for msg in joy:
                    if msg.type == WSMsgType.BINARY:
                        if not ready.is_set():
                            echo = None  # this frame is dropped, so its time is too
                            continue
                        # Only labelled styles need re-encoding, done off the event loop so camera frames keep moving.
                        frame = await asyncio.to_thread(stamp, msg.data) if style in LABELLED else msg.data
                        if stamps is not None:
                            frame, echo = (echo or bytes(8)) + frame, None  # each time is used once
                        await ws.send_bytes(frame)
                        sent += 1
                        received += 1
                        if received % 4 == 0:
                            await joy.send_json({"type": "ack", "session_id": sid, "recv": received})
                    elif msg.type == WSMsgType.TEXT:
                        data = json.loads(msg.data)
                        kind = data.get("type")
                        if kind not in seen:  # field names only, to show what JoyAI returns
                            seen.add(kind)
                            print("JoyAI message:", kind, sorted(data))
                        if stamps is not None:
                            back = find(data, "t_capture_ms")
                            if isinstance(back, (int, float)):
                                echo = stamps.pop(int(back), echo)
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
                nonlocal style, photo, seq, extra, chosen, last_ms
                async for msg in ws:
                    if msg.type == WSMsgType.TEXT:
                        data = msg.json()
                        ready.clear()
                        style, photo = data.get("style"), clean_photo(data.get("photo"))
                        extra = signed_words(data)
                        chosen = data
                        if granted.is_set():
                            await start()
                    elif msg.type == WSMsgType.BINARY and ready.is_set() and seq - acked < MAX_WAITING:
                        skip = 0 if stamps is None else 8
                        picture = msg.data[skip:]
                        if picture[:3] != b"\xff\xd8\xff":
                            continue
                        seq += 1
                        last_ms = max(int(time.time() * 1000), last_ms + 1)  # never the same twice
                        if stamps is not None:
                            stamps[last_ms] = msg.data[:8]
                            if len(stamps) > 300:
                                del stamps[next(iter(stamps))]
                        await joy.send_json({"type": "frame_meta", "session_id": sid, "seq": seq,
                                             "t_capture_ms": last_ms})
                        await joy.send_bytes(picture)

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
    app.router.add_get("/ready", ready)
    web.run_app(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8000")))
