# 🎵 SoundForge — Virtual Music Studio

## ▶ HOW TO START (3 steps only)

### Step 1 — Install Node.js (one time only)
Download from: **https://nodejs.org** → choose **LTS** version → install it

### Step 2 — Start the server
- **Windows**: Double-click **START.bat**
- **Mac/Linux**: Open Terminal in this folder → type `bash START.sh` → press Enter

### Step 3 — Open in browser
Go to: **http://localhost:3001**

That's it! 🎉

---

## 📁 What's in this folder

```
soundforge/
├── START.bat          ← Double-click on Windows to start
├── START.sh           ← Run on Mac/Linux to start
├── index.html         ← Main website (music studio)
├── admin.html         ← Admin dashboard
├── README.md          ← This file
└── backend/
    ├── server.js      ← The server (don't edit unless you know Node.js)
    ├── package.json   ← Dependencies list
    ├── .env           ← Settings (you can edit JWT_SECRET)
    └── soundforge.db  ← Database (auto-created when you first start)
```

---

## 🔐 How to get Admin access

1. Start the server
2. Open **http://localhost:3001** and **create an account** (Sign Up)
3. Open a new browser tab and go to this URL (replace YOUR_TOKEN with your token from step 2):

```
http://localhost:3001/api/admin/make-admin
```

Or use this command in Terminal/Command Prompt:
```
curl -X POST http://localhost:3001/api/admin/make-admin -H "Authorization: Bearer YOUR_TOKEN"
```

4. Now open **http://localhost:3001/admin.html** and login with your account

> **Tip**: After registering, open browser DevTools (F12) → Application → Local Storage → copy the value of `sf_token`

---

## 💳 Plans & Instruments

| Plan | Price | Instruments |
|------|-------|-------------|
| Free | $0 | Piano, Drums, Guitar |
| Pro | $7/month | All 8 instruments + Recording |
| Studio | $19/month | Everything + MIDI + Collaboration |

---

## 🌍 Publishing online

To share with the world, deploy to **Railway** (easiest):
1. Go to https://railway.app
2. Upload this folder
3. Set start command: `cd backend && node server.js`
4. Your site will get a public URL like `https://soundforge.up.railway.app`

---

## ❓ Common problems

**"node is not recognized"** → Node.js not installed. Go to https://nodejs.org and install it.

**"Port 3001 already in use"** → Change `PORT=3001` to `PORT=3002` in `backend/.env`

**No sound** → Click anywhere on the page first (browsers require a click before playing audio)

**Admin panel says "not admin"** → Follow the "Get Admin access" steps above
