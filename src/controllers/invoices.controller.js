// const ApiError = require('../utils/ApiError');
// const fail = require('../utils/fail');
// const { escapeRegex } = require('../utils/pagination');
// const { ok, created, msg } = require('../utils/respond');
// const { toDate, today, addDays } = require('../utils/dates');
// const models = require('../models');
// const totals = require('../services/totals');
// const S = require('../services/settings');
// const pdf = require('../services/pdf');
// const mail = require('../services/mail');

// const { Invoice, Client, TaxSetting, Setting, InvoiceSetting, Currency } = models;

// /* ====================================================================
//  * SMALL UTILS
//  * ==================================================================== */

// function yn(value, fallback = 'No') {
//   try {
//     if (value === undefined || value === null || value === '') return fallback;
//     return ['yes', 'y', '1', 'true'].includes(String(value).toLowerCase()) ? 'Yes' : 'No';
//   } catch (err) {
//     return fallback;
//   }
// }

// function isObjectId(value) {
//   try {
//     return /^[0-9a-fA-F]{24}$/.test(String(value || ''));
//   } catch (err) {
//     return false;
//   }
// }

// /** Matches INV-1200-A, INV-1200-B ... (children of a base invoice number). */
// function seriesRegex(base) {
//   try {
//     return new RegExp(`^${escapeRegex(base)}-[A-Za-z]{1,3}$`);
//   } catch (err) {
//     throw fail(err, 'Could not build invoice series pattern');
//   }
// }

// /* ====================================================================
//  * HELPERS
//  * ==================================================================== */

// /** Find an invoice by Mongo id OR by invoice number (e.g. INV-1200-B). */
// async function findInvoiceByIdOrNumber(value) {
//   try {
//     if (!value) return null;
//     const v = String(value).trim();
//     return isObjectId(v) ? await Invoice.findById(v) : await Invoice.findOne({ number: v });
//   } catch (err) {
//     throw fail(err, 'Could not look up invoice');
//   }
// }

// /** items may arrive as a real array or as a JSON string (multipart form). */
// function parseItems(items) {
//   try {
//     if (typeof items === 'string') {
//       try {
//         items = JSON.parse(items);
//       } catch (e) {
//         throw ApiError.badRequest('items must be valid JSON');
//       }
//     }
//     if (!Array.isArray(items) || !items.length) {
//       throw ApiError.badRequest('At least one item is required');
//     }

//     return items.map((it, i) => {
//       if (!it || !String(it.item_name || '').trim()) {
//         throw ApiError.badRequest(`Item ${i + 1}: product name is required`);
//       }

//       // Only a real database id (24 hex) means an existing row.
//       // Frontend ids (UUID, row_xxx) are treated as new rows.
//       const existing = [it.itemId, it.id, it._id].find((x) => isObjectId(x));

//       const tax = it.tax_id || it.tax || null;
//       if (tax && !isObjectId(tax)) {
//         throw ApiError.badRequest(`Item ${i + 1}: tax_id is not a valid tax id (use the id from Settings > Tax, or leave it empty)`);
//       }

//       return {
//         ...(existing ? { _id: existing } : {}),
//         item_name: String(it.item_name).trim(),
//         item_description: it.item_description || '',
//         quantity: Number(it.quantity) || 0,
//         price: Number(it.price) || 0,
//         tax_id: tax,
//         item_order: i + 1,
//       };
//     });
//   } catch (err) {
//     throw fail(err, 'Could not read invoice items');
//   }
// }

// async function validateTaxIds(items) {
//   try {
//     const ids = [...new Set(items.map((i) => i.tax_id).filter(Boolean))];
//     if (!ids.length) return;
//     const count = await TaxSetting.countDocuments({ _id: { $in: ids } });
//     if (count !== ids.length) throw ApiError.badRequest('One or more tax ids are invalid');
//   } catch (err) {
//     throw fail(err, 'Could not validate tax ids');
//   }
// }

// /**
//  * Validates `currency_id` (Settings > Currency dropdown). Old `currency` (code) also works.
//  * Nothing sent: default currency when `required`, otherwise null.
//  */
// async function resolveCurrency(body, { required = false } = {}) {
//   try {
//     const wanted = body.currency_id || body.currency;
//     if (!wanted) return required ? (await S.getDefaultCurrency()) || null : null;

//     const cur = isObjectId(wanted)
//       ? await Currency.findById(wanted)
//       : await Currency.findOne({ code: String(wanted).toUpperCase() });

//     if (!cur) throw ApiError.badRequest('Currency not found, please select a currency from Settings > Currency');
//     return cur;
//   } catch (err) {
//     throw fail(err, 'Could not resolve currency');
//   }
// }

// /** ?currency_id=<id> (or code) -> matches both new (currency_id) and old (code) invoices. */
// async function currencyFilter(value) {
//   try {
//     const cur = isObjectId(value)
//       ? await Currency.findById(value)
//       : await Currency.findOne({ code: String(value).toUpperCase() });

//     if (!cur) return { _id: null };
//     return { $or: [{ currency_id: cur._id }, { currency: cur.code }] };
//   } catch (err) {
//     throw fail(err, 'Could not build currency filter');
//   }
// }

// /** Company block ("Our Information", VAT number, logo) + show-status switch. */
// /** Company block ("Our Information", VAT number, logo) + show-status switch. */
// async function companyBlock() {
//   try {
//     const [company, invoiceSettings] = await Promise.all([Setting.findOne(), InvoiceSetting.findOne()]);

//     const companyData = company ? company.toJSON() : null;
//     const invoiceData = invoiceSettings ? invoiceSettings.toJSON() : {};

//     // Logo uploaded in Settings > Invoice wins; otherwise fall back to the Company logo.
//     const logo = invoiceData.logo || companyData?.logo || null;

//     return {
//       company: companyData ? { ...companyData, logo } : null,
//       invoice_logo: invoiceData.logo || null,
//       show_status: invoiceSettings ? invoiceSettings.show_status === '1' : true,
//     };
//   } catch (err) {
//     throw fail(err, 'Could not load company settings');
//   }
// }

// /** 1200, 1200-A, 1200-B ... other invoices of the same series. */
// async function relatedInvoices(invoice) {
//   try {
//     const { base } = S.splitNumber(invoice.number);
//     const rows = await Invoice.find({
//       $or: [{ number: base }, { number: seriesRegex(base) }],
//       _id: { $ne: invoice._id },
//     })
//       .sort('number')
//       .select('number status invoice_date');

//     return rows.map((r) => ({
//       id: String(r._id),
//       number: r.number,
//       status: r.status,
//       status_label: totals.STATUSES[r.status]?.label || '',
//     }));
//   } catch (err) {
//     throw fail(err, 'Could not load related invoices');
//   }
// }

// /** Full invoice payload for view / edit screens. */
// async function present(id) {
//   try {
//     const [invoice, currencies, extra] = await Promise.all([
//       Invoice.findById(id).populate('client'),
//       S.currencyMap(),
//       companyBlock(),
//     ]);
//     if (!invoice) throw ApiError.notFound('Invoice not found');

//     const { base, suffix } = S.splitNumber(invoice.number);
//     return {
//       ...(await totals.withInvoiceTotals(invoice, currencies)),
//       ...extra,
//       base_number: base,
//       suffix,
//       related_invoices: await relatedInvoices(invoice),
//     };
//   } catch (err) {
//     throw fail(err, 'Could not prepare invoice');
//   }
// }

// async function loadForPdf(id) {
//   try {
//     const invoice = await Invoice.findById(id);
//     if (!invoice) throw ApiError.notFound('Invoice not found');
//     const t = (await totals.withInvoiceTotals(invoice)).totals;
//     return { invoice, totals: t };
//   } catch (err) {
//     throw fail(err, 'Could not load invoice for PDF');
//   }
// }

// /* ====================================================================
//  * INVOICE NUMBER RULES
//  * ==================================================================== */

// /**
//  * Create: either the auto number (INV-1007) or a letter after an existing invoice (INV-1200-A).
//  * The base invoice must exist and belong to the same client. Anything else is rejected.
//  */
// async function checkNumberForCreate(number, clientId) {
//   try {
//     const n = String(number).trim();
//     const reserved = await S.reserveInvoiceNumber();
//     if (n.toLowerCase() === reserved.number.toLowerCase()) {
//       return { number: reserved.number, seq: reserved.seq };
//     }

//     const { base, suffix } = S.splitNumber(n);
//     if (!suffix) {
//       if (await Invoice.exists({ number: n })) {
//         throw ApiError.conflict(`Invoice number ${n} already exists. To add another invoice for it use ${await S.nextSuffixedNumber(n)}`);
//       }
//       throw ApiError.badRequest(`Invoice number cannot be changed. You can only add a letter at the end of an existing invoice number, e.g. ${await S.nextSuffixedNumber(reserved.number)}`);
//     }

//     const baseInvoice = await Invoice.findOne({ number: base });
//     if (!baseInvoice) throw ApiError.badRequest(`Invoice ${base} does not exist, so ${base}-${suffix} cannot be created`);
//     if (String(baseInvoice.client_id) !== String(clientId)) {
//       throw ApiError.badRequest(`Invoice ${base} belongs to a different client`);
//     }

//     const full = `${base}-${suffix}`;
//     if (await Invoice.exists({ number: full })) {
//       throw ApiError.conflict(`Invoice number ${full} already exists (next free: ${await S.nextSuffixedNumber(base)})`);
//     }
//     return { number: full };
//   } catch (err) {
//     throw fail(err, 'Could not validate invoice number');
//   }
// }

// /** Edit: number stays the same. Only the letter suffix may change (1200-A -> 1200-B). */
// async function checkNumberForUpdate(invoice, number) {
//   try {
//     const n = String(number).trim();
//     if (n.toLowerCase() === invoice.number.toLowerCase()) return invoice.number;

//     const cur = S.splitNumber(invoice.number);
//     const next = S.splitNumber(n);

//     if (!cur.suffix) {
//       throw ApiError.badRequest(`Invoice number ${invoice.number} cannot be changed. For another invoice of the same number create ${await S.nextSuffixedNumber(invoice.number)}`);
//     }
//     if (!next.suffix || next.base !== cur.base) {
//       throw ApiError.badRequest(`Invoice number can only change its letter, e.g. ${cur.base}-B`);
//     }

//     const full = `${next.base}-${next.suffix}`;
//     if (await Invoice.exists({ number: full, _id: { $ne: invoice._id } })) {
//       throw ApiError.conflict(`Invoice number ${full} already exists`);
//     }
//     return full;
//   } catch (err) {
//     throw fail(err, 'Could not validate invoice number');
//   }
// }

// /* ====================================================================
//  * CONTROLLER HANDLERS
//  * ==================================================================== */

// /**
//  * GET /invoices/next-number
//  * GET /invoices/next-number?base=INV-1200  -> next letter after the base (INV-1200-A, -B ...)
//  */
// exports.nextNumber = async (req, res, next) => {
//   try {
//     if (req.query.base) {
//       const baseValue = isObjectId(req.query.base)
//         ? (await Invoice.findById(req.query.base))?.number
//         : req.query.base;
//       if (!baseValue) throw ApiError.notFound('Base invoice not found');

//       const { base: root } = S.splitNumber(baseValue);
//       const baseInvoice = await Invoice.findOne({ number: root }).populate('client', 'name');
//       if (!baseInvoice) throw ApiError.notFound(`Invoice ${root} not found`);

//       return ok(res, {
//         number: await S.nextSuffixedNumber(root),
//         base_number: root,
//         client_id: String(baseInvoice.client_id),
//         client: baseInvoice.client,
//       });
//     }
//     return ok(res, { number: await S.previewInvoiceNumber() });
//   } catch (err) {
//     return next(fail(err, 'Could not get next invoice number'));
//   }
// };

// // Invoice list, filters and export are handled by the common engine (services/listing.js).
// exports.currencyFilter = currencyFilter;

// exports.get = async (req, res, next) => {
//   try {
//     await totals.refreshOverdue();

//     const invoice = await present(req.params.id);

//     return ok(res, {
//       ...invoice,
//       invoice_date: invoice.invoice_date
//         ? new Date(invoice.invoice_date).toISOString().split('T')[0]
//         : null,
//       due_date: invoice.due_date
//         ? new Date(invoice.due_date).toISOString().split('T')[0]
//         : null,
//     });
//   } catch (err) {
//     return next(fail(err, 'Could not load invoice'));
//   }
// };
// /** POST /invoices - save on "Tax Invoice" create screen */
// exports.create = async (req, res, next) => {
//   try {
//     const b = req.body;
//     const items = parseItems(b.items);
//     await validateTaxIds(items);

//     const clientId = b.client_id || b.client;
//     if (!isObjectId(clientId)) throw ApiError.badRequest('client must be a valid client id (select a client from the list)');
//     if (!(await Client.exists({ _id: clientId }))) throw ApiError.badRequest('Client not found');

//     const [invoiceSettings, currency] = await Promise.all([
//       InvoiceSetting.findOne(),
//       resolveCurrency(b, { required: true }),
//     ]);
//     if (!currency) throw ApiError.badRequest('Please create a currency in Settings > Currency first');

//     const invoice_date = toDate(b.invoice_date) || today();
//     const data = {
//       client_id: clientId,
//       invoice_date,
//       due_date: toDate(b.due_date) || addDays(invoice_date, invoiceSettings?.due_days || 0),
//       currency_id: currency._id,
//       currency: currency.code,
//       reverse_charge: yn(b.reverse_charge),
//       original: yn(b.original),
//       duplicate: yn(b.duplicate),
//       discount: Number(b.discount) || 0,
//       discount_mode: String(b.discount_mode ?? '1'),
//       terms: b.terms ?? invoiceSettings?.terms ?? '',
//       notes: b.notes || '',
//       bank_details: b.bank_details || '',
//       items: items.map(({ _id, ...rest }) => rest),
//     };

//     let seq;
//     if (b.number) {
//       ({ number: data.number, seq } = await checkNumberForCreate(b.number, clientId));
//     } else {
//       ({ number: data.number, seq } = await S.reserveInvoiceNumber());
//     }

//     const invoice = await Invoice.create(data);
//     if (seq !== undefined) await S.bumpInvoiceStart(seq);
//     await totals.changeStatus(invoice._id);

//     return created(res, await present(invoice._id), 'Invoice created');
//   } catch (err) {
//     return next(fail(err, 'Could not create invoice'));
//   }
// };

// /** PUT /invoices/:id - save on the edit screen. Only the fields that are sent are changed. */
// exports.update = async (req, res, next) => {
//   try {
//     const b = req.body;
//     const invoice = await Invoice.findById(req.params.id);
//     if (!invoice) throw ApiError.notFound('Invoice not found');

//     if (b.client_id || b.client) {
//       const cid = b.client_id || b.client;
//       if (!isObjectId(cid)) throw ApiError.badRequest('client must be a valid client id');
//       if (!(await Client.exists({ _id: cid }))) throw ApiError.badRequest('Client not found');
//       invoice.client_id = cid;
//     }

//     if (b.number) invoice.number = await checkNumberForUpdate(invoice, b.number);
//     if (b.invoice_date) invoice.invoice_date = toDate(b.invoice_date) || invoice.invoice_date;
//     if (b.due_date) invoice.due_date = toDate(b.due_date) || invoice.due_date;

//     if (b.currency_id || b.currency) {
//       const cur = await resolveCurrency(b);
//       invoice.currency_id = cur._id;
//       invoice.currency = cur.code;
//     }

//     // The edit form always sends `items`. A flag that is left out of a full form submit
//     // (unchecked checkbox) means "No". For partial API updates, missing = unchanged.
//     const FLAGS = ['reverse_charge', 'original', 'duplicate'];
//     console.log('[invoice update] incoming:', FLAGS.map((k) => `${k}=${JSON.stringify(b[k])}`).join(', '));

//     FLAGS.forEach((k) => {
//       if (b[k] !== undefined) invoice[k] = yn(b[k]);
//     });
//     ['terms', 'notes', 'bank_details'].forEach((k) => {
//       if (b[k] !== undefined && b[k] !== null) invoice[k] = b[k];
//     });

//     if (b.discount !== undefined) invoice.discount = Number(b.discount) || 0;
//     if (b.discount_mode !== undefined) invoice.discount_mode = String(b.discount_mode);

//     if (b.items !== undefined) {
//       const items = parseItems(b.items);
//       await validateTaxIds(items);
//       // rows with an existing id keep it, new rows are created, rows left out are removed
//       invoice.items = items;
//     }

//     await invoice.save();
//     await totals.changeStatus(invoice._id);

//     return ok(res, await present(invoice._id), { msg: 'Invoice updated' });
//   } catch (err) {
//     return next(fail(err, 'Could not update invoice'));
//   }
// };

// /**
//  * DELETE /invoices/:id   (id or number, e.g. INV-1200-B)
//  * A base invoice (INV-1200) can only be deleted when no INV-1200-A / -B ... exist.
//  */
// exports.remove = async (req, res, next) => {
//   try {
//     const value = req.params.id || req.body?.number || req.query.number;
//     const invoice = await findInvoiceByIdOrNumber(value);
//     if (!invoice) throw ApiError.notFound('Invoice not found');

//     const { base, suffix } = S.splitNumber(invoice.number);
//     if (!suffix) {
//       const children = await Invoice.find({ _id: { $ne: invoice._id }, number: seriesRegex(base) })
//         .sort('number')
//         .select('number');
//       if (children.length) {
//         throw ApiError.conflict(
//           `Invoice ${invoice.number} cannot be deleted because ${children.map((c) => c.number).join(', ')} belong to it. Delete those first.`
//         );
//       }
//     }

//     // Clean up related records (only if those models exist)
//     await Promise.all([
//       models.Payment ? models.Payment.deleteMany({ invoice_id: invoice._id }) : null,
//       models.Subscription ? models.Subscription.deleteMany({ invoice_id: invoice._id }) : null,
//     ]);

//     const number = invoice.number;
//     await invoice.deleteOne();

//     return msg(res, `Invoice ${number} deleted`);
//   } catch (err) {
//     return next(fail(err, 'Could not delete invoice'));
//   }
// };

// /** GET /invoices/:id/pdf - "Download" button */
// exports.pdf = async (req, res, next) => {
//   try {
//     const { invoice, totals: t } = await loadForPdf(req.params.id);
//     const buf = await pdf.invoicePdf(invoice, t);

//     return res
//       .set({
//         'Content-Type': 'application/pdf',
//         'Content-Disposition': `attachment; filename="invoice_${invoice.number}.pdf"`,
//       })
//       .send(buf);
//   } catch (err) {
//     return next(fail(err, 'Could not generate PDF'));
//   }
// };

// /** POST /invoices/:id/send - "Send" button: emails the PDF using Settings > Templates > Invoice Template */
// exports.send = async (req, res, next) => {
//   try {
//     const { invoice, totals: t } = await loadForPdf(req.params.id);
//     const client = await Client.findById(invoice.client_id);
//     if (!client) throw ApiError.notFound('Client not found');

//     const buf = await pdf.invoicePdf(invoice, t);
//     const doc = invoice.toObject();
//     doc.totals = t;
//     doc.currency_symbol = S.currencyOf(await S.currencyMap(), invoice)?.symbol;

//     try {
//       await mail.sendDocumentEmail({
//         kind: 'invoice',
//         doc,
//         client,
//         pdfBuffer: buf,
//         filename: `invoice_${invoice.number}.pdf`,
//       });
//     } catch (e) {
//       if (e.status) throw e; // e.g. "Email settings are not configured" (400)
//       throw new ApiError(502, `Email could not be sent: ${e.message}`);
//     }

//     return msg(res, 'Email sent');
//   } catch (err) {
//     return next(fail(err, 'Could not send invoice'));
//   }
// };

const ApiError = require('../utils/ApiError');
const fail = require('../utils/fail');
const { escapeRegex } = require('../utils/pagination');
const { ok, created, msg } = require('../utils/respond');
const { toDate, today, addDays } = require('../utils/dates');
const models = require('../models');
const totals = require('../services/totals');
const S = require('../services/settings');
const pdf = require('../services/pdf');
const mail = require('../services/mail');

const { Invoice, Client, TaxSetting, Setting, InvoiceSetting, Currency } = models;

/* ====================================================================
 * SMALL UTILS
 * ==================================================================== */

function yn(value, fallback = 'No') {
  try {
    if (value === undefined || value === null || value === '') return fallback;
    return ['yes', 'y', '1', 'true'].includes(String(value).toLowerCase()) ? 'Yes' : 'No';
  } catch (err) {
    return fallback;
  }
}

function isObjectId(value) {
  try {
    return /^[0-9a-fA-F]{24}$/.test(String(value || ''));
  } catch (err) {
    return false;
  }
}

/** Matches INV-1200-A, INV-1200-B ... (children of a base invoice number). */
function seriesRegex(base) {
  try {
    return new RegExp(`^${escapeRegex(base)}-[A-Za-z]{1,3}$`);
  } catch (err) {
    throw fail(err, 'Could not build invoice series pattern');
  }
}

/**
 * NEW: status from the form.
 *  - not sent / empty  -> returns null (status is calculated from payments)
 *  - 0 / 1 / 2         -> returns that number (Unpaid / Partially Paid / Paid)
 *  - "unpaid" / "paid" / "partially_paid" also accepted
 *  - anything else     -> 400
 */
function parseStatus(value) {
  try {
    if (value === undefined || value === null || value === '') return null;

    const byName = { unpaid: 0, partially_paid: 1, paid: 2 };
    const key = String(value).trim().toLowerCase();
    const n = key in byName ? byName[key] : Number(value);

    if (![0, 1, 2].includes(n)) {
      throw ApiError.badRequest('status must be 0 (Unpaid), 1 (Partially Paid) or 2 (Paid)');
    }
    return n;
  } catch (err) {
    throw fail(err, 'Invalid invoice status');
  }
}

/* ====================================================================
 * HELPERS
 * ==================================================================== */

/** Find an invoice by Mongo id OR by invoice number (e.g. INV-1200-B). */
async function findInvoiceByIdOrNumber(value) {
  try {
    if (!value) return null;
    const v = String(value).trim();
    return isObjectId(v) ? await Invoice.findById(v) : await Invoice.findOne({ number: v });
  } catch (err) {
    throw fail(err, 'Could not look up invoice');
  }
}

/** items may arrive as a real array or as a JSON string (multipart form). */
function parseItems(items) {
  try {
    if (typeof items === 'string') {
      try {
        items = JSON.parse(items);
      } catch (e) {
        throw ApiError.badRequest('items must be valid JSON');
      }
    }
    if (!Array.isArray(items) || !items.length) {
      throw ApiError.badRequest('At least one item is required');
    }

    return items.map((it, i) => {
      if (!it || !String(it.item_name || '').trim()) {
        throw ApiError.badRequest(`Item ${i + 1}: product name is required`);
      }

      // Only a real database id (24 hex) means an existing row.
      // Frontend ids (UUID, row_xxx) are treated as new rows.
      const existing = [it.itemId, it.id, it._id].find((x) => isObjectId(x));

      const tax = it.tax_id || it.tax || null;
      if (tax && !isObjectId(tax)) {
        throw ApiError.badRequest(`Item ${i + 1}: tax_id is not a valid tax id (use the id from Settings > Tax, or leave it empty)`);
      }

      return {
        ...(existing ? { _id: existing } : {}),
        item_name: String(it.item_name).trim(),
        item_description: it.item_description || '',
        quantity: Number(it.quantity) || 0,
        price: Number(it.price) || 0,
        tax_id: tax,
        item_order: i + 1,
      };
    });
  } catch (err) {
    throw fail(err, 'Could not read invoice items');
  }
}

async function validateTaxIds(items) {
  try {
    const ids = [...new Set(items.map((i) => i.tax_id).filter(Boolean))];
    if (!ids.length) return;
    const count = await TaxSetting.countDocuments({ _id: { $in: ids } });
    if (count !== ids.length) throw ApiError.badRequest('One or more tax ids are invalid');
  } catch (err) {
    throw fail(err, 'Could not validate tax ids');
  }
}

/**
 * Validates `currency_id` (Settings > Currency dropdown). Old `currency` (code) also works.
 * Nothing sent: default currency when `required`, otherwise null.
 */
async function resolveCurrency(body, { required = false } = {}) {
  try {
    const wanted = body.currency_id || body.currency;
    if (!wanted) return required ? (await S.getDefaultCurrency()) || null : null;

    const cur = isObjectId(wanted)
      ? await Currency.findById(wanted)
      : await Currency.findOne({ code: String(wanted).toUpperCase() });

    if (!cur) throw ApiError.badRequest('Currency not found, please select a currency from Settings > Currency');
    return cur;
  } catch (err) {
    throw fail(err, 'Could not resolve currency');
  }
}

/** ?currency_id=<id> (or code) -> matches both new (currency_id) and old (code) invoices. */
async function currencyFilter(value) {
  try {
    const cur = isObjectId(value)
      ? await Currency.findById(value)
      : await Currency.findOne({ code: String(value).toUpperCase() });

    if (!cur) return { _id: null };
    return { $or: [{ currency_id: cur._id }, { currency: cur.code }] };
  } catch (err) {
    throw fail(err, 'Could not build currency filter');
  }
}

/** Company block ("Our Information", VAT number, logo) + show-status switch. */
async function companyBlock() {
  try {
    const [company, invoiceSettings] = await Promise.all([Setting.findOne(), InvoiceSetting.findOne()]);

    const companyData = company ? company.toJSON() : null;
    const invoiceData = invoiceSettings ? invoiceSettings.toJSON() : {};

    // Logo uploaded in Settings > Invoice wins; otherwise fall back to the Company logo.
    const logo = invoiceData.logo || companyData?.logo || null;

    return {
      company: companyData ? { ...companyData, logo } : null,
      invoice_logo: invoiceData.logo || null,
      show_status: invoiceSettings ? invoiceSettings.show_status === '1' : true,
    };
  } catch (err) {
    throw fail(err, 'Could not load company settings');
  }
}

/** 1200, 1200-A, 1200-B ... other invoices of the same series. */
async function relatedInvoices(invoice) {
  try {
    const { base } = S.splitNumber(invoice.number);
    const rows = await Invoice.find({
      $or: [{ number: base }, { number: seriesRegex(base) }],
      _id: { $ne: invoice._id },
    })
      .sort('number')
      .select('number status invoice_date');

    return rows.map((r) => ({
      id: String(r._id),
      number: r.number,
      status: r.status,
      status_label: totals.STATUSES[r.status]?.label || '',
    }));
  } catch (err) {
    throw fail(err, 'Could not load related invoices');
  }
}

/** Full invoice payload for view / edit screens. */
async function present(id) {
  try {
    const [invoice, currencies, extra] = await Promise.all([
      Invoice.findById(id).populate('client'),
      S.currencyMap(),
      companyBlock(),
    ]);
    if (!invoice) throw ApiError.notFound('Invoice not found');

    const { base, suffix } = S.splitNumber(invoice.number);
    return {
      ...(await totals.withInvoiceTotals(invoice, currencies)),
      ...extra,
      base_number: base,
      suffix,
      related_invoices: await relatedInvoices(invoice),
    };
  } catch (err) {
    throw fail(err, 'Could not prepare invoice');
  }
}

async function loadForPdf(id) {
  try {
    const invoice = await Invoice.findById(id);
    if (!invoice) throw ApiError.notFound('Invoice not found');
    const t = (await totals.withInvoiceTotals(invoice)).totals;
    return { invoice, totals: t };
  } catch (err) {
    throw fail(err, 'Could not load invoice for PDF');
  }
}

/* ====================================================================
 * INVOICE NUMBER RULES
 * ==================================================================== */

/**
 * Create: either the auto number (INV-1007) or a letter after an existing invoice (INV-1200-A).
 * The base invoice must exist and belong to the same client. Anything else is rejected.
 */
async function checkNumberForCreate(number, clientId) {
  try {
    const n = String(number).trim();
    const reserved = await S.reserveInvoiceNumber();
    if (n.toLowerCase() === reserved.number.toLowerCase()) {
      return { number: reserved.number, seq: reserved.seq };
    }

    const { base, suffix } = S.splitNumber(n);
    if (!suffix) {
      if (await Invoice.exists({ number: n })) {
        throw ApiError.conflict(`Invoice number ${n} already exists. To add another invoice for it use ${await S.nextSuffixedNumber(n)}`);
      }
      throw ApiError.badRequest(`Invoice number cannot be changed. You can only add a letter at the end of an existing invoice number, e.g. ${await S.nextSuffixedNumber(reserved.number)}`);
    }

    const baseInvoice = await Invoice.findOne({ number: base });
    if (!baseInvoice) throw ApiError.badRequest(`Invoice ${base} does not exist, so ${base}-${suffix} cannot be created`);
    if (String(baseInvoice.client_id) !== String(clientId)) {
      throw ApiError.badRequest(`Invoice ${base} belongs to a different client`);
    }

    const full = `${base}-${suffix}`;
    if (await Invoice.exists({ number: full })) {
      throw ApiError.conflict(`Invoice number ${full} already exists (next free: ${await S.nextSuffixedNumber(base)})`);
    }
    return { number: full };
  } catch (err) {
    throw fail(err, 'Could not validate invoice number');
  }
}

/** Edit: number stays the same. Only the letter suffix may change (1200-A -> 1200-B). */
async function checkNumberForUpdate(invoice, number) {
  try {
    const n = String(number).trim();
    if (n.toLowerCase() === invoice.number.toLowerCase()) return invoice.number;

    const cur = S.splitNumber(invoice.number);
    const next = S.splitNumber(n);

    if (!cur.suffix) {
      throw ApiError.badRequest(`Invoice number ${invoice.number} cannot be changed. For another invoice of the same number create ${await S.nextSuffixedNumber(invoice.number)}`);
    }
    if (!next.suffix || next.base !== cur.base) {
      throw ApiError.badRequest(`Invoice number can only change its letter, e.g. ${cur.base}-B`);
    }

    const full = `${next.base}-${next.suffix}`;
    if (await Invoice.exists({ number: full, _id: { $ne: invoice._id } })) {
      throw ApiError.conflict(`Invoice number ${full} already exists`);
    }
    return full;
  } catch (err) {
    throw fail(err, 'Could not validate invoice number');
  }
}

/* ====================================================================
 * CONTROLLER HANDLERS
 * ==================================================================== */

/**
 * GET /invoices/next-number
 * GET /invoices/next-number?base=INV-1200  -> next letter after the base (INV-1200-A, -B ...)
 */
exports.nextNumber = async (req, res, next) => {
  try {
    if (req.query.base) {
      const baseValue = isObjectId(req.query.base)
        ? (await Invoice.findById(req.query.base))?.number
        : req.query.base;
      if (!baseValue) throw ApiError.notFound('Base invoice not found');

      const { base: root } = S.splitNumber(baseValue);
      const baseInvoice = await Invoice.findOne({ number: root }).populate('client', 'name');
      if (!baseInvoice) throw ApiError.notFound(`Invoice ${root} not found`);

      return ok(res, {
        number: await S.nextSuffixedNumber(root),
        base_number: root,
        client_id: String(baseInvoice.client_id),
        client: baseInvoice.client,
      });
    }
    return ok(res, { number: await S.previewInvoiceNumber() });
  } catch (err) {
    return next(fail(err, 'Could not get next invoice number'));
  }
};

// Invoice list, filters and export are handled by the common engine (services/listing.js).
exports.currencyFilter = currencyFilter;

exports.get = async (req, res, next) => {
  try {
    await totals.refreshOverdue();

    const invoice = await present(req.params.id);

    return ok(res, {
      ...invoice,
      invoice_date: invoice.invoice_date
        ? new Date(invoice.invoice_date).toISOString().split('T')[0]
        : null,
      due_date: invoice.due_date
        ? new Date(invoice.due_date).toISOString().split('T')[0]
        : null,
    });
  } catch (err) {
    return next(fail(err, 'Could not load invoice'));
  }
};

/** POST /invoices - save on the create screen */
exports.create = async (req, res, next) => {
  try {
    const b = req.body;
    const items = parseItems(b.items);
    await validateTaxIds(items);

    const clientId = b.client_id || b.client;
    if (!isObjectId(clientId)) throw ApiError.badRequest('client must be a valid client id (select a client from the list)');
    if (!(await Client.exists({ _id: clientId }))) throw ApiError.badRequest('Client not found');

    // NEW: status selected in the form (0 / 1 / 2). null = not sent -> calculated from payments
    const manualStatus = parseStatus(b.status);

    const [invoiceSettings, currency] = await Promise.all([
      InvoiceSetting.findOne(),
      resolveCurrency(b, { required: true }),
    ]);
    if (!currency) throw ApiError.badRequest('Please create a currency in Settings > Currency first');

    const invoice_date = toDate(b.invoice_date) || today();
    const data = {
      client_id: clientId,
      invoice_date,
      due_date: toDate(b.due_date) || addDays(invoice_date, invoiceSettings?.due_days || 0),
      status: manualStatus !== null ? manualStatus : 0, // NEW: saved in the database
      currency_id: currency._id,
      currency: currency.code,
      reverse_charge: yn(b.reverse_charge),
      original: yn(b.original),
      duplicate: yn(b.duplicate),
      discount: Number(b.discount) || 0,
      discount_mode: String(b.discount_mode ?? '1'),
      terms: b.terms ?? invoiceSettings?.terms ?? '',
      notes: b.notes || '',
      bank_details: b.bank_details || '',
      items: items.map(({ _id, ...rest }) => rest),
    };

    let seq;
    if (b.number) {
      ({ number: data.number, seq } = await checkNumberForCreate(b.number, clientId));
    } else {
      ({ number: data.number, seq } = await S.reserveInvoiceNumber());
    }

    const invoice = await Invoice.create(data);
    if (seq !== undefined) await S.bumpInvoiceStart(seq);

    // NEW: only calculate from payments when the user did not choose a status
    if (manualStatus === null) await totals.changeStatus(invoice._id);

    return created(res, await present(invoice._id), 'Invoice created');
  } catch (err) {
    return next(fail(err, 'Could not create invoice'));
  }
};

/** PUT /invoices/:id - save on the edit screen. Only the fields that are sent are changed. */
exports.update = async (req, res, next) => {
  try {
    const b = req.body;
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) throw ApiError.notFound('Invoice not found');

    if (b.client_id || b.client) {
      const cid = b.client_id || b.client;
      if (!isObjectId(cid)) throw ApiError.badRequest('client must be a valid client id');
      if (!(await Client.exists({ _id: cid }))) throw ApiError.badRequest('Client not found');
      invoice.client_id = cid;
    }

    if (b.number) invoice.number = await checkNumberForUpdate(invoice, b.number);
    if (b.invoice_date) invoice.invoice_date = toDate(b.invoice_date) || invoice.invoice_date;
    if (b.due_date) invoice.due_date = toDate(b.due_date) || invoice.due_date;

    if (b.currency_id || b.currency) {
      const cur = await resolveCurrency(b);
      invoice.currency_id = cur._id;
      invoice.currency = cur.code;
    }

    // NEW: status chosen in the edit form
    const manualStatus = parseStatus(b.status);
    if (manualStatus !== null) invoice.status = manualStatus;

    // The edit form always sends `items`. A flag that is left out of a full form submit
    // (unchecked checkbox) means "No". For partial API updates, missing = unchanged.
    const FLAGS = ['reverse_charge', 'original', 'duplicate'];

    FLAGS.forEach((k) => {
      if (b[k] !== undefined) invoice[k] = yn(b[k]);
    });
    ['terms', 'notes', 'bank_details'].forEach((k) => {
      if (b[k] !== undefined && b[k] !== null) invoice[k] = b[k];
    });

    if (b.discount !== undefined) invoice.discount = Number(b.discount) || 0;
    if (b.discount_mode !== undefined) invoice.discount_mode = String(b.discount_mode);

    if (b.items !== undefined) {
      const items = parseItems(b.items);
      await validateTaxIds(items);
      // rows with an existing id keep it, new rows are created, rows left out are removed
      invoice.items = items;
    }

    await invoice.save();

    // NEW: only recalculate from payments when no status was sent
    if (manualStatus === null) await totals.changeStatus(invoice._id);

    return ok(res, await present(invoice._id), { msg: 'Invoice updated' });
  } catch (err) {
    return next(fail(err, 'Could not update invoice'));
  }
};

/**
 * DELETE /invoices/:id   (id or number, e.g. INV-1200-B)
 * A base invoice (INV-1200) can only be deleted when no INV-1200-A / -B ... exist.
 */
exports.remove = async (req, res, next) => {
  try {
    const value = req.params.id || req.body?.number || req.query.number;
    const invoice = await findInvoiceByIdOrNumber(value);
    if (!invoice) throw ApiError.notFound('Invoice not found');

    const { base, suffix } = S.splitNumber(invoice.number);
    if (!suffix) {
      const children = await Invoice.find({ _id: { $ne: invoice._id }, number: seriesRegex(base) })
        .sort('number')
        .select('number');
      if (children.length) {
        throw ApiError.conflict(
          `Invoice ${invoice.number} cannot be deleted because ${children.map((c) => c.number).join(', ')} belong to it. Delete those first.`
        );
      }
    }

    // Clean up related records (only if those models exist)
    await Promise.all([
      models.Payment ? models.Payment.deleteMany({ invoice_id: invoice._id }) : null,
      models.Subscription ? models.Subscription.deleteMany({ invoice_id: invoice._id }) : null,
    ]);

    const number = invoice.number;
    await invoice.deleteOne();

    return msg(res, `Invoice ${number} deleted`);
  } catch (err) {
    return next(fail(err, 'Could not delete invoice'));
  }
};

/** GET /invoices/:id/pdf - "Download" button */
exports.pdf = async (req, res, next) => {
  try {
    const { invoice, totals: t } = await loadForPdf(req.params.id);
    const buf = await pdf.invoicePdf(invoice, t);

    return res
      .set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="invoice_${invoice.number}.pdf"`,
      })
      .send(buf);
  } catch (err) {
    return next(fail(err, 'Could not generate PDF'));
  }
};

/** POST /invoices/:id/send - "Send" button: emails the PDF using Settings > Templates > Invoice Template */
exports.send = async (req, res, next) => {
  try {
    const { invoice, totals: t } = await loadForPdf(req.params.id);
    const client = await Client.findById(invoice.client_id);
    if (!client) throw ApiError.notFound('Client not found');

    const buf = await pdf.invoicePdf(invoice, t);
    const doc = invoice.toObject();
    doc.totals = t;
    doc.currency_symbol = S.currencyOf(await S.currencyMap(), invoice)?.symbol;

    try {
      await mail.sendDocumentEmail({
        kind: 'invoice',
        doc,
        client,
        pdfBuffer: buf,
        filename: `invoice_${invoice.number}.pdf`,
      });
    } catch (e) {
      if (e.status) throw e; // e.g. "Email settings are not configured" (400)
      throw new ApiError(502, `Email could not be sent: ${e.message}`);
    }

    return msg(res, 'Email sent');
  } catch (err) {
    return next(fail(err, 'Could not send invoice'));
  }
};
