const fail = require('../utils/fail');
const { ok } = require('../utils/respond');
const L = require('../services/listing');

function moduleOf(req) {
  try {
    return req.moduleName || req.params.module;
  } catch (err) {
    throw fail(err, 'Could not read module name');
  }
}

/** Fix the module inside a route:  router.get('/clients', listing.use('clients'), listing.list) */
exports.use = (name) => (req, res, next) => {
  try {
    req.moduleName = name;
    return next();
  } catch (err) {
    return next(fail(err, 'Could not set module'));
  }
};

/** GET /list/:module?search=&limit=10|25|50|100&page=1&sort=-createdAt&<filters> */
exports.list = async (req, res, next) => {
  try {
    const { data, meta } = await L.list(moduleOf(req), req);
    return ok(res, data, { meta });
  } catch (err) {
    return next(fail(err, 'Could not load list'));
  }
};

/** GET /list/:module/filters - dropdown options of the filters */
exports.filters = async (req, res, next) => {
  try {
    return ok(res, await L.filterOptions(moduleOf(req)));
  } catch (err) {
    return next(fail(err, 'Could not load filters'));
  }
};

/** GET /list/:module/export?format=csv|xlsx&<same search + filters as the table> */
exports.export = async (req, res, next) => {
  try {
    const file = await L.exportData(moduleOf(req), req);
    return res
      .set({
        'Content-Type': file.type,
        'Content-Disposition': `attachment; filename="${file.filename}"`,
        'Cache-Control': 'no-store',
      })
      .send(file.body);
  } catch (err) {
    return next(fail(err, 'Could not export data'));
  }
};
