// npm run seed  -> first admin user, currencies, settings, numbering prefixes, tax rates, email templates, language.
// Safe to run more than once (it never duplicates or overwrites existing data).
const bcrypt = require('bcryptjs');
const cfg = require('../config/env');
const { connectDB, mongoose } = require('../config/db');
const M = require('../models');

(async () => {
  await connectDB();
  const a = cfg.seedAdmin;

  // admin user (login page: "Email or Username")
  if (!(await M.User.findOne({ $or: [{ email: a.email.toLowerCase() }, { username: a.username }] }))) {
    await M.User.create({ name: a.name, email: a.email, username: a.username, password: await bcrypt.hash(a.password, 10) });
    console.log(`admin user created -> ${a.username} / ${a.email} / ${a.password}   (change this password after first login!)`);
  }

  // Settings > Currency
  if ((await M.Currency.countDocuments()) === 0) {
    await M.Currency.create([
      { name: 'US Dollar', code: 'USD', symbol: '$', exchange_rate: 1, active: true, default_currency: true },
      { name: 'Euro', code: 'EUR', symbol: '€', exchange_rate: 0.92, active: true },
      { name: 'British Pound', code: 'GBP', symbol: '£', exchange_rate: 0.79, active: true },
      { name: 'Indian Rupee', code: 'INR', symbol: '₹', exchange_rate: 83.2, active: false },
    ]);
    console.log('currencies created');
  }

  // Settings > Tax
  if ((await M.TaxSetting.countDocuments()) === 0) {
    await M.TaxSetting.create([{ name: 'VAT', value: 10, selected: true }, { name: 'GST', value: 18 }, { name: 'Sales Tax', value: 7.5 }]);
    console.log('tax rates created');
  }

  // singleton settings
  if (!(await M.Setting.findOne())) await M.Setting.create({ name: 'Classic Invoicer Inc.', email: a.email });
  if (!(await M.InvoiceSetting.findOne())) await M.InvoiceSetting.create({ start_number: 1, due_days: 30, terms: '', show_status: '1' });
  if (!(await M.NumberSetting.findOne())) await M.NumberSetting.create({ client_number: 'CL-', invoice_number: 'INV-', estimate_number: 'EST-' });
  if (!(await M.EmailSetting.findOne())) await M.EmailSetting.create({ protocol: 'smtp' });

  // header language dropdown
  await M.Locale.updateOne({ short_name: 'en' }, { $setOnInsert: { locale_name: 'English', short_name: 'en', flag: '', default: '1', status: 1 } }, { upsert: true });

  // Settings > Templates
  await M.Template.updateOne({ name: 'invoice' }, { $setOnInsert: { name: 'invoice', subject: 'Invoice {invoice_number} from {company_name}', body: '<p>Dear {client_name},</p><p>Please find attached invoice {invoice_number} for {invoice_amount}.</p><p>Regards,<br>{company_name}</p>' } }, { upsert: true });
  await M.Template.updateOne({ name: 'estimate' }, { $setOnInsert: { name: 'estimate', subject: 'Estimate from {company_name}', body: '<p>Dear {client_name},</p><p>Please find your estimate attached.</p><p>Regards,<br>{company_name}</p>' } }, { upsert: true });

  console.log('seed finished');
  await mongoose.connection.close();
})().catch((e) => { console.error(e); process.exit(1); });