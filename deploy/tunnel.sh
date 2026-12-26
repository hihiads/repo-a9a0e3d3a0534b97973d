#!/bin/bash
# Run on the AWS server as root: connects it to Cloudflare, so visitors reach it over HTTPS without an open port.
# It adds only the test address proba.transitly.eu; transitly.eu keeps pointing where it did.
set -euo pipefail
export HOME=/root
if ! command -v cloudflared >/dev/null; then
  curl -fsSLo /tmp/cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
  dpkg -i /tmp/cloudflared.deb && rm /tmp/cloudflared.deb
fi
# Prints a link: open it, sign in to Cloudflare and choose transitly.eu
[ -f /root/.cloudflared/cert.pem ] || cloudflared tunnel login

tunnel_id() { cloudflared tunnel list --name transitly --output json | python3 -c 'import json,sys; print("".join(t["id"] for t in json.load(sys.stdin) or []))'; }
id=$(tunnel_id)
if [ -z "$id" ]; then cloudflared tunnel create transitly; id=$(tunnel_id); fi
mkdir -p /etc/cloudflared
cat > /etc/cloudflared/config.yml <<CONFIG
tunnel: $id
credentials-file: /root/.cloudflared/$id.json
ingress:
  - hostname: transitly.eu
    service: http://127.0.0.1:80
  - hostname: "*.transitly.eu"
    service: http://127.0.0.1:80
  - service: http_status:404
CONFIG
cloudflared tunnel ingress validate
[ -f /etc/systemd/system/cloudflared.service ] || cloudflared service install
systemctl restart cloudflared
cloudflared tunnel route dns transitly proba.transitly.eu
echo
echo "GOTOVO: https://proba.transitly.eu"
