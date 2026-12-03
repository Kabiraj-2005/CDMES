// Background worker.
// It keeps asking the SQS queue for new incident messages. For each one it decides a
// priority, marks the incident VERIFIED in DynamoDB and sends an SNS alert.
// Because this happens in the background, the person submitting a report gets their
// tracking code immediately instead of waiting for this work to finish.
import { config } from '../config/env.js';
import { getItem, putItem } from '../providers/dbProvider.js';
import { receiveMessages, deleteMessage } from '../providers/queueProvider.js';
import { sendAlert } from '../providers/notificationProvider.js';

const URGENT_WORDS = ['trapped', 'unconscious', 'not breathing', 'collapsed', 'explosion', 'children'];

// Simple rule-based triage. A human authority still reviews every report.
export function decidePriority(incident) {
  const text = incident.description.toLowerCase();
  if (URGENT_WORDS.some((word) => text.includes(word))) return 'CRITICAL';
  if (['FIRE', 'FLOOD', 'EARTHQUAKE', 'MEDICAL'].includes(incident.type)) return 'HIGH';
  if (incident.type === 'ROAD_ACCIDENT') return 'MEDIUM';
  return 'LOW';
}

async function handleMessage(message) {
  const { incidentId } = JSON.parse(message.Body);
  const incident = await getItem(config.incidentsTable, incidentId);

  if (incident && incident.status === 'QUEUED') {
    const priority = decidePriority(incident);
    const now = new Date().toISOString();
    incident.priority = priority;
    incident.status = 'VERIFIED';
    incident.updatedAt = now;
    incident.history.push({ status: 'VERIFIED', note: `Automatic check: priority ${priority}`, by: 'Worker', at: now });
    await putItem(config.incidentsTable, incident);

    await sendAlert(
      `[CDEMS ${priority}] ${incident.title}`,
      `New ${incident.type} report at ${incident.address}.\nTracking code: ${incident.trackingCode}`,
    );
  }

  // Delete only after the work is done. If we crash before this line,
  // SQS shows the message again after the visibility timeout.
  await deleteMessage(message.ReceiptHandle);
}

// Processes whatever is in the queue right now. Returns how many messages were handled.
export async function processQueueOnce() {
  const messages = await receiveMessages();
  for (const message of messages) {
    try {
      await handleMessage(message);
    } catch (err) {
      console.error('Worker failed on a message:', err.message);
    }
  }
  return messages.length;
}

export function startWorker() {
  console.log('Worker started, polling the queue...');
  const loop = async () => {
    try {
      await processQueueOnce();
    } catch (err) {
      console.error('Worker error:', err.message);
    }
    setTimeout(loop, 2000);
  };
  loop();
}
