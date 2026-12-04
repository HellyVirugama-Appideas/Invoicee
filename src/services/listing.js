// ONE engine for every table screen: search + filters + "show 10/25/50/100 entries" + pagination + export.
// Naya module add karna ho to bas MODULES me ek entry jodo.
const { Client, Invoice, TaxSetting, Currency, Setting } = require('../models');
const ApiError = require('../utils/ApiError');
const { paginate, searchFilter, escapeRegex } = require('../utils/pagination');
const { toDate, isoDay, fmtDate } = require('../utils/dates');
const totals = require('./totals');
const S = require('./settings');
const { currencyFilter } = require('../controllers/invoices.controller');

const MAX_EXPORT_ROWS = 20000;
const isObjectId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v || ''));
const toBool = (v) => (['true', '1', 'yes'].includes(String(v).toLowerCase()) ? true : ['false', '0', 'no'].includes(String(v).toLowerCase()) ? false : undefined);
const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort();
const yesNo = (b) => (b ? 'Yes' : 'No');

const MODULES = {
  // ---------------- Clients page ----------------
  clients: {
    Model: Client,
    sort: 'createdAt',
    searchFields: ['client_no', 'name', 'company_name', 'email', 'mobile', 'country', 'vat'],
    async filter(q) {
      const and = [];
      if (q.country) and.push({ country: new RegExp(`^${escapeRegex(q.country)}$`, 'i') });
      return and;
    },
    present: async (rows) => rows.map((r) => r.toJSON()),
    async filterOptions() { return { countries: uniq(await Client.distinct('country')) }; },
    columns: ({ df }) => [
      { header: 'Client No', value: (r) => r.client_no, width: 14 },
      { header: 'Name', value: (r) => r.name, width: 26 },
      { header: 'Company Name', value: (r) => r.company_name, width: 26 },
      { header: 'Email', value: (r) => r.email, width: 28 },
      { header: 'Mobile', value: (r) => r.mobile, width: 18 },
      { header: 'Website', value: (r) => r.website, width: 26 },
      { header: 'VAT Number', value: (r) => r.vat, width: 18 },
      { header: 'Country', value: (r) => r.country, width: 16 },
      { header: 'Address 1', value: (r) => r.address1, width: 30 },
      { header: 'Address 2', value: (r) => r.address2, width: 30 },
      { header: 'Other Details', value: (r) => r.notes, width: 30 },
      { header: 'Created', value: (r) => fmtDate(r.createdAt, df), width: 14 },
    ],
  },

  // ---------------- Invoices page ----------------
  invoices: {
    Model: Invoice,
    sort: 'createdAt',
    populate: { path: 'client', select: 'name email client_no' },
    before: () => totals.refreshOverdue(),
    // search box: invoice number ya client ka naam
    async search(term) {
      const rx = new RegExp(escapeRegex(term), 'i');
      const clients = await Client.find({ name: rx }).select('_id');
      return { $or: [{ number: rx }, { client_id: { $in: clients.map((c) => c._id) } }] };
    },
    // ?status=0|1|2|3 &client_id= &currency_id= &date= &due_date= &date_from= &date_to= &due_from= &due_to=
    async filter(q) {
      const and = [];
      if (q.status !== undefined && q.status !== '') and.push({ status: Number(q.status) });
      if (q.client_id || q.client) {
        if (!isObjectId(q.client_id || q.client)) throw ApiError.badRequest('client_id is not a valid client id');
        and.push({ client_id: q.client_id || q.client });
      }
      if (q.currency_id || q.currency) and.push(await currencyFilter(q.currency_id || q.currency));
      if (q.date && toDate(q.date)) and.push({ invoice_date: toDate(q.date) });
      if (q.due_date && toDate(q.due_date)) and.push({ due_date: toDate(q.due_date) });
      const range = (field, from, to) => {
        const r = {};
        if (from && toDate(from)) r.$gte = toDate(from);
        if (to && toDate(to)) r.$lte = toDate(to);
        if (Object.keys(r).length) and.push({ [field]: r });
      };
      range('invoice_date', q.date_from, q.date_to);
      range('due_date', q.due_from, q.due_to);
      return and;
    },
    async present(rows) { return totals.withInvoiceTotals(rows, await S.currencyMap()); },
    // dropdowns: All Status / All Client / All Currency / All Due Date
    async filterOptions() {
      const [clients, invoices, currencies] = await Promise.all([Client.find().sort('name').select('name client_no'), Invoice.find().select('currency currency_id due_date'), S.currencyMap()]);
      const used = new Map();
      invoices.forEach((i) => { const c = S.currencyOf(currencies, i); if (c) used.set(c.id, c); });
      return {
        statuses: totals.statusList(),
        clients,
        currencies: [...used.values()].sort((a, b) => a.code.localeCompare(b.code)), // [{ id, code, name, symbol }]
        due_dates: uniq(invoices.map((i) => isoDay(i.due_date))),
      };
    },
    columns: ({ df }) => [
      { header: 'Invoice No', value: (r) => r.number, width: 16 },
      { header: 'Client', value: (r) => r.client?.name, width: 26 },
      { header: 'Invoice Date', value: (r) => fmtDate(r.invoice_date, df), width: 14 },
      { header: 'Due Date', value: (r) => fmtDate(r.due_date, df), width: 14 },
      { header: 'Status', value: (r) => r.status_label, width: 14 },
      { header: 'Currency', value: (r) => r.currency, width: 10 },
      { header: 'Sub Total', value: (r) => r.totals.subTotal, width: 14, num: true },
      { header: 'Tax', value: (r) => r.totals.taxTotal, width: 12, num: true },
      { header: 'Discount', value: (r) => r.totals.discount, width: 12, num: true },
      { header: 'Total', value: (r) => r.totals.grandTotal, width: 14, num: true },
      { header: 'Paid', value: (r) => r.totals.paid, width: 14, num: true },
      { header: 'Amount Due', value: (r) => r.totals.amountDue, width: 14, num: true },
    ],
  },

  // ---------------- Settings > Tax ----------------
  taxes: {
    Model: TaxSetting,
    sort: 'createdAt',
    searchFields: ['name'],
    async filter(q) { const b = toBool(q.selected); return b === undefined ? [] : [{ selected: b }]; },
    present: async (rows) => rows.map((r) => r.toJSON()),
    filterOptions: async () => ({ selected: [{ value: true, label: 'Active' }, { value: false, label: 'Inactive' }] }),
    columns: () => [
      { header: 'Name', value: (r) => r.name, width: 24 },
      { header: 'Value (%)', value: (r) => r.value, width: 12, num: true },
      { header: 'Default', value: (r) => yesNo(r.selected), width: 10 },
    ],
  },

  // ---------------- Settings > Currency ----------------
  currencies: {
    Model: Currency,
    sort: 'createdAt',
    searchFields: ['name', 'code', 'symbol'],
    async filter(q) {
      const and = [];
      if (toBool(q.active) !== undefined) and.push({ active: toBool(q.active) });
      if (toBool(q.default) !== undefined) and.push({ default_currency: toBool(q.default) });
      return and;
    },
    present: async (rows) => rows.map((r) => r.toJSON()),
    filterOptions: async () => ({ active: [{ value: true, label: 'Active' }, { value: false, label: 'Inactive' }] }),
    columns: () => [
      { header: 'Name', value: (r) => r.name, width: 24 },
      { header: 'Code', value: (r) => r.code, width: 10 },
      { header: 'Symbol', value: (r) => r.symbol, width: 10 },
      { header: 'Exchange Rate', value: (r) => r.exchange_rate, width: 14, num: true },
      { header: 'Active', value: (r) => yesNo(r.active), width: 10 },
      { header: 'Default', value: (r) => yesNo(r.default_currency), width: 10 },
    ],
  },
};

function getModule(name) {
  const mod = MODULES[String(name || '').toLowerCase()];
  if (!mod) throw ApiError.notFound(`Unknown list "${name}". Use one of: ${Object.keys(MODULES).join(', ')}`);
  return mod;
}

async function buildFilter(mod, q) {
  const and = (await mod.filter(q)) || [];
  const term = String(q.search || '').trim();
  if (term) and.push(mod.search ? await mod.search(term) : searchFilter(term, mod.searchFields));
  return and.length ? { $and: and } : {};
}

// Table data: ?search= &limit=10|25|50|100 &page= &sort= + module filters
async function list(name, req) {
  const mod = getModule(name);
  if (mod.before) await mod.before();
  const { rows, meta } = await paginate(mod.Model, await buildFilter(mod, req.query), req, { sort: mod.sort, populate: mod.populate });
  return { data: await mod.present(rows), meta };
}

async function filterOptions(name) {
  const mod = getModule(name);
  return mod.filterOptions ? mod.filterOptions() : {};
}

// ---- export (same search + filters as the table, but ALL matching rows) ----
const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // Excel formula injection se bachav
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

async function exportData(name, req) {
  const mod = getModule(name);
  const format = String(req.query.format || 'csv').toLowerCase();
  if (!['csv', 'xlsx'].includes(format)) throw ApiError.badRequest('format must be csv or xlsx');
  if (mod.before) await mod.before();

  const wanted = String(req.query.sort || '');
  const sort = /^-?[A-Za-z_][A-Za-z0-9_.]*$/.test(wanted) ? wanted : mod.sort;
  let q = mod.Model.find(await buildFilter(mod, req.query)).sort(sort).limit(MAX_EXPORT_ROWS);
  if (mod.populate) q = q.populate(mod.populate);
  const rows = await mod.present(await q);

  const setting = await Setting.findOne();
  const columns = mod.columns({ df: setting?.date_format });
  const date = new Date().toISOString().slice(0, 10);
  const filename = `${String(name).toLowerCase()}_${date}.${format}`;

  if (format === 'csv') {
    const lines = [columns.map((c) => csvCell(c.header)).join(','), ...rows.map((r) => columns.map((c) => csvCell(c.value(r))).join(','))];
    return { filename, type: 'text/csv; charset=utf-8', body: Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8') }; // BOM: Excel me Hindi/Unicode sahi khulta hai
  }

  let ExcelJS;
  try { ExcelJS = require('exceljs'); } catch { throw new ApiError(501, 'Excel export needs the "exceljs" package. Run: npm install'); }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(String(name).slice(0, 30));
  ws.columns = columns.map((c) => ({ header: c.header, key: c.header, width: c.width || 18 }));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  rows.forEach((r) => ws.addRow(Object.fromEntries(columns.map((c) => [c.header, c.value(r) ?? '']))));
  columns.forEach((c, i) => { if (c.num) ws.getColumn(i + 1).numFmt = '#,##0.00'; });
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return { filename, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: buf };
}

module.exports = { MODULES, list, filterOptions, exportData };