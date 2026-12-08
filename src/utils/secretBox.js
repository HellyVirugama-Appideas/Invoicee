'use strict';

const crypto = require('crypto');
const fail = require('./fail');

// Encrypts small secrets (like the Google Authenticator key) before they are saved in the database.
// Key comes from TOTP_ENC_KEY (recommended) or falls back to JWT_SECRET.
function getKey() {
  const secret = process.env.TOTP_ENC_KEY || process.env.JWT_SECRET;
  if (!secret) throw new Error('TOTP_ENC_KEY or JWT_SECRET must be set');
  return crypto.createHash('sha256').update(String(secret)).digest(); // 32 bytes
}

/** text -> "iv.tag.encrypted" (base64 parts) */
function encrypt(text) {
  try {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
    const enc = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
  } catch (err) {
    throw fail(err, 'Could not encrypt secret');
  }
}

/** "iv.tag.encrypted" -> text */
function decrypt(payload) {
  try {
    const [iv, tag, enc] = String(payload).split('.').map((p) => Buffer.from(p, 'base64'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch (err) {
    throw fail(err, 'Could not decrypt secret');
  }
}

module.exports = { encrypt, decrypt };