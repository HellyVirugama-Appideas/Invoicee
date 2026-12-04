// const express = require('express');
// const cors = require('cors');
// const helmet = require('helmet');
// const morgan = require('morgan');
// const rateLimit = require('express-rate-limit');
// const path = require('path');
// const cfg = require('./config/env');
// const { notFound, errorHandler } = require('./middleware/error');

// const app = express();
// app.set('trust proxy', 1);

// app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
// app.use(cors({ origin: cfg.corsOrigins.length ? cfg.corsOrigins : true, credentials: true }));
// if (cfg.env !== 'test') app.use(morgan(cfg.isProd ? 'combined' : 'dev'));

// app.use(express.json({ limit: '2mb' }));
// app.use(express.urlencoded({ extended: true }));

// // brute-force protection on login / password reset
// const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { success: false, msg: 'Too many attempts, try again later' } });
// app.use(['/api/v1/auth/login', '/api/v1/auth/forgot-password', '/api/v1/auth/reset-password'], authLimiter);

// app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads'), { index: false, dotfiles: 'deny' }));
// app.get('/health', (req, res) => res.json({ success: true, status: 'ok', time: new Date().toISOString() }));
// app.use('/api/v1', require('./routes'));

// app.use(notFound);
// app.use(errorHandler);

// module.exports = app;


const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const path = require('path');
const cfg = require('./config/env');
const { notFound, errorHandler } = require('./middleware/error');

const app = express();
app.set('trust proxy', 1);

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: cfg.corsOrigins.length ? cfg.corsOrigins : true, credentials: true, exposedHeaders: ['Content-Disposition'] }));
if (cfg.env !== 'test') app.use(morgan(cfg.isProd ? 'combined' : 'dev'));

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// brute-force protection on login / password reset
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: Number(process.env.AUTH_RATE_LIMIT) || 60, standardHeaders: true, legacyHeaders: false, message: { success: false, msg: 'Too many attempts, try again later' } });
app.use(['/api/v1/auth/login', '/api/v1/auth/verify-otp', '/api/v1/auth/resend-otp', '/api/v1/auth/forgot-password', '/api/v1/auth/reset-password'], authLimiter);

app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads'), { index: false, dotfiles: 'deny' }));
app.get('/health', (req, res) => res.json({ success: true, status: 'ok', time: new Date().toISOString() }));
app.use('/api/v1', require('./routes'));

app.use(notFound);
app.use(errorHandler);

module.exports = app;