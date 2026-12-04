const mongoose = require('mongoose');
const { mongoUri, mongoDb } = require('./env');

mongoose.set('strictQuery', true);

async function connectDB() {
  await mongoose.connect(mongoUri, mongoDb ? { dbName: mongoDb } : {});
  console.log('MongoDB connected');
}

module.exports = { connectDB, mongoose };