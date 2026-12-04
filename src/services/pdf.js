'use strict';

// Node port of the PHP view resources/views/invoices/pdf.blade.php (same layout, same fields).
// Used for: Download button, Send (email attachment).
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { Setting, InvoiceSetting, Client } = require('../models');
const S = require('./settings');
const { fmtDate } = require('../utils/dates');

const ROOT = path.join(__dirname, '..', '..');
const ASSETS = path.join(ROOT, 'assets'); // copy logo1.png, Stamp_Sign.png, Chirag_Signature.png here
const UPLOADS = path.join(ROOT, 'uploads');

// Fixed texts that were hard-coded in the PHP template
const COMPANY_TAX_LINE = 'GSTIN : 24AARCA2568B1ZS';
const COMPANY_NOTE = 'Export Under LUT without payment of Intergated Tax (IGST)';

const NAVY = '#2e3e4e';
const GREEN = '#82b440';
const RED = '#cc0000';
const ROW_BG = '#f1f1f1';
const STATUS = ['Unpaid', 'Partially Paid', 'Paid', 'Overdue'];

/* ====================================================================
 * LOGO HELPERS
 * ==================================================================== */

const SUPPORTED_IMG = ['.png', '.jpg', '.jpeg'];

// Uploaded logos can live in different folders depending on how the upload middleware is set up.
const UPLOAD_DIRS = [
  ...new Set([
    path.join(UPLOADS, 'logos'),
    path.join(process.cwd(), 'uploads', 'logos'),
    path.join(ROOT, 'src', 'uploads', 'logos'),
  ]),
];

function uploadedLogoPaths(name) {
  if (!name) return [];
  const file = path.basename(String(name));
  return UPLOAD_DIRS.map((dir) => path.join(dir, file));
}

// PNG/JPG are used as is. Other formats (webp, svg, gif) are converted to PNG if `sharp` is installed.
async function loadLogo(file) {
  if (SUPPORTED_IMG.includes(path.extname(file).toLowerCase())) return file;
  try {
    const sharp = require('sharp');
    return await sharp(file).png().toBuffer();
  } catch (err) {
    console.warn('[invoicePdf] logo format not supported (use PNG/JPG or install sharp):', file);
    return null;
  }
}

// Tries each candidate in order; returns true as soon as one is drawn.
async function drawLogo(doc, candidates, x, y, box) {
  for (const file of candidates) {
    try {
      if (!file || !fs.existsSync(file)) continue;
      const img = await loadLogo(file);
      if (!img) continue;
      doc.image(img, x, y, { fit: box });
      return true;
    } catch (err) {
      console.error('[invoicePdf] logo failed:', file, err.message);
    }
  }
  console.warn('[invoicePdf] no usable logo found');
  return false;
}

/* ====================================================================
 * TEXT HELPERS
 * ==================================================================== */

// PHP: InvoicesController::convertNumberToWord()  (whole part only, lowercase)
function numberToWords(value) {
  let num = Math.trunc(Number(String(value).replace(/[, ]/g, '')) || 0);
  if (!num) return '';
  const ones = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const tens = ['', 'ten', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const scale = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion'];
  const below1000 = (n) => {
    const out = [];
    if (n >= 100) { out.push(ones[Math.floor(n / 100)], 'hundred'); n %= 100; }
    if (n >= 20) { out.push(tens[Math.floor(n / 10)]); if (n % 10) out.push(ones[n % 10]); } else if (n) out.push(ones[n]);
    return out.join(' ');
  };
  const parts = [];
  for (let i = 0; num > 0; i++, num = Math.floor(num / 1000)) {
    const chunk = num % 1000;
    if (chunk) parts.unshift(`${below1000(chunk)} ${scale[i]}`.trim());
  }
  return parts.join(' ');
}

// notes / terms / bank details may contain HTML (rich text editor) -> plain text lines
function htmlToText(html) {
  return String(html || '')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#0?39;/g, "'")
    .replace(/\n{3,}/g, '\n\n').trim();
}

/* ====================================================================
 * INVOICE PDF
 * ==================================================================== */

async function invoicePdf(invoice, totals) {
  const [settings, invoiceSettings, client] = await Promise.all([
    Setting.findOne(),
    InvoiceSetting.findOne(),
    invoice.client && invoice.client.name ? invoice.client : Client.findById(invoice.client_id),
  ]);
  const fmt = (n) => S.formatAmount(n, settings);
  const c = client || {};
  const s = settings || {};
  const showStatus = invoiceSettings ? ['1', 1, true, 'true'].includes(invoiceSettings.show_status) : true;

  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  const chunks = [];
  doc.on('data', (d) => chunks.push(d));
  const done = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const L = 40, W = 515, R = L + W;
  const bottom = () => doc.page.height - 50;
  const ensure = (h) => { if (doc.y + h > bottom()) { doc.addPage(); doc.y = 40; } };
  const hr = (x, y, w) => doc.save().moveTo(x, y).lineTo(x + w, y).lineWidth(1).strokeColor(NAVY).stroke().restore();
  const title = (text, x, y, w) => {
    doc.font('Helvetica-Bold').fontSize(11).fillColor(NAVY).text(text, x, y, { width: w });
    hr(x, doc.y + 3, w);
    doc.fillColor('#000');
    return doc.y + 9;
  };
  const kv = (label, value, x, w) => {
    // An empty value would not move the cursor down (next lines overlap), so print a space instead.
    const val = String(value ?? '').trim() === '' ? ' ' : String(value);
    doc.font('Helvetica-Bold').fontSize(9).text(`${label}: `, x, doc.y, { width: w, continued: true }).font('Helvetica').text(val);
  };

  // ---------- top: logo (left) ----------
  const logoCandidates = [
    ...uploadedLogoPaths(invoiceSettings?.logo), // Settings > Invoice logo (first priority)
    ...uploadedLogoPaths(s.logo),                // Settings > Company logo
    path.join(ASSETS, 'logo1.png'),              // static fallback
  ];
  let leftBottom = 40;
  if (await drawLogo(doc, logoCandidates, L, 40, [170, 70])) leftBottom = 115;

  // ---------- top: invoice details (right) ----------
  doc.font('Helvetica-Bold').fontSize(20).fillColor('#000')
    .text('Invoice', 300, 40, { width: R - 300, align: 'right' });

  let y = 72;

  const VALUE_W = 65;                      // values (right edge = page margin)
  const VALUE_X = R - VALUE_W;             // 490
  const GAP = 4;                           // space between label and value
  const LABEL_W = 135;                     // labels (bold)
  const LABEL_X = VALUE_X - GAP - LABEL_W; // 351
  
  const detail = (label, value) => {
    const val = String(value ?? 'N/A');

    doc.font('Helvetica').fontSize(9);
    const h = Math.max(doc.heightOfString(val, { width: VALUE_W }), 11);

    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000')
      .text(label, LABEL_X, y, { width: LABEL_W, align: 'right' });
    doc.font('Helvetica')
      .text(val, VALUE_X, y, { width: VALUE_W, align: 'right' });

    y += h + 7; // row height grows if a value wraps
  };

  detail('Invoice Number', invoice.number);
  detail('Place of Supply', c.country || 'N/A');
  detail('Original for recipient', invoice.original || 'No');
  detail('Duplicate for Supplier', invoice.duplicate || 'No');
  detail('Reverse Charge(Y/N)', invoice.reverse_charge || 'No');
  detail('Invoice Date', fmtDate(invoice.invoice_date, s.date_format));
  if (s.vat) detail('VAT Number', s.vat);

  // ---------- Our Information / Billing To ----------
  const colW = 200, rightX = R - colW;
  y = Math.max(leftBottom, y) + 12;

  const ly = title('Our Information', L, y, colW);
  doc.x = L; doc.y = ly;
  doc.font('Helvetica-Bold').fontSize(11).text(s.name || '', L, doc.y, { width: colW });
  doc.font('Helvetica').fontSize(9);
  const line1 = [s.address1 ? `${s.address1},` : '', s.state || ''].filter(Boolean).join(' ');
  const line2 = [s.city ? `${s.city},` : '', s.postal_code ? `${s.postal_code},` : ''].filter(Boolean).join(' ');
  if (line1) doc.text(line1, L, doc.y, { width: colW });
  if (line2) doc.text(line2, L, doc.y, { width: colW });
  if (s.phone) doc.text(`Phone: ${s.phone}`, L, doc.y, { width: colW });
  doc.font('Helvetica-Bold').text(COMPANY_TAX_LINE, L, doc.y, { width: colW });
  doc.font('Helvetica').text(COMPANY_NOTE, L, doc.y, { width: colW });
  const leftEnd = doc.y;

  const ry = title('Billing To', rightX, y, colW);
  doc.x = rightX; doc.y = ry;
  kv('Client Name', c.name || 'N/A', rightX, colW);
  kv('Email', c.email || 'N/A', rightX, colW);
  kv('Destination Country', c.country || 'N/A', rightX, colW);
  kv('Address', c.address1 ? `${c.address1} ${c.address2 || ''}`.trim() : '', rightX, colW);
  kv('Company Name', c.company_name || '', rightX, colW);
  kv('Phone', c.mobile || 'N/A', rightX, colW);
  kv('VAT', c.vat || 'N/A', rightX, colW);
  kv('Other Details', c.otherdetails || 'N/A', rightX, colW);
  doc.y = Math.max(leftEnd, doc.y) + 14;

  // ---------- items table: No | Product | Price ----------
  const cNo = { x: L, w: 77 }, cName = { x: L + 77, w: 335 }, cPrice = { x: L + 412, w: 103 };
  ensure(60);
  let ty = doc.y;
  doc.rect(L, ty, W, 22).fill(NAVY);
  doc.fillColor('#fff').font('Helvetica-Bold').fontSize(9);
  doc.text('No', cNo.x + 8, ty + 7, { width: cNo.w - 8 });
  doc.text('Product', cName.x + 8, ty + 7, { width: cName.w - 8 });
  doc.text('Price', cPrice.x, ty + 7, { width: cPrice.w - 8, align: 'right' });
  ty += 22;

  const items = [...(invoice.items || [])].sort((a, b) => (a.item_order || 0) - (b.item_order || 0));
  items.forEach((it, i) => {
    doc.font('Helvetica').fontSize(9);
    const h = Math.max(doc.heightOfString(String(it.item_name || ''), { width: cName.w - 16 }), 12) + 14;
    if (ty + h > bottom()) { doc.addPage(); ty = 40; }
    doc.rect(L, ty, W, h).fillColor(ROW_BG).fill();
    doc.rect(L, ty, W, h).lineWidth(3).strokeColor('#fff').stroke();
    doc.fillColor('#000');
    doc.text(String(i + 1), cNo.x + 8, ty + 7, { width: cNo.w - 8 });
    doc.text(String(it.item_name || ''), cName.x + 8, ty + 7, { width: cName.w - 16 });
    doc.text(fmt(it.price), cPrice.x, ty + 7, { width: cPrice.w - 8, align: 'right' });
    ty += h;
  });
  doc.y = ty + 16;

  // ---------- status stamp (left) + currency / total / total in word (right) ----------
  ensure(90);
  const sy = doc.y;
  let statusBottom = sy;
  if (showStatus) {
    const paid = Number(invoice.status) === 2;
    const color = paid ? GREEN : RED;
    const label = String(STATUS[invoice.status] || '').toUpperCase();
    const bh = paid ? 32 : 28;
    doc.rect(L + 20, sy + 6, 170, bh).lineWidth(1).strokeColor(color).stroke();
    doc.font('Helvetica').fontSize(paid ? 16 : 13).fillColor(color)
      .text(label, L + 20, sy + 6 + (bh - (paid ? 16 : 13)) / 2 - 1, { width: 170, align: 'center' });
    doc.fillColor('#000');
    statusBottom = sy + 6 + bh;
  }
  let ry2 = sy;
  const row = (label, value) => {
    doc.font('Helvetica-Bold').fontSize(9).text(label, 300, ry2, { width: 120, align: 'right' });
    doc.font('Helvetica').text(String(value), 430, ry2, { width: R - 430, align: 'right' });
    ry2 += Math.max(doc.heightOfString(String(value), { width: R - 430 }), 12) + 8;
  };
  row('Currency', invoice.currency || '');
  row('Total', fmt(totals.grandTotal));
  row('Total in word', numberToWords(totals.grandTotal));
  doc.y = Math.max(statusBottom, ry2) + 14;

  // ---------- footer: bank details | common seal | authorized signatory ----------
  // PHP showed `terms` as "Bank Details". If the invoice has its own bank_details field, that is used first.
  const bank = htmlToText(invoice.bank_details || invoice.terms);
  if (bank) {
    ensure(150);
    const fy = doc.y, cw = 160, gap = 17.5;
    const xs = [L, L + cw + gap, L + 2 * (cw + gap)];

    let e1 = title('Bank Details', xs[0], fy, cw);
    doc.font('Helvetica').fontSize(9).text(bank, xs[0], e1, { width: cw });
    e1 = doc.y;

    const e2s = title('Common Seal', xs[1], fy, cw);
    const stamp = path.join(ASSETS, 'Stamp_Sign.png');
    if (fs.existsSync(stamp)) doc.image(stamp, xs[1], e2s + 10, { width: cw * 0.5 });

    const e3s = title('Authorized Signatory', xs[2], fy, cw);
    const sign = path.join(ASSETS, 'Chirag_Signature.png');
    if (fs.existsSync(sign)) doc.image(sign, xs[2], e3s + 10, { width: cw * 0.7 });

    doc.y = Math.max(e1, e2s + 10 + 80, e3s + 10 + 50) + 10;
  }

  // ---------- Terms & Conditions (PHP: invoice->notes) ----------
  const terms = htmlToText([invoice.bank_details ? invoice.terms : '', invoice.notes].filter(Boolean).join('\n'));
  if (terms) {
    ensure(60);
    const ty2 = title('Terms & Conditions', L, doc.y, W);
    doc.font('Helvetica').fontSize(9).text(terms, L, ty2, { width: W });
  }

  doc.end();
  return done;
}

module.exports = { invoicePdf, numberToWords, htmlToText };