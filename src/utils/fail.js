'use strict';

const ApiError = require('./ApiError');

// Errors that your global error middleware already knows how to turn into a proper response.
const PASS_THROUGH = ['ValidationError', 'CastError', 'MulterError', 'JsonWebTokenError', 'TokenExpiredError'];

/**
 * Use inside every catch block:  throw fail(err, 'Could not do X')   or   next(fail(err, '...'))
 *  - ApiError / errors with a status        -> returned untouched (400, 401, 404, 409 ...)
 *  - Mongoose / Multer / JWT / duplicate key -> returned untouched (error middleware handles them)
 *  - anything else                           -> wrapped into a readable 500 ApiError
 */
function fail(err, message) {
  if (err instanceof ApiError || err.status || err.statusCode) return err;
  if (PASS_THROUGH.includes(err.name) || err.code === 11000) return err;
  return new ApiError(500, `${message}: ${err.message}`);
}

module.exports = fail;