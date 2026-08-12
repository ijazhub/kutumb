const crypto = require('crypto');
const { PutObjectCommand } = require('@aws-sdk/client-s3');
const { s3Client } = require('../config/aws');
const config = require('../config/env');

/**
 * Uploads the prescription file to S3.
 *
 * @param {Object} file  Multer file object (memory storage)
 * @param {string} memberId
 * @returns {Promise<{ s3Key: string, s3Url: string, fileSize: number }>}
 */
async function uploadPrescription(file, memberId) {
  const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  const s3Key = `prescriptions/${memberId}/${Date.now()}-${crypto.randomUUID()}-${safeName}`;

  await s3Client.send(
    new PutObjectCommand({
      Bucket: config.s3.bucket,
      Key: s3Key,
      Body: file.buffer,
      ContentType: file.mimetype,
      Metadata: {
        'member-id': memberId,
        'original-filename': safeName,
      },
    })
  );

  console.log(`[s3] uploaded ${s3Key}`);

  return {
    s3Key,
    // The bucket is private, so this is a reference for the worker rather than
    // a link a browser can open.
    s3Url: `s3://${config.s3.bucket}/${s3Key}`,
    fileSize: file.size,
  };
}

module.exports = { uploadPrescription };
