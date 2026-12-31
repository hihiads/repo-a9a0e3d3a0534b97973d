#!/bin/bash
# Run as root on a computer in Croatia (Linux Mint/Ubuntu/Debian). ZET answers only Croatian networks, so this computer
# takes ZET's public files and sends them to the Transitly server over HTTPS (through Cloudflare).
# Every connection goes out from here; nothing on this computer or the router is opened. Remove it: laptop.sh --remove
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Pokreni sa: sudo bash $0"; exit 1; }
KEY=/etc/transitly-zet.key
DNS=/etc/systemd/resolved.conf.d/cloudflare.conf
SLEEP="sleep.target suspend.target hibernate.target hybrid-sleep.target"

if [ "${1:-}" = --remove ]; then
  systemctl disable --now transitly-zet 2>/dev/null || true
  rm -f /etc/systemd/system/transitly-zet.service /usr/local/bin/transitly-zet "$KEY" "$DNS"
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
DEBIAN_FRONTEND=noninteractive apt-get install -y -q curl ca-certificates ufw unattended-upgrades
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
# ZET's live positions to Transitly as soon as ZET makes a new file (every 11 s). Every 10 min: ZET's announcements. The timetable only when the server does not have the current one.
set -uo pipefail
zet=https://www.zet.hr
site=https://transitly.eu/api/zet-feed
cd "$(mktemp -d)" || exit 1
from_zet() { curl -fsS --proto =https -A 'Transitly/1.0 (+https://transitly.eu)' "$@"; }
to_site() { curl -fsS --proto =https -H "@$CREDENTIALS_DIRECTORY/key" "$@"; }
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

latest='' check=0 retry=0 state='' newsat=0 step=10000 fails=0
: > last
while true; do
  # ZET makes a file every 10.95 s and refuses quick repeated requests, so never ask again sooner than 10 s.
  # Asking every 10 s gets closer to the moment a file is made; once it was too early, stay about 2 s behind that moment
  now_us=${EPOCHREALTIME/[.,]/} pause=$step # the decimal sign depends on the language
  start=$((now_us / 1000))
  if ! from_zet -m 10 --max-filesize 8388608 -o live "$zet/gtfs-rt-protobuf"; then
    now="ZET ne odgovara" pause=$((fails++ ? 60000 : 15000)) step=10000 # one request sometimes hangs
  elif cmp -s live last; then
    step=10850 pause=13000
    # Not made yet: nothing to send. If ZET's file stands still, the server must see that too
    now=$state
  elif ! has=$(gzip -c live | to_site -m 10 -H 'Content-Type: application/x-protobuf' -H 'Content-Encoding: gzip' --data-binary @- "$site/live"); then
    now="Transitly ne prima podatke" pause=$((fails++ ? 60000 : 15000)) step=10000
  else
    now="Radi: polozaji se salju" fails=0
    cp live last
    if ((SECONDS >= check)); then
      latest=$(from_zet -m 20 -I "$zet/gtfs-scheduled/latest" | tr -d '\r' | sed -n 's/^etag: //Ip' | tail -1)
      check=$((SECONDS + 1800))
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
  now_us=${EPOCHREALTIME/[.,]/}
  rest=$((pause - now_us / 1000 + start))
  rest=$((rest < 1000 ? 1000 : rest > pause ? pause : rest))
  sleep "$((rest / 1000)).$(printf %03d $((rest % 1000)))"
done
PROGRAM
chmod 755 /usr/local/bin/transitly-zet

# Its own user without a home, and no way to reach the computers on the home network
cat > /etc/systemd/system/transitly-zet.service <<UNIT
[Unit]
Description=ZET podaci za Transitly
After=network-online.target
Wants=network-online.target
[Service]
ExecStart=/usr/local/bin/transitly-zet
LoadCredential=key:$KEY
DynamicUser=yes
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
MemoryMax=200M
$(systemctl is-active -q systemd-resolved && echo "IPAddressDeny=10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 169.254.0.0/16 fe80::/10 fc00::/7")
Restart=always
RestartSec=30
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable transitly-zet
systemctl restart transitly-zet
sleep 20
echo
journalctl -u transitly-zet -n 5 --no-pager -o cat
echo
echo "GOTOVO. Stanje: journalctl -u transitly-zet -n 20"
