#!/usr/bin/env bash
set -euo pipefail

app=/home/ubuntu/material-team
release=/home/ubuntu/material-four-site

bash "$release/setup-sslip-https.sh"
install -m 644 "$release/chrome-extension.zip" "$app/public/chrome-extension.zip"
cd "$app"
sudo docker compose up -d --build
sudo docker compose ps
curl -fsS --max-time 15 https://106-55-7-68.sslip.io/healthz
printf '\nChrome connector: https://106-55-7-68.sslip.io/chrome-extension.zip\n'
