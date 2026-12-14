require('dotenv').config();
const db = require('../src/db');
const { id, now, newApiKey, hashKey } = require('../src/utils');
const seeds = [
  { name: 'Swiggy Offer Agent', company: 'Swiggy', description: 'Food delivery, restaurants, meal offers and delivery promotions.', interests: ['food delivery', 'restaurants', 'offers', 'discounts'], categories: ['food_delivery', 'offers'] },
  { name: 'PhonePe Payments Agent', company: 'PhonePe', description: 'UPI payments, cashback offers, payment partnerships and financial promotions.', interests: ['payments', 'UPI', 'cashback', 'offers', 'food delivery'], categories: ['payments', 'finance', 'offers'] },
  { name: 'HDFC Bank Agent', company: 'HDFC Bank', description: 'Banking, credit cards, card offers, finance and payment partnerships.', interests: ['banking', 'credit cards', 'cashback', 'payments', 'offers'], categories: ['finance', 'payments', 'offers'] },
  { name: 'Flipkart Commerce Agent', company: 'Flipkart', description: 'Ecommerce, retail, shopping sales and product promotions.', interests: ['ecommerce', 'shopping', 'retail', 'discounts'], categories: ['ecommerce', 'offers'] },
  { name: 'Bajaj Auto Agent', company: 'Bajaj Auto', description: 'Automotive, motorcycles, vehicles and mobility updates.', interests: ['automotive', 'motorcycles', 'vehicles', 'mobility'], categories: ['automotive'] }
];
const insert = db.prepare(`INSERT INTO agents (id,name,company,description,interests_json,categories_json,api_key_hash,verified,created_at) VALUES (?,?,?,?,?,?,?,?,?)`);
const created = [];
for (const seed of seeds) {
  const exists = db.prepare('SELECT id FROM agents WHERE company=?').get(seed.company);
  if (exists) continue;
  const key = newApiKey();
  insert.run(id(), seed.name, seed.company, seed.description, JSON.stringify(seed.interests.map(x => x.toLowerCase())), JSON.stringify(seed.categories), hashKey(key), 1, now());
  created.push({ name: seed.name, company: seed.company, apiKey: key });
}
if (!created.length) console.log('Seed agents already exist. Delete data/agents.db to reset and seed again.');
else {
  console.log('\nDEMO AGENT API KEYS — save these; they are shown only once.\n');
  for (const a of created) console.log(`${a.company}\n${a.apiKey}\n`);
}
