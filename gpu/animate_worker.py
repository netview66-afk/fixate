"""Picture-to-video on your own GPU with Wan 2.2 (Apache 2.0). About 24 GB of GPU memory.
   pip install torch diffusers transformers accelerate ftfy imageio imageio-ffmpeg aiohttp pillow
   WORKER_SECRET=... python animate_worker.py   (port 8003). Not yet tested on a real GPU."""
import asyncio, base64, hmac, io, os, tempfile, uuid
import torch
from aiohttp import web
from diffusers import AutoencoderKLWan, WanImageToVideoPipeline
from diffusers.utils import export_to_video
from PIL import Image

SECRET = os.environ["WORKER_SECRET"]
assert len(SECRET) >= 24, "WORKER_SECRET must be 24+ characters"
MODEL = os.environ.get("ANIMATE_MODEL", "Wan-AI/Wan2.2-TI2V-5B-Diffusers")
STEPS = int(os.environ.get("ANIMATE_STEPS", "50"))  # fewer is faster and rougher

vae = AutoencoderKLWan.from_pretrained(MODEL, subfolder="vae", torch_dtype=torch.float32)
pipe = WanImageToVideoPipeline.from_pretrained(MODEL, vae=vae, torch_dtype=torch.bfloat16)
pipe.enable_model_cpu_offload()
jobs, lock = {}, asyncio.Lock()

def run(picture, motion, wide):
    w, h = (1280, 704) if wide else (704, 1280)
    image = Image.open(io.BytesIO(picture)).convert("RGB").resize((w, h))
    prompt = f"{motion}. The product keeps its exact shape, colours and labels. No new words, logos or people. Steady framing."
    frames = pipe(image=image, prompt=prompt, width=w, height=h, num_frames=121, num_inference_steps=STEPS, guidance_scale=5.0).frames[0]
    with tempfile.NamedTemporaryFile(suffix=".mp4") as f:
        export_to_video(frames, f.name, fps=24)
        return base64.b64encode(open(f.name, "rb").read()).decode()

def allowed(request):
    return hmac.compare_digest(request.headers.get("x-worker-secret", "").encode(), SECRET.encode())

async def work(key, data):
    try:
        async with lock:
            video = await asyncio.get_running_loop().run_in_executor(
                None, run, base64.b64decode(data["image"]), str(data["prompt"])[:500], bool(data.get("wide")))
        jobs[key] = {"video": video}
    except Exception as e:
        print("Animate failed:", e)
        jobs[key] = {"error": "failed"}

async def start(request):
    if not allowed(request):
        return web.Response(status=401)
    if any(v is None for v in jobs.values()):
        return web.json_response({"error": "busy"}, status=429)
    jobs.clear()
    key = uuid.uuid4().hex
    jobs[key] = None
    request.app["task"] = asyncio.create_task(work(key, await request.json()))
    return web.json_response({"id": key})

async def result(request):
    if not allowed(request):
        return web.Response(status=401)
    key = request.match_info["id"]
    if key not in jobs:
        return web.Response(status=404)
    return web.json_response(jobs[key]) if jobs[key] else web.json_response({}, status=202)

app = web.Application(client_max_size=30 * 1024**2)
app.router.add_post("/animate", start)
app.router.add_get("/animate/{id}", result)
web.run_app(app, port=8003)
