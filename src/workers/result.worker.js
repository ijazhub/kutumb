/**
 * Reads prescription-results from SQS and saves the extracted JSON to Postgres.
 *
 * Runs as its own process:  npm run worker
 *
 * Expected message from the Python OCR service:
 *
 *   {
 *     "prescriptionId": "uuid",
 *     "status": "completed",
 *     "extraction": {
 *       "visitDate": "2026-08-07",
 *       "doctorName": "...",
 *       "clinicName": "...",
 *       "medicines":   [{ "name", "dosage", "instructions", "duration", "confidence" }],
 *       "tests":       [{ "name", "instructions", "dueDate", "confidence" }],
 *       "dietItems":   [{ "title", "detail", "confidence" }],
 *       "doctorNotes": [{ "title", "detail", "confidence" }],
 *       "diagnoses":   [{ "title", "since", "doctor", "notes" }]
 *     }
 *   }
 *
 * On failure:
 *   { "prescriptionId": "uuid", "status": "failed", "failureReason": "..." }
 */
const { consumeResults } = require('../services/sqs.service');
const { saveExtractedResult } = require('../services/prescription.service');
const { pool } = require('../config/db');

console.log('');
console.log('  Kutumb results worker');
console.log('');

consumeResults(saveExtractedResult).catch((err) => {
  console.error('[worker] fatal:', err);
  process.exit(1);
});

async function shutdown(signal) {
  console.log(`\n${signal} received, shutting down`);
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
