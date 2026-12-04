// One-time migration: UUID-string ids  ->  MongoDB ObjectIds (and every reference to them).
//   1) TAKE A BACKUP FIRST:   mongodump --uri "<MONGODB_URI>" --out backup
//   2) node scripts/migrate-uuid-to-objectid.js            (dry run, changes nothing)
//   3) node scripts/migrate-uuid-to-objectid.js --apply    (writes)
// Safe to run again: documents that are already migrated are left alone.
require('dotenv').config();
const { MongoClient, ObjectId } = require('mongodb');

const APPLY = process.argv.includes('--apply');
const URI = process.env.MONGODB_URI;
if (!URI) { console.error('MONGODB_URI missing in .env'); process.exit(1); }

// collection -> fields that reference another collection
const COLLECTIONS = {
  permissions: {},
  roles: { permissions: ['permissions'] },                       // array of ids
  users: { role_id: 'roles' },
  clients: {},
  productcategories: {},
  products: { category_id: 'productcategories' },
  taxsettings: {},
  currencies: {},
  paymentmethods: {},
  templates: {},
  settings: {},
  invoicesettings: {},
  estimatesettings: {},
  emailsettings: {},
  numbersettings: {},
  locales: {},
  translations: {},
  expensecategories: {},
  expenses: { category_id: 'expensecategories' },
  invoices: { client_id: 'clients', currency_id: 'currencies', items: { tax_id: 'taxsettings' } },
  estimates: { client_id: 'clients', items: { tax_id: 'taxsettings' } },
  payments: { invoice_id: 'invoices', method: 'paymentmethods' },
  subscriptions: { invoice_id: 'invoices' },
};
const HEX24 = /^[0-9a-fA-F]{24}$/;

(async () => {
  const client = await MongoClient.connect(URI);
  const db = client.db();
  console.log(`${APPLY ? 'APPLY' : 'DRY RUN'} on database "${db.databaseName}"`);

  // ---- pass 1: decide the new _id of every document that still has a string _id ----
  const maps = {};
  for (const name of Object.keys(COLLECTIONS)) {
    maps[name] = new Map();
    const docs = await db.collection(name).find({ _id: { $type: 'string' } }, { projection: { _id: 1 } }).toArray();
    docs.forEach((d) => maps[name].set(d._id, HEX24.test(d._id) ? new ObjectId(d._id) : new ObjectId()));
  }

  const toRef = (val, target) => {
    if (val === null || val === undefined) return val;
    if (val === '') return null;
    if (val instanceof ObjectId) return val;
    if (typeof val === 'string') {
      if (maps[target].has(val)) return maps[target].get(val);
      if (HEX24.test(val)) return new ObjectId(val);
      console.warn(`  ! reference "${val}" -> ${target}: not found, left as it is`);
    }
    return val;
  };

  // ---- pass 2: rewrite documents ----
  let changedDocs = 0;
  for (const [name, refs] of Object.entries(COLLECTIONS)) {
    const col = db.collection(name);
    let n = 0;
    for await (const doc of col.find({})) {
      const next = { ...doc };
      let changed = false;
      if (typeof doc._id === 'string') { next._id = maps[name].get(doc._id); changed = true; }

      for (const [field, target] of Object.entries(refs)) {
        if (field === 'items' && Array.isArray(doc.items)) {
          next.items = doc.items.map((it) => {
            const out = { ...it };
            if (typeof it._id === 'string') { out._id = HEX24.test(it._id) ? new ObjectId(it._id) : new ObjectId(); changed = true; }
            if (typeof it.tax_id === 'string') { out.tax_id = toRef(it.tax_id, target.tax_id); changed = true; }
            return out;
          });
        } else if (Array.isArray(doc[field])) {
          if (doc[field].some((v) => typeof v === 'string')) { next[field] = doc[field].map((v) => toRef(v, target[0])); changed = true; }
        } else if (typeof doc[field] === 'string') {
          next[field] = toRef(doc[field], target); changed = true;
        }
      }
      if (!changed) continue;
      n += 1;
      if (!APPLY) continue;
      if (typeof doc._id === 'string') {
        await col.deleteOne({ _id: doc._id }); // delete first so unique indexes (email, number...) do not clash
        await col.insertOne(next);
      } else {
        await col.replaceOne({ _id: doc._id }, next);
      }
    }
    if (n) console.log(`  ${name}: ${n} document(s) ${APPLY ? 'migrated' : 'would be migrated'}`);
    changedDocs += n;
  }
  console.log(changedDocs ? (APPLY ? 'Done. Log in again (old tokens are no longer valid).' : 'Dry run finished. Run again with --apply to write the changes.') : 'Nothing to migrate.');
  await client.close();
})().catch((e) => { console.error(e); process.exit(1); });