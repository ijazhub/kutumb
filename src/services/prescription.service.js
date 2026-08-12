const { query, withTransaction } = require('../config/db');
const config = require('../config/env');
const s3Service = require('./s3.service');
const sqsService = require('./sqs.service');

/**
 * Upload flow:
 *   1. file → S3
 *   2. prescriptions row at 'processing'
 *   3. job → prescription-jobs queue
 *
 * The row is written before the queue send so a queue failure leaves a
 * recoverable record rather than an orphaned S3 object.
 */
async function uploadPrescription(file, memberId) {
  const member = await query('SELECT id FROM members WHERE id = $1', [memberId]);
  if (member.rows.length === 0) {
    const err = new Error('That family member does not exist.');
    err.status = 404;
    throw err;
  }

  const { s3Key, s3Url, fileSize } = await s3Service.uploadPrescription(file, memberId);

  const { rows } = await query(
    `INSERT INTO prescriptions
       (member_id, s3_key, s3_url, original_filename, mime_type, file_size, status)
     VALUES ($1,$2,$3,$4,$5,$6,'processing')
     RETURNING id, status, uploaded_at`,
    [memberId, s3Key, s3Url, file.originalname, file.mimetype, fileSize]
  );

  const prescription = rows[0];

  try {
    await sqsService.sendJob({
      prescriptionId: prescription.id,
      memberId,
      s3Bucket: config.s3.bucket,
      s3Key,
      mimeType: file.mimetype,
      enqueuedAt: new Date().toISOString(),
    });
  } catch (err) {
    await query(
      `UPDATE prescriptions SET status = 'failed', failure_reason = $2 WHERE id = $1`,
      [prescription.id, `Could not queue for processing: ${err.message}`]
    );
    throw err;
  }

  return {
    prescriptionId: prescription.id,
    status: prescription.status,
    s3Key,
    uploadedAt: prescription.uploaded_at,
  };
}

/**
 * Writes the OCR service's JSON into the record tables and marks the
 * prescription completed. Called by the results worker.
 *
 * Idempotent: a prescription that is already completed is skipped, so an SQS
 * redelivery cannot duplicate rows.
 */
async function saveExtractedResult(message) {
  const { prescriptionId, status, failureReason, extraction } = message;

  if (!prescriptionId) {
    console.warn('[worker] message without prescriptionId, dropping');
    return { skipped: true };
  }

  const existing = await query('SELECT id, member_id, status FROM prescriptions WHERE id = $1', [
    prescriptionId,
  ]);

  if (existing.rows.length === 0) {
    console.warn(`[worker] no such prescription ${prescriptionId}, dropping`);
    return { skipped: true };
  }

  if (existing.rows[0].status === 'completed') {
    console.log(`[worker] ${prescriptionId} already completed, skipping`);
    return { skipped: true };
  }

  if (status === 'failed') {
    await query(
      `UPDATE prescriptions
          SET status = 'failed', failure_reason = $2, processed_at = now()
        WHERE id = $1`,
      [prescriptionId, failureReason || 'OCR processing failed']
    );
    return { status: 'failed' };
  }

  const memberId = existing.rows[0].member_id;
  const data = extraction || {};

  await withTransaction(async (client) => {
    for (const m of data.medicines || []) {
      await client.query(
        `INSERT INTO medicines
           (prescription_id, member_id, name, dosage, instructions, duration, confidence, refill_due_date)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [prescriptionId, memberId, m.name, m.dosage || null, m.instructions || null,
         m.duration || null, m.confidence ?? null, m.refillDueDate || null]
      );
    }

    for (const t of data.tests || []) {
      await client.query(
        `INSERT INTO tests
           (prescription_id, member_id, name, instructions, due_date, confidence)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [prescriptionId, memberId, t.name, t.instructions || null, t.dueDate || null,
         t.confidence ?? null]
      );
    }

    for (const d of data.dietItems || []) {
      await client.query(
        `INSERT INTO diet_items (prescription_id, member_id, title, detail, confidence)
         VALUES ($1,$2,$3,$4,$5)`,
        [prescriptionId, memberId, d.title, d.detail || null, d.confidence ?? null]
      );
    }

    for (const n of data.doctorNotes || []) {
      await client.query(
        `INSERT INTO doctor_notes (prescription_id, member_id, title, detail, confidence)
         VALUES ($1,$2,$3,$4,$5)`,
        [prescriptionId, memberId, n.title || null, n.detail, n.confidence ?? null]
      );
    }

    for (const dg of data.diagnoses || []) {
      await client.query(
        `INSERT INTO diagnoses (prescription_id, member_id, title, since_date, doctor_name, notes)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [prescriptionId, memberId, dg.title, dg.since || null, dg.doctor || null, dg.notes || null]
      );
    }

    // The raw JSON is kept alongside the parsed rows so a parsing change can be
    // replayed later without re-running OCR.
    await client.query(
      `UPDATE prescriptions
          SET status = 'completed',
              extracted_json = $2,
              processed_at = now(),
              visit_date = COALESCE($3, visit_date),
              doctor_name = COALESCE($4, doctor_name),
              clinic_name = COALESCE($5, clinic_name)
        WHERE id = $1`,
      [prescriptionId, JSON.stringify(data), data.visitDate || null,
       data.doctorName || null, data.clinicName || null]
    );
  });

  console.log(`[worker] saved extraction for ${prescriptionId}`);
  return { status: 'completed' };
}

async function getById(prescriptionId) {
  const { rows } = await query(
    `SELECT id, member_id, status, failure_reason, extracted_json,
            original_filename, visit_date, doctor_name, clinic_name,
            uploaded_at, processed_at
       FROM prescriptions WHERE id = $1`,
    [prescriptionId]
  );

  if (rows.length === 0) {
    const err = new Error('Prescription not found');
    err.status = 404;
    throw err;
  }

  const r = rows[0];
  return {
    id: r.id,
    memberId: r.member_id,
    status: r.status,
    failureReason: r.failure_reason,
    extraction: r.extracted_json,
    fileName: r.original_filename,
    visitDate: r.visit_date,
    doctorName: r.doctor_name,
    clinicName: r.clinic_name,
    uploadedAt: r.uploaded_at,
    processedAt: r.processed_at,
  };
}

module.exports = { uploadPrescription, saveExtractedResult, getById };
