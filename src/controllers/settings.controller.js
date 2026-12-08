const crud = require('./_crud');
const ApiError = require('../utils/ApiError');
const fail = require('../utils/fail');
const { ok } = require('../utils/respond');
const M = require('../models');
const S = require('../services/settings');
const { removeFile } = require('../middleware/upload');
const { normalizeDateFormat, fmtDate, DATE_FORMATS } = require('../utils/dates');

const MASK = '********';
const SAMPLE = new Date(Date.UTC(2026, 2, 3)); // 3 March 2026
const TEMPLATES = ['invoice', 'estimate'];

/* ====================================================================
 * HELPERS
 * ==================================================================== */

/** Wraps an async hook / function in try/catch (used for the crud() hooks below). */
function guard(fn, message) {
  return async (...args) => {
    try {
      return await fn(...args);
    } catch (err) {
      throw fail(err, message);
    }
  };
}

/** Date format dropdown: value (saved) + example (shown to the user). */
function dateFormatOptions() {
  try {
    return DATE_FORMATS.map((f) => ({ value: f, example: fmtDate(SAMPLE, f) }));
  } catch (err) {
    throw fail(err, 'Could not build date format options');
  }
}

/**
 * Reads / writes the single settings document behind each Settings tab.
 *   fields     -> plain body fields that may be saved
 *   fileFields -> multipart file field -> upload folder
 *   prepare    -> optional hook (data, existingDoc) to tidy / validate the data before it is saved
 *   present    -> optional hook to shape the document before it is sent
 */
function singleton(Model, fields, { fileFields = {}, prepare, present = (d) => d } = {}) {
  return {
    get: async (req, res, next) => {
      try {
        const doc = (await Model.findOne()) || new Model();
        return ok(res, present(doc));
      } catch (err) {
        return next(fail(err, 'Could not load settings'));
      }
    },

    save: async (req, res, next) => {
      try {
        const existing = await Model.findOne();

        let data = Object.fromEntries(fields.filter((k) => req.body[k] !== undefined).map((k) => [k, req.body[k]]));
        if (prepare) data = prepare(data, existing) || data;

        for (const [field, folder] of Object.entries(fileFields)) {
          const file = req.files?.[field]?.[0];
          if (file) {
            if (existing) removeFile(folder, existing[field]);
            data[field] = file.filename;
          }
        }

        return ok(res, present(await S.upsertSingleton(Model, data)), { msg: 'Settings updated' });
      } catch (err) {
        return next(fail(err, 'Could not save settings'));
      }
    },
  };
}

/* ====================================================================
 * SETTINGS > COMPANY
 * ==================================================================== */

exports.company = singleton(
  M.Setting,
  ['name', 'contact', 'email', 'phone', 'address1', 'address2', 'city', 'state', 'postal_code', 'country', 'vat', 'gst_number', 'tan_number', 'website', 'date_format', 'thousand_separator', 'decimal_separator', 'decimals'],
  {
    fileFields: { logo: 'logos', favicon: 'logos' },

    prepare: (d, existing) => {
      if (d.gst_number !== undefined) d.gst_number = String(d.gst_number).trim().toUpperCase();
      if (d.tan_number !== undefined) d.tan_number = String(d.tan_number).trim().toUpperCase();
      if (!d.date_format) delete d.date_format; // blank keeps the old value
      else d.date_format = normalizeDateFormat(d.date_format);

      const ALLOWED = [',', '.'];
      if (d.thousand_separator === '') delete d.thousand_separator;
      if (d.decimal_separator === '') delete d.decimal_separator;
      if (d.thousand_separator !== undefined && !ALLOWED.includes(d.thousand_separator)) {
        throw ApiError.badRequest('Thousand separator must be "," or "."');
      }
      if (d.decimal_separator !== undefined && !ALLOWED.includes(d.decimal_separator)) {
        throw ApiError.badRequest('Decimal separator must be "," or "."');
      }

      // Only thousand sent -> decimal becomes the opposite ("1,000" uses a dot for decimals and vice versa)
      if (d.thousand_separator !== undefined && d.decimal_separator === undefined) {
        d.decimal_separator = d.thousand_separator === '.' ? ',' : '.';
      }

      const thousand = d.thousand_separator ?? existing?.thousand_separator ?? ',';
      const decimal = d.decimal_separator ?? existing?.decimal_separator ?? '.';
      if (thousand === decimal) throw ApiError.badRequest('Thousand separator and decimal separator cannot be the same');

      return d;
    },

    present: (d) => {
      const o = d.toJSON();
      o.date_format = normalizeDateFormat(o.date_format);
      o.date_format_options = dateFormatOptions();
      return o;
    },
  }
);

/* ====================================================================
 * SETTINGS > INVOICE
 * ==================================================================== */

exports.invoice = singleton(M.InvoiceSetting, ['start_number', 'terms', 'due_days', 'show_status'], {
  fileFields: { logo: 'logos' },
  prepare: (d) => {
    if (d.show_status !== undefined) d.show_status = [true, 1, '1', 'true'].includes(d.show_status) ? '1' : '0';
    return d;
  },
});

/* ====================================================================
 * SETTINGS > NUMBERING
 * ==================================================================== */

exports.number = singleton(M.NumberSetting, ['client_number', 'invoice_number', 'estimate_number']);

/* ====================================================================
 * SETTINGS > EMAIL
 * ==================================================================== */

const SECRETS = ['smtp_password', 'mailgun_secret', 'mandrill_secret'];

exports.email = singleton(
  M.EmailSetting,
  ['protocol', 'smtp_host', 'smtp_username', 'smtp_password', 'smtp_port', 'mailgun_domain', 'mailgun_secret', 'mandrill_secret', 'from_name', 'from_email'],
  {
    // A stored secret is never sent back; posting the placeholder back keeps the stored value.
    prepare: (d) => {
      SECRETS.forEach((k) => {
        if (d[k] === MASK) delete d[k];
      });
      if (d.smtp_port !== undefined) d.smtp_port = String(d.smtp_port);
      return d;
    },
    present: (d) => {
      const o = d.toJSON();
      SECRETS.forEach((k) => {
        if (o[k]) o[k] = MASK;
      });
      return o;
    },
  }
);

/* ====================================================================
 * SETTINGS > TAX      list: ?page&limit&search (or ?all=true for dropdowns)
 * ==================================================================== */

exports.tax = crud({
  Model: M.TaxSetting,
  pick: ['name', 'value', 'selected'],
  label: 'Tax',

  beforeCreate: guard(async (d) => {
    if (d.selected) await M.TaxSetting.updateMany({}, { selected: false });
  }, 'Could not prepare tax'),

  beforeUpdate: guard(async (d, req, doc) => {
    if (d.selected) await M.TaxSetting.updateMany({ _id: { $ne: doc._id } }, { selected: false });
  }, 'Could not update tax'),

  beforeDelete: guard(async (doc) => {
    if (await M.Invoice.exists({ 'items.tax_id': doc._id })) throw ApiError.conflict('This tax is used by invoices');
  }, 'Could not delete tax'),
});

/* ====================================================================
 * SETTINGS > CURRENCY
 * ==================================================================== */

exports.currency = crud({
  Model: M.Currency,
  searchFields: ['name', 'code', 'symbol'],
  pick: ['name', 'code', 'symbol', 'exchange_rate', 'active', 'default_currency'],
  label: 'Currency',

  beforeCreate: guard(async (d) => {
    if (await M.Currency.exists({ code: String(d.code).toUpperCase() })) {
      throw ApiError.conflict('A currency with this code already exists');
    }
    if (d.default_currency) {
      await M.Currency.updateMany({}, { default_currency: false });
      d.active = true;
    }
  }, 'Could not prepare currency'),

  beforeUpdate: guard(async (d, req, doc) => {
    if (d.code && (await M.Currency.exists({ code: String(d.code).toUpperCase(), _id: { $ne: doc._id } }))) {
      throw ApiError.conflict('A currency with this code already exists');
    }
    if (d.default_currency) {
      await M.Currency.updateMany({ _id: { $ne: doc._id } }, { default_currency: false });
      d.active = true;
    }
    if (d.default_currency === false && doc.default_currency) {
      throw ApiError.conflict('Make another currency the default instead');
    }
  }, 'Could not update currency'),

  beforeDelete: guard(async (doc) => {
    if (doc.default_currency) throw ApiError.conflict('The default currency cannot be deleted');
    if (await M.Invoice.exists({ $or: [{ currency_id: doc._id }, { currency: doc.code }] })) {
      throw ApiError.conflict('This currency is used by invoices');
    }
  }, 'Could not delete currency'),
});

/* ====================================================================
 * SETTINGS > TEMPLATES   (name = invoice | estimate)
 * ==================================================================== */

exports.templates = {
  list: async (req, res, next) => {
    try {
      return ok(res, await M.Template.find().sort('name'));
    } catch (err) {
      return next(fail(err, 'Could not load templates'));
    }
  },

  get: async (req, res, next) => {
    try {
      const name = String(req.params.name).toLowerCase();
      if (!TEMPLATES.includes(name)) throw ApiError.notFound('Template not found');
      return ok(res, (await M.Template.findOne({ name })) || { name, subject: '', body: '' });
    } catch (err) {
      return next(fail(err, 'Could not load template'));
    }
  },

  save: async (req, res, next) => {
    try {
      const name = String(req.params.name).toLowerCase();
      if (!TEMPLATES.includes(name)) throw ApiError.notFound('Template not found');

      const patch = {};
      ['subject', 'body'].forEach((k) => {
        if (req.body[k] !== undefined) patch[k] = req.body[k] || '';
      });

      const saved = await M.Template.findOneAndUpdate(
        { name },
        { $set: patch, $setOnInsert: { name } },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      );
      return ok(res, saved, { msg: 'Template saved' });
    } catch (err) {
      return next(fail(err, 'Could not save template'));
    }
  },
};

/* ====================================================================
 * HEADER LANGUAGE DROPDOWN
 * ==================================================================== */

exports.locales = async (req, res, next) => {
  try {
    return ok(res, await M.Locale.find({ status: 1 }).sort('createdAt'));
  } catch (err) {
    return next(fail(err, 'Could not load languages'));
  }
};