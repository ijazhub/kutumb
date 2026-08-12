const multer = require('multer');
const config = require('../config/env');

function notFoundHandler(req, res) {
  res.status(404).json({
    error: 'not_found',
    message: `No route matches ${req.method} ${req.originalUrl}`,
  });
}

function errorHandler(err, req, res, _next) {
  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? `That file is larger than ${Math.round(config.upload.maxBytes / 1024 / 1024)}MB.`
        : err.message;
    return res.status(400).json({ error: 'upload_error', message });
  }

  if (err.message && err.message.includes('file type is not supported')) {
    return res.status(400).json({ error: 'unsupported_file_type', message: err.message });
  }

  const status = err.status || 500;
  if (status >= 500) console.error('[error]', err);

  res.status(status).json({
    error: err.code || (status >= 500 ? 'internal_error' : 'request_error'),
    message:
      status >= 500 && config.env === 'production'
        ? 'Something went wrong on our end. Try again in a moment.'
        : err.message,
  });
}

module.exports = { notFoundHandler, errorHandler };
