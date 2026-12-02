FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    chromium \
    ffmpeg \
    fonts-liberation \
    fonts-noto-color-emoji \
    fonts-noto-cjk \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages packages
COPY apps apps
RUN npm ci --workspace @pangash/worker --workspace @pangash/capture-core --include-workspace-root \
  && npm run build -w @pangash/capture-core \
  && chmod +x /app/apps/worker/entrypoint.sh \
  && mkdir -p /home/node \
  && chown -R node:node /app /home/node

ENV PORT=8080 \
  CHROMIUM_PATH=/usr/bin/chromium \
  FFMPEG_PATH=ffmpeg \
  HOME=/home/node \
  TMPDIR=/tmp \
  XDG_CACHE_HOME=/tmp

USER node
EXPOSE 8080
WORKDIR /app/apps/worker
ENTRYPOINT ["/app/apps/worker/entrypoint.sh"]
