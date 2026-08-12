const { S3Client } = require('@aws-sdk/client-s3');
const { SQSClient } = require('@aws-sdk/client-sqs');
const config = require('./env');

// Only pass credentials when they're explicitly set. On ECS/EC2 the SDK picks
// up the task or instance role instead, which is what the Terraform IAM
// policies are written for.
const credentials =
  config.aws.accessKeyId && config.aws.secretAccessKey
    ? {
        credentials: {
          accessKeyId: config.aws.accessKeyId,
          secretAccessKey: config.aws.secretAccessKey,
        },
      }
    : {};

const s3Client = new S3Client({ region: config.aws.region, ...credentials });
const sqsClient = new SQSClient({ region: config.aws.region, ...credentials });

module.exports = { s3Client, sqsClient };
