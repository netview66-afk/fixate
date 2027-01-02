# Live Studio

Proprietary software. All rights reserved: see LICENSE.

A browser editor for marketing photos and videos, driven by typed instructions, with a live camera mode.

Pages: `/` landing, `/signin.html`, `/editor.html`, `/studio.html` (live camera). Shared look: `public/app.css`.

Needs Node.js 24 or newer.

1. Copy `.env.example` to `.env` and add your key from platform.decart.ai
2. `npm install`
3. `npm start`, then open http://localhost:3000. For live camera mode you need a key from platform.decart.ai

## Video calls through OBS
1. Click "Open call window" and keep it visible (not minimised).
2. In OBS: Sources > + > Window Capture > choose "Call output".
3. Click "Start Virtual Camera".
4. In Zoom, Meet or Teams pick "OBS Virtual Camera".

WhatsApp calls work only from the desktop app, not a phone, where it lets you choose the OBS camera.

Voice: install a virtual audio cable (for example VB-CABLE), press "Send delayed voice to call" in the studio, choose "CABLE Input", then pick "CABLE Output" as the microphone in the call app. Adjust the delay until lips and voice match.

Customer care: tell the customer at the start that the video is AI-edited, and do not present yourself as another real person.

Sessions cost money while live. The limit is MAX_SECONDS in `.env`.



## Accounts and payments
Add a Stripe test key and your price per minute to `.env`. To give yourself test minutes, stop the server and run `sqlite3 data/app.db "UPDATE users SET credits=5000"`.

## Put it online (HTTPS)
On a server with Docker, point your domain at it, set `DOMAIN` and `BASE_URL=https://yourdomain` in `.env`, then run `docker compose up -d --build`. Back up the `data` folder.

## Admin
Set `ADMIN_KEY` (24+ random characters).
`curl -H "x-admin-key: KEY" https://yourdomain/api/admin/overview`
`curl -H "x-admin-key: KEY" -H "Content-Type: application/json" -d '{"email":"x@y.com"}' https://yourdomain/api/admin/ban`

If you ran an earlier version, delete the `data` folder first: the database layout changed.

Signed-in marketing users can instead publish a template link. Templates are stored in `data/app.db`; only their owner can change or turn them off. Representatives send finished ads for approval and can download only approved ones.

**Video ads** (`/video.html`): joins up to 10 clips (90 seconds) with captions, fades, music and the brand logo, recorded in the browser.

**Customer chat test** (`/chat.html`): Claude picks which approved answer fits and the reply is that text, word for word; otherwise it hands over to a person. Needs `ANTHROPIC_API_KEY`. 

**WhatsApp** (one Meta app, any number of businesses): fill in the `WHATSAPP_*` settings, create the owner account before sharing the site, set the Meta webhook to `https://your-domain/api/whatsapp/webhook` and subscribe to `messages`. Save the answers and reply to handovers at `/inbox.html`. Messages are deleted after 30 days.

**Talk page** (`/talk.html`): a drawn character reads out approved answers. Set `TALK_PAGE=on`, then share the link in WhatsApp.

Representatives can also open `/video.html?t=<template id>` (linked from the template page) to send videos for approval. Videos are stored in `data/videos`.

The AI editor can save a file and its layers to a link for teammates who have accounts. Each person keeps their newest 10 (30 MB each), in `data/projects`.

**Teams** (`/team.html`): owners invite marketing and representatives, who accept with a verified email (needs email set up). Marketing works on the owner’s templates, approvals and WhatsApp inbox.

## Personal video tools
See `faceless/README.md`.

## AI editor layers
"Add as new layer" asks Gemini for the item alone on a flat backdrop (same price as a photo edit), and the browser cuts it out.
Moving, resizing, text, your own pictures and export are free. Layers are saved in the browser (IndexedDB), not on the server.
Crop or rotate the picture before adding layers: exact and AI edits change only the base picture.

## Animation
Pause, "Add keyframe", change time, drag the layer. Or type "fade it in, then slide it to the top right over 2s". Free; video only.

## Selections (photos)
Type "blur the background", "brighten only the face" or "make the sky warmer". Finding a new area costs one photo edit; reusing it is free.

## AI planner
Type any request in the top box. Gemini turns it into steps (only your words and layer names are sent for planning). Free plans run at once; paid ones wait for "Run these steps".

## Brand ads
In the AI editor, open “Brand ads” to make all three sizes from the open picture, or “Versions for other countries” for localised files (the former /ads.html; videos are finished on the server). On /brand.html, marketing sets the kit, currency and number format, ticks what representatives may change, and saves a template file; representatives open it, fill in the open boxes and pick an approved offer. Typed editor commands are English only for now. Downloads square, story and landscape PNGs. Free, runs in the browser. The kit (name, colours, logo, font file, approved offers, order line) is saved in this browser; in the AI editor type "add our logo and the holiday offer" to use it on a photo or video. The lock is a convenience, not security: anyone can edit the kit.

## More than one business
`curl -H "x-admin-key: KEY" -H "Content-Type: application/json" -d '{"email":"owner@shop.com","phoneId":"123","token":"...","number":"234..."}' https://yourdomain/api/admin/business`
Each business gets its own answers, inbox and talk link. Every number must be reachable by your Meta app. Access tokens are stored in `data/app.db`, so protect that folder and its backups.
Email alerts for waiting customers need `EMAIL_API_KEY`, `EMAIL_FROM` and `BASE_URL`.

"Pop it in", "with a bounce" and "with overshoot" shape animations. Selection edits now add up and cannot be dragged out of place.

Brush: pick a selection layer, then paint its edit in or away. Free; undo removes one stroke.

Timeline (video): drag a bar to move a layer in time, pull its ends to trim, drag a yellow diamond to retime a keyframe. Arrow keys work on each.

Animated text (video): "bring the headline in word by word" or "letter by letter"; add "fade" to fade instead of pop. Up to 20 layers in all.

## Ads from the prompt box
Attach a product photo and type, for example, "Use the photo I added as the product picture and make a video ad…". The app plans the words and scene (free), shows the cost, makes the picture, waits for approval, then animates it (5 seconds, 9:16 or 16:9) and lays the words over it. Numbers that were not typed are dropped from the words.

## People in a video scene
Open "Put people into a video scene" (`/cast.html`, also linked from the editor’s video tools). One to three people clips go over a picture or video background, with soft edges, a colour tint and a ground shadow. Runs on the device, up to 60 seconds, real time. Without a green screen it uses MediaPipe’s selfie segmenter, which is weaker on full-body shots.

## Video background removal
In the AI editor, open “Remove the background behind people” (video only). Free and on the device; the tool (MediaPipe) is downloaded from jsDelivr and Google on first use.

Masks: the brush works on any layer. You can also type "make the logo a circle", "round the corners of it" or "restore the logo".

Colour: sliders change any layer and can be changed again. On photos, "Add colour adjustment layer" adjusts the whole picture. Or type "increase contrast of the logo".

Videos can be 60 seconds and 100 MB (`MAX_UPLOAD_MB`) for layers, text, sound, captions, timeline and export. AI edits stay at 10 seconds and 18 MB.

Join clips: the editor can join up to 10 clips (60 seconds in total) with optional music, then open the result.

Transitions between joined clips: cut, cross-fade, fade through black or slide.

## Put it on an object
Type “put our logo on the cup and follow it”. Gemini finds the cup in the current frame (`STUDIO_LOCATE_CREDITS`); following happens in the browser, free.

## Uploads
Large files are uploaded once to `data/uploads` and removed after two hours unused, or on restart. A reverse proxy must allow request bodies of at least `MAX_UPLOAD_MB`.

## Long videos

`/long.html` uploads a video in pieces and edits it on the server with ffmpeg (cuts, text, logo, music). Files up to `LONG_MAX_GB` (default 4) are stored in `data/long`; one export runs at a time. Up to 4 hours and MAX_UPLOAD_MB. Slow renders run as jobs. Automatic captions cover the first minute; AI edits stay at 10 seconds. A proxy in front must allow uploads this large.

## Saved projects

The editor keeps projects in the browser. Signed-in people can also save them to their account (`data/saved`), up to `SAVED_MAX_MB` each (default 500) and 120 MB per project.

## Backups

Set `BACKUP_DIR` to a folder outside `data/`, ideally on another disk (with Docker, mount it as a volume). A backup runs at start-up and daily: 7 days of database snapshots, and stored files (deleted ones are kept 30 days). Long videos are not included. To restore, stop the app and run `BACKUP_DIR=/path node restore.js YYYY-MM-DD`.

## Stripe webhook (required)
In the Stripe dashboard add a webhook endpoint `https://your-domain/api/stripe/webhook` for `checkout.session.completed` and `checkout.session.async_payment_succeeded`, then put its signing secret in `STRIPE_WEBHOOK_SECRET`. Do this for test and live modes.

## Ad order codes
Make ads in the editor, tick some, press "Order links". Each link opens WhatsApp with that ad's code; the panel counts the different people who sent it. Needs a connected WhatsApp business number.

## Deterministic pipeline
`node pipeline.js recipe.json out/ clip.mp4 photo.jpg`
Recipe: `{"ops":[{"op":"crop","aspect":"9:16"},{"op":"text","text":"Sale today"},{"op":"fade","out":0.5}]}`
All ops and limits are in `OPS` in pipeline.js. File paths are relative to the recipe.
Masks: white marks the area (replace) or the subject (behind, focus), same shape as the picture. A matte video works for moving subjects. `ai` (photos, first step) needs GEMINI_API_KEY; answers are kept in `.ai-cache` beside the recipe.
A mask can also be `{"box":[x,y,w,h],"follow":true}`. In the editor, "Save selection masks" downloads photo selections for use here.
Layer: `{"op":"layer","file":"logo.png","keys":[{"t":0,"x":0.2},{"t":2,"x":0.8,"yaw":360,"ease":"smooth"}]}`. Keys: t, x, y, scale, turn, tilt, yaw, opacity. Add `"follow":{"box":[x,y,w,h]}` to track.
Particles: `{"op":"layer","particles":"snow"|"confetti"|"sparks","count":150,"seed":1}`.
Find an object: `"mask":{"find":"the red bottle","follow":true}` (needs GEMINI_API_KEY).
Text also takes `color`, `box` (colour or "none"), `font` (file), `from` and `to` (seconds).
All sizes: add `"sizes":["1:1","9:16","4:5","16:9"]`; `"reframe"` is "blur" (default), "pad" or "crop".
Photos to video: add `"slides":{"seconds":3}` and pass several photos.
## Ad extras
`node ads.js recipe.json out/ clips...`
- Join: `"join":{"transition":"fade"}` (also fadeblack, slideleft).
- Steps: `{"op":"captions","file":"c.srt"}`, `{"op":"voice","file":"v.mp3","at":1}`, `{"op":"price","now":"₦5,000","old":"₦9,000"}`, `{"op":"qr","text":"https://wa.me/234..."}`.
- `"endcard":{"text":"Order on WhatsApp","qr":"https://wa.me/234...","seconds":3}` (videos).
- `"brand":{"color":"#ffffff","box":"#0044aa","font":"f.ttf","logo":"logo.png"}`
- `"rows":"products.csv"` fills `{column}` names; an `input` column picks each file. Languages: one row each.
- `"export":{"format":"jpg"|"gif","maxMB":5}`

`/make.html`: type the ad you want, check the plan, download. Needs sign-in and GEMINI_API_KEY.

## Scenes and overlays (live camera)
Camera, product, starting soon and be right back, with name, product, price, link and logo. They are part of the picture, so streams, calls and recordings carry them. Break scenes mute streams and calls, not the local recording.

## Live with or without a filter
In the studio, "Choose your look" starts with **No filter**: your real camera goes straight to the picture, for a live or a video call, with no AI. It uses no credits, has no time limit, and your voice is not delayed (the delay used to match an AI picture is set to 0 and put back when you stop). Every other tile (Styles, Styles Plus, Photo, Character) is the filtered version. Scenes, overlays, subtitles and Talk by typing work in both.

## Talk by typing (no microphone)
Studio, Scenes and overlays, "Talk by typing". Tick "I am typing, not speaking" and the microphone is never opened; what you type is shown on the video and spoken into your stream or call. Big quick-phrase buttons say a phrase in one tap (add, remove). Under "What they said", **Listen to the call** (share the call's browser tab with its sound) or type what they said, and the AI suggests four replies: tap one to say it, **Edit** to change it first, or type your own. Tab finishes what you are typing from suggestions, your recent messages, your quick phrases and common phrases. Suggestions cost `REPLY_CREDITS_5MIN` credits (default 3) per five minutes; listening uses the AI subtitles charge; speaking costs `SPEAK_CREDITS` per message.

## Live selling
In the studio, open "Live selling", add your WhatsApp number, then type "pin Red bag for ₦5,000". Viewers use the /live/ link. BASE_URL must be your public address.

While you are live, each comment in the feed has an **Answer** button: one tap puts the pinned product, its price and your order link on the picture, and a question from your viewer page gets the same answer there (unless it already has a reply). Under "After your live", **Live summary** shows the last 6 hours, 24 hours or 7 days: link opens, questions, orders, paid (confirmed by Paystack), what sold, who to message about an unpaid order, and who to thank. "Copy summary" gives the same as plain text.

## Lip sync
While live, the page compares movement in the camera and the edited video and sets the delay for your own microphone. It needs some movement to measure. AI voice audio is not adjusted.
With your own GPU styles engine (redeploy `gpu/worker.py`), each frame carries its capture time and the voice follows it, checked against the movement measurement.
JoyAI (redeploy `gpu/joy_gateway.py`) uses frame timing too: the JoyAI server sends `t_capture_ms` back in the `output_frame` message before each picture, and the gateway passes it on. On a pod that is already installed, run `update-gateway.sh` (a few seconds, Joy is not restarted); new installs get it from `setup.sh`. Its log lists the fields JoyAI returns.
Recordings hold your voice back by the same delay as calls and streams, so the recorded voice lines up with the recorded picture.

Steady sync (styles engines that return capture times): tick the box and set a delay a little above the usual video delay. Picture and voice are both held to it.
Steady sync is on by default and chooses its own delay from recent frame timing.

## Card payments in live sales (Stripe)
Sellers with prices in $, £ or € can take card payments from anywhere. Naira prices keep the Paystack button.
1. In your Stripe dashboard turn on **Connect** (Express accounts) and use the same `STRIPE_SECRET_KEY` as for credits. Start with a test key.
2. In the studio, open "Live selling" → payments → **Connect card payments**. Stripe opens in a new tab (the live keeps running here) where the seller adds their details. They are paid straight into their own Stripe account and pay Stripe's fee; `LIVE_FEE_PERCENT` is what this site keeps.
3. The viewer page then shows **Pay by card** for a pinned $, £ or € price. An order counts as paid only after Stripe confirms the amount and currency. The receipt page, the seller's screen and (optionally) the webhook all look it up, so a buyer who closes the tab is still found.
Add a second webhook in Stripe for the same address (`/api/stripe/webhook`), set to listen to **events on Connected accounts**, with `checkout.session.completed` and `checkout.session.async_payment_succeeded`. Put its signing secret in `STRIPE_CONNECT_WEBHOOK_SECRET`. Without it, a buyer who closes the tab is only marked paid while the seller has the studio open.

Not yet tested with real money: try a test-mode sale first. Refunds and disputes are handled in the seller's Stripe dashboard.

## Selling on several platforms at once

- One stream goes to every platform you tick, and the studio shows each one as sending or dropped. "Sending" does not mean the platform has you on air, so check its own page.
- Under Live selling, copy a separate order link for each platform (`/b/yourname/tt` for TikTok and so on). Orders placed on the viewer page then show where the buyer came from, and the live summary counts them per platform. Orders sent by WhatsApp are not counted this way.
- The comment list reads Twitch chat, YouTube chat (needs `YOUTUBE_API_KEY`) and questions from your viewer page. It does not read Facebook, Instagram or TikTok comments.
- YouTube allows a limited number of chat reads a day, shared by every seller on the site. Each read costs 5 units and the studio reads at most every 10 seconds, so the default 10,000 units last about five and a half hours of reading in total.
- All platforms get the same picture.

