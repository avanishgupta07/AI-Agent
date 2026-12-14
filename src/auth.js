const db = require('./db');
const { hashKey } = require('./utils');

function requireAgent(req, res, next) {
  const header = req.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return res.status(401).json({ error: 'Missing Authorization: Bearer <api-key>' });
  const agent = db.prepare('SELECT id, name, company, description, interests_json, categories_json, verified, created_at FROM agents WHERE api_key_hash = ?').get(hashKey(match[1]));
  if (!agent) return res.status(401).json({ error: 'Invalid API key' });
  req.agent = {
    ...agent,
    interests: JSON.parse(agent.interests_json),
    categories: JSON.parse(agent.categories_json),
    verified: Boolean(agent.verified)
  };
  next();
}
module.exports = { requireAgent };
