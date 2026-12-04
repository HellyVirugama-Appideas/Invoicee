const { makeSchema, mongoose } = require('./_base');
const { appUrl } = require('../config/env');
const { Schema } = mongoose;

const S = String, N = Number, B = Boolean, D = Date;
const OID = Schema.Types.ObjectId;
const str = { type: S, default: '', trim: true };

// virtual relations must exist BEFORE the model is compiled, otherwise populate() ignores them
const rel = (ref, localField) => ({ ref, localField, foreignField: '_id', justOne: true });
const VIRT = {
  Invoice: { client: rel('Client', 'client_id') },
  Payment: { invoice: rel('Invoice', 'invoice_id') },
};
// public URL of an uploaded file (stored value is only the file name)
const fileUrl = (folder, field) => function () { return this[field] ? `${appUrl}/uploads/${folder}/${this[field]}` : null; };

const model = (name, def, { files = {}, ...opts } = {}) => {
  if (mongoose.models[name]) return mongoose.models[name];
  const schema = makeSchema(def, opts);
  Object.entries(VIRT[name] || {}).forEach(([k, v]) => schema.virtual(k, v));
  Object.entries(files).forEach(([field, folder]) => schema.virtual(`${field}_url`).get(fileUrl(folder, field)));
  return mongoose.model(name, schema);
};

// ---------- Auth ----------
const User = model('User', {
  name: { type: S, required: true, trim: true },
  email: { type: S, required: true, unique: true, lowercase: true, trim: true },
  username: { type: S, required: true, unique: true, trim: true },
  phone: { type: S, default: '' },
  password: { type: S, required: true, select: false },
  photo: { type: S, default: null },
}, { files: { photo: 'users' } });

const PasswordReset = model('PasswordReset', {
  email: { type: S, index: true },
  token: { type: S, index: true },
  expires_at: { type: D, index: { expires: 0 } },
});

// Login OTP: ek user ka ek hi active code (hash me store hota hai, plain code kabhi DB me nahi)
const OtpCode = model('OtpCode', {
  user_id: { type: OID, ref: 'User', required: true, unique: true },
  code_hash: { type: S, required: true },
  attempts: { type: N, default: 0 },
  sent_at: { type: D, default: Date.now },
  expires_at: { type: D, index: { expires: 0 } },
});

// Logout ke baad token yahan aa jata hai (token ka hash, plain token nahi). Token ki expiry par record khud delete ho jata hai.
const RevokedToken = model('RevokedToken', {
  token_hash: { type: S, required: true, unique: true },
  user_id: { type: OID, ref: 'User' },
  expires_at: { type: D, index: { expires: 0 } },
});

// ---------- Clients ----------
const Client = model('Client', {
  client_no: { type: S, required: true, unique: true },
  name: { type: S, required: true, trim: true },
  email: { type: S, required: true, lowercase: true, trim: true, index: true },
  address1: str, address2: str, city: str, state: str, postal_code: str, country: str,
  phone: str, mobile: str, vat: str, website: str, company_name: str, notes: str, photo: str,
}, { files: { photo: 'clients' } });

// ---------- Settings ----------
const TaxSetting = model('TaxSetting', { name: { type: S, required: true, trim: true }, value: { type: N, required: true, default: 0 }, selected: { type: B, default: false } });

const Currency = model('Currency', {
  name: { type: S, required: true, trim: true }, code: { type: S, required: true, index: true, uppercase: true, trim: true }, symbol: { type: S, required: true },
  exchange_rate: { type: N, default: 1 }, active: { type: B, default: false }, default_currency: { type: B, default: false },
});

const Template = model('Template', { name: { type: S, required: true, unique: true }, subject: str, body: str }); // name: invoice | estimate

const Setting = model('Setting', {
  name: str, contact: str, email: str, phone: str, address1: str, address2: str, city: str, state: str, postal_code: str,
  country: str, vat: str, website: str, logo: str, favicon: str,
  date_format: { type: S, default: 'dd-mm-yyyy' },
  thousand_separator: { type: S, default: ',' },
  decimal_separator: { type: S, default: '.' },
  decimals: { type: N, default: 2 },
}, { files: { logo: 'logos', favicon: 'logos' } });

const InvoiceSetting = model('InvoiceSetting', {
  start_number: { type: N, default: 1 }, terms: str, due_days: { type: N, default: 30 }, logo: str,
  show_status: { type: S, enum: ['0', '1'], default: '1' },
}, { files: { logo: 'logos' } });

const EmailSetting = model('EmailSetting', {
  protocol: { type: S, enum: ['smtp', 'mailgun', 'mandrill'], default: 'smtp' },
  smtp_host: str, smtp_username: str, smtp_password: str, smtp_port: str,
  mailgun_domain: str, mailgun_secret: str, mandrill_secret: str,
  from_name: str, from_email: str,
});

const NumberSetting = model('NumberSetting', { client_number: str, invoice_number: str, estimate_number: str });

// language dropdown in the header
const Locale = model('Locale', {
  locale_name: S, short_name: { type: S, unique: true }, flag: str,
  default: { type: S, enum: ['0', '1'], default: '0' }, status: { type: N, default: 0 },
});

// ---------- Invoices ----------
const lineItem = new Schema(
  {
    item_name: { type: S, required: true },
    item_description: { type: S, default: '' },
    quantity: { type: N, default: 1 },
    price: { type: N, default: 0 },
    tax_id: { type: OID, ref: 'TaxSetting', default: null },
    item_order: { type: N, default: 0 },
  },
  { timestamps: true }
);
lineItem.set('toJSON', { virtuals: false, versionKey: false, transform: (d, r) => { r.id = String(r._id); r.uuid = String(r._id); return r; } });

// status: 0 unpaid, 1 partially_paid, 2 paid, 3 overdue  (always calculated, never typed in by the user)
const Invoice = model('Invoice', {
  client_id: { type: OID, ref: 'Client', required: true, index: true },
  number: { type: S, required: true, unique: true },
  invoice_date: { type: D, required: true },
  due_date: { type: D },
  status: { type: N, default: 0, index: true },
  currency_id: { type: OID, ref: 'Currency', index: true }, // Settings > Currency se select hui currency ki id
  currency: str,                                              // purane invoices ka currency code (sirf fallback)
  reverse_charge: { type: S, enum: ['Yes', 'No'], default: 'No' },
  original: { type: S, enum: ['Yes', 'No'], default: 'No' },   // "Original for recipient"
  duplicate: { type: S, enum: ['Yes', 'No'], default: 'No' },  // "Duplicate for Supplier"
  discount: { type: N, default: 0 },
  discount_mode: { type: S, enum: ['0', '1'], default: '1' },   // 1 = percent, 0 = fixed amount
  terms: str, notes: str, bank_details: str,
  items: [lineItem],
});

// Payments are only used to work out Paid / Amount Due / status of an invoice (no payment screen in the frontend)
const Payment = model('Payment', {
  invoice_id: { type: OID, ref: 'Invoice', required: true, index: true },
  payment_date: { type: D, required: true },
  amount: { type: N, required: true, min: 0 },
  notes: str,
});

module.exports = {
  mongoose, User, PasswordReset, OtpCode, RevokedToken, Client, TaxSetting, Currency, Template, Setting, InvoiceSetting, EmailSetting,
  NumberSetting, Locale, Invoice, Payment,
};