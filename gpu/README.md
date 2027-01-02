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
2. Start it on localhost only: `JOYOMNI_HOST=127.0.0.1 JOYOMNI_WIDTH=840 JOYOMNI_HEIGHT=480 JOYOMNI_FPS=24 bash deploy/run_server.sh` (add the settings for your GPU from DEPLOYMENT.md; on a B200 use `JOYOMNI_FPS=30`, and also set `FPS=30` for the gateway and `JOY_FPS=30` in the web app's `.env`)
3. In this folder: `pip install aiohttp pillow`, then `WORKER_SECRET=your-long-secret python joy_gateway.py`
4. Expose only port 8000, never 8080. Set `JOY_WORKER_URL=wss://.../ws` in the web app's `.env`.

The repo says Apache 2.0. Check the licenses of the other model weights it downloads before charging.

## Face only (LivePortrait) in Styles Plus
Install with `setup-all.sh`, answering Yes to Character mode. It runs `character_worker.py` on port 8004; expose that port and set `CHARACTER_WORKER_URL` in the web app. Booking pods open it automatically.

## Live AI voice worker (optional, needs its own GPU)

Re-speaks the seller's microphone, live, in a voice cloned from an 8-second sample they record on
the Voice tab. The wire protocol, token check, single-session lock and credit refund are all done
for you in `voice_worker.py` (same scheme as the Styles worker above) — the one thing it does not
include is the voice-conversion model itself, because that part is specific to whichever model you
pick.

The model is [Seed-VC](https://github.com/Plachtaa/seed-vc) (GPL-3.0), wrapped by `voice_rt.py`. On the GPU:

    git clone https://github.com/Plachtaa/seed-vc /workspace/seed-vc
    cd /workspace/seed-vc && pip install -r requirements.txt aiohttp pillow
    apt-get install -y ffmpeg

The model files download on the first start. Settings (seconds): `VOICE_BLOCK_S` (0.26), `VOICE_CONTEXT_S` (2.5),
`VOICE_STEPS` (8), `VOICE_SILENCE_RMS` (0.008). `VOICE_BLOCK_S` must stay longer than the time one block takes to convert.

Then, in this `gpu` folder: `SEED_VC_DIR=/workspace/seed-vc WORKER_SECRET=your-long-secret python voice_worker.py` (port 8003). Set `VOICE_WORKER_URL=wss://.../ws`
and `VOICE_POD_USD_HOUR` (what this GPU costs you per hour, for the same margin-based pricing as
Styles/JoyAI) in the web app's `.env`. Expose only the `/ws` port, over HTTPS/WSS, same as the others.

### Faster alternative: MeanVC2 (`VOICE_ENGINE=meanvc2`)

[MeanVC2](https://github.com/ASLP-lab/MeanVC2) (Apache-2.0) is a much smaller streaming model, wrapped by `voice_meanvc.py`. The authors report 110 ms end to end at its fastest setting and that it keeps up on one processor core; neither has been checked with this app. It also copies a voice from the same short sample. `voice_worker.py` picks the model from `VOICE_ENGINE` (`seedvc`, the default, or `meanvc2`), so the web app is unchanged.

On a pod, `bash /workspace/setup-voice.sh` installs and starts it on the processor (no GPU needed), in its own environment. Settings: `VOICE_MEANVC_MODEL` (`120ms` better quality, `40ms` less delay), `VOICE_DEVICE` (`cpu`; `cuda` needs a PyTorch build that matches your card, which the script does not install), `VOICE_SILENCE_RMS`, `VOICE_HANG_S`, `VOICE_MAX_BEHIND_S` (audio is skipped rather than let the delay pass this).

For the full benefit set `VOICE_CHUNK_MS=40` in the web app's `.env`: the browser then sends your voice in about 40 ms pieces instead of about 85 ms. The default is unchanged. Smaller pieces mean more work for the page and more messages to the server.

Seed-VC is GPL-3.0; MeanVC2 is Apache-2.0. The speaker model it downloads (WavLM-Large, plus a fine-tuned ECAPA-TDNN file from a Google Drive link in MeanVC2's own instructions) has its own terms; check them before selling this to others.

`python3 test_voice_meanvc.py` checks the chunking, joining, silence and falling-behind logic with a stand-in for the model.

## JoyAI for edits (main model or backup)
- Photos, layers and masks: `WORKER_SECRET=... python image_worker.py` (port 8001). Set `JOY_IMAGE_URL`.
- Video: start the JoyAI video server as above, then `WORKER_SECRET=... python video_worker.py` (port 8002). Set `JOY_VIDEO_URL`. It shares the video server with live camera, so use one at a time.
- In the web app set `AI_MODEL=joy` to use it first, and `AI_FALLBACK=1` to let the other model take over on failure. Reach both workers over HTTPS only.

Set `APP_URL=https://yourdomain` on each worker so sessions that produce no video are refunded.

### Open-licence alternative: OpenVoice V2 (`VOICE_ENGINE=openvoice`)

[OpenVoice V2](https://github.com/myshell-ai/OpenVoice) (MIT, code and weights) is wrapped by `voice_openvoice.py`. It converts a finished recording, so the wrapper converts a rolling window of your microphone and keeps only the newest block (block 0.1 s plus a 0.045 s look-ahead and a short cross-fade: expect roughly 0.15 s of added delay plus the model's working time, not measured on a pod). It needs a profile of the voice it converts FROM: it starts with a general English one and replaces it with one measured from your own microphone after 1.5, 3, 6 and 10 seconds of speech. Quality and likeness are expected to be below Seed-VC; it only changes the tone of voice, not the way of speaking. Install with `setup-voice-openvoice.sh` (own environment, GPU or processor). Settings are listed at the top of `voice_openvoice.py`.

Licence: the OpenVoice code and converter weights are MIT. The speaker profile it ships and any data the weights were trained on were not checked beyond that; confirm before selling to others.

`python3 test_voice_openvoice.py` checks alignment, the profile-learning schedule, silence, falling behind, mute and resampling with a stand-in for the model.

## PersonaLive in Styles Plus (port 8005)
Answer Yes to PersonaLive in `setup-all.sh`, expose port 8005 and set `PERSONA_WORKER_URL` in the web app.
It is off without that setting. Its authors release it for academic research only: get permission before charging for it.
TensorRT is optional: answer Yes in `setup-all.sh`. To switch it off, set `PERSONA_ACCEL=none` in `/workspace/start-persona.sh`.
TinyVAE (faster decoder) is a second optional question; switch it off with `PERSONA_TINY_VAE=0`. It is not applied with TensorRT.
