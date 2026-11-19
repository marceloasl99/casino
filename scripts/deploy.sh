#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"

cd "$APP_DIR/frontend"
npm ci
npm run build

cd "$APP_DIR/backend"
npm ci
./node_modules/.bin/prisma generate
npm run build
./node_modules/.bin/prisma migrate deploy

echo "Builds e migrações prontos. Reinicie o serviço pelo supervisor do ambiente."
