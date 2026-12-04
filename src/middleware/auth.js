const jwt = require('jsonwebtoken');
const cfg = require('../config/env');
const ApiError = require('../utils/ApiError');
const crypto = require('crypto');
const { User, RevokedToken } = require('../models');

const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

const signToken = (id) => jwt.sign({ sub: String(id), type: 'admin' }, cfg.jwt.secret, { expiresIn: cfg.jwt.expiresIn });

// Login ke baad OTP verify hone tak sirf ye chhota token milta hai (isse koi API nahi chalti)
const signOtpToken = (id) => jwt.sign({ sub: String(id), type: 'otp' }, cfg.jwt.secret, { expiresIn: '10m' });
function verifyOtpToken(token) {
  let payload;
  try { payload = jwt.verify(token, cfg.jwt.secret); } catch { throw ApiError.unauthorized('OTP session expired, please login again'); }
  if (payload.type !== 'otp') throw ApiError.unauthorized('Invalid OTP session');
  return payload.sub;
}

// Every API except login / forgot / reset password needs `Authorization: Bearer <token>`
async function auth(req, res, next) {
  try {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) throw ApiError.unauthorized('Authentication required');
    let payload;
    try { payload = jwt.verify(token, cfg.jwt.secret); } catch { throw ApiError.unauthorized('Invalid or expired token'); }
    if (payload.type !== 'admin') throw ApiError.unauthorized('Invalid token');
    if (await RevokedToken.exists({ token_hash: hashToken(token) })) throw ApiError.unauthorized('You are logged out, please login again');
    const user = await User.findById(payload.sub);
    if (!user) throw ApiError.unauthorized('User no longer exists');
    req.user = user;
    req.token = token;
    req.tokenExp = payload.exp;
    next();
  } catch (e) { next(e); }
}

module.exports = { signToken, signOtpToken, verifyOtpToken, auth, hashToken };