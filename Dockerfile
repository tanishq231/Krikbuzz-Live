FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY web ./web
RUN mkdir -p /app/data
ENV PORT=4000
ENV BALL_DB_PATH=/app/data/krikbuzz.sqlite
EXPOSE 4000
CMD ["node", "server/src/index.js"]
