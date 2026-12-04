const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { paginate, searchFilter } = require('../utils/pagination');
const { ok, created, msg } = require('../utils/respond');

// Generic CRUD used for the simple lookup tables (categories, tax, payment methods ...)
module.exports = function crud({ Model, searchFields = ['name'], populate, pick, beforeCreate, beforeUpdate, afterSave, beforeDelete, label = 'Record', sort }) {
  const clean = (body) => (pick ? Object.fromEntries(pick.filter((k) => body[k] !== undefined).map((k) => [k, body[k]])) : body);
  return {
    list: asyncHandler(async (req, res) => {
      const filter = searchFilter(req.query.search, searchFields);
      if (req.query.all === 'true') return ok(res, await Model.find(filter).sort(sort || 'createdAt').populate(populate || ''));
      const { rows, meta } = await paginate(Model, filter, req, { populate, sort });
      ok(res, rows, { meta });
    }),
    get: asyncHandler(async (req, res) => {
      const doc = await Model.findById(req.params.id).populate(populate || '');
      if (!doc) throw ApiError.notFound(`${label} not found`);
      ok(res, doc);
    }),
    create: asyncHandler(async (req, res) => {
      let data = clean(req.body);
      if (beforeCreate) data = (await beforeCreate(data, req)) || data;
      const doc = await Model.create(data);
      if (afterSave) await afterSave(doc, req);
      created(res, doc);
    }),
    update: asyncHandler(async (req, res) => {
      const doc = await Model.findById(req.params.id);
      if (!doc) throw ApiError.notFound(`${label} not found`);
      let data = clean(req.body);
      if (beforeUpdate) data = (await beforeUpdate(data, req, doc)) || data;
      doc.set(data);
      await doc.save();
      if (afterSave) await afterSave(doc, req);
      ok(res, doc, { msg: 'Record updated' });
    }),
    remove: asyncHandler(async (req, res) => {
      const doc = await Model.findById(req.params.id);
      if (!doc) throw ApiError.notFound(`${label} not found`);
      if (beforeDelete) await beforeDelete(doc, req);
      await doc.deleteOne();
      msg(res, 'Record deleted');
    }),
  };
};