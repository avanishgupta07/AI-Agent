const crypto = require('node:crypto');
const { randomUUID } = require('node:crypto');

const now = () => new Date().toISOString();
const id = () => randomUUID();
const newApiKey = () => `agn_${crypto.randomBytes(32).toString('hex')}`;
const hashKey = (key) => crypto.createHash('sha256').update(key).digest('hex');
const parseJson = (value, fallback = []) => {
  try { return JSON.parse(value); } catch { return fallback; }
};
const cleanStringArray = (value) => Array.isArray(value)
  ? [...new Set(value.map(v => String(v).trim().toLowerCase()).filter(Boolean))].slice(0, 40)
  : [];
module.exports = { now, id, newApiKey, hashKey, parseJson, cleanStringArray };
