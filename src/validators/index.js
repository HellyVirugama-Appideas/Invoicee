const Joi = require('joi');

/* ====================================================================
 * HELPERS
 * ==================================================================== */

/** Optional text: may be empty or null. */
const text = () => Joi.string().trim().allow('', null);

/** 24-character Mongo id. */
const objectId = () => Joi.string().hex().length(24);

/** Values that may arrive as true / "true" / 1 / "1" / "Yes" (JSON or multipart form). */
const flag = () => Joi.any();

/** Number that may also arrive as a string or be empty. */
const looseNumber = () => Joi.alternatives().try(Joi.number(), Joi.string().trim().allow(''), Joi.valid(null));

/** Extra fields sent by the frontend (id, createdAt, ...) are allowed and ignored by the controllers. */
const object = (keys) => Joi.object(keys).unknown(true);

/* ====================================================================
 * AUTH
 * ==================================================================== */

exports.login = object({
  login: text(),
  email: text(),
  username: text(),
  password: Joi.string().required(),
}).or('login', 'email', 'username');

exports.verifyOtp = object({
  otp_token: Joi.string().required(),
  otp: Joi.string().trim().pattern(/^\d{6}$/).required().messages({ 'string.pattern.base': 'Code must be 6 digits' }),
});

exports.forgot = object({
  email: Joi.string().trim().email({ tlds: { allow: false } }).required(),
});

exports.reset = object({
  email: Joi.string().trim().email({ tlds: { allow: false } }).required(),
  token: Joi.string().required(),
  password: Joi.string().min(6).required(),
});

exports.profile = object({
  username: Joi.string().trim(),
  name: Joi.string().trim(),
  email: Joi.string().trim().email({ tlds: { allow: false } }),
  phone: text(),
  password: Joi.string().min(6).allow('', null), // blank = keep the old password
});

/* ====================================================================
 * CLIENTS
 * ==================================================================== */

const clientFields = {
  client_no: text(),
  company_name: text(),
  mobile: text(),
  phone: text(),
  website: text(),
  vat: text(),
  tax_number: text(),
  country: text(),
  state: text(),
  city: text(),
  postal_code: text(),
  address1: text(),
  address2: text(),
  otherdetails: text(),
  notes: text(),
};

exports.clientCreate = object({
  ...clientFields,
  name: Joi.string().trim().required(),
  email: Joi.string().trim().email({ tlds: { allow: false } }).required(),
});

exports.clientUpdate = object({
  ...clientFields,
  name: Joi.string().trim(),
  email: Joi.string().trim().email({ tlds: { allow: false } }),
});

/* ====================================================================
 * INVOICES
 * ==================================================================== */

// `items` may be a real array or a JSON string (multipart form). The controller checks every row.
const items = () => Joi.alternatives().try(Joi.array().min(1), Joi.string());

const invoiceFields = {
  number: text(),
  invoice_date: Joi.any(),
  due_date: Joi.any(),
  currency_id: text(),
  currency: text(),
  reverse_charge: flag(),
  original: flag(),
  duplicate: flag(),
  discount: looseNumber(),
  discount_mode: Joi.any(),
  terms: text(),
  notes: text(),
  bank_details: text(),
};

exports.invoice = object({
  ...invoiceFields,
  client_id: objectId(),
  client: objectId(),
  items: items().required(),
}).or('client_id', 'client');

exports.invoiceUpdate = object({
  ...invoiceFields,
  client_id: objectId(),
  client: objectId(),
  items: items(),
});

/* ====================================================================
 * SETTINGS
 * ==================================================================== */

exports.company = object({
  name: text(),
  contact: text(),
  email: Joi.string().trim().email({ tlds: { allow: false } }).allow('', null),
  phone: text(),
  address1: text(),
  address2: text(),
  city: text(),
  state: text(),
  postal_code: text(),
  country: text(),
  vat: text(),
  gst_number: Joi.string().trim().uppercase()
    .pattern(/^\d{2}[A-Z]{5}\d{4}[A-Z]{1}[A-Z\d]{1}Z[A-Z\d]{1}$/)
    .allow('', null)
    .messages({ 'string.pattern.base': 'GST number must be 15 characters, e.g. 24AARCA2568B1ZS' }),
  tan_number: Joi.string().trim().uppercase()
    .pattern(/^[A-Z]{4}\d{5}[A-Z]{1}$/)
    .allow('', null)
    .messages({ 'string.pattern.base': 'TAN must be 10 characters, e.g. AHMA12345B' }),
  website: text(),
  date_format: text(),
  thousand_separator: text(),
  decimal_separator: text(),
  decimals: looseNumber(),
});

exports.invoiceSettings = object({
  start_number: looseNumber(),
  terms: text(),
  due_days: looseNumber(),
  show_status: flag(),
});

exports.emailSettings = object({
  protocol: Joi.string().valid('smtp', 'mailgun', 'mandrill').allow('', null),
  smtp_host: text(),
  smtp_username: text(),
  smtp_password: text(),
  smtp_port: looseNumber(),
  mailgun_domain: text(),
  mailgun_secret: text(),
  mandrill_secret: text(),
  from_name: text(),
  from_email: Joi.string().trim().email({ tlds: { allow: false } }).allow('', null),
});

exports.numberSettings = object({
  client_number: text(),
  invoice_number: text(),
  estimate_number: text(),
});

exports.tax = object({
  name: Joi.string().trim().required(),
  value: Joi.number().min(0).required(),
  selected: flag(),
});

exports.taxUpdate = object({
  name: Joi.string().trim(),
  value: Joi.number().min(0),
  selected: flag(),
});

exports.currency = object({
  name: Joi.string().trim().required(),
  code: Joi.string().trim().min(2).max(10).required(),
  symbol: Joi.string().required(),
  exchange_rate: Joi.number().positive(),
  active: flag(),
  default_currency: flag(),
});

exports.currencyUpdate = object({
  name: Joi.string().trim(),
  code: Joi.string().trim().min(2).max(10),
  symbol: Joi.string(),
  exchange_rate: Joi.number().positive(),
  active: flag(),
  default_currency: flag(),
});

exports.template = object({
  subject: text(),
  body: text(),
});