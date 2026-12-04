const nodemailer = require('nodemailer');
const cfg = require('../config/env');
const { EmailSetting, Setting, Template } = require('../models');
const { formatAmount } = require('./settings');

// Replaces {invoice_number} {client_name} ... exactly like helpers.php parse_template()
function parseTemplate(ctx, body = '') {
  const map = {
    invoice_number: ctx.invoice?.number,
    invoice_amount: ctx.invoice ? `${ctx.invoice.currency_symbol || ctx.invoice.currency || ''}${ctx.invoice.totals ? formatAmount(ctx.invoice.totals.grandTotal, ctx.settings) : ''}` : '',
    client_name: ctx.client?.name,
    client_email: ctx.client?.email,
    client_number: ctx.client?.client_no,
    company_name: ctx.settings?.name,
    company_email: ctx.settings?.email,
    company_website: ctx.settings?.website,
    contact_person: ctx.settings?.contact,
    username: ctx.user?.username,
    password: ctx.user?.password,
    login_link: ctx.user?.login_link,
  };
  return body.replace(/\{(.*?)\}/g, (_, v) => map[v.trim()] ?? '');
}
// Only set SMTP_TLS_REJECT_UNAUTHORIZED=false for local testing (antivirus/proxy/self-signed cert)
function tlsOptions() {
  const tls = {};
  if (process.env.SMTP_TLS_REJECT_UNAUTHORIZED === 'false') tls.rejectUnauthorized = false;
  if (process.env.SMTP_CA_FILE) tls.ca = require('fs').readFileSync(process.env.SMTP_CA_FILE);
  return Object.keys(tls).length ? tls : undefined;
}
async function getTransport() {
  const db = await EmailSetting.findOne();
  if (db && db.protocol === 'smtp' && db.smtp_host) {
    return {
      transport: nodemailer.createTransport({
        host: db.smtp_host,
        port: Number(db.smtp_port) || 587,
        secure: Number(db.smtp_port) === 465,
        auth: db.smtp_username ? { user: db.smtp_username, pass: db.smtp_password } : undefined,
        tls: tlsOptions(),

      }),
      from: { address: db.from_email, name: db.from_name },
    };
  }
  if (cfg.smtp.host) {
    return {
      transport: nodemailer.createTransport({
        host: cfg.smtp.host, port: cfg.smtp.port, secure: cfg.smtp.port === 465,
        auth: cfg.smtp.user ? { user: cfg.smtp.user, pass: cfg.smtp.pass } : undefined,
        tls: tlsOptions(),
      }),
      from: { address: cfg.smtp.fromEmail, name: cfg.smtp.fromName },
    };
  }
  return null;
}

function layout(title, body, logoText) {
  return `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;border:1px solid #eee;padding:24px">
  <h2 style="margin-top:0">${logoText || ''}</h2><h3>${title || ''}</h3><div>${body}</div></div>`;
}

async function sendMail({ to, toName, subject, html, attachments }) {
  const t = await getTransport();
  if (!t) { const e = new Error('Email settings are not configured'); e.status = 400; throw e; }
  return t.transport.sendMail({
    from: t.from.name ? `"${t.from.name}" <${t.from.address}>` : t.from.address,
    to: toName ? `"${toName}" <${to}>` : to,
    subject, html, attachments,
  });
}

// Sends an invoice/estimate email using the DB template named "invoice" / "estimate"
async function sendDocumentEmail({ kind, doc, client, pdfBuffer, filename }) {
  const settings = await Setting.findOne();
  const tpl = await Template.findOne({ name: kind });
  const fallback = kind === 'invoice' ? 'Your invoice has been generated' : 'Your estimate has been generated';
  const ctx = { settings, client, invoice: kind === 'invoice' ? doc : undefined };
  const body = tpl ? parseTemplate(ctx, tpl.body) : fallback;
  const subject = tpl?.subject || fallback;
  return sendMail({
    to: client.email, toName: client.name, subject,
    html: layout(subject, body, settings?.name),
    attachments: pdfBuffer ? [{ filename, content: pdfBuffer }] : [],
  });
}

module.exports = { parseTemplate, sendMail, sendDocumentEmail, layout, getTransport };