// Alert provider.
// AWS mode:   publishes to an Amazon SNS topic. SNS "fans out" the alert to every
//             subscriber of the topic (for example an authority's email address).
// Local mode: just prints the alert in the terminal.
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';
import { config, isAwsMode } from '../config/env.js';

const sns = new SNSClient({ region: config.region });

export async function sendAlert(subject, message) {
  if (isAwsMode() && config.topicArn) {
    try {
      await sns.send(new PublishCommand({
        TopicArn: config.topicArn,
        Subject: subject.slice(0, 100), // SNS subject limit is 100 characters
        Message: message,
      }));
    } catch (err) {
      // An alert failing should not crash the worker; the incident is already saved.
      console.error('SNS publish failed:', err.message);
    }
    return;
  }
  console.log(`[ALERT] ${subject}\n${message}`);
}
