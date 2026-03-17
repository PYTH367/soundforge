/**
 * ╔══════════════════════════════════════════════════╗
 * ║        SoundForge — Backend Server               ║
 * ║  Node.js + Express + MongoDB + JWT + bcrypt      ║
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
const bcrypt   = require('bcryptjs');
const jwt      = require('jsonwebtoken');
const cors     = require('cors');
const path     = require('path');
const { connectDB, mongoose } = require('./config/db');
const Database = require('better-sqlite3');

const app    = express();
const PORT   = process.env.PORT || 3001;
const SECRET = process.env.JWT_SECRET || 'soundforge_default_secret_change_me';
const MONGODB_URI = process.env.MONGODB_URI || process.env.DATABASE_URL;
let useMongo = Boolean(MONGODB_URI);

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
let db = null;
let users = null;
let payments = null;
let sqlite = null;

async function initDatabase() {
  if (useMongo) {
    try {
      await connectDB();
      db = mongoose.connection.db;
      users = db.collection('users');
      payments = db.collection('payments');
      await users.createIndex({ email: 1 }, { unique: true });
      await payments.createIndex({ user_id: 1 });
      // connectDB already logs "MongoDB connected successfully"
      return;
    } catch (err) {
      console.error('MongoDB connection failed', err);
      console.warn('Falling back to SQLite');
      useMongo = false;
    }
  }

  sqlite = new Database(path.join(__dirname, 'soundforge.db'));
  sqlite.exec(`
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
  console.log('  ✅  SQLite database ready');
}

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
const makeToken = (user) => jwt.sign(
  { id: user.id, email: user.email, plan: user.plan, is_admin: user.is_admin },
  SECRET, { expiresIn: '30d' }
);

const safeUser = (u) => ({
  id: u._id ? u._id.toString() : u.id,
  name: u.name,
  email: u.email,
  plan: u.plan,
  is_admin: !!u.is_admin
});

function normalizeId(id) {
  if (!useMongo) return id;
  try { return typeof id === 'string' ? new mongoose.Types.ObjectId(id) : id; }
  catch { return id; }
}

async function checkExpiry(user) {
  if (!user || user.plan === 'free') return 'free';
  if (!user.plan_expires) return user.plan;
  const expires = new Date(user.plan_expires);
  if (isNaN(expires)) return user.plan;
  if (expires < new Date()) {
    if (useMongo) {
      await users.updateOne({ _id: normalizeId(user._id || user.id) }, { $set: { plan: 'free', plan_expires: null } });
    } else {
      sqlite.prepare('UPDATE users SET plan="free",plan_expires=NULL WHERE id=?').run(user.id);
    }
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
app.post('/api/auth/register', async (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name?.trim() || !email?.trim() || !password)
    return res.status(400).json({ error: 'Name, email and password are required' });
  if (password.length < 6)
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return res.status(400).json({ error: 'Invalid email address' });

  const normalizedEmail = email.toLowerCase();
  if (useMongo) {
    const existing = await users.findOne({ email: normalizedEmail });
    if (existing) return res.status(409).json({ error: 'This email is already registered' });
  } else {
    if (sqlite.prepare('SELECT id FROM users WHERE email=?').get(normalizedEmail))
      return res.status(409).json({ error: 'This email is already registered' });
  }

  const hash = bcrypt.hashSync(password, 12);

  let user;
  if (useMongo) {
    const now = new Date().toISOString();
    const result = await users.insertOne({
      name: name.trim(),
      email: normalizedEmail,
      password: hash,
      plan: 'free',
      plan_expires: null,
      is_admin: false,
      created_at: now,
      last_login: null
    });
    user = await users.findOne({ _id: result.insertedId });
  } else {
    const ins = sqlite.prepare('INSERT INTO users (name,email,password) VALUES (?,?,?)').run(name.trim(), normalizedEmail, hash);
    user = sqlite.prepare('SELECT * FROM users WHERE id=?').get(ins.lastInsertRowid);
  }

  return res.status(201).json({ token: makeToken(user), user: safeUser(user), instruments: FREE_INST });
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

  const normalizedEmail = email.toLowerCase();
  const user = useMongo
    ? await users.findOne({ email: normalizedEmail })
    : sqlite.prepare('SELECT * FROM users WHERE email=?').get(normalizedEmail);

  if (!user || !bcrypt.compareSync(password, user.password))
    return res.status(401).json({ error: 'Wrong email or password' });

  const now = new Date().toISOString();
  if (useMongo) {
    await users.updateOne({ _id: user._id }, { $set: { last_login: now } });
  } else {
    sqlite.prepare('UPDATE users SET last_login=datetime(\'now\') WHERE id=?').run(user.id);
  }

  user.plan = await checkExpiry(user);
  return res.json({ token: makeToken(user), user: safeUser(user), instruments: PLANS[user.plan]?.instruments || FREE_INST });
});

app.get('/api/auth/me', auth, async (req, res) => {
  const id = normalizeId(req.user.id);
  const user = useMongo
    ? await users.findOne({ _id: id })
    : sqlite.prepare('SELECT * FROM users WHERE id=?').get(id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  user.plan = await checkExpiry(user);
  return res.json({ user: safeUser(user), instruments: PLANS[user.plan]?.instruments || FREE_INST });
});

// ─────────────────────────────────────────────────
// SUBSCRIPTIONS
// ─────────────────────────────────────────────────
app.post('/api/subscribe', auth, async (req, res) => {
  const { plan } = req.body || {};
  if (!PLANS[plan] || plan === 'free') return res.status(400).json({ error: 'Choose "pro" or "studio"' });

  const id = normalizeId(req.user.id);
  const user = useMongo
    ? await users.findOne({ _id: id })
    : sqlite.prepare('SELECT * FROM users WHERE id=?').get(id);

  if (!user) return res.status(404).json({ error: 'User not found' });

  const expires = new Date(Date.now() + 30 * 864e5).toISOString();
  const ref     = 'pay_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);

  if (useMongo) {
    await users.updateOne({ _id: id }, { $set: { plan, plan_expires: expires } });
    await payments.insertOne({ user_id: id, plan, amount_cents: PLANS[plan].price, status: 'completed', reference: ref, created_at: new Date().toISOString() });
  } else {
    sqlite.prepare('UPDATE users SET plan=?,plan_expires=? WHERE id=?').run(plan, expires, id);
    sqlite.prepare('INSERT INTO payments (user_id,plan,amount_cents,reference) VALUES (?,?,?,?)').run(id, plan, PLANS[plan].price, ref);
  }

  const updated = useMongo
    ? await users.findOne({ _id: id })
    : sqlite.prepare('SELECT * FROM users WHERE id=?').get(id);

  return res.json({ success: true, token: makeToken(updated), user: safeUser(updated), instruments: ALL_INST, expires });
});

app.post('/api/subscribe/cancel', auth, async (req, res) => {
  const id = normalizeId(req.user.id);
  const user = useMongo
    ? await users.findOne({ _id: id })
    : sqlite.prepare('SELECT * FROM users WHERE id=?').get(id);

  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.plan === 'free') return res.status(400).json({ error: 'No active subscription' });

  if (useMongo) {
    await users.updateOne({ _id: id }, { $set: { plan: 'free', plan_expires: null } });
  } else {
    sqlite.prepare('UPDATE users SET plan="free",plan_expires=NULL WHERE id=?').run(id);
  }

  return res.json({ success: true, message: 'Cancelled. Downgraded to Free.', instruments: FREE_INST });
});

app.get('/api/instruments', async (req, res) => {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) return res.json({ plan: 'guest', instruments: FREE_INST });
  try {
    const u = jwt.verify(h.slice(7), SECRET);
    const id = normalizeId(u.id);
    const user = useMongo
      ? await users.findOne({ _id: id })
      : sqlite.prepare('SELECT * FROM users WHERE id=?').get(id);
    if (!user) return res.json({ plan: 'guest', instruments: FREE_INST });
    user.plan = await checkExpiry(user);
    return res.json({ plan: user.plan, instruments: PLANS[user.plan]?.instruments || FREE_INST });
  } catch {
    return res.json({ plan: 'guest', instruments: FREE_INST });
  }
});

// ─────────────────────────────────────────────────
// ADMIN
// ─────────────────────────────────────────────────
app.get('/api/admin/stats', auth, adminOnly, async (req, res) => {
  if (useMongo) {
    const totalUsers   = await users.countDocuments();
    const paidUsers    = await users.countDocuments({ plan: { $ne: 'free' } });
    const proUsers     = await users.countDocuments({ plan: 'pro' });
    const studioUsers  = await users.countDocuments({ plan: 'studio' });
    const freeUsers    = await users.countDocuments({ plan: 'free' });
    const today = new Date();
    const todayStr = today.toISOString().slice(0, 10);
    const todaySignups = await users.countDocuments({ created_at: { $regex: `^${todayStr}` } });
    const revenueAgg = await payments.aggregate([
      { $match: { status: 'completed' } },
      { $group: { _id: null, total: { $sum: '$amount_cents' } } }
    ]).toArray();
    const revenue = revenueAgg[0]?.total || 0;
    const todayRevenueAgg = await payments.aggregate([
      { $match: { status: 'completed', created_at: { $regex: `^${todayStr}` } } },
      { $group: { _id: null, total: { $sum: '$amount_cents' } } }
    ]).toArray();
    const todayRevenue = todayRevenueAgg[0]?.total || 0;
    const totalPayments = await payments.countDocuments({ status: 'completed' });

    const signupChart = await users.aggregate([
      { $match: { created_at: { $gte: new Date(Date.now() - 13 * 864e5).toISOString() } } },
      { $group: { _id: { $substr: ['$created_at', 0, 10] }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
      { $project: { day: '$_id', count: 1, _id: 0 } }
    ]).toArray();

    const revenueChart = await payments.aggregate([
      { $match: { status: 'completed', created_at: { $gte: new Date(Date.now() - 13 * 864e5).toISOString() } } },
      { $group: { _id: { $substr: ['$created_at', 0, 10] }, total: { $sum: '$amount_cents' } } },
      { $sort: { _id: 1 } },
      { $project: { day: '$_id', total: 1, _id: 0 } }
    ]).toArray();

    const planBreakdown = await users.aggregate([
      { $group: { _id: '$plan', count: { $sum: 1 } } },
      { $project: { plan: '$_id', count: 1, _id: 0 } }
    ]).toArray();

    return res.json({ totalUsers, paidUsers, proUsers, studioUsers, freeUsers, todaySignups, revenue, todayRevenue, totalPayments, signupChart, revenueChart, planBreakdown });
  }

  // SQLite fallback
  const s = (sql) => sqlite.prepare(sql).get();
  const totalUsers   = s('SELECT COUNT(*) c FROM users').c;
  const paidUsers    = s("SELECT COUNT(*) c FROM users WHERE plan!='free'").c;
  const proUsers     = s("SELECT COUNT(*) c FROM users WHERE plan='pro'").c;
  const studioUsers  = s("SELECT COUNT(*) c FROM users WHERE plan='studio'").c;
  const freeUsers    = s("SELECT COUNT(*) c FROM users WHERE plan='free'").c;
  const todaySignups = s("SELECT COUNT(*) c FROM users WHERE DATE(created_at)=DATE('now')").c;
  const revenue      = s("SELECT COALESCE(SUM(amount_cents),0) t FROM payments WHERE status='completed'").t;
  const todayRevenue = s("SELECT COALESCE(SUM(amount_cents),0) t FROM payments WHERE status='completed' AND DATE(created_at)=DATE('now')").t;
  const totalPayments= s("SELECT COUNT(*) c FROM payments WHERE status='completed'").c;
  const signupChart  = sqlite.prepare("SELECT DATE(created_at) day, COUNT(*) count FROM users WHERE created_at>=date('now','-13 days') GROUP BY day ORDER BY day").all();
  const revenueChart = sqlite.prepare("SELECT DATE(created_at) day, SUM(amount_cents) total FROM payments WHERE status='completed' AND created_at>=date('now','-13 days') GROUP BY day ORDER BY day").all();
  const planBreakdown= sqlite.prepare('SELECT plan, COUNT(*) count FROM users GROUP BY plan').all();
  return res.json({ totalUsers, paidUsers, proUsers, studioUsers, freeUsers, todaySignups, revenue, todayRevenue, totalPayments, signupChart, revenueChart, planBreakdown });
});

app.get('/api/admin/users', auth, adminOnly, async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(50, parseInt(req.query.limit) || 20);
  const search = (req.query.search || '').trim();
  const plan = req.query.plan || null;

  if (useMongo) {
    const filter = {};
    if (search) filter.$or = [{ email: { $regex: search, $options: 'i' } }, { name: { $regex: search, $options: 'i' } }];
    if (plan) filter.plan = plan;
    const total = await users.countDocuments(filter);
    const rows = await users.find(filter)
      .sort({ created_at: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .project({ password: 0 })
      .toArray();
    const mapped = rows.map(u => ({
      id: u._id.toString(), name: u.name, email: u.email, plan: u.plan,
      plan_expires: u.plan_expires, is_admin: !!u.is_admin,
      created_at: u.created_at, last_login: u.last_login
    }));
    return res.json({ users: mapped, total, page, limit, pages: Math.ceil(total / limit) });
  }

  const q = search ? `%${search}%` : '%';
  const offset = (page - 1) * limit;
  let sql = 'SELECT id,name,email,plan,plan_expires,is_admin,created_at,last_login FROM users WHERE (email LIKE ? OR name LIKE ?)';
  const params = [q, q];
  if (plan) { sql += ' AND plan=?'; params.push(plan); }
  sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
  params.push(limit, offset);
  const countRow = plan
    ? sqlite.prepare('SELECT COUNT(*) c FROM users WHERE (email LIKE ? OR name LIKE ?) AND plan=?').get(q, q, plan)
    : sqlite.prepare('SELECT COUNT(*) c FROM users WHERE (email LIKE ? OR name LIKE ?)').get(q, q);
  const usersRows = sqlite.prepare(sql).all(...params);
  return res.json({ users: usersRows, total: countRow.c, page, limit, pages: Math.ceil(countRow.c / limit) });
});

app.get('/api/admin/payments', auth, adminOnly, async (req, res) => {
  const limit = Math.min(100, parseInt(req.query.limit) || 30);
  const offset = Math.max(0, parseInt(req.query.offset) || 0);

  if (useMongo) {
    const paymentsAgg = await payments.aggregate([
      { $sort: { created_at: -1 } },
      { $skip: offset },
      { $limit: limit },
      {
        $lookup: {
          from: 'users',
          localField: 'user_id',
          foreignField: '_id',
          as: 'user'
        }
      },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 1,
          user_id: 1,
          plan: 1,
          amount_cents: 1,
          status: 1,
          reference: 1,
          created_at: 1,
          user: { name: '$user.name', email: '$user.email' }
        }
      }
    ]).toArray();

    const total = await payments.countDocuments();
    return res.json({ payments: paymentsAgg, total });
  }

  const rows = sqlite.prepare('SELECT p.*,u.name,u.email FROM payments p JOIN users u ON p.user_id=u.id ORDER BY p.created_at DESC LIMIT ? OFFSET ?').all(limit, offset);
  const total = sqlite.prepare('SELECT COUNT(*) c FROM payments').get().c;
  return res.json({ payments: rows, total });
});

app.patch('/api/admin/users/:id', auth, adminOnly, async (req, res) => {
  const uid = req.params.id;
  const { plan, is_admin } = req.body || {};

  const id = normalizeId(uid);
  const user = useMongo
    ? await users.findOne({ _id: id })
    : sqlite.prepare('SELECT * FROM users WHERE id=?').get(id);

  if (!user) return res.status(404).json({ error: 'User not found' });

  if (plan !== undefined) {
    if (!PLANS[plan]) return res.status(400).json({ error: 'Invalid plan' });
    const exp = plan !== 'free' ? new Date(Date.now() + 30 * 864e5).toISOString() : null;
    if (useMongo) {
      await users.updateOne({ _id: id }, { $set: { plan, plan_expires: exp } });
      if (plan !== 'free') {
        await payments.insertOne({ user_id: id, plan, amount_cents: 0, status: 'admin_grant', reference: 'admin_' + Date.now(), created_at: new Date().toISOString() });
      }
    } else {
      sqlite.prepare('UPDATE users SET plan=?,plan_expires=? WHERE id=?').run(plan, exp, id);
      if (plan !== 'free') sqlite.prepare('INSERT INTO payments (user_id,plan,amount_cents,status,reference) VALUES (?,?,?,?,?)').run(id, plan, 0, 'admin_grant', 'admin_' + Date.now());
    }
  }

  if (is_admin !== undefined) {
    if (uid === req.user.id) return res.status(400).json({ error: 'Cannot change your own admin status' });
    if (useMongo) {
      await users.updateOne({ _id: id }, { $set: { is_admin: Boolean(is_admin) } });
    } else {
      sqlite.prepare('UPDATE users SET is_admin=? WHERE id=?').run(is_admin ? 1 : 0, id);
    }
  }

  const updated = useMongo
    ? await users.findOne({ _id: id })
    : sqlite.prepare('SELECT id,name,email,plan,plan_expires,is_admin,created_at,last_login FROM users WHERE id=?').get(id);

  return res.json({ success: true, user: useMongo ? {
    id: updated._id.toString(),
    name: updated.name,
    email: updated.email,
    plan: updated.plan,
    plan_expires: updated.plan_expires,
    is_admin: !!updated.is_admin,
    created_at: updated.created_at,
    last_login: updated.last_login
  } : updated });
});

app.delete('/api/admin/users/:id', auth, adminOnly, async (req, res) => {
  const uid = req.params.id;
  if (uid === req.user.id) return res.status(400).json({ error: 'Cannot delete your own account' });

  const id = normalizeId(uid);
  if (useMongo) {
    await users.deleteOne({ _id: id });
  } else {
    sqlite.prepare('DELETE FROM users WHERE id=?').run(id);
  }

  return res.json({ success: true });
});

app.post('/api/admin/make-admin', auth, async (req, res) => {
  const count = useMongo ? await users.countDocuments() : sqlite.prepare('SELECT COUNT(*) c FROM users').get().c;
  if (count > 1 && !req.user.is_admin) return res.status(403).json({ error: 'Only admins can grant admin access' });

  const id = normalizeId(req.user.id);
  if (useMongo) {
    await users.updateOne({ _id: id }, { $set: { is_admin: true } });
    const user = await users.findOne({ _id: id });
    return res.json({ success: true, message: 'You are now an admin!', token: makeToken(user) });
  }

  sqlite.prepare('UPDATE users SET is_admin=1 WHERE id=?').run(id);
  const user = sqlite.prepare('SELECT * FROM users WHERE id=?').get(id);
  return res.json({ success: true, message: 'You are now an admin!', token: makeToken(user) });
});

// ─────────────────────────────────────────────────
// HEALTH
// ─────────────────────────────────────────────────
app.get('/api/health', async (req, res) => {
  const usersCount = useMongo ? await users.countDocuments() : sqlite.prepare('SELECT COUNT(*) c FROM users').get().c;
  res.json({ status: 'ok', users: usersCount, time: new Date().toISOString() });
});

// ─────────────────────────────────────────────────
// START
// ─────────────────────────────────────────────────
(async () => {
  try {
    await initDatabase();
    app.listen(PORT, () => {
      console.log(`\n  🎵  SoundForge is running!\n`);
      console.log(`  Website     →  http://localhost:${PORT}`);
      console.log(`  Admin Panel →  http://localhost:${PORT}/admin.html`);
      console.log(`  API Health  →  http://localhost:${PORT}/api/health`);
      console.log(`\n  Press Ctrl+C to stop\n`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
})();

module.exports = app;
