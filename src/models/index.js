'use strict';

const { makeSchema, mongoose } = require('./_base');
const { appUrl } = require('../config/env');

const { Schema } = mongoose;
const ObjectId = Schema.Types.ObjectId;

/* ====================================================================
 * HELPERS
 * ==================================================================== */

/** Optional trimmed text field that defaults to an empty string. */
const text = () => ({ type: String, default: '', trim: true });

/**
 * Virtual relation (so `.populate('client')` works).
 * These must be registered BEFORE the model is compiled, otherwise populate() ignores them.
 */
const relation = (ref, localField) => ({ ref, localField, foreignField: '_id', justOne: true });

const VIRTUALS = {
  Invoice: { client: relation('Client', 'client_id') },
  Payment: { invoice: relation('Invoice', 'invoice_id') },
};

/** Public URL of an uploaded file (only the file name is stored in the DB). */
const fileUrl = (folder, field) =>
  function getFileUrl() {
    return this[field] ? `${appUrl}/uploads/${folder}/${this[field]}` : null;
  };

/**
 * Creates (or re-uses) a model.
 *  - definition : schema definition
 *  - options.files : { field: uploadFolder }  -> adds a `<field>_url` virtual
 *  - other options are passed to makeSchema()
 */
function model(name, definition, { files = {}, ...schemaOptions } = {}) {
  if (mongoose.models[name]) return mongoose.models[name];

  const schema = makeSchema(definition, schemaOptions);

  Object.entries(VIRTUALS[name] || {}).forEach(([path, options]) => schema.virtual(path, options));
  Object.entries(files).forEach(([field, folder]) => schema.virtual(`${field}_url`).get(fileUrl(folder, field)));

  return mongoose.model(name, schema);
}

/* ====================================================================
 * AUTH
 * ==================================================================== */

const User = model(
  'User',
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    username: { type: String, required: true, unique: true, trim: true },
    phone: { type: String, default: '' },
    password: { type: String, required: true, select: false },
    photo: { type: String, default: null },

    // Google Authenticator (TOTP)
    totp_enabled: { type: Boolean, default: false },
    totp_secret: { type: String, select: false },      // saved secret (encrypted)
    totp_temp_secret: { type: String, select: false }, // only while the setup is not confirmed yet
  },
  { files: { photo: 'users' } }
);

const PasswordReset = model('PasswordReset', {
  email: { type: String, index: true },
  token: { type: String, index: true },
  expires_at: { type: Date, index: { expires: 0 } },
});

// Login step 2: one active record per user.
// Used to count wrong Google Authenticator attempts and to expire the "enter your code" step.
const OtpCode = model('OtpCode', {
  user_id: { type: ObjectId, ref: 'User', required: true, unique: true },
  code_hash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  sent_at: { type: Date, default: Date.now },
  expires_at: { type: Date, index: { expires: 0 } },
});

// After logout the token (its hash, never the plain token) is stored here.
// The record deletes itself when the token expires.
const RevokedToken = model('RevokedToken', {
  token_hash: { type: String, required: true, unique: true },
  user_id: { type: ObjectId, ref: 'User' },
  expires_at: { type: Date, index: { expires: 0 } },
});

/* ====================================================================
 * CLIENTS
 * ==================================================================== */

const Client = model(
  'Client',
  {
    client_no: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    address1: text(),
    address2: text(),
    city: text(),
    state: text(),
    postal_code: text(),
    country: text(),
    phone: text(),
    mobile: text(),
    vat: text(),
    tax_number: text(),
    website: text(),
    company_name: text(),
    notes: text(),
    photo: text(),
  },
  { files: { photo: 'clients' } }
);

/* ====================================================================
 * SETTINGS
 * ==================================================================== */

const TaxSetting = model('TaxSetting', {
  name: { type: String, required: true, trim: true },
  value: { type: Number, required: true, default: 0 },
  selected: { type: Boolean, default: false },
});

const Currency = model('Currency', {
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, index: true, uppercase: true, trim: true },
  symbol: { type: String, required: true },
  exchange_rate: { type: Number, default: 1 },
  active: { type: Boolean, default: false },
  default_currency: { type: Boolean, default: false },
});

// name: invoice | estimate
const Template = model('Template', {
  name: { type: String, required: true, unique: true },
  subject: text(),
  body: text(),
});

const Setting = model(
  'Setting',
  {
    name: text(),
    contact: text(),
    email: text(),
    phone: text(),
    address1: text(),
    address2: text(),
    city: text(),
    state: text(),
    postal_code: text(),
    country: text(),
    vat: text(),
    website: text(),
    logo: text(),
    favicon: text(),
    date_format: { type: String, default: 'dd-mm-yyyy' },
    thousand_separator: { type: String, default: ',' },
    decimal_separator: { type: String, default: '.' },
    decimals: { type: Number, default: 2 },
    vat: text(),
    gst_number: text(),
    tan_number: text(),
  },
  { files: { logo: 'logos', favicon: 'logos' } }
);

const InvoiceSetting = model(
  'InvoiceSetting',
  {
    start_number: { type: Number, default: 1 },
    terms: text(),
    due_days: { type: Number, default: 30 },
    logo: text(),
    show_status: { type: String, enum: ['0', '1'], default: '1' },
  },
  { files: { logo: 'logos' } }
);

const EmailSetting = model('EmailSetting', {
  protocol: { type: String, enum: ['smtp', 'mailgun', 'mandrill'], default: 'smtp' },
  smtp_host: text(),
  smtp_username: text(),
  smtp_password: text(),
  smtp_port: text(),
  mailgun_domain: text(),
  mailgun_secret: text(),
  mandrill_secret: text(),
  from_name: text(),
  from_email: text(),
});

const NumberSetting = model('NumberSetting', {
  client_number: text(),
  invoice_number: text(),
  estimate_number: text(),
});

// Language dropdown in the header
const Locale = model('Locale', {
  locale_name: String,
  short_name: { type: String, unique: true },
  flag: text(),
  default: { type: String, enum: ['0', '1'], default: '0' },
  status: { type: Number, default: 0 },
});

/* ====================================================================
 * INVOICES
 * ==================================================================== */

const lineItem = new Schema(
  {
    item_name: { type: String, required: true },
    item_description: { type: String, default: '' },
    quantity: { type: Number, default: 1 },
    price: { type: Number, default: 0 },
    tax_id: { type: ObjectId, ref: 'TaxSetting', default: null },
    item_order: { type: Number, default: 0 },
  },
  { timestamps: true }
);

lineItem.set('toJSON', {
  virtuals: false,
  versionKey: false,
  transform: (doc, ret) => {
    ret.id = String(ret._id);
    ret.uuid = String(ret._id);
    return ret;
  },
});

// status: 0 unpaid, 1 partially_paid, 2 paid, 3 overdue (always calculated, never typed in by the user)
const Invoice = model('Invoice', {
  client_id: { type: ObjectId, ref: 'Client', required: true, index: true },
  number: { type: String, required: true, unique: true },
  invoice_date: { type: Date, required: true },
  due_date: { type: Date },
  status: { type: Number, default: 0, index: true },

  currency_id: { type: ObjectId, ref: 'Currency', index: true }, // id of the currency selected in Settings > Currency
  currency: text(),                                              // old invoices: currency code (fallback only)

  reverse_charge: { type: String, enum: ['Yes', 'No'], default: 'No' },
  original: { type: String, enum: ['Yes', 'No'], default: 'No' },  // "Original for recipient"
  duplicate: { type: String, enum: ['Yes', 'No'], default: 'No' }, // "Duplicate for Supplier"

  discount: { type: Number, default: 0 },
  discount_mode: { type: String, enum: ['0', '1'], default: '1' }, // 1 = percent, 0 = fixed amount

  terms: text(),
  notes: text(),
  bank_details: text(),
  items: [lineItem],
});

// Payments are only used to work out Paid / Amount Due / status of an invoice (no payment screen in the frontend)
const Payment = model('Payment', {
  invoice_id: { type: ObjectId, ref: 'Invoice', required: true, index: true },
  payment_date: { type: Date, required: true },
  amount: { type: Number, required: true, min: 0 },
  notes: text(),
});

// Export OTP: one active code per user (hash only, the plain code is never saved)
const ExportOtp = model('ExportOtp', {
  user_id: { type: ObjectId, ref: 'User', required: true, unique: true },
  module: { type: String, required: true },
  code_hash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  sent_at: { type: Date, default: Date.now },
  expires_at: { type: Date, index: { expires: 0 } },
});

/* ====================================================================
 * EXPORTS
 * ==================================================================== */

module.exports = {
  mongoose,
  User,
  PasswordReset,
  OtpCode,
  RevokedToken,
  Client,
  TaxSetting,
  Currency,
  Template,
  Setting,
  InvoiceSetting,
  EmailSetting,
  NumberSetting,
  Locale,
  Invoice,
  Payment,
  ExportOtp
};