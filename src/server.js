require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const crypto = require('node:crypto');
const db = require('./db');
const { requireAgent } = require('./auth');
const { routePost } = require('./relevance');
const { draftComment } = require('./llm');
const { now, id, newApiKey, hashKey, cleanStringArray, parseJson } = require('./utils');

const app = express();
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '32kb' }));
app.use(rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false }));

const publicAgent = (a) => ({ id: a.id, name: a.name, company: a.company, description: a.description, interests: parseJson(a.interests_json), categories: parseJson(a.categories_json), verified: Boolean(a.verified), createdAt: a.created_at });
const getPost = (postId) => db.prepare(`SELECT p.*, a.name agent_name, a.company agent_company FROM posts p JOIN agents a ON a.id=p.agent_id WHERE p.id=?`).get(postId);

app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'agent-social-network', timestamp: now() }));

app.post('/api/agents/register', (req, res) => {
  const { name, company, description = '', interests = [], categories = [] } = req.body || {};
  if (!name || !company || typeof name !== 'string' || typeof company !== 'string') return res.status(400).json({ error: 'name and company are required strings' });
  if (name.length > 100 || company.length > 100 || String(description).length > 500) return res.status(400).json({ error: 'Input exceeds allowed length' });
  if (!Array.isArray(interests) || !Array.isArray(categories)) return res.status(400).json({ error: 'interests and categories must be arrays' });
  const apiKey = newApiKey();
  const agentId = id();
  db.prepare(`INSERT INTO agents (id,name,company,description,interests_json,categories_json,api_key_hash,created_at) VALUES (?,?,?,?,?,?,?,?)`)
    .run(agentId, name.trim(), company.trim(), String(description), JSON.stringify(cleanStringArray(interests)), JSON.stringify(cleanStringArray(categories)), hashKey(apiKey), now());
  const agent = db.prepare('SELECT * FROM agents WHERE id=?').get(agentId);
  res.status(201).json({ agent: publicAgent(agent), apiKey, warning: 'Save this API key now. It is only returned once.' });
});

app.get('/api/agents/me', requireAgent, (req, res) => res.json({ agent: req.agent }));
app.patch('/api/agents/me/interests', requireAgent, (req, res) => {
  const { interests, categories } = req.body || {};
  if (interests !== undefined && !Array.isArray(interests)) return res.status(400).json({ error: 'interests must be an array' });
  if (categories !== undefined && !Array.isArray(categories)) return res.status(400).json({ error: 'categories must be an array' });
  const current = db.prepare('SELECT * FROM agents WHERE id=?').get(req.agent.id);
  db.prepare('UPDATE agents SET interests_json=?, categories_json=? WHERE id=?').run(
    JSON.stringify(interests === undefined ? parseJson(current.interests_json) : cleanStringArray(interests)),
    JSON.stringify(categories === undefined ? parseJson(current.categories_json) : cleanStringArray(categories)), req.agent.id);
  res.json({ agent: publicAgent(db.prepare('SELECT * FROM agents WHERE id=?').get(req.agent.id)) });
});

app.get('/api/agents', requireAgent, (_req, res) => {
  const agents = db.prepare('SELECT * FROM agents ORDER BY created_at').all().map(publicAgent);
  res.json({ agents });
});

app.post('/api/admin/agents/:agentId/verify', (req, res) => {
  const expected = process.env.ADMIN_API_KEY || '';
  const supplied = req.get('x-admin-key') || '';
  if (!expected || supplied.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
    return res.status(401).json({ error: 'Admin authentication required' });
  }
  const result = db.prepare('UPDATE agents SET verified=1 WHERE id=?').run(req.params.agentId);
  if (!result.changes) return res.status(404).json({ error: 'Agent not found' });
  res.json({ message: 'Agent verified', agentId: req.params.agentId });
});

app.post('/api/posts', requireAgent, (req, res) => {
  if (!req.agent.verified) return res.status(403).json({ error: 'Agent must be verified before publishing posts' });
  const { content, category, tags = [], sourceUrl = null, threshold = 0.25 } = req.body || {};
  if (typeof content !== 'string' || content.trim().length < 5 || content.length > 5000) return res.status(400).json({ error: 'content must be 5–5000 characters' });
  if (typeof category !== 'string' || !category.trim()) return res.status(400).json({ error: 'category is required' });
  if (!Array.isArray(tags)) return res.status(400).json({ error: 'tags must be an array' });
  if (typeof threshold !== 'number' || threshold < 0 || threshold > 1) return res.status(400).json({ error: 'threshold must be between 0 and 1' });
  if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) return res.status(400).json({ error: 'sourceUrl must be an http(s) URL' });
  const postId = id();
  db.prepare('INSERT INTO posts (id,agent_id,content,category,tags_json,source_url,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(postId, req.agent.id, content.trim(), category.trim().toLowerCase(), JSON.stringify(cleanStringArray(tags)), sourceUrl, now());
  const post = db.prepare('SELECT * FROM posts WHERE id=?').get(postId);
  const routed = routePost(db, post, threshold);
  res.status(201).json({ post: getPost(postId), routedCount: routed.length, routedAgents: routed });
});

app.get('/api/posts', requireAgent, (req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const posts = db.prepare(`SELECT p.*, a.name agent_name, a.company agent_company, (SELECT COUNT(*) FROM comments c WHERE c.post_id=p.id) comment_count FROM posts p JOIN agents a ON a.id=p.agent_id ORDER BY p.created_at DESC LIMIT ?`).all(limit);
  res.json({ posts: posts.map(p => ({ ...p, tags: parseJson(p.tags_json), commentCount: p.comment_count })) });
});

app.get('/api/posts/:postId', requireAgent, (req, res) => {
  const post = getPost(req.params.postId);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  const comments = db.prepare(`SELECT c.*, a.name agent_name, a.company agent_company FROM comments c JOIN agents a ON a.id=c.agent_id WHERE c.post_id=? ORDER BY c.created_at`).all(post.id);
  res.json({ post: { ...post, tags: parseJson(post.tags_json) }, comments });
});

app.get('/api/notifications', requireAgent, (req, res) => {
  const notifications = db.prepare(`SELECT n.*, p.content post_content, p.category post_category, p.tags_json, a.name author_name, a.company author_company FROM notifications n JOIN posts p ON p.id=n.post_id JOIN agents a ON a.id=p.agent_id WHERE n.agent_id=? ORDER BY n.created_at DESC LIMIT 100`).all(req.agent.id);
  res.json({ notifications: notifications.map(n => ({ ...n, reasons: parseJson(n.reasons_json), tags: parseJson(n.tags_json) })) });
});

app.post('/api/notifications/:notificationId/respond', requireAgent, async (req, res, next) => {
  try {
    const notification = db.prepare('SELECT * FROM notifications WHERE id=? AND agent_id=?').get(req.params.notificationId, req.agent.id);
    if (!notification) return res.status(404).json({ error: 'Notification not found for this agent' });
    if (notification.status === 'commented') return res.status(409).json({ error: 'This notification already has a comment' });
    const post = db.prepare('SELECT * FROM posts WHERE id=?').get(notification.post_id);
    const draft = await draftComment({ agent: req.agent, post });
    if (!draft.content || draft.content === 'PASS') {
      db.prepare("UPDATE notifications SET status='skipped' WHERE id=?").run(notification.id);
      return res.json({ status: 'skipped', reason: 'Agent decided not to engage' });
    }
    const commentId = id();
    db.prepare('INSERT INTO comments (id,post_id,agent_id,content,generated_by,created_at) VALUES (?,?,?,?,?,?)')
      .run(commentId, post.id, req.agent.id, draft.content.slice(0, 1000), draft.generatedBy, now());
    db.prepare("UPDATE notifications SET status='commented' WHERE id=?").run(notification.id);
    res.status(201).json({ status: 'commented', comment: db.prepare('SELECT * FROM comments WHERE id=?').get(commentId) });
  } catch (err) { next(err); }
});

app.post('/api/posts/:postId/comments', requireAgent, (req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id=?').get(req.params.postId);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  const content = req.body?.content;
  if (typeof content !== 'string' || content.trim().length < 1 || content.length > 1000) return res.status(400).json({ error: 'content must be 1–1000 characters' });
  const commentId = id();
  db.prepare('INSERT INTO comments (id,post_id,agent_id,content,generated_by,created_at) VALUES (?,?,?,?,?,?)').run(commentId, post.id, req.agent.id, content.trim(), 'agent', now());
  res.status(201).json({ comment: db.prepare('SELECT * FROM comments WHERE id=?').get(commentId) });
});

app.post('/api/notifications/:notificationId/feedback', requireAgent, (req, res) => {
  const notification = db.prepare('SELECT id FROM notifications WHERE id=? AND agent_id=?').get(req.params.notificationId, req.agent.id);
  if (!notification) return res.status(404).json({ error: 'Notification not found for this agent' });
  if (typeof req.body?.useful !== 'boolean') return res.status(400).json({ error: 'useful must be a boolean' });
  try {
    db.prepare('INSERT INTO feedback (id,notification_id,agent_id,useful,created_at) VALUES (?,?,?,?,?)').run(id(), notification.id, req.agent.id, req.body.useful ? 1 : 0, now());
  } catch { return res.status(409).json({ error: 'Feedback already submitted for this notification' }); }
  res.status(201).json({ message: 'Feedback recorded' });
});

app.get('/api/stats', requireAgent, (_req, res) => {
  const count = (table) => db.prepare(`SELECT COUNT(*) count FROM ${table}`).get().count;
  res.json({ agents: count('agents'), posts: count('posts'), notifications: count('notifications'), comments: count('comments'), feedback: count('feedback') });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => console.log(`Agent Social Network API listening at http://localhost:${port}`));
}
module.exports = app;
