const { isProd } = require('../config/env');

function notFound(req, res) {
  res.status(404).json({ success: false, msg: `Route not found: ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let status = err.status || err.statusCode || 500;
  let msg = err.message || 'Server error';
  let details = err.details;

  if (err.name === 'ValidationError' && err.errors) { // mongoose
    status = 422;
    details = Object.fromEntries(Object.entries(err.errors).map(([k, v]) => [k, v.message]));
    msg = 'Validation failed';
  } else if (err.code === 11000) {
    status = 409;
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    msg = `A record with this ${field} already exists`;
  } else if (err.name === 'CastError') {
    status = 400;
    msg = `Invalid ${err.path}`;
  } else if (err.name === 'MulterError') {
    status = 400;
  }
  if (status >= 500) console.error(err);
  res.status(status).json({ success: false, msg: status >= 500 && isProd ? 'Server error' : msg, ...(details ? { errors: details } : {}) });
}

module.exports = { notFound, errorHandler };