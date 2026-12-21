#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")"
python3 -c 'import sys; assert sys.version_info >= (3,10)'
command -v ollama >/dev/null
ollama pull "${MODEL:-llama3.2:3b}"
mkdir -p "$HOME/.mailos"
install -m 700 mailos.py "$HOME/.mailos/mailos.py"
install -m 700 document.py "$HOME/.mailos/document.py"
echo 'Pair with python3 ~/.mailos/mailos.py --pair https://your-worker.workers.dev'
