# Styles worker (rent one NVIDIA GPU, e.g. H100)

    git clone https://github.com/chenfengxu714/StreamDiffusionV2 && cd StreamDiffusionV2
    conda create -n sd2 python=3.10 -y && conda activate sd2
    pip install torch==2.11.0 torchvision==0.26.0
    pip install ".[flash-attn]"
    pip install aiohttp   # also install anything listed in demo/README.md
    huggingface-cli download Wan-AI/Wan2.1-T2V-1.3B --local-dir wan_models/Wan2.1-T2V-1.3B
    huggingface-cli download jerryfeng/StreamDiffusionV2 --local-dir ckpts --include "wan_causal_dmd_v2v/*"
    # copy worker.py into demo/
    cd demo && WORKER_SECRET=your-long-secret python worker.py --host 0.0.0.0 --port 8000 \
      --num_gpus 1 --gpu_ids 0 --config_path ../configs/wan_causal_dmd_v2v.yaml \
      --checkpoint_folder ../ckpts/wan_causal_dmd_v2v

In the web app's `.env`, set the same `WORKER_SECRET` and `WORKER_URL` (wss://.../ws, using your GPU host's HTTPS proxy).
The demo code expects model files relative to the repo; if it cannot find `wan_models`, link it into `demo/`.

## JoyAI mode (separate GPU, e.g. RTX PRO 6000)
1. Follow DEPLOYMENT.md in https://github.com/jd-opensource/JoyAI-Video-Edit
2. Start it on localhost only: `JOYOMNI_HOST=127.0.0.1 JOYOMNI_WIDTH=1248 JOYOMNI_HEIGHT=720 JOYOMNI_FPS=16 bash deploy/run_server.sh` (add the settings for your GPU from DEPLOYMENT.md; on a B200 use `JOYOMNI_FPS=30`, and also set `FPS=30` for the gateway and `JOY_FPS=30` in the web app's `.env`)
3. In this folder: `pip install aiohttp pillow`, then `WORKER_SECRET=your-long-secret python joy_gateway.py`
4. Expose only port 8000, never 8080. Set `JOY_WORKER_URL=wss://.../ws` in the web app's `.env`.

The repo says Apache 2.0. Check the licenses of the other model weights it downloads before charging.

Set `APP_URL=https://yourdomain` on each worker so sessions that produce no video are refunded.
