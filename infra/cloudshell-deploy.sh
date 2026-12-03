#!/usr/bin/env bash
# One-shot CDEMS deployment from AWS CloudShell.
# Usage (inside the extracted project folder):
#   bash infra/cloudshell-deploy.sh <YOUR_PUBLIC_IP>
# Provisions S3/SQS/DynamoDB/SNS/IAM (via aws-setup.sh), uploads the app to S3,
# and launches an EC2 instance that pulls the app and runs it as a systemd service.
# Port 3000 is opened ONLY to the IP you pass in.
set -euo pipefail
cd "$(dirname "$0")/.."

OLD_INSTANCE_ID=""
MY_IP="${1:?Pass your public IP, e.g. bash infra/cloudshell-deploy.sh 1.2.3.4}"
export AWS_REGION="${AWS_REGION:-ap-south-1}"
export AWS_DEFAULT_REGION="$AWS_REGION"
export AWS_PAGER=""
INSTANCE_TYPE="${INSTANCE_TYPE:-t3.micro}"
STATE_FILE="$HOME/cdems-deploy.env"
CRED_FILE="$HOME/cdems-credentials.txt"

echo "==> Account: $(aws sts get-caller-identity --query Account --output text)  Region: $AWS_REGION"

# ---------- 1. Core resources (idempotent-ish: reuse if state file exists) ----------
if [[ -f "$STATE_FILE" ]]; then
  echo "==> Reusing resources from $STATE_FILE"
  source "$STATE_FILE"
  OLD_INSTANCE_ID="${INSTANCE_ID:-}"   # previous deployment, replaced below
else
  OUT=$(bash infra/aws-setup.sh | tee /dev/stderr)
  S3_BUCKET_NAME=$(echo "$OUT" | sed -n 's/^S3_BUCKET_NAME=//p')
  SQS_QUEUE_URL=$(echo "$OUT"  | sed -n 's/^SQS_QUEUE_URL=//p')
  SNS_TOPIC_ARN=$(echo "$OUT"  | sed -n 's/^SNS_TOPIC_ARN=//p')
  printf 'S3_BUCKET_NAME=%s\nSQS_QUEUE_URL=%s\nSNS_TOPIC_ARN=%s\n' \
    "$S3_BUCKET_NAME" "$SQS_QUEUE_URL" "$SNS_TOPIC_ARN" > "$STATE_FILE"
fi
[[ -n "$S3_BUCKET_NAME" && -n "$SQS_QUEUE_URL" && -n "$SNS_TOPIC_ARN" ]] || { echo "Provisioning output missing"; exit 1; }

# ---------- 2. Secrets + .env (generated here, never printed) ----------
if [[ ! -f "$CRED_FILE" ]]; then
  INIT_PW="$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-20)Aa1!"
  JWT="$(openssl rand -hex 32)"
  printf 'CDEMS authority login\nemail: authority@cdems.gov\npassword: %s\nJWT_SECRET=%s\n' "$INIT_PW" "$JWT" > "$CRED_FILE"
  chmod 600 "$CRED_FILE"
fi
INIT_PW=$(sed -n 's/^password: //p' "$CRED_FILE")
JWT=$(sed -n 's/^JWT_SECRET=//p' "$CRED_FILE")

ENV_TMP=$(mktemp)
cat > "$ENV_TMP" <<EOF
CLOUD_MODE=aws
NODE_ENV=production
PORT=3000
DATA_DIR=/var/lib/cdems
ENABLE_EMBEDDED_WORKER=true
JWT_SECRET=$JWT
AWS_REGION=$AWS_REGION
S3_BUCKET_NAME=$S3_BUCKET_NAME
SQS_QUEUE_URL=$SQS_QUEUE_URL
DYNAMODB_INCIDENTS_TABLE=cdems_incidents
DYNAMODB_USERS_TABLE=cdems_users
SNS_TOPIC_ARN=$SNS_TOPIC_ARN
INITIAL_ACCOUNT_PASSWORD=$INIT_PW
EOF

# ---------- 3. Ship app + env to the private bucket ----------
echo "==> Uploading app bundle to s3://$S3_BUCKET_NAME/deploy/"
APP_ZIP=$(mktemp -u).zip
zip -qr "$APP_ZIP" package.json package-lock.json src public
aws s3 cp "$APP_ZIP" "s3://$S3_BUCKET_NAME/deploy/cdems.zip" --sse AES256 >/dev/null
aws s3 cp "$ENV_TMP" "s3://$S3_BUCKET_NAME/deploy/app.env" --sse AES256 >/dev/null
rm -f "$APP_ZIP" "$ENV_TMP"

# ---------- 4. Security group: port 3000 only from your IP ----------
VPC_ID=$(aws ec2 describe-vpcs --filters Name=is-default,Values=true --query 'Vpcs[0].VpcId' --output text)
SG_ID=$(aws ec2 describe-security-groups --filters Name=group-name,Values=cdems-sg Name=vpc-id,Values="$VPC_ID" \
        --query 'SecurityGroups[0].GroupId' --output text 2>/dev/null || true)
if [[ -z "$SG_ID" || "$SG_ID" == "None" ]]; then
  SG_ID=$(aws ec2 create-security-group --group-name cdems-sg --description "CDEMS app port 3000 from owner IP" \
          --vpc-id "$VPC_ID" --query GroupId --output text)
fi
aws ec2 authorize-security-group-ingress --group-id "$SG_ID" --protocol tcp --port 3000 --cidr "$MY_IP/32" 2>/dev/null || true

# ---------- 5. User-data: install Node 22, pull app, run systemd ----------
USERDATA=$(mktemp)
cat > "$USERDATA" <<EOF
#!/bin/bash
set -eux
exec > /var/log/cdems-bootstrap.log 2>&1
dnf install -y tar xz unzip
NODE_V=v22.12.0
curl -fsSL https://nodejs.org/dist/\$NODE_V/node-\$NODE_V-linux-x64.tar.xz | tar -xJ -C /opt
for b in node npm npx; do ln -sf /opt/node-\$NODE_V-linux-x64/bin/\$b /usr/local/bin/\$b; done
useradd -r -s /sbin/nologin cdems || true
mkdir -p /opt/cdems /var/lib/cdems
aws s3 cp s3://$S3_BUCKET_NAME/deploy/cdems.zip /tmp/cdems.zip --region $AWS_REGION
aws s3 cp s3://$S3_BUCKET_NAME/deploy/app.env /opt/cdems/.env --region $AWS_REGION
unzip -o /tmp/cdems.zip -d /opt/cdems
cd /opt/cdems && /usr/local/bin/npm ci --omit=dev
chown -R cdems:cdems /opt/cdems /var/lib/cdems
chmod 600 /opt/cdems/.env
cat > /etc/systemd/system/cdems.service <<'UNIT'
[Unit]
Description=CDEMS academic prototype
After=network-online.target
[Service]
Type=simple
User=cdems
WorkingDirectory=/opt/cdems
EnvironmentFile=/opt/cdems/.env
ExecStart=/usr/local/bin/node /opt/cdems/src/server.js
Restart=on-failure
RestartSec=5
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now cdems
EOF

# ---------- 6. Launch EC2 ----------
AMI_ID=$(aws ssm get-parameter --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64 \
         --query Parameter.Value --output text)
echo "==> Waiting for IAM instance profile to propagate..."; sleep 15
INSTANCE_ID=$(aws ec2 run-instances --image-id "$AMI_ID" --instance-type "$INSTANCE_TYPE" \
  --iam-instance-profile Name=cdems-ec2-profile --security-group-ids "$SG_ID" \
  --metadata-options HttpTokens=required,HttpEndpoint=enabled \
  --block-device-mappings 'DeviceName=/dev/xvda,Ebs={VolumeSize=8,VolumeType=gp3,Encrypted=true,DeleteOnTermination=true}' \
  --user-data "file://$USERDATA" \
  --tag-specifications 'ResourceType=instance,Tags=[{Key=Name,Value=cdems-app}]' \
  --query 'Instances[0].InstanceId' --output text)
rm -f "$USERDATA"
echo "INSTANCE_ID=$INSTANCE_ID" >> "$STATE_FILE"
echo "SG_ID=$SG_ID" >> "$STATE_FILE"
aws ec2 wait instance-running --instance-ids "$INSTANCE_ID"
PUBLIC_IP=$(aws ec2 describe-instances --instance-ids "$INSTANCE_ID" --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)
echo "PUBLIC_IP=$PUBLIC_IP" >> "$STATE_FILE"

# ---------- 7. Redeploy: remove the old instance once the new one is running ----------
if [[ -n "$OLD_INSTANCE_ID" && "$OLD_INSTANCE_ID" != "$INSTANCE_ID" ]]; then
  echo "==> Terminating previous instance $OLD_INSTANCE_ID"
  aws ec2 terminate-instances --instance-ids "$OLD_INSTANCE_ID" >/dev/null
fi

echo ""
echo "=========================================================="
echo " Instance $INSTANCE_ID is running. App URL (ready in ~2-3 min):"
echo "   http://$PUBLIC_IP:3000"
echo " Login details: cat ~/cdems-credentials.txt"
echo "=========================================================="
