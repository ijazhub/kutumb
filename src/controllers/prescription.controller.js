const prescriptionService = require('../services/prescription.service');

/** POST /api/prescriptions/upload — file → S3 → DB row → SQS job */
async function upload(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({
        error: 'file_required',
        message: 'Attach a prescription file.',
      });
    }
    if (!req.body.memberId) {
      return res.status(400).json({
        error: 'member_required',
        message: 'Choose who this record is for.',
      });
    }

    const result = await prescriptionService.uploadPrescription(req.file, req.body.memberId);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

/** GET /api/prescriptions/:id — polled by the upload screen while OCR runs */
async function getOne(req, res, next) {
  try {
    res.json({ prescription: await prescriptionService.getById(req.params.id) });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/prescriptions/:id/result
 *
 * Same handler the SQS results worker uses, exposed over HTTP so the Python
 * service can push directly if you'd rather not run the worker process.
 * Either path is fine — both are idempotent. Pick one.
 */
async function submitResult(req, res, next) {
  try {
    const result = await prescriptionService.saveExtractedResult({
      prescriptionId: req.params.id,
      status: req.body.status || 'completed',
      failureReason: req.body.failureReason,
      extraction: req.body.extraction,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

module.exports = { upload, getOne, submitResult };
