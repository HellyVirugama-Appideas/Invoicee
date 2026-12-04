const { TaxSetting, Payment, Invoice } = require('../models');
const { mongoose } = require('../models');
const { today } = require('../utils/dates');

const STATUSES = {
  0: { status: 'unpaid', label: 'Unpaid' },
  1: { status: 'partially_paid', label: 'Partially Paid' },
  2: { status: 'paid', label: 'Paid' },
  3: { status: 'overdue', label: 'Overdue' },
};
const statusKey = (name) => Number(Object.keys(STATUSES).find((k) => STATUSES[k].status === name));
const statusList = () => Object.entries(STATUSES).map(([value, s]) => ({ value: Number(value), key: s.status, label: s.label }));

// id -> { name, value }
async function taxMap() {
  const taxes = await TaxSetting.find();
  return Object.fromEntries(taxes.map((t) => [String(t._id), { name: t.name, value: t.value }]));
}

const round = (n) => Math.round((n + Number.EPSILON) * 1e6) / 1e6;

// Pure function. Matches the invoice screen:
//   Sub Total, Tax, "Discount - 5%", Total, Paid, Amount Due
// A percentage discount is taken on (sub total + tax); a fixed discount is taken as it is.
function computeTotals(doc, taxes, paid = 0) {
  const items = {};
  let subTotal = 0;
  let taxTotal = 0;
  for (const it of doc.items || []) {
    const itemTotal = (it.quantity || 0) * (it.price || 0);
    const t = it.tax_id ? taxes[String(it.tax_id)] : null;
    const taxRate = t ? t.value : 0;
    const tax = (itemTotal * taxRate) / 100;
    items[it._id] = { itemTotal: round(itemTotal), taxRate, taxName: t ? t.name : null, tax: round(tax), total: round(itemTotal + tax) };
    subTotal += itemTotal;
    taxTotal += tax;
  }
  const percent = doc.discount_mode !== '0';
  const discountValue = Number(doc.discount) || 0;
  let discount = percent ? (subTotal + taxTotal) * (discountValue / 100) : discountValue;
  discount = Math.min(Math.max(discount, 0), subTotal + taxTotal);
  const grandTotal = subTotal + taxTotal - discount;
  return {
    items,
    subTotal: round(subTotal),
    taxTotal: round(taxTotal),
    discount: round(discount),
    discountLabel: discountValue > 0 ? (percent ? `${discountValue}%` : 'Fixed') : '',
    grandTotal: round(grandTotal),
    paid: round(paid),
    amountDue: round(grandTotal - paid),
  };
}

async function paidByInvoice(ids) {
  const oids = ids.map((i) => new mongoose.Types.ObjectId(String(i)));
  const rows = await Payment.aggregate([
    { $match: { invoice_id: { $in: oids } } },
    { $group: { _id: '$invoice_id', paid: { $sum: '$amount' } } },
  ]);
  return Object.fromEntries(rows.map((r) => [String(r._id), r.paid]));
}

// Attach `totals`, `status_label` and `currency_symbol` to one or many invoices (returns plain objects)
async function withInvoiceTotals(invoices, currencies = {}) {
  const list = Array.isArray(invoices) ? invoices : [invoices];
  if (!list.length) return Array.isArray(invoices) ? [] : null;
  const [taxes, paid] = await Promise.all([taxMap(), paidByInvoice(list.map((i) => i._id))]);
  const out = list.map((inv) => {
    const obj = inv.toJSON ? inv.toJSON() : inv;
    obj.totals = computeTotals(inv, taxes, paid[String(inv._id)] || 0);
    obj.status_label = STATUSES[obj.status]?.label || '';
    const cur = currencies[String(obj.currency_id || '')] || currencies[obj.currency];
    obj.currency_id = cur ? cur.id : obj.currency_id ? String(obj.currency_id) : null;
    obj.currency = cur ? cur.code : obj.currency || '';
    obj.currency_name = cur ? cur.name : '';
    obj.currency_symbol = cur ? cur.symbol : obj.currency || '';
    return obj;
  });
  return Array.isArray(invoices) ? out : out[0];
}

// paid -> overdue -> partially paid -> unpaid
function computeStatus(totals, dueDate) {
  const { paid, grandTotal } = totals;
  if (grandTotal > 0 && paid >= grandTotal) return statusKey('paid');
  if (dueDate && new Date(dueDate) < today()) return statusKey('overdue');
  if (paid > 0) return statusKey('partially_paid');
  return statusKey('unpaid');
}

async function changeStatus(invoiceId) {
  const invoice = await Invoice.findById(invoiceId);
  if (!invoice) return null;
  const [taxes, paid] = await Promise.all([taxMap(), paidByInvoice([invoiceId])]);
  const totals = computeTotals(invoice, taxes, paid[String(invoiceId)] || 0);
  invoice.status = computeStatus(totals, invoice.due_date);
  await invoice.save();
  return invoice;
}

// Invoices whose due date has passed become "Overdue" (called before list / dashboard reads)
async function refreshOverdue() {
  await Invoice.updateMany({ status: { $in: [0, 1] }, due_date: { $lt: today() } }, { status: statusKey('overdue') });
}

module.exports = { STATUSES, statusKey, statusList, taxMap, computeTotals, withInvoiceTotals, computeStatus, changeStatus, paidByInvoice, refreshOverdue };
