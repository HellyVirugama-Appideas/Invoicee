require('dotenv').config();

const required = ['MONGODB_URI', 'JWT_SECRET'];
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Missing required env vars: ${missing.join(', ')} (copy .env.example to .env)`);
  if (process.env.NODE_ENV !== 'test') process.exit(1);
}

module.exports = {
  env: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGODB_URI,
  mongoDb: process.env.MONGODB_DB || undefined,
  jwt: {
    secret: process.env.JWT_SECRET,
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  },
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  appUrl: (process.env.APP_URL || 'http://localhost:5000').replace(/\/$/, ''),
  frontendUrl: (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, ''),
  otp: {
    enabled: String(process.env.OTP_ENABLED ?? 'true').toLowerCase() !== 'false', // login ke baad email OTP
    expiresMinutes: Number(process.env.OTP_EXPIRES_MINUTES) || 5,
    resendSeconds: Number(process.env.OTP_RESEND_SECONDS) || 30,
    maxAttempts: Number(process.env.OTP_MAX_ATTEMPTS) || 5,
    debug: String(process.env.OTP_DEBUG || 'false').toLowerCase() === 'true' && process.env.NODE_ENV !== 'production', // sirf local testing: OTP response me aata hai
  },
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    fromEmail: process.env.MAIL_FROM_EMAIL || 'no-reply@example.com',
    fromName: process.env.MAIL_FROM_NAME || 'Invoicer',
  },
  seedAdmin: {
    name: process.env.ADMIN_NAME || 'Admin User',
    email: process.env.ADMIN_EMAIL || 'admin@example.com',
    username: process.env.ADMIN_USERNAME || 'admin',
    password: process.env.ADMIN_PASSWORD || 'ChangeMe@123',
  },
};
