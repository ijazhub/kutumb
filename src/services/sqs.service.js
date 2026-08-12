const {
  SendMessageCommand,
  ReceiveMessageCommand,
  DeleteMessageCommand,
} = require('@aws-sdk/client-sqs');
const { sqsClient } = require('../config/aws');
const config = require('../config/env');

/**
 * Pushes a job onto prescription-jobs. The Python OCR service consumes this.
 *
 * Message shape:
 *   { prescriptionId, memberId, s3Bucket, s3Key, mimeType, enqueuedAt }
 */
async function sendJob(job) {
  await sqsClient.send(
    new SendMessageCommand({
      QueueUrl: config.sqs.jobsQueueUrl,
      MessageBody: JSON.stringify(job),
    })
  );
  console.log(`[sqs] job queued for ${job.prescriptionId}`);
}

/**
 * Long-polls prescription-results and hands each message to `handler`.
 *
 * A message is deleted only after the handler resolves. If the handler throws,
 * the message stays on the queue for redelivery and eventually lands in the
 * dead-letter queue — which is why the handler must be idempotent.
 */
async function consumeResults(handler) {
  console.log('[sqs] polling prescription-results');

  for (;;) {
    try {
      const res = await sqsClient.send(
        new ReceiveMessageCommand({
          QueueUrl: config.sqs.resultsQueueUrl,
          MaxNumberOfMessages: 5,
          WaitTimeSeconds: 20,
        })
      );

      for (const message of res.Messages || []) {
        try {
          await handler(JSON.parse(message.Body));
          await sqsClient.send(
            new DeleteMessageCommand({
              QueueUrl: config.sqs.resultsQueueUrl,
              ReceiptHandle: message.ReceiptHandle,
            })
          );
        } catch (err) {
          console.error('[sqs] handler failed, leaving message queued:', err.message);
        }
      }
    } catch (err) {
      console.error('[sqs] receive failed:', err.message);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

module.exports = { sendJob, consumeResults };
