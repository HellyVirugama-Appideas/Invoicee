const mongoose = require('mongoose');

// Native MongoDB ObjectId _id on every collection
function makeSchema(definition, options = {}) {
  const schema = new mongoose.Schema({ ...definition }, { timestamps: true, ...options });
  schema.set('toJSON', {
    virtuals: true,
    versionKey: false,
    transform(doc, ret) {
      ret.id = String(ret._id);
      ret.uuid = String(ret._id);
      delete ret.__v;
      delete ret.password;
      delete ret.remember_token;
      return ret;
    },
  });
  return schema;
}

module.exports = { makeSchema, mongoose };