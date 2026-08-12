const express = require('express');
const upload = require('../middleware/upload.middleware');
const prescriptionController = require('../controllers/prescription.controller');
const memberController = require('../controllers/member.controller');

const router = express.Router();

// --- members -----------------------------------------------------------------
router.get('/members', memberController.list);
router.post('/members', memberController.create);
router.get('/members/:id/profile', memberController.profile);
router.get('/members/:id/dashboard', memberController.dashboard);

// --- prescriptions -----------------------------------------------------------
router.post(
  '/prescriptions/upload',
  upload.single('prescription'),
  prescriptionController.upload
);
router.get('/prescriptions/:id', prescriptionController.getOne);
router.post('/prescriptions/:id/result', prescriptionController.submitResult);

module.exports = router;
