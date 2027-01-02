#!/bin/bash
# Run on the AWS server as root; running it again is safe. It installs two programs:
#   transitly-update   publishes the newest main, built by a user of its own that can only write to its own folder
#   transitly-upgrade  every night installs new versions of Node 22 and cloudflared
# If Transitly does not start afterwards, everything is put back.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Pokreni sa sudo."; exit 1; }
export HOME=/root
umask 022
HOME_DIR=/opt/transitly
BUILD_DIR=/opt/transitly-build
UPDATE=/usr/local/bin/transitly-update

# A build already running has to finish first
systemctl stop transitly-update.timer 2>/dev/null || true
while [ "$(systemctl show -p ActiveState --value transitly-update.service)" = activating ]; do sleep 2; done
trap 'systemctl start transitly-update.timer 2>/dev/null || true' EXIT

id transitly-build >/dev/null 2>&1 || useradd --system --create-home --home-dir "$BUILD_DIR" --shell /usr/sbin/nologin transitly-build
chmod 750 "$BUILD_DIR"
if [ -f "$UPDATE" ] && [ ! -f "$UPDATE.before" ]; then cp -p "$UPDATE" "$UPDATE.before"; fi

cat > "$UPDATE.new" <<'SCRIPT'
#!/bin/bash
# Publishes the newest main; "transitly-update force" rebuilds the same version. A failed build leaves the running one alone.
set -euo pipefail
REPO=https://github.com/hihiads/transit-atlas
BUILD=/opt/transitly-build
cd /opt/transitly
newest=$(git ls-remote "$REPO" refs/heads/main | cut -f1)
[ -n "$newest" ]
if [ "$newest" = "$(cat version 2>/dev/null)" ] && [ "${1:-}" != force ]; then exit 0; fi
turnstile=$(sed -n 's/^VITE_TURNSTILE_SITE_KEY=//p' /etc/transitly.env)
# Packages run their own code while building, so the build gets its own user and may write only to its folder.
# When the unit ends, systemd also stops anything the build left running.
systemd-run --quiet --wait --pipe --collect -p User=transitly-build -p NoNewPrivileges=true -p PrivateTmp=true \
  -p ProtectSystem=strict -p ReadWritePaths="$BUILD" -p ProtectProc=invisible -p WorkingDirectory="$BUILD" \
  --setenv=HOME="$BUILD" --setenv=NODE_OPTIONS=--max-old-space-size=1536 --setenv=VITE_TURNSTILE_SITE_KEY="$turnstile" \
  /bin/bash -euc "
  rm -rf next
  git clone -q --depth 1 --branch main $REPO next
  cd next
  npm ci --include=dev --no-audit --no-fund
  npm run build"
built=$(runuser -u transitly-build -- git -C "$BUILD/next" rev-parse HEAD | grep -xE '[0-9a-f]{40}')
rm -rf next
mv "$BUILD/next" next
# The app can read its files but not change them
chown -hR root:root next
rm -rf previous
if [ -d app ]; then mv app previous; fi
mv next app
systemctl restart transitly
echo "$built" > version
SCRIPT

cat > /usr/local/bin/transitly-upgrade <<'SCRIPT'
#!/bin/bash
# Newest Node 22 and cloudflared. Each is restarted only when its version changed.
set -euo pipefail
healthy() { for _ in $(seq 60); do curl -fsS -m 5 -o /dev/null http://127.0.0.1/api/health 2>/dev/null && return 0; sleep 2; done; return 1; }

node_upgrade() {
  local sums name version work
  sums=$(curl -fsS https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt) || return 1
  sums=$(grep -E '^[0-9a-f]{64}  node-v22\.[0-9]+\.[0-9]+-linux-x64\.tar\.gz$' <<< "$sums") || return 1
  name=${sums#*  }; version=${name#node-}; version=${version%-linux-x64.tar.gz}
  [ "$version" != "$(node -v)" ] || return 0
  work=$(mktemp -d)
  if ! { curl -fsSLo "$work/$name" "https://nodejs.org/dist/$version/$name" && (cd "$work" && sha256sum -c <<< "$sums"); }; then rm -rf "$work"; return 1; fi
  cp -p /usr/local/bin/node /usr/local/bin/node.before
  tar -xzf "$work/$name" -C /usr/local --strip-components=1 --no-same-owner || { mv -f /usr/local/bin/node.before /usr/local/bin/node; rm -rf "$work"; return 1; }
  rm -rf "$work"
  systemctl restart transitly
  healthy || { mv -f /usr/local/bin/node.before /usr/local/bin/node; systemctl restart transitly; echo "Node $version ne radi, vracen stari"; return 1; }
}

cloudflared_upgrade() {
  command -v cloudflared >/dev/null || return 0
  local before
  before=$(cloudflared --version)
  apt-get update -q -o Dir::Etc::sourcelist=sources.list.d/cloudflared.list -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=0 || return 1
  DEBIAN_FRONTEND=noninteractive apt-get install -y -q --only-upgrade -o DPkg::Lock::Timeout=300 cloudflared || return 1
  [ "$before" = "$(cloudflared --version)" ] || systemctl restart cloudflared
}

failed=0
node_upgrade || { echo "Node nije azuriran"; failed=1; }
cloudflared_upgrade || { echo "cloudflared nije azuriran"; failed=1; }
exit $failed
SCRIPT
chmod 755 /usr/local/bin/transitly-upgrade "$UPDATE.new"

mkdir -p -m 755 /usr/share/keyrings
curl -fsSLo /usr/share/keyrings/cloudflare-public-v2.gpg https://pkg.cloudflare.com/cloudflare-public-v2.gpg
echo 'deb [signed-by=/usr/share/keyrings/cloudflare-public-v2.gpg] https://pkg.cloudflare.com/cloudflared any main' > /etc/apt/sources.list.d/cloudflared.list
cat > /etc/systemd/system/transitly-upgrade.service <<'UNIT'
[Unit]
Description=Install new versions of Node and cloudflared
[Service]
Type=oneshot
ExecStart=/usr/local/bin/transitly-upgrade
UNIT
cat > /etc/systemd/system/transitly-upgrade.timer <<'UNIT'
[Timer]
OnCalendar=*-*-* 02:40 UTC
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload

# The app keeps its own data in transitly-cache; the folders around it belong to root
mkdir -p "$HOME_DIR/transitly-cache"
chown transitly:transitly "$HOME_DIR/transitly-cache"
chown root:root "$HOME_DIR"
chmod 755 "$HOME_DIR"
mv -f "$UPDATE.new" "$UPDATE"

undo() {
  echo "NIJE USPJELO, vracam kako je bilo."
  chown transitly:transitly "$HOME_DIR"
  if [ -f "$UPDATE.before" ]; then cp -p "$UPDATE.before" "$UPDATE"; fi
  if [ "${1:-}" = started ] && [ -d "$HOME_DIR/previous" ]; then
    rm -rf "$HOME_DIR/app"
    mv "$HOME_DIR/previous" "$HOME_DIR/app"
    systemctl restart transitly
  fi
  exit 1
}
# This script may itself be arriving on stdin (curl | bash), so the programs below must not read it
echo "Gradim stranicu, oko dvije minute..."
"$UPDATE" force < /dev/null > /var/log/transitly-harden.log 2>&1 || { tail -5 /var/log/transitly-harden.log; undo; }
live=
for _ in $(seq 60); do
  if curl -fsS -m 5 -o /dev/null http://127.0.0.1/api/health 2>/dev/null; then live=yes; break; fi
  sleep 2
done
[ -n "$live" ] || undo started
systemctl enable -q --now transitly-upgrade.timer
transitly-upgrade < /dev/null || echo "Azuriranje ce se ponoviti nocas."
rm -rf "$HOME_DIR/.npm"

echo
echo "GOTOVO. Node $(node -v), $(cloudflared --version 2>/dev/null || echo 'cloudflared jos nije instaliran')"
echo "Automatske sigurnosne nadogradnje Ubuntua: $(systemctl is-enabled unattended-upgrades 2>/dev/null || echo 'NISU UKLJUCENE')"
if [ -f /var/run/reboot-required ]; then echo "Ubuntu ceka ponovno pokretanje (sudo reboot)."; fi
