#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
npm install --omit=dev
rm -f function.zip
zip -qr function.zip index.js package.json node_modules
echo "Created: $(pwd)/function.zip"
