#!/bin/bash
# Creates the Transitly server on AWS (Stockholm). Run it in AWS CloudShell; running it again only prints the address.
# The server starts without a database, sign-in or secrets: those go into /etc/transitly.env on the server.
set -euo pipefail
# CloudShell sets AWS_REGION to the console's region, and that wins over AWS_DEFAULT_REGION
export AWS_REGION=eu-north-1 AWS_DEFAULT_REGION=eu-north-1 AWS_PAGER=""

find_server() {
  aws ec2 describe-instances --query "Reservations[].Instances[].$1" --output text \
    --filters Name=tag:Name,Values=transitly Name=instance-state-name,Values=pending,running,stopping,stopped
}

if [ -z "$(find_server InstanceId)" ]; then
  image=$(aws ssm get-parameter --name /aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id --query Parameter.Value --output text)
  group=$(aws ec2 describe-security-groups --filters Name=group-name,Values=transitly --query 'SecurityGroups[].GroupId' --output text)
  if [ -z "$group" ]; then
    # SSH only from the "Connect" button in the AWS console
    console=$(curl -fsS https://ip-ranges.amazonaws.com/ip-ranges.json | jq -er '.prefixes[] | select(.service == "EC2_INSTANCE_CONNECT" and .region == "eu-north-1") | .ip_prefix' | head -1)
    group=$(aws ec2 create-security-group --group-name transitly --description "Transitly web server" --query GroupId --output text)
    aws ec2 authorize-security-group-ingress --group-id "$group" --output text --query Return --ip-permissions \
      "IpProtocol=tcp,FromPort=80,ToPort=80,IpRanges=[{CidrIp=0.0.0.0/0}]" \
      "IpProtocol=tcp,FromPort=22,ToPort=22,IpRanges=[{CidrIp=$console}]" \
      || { aws ec2 delete-security-group --group-id "$group"; exit 1; }
  fi
  setup=$(mktemp)
  cat > "$setup" <<'SERVER'
#!/bin/bash
set -euxo pipefail
NODE=v22.24.0
NODE_SHA256=041b90ba23e6cdf953295aa9eb437e4eba1e161eb492d52b63c1860ae428a463

# The build needs more than the 1 GB this server has
if [ ! -f /swapfile ]; then
  dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if ! command -v git || ! command -v curl; then apt-get update -q && apt-get install -y -q git curl; fi
curl -fsSLo /tmp/node.tar.gz "https://nodejs.org/dist/$NODE/node-$NODE-linux-x64.tar.gz"
echo "$NODE_SHA256  /tmp/node.tar.gz" | sha256sum -c
tar -xzf /tmp/node.tar.gz -C /usr/local --strip-components=1
rm /tmp/node.tar.gz

useradd --system --create-home --home-dir /opt/transitly transitly
umask 077
cat > /etc/transitly.env <<ENV
NODE_ENV=production
PORT=80
ADMIN_PANEL_PASSWORD=$(head -c 24 /dev/urandom | base64 | tr -dc A-Za-z0-9)
AUTH_LOGIN_ENABLED=false
AUTH_REGISTRATION_ENABLED=false
AUTH_GOOGLE_ENABLED=false
PRAHA_ENABLED=false
NODE_OPTIONS=--max-old-space-size=384
MALLOC_ARENA_MAX=2
ENV
umask 022

cat > /usr/local/bin/transitly-update <<'UPDATE'
#!/bin/bash
# Publishes the newest main; "transitly-update force" rebuilds the same version. A failed build leaves the running one alone.
set -euo pipefail
REPO=https://github.com/hihiads/transit-atlas
cd /opt/transitly
newest=$(git ls-remote "$REPO" refs/heads/main | cut -f1)
[ -n "$newest" ]
if [ "$newest" = "$(cat version 2>/dev/null)" ] && [ "${1:-}" != force ]; then exit 0; fi
turnstile=$(sed -n 's/^VITE_TURNSTILE_SITE_KEY=//p' /etc/transitly.env)
rm -rf next
runuser -u transitly -- env HOME=/opt/transitly NODE_OPTIONS=--max-old-space-size=1536 VITE_TURNSTILE_SITE_KEY="$turnstile" bash -euc "
  git clone -q --depth 1 --branch main $REPO next
  cd next
  npm ci --include=dev --no-audit --no-fund
  npm run build"
built=$(runuser -u transitly -- git -C next rev-parse HEAD)
rm -rf previous
if [ -d app ]; then mv app previous; fi
mv next app
systemctl restart transitly
echo "$built" > version
UPDATE
chmod 755 /usr/local/bin/transitly-update

cat > /etc/systemd/system/transitly.service <<UNIT
[Unit]
Description=Transitly
After=network-online.target
Wants=network-online.target
[Service]
User=transitly
WorkingDirectory=/opt/transitly/app
EnvironmentFile=/etc/transitly.env
ExecStart=/usr/local/bin/node backend/server.js
AmbientCapabilities=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true
Restart=always
RestartSec=5
[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/transitly-update.service <<UNIT
[Unit]
Description=Publish the newest Transitly
[Service]
Type=oneshot
ExecStart=/usr/local/bin/transitly-update
UNIT
cat > /etc/systemd/system/transitly-update.timer <<UNIT
[Timer]
OnBootSec=5min
OnUnitInactiveSec=5min
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable transitly
systemctl start transitly-update
systemctl enable --now transitly-update.timer
SERVER
  server=$(aws ec2 run-instances --image-id "$image" --instance-type t3.micro --security-group-ids "$group" --user-data "file://$setup" \
    --associate-public-ip-address --metadata-options HttpTokens=required \
    --block-device-mappings '[{"DeviceName":"/dev/sda1","Ebs":{"VolumeSize":12,"VolumeType":"gp3","Encrypted":true}}]' \
    --tag-specifications 'ResourceType=instance,Tags=[{Key=Name,Value=transitly}]' --query 'Instances[].InstanceId' --output text)
  rm "$setup"
  aws ec2 wait instance-running --instance-ids "$server"
fi
echo
echo "SERVER: http://$(find_server PublicDnsName)"
