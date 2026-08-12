const multer = require('multer');
const config = require('../config/env');

// Memory storage: the file goes straight from the request buffer to S3 without
// touching the local disk.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.upload.maxBytes },
  fileFilter: (req, file, cb) => {
    if (config.upload.allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('That file type is not supported. Upload a JPG, PNG, WEBP or PDF.'), false);
    }
  },
});

module.exports = upload;
