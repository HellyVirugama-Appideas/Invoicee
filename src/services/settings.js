const { Setting, InvoiceSetting, EmailSetting, NumberSetting, Currency, Invoice, Client } = require('../models');
const { escapeRegex } = require('../utils/pagination');

// Singleton settings (one document per collection)
const getSetting = () => Setting.findOne();
const getInvoiceSetting = () => InvoiceSetting.findOne();
const getEmailSetting = () => EmailSetting.findOne();
const getNumberSetting = () => NumberSetting.findOne();

async function upsertSingleton(Model, data) {
  const doc = await Model.findOne();
  if (doc) { doc.set(data); return doc.save(); }
  return Model.create(data);
}

// --- number formatting (company settings: thousand separator + decimals) ---
function formatAmount(amount, s) {
  const dec = s?.decimals !== undefined && s?.decimals !== null && s?.decimals !== '' && Number(s.decimals) >= 0 ? Number(s.decimals) : 2;
  const th = s?.thousand_separator || ',';
  const dp = s?.decimal_separator || (th === '.' ? ',' : '.');
  const fixed = (Math.round((Number(amount) || 0) * 10 ** dec) / 10 ** dec).toFixed(dec);
  let [i, f] = fixed.split('.');
  i = i.replace(/\B(?=(\d{3})+(?!\d))/g, th);
  return f ? `${i}${dp}${f}` : i;
}

// Har currency 2 keys se milti hai: id aur code  ->  { id, code, symbol, name }
// (naye invoices currency_id use karte hain, purane invoices me sirf code hota hai)
async function currencyMap() {
  const all = await Currency.find();
  const map = {};
  all.forEach((c) => { const v = { id: String(c._id), code: c.code, symbol: c.symbol, name: c.name }; map[String(c._id)] = v; map[c.code] = v; });
  return map;
}
const currencyOf = (map, inv) => map[String(inv.currency_id || '')] || map[inv.currency] || null;
const getDefaultCurrency = () => Currency.findOne({ default_currency: true });

// --- numbering ---
async function prefixOf(type) {
  const n = await NumberSetting.findOne();
  return (n && n[type]) || '';
}

// Next free invoice number, e.g. INV-1007  (prefix + Invoice settings "Number Invoice Starting")
async function reserveInvoiceNumber() {
  const [s, prefix] = await Promise.all([InvoiceSetting.findOne(), prefixOf('invoice_number')]);
  let seq = s ? s.start_number : (await Invoice.countDocuments()) + 1;
  while (await Invoice.exists({ number: `${prefix}${seq}` })) seq += 1;
  return { number: `${prefix}${seq}`, seq };
}
const previewInvoiceNumber = async () => (await reserveInvoiceNumber()).number;
// after an auto-numbered invoice is saved the starting number moves on
const bumpInvoiceStart = (seq) => InvoiceSetting.updateOne({}, { start_number: seq + 1 }, { upsert: true });

// ---- invoice number suffix: INV-1200 -> INV-1200-A, INV-1200-B ... ----
// Number kabhi badalta nahi, sirf peeche "-A", "-B" jud sakta hai (ek client ke ek hi base number ke multiple invoices ke liye)
const SUFFIX_RE = /^(.*\d)-([A-Za-z]{1,3})$/;
function splitNumber(number) {
  const m = SUFFIX_RE.exec(String(number || '').trim());
  return m ? { base: m[1], suffix: m[2].toUpperCase() } : { base: String(number || '').trim(), suffix: null };
}
const letters = (i) => { let s = ''; let n = i; do { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1; } while (n >= 0); return s; }; // 0 A, 25 Z, 26 AA
async function nextSuffixedNumber(baseNumber) {
  const { base } = splitNumber(baseNumber);
  const used = new Set((await Invoice.find({ number: new RegExp(`^${escapeRegex(base)}-[A-Za-z]{1,3}$`) }).select('number')).map((i) => i.number.toUpperCase()));
  for (let i = 0; i < 702; i += 1) { const n = `${base}-${letters(i)}`; if (!used.has(n)) return n; }
  return null;
}

// Next client number, e.g. CL-0007
async function previewClientNumber() {
  const prefix = await prefixOf('client_number');
  let seq = (await Client.countDocuments()) + 1;
  const make = (n) => `${prefix}${String(n).padStart(4, '0')}`;
  while (await Client.exists({ client_no: make(seq) })) seq += 1;
  return make(seq);
}

module.exports = {
  getSetting, getInvoiceSetting, getEmailSetting, getNumberSetting, upsertSingleton,
  formatAmount, currencyMap, currencyOf, getDefaultCurrency, splitNumber, nextSuffixedNumber,
  reserveInvoiceNumber, previewInvoiceNumber, bumpInvoiceStart, previewClientNumber,
};
