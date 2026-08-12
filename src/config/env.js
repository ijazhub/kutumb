require('dotenv').config();

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function databaseUrlWithPassword(rawUrl, password) {
  if (!password) return rawUrl;

  const url = new URL(rawUrl);
  url.password = password;
  return url.toString();
}

module.exports = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '5000', 10),

  // The frontend runs on its own server on port 3000.
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),

  database: {
    url: databaseUrlWithPassword(required('DATABASE_URL'), process.env.DATABASE_PASSWORD),
    ssl: process.env.DATABASE_SSL === 'true',
  },

  aws: {
    region: process.env.AWS_REGION || 'ap-south-1',
    // Leave unset when running on ECS/EC2 — the SDK picks up the instance role.
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },

  s3: {
    bucket: required('S3_BUCKET'),
  },

  sqs: {
    jobsQueueUrl: required('JOBS_QUEUE_URL'),
    resultsQueueUrl: required('RESULTS_QUEUE_URL'),
  },

  upload: {
    maxBytes: parseInt(process.env.MAX_UPLOAD_BYTES || String(10 * 1024 * 1024), 10),
    allowedMimeTypes: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'],
  },
};
