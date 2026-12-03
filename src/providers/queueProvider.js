// Message queue provider.
// AWS mode:   Amazon SQS. The API sends a message for every new incident and the
//             background worker receives it later (this decouples the two).
// Local mode: a simple in-memory list that behaves the same way.
import crypto from 'crypto';
import { SQSClient, SendMessageCommand, ReceiveMessageCommand, DeleteMessageCommand } from '@aws-sdk/client-sqs';
import { config, isAwsMode } from '../config/env.js';

const sqs = new SQSClient({ region: config.region });
let localQueue = [];

export async function sendMessage(data) {
  const body = JSON.stringify(data);
  if (isAwsMode()) {
    const result = await sqs.send(new SendMessageCommand({ QueueUrl: config.queueUrl, MessageBody: body }));
    return result.MessageId;
  }
  const id = crypto.randomUUID();
  localQueue.push({ MessageId: id, ReceiptHandle: id, Body: body });
  return id;
}

export async function receiveMessages() {
  if (isAwsMode()) {
    // WaitTimeSeconds = long polling: SQS waits up to 5 s for a message instead of returning empty.
    // VisibilityTimeout: a received message is hidden for 30 s. If the worker crashes before
    // deleting it, it reappears and gets processed again, so nothing is lost.
    const result = await sqs.send(new ReceiveMessageCommand({
      QueueUrl: config.queueUrl,
      MaxNumberOfMessages: 5,
      WaitTimeSeconds: 5,
      VisibilityTimeout: 30,
    }));
    return result.Messages || [];
  }
  const batch = localQueue.slice(0, 5);
  localQueue = localQueue.slice(5);
  return batch;
}

// Called after a message is processed successfully, so it is never handled twice.
export async function deleteMessage(receiptHandle) {
  if (isAwsMode()) {
    await sqs.send(new DeleteMessageCommand({ QueueUrl: config.queueUrl, ReceiptHandle: receiptHandle }));
  }
  // local mode: already removed when received
}
