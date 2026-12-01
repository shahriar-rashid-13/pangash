# Pangash Chromium sandbox with Chrome DevTools Protocol (CDP)
# Original Pangash image — not derived from Crikket or other AGPL sources.
FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    CDP_PORT=9222 \
    INTERNAL_CDP_PORT=9223 \
    USER_DATA_DIR=/tmp/pangash-chromium-profile \
    LANG=C.UTF-8

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates \
    chromium \
    curl \
    fonts-liberation \
    fonts-noto-color-emoji \
    socat \
  && rm -rf /var/lib/apt/lists/*

# Non-root user for the browser process
RUN groupadd --system pangash \
  && useradd --system --gid pangash --create-home --home-dir /home/pangash pangash \
  && mkdir -p /home/pangash/data /tmp/pangash-chromium-profile \
  && chown -R pangash:pangash /home/pangash /tmp/pangash-chromium-profile

COPY entrypoint.sh /usr/local/bin/pangash-chromium-entrypoint
RUN chmod +x /usr/local/bin/pangash-chromium-entrypoint

WORKDIR /home/pangash
USER pangash

EXPOSE 9222

HEALTHCHECK --interval=5s --timeout=3s --start-period=25s --retries=12 \
  CMD curl -fsS "http://127.0.0.1:${CDP_PORT}/json/version" || exit 1

ENTRYPOINT ["pangash-chromium-entrypoint"]
# Optional start URL / extra flags (headless + CDP flags live in the entrypoint)
CMD ["about:blank"]
