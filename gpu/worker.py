"""StreamDiffusionV2 preset-style worker. Run from StreamDiffusionV2/demo (see README)."""
import asyncio, hashlib, hmac, io, os, time
from types import SimpleNamespace
from aiohttp import web, WSMsgType, ClientSession
from PIL import Image

STYLES = {  # prompts live on the server; the browser only sends a name
    "anime": "anime style, clean line art, cel shading, vivid colors, detailed eyes",
    "watercolor": "soft watercolor painting, gentle brush strokes, paper texture",
    "cinematic": "cinematic film look, warm dramatic lighting, shallow depth of field",
}
SECRET = os.environ["WORKER_SECRET"].encode()
assert len(SECRET) >= 24, "WORKER_SECRET must be 24+ characters"
used, busy = set(), asyncio.Lock()


def check(token, engine="styles"):
    try:
        exp, seconds, nonce, sig = token.split(".")
        good = hmac.new(SECRET, f"{engine}.{exp}.{seconds}.{nonce}".encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, good) or time.time() > int(exp) or nonce in used:
            return 0
        used.add(nonce)
        return int(seconds)
    except ValueError:
        return 0


async def report_failed(token):
    """Ask the web app to refund a paid session that produced no video."""
    url = os.environ.get("APP_URL")
    if not url:
        return
    nonce = token.split(".")[2]
    sig = hmac.new(SECRET, f"failed.{nonce}".encode(), hashlib.sha256).hexdigest()
    try:
        async with ClientSession() as http:
            await http.post(f"{url}/api/worker/failed", json={"nonce": nonce, "sig": sig})
    except Exception as e:
        print("refund report failed:", e)


def encode(img):
    img = img.convert("RGB")
    out = io.BytesIO()
    img.save(out, "JPEG", quality=80)
    return out.getvalue()


async def socket(request):
    ws = web.WebSocketResponse(max_msg_size=1_000_000)
    await ws.prepare(request)
    pipe = request.app["pipe"]
    hello = await ws.receive_json(timeout=10)
    seconds = check(str(hello.get("token", "")))
    if not seconds or busy.locked():
        if seconds:
            await report_failed(hello["token"])
        await ws.close(message=b"busy" if seconds else b"bad token")
        return ws
    async with busy:
        def style(name):
            pipe.accept_new_params(SimpleNamespace(prompt=STYLES.get(name, STYLES["anime"])))

        sent = 0

        async def send():
            nonlocal sent
            while not ws.closed:
                for img in await asyncio.to_thread(pipe.produce_outputs):
                    await ws.send_bytes(encode(img))
                    sent += 1
                    await asyncio.sleep(1 / 16)
                await asyncio.sleep(0.01)

        async def receive():
            async for msg in ws:
                if msg.type == WSMsgType.TEXT:
                    style(msg.json().get("style"))
                elif msg.type == WSMsgType.BINARY and pipe.input_queue.qsize() < 32:
                    img = Image.open(io.BytesIO(msg.data))
                    pipe.accept_new_params(SimpleNamespace(image=img))

        style(hello.get("style"))
        sender = asyncio.create_task(send())
        try:
            await asyncio.wait_for(receive(), seconds)
        except asyncio.TimeoutError:
            pass
        finally:
            sender.cancel()
            await ws.close()
            if not sent:
                await report_failed(hello["token"])
            await asyncio.to_thread(pipe.reset_for_idle)
    return ws


if __name__ == "__main__":
    import sys
    sys.path.insert(0, os.getcwd())
    from config import config
    from vid2vid import Pipeline
    app = web.Application()
    app["pipe"] = Pipeline(config)
    app.router.add_get("/ws", socket)
    web.run_app(app, host=config.host, port=config.port)
