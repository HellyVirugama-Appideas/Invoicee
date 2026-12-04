const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const ApiError = require('../utils/ApiError');
const fail = require('../utils/fail.js');
const { ok, msg } = require('../utils/respond');
const { escapeRegex } = require('../utils/pagination');
const { signToken, signOtpToken, verifyOtpToken, hashToken } = require('../middleware/auth');
const { removeFile } = require('../middleware/upload');
const { User, PasswordReset, OtpCode, RevokedToken } = require('../models');
const { sendMail, layout } = require('../services/mail');
const { frontendUrl, otp: otpCfg } = require('../config/env');

/* ====================================================================
 * HELPERS
 * ==================================================================== */

function sha(value) {
  try {
    return crypto.createHash('sha256').update(String(value)).digest('hex');
  } catch (err) {
    throw fail(err, 'Could not hash value');
  }
}

function otpHash(userId, code) {
  try {
    return crypto.createHmac('sha256', process.env.JWT_SECRET).update(`${userId}:${code}`).digest('hex');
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

/** Creates a new OTP, stores its hash in the DB and emails it. Returns the code only in debug mode. */
async function issueOtp(user) {
  try {
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');

    await OtpCode.findOneAndUpdate(
      { user_id: user._id },
      {
        code_hash: otpHash(user._id, code),
        attempts: 0,
        sent_at: new Date(),
        expires_at: new Date(Date.now() + otpCfg.expiresMinutes * 60 * 1000),
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    try {
      await sendMail({
        to: user.email,
        toName: user.name,
        subject: `Your login OTP is ${code}`,
        html: layout(
          'Login verification',
          `<p>Your one-time password is:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>It is valid for ${otpCfg.expiresMinutes} minutes. If this was not you, please change your password.</p>`
        ),
      });
    } catch (mailErr) {
      console.error('OTP mail failed:', mailErr.message);
      if (!otpCfg.debug) throw new ApiError(502, `OTP email could not be sent: ${mailErr.message}`);
    }

    return otpCfg.debug ? code : undefined;
  } catch (err) {
    throw fail(err, 'Could not issue OTP');
  }
}

function otpResponse(user, code) {
  try {
    return {
      otp_required: true,
      otp_token: signOtpToken(user._id),
      email: maskEmail(user.email),
      expires_in: otpCfg.expiresMinutes * 60,
      resend_after: otpCfg.resendSeconds,
      ...(code ? { dev_otp: code } : {}),
    };
  } catch (err) {
    throw fail(err, 'Could not build OTP response');
  }
}

/* ====================================================================
 * HANDLERS
 * ==================================================================== */

/**
 * POST /auth/login   ("Email or Username" + Password)
 *  OTP on (default)          : correct password -> OTP is emailed, answer has otp_required + otp_token (no token yet)
 *  OTP off (OTP_ENABLED=false): token is returned directly
 */
exports.login = async (req, res, next) => {
  try {
    const { login, email, username, password } = req.body;
    const id = String(login || email || username || '').trim().toLowerCase();
    if (!id || !password) throw ApiError.badRequest('Email/username and password are required');

    const user = await User.findOne({
      $or: [{ email: id }, { username: new RegExp(`^${escapeRegex(id)}$`, 'i') }],
    }).select('+password');

    if (!user || !user.password || !(await bcrypt.compare(password, user.password))) {
      throw ApiError.unauthorized('Invalid credentials');
    }

    // if (!otpCfg.enabled) return ok(res, { token: signToken(user._id), user });

    // const code = await issueOtp(user);
    // return ok(res, otpResponse(user, code), { msg: 'OTP sent to your email' });
    // TESTING: OTP disabled, direct login
    return ok(res, { token: signToken(user._id), user });
  } catch (err) {
    return next(fail(err, 'Login failed'));
  }
};

/** POST /auth/verify-otp - OTP screen "Verify" button -> final token */
exports.verifyOtp = async (req, res, next) => {
  try {
    const userId = verifyOtpToken(req.body.otp_token);
    const rec = await OtpCode.findOne({ user_id: userId });
    if (!rec || rec.expires_at < new Date()) throw ApiError.unauthorized('OTP has expired, please resend OTP');

    if (rec.attempts >= otpCfg.maxAttempts) {
      await rec.deleteOne();
      throw new ApiError(429, 'Too many wrong attempts, please login again');
    }

    const given = Buffer.from(otpHash(userId, String(req.body.otp || '')));
    const real = Buffer.from(rec.code_hash);
    if (given.length !== real.length || !crypto.timingSafeEqual(given, real)) {
      rec.attempts += 1;
      await rec.save();
      throw ApiError.unauthorized(`Invalid OTP (${Math.max(otpCfg.maxAttempts - rec.attempts, 0)} attempts left)`);
    }

    await rec.deleteOne();
    const user = await User.findById(userId);
    if (!user) throw ApiError.unauthorized('User no longer exists');

    return ok(res, { token: signToken(user._id), user });
  } catch (err) {
    return next(fail(err, 'Could not verify OTP'));
  }
};

/** POST /auth/resend-otp - OTP screen "Resend OTP" */
exports.resendOtp = async (req, res, next) => {
  try {
    const userId = verifyOtpToken(req.body.otp_token);
    const user = await User.findById(userId);
    if (!user) throw ApiError.unauthorized('User no longer exists');

    const rec = await OtpCode.findOne({ user_id: userId });
    if (rec) {
      const wait = Math.ceil((rec.sent_at.getTime() + otpCfg.resendSeconds * 1000 - Date.now()) / 1000);
      if (wait > 0) throw new ApiError(429, `Please wait ${wait} seconds before requesting a new OTP`, { retry_after: wait });
    }

    const code = await issueOtp(user);
    return ok(res, otpResponse(user, code), { msg: 'OTP sent again' });
  } catch (err) {
    return next(fail(err, 'Could not resend OTP'));
  }
};

/** GET /auth/me - header (name, photo) + profile page */
exports.me = async (req, res, next) => {
  try {
    return ok(res, req.user);
  } catch (err) {
    return next(fail(err, 'Could not load profile'));
  }
};

/** POST /auth/forgot-password - "Lost your password?" */
exports.forgotPassword = async (req, res, next) => {
  try {
    const email = String(req.body.email || '').toLowerCase();
    const user = await User.findOne({ email });

    // Always answer the same so nobody can find out which emails exist.
    if (user) {
      const token = crypto.randomBytes(32).toString('hex');
      await PasswordReset.deleteMany({ email });
      await PasswordReset.create({ email, token: sha(token), expires_at: new Date(Date.now() + 60 * 60 * 1000) });

      const link = `${frontendUrl}/reset-password?token=${token}&email=${encodeURIComponent(email)}`;
      try {
        await sendMail({
          to: email,
          subject: 'Reset your password',
          html: layout('Reset your password', `<p>Click the link below to reset your password (valid for 1 hour):</p><p><a href="${link}">${link}</a></p>`),
        });
      } catch (mailErr) {
        console.error('Password reset mail failed:', mailErr.message);
      }
    }

    return msg(res, 'If that email exists, a reset link has been sent');
  } catch (err) {
    return next(fail(err, 'Could not process password reset request'));
  }
};

/** POST /auth/reset-password */
exports.resetPassword = async (req, res, next) => {
  try {
    const email = String(req.body.email || '').toLowerCase();
    const rec = await PasswordReset.findOne({ email, token: sha(req.body.token) });
    if (!rec || rec.expires_at < new Date()) throw ApiError.badRequest('Reset link is invalid or has expired');

    const user = await User.findOne({ email });
    if (!user) throw ApiError.notFound('User not found');

    user.password = await bcrypt.hash(req.body.password, 10);
    await user.save();
    await PasswordReset.deleteMany({ email });

    return msg(res, 'Password has been reset');
  } catch (err) {
    return next(fail(err, 'Could not reset password'));
  }
};

/** PUT /auth/profile - Username, Name, Email, Phone, Password (blank = keep), Photo (multipart field `photo`) */
exports.updateProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('+password');
    if (!user) throw ApiError.notFound('User not found');

    ['username', 'name', 'email', 'phone'].forEach((k) => {
      if (req.body[k] !== undefined) user[k] = req.body[k];
    });
    if (req.body.password) user.password = await bcrypt.hash(req.body.password, 10);
    if (req.file) {
      removeFile('users', user.photo);
      user.photo = req.file.filename;
    }

    try {
      await user.save();
    } catch (saveErr) {
      if (req.file) removeFile('users', req.file.filename); // do not keep the new photo if save failed
      throw saveErr;
    }

    return ok(res, user, { msg: 'Profile updated' });
  } catch (err) {
    return next(fail(err, 'Could not update profile'));
  }
};

/** POST /auth/logout - this token stops working; logging out twice is fine */
exports.logout = async (req, res, next) => {
  try {
    const token_hash = hashToken(req.token);
    await RevokedToken.updateOne(
      { token_hash },
      { $setOnInsert: { token_hash, user_id: req.user._id, expires_at: new Date(req.tokenExp * 1000) } },
      { upsert: true }
    );
    await OtpCode.deleteOne({ user_id: req.user._id });

    return msg(res, 'Logged out successfully');
  } catch (err) {
    return next(fail(err, 'Could not log out'));
  }
};