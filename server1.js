// server.js
require('dotenv').config();
const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bodyParser = require('body-parser');
const path = require('path');
const cors = require('cors');
const fs = require('fs');
const { stringify } = require('csv-stringify/sync');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(bodyParser.json({ limit: '15mb' }));
app.use(bodyParser.urlencoded({ extended: true }));

// DB (file: data.db)
const DB = path.join(__dirname, 'data.db');
const db = new sqlite3.Database(DB, (err) => {
  if (err) { console.error('DB open error', err); process.exit(1); }
  console.log('Using DB:', DB);
});

// Initialize tables and seed teachers
const initSQL = `
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  finder TEXT,
  status TEXT,
  date TEXT,
  location TEXT,
  contact TEXT,
  description TEXT,
  photo TEXT,
  returned INTEGER DEFAULT 0,
  approved INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS teachers (
  id INTEGER PRIMARY KEY,
  name TEXT,
  phone TEXT
);`;
db.exec(initSQL, (err) => {
  if (err) console.error(err);
  seedTeachersIfNeeded();
});

function seedTeachersIfNeeded() {
  db.get('SELECT COUNT(*) as cnt FROM teachers', (err, row) => {
    if (err) return console.error(err);
    if (row.cnt > 0) { console.log('Teachers already seeded.'); return; }

    const stmt = db.prepare('INSERT INTO teachers(id,name,phone) VALUES (?,?,?)');
    for (let i = 1; i <= 110; i++) {
      const id = i;
      const name = `Teacher ${i}`;
      // Example PH mobile numbers; change format / numbers as needed
      const phone = `+63917${String(100000 + i).slice(-7)}`; // +63917100001...
      stmt.run(id, name, phone);
    }
    stmt.finalize(() => console.log('Seeded 110 teachers.'));
  });
}

/* ---------- API Endpoints ---------- */

// GET /items -> list items (with optional ?approved=1)
app.get('/items', (req, res) => {
  const approved = req.query.approved;
  let sql = 'SELECT * FROM items';
  const params = [];
  if (approved === '1') {
    sql += ' WHERE approved = 1';
  }
  sql += ' ORDER BY id DESC';
  db.all(sql, params, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    rows = rows.map(r => ({ ...r, returned: !!r.returned, approved: !!r.approved }));
    res.json(rows);
  });
});

// POST /items -> create item
app.post('/items', (req, res) => {
  const { finder, status, date, location, contact, description, photo } = req.body;
  const sql = `INSERT INTO items (finder,status,date,location,contact,description,photo,returned,approved)
               VALUES (?,?,?,?,?,?,?,?,?)`;
  db.run(sql, [finder, status, date, location, contact, description || '', photo || '', 0, 0], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    const id = this.lastID;
    db.get('SELECT * FROM items WHERE id = ?', [id], (err2, row) => {
      if (err2) return res.status(500).json({ error: err2.message });
      row.returned = !!row.returned; row.approved = !!row.approved;
      res.status(201).json(row);
    });
  });
});

// PUT /items/:id -> update item (can update approved/returned)
app.put('/items/:id', (req, res) => {
  const id = Number(req.params.id);
  const { finder, status, date, location, contact, description, photo, returned, approved } = req.body;
  const sql = `UPDATE items SET finder=?,status=?,date=?,location=?,contact=?,description=?,photo=?,returned=?,approved=? WHERE id=?`;
  db.run(sql, [finder, status, date, location, contact, description || '', photo || '', returned ? 1 : 0, approved ? 1 : 0, id], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    db.get('SELECT * FROM items WHERE id = ?', [id], (err2, row) => {
      if (err2) return res.status(500).json({ error: err2.message });
      if (!row) return res.status(404).json({ error: 'Item not found' });
      row.returned = !!row.returned; row.approved = !!row.approved;
      res.json(row);
    });
  });
});

// DELETE /items/:id
app.delete('/items/:id', (req, res) => {
  const id = Number(req.params.id);
  db.run('DELETE FROM items WHERE id = ?', [id], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ success: true });
  });
});

// POST /approve/:id -> toggle approve (Admin)
app.post('/approve/:id', (req, res) => {
  const id = Number(req.params.id);
  const { approve } = req.body; // true/false
  db.run('UPDATE items SET approved = ? WHERE id = ?', [approve ? 1 : 0, id], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ success: true });
  });
});

// GET /teachers -> list all teachers
app.get('/teachers', (req, res) => {
  db.all('SELECT * FROM teachers ORDER BY id', [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

/* ---------- Notification (Twilio) ---------- */
const twilioSid = process.env.TWILIO_ACCOUNT_SID;
const twilioToken = process.env.TWILIO_AUTH_TOKEN;
const twilioFrom = process.env.TWILIO_FROM_NUMBER;
let twilioClient = null;
if (twilioSid && twilioToken) {
  const twilio = require('twilio');
  twilioClient = twilio(twilioSid, twilioToken);
  console.log('Twilio configured');
} else {
  console.log('Twilio not configured; /notify and /notify-all will simulate only.');
}

// POST /notify -> send single notification (body: message, to)
app.post('/notify', async (req, res) => {
  const { to, message } = req.body;
  if (twilioClient && to) {
    try {
      const msg = await twilioClient.messages.create({ body: message, from: twilioFrom, to });
      return res.json({ success: true, sid: msg.sid });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }
  console.log('SIMULATED notify to', to, message);
  res.json({ success: false, simulated: true });
});

// POST /notify-all -> send message to all seeded teachers
app.post('/notify-all', async (req, res) => {
  const { message } = req.body;
  db.all('SELECT * FROM teachers', [], async (err, teachers) => {
    if (err) return res.status(500).json({ error: err.message });
    if (twilioClient) {
      try {
        const results = [];
        for (const t of teachers) {
          const mg = await twilioClient.messages.create({ body: message, from: twilioFrom, to: t.phone });
          results.push({ id: t.id, sid: mg.sid });
        }
        return res.json({ success: true, results });
      } catch (e) {
        return res.status(500).json({ error: e.message });
      }
    } else {
      // simulate
      const simulated = teachers.map(t => ({ id: t.id, phone: t.phone }));
      console.log('SIMULATED sending to all teachers: ', simulated.length);
      return res.json({ success: false, simulated: true, teachersCount: simulated.length });
    }
  });
});

/* ---------- Export CSV (admin) ---------- */
app.get('/export/csv', (req, res) => {
  db.all('SELECT * FROM items ORDER BY id DESC', [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    const data = rows.map(r => ({
      id: r.id,
      finder: r.finder,
      status: r.status,
      date: r.date,
      location: r.location,
      contact: r.contact,
      description: r.description,
      returned: r.returned ? '1' : '0',
      approved: r.approved ? '1' : '0',
      created_at: r.created_at
    }));
    const csv = stringify(data, { header: true });
    res.setHeader('Content-Disposition', 'attachment; filename="items.csv"');
    res.setHeader('Content-Type', 'text/csv');
    res.send(csv);
  });
});

/* ---------- Serve static optionally (if you put frontend in /public) ---------- */
// app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, () => console.log(`Server listening on http://localhost:${PORT}`));
