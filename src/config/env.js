// All settings come from environment variables (the .env file).
// CLOUD_MODE=local  -> everything runs on your laptop (files instead of AWS).
// CLOUD_MODE=aws    -> the app talks to the real S3, DynamoDB, SQS and SNS.
import 'dotenv/config';
import path from 'path';

const projectRoot = path.resolve(import.meta.dirname, '..', '..');

export const config = {
  cloudMode: process.env.CLOUD_MODE || 'local',
  port: Number(process.env.PORT || 3000),
  jwtSecret: process.env.JWT_SECRET || 'local-dev-secret',
  dataDir: process.env.DATA_DIR || path.join(projectRoot, 'data'),

  region: process.env.AWS_REGION || 'ap-south-1',
  bucketName: process.env.S3_BUCKET_NAME || 'cdems-local-bucket',
  queueUrl: process.env.SQS_QUEUE_URL || '',
  topicArn: process.env.SNS_TOPIC_ARN || '',
  incidentsTable: process.env.DYNAMODB_INCIDENTS_TABLE || 'cdems_incidents',
  usersTable: process.env.DYNAMODB_USERS_TABLE || 'cdems_users',
};

export function isAwsMode() {
  return config.cloudMode === 'aws';
}

// Never run on AWS with the default secret, otherwise anyone could forge a login token.
if (isAwsMode() && config.jwtSecret === 'local-dev-secret') {
  throw new Error('Set JWT_SECRET in .env before running in AWS mode');
}
