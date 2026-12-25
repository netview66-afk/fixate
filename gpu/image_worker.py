"""Runs fixed product-photo edits with JoyAI-Image-Edit. Run on the GPU pod:
   WORKER_SECRET=... python image_worker.py      (listens on port 8001)"""
import asyncio, base64, hmac, io, os

import torch
from aiohttp import web
from diffusers import DiffusionPipeline
from PIL import Image

SECRET = os.environ["WORKER_SECRET"]
assert len(SECRET) >= 24, "WORKER_SECRET must be 24+ characters"
pipe = DiffusionPipeline.from_pretrained("jdopensource/JoyAI-Image-Edit-Diffusers", torch_dtype=torch.bfloat16).to("cuda")
busy = asyncio.Lock()

# The only instructions the model ever gets. Nothing a user types reaches it.
EDITS = {
    "studio": "Replace the background with a clean white photo studio.",
    "kitchen": "Replace the background with a bright modern kitchen counter.",
    "outdoor": "Replace the background with a sunny outdoor garden table.",
    "plants": "Add a few small green plants beside the product.",
    "gifts": "Add wrapped gift boxes beside the product.",
    "clutter": "Remove clutter and distracting objects from the background.",
    "text": "Remove the advertising text that is overlaid on the picture. Do not change text printed on the product or logo.",
}

def run(image, edit):
    prompt = f"{EDITS[edit]} Keep the product, logo and everything else unchanged."
    out = pipe(image=image, prompt=prompt, num_inference_steps=30).images[0]
    buf = io.BytesIO()
    out.resize(image.size).save(buf, "PNG")
    return base64.b64encode(buf.getvalue()).decode()

async def edit(request):
    if not hmac.compare_digest(request.headers.get("x-worker-secret", "").encode(), SECRET.encode()):
        return web.Response(status=401)
    if busy.locked():
        return web.json_response({"error": "busy"}, status=429)
    async with busy:
        data = await request.json()
        if data.get("edit") not in EDITS:
            return web.Response(status=400)
        image = Image.open(io.BytesIO(base64.b64decode(data["image"]))).convert("RGB")
        result = await asyncio.to_thread(run, image, data["edit"])
        return web.json_response({"image": result})

app = web.Application(client_max_size=10 * 1024**2)
app.router.add_post("/edit", edit)
web.run_app(app, port=8001)
