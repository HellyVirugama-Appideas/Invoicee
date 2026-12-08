// const bcrypt = require('bcryptjs');
// const crypto = require('crypto');
// const ApiError = require('../utils/ApiError');
// const fail = require('../utils/fail.js');
// const { ok, msg } = require('../utils/respond');
// const { escapeRegex } = require('../utils/pagination');
// const { signToken, signOtpToken, verifyOtpToken, hashToken } = require('../middleware/auth');
// const { removeFile } = require('../middleware/upload');
// const { User, PasswordReset, OtpCode, RevokedToken } = require('../models');
// const { sendMail, layout } = require('../services/mail');
// const { frontendUrl, otp: otpCfg } = require('../config/env');

// /* ====================================================================
//  * HELPERS
//  * ==================================================================== */

// function sha(value) {
//   try {
//     return crypto.createHash('sha256').update(String(value)).digest('hex');
//   } catch (err) {
//     throw fail(err, 'Could not hash value');
//   }
// }

// function otpHash(userId, code) {
//   try {
//     return crypto.createHmac('sha256', process.env.JWT_SECRET).update(`${userId}:${code}`).digest('hex');
//   } catch (err) {
//     throw fail(err, 'Could not hash OTP');
//   }
// }

// function maskEmail(email) {
//   try {
//     return String(email).replace(/^(.{2})(.*)(@.*)$/, (m, a, b, c) => `${a}${'*'.repeat(Math.max(b.length, 2))}${c}`);
//   } catch (err) {
//     throw fail(err, 'Could not mask email');
//   }
// }

// /** Creates a new OTP, stores its hash in the DB and emails it. Returns the code only in debug mode. */
// async function issueOtp(user) {
//   try {
//     const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');

//     await OtpCode.findOneAndUpdate(
//       { user_id: user._id },
//       {
//         code_hash: otpHash(user._id, code),
//         attempts: 0,
//         sent_at: new Date(),
//         expires_at: new Date(Date.now() + otpCfg.expiresMinutes * 60 * 1000),
//       },
//       { upsert: true, new: true, setDefaultsOnInsert: true }
//     );

//     try {
//       await sendMail({
//         to: user.email,
//         toName: user.name,
//         subject: `Your login OTP is ${code}`,
//         html: layout(
//           'Login verification',
//           `<p>Your one-time password is:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>It is valid for ${otpCfg.expiresMinutes} minutes. If this was not you, please change your password.</p>`
//         ),
//       });
//     } catch (mailErr) {
//       console.error('OTP mail failed:', mailErr.message);
//       if (!otpCfg.debug) throw new ApiError(502, `OTP email could not be sent: ${mailErr.message}`);
//     }

//     return otpCfg.debug ? code : undefined;
//   } catch (err) {
//     throw fail(err, 'Could not issue OTP');
//   }
// }

// function otpResponse(user, code) {
//   try {
//     return {
//       otp_required: true,
//       otp_token: signOtpToken(user._id),
//       email: maskEmail(user.email),
//       expires_in: otpCfg.expiresMinutes * 60,
//       resend_after: otpCfg.resendSeconds,
//       ...(code ? { dev_otp: code } : {}),
//     };
//   } catch (err) {
//     throw fail(err, 'Could not build OTP response');
//   }
// }

// /* ====================================================================
//  * HANDLERS
//  * ==================================================================== */

// /**
//  * POST /auth/login   ("Email or Username" + Password)
//  *  OTP on (default)          : correct password -> OTP is emailed, answer has otp_required + otp_token (no token yet)
//  *  OTP off (OTP_ENABLED=false): token is returned directly
//  */
// exports.login = async (req, res, next) => {
//   try {
//     const { login, email, username, password } = req.body;
//     const id = String(login || email || username || '').trim().toLowerCase();
//     if (!id || !password) throw ApiError.badRequest('Email/username and password are required');

//     const user = await User.findOne({
//       $or: [{ email: id }, { username: new RegExp(`^${escapeRegex(id)}$`, 'i') }],
//     }).select('+password');

//     if (!user || !user.password || !(await bcrypt.compare(password, user.password))) {
//       throw ApiError.unauthorized('Invalid credentials');
//     }

//     // if (!otpCfg.enabled) return ok(res, { token: signToken(user._id), user });

//     // const code = await issueOtp(user);
//     // return ok(res, otpResponse(user, code), { msg: 'OTP sent to your email' });
//     // TESTING: OTP disabled, direct login
//     return ok(res, { token: signToken(user._id), user });
//   } catch (err) {
//     return next(fail(err, 'Login failed'));
//   }
// };

// /** POST /auth/verify-otp - OTP screen "Verify" button -> final token */
// exports.verifyOtp = async (req, res, next) => {
//   try {
//     const userId = verifyOtpToken(req.body.otp_token);
//     const rec = await OtpCode.findOne({ user_id: userId });
//     if (!rec || rec.expires_at < new Date()) throw ApiError.unauthorized('OTP has expired, please resend OTP');

//     if (rec.attempts >= otpCfg.maxAttempts) {
//       await rec.deleteOne();
//       throw new ApiError(429, 'Too many wrong attempts, please login again');
//     }

//     const given = Buffer.from(otpHash(userId, String(req.body.otp || '')));
//     const real = Buffer.from(rec.code_hash);
//     if (given.length !== real.length || !crypto.timingSafeEqual(given, real)) {
//       rec.attempts += 1;
//       await rec.save();
//       throw ApiError.unauthorized(`Invalid OTP (${Math.max(otpCfg.maxAttempts - rec.attempts, 0)} attempts left)`);
//     }

//     await rec.deleteOne();
//     const user = await User.findById(userId);
//     if (!user) throw ApiError.unauthorized('User no longer exists');

//     return ok(res, { token: signToken(user._id), user });
//   } catch (err) {
//     return next(fail(err, 'Could not verify OTP'));
//   }
// };

// /** POST /auth/resend-otp - OTP screen "Resend OTP" */
// exports.resendOtp = async (req, res, next) => {
//   try {
//     const userId = verifyOtpToken(req.body.otp_token);
//     const user = await User.findById(userId);
//     if (!user) throw ApiError.unauthorized('User no longer exists');

//     const rec = await OtpCode.findOne({ user_id: userId });
//     if (rec) {
//       const wait = Math.ceil((rec.sent_at.getTime() + otpCfg.resendSeconds * 1000 - Date.now()) / 1000);
//       if (wait > 0) throw new ApiError(429, `Please wait ${wait} seconds before requesting a new OTP`, { retry_after: wait });
//     }

//     const code = await issueOtp(user);
//     return ok(res, otpResponse(user, code), { msg: 'OTP sent again' });
//   } catch (err) {
//     return next(fail(err, 'Could not resend OTP'));
//   }
// };

// /** GET /auth/me - header (name, photo) + profile page */
// exports.me = async (req, res, next) => {
//   try {
//     return ok(res, req.user);
//   } catch (err) {
//     return next(fail(err, 'Could not load profile'));
//   }
// };

// /** POST /auth/forgot-password - "Lost your password?" */
// exports.forgotPassword = async (req, res, next) => {
//   try {
//     const email = String(req.body.email || '').toLowerCase();
//     const user = await User.findOne({ email });

//     // Always answer the same so nobody can find out which emails exist.
//     if (user) {
//       const token = crypto.randomBytes(32).toString('hex');
//       await PasswordReset.deleteMany({ email });
//       await PasswordReset.create({ email, token: sha(token), expires_at: new Date(Date.now() + 60 * 60 * 1000) });

//       const link = `${frontendUrl}/reset-password?token=${token}&email=${encodeURIComponent(email)}`;
//       try {
//         await sendMail({
//           to: email,
//           subject: 'Reset your password',
//           html: layout('Reset your password', `<p>Click the link below to reset your password (valid for 1 hour):</p><p><a href="${link}">${link}</a></p>`),
//         });
//       } catch (mailErr) {
//         console.error('Password reset mail failed:', mailErr.message);
//       }
//     }

//     return msg(res, 'If that email exists, a reset link has been sent');
//   } catch (err) {
//     return next(fail(err, 'Could not process password reset request'));
//   }
// };

// /** POST /auth/reset-password */
// exports.resetPassword = async (req, res, next) => {
//   try {
//     const email = String(req.body.email || '').toLowerCase();
//     const rec = await PasswordReset.findOne({ email, token: sha(req.body.token) });
//     if (!rec || rec.expires_at < new Date()) throw ApiError.badRequest('Reset link is invalid or has expired');

//     const user = await User.findOne({ email });
//     if (!user) throw ApiError.notFound('User not found');

//     user.password = await bcrypt.hash(req.body.password, 10);
//     await user.save();
//     await PasswordReset.deleteMany({ email });

//     return msg(res, 'Password has been reset');
//   } catch (err) {
//     return next(fail(err, 'Could not reset password'));
//   }
// };

// /** PUT /auth/profile - Username, Name, Email, Phone, Password (blank = keep), Photo (multipart field `photo`) */
// exports.updateProfile = async (req, res, next) => {
//   try {
//     const user = await User.findById(req.user._id).select('+password');
//     if (!user) throw ApiError.notFound('User not found');

//     ['username', 'name', 'email', 'phone'].forEach((k) => {
//       if (req.body[k] !== undefined) user[k] = req.body[k];
//     });
//     if (req.body.password) user.password = await bcrypt.hash(req.body.password, 10);
//     if (req.file) {
//       removeFile('users', user.photo);
//       user.photo = req.file.filename;
//     }

//     try {
//       await user.save();
//     } catch (saveErr) {
//       if (req.file) removeFile('users', req.file.filename); // do not keep the new photo if save failed
//       throw saveErr;
//     }

//     return ok(res, user, { msg: 'Profile updated' });
//   } catch (err) {
//     return next(fail(err, 'Could not update profile'));
//   }
// };

// /** POST /auth/logout - this token stops working; logging out twice is fine */
// exports.logout = async (req, res, next) => {
//   try {
//     const token_hash = hashToken(req.token);
//     await RevokedToken.updateOne(
//       { token_hash },
//       { $setOnInsert: { token_hash, user_id: req.user._id, expires_at: new Date(req.tokenExp * 1000) } },
//       { upsert: true }
//     );
//     await OtpCode.deleteOne({ user_id: req.user._id });

//     return msg(res, 'Logged out successfully');
//   } catch (err) {
//     return next(fail(err, 'Could not log out'));
//   }
// };


const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { authenticator } = require('otplib');
const QRCode = require('qrcode');
const ApiError = require('../utils/ApiError');
const fail = require('../utils/fail');
const { encrypt, decrypt } = require('../utils/secretBox');
const { ok, msg } = require('../utils/respond');
const { escapeRegex } = require('../utils/pagination');
const { signToken, signOtpToken, verifyOtpToken, hashToken } = require('../middleware/auth');
const { removeFile } = require('../middleware/upload');
const { User, PasswordReset, OtpCode, RevokedToken } = require('../models');
const { sendMail, layout } = require('../services/mail');
const { frontendUrl, otp: otpCfg } = require('../config/env');

// Google Authenticator codes change every 30s. window: 1 accepts the previous / next code too (small clock difference).
authenticator.options = { window: 1 };

const APP_NAME = process.env.APP_NAME || 'Invoicer';
const OTP_TOKEN_MINUTES = Number(otpCfg?.expiresMinutes) || 5;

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

/** Checks a 6-digit Google Authenticator code against an (encrypted) secret. */
function isValidTotp(code, encryptedSecret) {
  try {
    const token = String(code || '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(token) || !encryptedSecret) return false;
    return authenticator.verify({ token, secret: decrypt(encryptedSecret) });
  } catch (err) {
    throw fail(err, 'Could not verify authenticator code');
  }
}

/* ====================================================================
 * LOGIN  (password  ->  Google Authenticator code)
 * ==================================================================== */

/**
 * POST /auth/login   ("Email or Username" + Password)
 *  - Google Authenticator NOT set up for this user (or OTP_ENABLED=false): token is returned directly
 *  - Google Authenticator set up: answer has otp_required + otp_token (no token yet),
 *    then call POST /auth/verify-otp with the 6-digit code from the app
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

    if (!otpCfg.enabled || !user.totp_enabled) {
      return ok(res, { token: signToken(user._id), user });
    }

    // Only used to count wrong attempts and to expire the "enter your code" step
    await OtpCode.findOneAndUpdate(
      { user_id: user._id },
      { code_hash: 'totp', attempts: 0, sent_at: new Date(), expires_at: new Date(Date.now() + OTP_TOKEN_MINUTES * 60 * 1000) },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return ok(
      res,
      { otp_required: true, method: 'authenticator', otp_token: signOtpToken(user._id), expires_in: OTP_TOKEN_MINUTES * 60 },
      { msg: 'Enter the 6-digit code from Google Authenticator' }
    );
  } catch (err) {
    return next(fail(err, 'Login failed'));
  }
};

/** POST /auth/verify-otp  { otp_token, otp }  -> final token */
exports.verifyOtp = async (req, res, next) => {
  try {
    const userId = verifyOtpToken(req.body.otp_token);
    const rec = await OtpCode.findOne({ user_id: userId });
    if (!rec || rec.expires_at < new Date()) throw ApiError.unauthorized('Session expired, please login again');

    if (rec.attempts >= otpCfg.maxAttempts) {
      await rec.deleteOne();
      throw new ApiError(429, 'Too many wrong attempts, please login again');
    }

    const user = await User.findById(userId).select('+totp_secret');
    if (!user) throw ApiError.unauthorized('User no longer exists');

    if (!isValidTotp(req.body.otp, user.totp_secret)) {
      rec.attempts += 1;
      await rec.save();
      throw ApiError.unauthorized(`Invalid code (${Math.max(otpCfg.maxAttempts - rec.attempts, 0)} attempts left)`);
    }

    await rec.deleteOne();
    user.totp_secret = undefined; // never send the secret back
    return ok(res, { token: signToken(user._id), user });
  } catch (err) {
    return next(fail(err, 'Could not verify code'));
  }
};

/* ====================================================================
 * GOOGLE AUTHENTICATOR SETUP  (user must be logged in)
 * ==================================================================== */

/** POST /auth/2fa/setup - returns a QR code + manual key. 2FA is NOT active until /auth/2fa/enable. */
exports.setup2fa = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('+totp_temp_secret');
    if (!user) throw ApiError.notFound('User not found');
    if (user.totp_enabled) throw ApiError.conflict('Google Authenticator is already enabled');

    const secret = authenticator.generateSecret();
    user.totp_temp_secret = encrypt(secret);
    await user.save();

    const otpauthUrl = authenticator.keyuri(user.email, APP_NAME, secret);
    const qrCode = await QRCode.toDataURL(otpauthUrl); // "data:image/png;base64,..." -> use directly in <img src>

    return ok(res, { qr_code: qrCode, manual_key: secret, otpauth_url: otpauthUrl }, { msg: 'Scan the QR code with Google Authenticator' });
  } catch (err) {
    return next(fail(err, 'Could not start Google Authenticator setup'));
  }
};

/** POST /auth/2fa/enable  { code } - confirms the setup with the first code from the app */
exports.enable2fa = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('+totp_temp_secret');
    if (!user) throw ApiError.notFound('User not found');
    if (user.totp_enabled) throw ApiError.conflict('Google Authenticator is already enabled');
    if (!user.totp_temp_secret) throw ApiError.badRequest('Please start the setup first');

    if (!isValidTotp(req.body.code, user.totp_temp_secret)) {
      throw ApiError.badRequest('Invalid code. Please check the code in Google Authenticator and try again');
    }

    user.totp_secret = user.totp_temp_secret;
    user.totp_temp_secret = undefined;
    user.totp_enabled = true;
    await user.save();

    return msg(res, 'Google Authenticator enabled');
  } catch (err) {
    return next(fail(err, 'Could not enable Google Authenticator'));
  }
};

/** POST /auth/2fa/disable  { password, code } */
exports.disable2fa = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('+password +totp_secret');
    if (!user) throw ApiError.notFound('User not found');
    if (!user.totp_enabled) throw ApiError.badRequest('Google Authenticator is not enabled');

    if (!req.body.password || !(await bcrypt.compare(req.body.password, user.password))) {
      throw ApiError.unauthorized('Password is incorrect');
    }
    if (!isValidTotp(req.body.code, user.totp_secret)) {
      throw ApiError.badRequest('Invalid code');
    }

    user.totp_enabled = false;
    user.totp_secret = undefined;
    user.totp_temp_secret = undefined;
    await user.save();

    return msg(res, 'Google Authenticator disabled');
  } catch (err) {
    return next(fail(err, 'Could not disable Google Authenticator'));
  }
};

/* ====================================================================
 * PROFILE / PASSWORD / LOGOUT  (unchanged)
 * ==================================================================== */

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