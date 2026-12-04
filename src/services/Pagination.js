// Builds list responses: ?page=1&limit=10&search=abc&sort=-createdAt
// meta also carries `from` / `to` for the "Showing 1 to 10 of 25 entries" text of the tables.
async function paginate(Model, filter = {}, req, opts = {}) {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 200);
  const wanted = String(req.query.sort || '');
  const sort = /^-?[A-Za-z_][A-Za-z0-9_.]*$/.test(wanted) ? wanted : opts.sort || 'createdAt';

  let q = Model.find(filter).sort(sort).skip((page - 1) * limit).limit(limit);
  if (opts.populate) q = q.populate(opts.populate);
  if (opts.select) q = q.select(opts.select);
  const [rows, total] = await Promise.all([q, Model.countDocuments(filter)]);
  const from = total ? (page - 1) * limit + 1 : 0;
  const to = Math.min(page * limit, total);
  return { rows, meta: { page, limit, total, pages: Math.ceil(total / limit) || 1, from, to, page_sizes: [10, 25, 50, 100] } };
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function searchFilter(term, fields) {
  if (!term || !fields || !fields.length) return {};
  const rx = new RegExp(escapeRegex(term), 'i');
  return { $or: fields.map((f) => ({ [f]: rx })) };
}

module.exports = { paginate, searchFilter, escapeRegex };