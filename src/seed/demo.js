// npm run seed:demo           -> adds the same sample data that the frontend design shows (6 clients, 6 invoices)
// npm run seed:demo -- --reset -> first deletes ALL clients / invoices / payments, then adds the sample data
// Run `npm run seed` first (it creates the admin user, currencies, tax rates and settings).
const { connectDB, mongoose } = require('../config/db');
const M = require('../models');
const totals = require('../services/totals');

const d = (s) => new Date(`${s}T00:00:00.000Z`);

(async () => {
  await connectDB();
  if (process.argv.includes('--reset')) {
    await Promise.all([M.Client.deleteMany({}), M.Invoice.deleteMany({}), M.Payment.deleteMany({})]);
    console.log('existing clients / invoices / payments removed');
  } else if (await M.Client.countDocuments()) {
    console.log('Clients already exist - nothing added. Use `npm run seed:demo -- --reset` to start from scratch.');
    return mongoose.connection.close();
  }

  const tax = Object.fromEntries((await M.TaxSetting.find()).map((t) => [t.name, t._id]));
  if (!tax.VAT || !tax.GST || !tax['Sales Tax']) throw new Error('Run `npm run seed` first (tax rates are missing)');

  // company block shown on the invoice screen
  await M.Setting.updateOne({}, {
    name: 'Classic Invoicer Inc.', contact: 'Admin User', email: 'billing@classicinvoicer.com', phone: '+1 202 555 0143',
    address1: '221B Market Street', address2: 'CA', city: 'San Francisco', postal_code: '94105', country: 'United States',
    vat: 'US-99887766', website: 'https://classicinvoicer.com', date_format: 'dd-mm-yyyy', thousand_separator: ',', decimal_separator: '.', decimals: 2,
  }, { upsert: true });
  const TERMS = 'Payment is due within 15 days of the invoice date. Late payments may be subject to a 2% monthly fee.';
  await M.InvoiceSetting.updateOne({}, { start_number: 1007, due_days: 15, terms: TERMS, show_status: '1' }, { upsert: true });

  const clientData = [
    { client_no: 'CL-0001', name: 'Acme Corporation', email: 'accounts@acme.com', phone: '+1 415 555 0192', mobile: '+1 415 555 0193', address1: '100 Industrial Way', address2: 'Building B', city: 'San Jose', state: 'CA', postal_code: '95112', country: 'United States', website: 'https://acme.example.com', notes: 'Key account. Net 30 terms.' },
    { client_no: 'CL-0002', name: 'Globex Ltd', email: 'finance@globex.co.uk', phone: '+44 20 7946 0958', address1: '12 Baker Street', address2: 'Greater London', city: 'London', postal_code: 'NW1 6XE', country: 'United Kingdom' },
    { client_no: 'CL-0003', name: 'Initech GmbH', email: 'ap@initech.de', phone: '+49 30 123456', country: 'Germany' },
    { client_no: 'CL-0004', name: 'Umbrella Foods', email: 'hello@umbrellafoods.com', phone: '+1 312 555 0177', country: 'United States' },
    { client_no: 'CL-0005', name: 'Stark Industries', email: 'billing@stark.example.com', phone: '+1 212 555 0100', country: 'United States' },
    { client_no: 'CL-0006', name: 'Wayne Enterprises', email: 'accounts@wayne.example.com', phone: '+1 201 555 0166', country: 'United States' },
  ];
  const clients = [];
  for (const [i, c] of clientData.entries()) clients.push(await M.Client.create({ ...c, createdAt: d(`2026-07-0${i + 1}`) }));

  const NOTES = 'Thank you for your business. We appreciate the opportunity to work with you.';
  // [number, client index, currency, date, due, items, extra, payment]
  const invoices = [
    ['INV-1001', 0, 'USD', '2026-08-04', '2026-08-19', [{ item_name: 'Monthly Retainer', item_description: 'Design & support', quantity: 12, price: 120, tax_id: tax.VAT }], {}, 1584],
    ['INV-1002', 1, 'GBP', '2026-09-10', '2026-09-25', [{ item_name: 'Custom Web Application', item_description: 'Phase 1 – discovery & core modules', quantity: 1, price: 4500, tax_id: tax.GST }], { discount: 5, discount_mode: '1', notes: NOTES, terms: TERMS }, 2000],
    ['INV-1003', 2, 'EUR', '2026-09-15', '2026-09-30', [{ item_name: 'Consulting', item_description: 'Process review', quantity: 9, price: 100, tax_id: tax.VAT }], {}, 0],
    ['INV-1004', 3, 'USD', '2026-10-20', '2026-11-04', [{ item_name: 'Packaging Design', item_description: 'Label set', quantity: 5, price: 235 }], {}, 0],
    ['INV-1005', 4, 'USD', '2026-10-28', '2026-11-12', [{ item_name: 'Hardware Integration', item_description: 'On-site installation', quantity: 3, price: 3000, tax_id: tax['Sales Tax'] }], {}, 9675],
    ['INV-1006', 0, 'USD', '2026-11-08', '2026-11-23', [{ item_name: 'Maintenance', item_description: 'Hosting & updates', quantity: 1, price: 300, tax_id: tax.VAT }], {}, 0],
  ];
  for (const [number, ci, currency, date, due, items, extra, paid] of invoices) {
    const inv = await M.Invoice.create({
      client_id: clients[ci]._id, number, currency, invoice_date: d(date), due_date: d(due), createdAt: d(date),
      items: items.map((it, i) => ({ ...it, item_order: i + 1 })), terms: TERMS, reverse_charge: 'No', original: 'Yes', duplicate: 'No',
      bank_details: 'Bank: First Demo Bank\nA/C: 000123456789\nIFSC/SWIFT: FDBKUS33', ...extra,
    });
    if (paid) await M.Payment.create({ invoice_id: inv._id, payment_date: d(date), amount: paid, notes: 'Demo payment' });
    await totals.changeStatus(inv._id);
  }
  console.log('demo data added: 6 clients, 6 invoices');
  await mongoose.connection.close();
})().catch((e) => { console.error(e); process.exit(1); });
