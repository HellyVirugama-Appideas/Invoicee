const ApiError = require('../utils/ApiError');
const fail = require('../utils/fail');
const { paginate, escapeRegex } = require('../utils/pagination');
const { ok, created, msg } = require('../utils/respond');
const { removeFile } = require('../middleware/upload');
const { toDate, isoDay } = require('../utils/dates');
const { Client, Invoice } = require('../models');
const { previewClientNumber, currencyMap, currencyOf } = require('../services/settings');
const totals = require('../services/totals');
const { currencyFilter } = require('./invoices.controller');

// const FIELDS = ['client_no', 'name', 'company_name', 'email', 'mobile', 'website', 'vat', 'country', 'address1', 'address2', 'notes'];

const FIELDS = ['client_no', 'name', 'company_name', 'email', 'mobile', 'website', 'vat', 'tax_number', 'city', "state", 'country', 'address1', 'address2', 'notes'];

/* ====================================================================
 * HELPERS
 * ==================================================================== */

function pickFields(body) {
  try {
    return Object.fromEntries(FIELDS.filter((k) => body[k] !== undefined).map((k) => [k, body[k]]));
  } catch (err) {
    throw fail(err, 'Could not read client fields');
  }
}

function uniq(arr) {
  try {
    return [...new Set(arr.filter(Boolean))].sort();
  } catch (err) {
    throw fail(err, 'Could not build filter values');
  }
}

/* ====================================================================
 * HANDLERS
 * ==================================================================== */

/** GET /clients/next-number - New Client form: pre-filled "Client Number" */
exports.nextNumber = async (req, res, next) => {
  try {
    return ok(res, { client_no: await previewClientNumber() });
  } catch (err) {
    return next(fail(err, 'Could not get next client number'));
  }
};

/** GET /clients/select - client dropdown on invoice screens and the invoice filter */
exports.select = async (req, res, next) => {
  try {
    return ok(res, await Client.find().sort('name').select('name client_no email'));
  } catch (err) {
    return next(fail(err, 'Could not load clients'));
  }
};

/** GET /clients/:id - Client Details page */
exports.get = async (req, res, next) => {
  try {
    const client = await Client.findById(req.params.id);
    if (!client) throw ApiError.notFound('Client not found');
    return ok(res, client);
  } catch (err) {
    return next(fail(err, 'Could not load client'));
  }
};

/**
 * GET /clients/:id/invoices - "Invoices" table on the Client Details page
 *   ?status=0|1|2|3 &currency=USD &date=2026-11-08 &due_date=2026-11-23 &search=INV &page &limit
 */
exports.invoices = async (req, res, next) => {
  try {
    const client = await Client.findById(req.params.id).select('_id');
    if (!client) throw ApiError.notFound('Client not found');
    await totals.refreshOverdue();

    const q = req.query;
    const filter = { client_id: client._id };
    if (q.status !== undefined && q.status !== '') filter.status = Number(q.status);
    if (q.currency_id || q.currency) Object.assign(filter, await currencyFilter(q.currency_id || q.currency));
    if (q.date && toDate(q.date)) filter.invoice_date = toDate(q.date);
    if (q.due_date && toDate(q.due_date)) filter.due_date = toDate(q.due_date);
    if (q.search) filter.number = new RegExp(escapeRegex(q.search), 'i');

    const [{ rows, meta }, all, currencies] = await Promise.all([
      paginate(Invoice, filter, req, { sort: 'createdAt' }),
      Invoice.find({ client_id: client._id }).select('status currency currency_id invoice_date due_date'),
      currencyMap(),
    ]);

    const filters = {
      statuses: totals.statusList().filter((s) => all.some((i) => i.status === s.value)),
      currencies: [
        ...new Map(
          all
            .map((i) => currencyOf(currencies, i))
            .filter(Boolean)
            .map((c) => [c.id, c])
        ).values(),
      ], // [{ id, code, name, symbol }]
      dates: uniq(all.map((i) => isoDay(i.invoice_date))),
      due_dates: uniq(all.map((i) => isoDay(i.due_date))),
    };

    return ok(res, await totals.withInvoiceTotals(rows, currencies), { meta, filters });
  } catch (err) {
    return next(fail(err, 'Could not load client invoices'));
  }
};

/** POST /clients - New Client */
exports.create = async (req, res, next) => {
  try {
    const data = pickFields(req.body);
    if (!data.client_no) data.client_no = await previewClientNumber();
    return created(res, await Client.create(data));
  } catch (err) {
    return next(fail(err, 'Could not create client'));
  }
};

/** PUT /clients/:id - Edit Client: only sent fields change, client number never changes */
exports.update = async (req, res, next) => {
  try {
    const client = await Client.findById(req.params.id);
    if (!client) throw ApiError.notFound('Client not found');

    const data = pickFields(req.body);
    delete data.client_no;
    client.set(data);
    await client.save();

    return ok(res, client, { msg: 'Client updated' });
  } catch (err) {
    return next(fail(err, 'Could not update client'));
  }
};

/** DELETE /clients/:id - a client that has invoices cannot be deleted (it would break the invoices) */
exports.remove = async (req, res, next) => {
  try {
    const client = await Client.findById(req.params.id);
    if (!client) throw ApiError.notFound('Client not found');

    const count = await Invoice.countDocuments({ client_id: client._id });
    if (count) throw ApiError.conflict(`This client has ${count} invoice${count > 1 ? 's' : ''}, so it cannot be deleted`);

    removeFile('clients', client.photo);
    await client.deleteOne();

    return msg(res, 'Client deleted');
  } catch (err) {
    return next(fail(err, 'Could not delete client'));
  }
};