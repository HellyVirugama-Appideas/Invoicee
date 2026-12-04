const ApiError = require('../utils/ApiError');

// validate(joiSchema, 'body' | 'query' | 'params')
module.exports = (schema, source = 'body') => (req, res, next) => {
  const { value, error } = schema.validate(req[source], { abortEarly: false, stripUnknown: true, convert: true });
  if (error) {
    const details = {};
    error.details.forEach((d) => { details[d.path.join('.')] = d.message.replace(/"/g, ''); });
    return next(new ApiError(422, 'Validation failed', details));
  }
  req[source] = value;
  next();
};