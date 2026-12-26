#!/bin/bash
# Run on the AWS server as root, after tunnel.sh. Copies the settings from Render to this server, checks the database
# and live vehicles, and only then points transitly.eu here. Anything that fails before that puts the old settings back.
# Undo afterwards: in Cloudflare DNS set the three records back to CNAME transit-atlas.onrender.com.
set -euo pipefail
export HOME=/root
SETTINGS=/etc/transitly.env
APP=/opt/transitly/app
umask 077

read -rsp "Render API key (ne vidi se dok lijepis): " key < /dev/tty; echo
# A terminal can add invisible characters to the paste, and a blind paste is easily done twice
key=$(grep -oE 'rnd_[A-Za-z0-9_-]+' <<< "${key//rnd_/ rnd_}" | head -1) ||
  { echo "Zalijepljeno ne sadrzi Render kljuc (pocinje s rnd_). Nista nije promijenjeno."; exit 1; }
echo "Primljen kljuc, ${#key} znakova"
new=$(mktemp)
trap 'rm -f "$new"' EXIT
answer=$(printf 'header = "Authorization: Bearer %s"\n' "$key" |
  curl -sS --fail-with-body -w '\n%{http_code}' -K - "https://api.render.com/v1/services/srv-dbmecisipgvc73cobg60/env-vars?limit=100") ||
  { echo "Render je odbio kljuc (HTTP $(tail -1 <<< "$answer")). Nista nije promijenjeno."; exit 1; }
answer=${answer%$'\n'*}
python3 -c '
import json, re, sys
values = {x["envVar"]["key"]: x["envVar"]["value"] for x in json.load(sys.stdin)}
missing = [k for k in ("MONGODB_URI", "SESSION_SECRET", "PASSWORD_PEPPER", "ADMIN_PANEL_PASSWORD", "VITE_TURNSTILE_SITE_KEY") if not values.get(k)]
if missing: sys.exit("Na Renderu nedostaje: " + ", ".join(missing))
values.update(PORT="80", NODE_OPTIONS="--max-old-space-size=384")
for name, value in values.items():
    if re.search(r"[\x27\\\n]", value): sys.exit("Vrijednost se ne moze prenijeti: " + name)
    print(name + "=" + (value if re.fullmatch(r"[\w./:@,+=?&%-]*", value) else "\x27" + value + "\x27"))
' <<< "$answer" > "$new"
unset key answer
echo "Preneseno postavki: $(wc -l < "$new")"

( set -a; . "$new"; set +a; cd "$APP"; runuser -u transitly -- /usr/local/bin/node --input-type=module -e '
  import mongoose from "mongoose";
  try { await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 }); await mongoose.connection.db.command({ ping: 1 }); }
  catch (error) { console.error("BAZA NE ODGOVARA (" + error.name + "). Dodaj IP ovog servera u MongoDB Atlas, Network Access. Nista nije promijenjeno."); process.exit(1); }
  console.log("Baza radi"); process.exit(0);' )

cp "$SETTINGS" "$SETTINGS.before"
undo() { echo "NIJE USPJELO, vracam stare postavke. transitly.eu nije diran."; cp "$SETTINGS.before" "$SETTINGS"; systemctl restart transitly; exit 1; }
cp "$new" "$SETTINGS"
echo "Gradim stranicu, oko minute..."
transitly-update force > /var/log/transitly-golive.log 2>&1 || undo
live=
for _ in $(seq 60); do
  if curl -fsS -m 10 http://127.0.0.1/api/vehicles/zagreb 2>/dev/null | grep -q '"status":"live"'; then live=yes; break; fi
  sleep 3
done
[ -n "$live" ] || undo
echo "Vozila rade, prebacujem domenu"
for host in transitly.eu www.transitly.eu admin.transitly.eu; do
  cloudflared tunnel route dns --overwrite-dns transitly "$host"
done
echo
echo "GOTOVO: transitly.eu ide preko ovog servera"
