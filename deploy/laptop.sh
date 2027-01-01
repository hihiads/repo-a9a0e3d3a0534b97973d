#!/bin/bash
# Run as root on a computer in Croatia (Linux Mint/Ubuntu/Debian). ZET answers only Croatian networks, so this computer
# takes ZET's public files and sends them to the Transitly server over HTTPS (through Cloudflare).
# It also keeps the positions and every night learns from them how fast vehicles drive and how long they stand (laptop-learn.mjs).
# Every connection goes out from here; nothing on this computer or the router is opened. Remove it: laptop.sh --remove
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Pokreni sa: sudo bash $0"; exit 1; }
KEY=/etc/transitly-zet.key
DNS=/etc/systemd/resolved.conf.d/cloudflare.conf
STATE=/var/lib/transitly-zet
CODE=8f997409ae8c45ab6f369013d6746df993e373e3 # the commit that laptop-learn.mjs and the server's own position code are taken from
NODE=v22.24.0 NODE_SHA=d97f6cf3dcda8aac8401ffc168b0e6b6debb387a10816752e40e4bc88de33fa2
SLEEP="sleep.target suspend.target hibernate.target hybrid-sleep.target"

if [ "${1:-}" = --remove ]; then
  systemctl disable --now transitly-zet transitly-zapisi.timer transitly-uci.timer 2>/dev/null || true
  rm -rf /opt/transitly "$STATE" /var/lib/private/transitly-zet
  rm -f /etc/systemd/system/transitly-{zet,zapisi,uci}.{service,timer} /usr/local/bin/transitly-zet "$KEY" "$DNS"
  systemctl unmask $SLEEP
  systemctl daemon-reload
  systemctl try-restart systemd-resolved
  echo "Maknuto. Vatrozid i automatske zakrpe ostaju ukljuceni."
  exit 0
fi

if [ ! -s "$KEY" ]; then
  read -rsp "Kljuc sa servera (ne vidi se dok lijepis): " key < /dev/tty; echo
  key=$(grep -oE '[0-9a-f]{64}' <<< "$key" | head -1) || { echo "To nije kljuc (64 znaka, 0-9 i a-f). Nista nije promijenjeno."; exit 1; }
  (umask 077; echo "Authorization: Bearer $key" > "$KEY")
  unset key
fi

echo "Instaliram curl, vatrozid i automatske sigurnosne zakrpe..."
apt-get update -q
DEBIAN_FRONTEND=noninteractive apt-get install -y -q curl ca-certificates unzip xz-utils ufw unattended-upgrades
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades

# Nobody can connect to this computer, not even from the home network
ufw default deny incoming
ufw default allow outgoing
ufw --force enable

# Encrypted Cloudflare DNS that refuses known malware addresses; without encryption support on the network it still works
if systemctl is-active -q systemd-resolved; then
  mkdir -p "$(dirname "$DNS")"
  printf '[Resolve]\nDNS=1.1.1.2#security.cloudflare-dns.com 1.0.0.2#security.cloudflare-dns.com\nDomains=~.\nDNSOverTLS=opportunistic\n' > "$DNS"
  systemctl restart systemd-resolved
fi

# The computer must not fall asleep, with the lid closed either
systemctl mask $SLEEP

cat > /usr/local/bin/transitly-zet <<'PROGRAM'
#!/bin/bash
# Every 10 s: ZET's live positions to Transitly. Every 10 min: ZET's announcements. The timetable only when the server does not have the current one.
set -uo pipefail
zet=https://www.zet.hr
site=https://transitly.eu/api/zet-feed
cd "$(mktemp -d)" || exit 1
from_zet() { curl -fsS --proto =https -A 'Transitly/1.0 (+https://transitly.eu)' "$@"; }
to_site() { curl -fsS --proto =https -H "@$CREDENTIALS_DIRECTORY/key" "$@"; }
# The night's learned table; the server forgets it when it restarts, so it is sent again every half hour
learned() {
  [ -s "$STATE_DIRECTORY/learned.json" ] && gzip -c "$STATE_DIRECTORY/learned.json" |
    to_site -m 60 -H 'Content-Type: application/json' -H 'Content-Encoding: gzip' --data-binary @- "$site/learned"
}
# Keep this file for learning, unless the disk is nearly full or nobody has collected the earlier ones
keep() {
  mkdir -p "$STATE_DIRECTORY/live"
  [ "$(ls "$STATE_DIRECTORY/live" | wc -l)" -lt 1000 ] && [ "$(df --output=avail -k "$STATE_DIRECTORY" | tail -1)" -gt 3000000 ] &&
    cp live "$STATE_DIRECTORY/live/part" && mv "$STATE_DIRECTORY/live/part" "$STATE_DIRECTORY/live/$EPOCHSECONDS"
}
header() { tr -d '\r' < headers | sed -n "s/^$1: //Ip" | tail -1; }

timetable() {
  from_zet -m 300 --max-filesize 67108864 -D headers -o zet.zip "$zet/gtfs-scheduled/latest" &&
    to_site -m 600 -H 'Content-Type: application/zip' -H "X-Zet-Etag: $(header etag)" -H "X-Zet-Last-Modified: $(header last-modified)" \
      -T zet.zip -X POST "$site/schedule" && echo "Vozni red poslan"
  rm -f zet.zip
}

# ZET's announcements: the RSS feeds its home page links to
news() {
  local path sent=0
  while read -r path; do
    case $path in *://*|//*|*[[:space:]]*) continue ;; /*) ;; *) path=/$path ;; esac
    from_zet -m 20 --max-filesize 2097152 -o news "$zet$path" &&
      to_site -m 20 -H 'Content-Type: application/rss+xml' -H "X-Zet-Path: $path" --data-binary @news "$site/news" && sent=$((sent + 1))
  done < <(from_zet -m 20 -L --max-redirs 3 --proto-redir =https --max-filesize 4194304 "$zet/" | grep -oiE "href=[\"'][^\"']*rss[^\"']*" |
    sed -E "s/^href=[\"']//I; s/&amp;/\&/g; s#^https?://(www\.)?zet\.hr##I" | sort -u | head -3)
  echo "Obavijesti: poslano RSS-ova $sent"
}

latest='' check=0 retry=0 state='' newsat=0
while true; do
  pause=10 start=$EPOCHSECONDS
  if ! from_zet -m 20 --max-filesize 8388608 -o live "$zet/gtfs-rt-protobuf"; then
    now="ZET ne odgovara" pause=60
  elif ! has=$(gzip -c live | to_site -m 20 -H 'Content-Type: application/x-protobuf' -H 'Content-Encoding: gzip' --data-binary @- "$site/live"); then
    now="Transitly ne prima podatke" pause=60
  else
    now="Radi: polozaji se salju"
    keep
    if ((SECONDS >= check)); then
      latest=$(from_zet -m 20 -I "$zet/gtfs-scheduled/latest" | tr -d '\r' | sed -n 's/^etag: //Ip' | tail -1)
      check=$((SECONDS + 1800))
      learned &
    fi
    if [ -n "$latest" ] && [ "$has" != "$latest" ] && ((SECONDS >= retry)); then
      timetable &
      retry=$((SECONDS + 1200))
    fi
  fi
  if ((SECONDS >= newsat)); then
    news &
    newsat=$((SECONDS + 600))
  fi
  [ "$now" = "$state" ] || echo "$now"
  state=$now
  # The pause counts from the start of the round, so that a slow transfer does not stretch it
  rest=$((pause - EPOCHSECONDS + start))
  sleep $((rest < 1 ? 1 : rest > pause ? pause : rest))
done
PROGRAM
chmod 755 /usr/local/bin/transitly-zet

# Its own user without a home, and no way to reach the computers on the home network
LOCKED="User=transitly-zet
DynamicUser=yes
StateDirectory=transitly-zet
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
RestrictNamespaces=yes
CapabilityBoundingSet=
$(systemctl is-active -q systemd-resolved && echo "IPAddressDeny=10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 169.254.0.0/16 fe80::/10 fc00::/7")"
cat > /etc/systemd/system/transitly-zet.service <<UNIT
[Unit]
Description=ZET podaci za Transitly
After=network-online.target
Wants=network-online.target
[Service]
ExecStart=/usr/local/bin/transitly-zet
LoadCredential=key:$KEY
$LOCKED
MemoryMax=200M
Restart=always
RestartSec=30
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable transitly-zet
systemctl restart transitly-zet

# Learning. If something here fails, the positions above are still sent.
# A plain subshell, not "if" or "&&": bash would ignore errors inside those.
set +e
(
  set -e
  [ "$(uname -m)" = x86_64 ] || { echo "Ucenje radi samo na 64-bitnom Intel/AMD racunalu."; exit 1; }
  work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
  curl -fsS --proto =https -m 600 -o "$work/node.tar.xz" "https://nodejs.org/dist/$NODE/node-$NODE-linux-x64.tar.xz"
  echo "$NODE_SHA  $work/node.tar.xz" | sha256sum -c --quiet
  mkdir -p "$work/new/node"
  tar -xJf "$work/node.tar.xz" -C "$work/new/node" --strip-components=1 --no-same-owner
  for file in package.json deploy/laptop-learn.mjs backend/services/{learnedRoads,plannedPositions,travelTimes,tripDelay}.js; do
    curl -fsS --proto =https -m 60 --create-dirs -o "$work/new/$file" "https://raw.githubusercontent.com/hihiads/transit-atlas/$CODE/$file"
  done
  chmod -R u=rwX,go=rX "$work/new"
  rm -rf /opt/transitly
  mv "$work/new" /opt/transitly
  for job in "zapisi OnUnitActiveSec=10min OnBootSec=5min 1G" "uci OnCalendar=04:40 Persistent=yes 4G"; do
    read -r name first second memory <<< "$job"
    cat > "/etc/systemd/system/transitly-$name.service" <<UNIT
[Unit]
Description=Ucenje iz ZET podataka ($name)
After=network-online.target
[Service]
Type=oneshot
WorkingDirectory=$STATE
ExecStart=/opt/transitly/node/bin/node --max-old-space-size=3500 /opt/transitly/deploy/laptop-learn.mjs ${name/#uci/nauci}
$LOCKED
MemoryMax=$memory
Nice=19
IOSchedulingClass=idle
UNIT
    printf '[Unit]\nDescription=Ucenje iz ZET podataka (%s)\n[Timer]\n%s\n%s\n[Install]\nWantedBy=timers.target\n' "$name" "$first" "$second" > "/etc/systemd/system/transitly-$name.timer"
  done
  systemctl daemon-reload
  systemctl enable --now transitly-zapisi.timer transitly-uci.timer
  sleep 15
  systemctl start transitly-zapisi
  ls "$STATE"/dani/*.gz > /dev/null
)
failed=$?
set -e
taught="Ucenje: ukljuceno, prvi rezultat za dvije noci"
[ "$failed" = 0 ] || taught="Ucenje NIJE ukljuceno (polozaji se svejedno salju). Posalji sliku ovog prozora."
sleep 20
echo
journalctl -u transitly-zet -n 5 --no-pager -o cat
echo
echo "$taught"
echo "GOTOVO. Stanje: journalctl -u transitly-zet -n 20, ucenje: journalctl -u transitly-uci -n 20"
