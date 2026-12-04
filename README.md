# Invoicer API (Node.js + Express + MongoDB)

Backend for the **Classic Invoicer** Next.js frontend (https://classic-invoicer-next.vercel.app).
Sirf wahi APIs rakhi gayi hain jo frontend ke pages use karte hain.

## Setup
```bash
npm install
cp .env.example .env      # apni MongoDB URI, JWT_SECRET, SMTP yahan bharo
npm run seed              # admin user + currencies + tax + settings + templates
npm run seed:demo         # (optional) design wali sample data: 6 clients, 6 invoices
npm run dev               # http://localhost:5000
npm run check             # smoke test: har page ki API verify (server chalu hona chahiye)
```
Default login (seed ke baad): `admin` / `ChangeMe@123` (ya `.env` ke ADMIN_* values). Password turant badal do.
`npm run seed:demo -- --reset` pehle saare clients/invoices/payments delete karta hai.

Base URL: `/api/v1`. Login ke baad har request me `Authorization: Bearer <token>`.
Response: `{ success, msg?, data, meta?, filters? }`. List APIs: `?page=1&limit=10&search=...&sort=-createdAt`.

## APIs (frontend page ke hisaab se)
| Page | API |
|---|---|
| Login | `POST /auth/login` (`login` = email ya username, `password`) |
| Lost your password? | `POST /auth/forgot-password`, `POST /auth/reset-password` (reset link: `FRONTEND_URL/reset-password?token=..&email=..`) |
| Header / Profile | `GET /auth/me`, `PUT /profile` (multipart: username, name, email, phone, password, photo), `GET /locales` |
| Dashboard | `GET /dashboard` -> `counts{clients,invoices}`, `recentInvoices` |
| Clients | `GET /clients`, `GET /clients/select`, `GET /clients/next-number`, `POST /clients` (multipart, photo), `GET /clients/:id`, `GET /clients/:id/invoices` (+`filters`) |
| Invoices | `GET /invoices` (`status, client_id, currency, due_date, date, search`), `GET /invoices/filters`, `GET /invoices/next-number`, `POST /invoices`, `GET /invoices/:id`, `PUT /invoices/:id`, `GET /invoices/:id/pdf`, `POST /invoices/:id/send` |
| Settings > Company | `GET/PUT /settings/company` (multipart: logo, favicon) |
| Settings > Invoice | `GET/PUT /settings/invoice` (multipart: logo) |
| Settings > Email | `GET/PUT /settings/email` |
| Settings > Tax | `GET/POST /settings/tax`, `GET/PUT/DELETE /settings/tax/:id` |
| Settings > Templates | `GET /settings/templates`, `GET/PUT /settings/templates/:name` (`invoice` / `estimate`) |
| Settings > Numbering | `GET/PUT /settings/number` |
| Settings > Currency | `GET/POST /settings/currency`, `GET/PUT/DELETE /settings/currency/:id` (`?all=true` dropdown ke liye) |

Postman: `postman/Classic-Invoicer-API.postman_collection.json` import karo, pehle **Login** chalao (token auto save hota hai).

## Invoice rules
- Status: `0` Unpaid, `1` Partially Paid, `2` Paid, `3` Overdue. Khud calculate hota hai (user nahi bhejta). Due date nikalne par unpaid/partial invoice Overdue ho jata hai.
- Invoice body: `client`, `invoice_date`, `currency`, `reverse_charge`, `original`, `duplicate` (Yes/No), `items[{item_name, item_description, quantity, price, tax_id}]`, `terms`, `bank_details`; optional `number`, `due_date`, `discount`, `discount_mode` (`1` percent / `0` fixed), `notes`.
- `number` na do to `INV-<start_number>` auto banta hai; `due_date` na do to `invoice_date + due_days`; `terms` na do to Settings > Invoice wala terms.
- Percent discount **(sub total + tax)** par lagta hai. Total = sub total + tax - discount; Amount Due = Total - Paid.
- Edit me jis row ke saath `id` bheja wo update hoti hai, bina `id` wali nayi, chhooti hui rows delete.

## Hata diya gaya (frontend me use nahi)
Estimates, payments, products/categories, expenses, reports, users/roles/permissions, translations, payment methods, client portal, Stripe/PayPal, recurring invoices, invoice delete, client edit/delete, currency rate update, email test.
Payments ka model internal hai (Paid / Amount Due ke liye) par API nahi hai.

## Notes
- CORS: `.env` ke `CORS_ORIGINS` me frontend ka domain hona chahiye (vercel URL pehle se example me hai).
- Email: abhi SMTP hi kaam karta hai (Mailgun/Mandrill fields store hote hain). SMTP fail ho to `502`.
- Uploads `uploads/users|clients|logos` me save hote hain aur `/uploads/...` se serve hote hain (response me `photo_url`, `logo_url`).
