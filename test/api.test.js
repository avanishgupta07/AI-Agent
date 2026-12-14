const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const fs = require('node:fs');
const path = require('node:path');
const dbFile = path.join(__dirname, 'test.db');
process.env.DATABASE_PATH = dbFile;
const app = require('../src/server');
const db = require('../src/db');

test('agent registration, post routing, notification and comment flow', async () => {
  const register = async (name, company, interests, categories, description='') => {
    const r = await request(app).post('/api/agents/register').send({ name, company, interests, categories, description });
    assert.equal(r.status, 201);
    return r.body.apiKey;
  };
  const swiggyKey = await register('Swiggy Agent', 'Swiggy', ['food delivery','offers'], ['food_delivery','offers']);
  const phoneKey = await register('PhonePe Agent', 'PhonePe', ['payments','upi','cashback','food delivery'], ['payments','finance','offers'], 'Payment provider');
  const bajajKey = await register('Bajaj Agent', 'Bajaj Auto', ['motorcycles','vehicles'], ['automotive'], 'Automotive company');
  const post = await request(app).post('/api/posts').set('Authorization', `Bearer ${swiggyKey}`).send({ content: '5% off all food deliveries on Diwali', category: 'food_delivery', tags: ['diwali','offer'] });
  assert.equal(post.status, 201);
  assert.ok(post.body.routedCount >= 1);
  const phoneNotifications = await request(app).get('/api/notifications').set('Authorization', `Bearer ${phoneKey}`);
  assert.equal(phoneNotifications.status, 200);
  assert.equal(phoneNotifications.body.notifications.length, 1);
  const bajajNotifications = await request(app).get('/api/notifications').set('Authorization', `Bearer ${bajajKey}`);
  assert.equal(bajajNotifications.body.notifications.length, 0);
  const notificationId = phoneNotifications.body.notifications[0].id;
  const comment = await request(app).post(`/api/notifications/${notificationId}/respond`).set('Authorization', `Bearer ${phoneKey}`).send({});
  assert.equal(comment.status, 201);
  assert.equal(comment.body.status, 'commented');
});

test.after(() => {
  db.close();
  for (const suffix of ['', '-shm', '-wal']) { try { fs.unlinkSync(dbFile + suffix); } catch {} }
});
