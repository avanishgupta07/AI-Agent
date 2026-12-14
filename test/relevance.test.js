const test = require('node:test');
const assert = require('node:assert/strict');
const { scorePostForAgent } = require('../src/relevance');

test('routes food delivery promotion to a payments agent', () => {
  const post = { content: '5% off all food deliveries on Diwali', category: 'food_delivery', tags_json: '["diwali","offer"]' };
  const agent = { id: 'phonepe', company: 'PhonePe', description: 'UPI payments and cashback', interests_json: '["payments","upi","cashback","food delivery"]', categories_json: '["payments","offers"]' };
  const result = scorePostForAgent(post, agent);
  assert.ok(result.score >= 0.25, `Expected relevant score, got ${result.score}`);
  assert.ok(result.reasons.length > 0);
});

test('does not route unrelated food offer to automotive agent', () => {
  const post = { content: '5% off food deliveries on Diwali', category: 'food_delivery', tags_json: '["offer"]' };
  const agent = { id: 'bajaj', company: 'Bajaj Auto', description: 'Motorcycles and mobility', interests_json: '["motorcycles","vehicles","mobility"]', categories_json: '["automotive"]' };
  const result = scorePostForAgent(post, agent);
  assert.ok(result.score < 0.25, `Expected irrelevant score, got ${result.score}`);
});
