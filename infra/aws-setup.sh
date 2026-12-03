#!/usr/bin/env bash
set -euo pipefail

# Provision AWS Resources for Cloud-Based Disaster & Emergency Management System
AWS_REGION="${AWS_REGION:-ap-south-1}"
BUCKET_NAME="${S3_BUCKET_NAME:-cdems-incident-media-bucket-$(date +%s)}"
QUEUE_NAME="${SQS_QUEUE_NAME:-cdems-incident-queue}"
TOPIC_NAME="${SNS_TOPIC_NAME:-cdems-emergency-alerts}"

echo "==> Creating Amazon S3 bucket: $BUCKET_NAME"
if [[ "$AWS_REGION" == "us-east-1" ]]; then
  aws s3api create-bucket --bucket "$BUCKET_NAME" --region "$AWS_REGION"
else
  aws s3api create-bucket --bucket "$BUCKET_NAME" --region "$AWS_REGION" --create-bucket-configuration LocationConstraint="$AWS_REGION"
fi

aws s3api put-public-access-block \
  --bucket "$BUCKET_NAME" \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true

echo "==> Creating Amazon SQS queue: $QUEUE_NAME"
QUEUE_URL=$(aws sqs create-queue \
  --queue-name "$QUEUE_NAME" \
  --region "$AWS_REGION" \
  --query 'QueueUrl' --output text)

echo "==> Creating Amazon DynamoDB tables (NoSQL)"
for TABLE in cdems_incidents cdems_users; do
  aws dynamodb create-table \
    --table-name "$TABLE" \
    --attribute-definitions AttributeName=id,AttributeType=S \
    --key-schema AttributeName=id,KeyType=HASH \
    --billing-mode PAY_PER_REQUEST \
    --region "$AWS_REGION" || true
done

for TABLE in cdems_incidents cdems_users; do
  aws dynamodb wait table-exists --table-name "$TABLE" --region "$AWS_REGION"
done

echo "==> Creating Amazon SNS topic: $TOPIC_NAME"
TOPIC_ARN=$(aws sns create-topic \
  --name "$TOPIC_NAME" \
  --region "$AWS_REGION" \
  --query 'TopicArn' --output text)

echo "==> Creating IAM Role & Instance Profile for Amazon EC2"
aws iam create-role \
  --role-name cdems-ec2-app-role \
  --assume-role-policy-document file://infra/iam/trust-policy.json || true

ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
POLICY_FILE=$(mktemp)
trap 'rm -f "$POLICY_FILE"' EXIT
sed -e "s/cdems-incident-media-bucket/$BUCKET_NAME/g" \
    -e "s/cdems-incident-queue/$QUEUE_NAME/g" \
    -e "s/cdems-emergency-alerts/$TOPIC_NAME/g" \
    -e "s/:\*:\*:/\:$AWS_REGION:$ACCOUNT_ID:/g" infra/iam/ec2-app-role-policy.json > "$POLICY_FILE"
aws iam put-role-policy \
  --role-name cdems-ec2-app-role \
  --policy-name cdems-least-privilege-policy \
  --policy-document "file://$POLICY_FILE"

aws iam create-instance-profile --instance-profile-name cdems-ec2-profile || true
aws iam add-role-to-instance-profile \
  --instance-profile-name cdems-ec2-profile \
  --role-name cdems-ec2-app-role || true

echo ""
echo "Provisioning complete! Put these values into your EC2 .env file:"
echo "CLOUD_MODE=aws"
echo "AWS_REGION=$AWS_REGION"
echo "S3_BUCKET_NAME=$BUCKET_NAME"
echo "SQS_QUEUE_URL=$QUEUE_URL"
echo "SNS_TOPIC_ARN=$TOPIC_ARN"
