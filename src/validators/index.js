const Joi = require('joi');
const { DATE_FORMATS, parseDateFormat } = require('../utils/dates');

const id = Joi.string().trim();
const optStr = Joi.string().allow('', null).trim();
const date = Joi.alternatives(Joi.date().iso(), Joi.string().trim());
const yesNo = Joi.string().valid('Yes', 'No', 'yes', 'no', 'Y', 'N', 'y', 'n', '1', '0', 'true', 'false').allow('', null);
const legacyDateFormats = ['d-m-Y', 'm-d-Y', 'Y-m-d', 'd M, Y'];

// ---------- auth / profile ----------
// Login page: "Email or Username" + "Password"
exports.login = Joi.object({
  login: Joi.string().trim(), email: Joi.string().trim(), username: Joi.string().trim(), password: Joi.string().required(),
}).or('login', 'email', 'username');
// Login OTP screen
exports.verifyOtp = Joi.object({ otp_token: Joi.string().required(), otp: Joi.string().trim().pattern(/^\d{4,8}$/).required().messages({ 'string.pattern.base': 'OTP must be numeric' }) });
exports.resendOtp = Joi.object({ otp_token: Joi.string().required() });
exports.forgot = Joi.object({ email: Joi.string().email().required() });
exports.reset = Joi.object({ email: Joi.string().email().required(), token: Joi.string().required(), password: Joi.string().min(6).required() });

// Profile page: Username, Name, Email Address, Phone, Password (blank = unchanged), Photo
exports.profile = Joi.object({
  username: Joi.string().trim().min(2), name: Joi.string().trim().min(1), email: Joi.string().email(), phone: optStr,
  password: Joi.string().min(6).allow('', null),
});

// ---------- clients (New Client form) ----------
// Sirf ye fields: Name, Company Name, Email, Mobile No, Website, VAT Number, Country, Address 1, Address 2, Other Details (notes)
// Client number automatic aata hai (client_no bhejna optional hai).
exports.clientCreate = Joi.object({
  client_no: optStr, name: Joi.string().trim().required(), company_name: optStr, email: Joi.string().email().required(),
  mobile: optStr, website: optStr, vat: optStr, country: optStr, address1: optStr, address2: optStr, notes: optStr,
});

// Edit Client: same fields, sab optional (sirf bheje hue fields badalte hain). client_no badalta nahi.
exports.clientUpdate = Joi.object({
  name: Joi.string().trim().min(1), company_name: optStr, email: Joi.string().email(),
  mobile: optStr, website: optStr, vat: optStr, country: optStr, address1: optStr, address2: optStr, notes: optStr,
});

// ---------- invoices ----------
const items = Joi.alternatives(
  Joi.string(), // JSON string (multipart forms)
  Joi.array().min(1).items(Joi.object({
    id, _id: id, itemId: id,
    item_name: Joi.string().required().trim(),
    item_description: optStr,
    quantity: Joi.number().min(0).required(),
    price: Joi.number().min(0).required(),
    tax: Joi.string().allow('', null), tax_id: Joi.string().allow('', null),
  }).unknown(true))
).required();

const invoiceKeys = {
  client: id, client_id: id, number: optStr, invoice_date: date, due_date: date.allow('', null),
  currency_id: id.allow('', null),                    // Settings > Currency se select ki hui currency ki id
  currency: Joi.string().trim().allow('', null),      // purana tareeka (currency code), sirf compatibility ke liye
  reverse_charge: yesNo, original: yesNo, duplicate: yesNo,
  terms: optStr, notes: optStr, bank_details: optStr,
  discount: Joi.number().min(0).allow('', null), discount_mode: Joi.alternatives(Joi.string().valid('0', '1'), Joi.number().valid(0, 1)),
  items,
};
exports.invoice = Joi.object(invoiceKeys).or('client', 'client_id');
exports.invoiceUpdate = Joi.object({ ...invoiceKeys, items: items.optional() });

// ---------- settings ----------
exports.company = Joi.object({
  name: optStr, contact: optStr, email: Joi.string().email().allow('', null), phone: optStr, address1: optStr, address2: optStr,
  city: optStr, state: optStr, postal_code: optStr, country: optStr, vat: optStr, website: optStr,
  date_format: Joi.string().allow('', null).custom((v, helpers) => parseDateFormat(v) || helpers.error('any.invalid')).messages({
    'any.invalid': 'date_format must be one of: dd-mm-yyyy, mm-dd-yyyy, yyyy-mm-dd, dd Mon, yyyy (the pattern, e.g. "dd-mm-yyyy")',
    'string.empty': 'date_format must be one of: dd-mm-yyyy, mm-dd-yyyy, yyyy-mm-dd, dd Mon, yyyy',
  }),
  thousand_separator: Joi.string().valid(',', '.'),
  decimals: Joi.number().integer().min(1).max(5),
});
exports.invoiceSettings = Joi.object({
  start_number: Joi.number().integer().min(1), terms: optStr, due_days: Joi.number().integer().min(0).max(3650),
  show_status: Joi.alternatives(Joi.string().valid('0', '1'), Joi.number().valid(0, 1), Joi.boolean()),
});
exports.emailSettings = Joi.object({
  protocol: Joi.string().valid('smtp', 'mailgun', 'mandrill'),
  smtp_host: optStr, smtp_username: optStr, smtp_password: Joi.string().allow('', null), smtp_port: Joi.alternatives(Joi.string().allow('', null), Joi.number()),
  mailgun_domain: optStr, mailgun_secret: Joi.string().allow('', null), mandrill_secret: Joi.string().allow('', null),
  from_name: optStr, from_email: Joi.string().email().allow('', null),
});
exports.numberSettings = Joi.object({ client_number: optStr, invoice_number: optStr, estimate_number: optStr });

exports.tax = Joi.object({ name: Joi.string().trim().required(), value: Joi.number().min(0).required(), selected: Joi.boolean() });
exports.taxUpdate = Joi.object({ name: Joi.string().trim(), value: Joi.number().min(0), selected: Joi.boolean() });

exports.currency = Joi.object({
  name: Joi.string().trim().required(), code: Joi.string().trim().max(10).required(), symbol: Joi.string().required(),
  exchange_rate: Joi.number().positive().required(), active: Joi.boolean(), default_currency: Joi.boolean(),
});
exports.currencyUpdate = Joi.object({
  name: Joi.string().trim(), code: Joi.string().trim().max(10), symbol: Joi.string(),
  exchange_rate: Joi.number().positive(), active: Joi.boolean(), default_currency: Joi.boolean(),
});

// Templates page: Template (invoice | estimate), Subject, Email Body
exports.template = Joi.object({ subject: optStr, body: optStr });