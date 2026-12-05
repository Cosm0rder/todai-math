#!/bin/bash
# 東大数学スペースの最新ビルドを GitHub Pages へ再デプロイする
# 使い方: bash deploy.sh "コミットメッセージ"
set -euo pipefail
SRC="$HOME/workspace/ts-spaces/dong-da-shu-xue-wen-ti-toda-an"
cd "$(dirname "$0")"
cp "$SRC/index.html" ./index.html
cp "$SRC/icon.webp" ./icon.webp
rm -rf ./assets
cp -r "$SRC/assets" ./assets
git add -A
if git diff --cached --quiet; then
  echo "変更なし。再デプロイ不要です"
  exit 0
fi
git commit -m "${1:-スペースの最新ビルドを反映}"
git push origin main
echo "プッシュ完了。GitHub Pages の反映には1〜2分かかります"
