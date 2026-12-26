#!/bin/sh
if [ -n "$LITESTREAM_BUCKET" ]; then
  if litestream restore -if-db-not-exists -if-replica-exists "$BALL_DB_PATH" && node check-db.js; then
    exec litestream replicate -exec "node server/src/index.js"
  fi
  echo "BACKUP PROBLEM: starting with a fresh database and no backup"
  rm -rf "$BALL_DB_PATH" "$BALL_DB_PATH-wal" "$BALL_DB_PATH-shm" "$(dirname "$BALL_DB_PATH")/.$(basename "$BALL_DB_PATH")-litestream"
fi
exec node server/src/index.js
