// const { TaxSetting, Payment, Invoice } = require('../models');
// const { mongoose } = require('../models');
// const { today } = require('../utils/dates');

// const STATUSES = {
//   0: { value: 0, label: 'Unpaid' },
//   1: { value: 1, label: 'Partially Paid' },
//   2: { value: 2, label: 'Paid' },
// };

// // Dropdown order: All status, Unpaid, Paid, Partially Paid
// const statusKey = (name) => Number(Object.keys(STATUSES).find((k) => STATUSES[k].status === name));
// const statusList = () => [STATUSES[0], STATUSES[2], STATUSES[1]];
// // const statusList = () => Object.entries(STATUSES).map(([value, s]) => ({ value: Number(value), key: s.status, label: s.label }));

// // id -> { name, value }
// async function taxMap() {
//   const taxes = await TaxSetting.find();
//   return Object.fromEntries(taxes.map((t) => [String(t._id), { name: t.name, value: t.value }]));
// }

// const round = (n) => Math.round((n + Number.EPSILON) * 1e6) / 1e6;

// // Pure function. Matches the invoice screen:
// //   Sub Total, Tax, "Discount - 5%", Total, Paid, Amount Due
// // A percentage discount is taken on (sub total + tax); a fixed discount is taken as it is.
// function computeTotals(doc, taxes, paid = 0) {
//   const items = {};
//   let subTotal = 0;
//   let taxTotal = 0;
//   for (const it of doc.items || []) {
//     const itemTotal = (it.quantity || 0) * (it.price || 0);
//     const t = it.tax_id ? taxes[String(it.tax_id)] : null;
//     const taxRate = t ? t.value : 0;
//     const tax = (itemTotal * taxRate) / 100;
//     items[it._id] = { itemTotal: round(itemTotal), taxRate, taxName: t ? t.name : null, tax: round(tax), total: round(itemTotal + tax) };
//     subTotal += itemTotal;
//     taxTotal += tax;
//   }
//   const percent = doc.discount_mode !== '0';
//   const discountValue = Number(doc.discount) || 0;
//   let discount = percent ? (subTotal + taxTotal) * (discountValue / 100) : discountValue;
//   discount = Math.min(Math.max(discount, 0), subTotal + taxTotal);
//   const grandTotal = subTotal + taxTotal - discount;
//   return {
//     items,
//     subTotal: round(subTotal),
//     taxTotal: round(taxTotal),
//     discount: round(discount),
//     discountLabel: discountValue > 0 ? (percent ? `${discountValue}%` : 'Fixed') : '',
//     grandTotal: round(grandTotal),
//     paid: round(paid),
//     amountDue: round(grandTotal - paid),
//   };
// }

// async function paidByInvoice(ids) {
//   const oids = ids.map((i) => new mongoose.Types.ObjectId(String(i)));
//   const rows = await Payment.aggregate([
//     { $match: { invoice_id: { $in: oids } } },
//     { $group: { _id: '$invoice_id', paid: { $sum: '$amount' } } },
//   ]);
//   return Object.fromEntries(rows.map((r) => [String(r._id), r.paid]));
// }

// // Attach `totals`, `status_label` and `currency_symbol` to one or many invoices (returns plain objects)
// async function withInvoiceTotals(invoices, currencies = {}) {
//   const list = Array.isArray(invoices) ? invoices : [invoices];
//   if (!list.length) return Array.isArray(invoices) ? [] : null;
//   const [taxes, paid] = await Promise.all([taxMap(), paidByInvoice(list.map((i) => i._id))]);
//   const out = list.map((inv) => {
//     const obj = inv.toJSON ? inv.toJSON() : inv;
//     obj.totals = computeTotals(inv, taxes, paid[String(inv._id)] || 0);
//     obj.status_label = STATUSES[obj.status]?.label || '';
//     const cur = currencies[String(obj.currency_id || '')] || currencies[obj.currency];
//     obj.currency_id = cur ? cur.id : obj.currency_id ? String(obj.currency_id) : null;
//     obj.currency = cur ? cur.code : obj.currency || '';
//     obj.currency_name = cur ? cur.name : '';
//     obj.currency_symbol = cur ? cur.symbol : obj.currency || '';
//     return obj;
//   });
//   return Array.isArray(invoices) ? out : out[0];
// }

// // paid -> overdue -> partially paid -> unpaid
// function computeStatus(totals, dueDate) {
//   const { paid, grandTotal } = totals;
//   if (grandTotal > 0 && paid >= grandTotal) return statusKey('paid');
//   if (dueDate && new Date(dueDate) < today()) return statusKey('overdue');
//   if (paid > 0) return statusKey('partially_paid');
//   return statusKey('unpaid');
// }

// async function changeStatus(invoiceId) {
//   const invoice = await Invoice.findById(invoiceId);
//   if (!invoice) return null;
//   const [taxes, paid] = await Promise.all([taxMap(), paidByInvoice([invoiceId])]);
//   const totals = computeTotals(invoice, taxes, paid[String(invoiceId)] || 0);
//   invoice.status = computeStatus(totals, invoice.due_date);
//   await invoice.save();
//   return invoice;
// }

// // Invoices whose due date has passed become "Overdue" (called before list / dashboard reads)
// async function refreshOverdue() {
//   await Invoice.updateMany({ status: { $in: [0, 1] }, due_date: { $lt: today() } }, { status: statusKey('overdue') });
// }

// module.exports = { STATUSES, statusKey, statusList, taxMap, computeTotals, withInvoiceTotals, computeStatus, changeStatus, paidByInvoice, refreshOverdue };

'use strict';

const fail = require('../utils/fail');
const { TaxSetting, Payment, Invoice, mongoose } = require('../models');

/* ====================================================================
 * STATUSES  (only 3: Unpaid, Partially Paid, Paid)
 * ==================================================================== */

const STATUSES = {
  0: { value: 0, status: 'unpaid', label: 'Unpaid' },
  1: { value: 1, status: 'partially_paid', label: 'Partially Paid' },
  2: { value: 2, status: 'paid', label: 'Paid' },
};

/** 'paid' -> 2, 'unpaid' -> 0 ... (NaN when the name is unknown) */
function statusKey(name) {
  return Number(Object.keys(STATUSES).find((k) => STATUSES[k].status === name));
}

/** Dropdown order: All status, Unpaid, Paid, Partially Paid */
function statusList() {
  return [STATUSES[0], STATUSES[2], STATUSES[1]].map((s) => ({ value: s.value, key: s.status, label: s.label }));
}

/* ====================================================================
 * HELPERS
 * ==================================================================== */

const round = (n) => Math.round((n + Number.EPSILON) * 1e6) / 1e6;
const round2 = (n) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;

/** id -> { name, value } */
async function taxMap() {
  try {
    const taxes = await TaxSetting.find();
    return Object.fromEntries(taxes.map((t) => [String(t._id), { name: t.name, value: t.value }]));
  } catch (err) {
    throw fail(err, 'Could not load taxes');
  }
}

/** invoice id -> total of its payments */
async function paidByInvoice(ids) {
  try {
    if (!ids || !ids.length) return {};
    const oids = ids.map((i) => new mongoose.Types.ObjectId(String(i)));
    const rows = await Payment.aggregate([
      { $match: { invoice_id: { $in: oids } } },
      { $group: { _id: '$invoice_id', paid: { $sum: '$amount' } } },
    ]);
    return Object.fromEntries(rows.map((r) => [String(r._id), r.paid]));
  } catch (err) {
    throw fail(err, 'Could not load payments');
  }
}

/* ====================================================================
 * TOTALS
 * ==================================================================== */

/**
 * Pure function. Matches the invoice screen:
 *   Sub Total, Tax, "Discount - 5%", Total, Paid, Amount Due
 * A percentage discount is taken on (sub total + tax); a fixed discount is taken as it is.
 */
function computeTotals(doc, taxes, paid = 0) {
  try {
    const items = {};
    let subTotal = 0;
    let taxTotal = 0;

    for (const it of doc.items || []) {
      const itemTotal = (it.quantity || 0) * (it.price || 0);
      const t = it.tax_id ? taxes[String(it.tax_id)] : null;
      const taxRate = t ? t.value : 0;
      const tax = (itemTotal * taxRate) / 100;

      items[it._id] = {
        itemTotal: round(itemTotal),
        taxRate,
        taxName: t ? t.name : null,
        tax: round(tax),
        total: round(itemTotal + tax),
      };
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
  } catch (err) {
    throw fail(err, 'Could not calculate invoice totals');
  }
}

/** Attach `totals`, `status_label` and `currency_symbol` to one or many invoices (returns plain objects). */
async function withInvoiceTotals(invoices, currencies = {}) {
  try {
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
  } catch (err) {
    throw fail(err, 'Could not prepare invoice totals');
  }
}

/* ====================================================================
 * STATUS  (always calculated from the payments, never typed in by the user)
 *
 *   paid = 0                 -> Unpaid
 *   paid >= invoice total    -> Paid
 *   anything in between      -> Partially Paid
 *
 * The due date has no effect on the status.
 * ==================================================================== */

/** `dueDate` is accepted only so older callers keep working; it is ignored. */
function computeStatus(totals, dueDate) { // eslint-disable-line no-unused-vars
  try {
    const grandTotal = round2(totals.grandTotal);
    const paid = round2(totals.paid);

    if (paid <= 0) return statusKey('unpaid');
    if (paid >= grandTotal) return statusKey('paid'); // fully paid (or paid more than the total)
    return statusKey('partially_paid');
  } catch (err) {
    throw fail(err, 'Could not calculate invoice status');
  }
}

/** Recalculates and saves the status of one invoice (call after an invoice or a payment changes). */
async function changeStatus(invoiceId) {
  try {
    const invoice = await Invoice.findById(invoiceId);
    if (!invoice) return null;

    const [taxes, paid] = await Promise.all([taxMap(), paidByInvoice([invoiceId])]);
    const totals = computeTotals(invoice, taxes, paid[String(invoiceId)] || 0);

    const status = computeStatus(totals, invoice.due_date);
    if (invoice.status !== status) {
      invoice.status = status;
      await invoice.save();
    }
    return invoice;
  } catch (err) {
    throw fail(err, 'Could not update invoice status');
  }
}

/**
 * "Overdue" no longer exists. Controllers still call this before reading lists, so it now fixes
 * any old invoice that still has a status outside Unpaid / Partially Paid / Paid
 * (for example the old Overdue = 3). When there are none, it is one cheap query.
 */
async function refreshOverdue() {
  try {
    const old = await Invoice.find({ status: { $nin: [0, 1, 2] } }).select('_id');
    for (const inv of old) await changeStatus(inv._id);
  } catch (err) {
    throw fail(err, 'Could not refresh invoice statuses');
  }
}

module.exports = {
  STATUSES,
  statusKey,
  statusList,
  taxMap,
  computeTotals,
  withInvoiceTotals,
  computeStatus,
  changeStatus,
  paidByInvoice,
  refreshOverdue,
};