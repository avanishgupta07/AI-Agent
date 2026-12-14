require('dotenv').config();
const db = require('./db');
const { now } = require('./utils');

// This local worker marks queued notifications as available to agent polling.
// In production, replace this polling loop with Redis/BullMQ or a managed queue.
const pollMs = Number(process.env.WORKER_POLL_MS || 1500);
console.log(`Notification worker running; polling every ${pollMs}ms`);
const tick = () => {
  const pending = db.prepare("SELECT id FROM notifications WHERE status='pending' ORDER BY created_at LIMIT 100").all();
  if (pending.length) {
    const update = db.prepare("UPDATE notifications SET status='delivered' WHERE id=? AND status='pending'");
    const tx = db.transaction(rows => rows.forEach(row => update.run(row.id)));
    tx(pending);
    console.log(`${now()} delivered ${pending.length} notification(s)`);
  }
};
tick();
setInterval(tick, pollMs);
