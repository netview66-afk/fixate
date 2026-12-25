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

Sessions cost money while live. The limit is MAX_SECONDS in `.env`.



## Accounts and payments
Add a Paystack test key and your price per minute to `.env`. To give yourself test minutes, stop the server and run `sqlite3 data/app.db "UPDATE users SET credits=5000"`.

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
Up to 4 hours and MAX_UPLOAD_MB. Slow renders run as jobs. Automatic captions cover the first minute; AI edits stay at 10 seconds. A proxy in front must allow uploads this large.
