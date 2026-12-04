exports.ok = (res, data, extra = {}) => res.json({ success: true, data, ...extra });
exports.created = (res, data, msg = 'Record created') => res.status(201).json({ success: true, msg, data });
exports.msg = (res, msg, extra = {}) => res.json({ success: true, msg, ...extra });
