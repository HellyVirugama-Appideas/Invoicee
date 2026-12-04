// End-to-end check of every API the frontend uses (one block per frontend page).
//   BASE_URL=http://localhost:5000 LOGIN=admin PASSWORD='ChangeMe@123' npm run check
// It creates 1 client, 1 invoice, 1 tax and 1 currency (and removes the tax / currency again).
// Checks marked [demo] only run when the sample data of `npm run seed:demo` is present.
const BASE = (process.env.BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
const API = `${BASE}/api/v1`;
const LOGIN = process.env.LOGIN || 'admin';
const PASSWORD = process.env.PASSWORD || 'ChangeMe@123';

let token = null, pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra = '') {
  if (cond) { pass += 1; console.log(`  ok   ${name}`); } else { fail += 1; failures.push(name); console.log(`  FAIL ${name} ${extra}`); }
}
async function call(method, path, body, { auth = true, form = false, raw = false } = {}) {
  const headers = {};
  if (auth && token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    if (form) payload = body; else { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  }
  const res = await fetch(`${API}${path}`, { method, headers, body: payload });
  if (raw) return res;
  let json = null;
  try { json = await res.json(); } catch { /* no body */ }
  return { status: res.status, ...(json || {}) };
}
const section = (t) => console.log(`\n# ${t}`);
const near = (a, b) => Math.abs(a - b) < 0.005;

(async () => {
  section('Health');
  const h = await fetch(`${BASE}/health`).then((r) => r.json());
  check('GET /health', h.status === 'ok');

  section('Login page');
  let r = await call('POST', '/auth/login', { login: LOGIN, password: 'wrong-password' }, { auth: false });
  check('wrong password -> 401', r.status === 401);
  r = await call('POST', '/auth/login', { login: LOGIN, password: PASSWORD }, { auth: false });
  check('login with username/email', r.status === 200 && r.data?.token, JSON.stringify(r));
  token = r.data?.token;
  if (!token) { console.log('\nCannot continue without a token.'); process.exit(1); }
  r = await call('POST', '/auth/login', { username: LOGIN, password: PASSWORD }, { auth: false });
  check('login with {username}', r.status === 200);
  r = await call('POST', '/auth/forgot-password', { email: 'nobody@example.com' }, { auth: false });
  check('Lost your password? (same answer for unknown email)', r.status === 200 && r.success);
  r = await call('GET', '/dashboard', undefined, { auth: false });
  check('protected route without token -> 401', r.status === 401);

  section('Header + Profile page');
  r = await call('GET', '/auth/me');
  check('GET /auth/me has name, username, email, photo_url', r.status === 200 && r.data.name && r.data.username && r.data.email && 'photo_url' in r.data);
  check('password never returned', !('password' in (r.data || {})));
  const me = r.data;
  r = await call('GET', '/locales');
  check('GET /locales (language dropdown)', r.status === 200 && Array.isArray(r.data));
  const fd = new FormData();
  fd.append('name', me.name); fd.append('username', me.username); fd.append('email', me.email); fd.append('phone', '+91 99999 00000'); fd.append('password', '');
  fd.append('photo', new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')], { type: 'image/png' }), 'me.png');
  r = await call('PUT', '/profile', fd, { form: true });
  check('PUT /profile (multipart with photo, blank password)', r.status === 200 && r.data.phone === '+91 99999 00000' && r.data.photo_url, JSON.stringify(r));
  if (r.data?.photo_url) {
    const img = await fetch(r.data.photo_url.replace(/^https?:\/\/[^/]+/, BASE));
    check('uploaded photo is served from /uploads/users', img.status === 200);
  }
  r = await call('POST', '/auth/login', { login: LOGIN, password: PASSWORD }, { auth: false });
  check('blank password did not change the password', r.status === 200);

  section('Dashboard');
  r = await call('GET', '/dashboard');
  check('counts.clients / counts.invoices', r.status === 200 && Number.isInteger(r.data?.counts?.clients) && Number.isInteger(r.data?.counts?.invoices));
  const recent = r.data?.recentInvoices || [];
  check('recentInvoices (max 5) with number, status_label, client.name, dates, totals.grandTotal, currency_symbol',
    recent.length <= 5 && recent.every((i) => i.number && i.status_label && i.client?.name && i.invoice_date && i.due_date && typeof i.totals?.grandTotal === 'number' && i.currency_symbol));

  section('Clients page');
  r = await call('GET', '/clients?page=1&limit=10');
  check('GET /clients paginated with meta.from/to', r.status === 200 && r.meta && 'from' in r.meta && 'to' in r.meta);
  const total0 = r.meta.total;
  const row = r.data[0];
  check('client row has photo_url, client_no, name, email, phone, country', !row || (row.client_no && row.name && row.email && 'phone' in row && 'country' in row && 'photo_url' in row));
  r = await call('GET', '/clients?search=acme');
  check('search box', r.status === 200 && r.data.every((c) => /acme/i.test(JSON.stringify(c))));
  r = await call('GET', '/clients?limit=2');
  check('"Show entries" (limit=2)', r.data.length <= 2);
  r = await call('GET', '/clients/next-number');
  check('GET /clients/next-number (CL-0000 style)', /\d{4}$/.test(r.data?.client_no || ''), JSON.stringify(r));
  const nextNo = r.data?.client_no;
  r = await call('POST', '/clients', { name: '' }, {});
  check('New Client validation -> 422', r.status === 422);
  const cf = new FormData();
  cf.append('client_no', nextNo); cf.append('name', 'Smoke Test Client'); cf.append('email', `smoke${Date.now()}@example.com`); cf.append('phone', '+1 555 0100');
  cf.append('address1', '1 Test Street'); cf.append('city', 'Testville'); cf.append('country', 'India'); cf.append('notes', 'created by smoke test');
  r = await call('POST', '/clients', cf, { form: true });
  check('POST /clients (New Client, multipart)', r.status === 201 && r.data.client_no === nextNo, JSON.stringify(r));
  const client = r.data;
  r = await call('GET', `/clients/${client.id}`);
  check('Client Details has all fields of the page', r.status === 200 && ['client_no', 'email', 'phone', 'mobile', 'address1', 'address2', 'city', 'state', 'postal_code', 'country', 'website', 'notes', 'name'].every((k) => k in r.data), JSON.stringify(r.data));
  r = await call('GET', '/clients/select');
  check('GET /clients/select (dropdown)', r.status === 200 && r.data.some((c) => c.id === client.id));
  r = await call('GET', `/clients/${client.id}/invoices`);
  check('GET /clients/:id/invoices returns rows + filters {statuses,currencies,dates,due_dates}', r.status === 200 && Array.isArray(r.data) && r.filters && ['statuses', 'currencies', 'dates', 'due_dates'].every((k) => Array.isArray(r.filters[k])));
  r = await call('GET', '/clients/000000000000000000000000');
  check('unknown client -> 404', r.status === 404);

  section('Invoices page (list + filters)');
  r = await call('GET', '/invoices/filters');
  check('GET /invoices/filters -> statuses, clients, currencies, due_dates', r.status === 200 && r.data.statuses.length === 4 && Array.isArray(r.data.clients) && Array.isArray(r.data.currencies) && Array.isArray(r.data.due_dates));
  const f = r.data;
  r = await call('GET', '/invoices?page=1&limit=10');
  check('GET /invoices with number, client.name, totals.grandTotal, currency_symbol', r.status === 200 && r.data.every((i) => i.number && i.client?.name && typeof i.totals?.grandTotal === 'number' && i.currency_symbol));
  const invTotal = r.meta.total;
  if (f.currencies[0]) { r = await call('GET', `/invoices?currency=${f.currencies[0]}`); check('filter: All Currency', r.data.every((i) => i.currency === f.currencies[0])); }
  if (f.due_dates[0]) { r = await call('GET', `/invoices?due_date=${f.due_dates[0]}`); check('filter: All Due Date', r.data.length > 0 && r.data.every((i) => i.due_date.startsWith(f.due_dates[0]))); }
  if (f.clients[0]) { r = await call('GET', `/invoices?client_id=${f.clients[0].id}`); check('filter: All Client', r.data.every((i) => i.client?.id === f.clients[0].id)); }
  r = await call('GET', '/invoices?status=2'); check('filter: All Status (Paid)', r.status === 200 && r.data.every((i) => i.status === 2));
  r = await call('GET', '/invoices?search=INV'); check('search box', r.status === 200);

  section('Invoice create screen ("Tax Invoice")');
  r = await call('GET', '/invoices/next-number');
  check('GET /invoices/next-number', r.status === 200 && r.data.number, JSON.stringify(r));
  const nextInv = r.data.number;
  r = await call('GET', '/settings/currency?all=true');
  check('currency dropdown: GET /settings/currency?all=true', r.status === 200 && r.data.every((c) => c.code && c.symbol));
  r = await call('POST', '/invoices', { client: client.id, items: [] });
  check('create without rows -> 4xx', r.status >= 400 && r.status < 500);
  r = await call('POST', '/invoices', {
    client: client.id, invoice_date: '2026-11-01', currency: 'EUR', reverse_charge: 'No', original: 'Yes', duplicate: 'No', number: undefined,
    items: [{ item_name: 'Design', quantity: 1, price: 50 }, { item_name: 'Development', quantity: 2, price: 50 }],
    terms: 'Pay in 15 days', bank_details: 'Bank X / 123',
  });
  check('POST /invoices (client, date, currency, reverse charge, copy, rows, terms, bank details)', r.status === 201 && r.data.number === nextInv, JSON.stringify(r).slice(0, 300));
  const inv = r.data;
  check('number auto-generated, due_date from settings, status Unpaid/Overdue computed', inv.due_date && [0, 3].includes(inv.status));
  check('Total = €150.00 like the screen', near(inv.totals.grandTotal, 150) && inv.currency_symbol === '€');
  check('reverse_charge / original / duplicate / terms / bank_details saved', inv.reverse_charge === 'No' && inv.original === 'Yes' && inv.duplicate === 'No' && inv.terms === 'Pay in 15 days' && inv.bank_details === 'Bank X / 123');
  r = await call('GET', '/invoices/next-number');
  check('next number moved on', r.data.number !== nextInv);

  section('Invoice edit screen');
  r = await call('GET', `/invoices/${inv.id}`);
  check('GET /invoices/:id prefills edit form', r.status === 200 && r.data.client?.id === client.id && r.data.items.length === 2);
  const keep = r.data.items[0];
  r = await call('PUT', `/invoices/${inv.id}`, { currency: 'GBP', reverse_charge: 'Yes', duplicate: 'Yes', items: [{ id: keep.id, item_name: 'Design (edited)', quantity: 3, price: 100 }], bank_details: 'Bank Y' });
  check('PUT /invoices/:id', r.status === 200 && r.data.items.length === 1 && r.data.items[0].id === keep.id && r.data.items[0].item_name === 'Design (edited)', JSON.stringify(r).slice(0, 300));
  check('rows left out are removed, totals recalculated (£300.00)', near(r.data.totals.grandTotal, 300) && r.data.currency_symbol === '£');
  check('reverse charge Yes / duplicate Yes / terms untouched', r.data.reverse_charge === 'Yes' && r.data.duplicate === 'Yes' && r.data.terms === 'Pay in 15 days');
  r = await call('PUT', `/invoices/${inv.id}`, { client: '000000000000000000000000' });
  check('edit with unknown client -> 400', r.status === 400);

  section('Invoice view page (Download / Send)');
  r = await call('GET', `/invoices/${inv.id}`);
  check('view has company block (Our Information + VAT) and show_status', r.status === 200 && r.data.company && 'vat' in r.data.company && typeof r.data.show_status === 'boolean');
  check('view has per-item tax % / total, Sub Total, Tax, Discount, Total, Paid, Amount Due',
    ['subTotal', 'taxTotal', 'discount', 'grandTotal', 'paid', 'amountDue'].every((k) => k in r.data.totals) && Object.values(r.data.totals.items).every((i) => 'taxRate' in i && 'total' in i));
  const pdf = await call('GET', `/invoices/${inv.id}/pdf`, undefined, { raw: true });
  const buf = Buffer.from(await pdf.arrayBuffer());
  check('GET /invoices/:id/pdf is a real PDF', pdf.status === 200 && /pdf/.test(pdf.headers.get('content-type')) && buf.slice(0, 4).toString() === '%PDF' && buf.length > 1500);
  r = await call('POST', `/invoices/${inv.id}/send`);
  check('POST /invoices/:id/send answers (200 sent, 400 not configured, 502 SMTP failed)', [200, 400, 502].includes(r.status), JSON.stringify(r));

  section('Client Details page -> invoices table');
  r = await call('GET', `/clients/${client.id}/invoices?currency=GBP`);
  check('client invoices + filters.statuses/currencies/dates/due_dates', r.status === 200 && r.data.length === 1 && r.filters.currencies.includes('GBP') && r.filters.statuses.length >= 1);

  // ---- demo-data figures (only when `npm run seed:demo` data is present) ----
  r = await call('GET', '/invoices?search=INV-1002');
  const demo = r.data?.find((i) => i.number === 'INV-1002');
  if (demo) {
    section('[demo] figures of the design (INV-1002 / Globex Ltd)');
    const d = (await call('GET', `/invoices/${demo.id}`)).data;
    check('[demo] Sub Total £4,500.00', near(d.totals.subTotal, 4500));
    check('[demo] Tax £810.00 (18%)', near(d.totals.taxTotal, 810) && Object.values(d.totals.items)[0].taxRate === 18);
    check('[demo] Discount - 5% = £265.50', near(d.totals.discount, 265.5) && d.totals.discountLabel === '5%');
    check('[demo] Total £5,044.50, Paid £2,000.00, Amount Due £3,044.50', near(d.totals.grandTotal, 5044.5) && near(d.totals.paid, 2000) && near(d.totals.amountDue, 3044.5));
    check('[demo] item total £5,310.00, GBP symbol', near(Object.values(d.totals.items)[0].total, 5310) && d.currency_symbol === '£');
    check('[demo] company VAT US-99887766', d.company.vat === 'US-99887766');
    const all = (await call('GET', '/invoices?limit=50')).data;
    const amounts = Object.fromEntries(all.filter((i) => /^INV-100[1-6]$/.test(i.number)).map((i) => [i.number, i.totals.grandTotal]));
    check('[demo] amounts 1584 / 5044.5 / 990 / 1175 / 9675 / 330',
      near(amounts['INV-1001'], 1584) && near(amounts['INV-1002'], 5044.5) && near(amounts['INV-1003'], 990) && near(amounts['INV-1004'], 1175) && near(amounts['INV-1005'], 9675) && near(amounts['INV-1006'], 330), JSON.stringify(amounts));
    check('[demo] INV-1001 and INV-1005 are Paid', all.find((i) => i.number === 'INV-1001')?.status === 2 && all.find((i) => i.number === 'INV-1005')?.status === 2);
    check('[demo] the 6 due dates of the filter', ['2026-08-19', '2026-09-25', '2026-09-30', '2026-11-04', '2026-11-12', '2026-11-23'].every((x) => f.due_dates.includes(x)));
  }

  section('Settings > Company');
  r = await call('GET', '/settings/company');
  check('GET has all fields + logo_url / favicon_url', r.status === 200 && ['name', 'contact', 'email', 'phone', 'address1', 'address2', 'city', 'state', 'postal_code', 'country', 'vat', 'website', 'date_format', 'thousand_separator', 'decimals', 'logo_url', 'favicon_url'].every((k) => k in r.data), JSON.stringify(r.data));
  const company0 = r.data;
  const cform = new FormData();
  cform.append('name', company0.name || 'Classic Invoicer Inc.'); cform.append('date_format', 'dd Mon, yyyy'); cform.append('thousand_separator', '.'); cform.append('decimals', '3'); cform.append('contact', 'Admin User');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  cform.append('logo', new Blob([png], { type: 'image/png' }), 'logo.png'); cform.append('favicon', new Blob([png], { type: 'image/png' }), 'fav.png');
  r = await call('PUT', '/settings/company', cform, { form: true });
  check('PUT /settings/company (multipart logo + favicon)', r.status === 200 && r.data.date_format === 'dd Mon, yyyy' && r.data.thousand_separator === '.' && r.data.decimal_separator === ',' && r.data.decimals === 3 && r.data.logo_url && r.data.favicon_url, JSON.stringify(r));
  r = await call('PUT', '/settings/company', { date_format: 'bad-format' });
  check('invalid date format -> 422', r.status === 422);
  r = await call('PUT', '/settings/company', { date_format: company0.date_format || 'dd-mm-yyyy', thousand_separator: company0.thousand_separator || ',', decimals: company0.decimals || 2 });
  check('settings restored', r.status === 200);

  section('Settings > Invoice');
  r = await call('GET', '/settings/invoice');
  check('GET has start_number, terms, due_days, show_status, logo_url', r.status === 200 && ['start_number', 'terms', 'due_days', 'show_status', 'logo_url'].every((k) => k in r.data));
  const is0 = r.data;
  r = await call('PUT', '/settings/invoice', { start_number: is0.start_number, terms: is0.terms || '', due_days: 20, show_status: 0 });
  check('PUT /settings/invoice', r.status === 200 && r.data.due_days === 20 && r.data.show_status === '0');
  await call('PUT', '/settings/invoice', { start_number: is0.start_number, terms: is0.terms || '', due_days: is0.due_days, show_status: is0.show_status });

  section('Settings > Email');
  r = await call('PUT', '/settings/email', { protocol: 'smtp', smtp_host: 'smtp.example.com', smtp_username: 'user', smtp_password: 'secret-pass', smtp_port: 587, from_name: 'Classic Invoicer', from_email: 'billing@example.com' });
  check('PUT /settings/email', r.status === 200 && r.data.protocol === 'smtp' && r.data.smtp_host === 'smtp.example.com');
  check('smtp password is masked in the answer', r.data.smtp_password === '********');
  r = await call('GET', '/settings/email');
  check('GET /settings/email has Mailgun + Mandrill fields', r.status === 200 && ['protocol', 'smtp_host', 'smtp_username', 'smtp_password', 'smtp_port', 'mailgun_domain', 'mailgun_secret', 'mandrill_secret', 'from_name', 'from_email'].every((k) => k in r.data));
  r = await call('PUT', '/settings/email', { smtp_password: '********', from_name: 'Classic Invoicer Inc.' });
  check('posting the mask back keeps the stored password', r.status === 200 && r.data.smtp_password === '********');
  r = await call('PUT', '/settings/email', { protocol: 'ftp' });
  check('invalid protocol -> 422', r.status === 422);

  section('Settings > Tax');
  r = await call('GET', '/settings/tax?page=1&limit=10');
  check('GET /settings/tax list (Name, Value, Default)', r.status === 200 && r.data.every((t) => 'name' in t && 'value' in t && 'selected' in t) && r.meta);
  r = await call('POST', '/settings/tax', { name: 'Smoke Tax', value: 5 });
  check('POST /settings/tax (New Tax)', r.status === 201);
  const tax = r.data;
  r = await call('PUT', `/settings/tax/${tax.id}`, { name: 'Smoke Tax 2', value: 6, selected: true });
  check('PUT /settings/tax/:id (default flag)', r.status === 200 && r.data.selected === true && r.data.value === 6);
  r = await call('GET', '/settings/tax?all=true');
  check('only one default tax', r.data.filter((t) => t.selected).length === 1);
  r = await call('POST', '/settings/tax', { name: 'x' });
  check('tax validation -> 422', r.status === 422);
  r = await call('DELETE', `/settings/tax/${tax.id}`);
  check('DELETE /settings/tax/:id', r.status === 200);

  section('Settings > Templates');
  r = await call('GET', '/settings/templates/invoice');
  check('GET /settings/templates/invoice', r.status === 200 && r.data.name === 'invoice' && 'subject' in r.data && 'body' in r.data);
  r = await call('PUT', '/settings/templates/invoice', { subject: 'Invoice {invoice_number} from {company_name}', body: '<p>Dear {client_name}, amount {invoice_amount}</p>' });
  check('PUT /settings/templates/invoice', r.status === 200 && /Dear/.test(r.data.body));
  r = await call('PUT', '/settings/templates/estimate', { subject: 'Estimate', body: '<p>Hi</p>' });
  check('PUT /settings/templates/estimate (template dropdown)', r.status === 200 && r.data.name === 'estimate');
  r = await call('GET', '/settings/templates/other');
  check('unknown template -> 404', r.status === 404);

  section('Settings > Numbering');
  r = await call('GET', '/settings/number');
  check('GET /settings/number', r.status === 200 && ['client_number', 'invoice_number', 'estimate_number'].every((k) => k in r.data));
  const n0 = r.data;
  r = await call('PUT', '/settings/number', { client_number: n0.client_number, invoice_number: n0.invoice_number, estimate_number: n0.estimate_number });
  check('PUT /settings/number', r.status === 200);

  section('Settings > Currency');
  r = await call('GET', '/settings/currency?page=1&limit=10');
  check('GET /settings/currency list (Name, Code, Symbol, Exchange Rate, Active, Default)', r.status === 200 && r.data.every((c) => ['name', 'code', 'symbol', 'exchange_rate', 'active', 'default_currency'].every((k) => k in c)));
  r = await call('POST', '/settings/currency', { name: 'Smoke Dollar', code: 'SMK', symbol: 'S$', exchange_rate: 2.5, active: true });
  check('POST /settings/currency (New Currency)', r.status === 201);
  const cur = r.data;
  r = await call('POST', '/settings/currency', { name: 'Dup', code: 'smk', symbol: 'D', exchange_rate: 1 });
  check('duplicate code -> 409', r.status === 409);
  r = await call('PUT', `/settings/currency/${cur.id}`, { exchange_rate: 3, active: false });
  check('PUT /settings/currency/:id', r.status === 200 && r.data.exchange_rate === 3 && r.data.active === false);
  r = await call('DELETE', `/settings/currency/${cur.id}`);
  check('DELETE /settings/currency/:id', r.status === 200);
  r = await call('GET', '/settings/currency?all=true');
  const def = r.data.find((c) => c.default_currency);
  if (def) { r = await call('DELETE', `/settings/currency/${def.id}`); check('default currency cannot be deleted -> 409', r.status === 409); }

  section('Removed APIs (not used by the frontend) really are gone');
  for (const p of ['/estimates', '/payments', '/products', '/product-categories', '/expenses', '/expense-categories', '/reports/general', '/users', '/settings/roles', '/settings/permissions', '/settings/translations', '/settings/payment-methods', '/client/auth/login']) {
    const x = await call('GET', p);
    check(`GET ${p} -> 404`, x.status === 404);
  }
  r = await call('DELETE', `/invoices/${inv.id}`);
  check('DELETE /invoices/:id -> 404 (no delete button in the design)', r.status === 404);
  r = await call('PUT', `/clients/${client.id}`, { name: 'x' });
  check('PUT /clients/:id -> 404 (no edit screen in the design)', r.status === 404);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) { console.log('Failed:\n - ' + failures.join('\n - ')); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
