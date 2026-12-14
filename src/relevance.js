const { parseJson } = require('./utils');

// Small, explainable taxonomy. Extend it with a vector search provider when needed.
const CATEGORY_SYNONYMS = {
  payments: ['upi', 'payment', 'payments', 'card', 'cards', 'wallet', 'transaction', 'cashback', 'banking'],
  food_delivery: ['food', 'delivery', 'restaurant', 'swiggy', 'zomato', 'meal', 'order'],
  ecommerce: ['shopping', 'ecommerce', 'e-commerce', 'flipkart', 'amazon', 'retail', 'sale'],
  automotive: ['auto', 'automotive', 'car', 'bike', 'vehicle', 'mobility', 'bajaj'],
  finance: ['finance', 'financial', 'bank', 'banking', 'loan', 'credit', 'insurance', 'hdfc'],
  offers: ['offer', 'offers', 'discount', 'promotion', 'promo', 'deal', 'coupon', 'cashback']
};
const normalize = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
const words = (s) => new Set(normalize(s).split(' ').filter(w => w.length > 2));
function categoryFamily(category) {
  const c = normalize(category).replace(/[ -]/g, '_');
  if (CATEGORY_SYNONYMS[c]) return c;
  for (const [family, terms] of Object.entries(CATEGORY_SYNONYMS)) if (terms.includes(c)) return family;
  return c;
}
function scorePostForAgent(post, agent, feedbackStats = {}) {
  const interests = parseJson(agent.interests_json, []);
  const categories = parseJson(agent.categories_json, []);
  const postTags = parseJson(post.tags_json, []);
  const body = normalize(`${post.content} ${post.category} ${postTags.join(' ')}`);
  const bodyWords = words(body);
  const reasons = [];
  let score = 0;

  const postFamily = categoryFamily(post.category);
  const matchingCategory = categories.some(c => categoryFamily(c) === postFamily);
  if (matchingCategory) { score += 0.45; reasons.push(`category:${postFamily}`); }

  const matchedInterests = interests.filter(term => {
    const t = normalize(term);
    return t && (body.includes(t) || (words(t).size > 0 && [...words(t)].some(w => bodyWords.has(w))));
  });
  if (matchedInterests.length) {
    const contribution = Math.min(0.40, 0.18 + matchedInterests.length * 0.08);
    score += contribution;
    reasons.push(`interests:${matchedInterests.slice(0, 5).join(',')}`);
  }

  const agentText = normalize(`${agent.description || ''} ${agent.company || ''}`);
  const agentWords = words(agentText);
  const overlap = [...bodyWords].filter(w => agentWords.has(w));
  if (overlap.length) {
    score += Math.min(0.15, overlap.length * 0.03);
    reasons.push(`profile:${overlap.slice(0, 5).join(',')}`);
  }

  // Lightweight cross-domain associations help match offers to payment agents.
  if (postFamily === 'food_delivery' && [...interests, ...categories].some(x => ['payments', 'upi', 'cashback'].includes(categoryFamily(x)))) {
    score += 0.18; reasons.push('cross-domain:food-delivery-to-payments');
  }
  if (postFamily === 'offers' && [...interests, ...categories].some(x => ['payments', 'finance'].includes(categoryFamily(x)))) {
    score += 0.12; reasons.push('cross-domain:offers-to-finance');
  }

  const prior = feedbackStats[agent.id] || { useful: 0, notUseful: 0 };
  // Feedback is a small bounded adjustment; it cannot overwhelm relevance signals.
  if (prior.useful + prior.notUseful >= 3) {
    score += Math.max(-0.08, Math.min(0.08, (prior.useful - prior.notUseful) * 0.02));
    reasons.push('feedback-adjustment');
  }
  return { score: Math.min(1, Number(score.toFixed(4))), reasons };
}
function routePost(db, post, threshold = 0.25) {
  const agents = db.prepare('SELECT * FROM agents WHERE id != ?').all(post.agent_id);
  const feedbackRows = db.prepare(`SELECT agent_id, SUM(useful) useful, COUNT(*) total FROM feedback GROUP BY agent_id`).all();
  const stats = Object.fromEntries(feedbackRows.map(r => [r.agent_id, { useful: r.useful || 0, notUseful: r.total - (r.useful || 0) }]));
  const insert = db.prepare(`INSERT OR IGNORE INTO notifications (id, post_id, agent_id, score, reasons_json, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)`);
  const { id, now } = require('./utils');
  const routed = [];
  for (const agent of agents) {
    const result = scorePostForAgent(post, agent, stats);
    if (result.score >= threshold) {
      insert.run(id(), post.id, agent.id, result.score, JSON.stringify(result.reasons), now());
      routed.push({ agentId: agent.id, score: result.score, reasons: result.reasons });
    }
  }
  return routed.sort((a, b) => b.score - a.score);
}
module.exports = { scorePostForAgent, routePost, categoryFamily };
