#!/bin/zsh
set -eu
cd -- "${0:A:h}"
path=( "$HOME"/.local/opt/node-*/bin(N) /opt/homebrew/bin /usr/local/bin $path )
if ! command -v node >/dev/null 2>&1 || ! node -e "process.exit(Number(process.versions.node.split('.')[0]) < 24 ? 1 : 0)"; then
  print -r -- "Установи Node.js версии 24 или новее и повтори запуск."
  exit 1
fi
if [[ ! -x node_modules/.bin/tsx ]]; then
  npm ci --no-audit --no-fund
fi
if [[ ! -f dist/index.html ]]; then
  npm run build
fi
exec node scripts/start-local.mjs
