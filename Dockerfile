FROM node:24-slim
WORKDIR /app
# Used by the AI editor to put an edited frame back into a video.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx esbuild src/app.js --bundle --minify --format=esm --outfile=public/bundle.js
CMD ["node", "server.js"]
