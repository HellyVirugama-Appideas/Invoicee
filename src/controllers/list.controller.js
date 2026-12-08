'use strict';

const crypto = require('crypto');
const ApiError = require('../utils/ApiError');
const fail = require('../utils/fail');
const { ok } = require('../utils/respond');
const { ExportOtp } = require('../models');
const { sendMail, layout } = require('../services/mail');
const { otp: otpCfg } = require('../config/env');
const L = require('../services/listing');

// Which modules need an email OTP before export.
//   null              -> every module (clients, invoices, taxes, currencies)
//   ['clients']       -> only the listed modules
const OTP_MODULES = null;

const OTP_MINUTES = Number(otpCfg?.expiresMinutes) || 10;
const OTP_RESEND_SECONDS = Number(otpCfg?.resendSeconds) || 60;
const OTP_MAX_ATTEMPTS = Number(otpCfg?.maxAttempts) || 5;

/* ====================================================================
 * HELPERS
 * ==================================================================== */

function moduleOf(req) {
  try {
    return req.moduleName || req.params.module;
  } catch (err) {
    throw fail(err, 'Could not read module name');
  }
}

function requiresOtp(moduleName) {
  return !OTP_MODULES || OTP_MODULES.includes(moduleName);
}

/** The OTP is tied to the user AND the module, so a clients OTP cannot export invoices. */
function exportOtpHash(userId, moduleName, code) {
  try {
    return crypto.createHmac('sha256', process.env.JWT_SECRET).update(`${userId}:${moduleName}:${code}`).digest('hex');
  } catch (err) {
    throw fail(err, 'Could not hash OTP');
  }
}

function maskEmail(email) {
  try {
    return String(email).replace(/^(.{2})(.*)(@.*)$/, (m, a, b, c) => `${a}${'*'.repeat(Math.max(b.length, 2))}${c}`);
  } catch (err) {
    throw fail(err, 'Could not mask email');
  }
}

/**
 * Checks the OTP sent with the export request (header `x-export-otp` or query `?otp=`).
 * A correct OTP can be used only once.
 */
async function verifyExportOtp(req, moduleName) {
  try {
    const given = String(req.get('x-export-otp') || req.query.otp || '').trim();
    delete req.query.otp; // so the listing service never treats it as a filter

    if (!/^\d{6}$/.test(given)) {
      throw new ApiError(403, 'OTP is required to export. Please request an OTP first');
    }

    const rec = await ExportOtp.findOne({ user_id: req.user._id, module: moduleName });
    if (!rec || rec.expires_at < new Date()) {
      throw new ApiError(403, 'OTP has expired, please request a new OTP');
    }

    if (rec.attempts >= OTP_MAX_ATTEMPTS) {
      await rec.deleteOne();
      throw new ApiError(429, 'Too many wrong attempts, please request a new OTP');
    }

    const a = Buffer.from(exportOtpHash(req.user._id, moduleName, given));
    const b = Buffer.from(rec.code_hash);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      rec.attempts += 1;
      await rec.save();
      throw new ApiError(403, `Invalid OTP (${Math.max(OTP_MAX_ATTEMPTS - rec.attempts, 0)} attempts left)`);
    }

    await rec.deleteOne(); // one OTP = one export
  } catch (err) {
    throw fail(err, 'Could not verify export OTP');
  }
}

/* ====================================================================
 * HANDLERS
 * ==================================================================== */

/** Fix the module inside a route:  router.get('/clients', listing.use('clients'), listing.list) */
exports.use = (name) => (req, res, next) => {
  try {
    req.moduleName = name;
    return next();
  } catch (err) {
    return next(fail(err, 'Could not set module'));
  }
};

/** GET /list/:module?search=&limit=10|25|50|100&page=1&sort=-createdAt&<filters> */
exports.list = async (req, res, next) => {
  try {
    const { data, meta } = await L.list(moduleOf(req), req);
    return ok(res, data, { meta });
  } catch (err) {
    return next(fail(err, 'Could not load list'));
  }
};

/** GET /list/:module/filters - dropdown options of the filters */
exports.filters = async (req, res, next) => {
  try {
    return ok(res, await L.filterOptions(moduleOf(req)));
  } catch (err) {
    return next(fail(err, 'Could not load filters'));
  }
};

/** POST /list/:module/export/otp - emails a 6-digit OTP to the logged-in admin's email */
exports.sendExportOtp = async (req, res, next) => {
  try {
    const moduleName = moduleOf(req);
    const user = req.user;
    if (!user) throw ApiError.unauthorized('Please login first');
    if (!user.email) throw ApiError.badRequest('Your account has no email address');

    // Do not allow OTP spamming
    const previous = await ExportOtp.findOne({ user_id: user._id });
    if (previous) {
      const wait = Math.ceil((previous.sent_at.getTime() + OTP_RESEND_SECONDS * 1000 - Date.now()) / 1000);
      if (wait > 0) throw new ApiError(429, `Please wait ${wait} seconds before requesting a new OTP`, { retry_after: wait });
    }

    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    await ExportOtp.findOneAndUpdate(
      { user_id: user._id },
      {
        module: moduleName,
        code_hash: exportOtpHash(user._id, moduleName, code),
        attempts: 0,
        sent_at: new Date(),
        expires_at: new Date(Date.now() + OTP_MINUTES * 60 * 1000),
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    try {
      await sendMail({
        to: user.email,
        toName: user.name,
        subject: `Your export OTP is ${code}`,
        html: layout(
          'Export verification',
          `<p>Your one-time password to export <b>${moduleName}</b> is:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>It is valid for ${OTP_MINUTES} minutes and can be used once. If this was not you, please change your password.</p>`
        ),
      });
    } catch (mailErr) {
      console.error('Export OTP mail failed:', mailErr.message);
      if (!otpCfg?.debug) {
        await ExportOtp.deleteOne({ user_id: user._id }); // let the admin retry immediately
        throw new ApiError(502, `OTP email could not be sent: ${mailErr.message}`);
      }
    }

    return ok(
      res,
      {
        email: maskEmail(user.email),
        expires_in: OTP_MINUTES * 60,
        resend_after: OTP_RESEND_SECONDS,
        ...(otpCfg?.debug ? { dev_otp: code } : {}),
      },
      { msg: 'OTP sent to your email' }
    );
  } catch (err) {
    return next(fail(err, 'Could not send export OTP'));
  }
};

/** GET /list/:module/export?format=csv|xlsx&otp=123456&<same search + filters as the table> */
exports.export = async (req, res, next) => {
  try {
    const moduleName = moduleOf(req);
    if (requiresOtp(moduleName)) await verifyExportOtp(req, moduleName);

    const file = await L.exportData(moduleName, req);
    return res
      .set({
        'Content-Type': file.type,
        'Content-Disposition': `attachment; filename="${file.filename}"`,
        'Cache-Control': 'no-store',
      })
      .send(file.body);
  } catch (err) {
    return next(fail(err, 'Could not export data'));
  }
};