"""Live AI voice-clone worker: re-speaks the seller's own microphone, live, in their cloned voice.

Shares check()/busy/report_failed with worker.py (same token and single-session-at-a-time scheme
as Styles). What it does NOT supply is the model itself — see gpu/README.md for wiring a real-time
voice-conversion model in through the Converter class below (voice_rt.py), the one piece that has
to be written for whichever model you deploy.
"""
import asyncio, base64, hashlib, hmac, os, time
from aiohttp import web, WSMsgType
from worker import check, busy, report_failed

SAMPLE_RATE = int(os.environ.get("VOICE_SAMPLE_RATE", 22050))  # what Converter.convert() returns; match your model
SECRET = os.environ["WORKER_SECRET"].encode()


def signed_sample(data):
    """The user's own recorded sample, used only if the web app's /api/voice-sample signed it."""
    try:
        sample = data["sample"]
        audio, exp, sig = str(sample["audio"]), int(sample["exp"]), str(sample["sig"])
        digest = hashlib.sha256(audio.encode()).hexdigest()
        good = hmac.new(SECRET, f"voice.{exp}.{digest}".encode(), hashlib.sha256).hexdigest()
        if exp > time.time() and hmac.compare_digest(sig, good):
            return audio
    except (KeyError, TypeError, ValueError):
        pass
    return None


def clip_bytes(data_url):
    """The signed sample is a data: URL (whatever format the browser recorded, e.g. audio/webm)."""
    head, _, body = str(data_url or "").partition(",")
    if "base64" not in head or not body:
        return None
    try:
        return base64.b64decode(body, validate=True)
    except ValueError:
        return None


async def socket(request):
    ws = web.WebSocketResponse(max_msg_size=2_000_000)
    await ws.prepare(request)
    hello = await ws.receive_json(timeout=10)
    seconds = check(str(hello.get("token", "")), "voice")
    clip = signed_sample(hello)
    if not seconds or not clip or busy.locked():
        if seconds:
            await report_failed(hello["token"])
        await ws.close(message=b"busy" if seconds else b"bad token or sample")
        return ws
    in_rate = int(hello.get("inRate", 16000))
    sent = 0
    try:
        async with busy:
            converter = request.app["converter"]
            session = await asyncio.to_thread(converter.start, clip_bytes(clip))

            async def pump():
                nonlocal sent
                async for msg in ws:
                    if msg.type != WSMsgType.BINARY:
                        continue
                    out = await asyncio.to_thread(converter.convert, session, msg.data, in_rate, SAMPLE_RATE)
                    if out:
                        await ws.send_bytes(out)
                        sent += 1

            try:
                await asyncio.wait_for(pump(), seconds)
            except asyncio.TimeoutError:
                pass
            finally:
                await asyncio.to_thread(converter.stop, session)
                await ws.close()
    finally:
        if not sent:
            await report_failed(hello["token"])
    return ws


if __name__ == "__main__":
    # VOICE_ENGINE picks the model: seedvc (voice_rt.py, the default), meanvc2 (voice_meanvc.py)
    # or openvoice (voice_openvoice.py).
    engine = os.environ.get("VOICE_ENGINE", "seedvc").lower()
    if engine == "meanvc2":
        from voice_meanvc import Converter
    elif engine == "openvoice":
        from voice_openvoice import Converter
    elif engine == "seedvc":
        from voice_rt import Converter
    else:
        raise SystemExit("VOICE_ENGINE must be seedvc, meanvc2 or openvoice")
    print("Voice engine:", engine, flush=True)
    app = web.Application()
    app["converter"] = Converter()
    app.router.add_get("/ws", socket)
    web.run_app(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8003")))
