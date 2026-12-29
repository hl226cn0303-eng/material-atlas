#!/usr/bin/env bash
set -euo pipefail

domain=106-55-7-68.sslip.io
site=/etc/nginx/sites-available/material-atlas
challenge=/var/www/material-atlas-acme

sudo apt-get update
sudo apt-get install -y certbot nginx
sudo install -d -m 755 "$challenge/.well-known/acme-challenge"
if [ -f "$site" ]; then
  sudo cp -a "$site" "$site.before-https"
fi

sudo tee "$site" >/dev/null <<EOF
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name $domain;
    client_max_body_size 30m;

    location /.well-known/acme-challenge/ {
        root $challenge;
    }

    location / {
        proxy_pass http://127.0.0.1:4180;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }
}
EOF
sudo ln -sfn "$site" /etc/nginx/sites-enabled/material-atlas
sudo nginx -t
sudo systemctl reload nginx

sudo certbot certonly --webroot -w "$challenge" -d "$domain" \
  --non-interactive --agree-tos --register-unsafely-without-email

sudo tee "$site" >/dev/null <<EOF
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name $domain;
    location /.well-known/acme-challenge/ { root $challenge; }
    location / { return 308 https://\$host\$request_uri; }
}
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name $domain;
    ssl_certificate /etc/letsencrypt/live/$domain/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$domain/privkey.pem;
    client_max_body_size 30m;
    location / {
        proxy_pass http://127.0.0.1:4180;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }
}
EOF
sudo install -d -m 755 /etc/letsencrypt/renewal-hooks/deploy
printf '%s\n' '#!/bin/sh' 'systemctl reload nginx' | sudo tee /etc/letsencrypt/renewal-hooks/deploy/reload-material-atlas-nginx >/dev/null
sudo chmod 755 /etc/letsencrypt/renewal-hooks/deploy/reload-material-atlas-nginx
sudo nginx -t
sudo systemctl reload nginx
curl -fsS "https://$domain/healthz"
printf '\nHTTPS ready: https://%s/\n' "$domain"
