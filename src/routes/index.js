const router = require('express').Router();
const { auth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { uploader } = require('../middleware/upload');
const v = require('../validators');

const authC = require('../controllers/auth.controller');
const dash = require('../controllers/dashboard.controller');
const clients = require('../controllers/clients.controller');
const invoices = require('../controllers/invoices.controller');
const settings = require('../controllers/settings.controller');
const listing = require('../controllers/list.controller');

const userPhoto = uploader('users');
const clientForm = uploader('clients');
const logos = uploader('logos');
const logoFields = logos.fields([{ name: 'logo', maxCount: 1 }, { name: 'favicon', maxCount: 1 }]);

// ---------- Login / Lost your password? (public) ----------

router.post('/auth/login', validate(v.login), authC.login);
router.post('/auth/verify-otp', validate(v.verifyOtp), authC.verifyOtp);
router.post('/auth/forgot-password', validate(v.forgot), authC.forgotPassword);
router.post('/auth/reset-password', validate(v.reset), authC.resetPassword);

// ---------- everything below needs a logged-in user ----------
router.use(auth);

// header (name / photo) + Profile page
router.get('/auth/me', authC.me);
router.post('/auth/logout', authC.logout);

router.post('/auth/2fa/setup', authC.setup2fa);
router.post('/auth/2fa/enable', authC.enable2fa);
router.post('/auth/2fa/disable', authC.disable2fa);


router.put('/profile', userPhoto.single('photo'), validate(v.profile), authC.updateProfile);
router.get('/locales', settings.locales);

// Dashboard
router.get('/dashboard', dash.get);

// Clients
// Common table API (search + filters + show 10/25/50/100 + export) - clients, invoices, taxes, currencies
router.get('/list/:module', listing.list);
router.get('/list/:module/filters', listing.filters);
router.get('/list/:module/export', listing.export);

router.post('/list/:module/export/otp', listing.sendExportOtp);
router.post('/clients/export/otp', listing.use('clients'), listing.sendExportOtp);
router.post('/invoices/export/otp', listing.use('invoices'), listing.sendExportOtp);

// Clients
router.get('/clients', listing.use('clients'), listing.list);
router.get('/clients/filters', listing.use('clients'), listing.filters);
router.get('/clients/export', listing.use('clients'), listing.export);
router.get('/clients/select', clients.select);
router.get('/clients/next-number', clients.nextNumber);
router.post('/clients', clientForm.none(), validate(v.clientCreate), clients.create); // JSON ya form-data, dono chalte hain
router.get('/clients/:id', clients.get);
router.put('/clients/:id', clientForm.none(), validate(v.clientUpdate), clients.update);
router.delete('/clients/:id', clients.remove);
router.get('/clients/:id/invoices', clients.invoices);

// Invoices
router.get('/invoices', listing.use('invoices'), listing.list);
router.get('/invoices/filters', listing.use('invoices'), listing.filters);
router.get('/invoices/export', listing.use('invoices'), listing.export);
router.get('/invoices/next-number', invoices.nextNumber);
router.post('/invoices', validate(v.invoice), invoices.create);
router.get('/invoices/:id', invoices.get);
router.put('/invoices/:id', validate(v.invoiceUpdate), invoices.update);
router.delete("/invoices/:id", invoices.remove)
router.get('/invoices/:id/pdf', invoices.pdf);
router.post('/invoices/:id/send', invoices.send);

// Settings tabs: Company | Invoice | Email | Tax | Templates | Numbering | Currency
router.get('/settings/company', settings.company.get);
router.put('/settings/company', logoFields, validate(v.company), settings.company.save);
router.get('/settings/invoice', settings.invoice.get);
router.put('/settings/invoice', logoFields, validate(v.invoiceSettings), settings.invoice.save);
router.get('/settings/email', settings.email.get);
router.put('/settings/email', validate(v.emailSettings), settings.email.save);
router.get('/settings/number', settings.number.get);
router.put('/settings/number', validate(v.numberSettings), settings.number.save);

router.get('/settings/tax', settings.tax.list);
router.post('/settings/tax', validate(v.tax), settings.tax.create);
router.get('/settings/tax/:id', settings.tax.get);
router.put('/settings/tax/:id', validate(v.taxUpdate), settings.tax.update);
router.delete('/settings/tax/:id', settings.tax.remove);

router.get('/settings/currency', settings.currency.list);
router.post('/settings/currency', validate(v.currency), settings.currency.create);
router.get('/settings/currency/:id', settings.currency.get);
router.put('/settings/currency/:id', validate(v.currencyUpdate), settings.currency.update);
router.delete('/settings/currency/:id', settings.currency.remove);

router.get('/settings/templates', settings.templates.list);
router.get('/settings/templates/:name', settings.templates.get);
router.put('/settings/templates/:name', validate(v.template), settings.templates.save);

module.exports = router;