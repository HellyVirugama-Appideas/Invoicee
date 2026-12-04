const fail = require('../utils/fail');
const { ok } = require('../utils/respond');
const { Client, Invoice } = require('../models');
const totals = require('../services/totals');
const { currencyMap } = require('../services/settings');

const RECENT_INVOICES_LIMIT = 10; // fixed: dashboard always shows the latest 10 invoices

/** GET /dashboard - "Clients" / "Invoices" boxes + "Recent Invoices" table (always latest 10) */
exports.get = async (req, res, next) => {
  try {
    await totals.refreshOverdue();

    const [clients, invoices, recent, currencies] = await Promise.all([
      Client.countDocuments(),
      Invoice.countDocuments(),
      Invoice.find().sort('-createdAt').limit(RECENT_INVOICES_LIMIT).populate('client', 'name client_no'),
      currencyMap(),
    ]);

    return ok(res, {
      counts: { clients, invoices },
      recentInvoices: await totals.withInvoiceTotals(recent, currencies),
    });
  } catch (err) {
    return next(fail(err, 'Could not load dashboard'));
  }
};