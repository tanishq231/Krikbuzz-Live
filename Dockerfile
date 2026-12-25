FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
ADD https://github.com/benbjohnson/litestream/releases/download/v0.5.20/litestream-0.5.20-linux-x86_64.tar.gz /tmp/litestream.tar.gz
RUN tar -xzf /tmp/litestream.tar.gz -C /usr/local/bin litestream && rm /tmp/litestream.tar.gz
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY web ./web
COPY litestream.yml /etc/litestream.yml
RUN mkdir -p /app/data
ENV PORT=4000
ENV BALL_DB_PATH=/app/data/krikbuzz.sqlite
EXPOSE 4000
# With a bucket set: restore the saved database, then run the app while copying every change out.
# A failed restore stops the start, so an empty database never replaces the backup.
CMD ["sh", "-c", "if [ -z \"$LITESTREAM_BUCKET\" ]; then exec node server/src/index.js; fi; litestream restore -if-db-not-exists -if-replica-exists \"$BALL_DB_PATH\" && exec litestream replicate -exec 'node server/src/index.js'"]
