#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
npm install
rm -rf dist function.zip
npm run build
(cd dist && zip -q ../function.zip index.js)
echo "Created compact bundle: $(pwd)/function.zip"
