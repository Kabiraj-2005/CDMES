#!/usr/bin/env bash
set -euo pipefail
# Run on Ubuntu 24.04 EC2, from the extracted project, as a non-root SSH user.
cd "$(dirname "$0")/.."
[[ -f .env ]] || { echo 'Create and configure .env before deploying.'; exit 1; }
grep -q '^CLOUD_MODE=aws$' .env || { echo 'Set CLOUD_MODE=aws first.'; exit 1; }
command -v node >/dev/null && node -e 'if (+process.versions.node.split(".")[0]<22) process.exit(1)' || { echo 'Install Node.js 22 or newer first.'; exit 1; }
npm ci --omit=dev
chmod 600 .env
APP_DIR=$(pwd); APP_USER=$(id -un); NODE=$(command -v node)
sudo tee /etc/systemd/system/cdems.service >/dev/null <<EOF
[Unit]
Description=CDEMS academic prototype
After=network-online.target
[Service]
Type=simple
User=$APP_USER
WorkingDirectory=$APP_DIR
EnvironmentFile=$APP_DIR/.env
ExecStart=$NODE $APP_DIR/src/server.js
Restart=on-failure
RestartSec=5
[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now cdems
sudo systemctl restart cdems
sudo systemctl status cdems --no-pager
printf '\nKeep port 3000 private. Use the SSH tunnel documented in docs/AWS_DEPLOYMENT.md.\n'
