"""Backup video edits: streams a short clip through the local JoyAI-Video-Edit server.
   Needs ffmpeg and aiohttp. WORKER_SECRET=... python video_worker.py   (port 8002)
   Not yet tested against a real GPU."""
import asyncio, base64, hmac, json, os, subprocess, tempfile, uuid
from pathlib import Path
import aiohttp
from aiohttp import web, WSMsgType

SECRET = os.environ["WORKER_SECRET"]
assert len(SECRET) >= 24, "WORKER_SECRET must be 24+ characters"
JOY = os.environ.get("JOY_URL", "ws://127.0.0.1:8080/ws")
W, H, FPS = (int(os.environ.get(k, d)) for k, d in (("WIDTH", 840), ("HEIGHT", 480), ("FPS", 24)))
busy = asyncio.Lock()

def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True, timeout=120)

async def stream(frames, prompt):
    out, sid = [], uuid.uuid4().hex
    async with aiohttp.ClientSession() as http, http.ws_connect(JOY, max_msg_size=4_000_000) as ws:
        sent, taken, sender = 0, 0, None

        async def send():
            nonlocal sent
            # Repeats the last frame at the end, so the model finishes its last group of frames.
            while len(out) < len(frames) and sent < len(frames) + 64:
                if sent - taken >= 24:
                    await asyncio.sleep(0.02)
                    continue
                sent += 1
                await ws.send_json({"type": "frame_meta", "session_id": sid, "seq": sent, "t_capture_ms": sent * 1000 // FPS})
                await ws.send_bytes(frames[min(sent, len(frames)) - 1])

        try:
            async for msg in ws:
                if msg.type == WSMsgType.BINARY:
                    out.append(msg.data)
                    if len(out) % 4 == 0:
                        await ws.send_json({"type": "ack", "session_id": sid, "recv": len(out)})
                    if len(out) >= len(frames):
                        break
                elif msg.type == WSMsgType.TEXT:
                    data = json.loads(msg.data)
                    kind = data.get("type")
                    if kind in ("error", "session_timeout"):
                        raise RuntimeError(f"JoyAI: {data}")
                    if kind == "session_granted":
                        await ws.send_json({"type": "start", "session_id": sid, "prompt": prompt, "width": W, "height": H,
                                            "fps": FPS, "detection_mode": "near", "input_codec": "mjpeg",
                                            "output_codec": "mjpeg", "use_pe": False})
                    elif kind == "started":
                        sender = asyncio.create_task(send())
                    taken = max(taken, data.get("frames_in") or 0)
        finally:
            if sender:
                sender.cancel()
    if len(out) < len(frames):
        raise RuntimeError("JoyAI returned too few frames")
    return out[:len(frames)]

async def run(video, prompt):
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        (d / "in").write_bytes(video)
        size = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                                        "stream=width,height", "-of", "csv=p=0:s=x", str(d / "in")], text=True).strip()
        ow, oh = (int(n) & ~1 for n in size.split("x")[:2])
        ffmpeg("-i", str(d / "in"), "-t", "10.5", "-vf", f"fps={FPS},scale={W}:{H}", "-q:v", "3", str(d / "a%04d.jpg"))
        out = await stream([p.read_bytes() for p in sorted(d.glob("a*.jpg"))], prompt)
        for i, frame in enumerate(out):
            (d / f"b{i:04d}.jpg").write_bytes(frame)
        ffmpeg("-framerate", str(FPS), "-i", str(d / "b%04d.jpg"), "-i", str(d / "in"), "-map", "0:v", "-map", "1:a?",
               "-vf", f"scale={ow}:{oh}", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(d / "out.mp4"))
        return (d / "out.mp4").read_bytes()

async def edit(request):
    if not hmac.compare_digest(request.headers.get("x-worker-secret", "").encode(), SECRET.encode()):
        return web.Response(status=401)
    if busy.locked():
        return web.json_response({"error": "busy"}, status=429)
    async with busy:
        data = await request.json()
        out = await asyncio.wait_for(run(base64.b64decode(data["video"]), str(data["prompt"])[:2000]), 270)
        return web.json_response({"video": base64.b64encode(out).decode()})

app = web.Application(client_max_size=40 * 1024**2)
app.router.add_post("/edit", edit)
web.run_app(app, port=8002)
