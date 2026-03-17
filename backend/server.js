/**
 * ╔══════════════════════════════════════════════════╗
 * ║        SoundForge — Backend Server               ║
 * ║  Node.js + Express + SQLite + JWT + bcrypt       ║
 * ╚══════════════════════════════════════════════════╝
 *
 * HOW TO RUN:
 *   Windows  : Double-click START.bat
 *   Mac/Linux: Run  bash START.sh
 *   Manual   : cd backend && node server.js
 *
 * After starting, open: http://localhost:3001
 */

require('dotenv').config();
const express  = require('express');
const Database = require('better-sqlite3');
const bcrypt   = require('bcryptjs');
const jwt      = require('jsonwebtoken');
const cors     = require('cors');
const path     = require('path');

const app    = express();
const PORT   = process.env.PORT || 3001;
const SECRET = process.env.JWT_SECRET || 'soundforge_default_secret_change_me';

// ─────────────────────────────────────────────────
// MIDDLEWARE
// ─────────────────────────────────────────────────
app.use(cors({ origin: '*', credentials: true }));
app.use(express.json());
// Serve index.html and admin.html from parent folder
app.use(express.static(path.join(__dirname, '..')));

// ─────────────────────────────────────────────────
// DATABASE
// ─────────────────────────────────────────────────
const db = new Database(path.join(__dirname, 'soundforge.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT    NOT NULL,
    email        TEXT    UNIQUE NOT NULL,
    password     TEXT    NOT NULL,
    plan         TEXT    NOT NULL DEFAULT 'free',
    plan_expires TEXT    DEFAULT NULL,
    is_admin     INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
    last_login   TEXT    DEFAULT NULL
  );
  CREATE TABLE IF NOT EXISTS payments (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL,
    plan         TEXT    NOT NULL,
    amount_cents INTEGER NOT NULL,
    status       TEXT    NOT NULL DEFAULT 'completed',
    reference    TEXT    DEFAULT NULL,
    created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);
console.log('  ✅  Database ready');

// ─────────────────────────────────────────────────
// PLAN CONFIG
// ─────────────────────────────────────────────────
const FREE_INST = ['piano', 'drums', 'guitar'];
const ALL_INST  = ['piano', 'drums', 'guitar', 'synth', 'marimba', 'trumpet', 'bells', 'harmonium'];

const PLANS = {
  free:   { price: 0,    label: 'Free',   instruments: FREE_INST },
  pro:    { price: 700,  label: 'Pro',    instruments: ALL_INST  },
  studio: { price: 1900, label: 'Studio', instruments: ALL_INST  },
};

// ─────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────
const makeToken = user => jwt.sign(
  { id: user.id, email: user.email, plan: user.plan, is_admin: user.is_admin },
  SECRET, { expiresIn: '30d' }
);

const safeUser = u => ({ id: u.id, name: u.name, email: u.email, plan: u.plan, is_admin: u.is_admin });

function checkExpiry(user) {
  if (user.plan !== 'free' && user.plan_expires && new Date(user.plan_expires) < new Date()) {
    db.prepare('UPDATE users SET plan="free",plan_expires=NULL WHERE id=?').run(user.id);
    return 'free';
  }
  return user.plan;
}

function auth(req, res, next) {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) return res.status(401).json({ error: 'Please log in' });
  try { req.user = jwt.verify(h.slice(7), SECRET); next(); }
  catch { res.status(401).json({ error: 'Session expired. Please log in again.' }); }
}

function adminOnly(req, res, next) {
  if (!req.user?.is_admin) return res.status(403).json({ error: 'Admin access required' });
  next();
}

// ─────────────────────────────────────────────────
// AUTH
// ─────────────────────────────────────────────────
app.post('/api/auth/register', (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name?.trim() || !email?.trim() || !password)
    return res.status(400).json({ error: 'Name, email and password are required' });
  if (password.length < 6)
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return res.status(400).json({ error: 'Invalid email address' });
  if (db.prepare('SELECT id FROM users WHERE email=?').get(email.toLowerCase()))
    return res.status(409).json({ error: 'This email is already registered' });

  const hash = bcrypt.hashSync(password, 12);
  const ins  = db.prepare('INSERT INTO users (name,email,password) VALUES (?,?,?)').run(name.trim(), email.toLowerCase(), hash);
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(ins.lastInsertRowid);
  res.status(201).json({ token: makeToken(user), user: safeUser(user), instruments: FREE_INST });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email.toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.password))
    return res.status(401).json({ error: 'Wrong email or password' });
  db.prepare('UPDATE users SET last_login=datetime(\'now\') WHERE id=?').run(user.id);
  user.plan = checkExpiry(user);
  res.json({ token: makeToken(user), user: safeUser(user), instruments: PLANS[user.plan]?.instruments || FREE_INST });
});

app.get('/api/auth/me', auth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  user.plan = checkExpiry(user);
  res.json({ user: safeUser(user), instruments: PLANS[user.plan]?.instruments || FREE_INST });
});

// ─────────────────────────────────────────────────
// SUBSCRIPTIONS
// ─────────────────────────────────────────────────
app.post('/api/subscribe', auth, (req, res) => {
  const { plan } = req.body || {};
  if (!PLANS[plan] || plan === 'free') return res.status(400).json({ error: 'Choose "pro" or "studio"' });
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const expires = new Date(Date.now() + 30 * 864e5).toISOString();
  const ref     = 'pay_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
  // ← Replace with Stripe in production
  db.prepare('UPDATE users SET plan=?,plan_expires=? WHERE id=?').run(plan, expires, user.id);
  db.prepare('INSERT INTO payments (user_id,plan,amount_cents,reference) VALUES (?,?,?,?)').run(user.id, plan, PLANS[plan].price, ref);
  const updated = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
  res.json({ success: true, token: makeToken(updated), user: safeUser(updated), instruments: ALL_INST, expires });
});

app.post('/api/subscribe/cancel', auth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.plan === 'free') return res.status(400).json({ error: 'No active subscription' });
  db.prepare('UPDATE users SET plan="free",plan_expires=NULL WHERE id=?').run(user.id);
  res.json({ success: true, message: 'Cancelled. Downgraded to Free.', instruments: FREE_INST });
});

app.get('/api/instruments', (req, res) => {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) return res.json({ plan: 'guest', instruments: FREE_INST });
  try {
    const u = jwt.verify(h.slice(7), SECRET);
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(u.id);
    if (!user) return res.json({ plan: 'guest', instruments: FREE_INST });
    user.plan = checkExpiry(user);
    res.json({ plan: user.plan, instruments: PLANS[user.plan]?.instruments || FREE_INST });
  } catch { res.json({ plan: 'guest', instruments: FREE_INST }); }
});

// ─────────────────────────────────────────────────
// ADMIN
// ─────────────────────────────────────────────────
app.get('/api/admin/stats', auth, adminOnly, (req, res) => {
  const s = (sql) => db.prepare(sql).get();
  const totalUsers   = s('SELECT COUNT(*) c FROM users').c;
  const paidUsers    = s("SELECT COUNT(*) c FROM users WHERE plan!='free'").c;
  const proUsers     = s("SELECT COUNT(*) c FROM users WHERE plan='pro'").c;
  const studioUsers  = s("SELECT COUNT(*) c FROM users WHERE plan='studio'").c;
  const freeUsers    = s("SELECT COUNT(*) c FROM users WHERE plan='free'").c;
  const todaySignups = s("SELECT COUNT(*) c FROM users WHERE DATE(created_at)=DATE('now')").c;
  const revenue      = s("SELECT COALESCE(SUM(amount_cents),0) t FROM payments WHERE status='completed'").t;
  const todayRevenue = s("SELECT COALESCE(SUM(amount_cents),0) t FROM payments WHERE status='completed' AND DATE(created_at)=DATE('now')").t;
  const totalPayments= s("SELECT COUNT(*) c FROM payments WHERE status='completed'").c;
  const signupChart  = db.prepare("SELECT DATE(created_at) day, COUNT(*) count FROM users WHERE created_at>=date('now','-13 days') GROUP BY day ORDER BY day").all();
  const revenueChart = db.prepare("SELECT DATE(created_at) day, SUM(amount_cents) total FROM payments WHERE status='completed' AND created_at>=date('now','-13 days') GROUP BY day ORDER BY day").all();
  const planBreakdown= db.prepare('SELECT plan, COUNT(*) count FROM users GROUP BY plan').all();
  res.json({ totalUsers, paidUsers, proUsers, studioUsers, freeUsers, todaySignups, revenue, todayRevenue, totalPayments, signupChart, revenueChart, planBreakdown });
});

app.get('/api/admin/users', auth, adminOnly, (req, res) => {
  const page=Math.max(1,parseInt(req.query.page)||1), limit=Math.min(50,parseInt(req.query.limit)||20);
  const q=req.query.search?'%'+req.query.search+'%':'%', plan=req.query.plan||null;
  const offset=(page-1)*limit;
  let sql='SELECT id,name,email,plan,plan_expires,is_admin,created_at,last_login FROM users WHERE (email LIKE ? OR name LIKE ?)';
  let p=[q,q];
  if(plan){sql+=' AND plan=?';p.push(plan);}
  sql+=' ORDER BY created_at DESC LIMIT ? OFFSET ?'; p.push(limit,offset);
  const countRow=plan?db.prepare('SELECT COUNT(*) c FROM users WHERE (email LIKE ? OR name LIKE ?) AND plan=?').get(q,q,plan):db.prepare('SELECT COUNT(*) c FROM users WHERE (email LIKE ? OR name LIKE ?)').get(q,q);
  res.json({ users:db.prepare(sql).all(...p), total:countRow.c, page, limit, pages:Math.ceil(countRow.c/limit) });
});

app.get('/api/admin/payments', auth, adminOnly, (req, res) => {
  const limit=Math.min(100,parseInt(req.query.limit)||30), offset=Math.max(0,parseInt(req.query.offset)||0);
  const rows=db.prepare('SELECT p.*,u.name,u.email FROM payments p JOIN users u ON p.user_id=u.id ORDER BY p.created_at DESC LIMIT ? OFFSET ?').all(limit,offset);
  res.json({ payments:rows, total:db.prepare('SELECT COUNT(*) c FROM payments').get().c });
});

app.patch('/api/admin/users/:id', auth, adminOnly, (req, res) => {
  const uid=parseInt(req.params.id);
  const {plan,is_admin}=req.body||{};
  const user=db.prepare('SELECT * FROM users WHERE id=?').get(uid);
  if(!user) return res.status(404).json({error:'User not found'});
  if(plan!==undefined){
    if(!PLANS[plan]) return res.status(400).json({error:'Invalid plan'});
    const exp=plan!=='free'?new Date(Date.now()+30*864e5).toISOString():null;
    db.prepare('UPDATE users SET plan=?,plan_expires=? WHERE id=?').run(plan,exp,uid);
    if(plan!=='free') db.prepare('INSERT INTO payments (user_id,plan,amount_cents,status,reference) VALUES (?,?,?,?,?)').run(uid,plan,0,'admin_grant','admin_'+Date.now());
  }
  if(is_admin!==undefined){
    if(uid===req.user.id) return res.status(400).json({error:'Cannot change your own admin status'});
    db.prepare('UPDATE users SET is_admin=? WHERE id=?').run(is_admin?1:0,uid);
  }
  const updated=db.prepare('SELECT id,name,email,plan,plan_expires,is_admin,created_at,last_login FROM users WHERE id=?').get(uid);
  res.json({success:true,user:updated});
});

app.delete('/api/admin/users/:id', auth, adminOnly, (req, res) => {
  const uid=parseInt(req.params.id);
  if(uid===req.user.id) return res.status(400).json({error:'Cannot delete your own account'});
  db.prepare('DELETE FROM users WHERE id=?').run(uid);
  res.json({success:true});
});

app.post('/api/admin/make-admin', auth, (req, res) => {
  const count=db.prepare('SELECT COUNT(*) c FROM users').get().c;
  if(count>1&&!req.user.is_admin) return res.status(403).json({error:'Only admins can grant admin access'});
  db.prepare('UPDATE users SET is_admin=1 WHERE id=?').run(req.user.id);
  const user=db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  res.json({success:true, message:'You are now an admin!', token:makeToken(user)});
});

// ─────────────────────────────────────────────────
// HEALTH
// ─────────────────────────────────────────────────
app.get('/api/health', (req, res) => res.json({ status:'ok', users:db.prepare('SELECT COUNT(*) c FROM users').get().c, time:new Date().toISOString() }));

// ─────────────────────────────────────────────────
// START
// ─────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n  🎵  SoundForge is running!\n`);
  console.log(`  Website     →  http://localhost:${PORT}`);
  console.log(`  Admin Panel →  http://localhost:${PORT}/admin.html`);
  console.log(`  API Health  →  http://localhost:${PORT}/api/health`);
  console.log(`\n  Press Ctrl+C to stop\n`);
});

module.exports = app;
