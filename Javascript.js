
const FORM_KEY = 'lf-items-v3';
const SECRET_KEY = 'Jopay123'; // ✅ Updated admin password
const BACKEND_URL = 'http://localhost:3000/notify'; // your Node.js backend

// Simple Base64 encode/decode
function encrypt(text) { return btoa(unescape(encodeURIComponent(text))); }
function decrypt(text) {
  try { return decodeURIComponent(escape(atob(text))); }
  catch { return ''; }
}

const form = document.getElementById('lf-form');
const listEl = document.getElementById('list');
const emptyEl = document.getElementById('empty');
const searchEl = document.getElementById('search');
const filterStatusEl = document.getElementById('filter-status');

function readItems() { return JSON.parse(localStorage.getItem(FORM_KEY) || '[]'); }
function writeItems(items) { localStorage.setItem(FORM_KEY, JSON.stringify(items)); }

async function fileToDataUrl(file) {
  if (!file) return '';
  return new Promise(resolve => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.readAsDataURL(file);
  });
}

async function handleSubmit(e) {
  e.preventDefault();
  const fd = new FormData(form);
  const item = {
    id: Date.now(),
    name: fd.get('name'),
    status: fd.get('status'),
    category: fd.get('category'),
    date: fd.get('date'),
    location: fd.get('location'),
    contact: encrypt(fd.get('contact')),
    description: encrypt(fd.get('description') || ''),
    photo: ''
  };
  const file = fd.get('photo');
  if (file && file.size) item.photo = await fileToDataUrl(file);
  const items = readItems();
  items.unshift(item);
  writeItems(items);
  form.reset();
  renderItems();

  // 🚀 Send SMS notification via backend
  try {
    await fetch(BACKEND_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: item.name,
        status: item.status,
        contact: decrypt(item.contact),
        location: item.location
      })
    });
    alert("📱 SMS Notification Sent!");
  } catch (err) {
    console.error("SMS error:", err);
    alert("⚠️ Failed to send SMS. Check backend connection.");
  }
}

function renderItems(isAdmin = false) {
  const items = readItems();
  const q = (searchEl.value || '').toLowerCase();
  const s = filterStatusEl.value;
  const filtered = items.filter(it => {
    const text = `${it.name} ${it.category} ${it.location}`.toLowerCase();
    const matchQ = !q || text.includes(q);
    const matchS = s === 'all' || it.status === s;
    return matchQ && matchS;
  });

  listEl.innerHTML = '';
  if (filtered.length === 0) { emptyEl.hidden = false; return; }
  emptyEl.hidden = true;

  filtered.forEach(it => {
    const div = document.createElement('div');
    div.className = 'item';
    const contact = isAdmin ? decrypt(it.contact) : '[Encrypted]';
    const desc = isAdmin ? decrypt(it.description) : '[Encrypted]';
    div.innerHTML = `
      ${it.photo ? `<img class="thumb" src="${it.photo}" alt="">` : `<div class="thumb"></div>`}
      <div style="flex:1">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <div><strong>${it.name}</strong><br><small>${it.category} • ${it.location}</small></div>
          <div><span class="badge">${it.status}</span><br><small>${it.date}</small></div>
        </div>
        <p>${desc}</p>
        <div>Contact: ${contact}</div>
      </div>
    `;
    listEl.appendChild(div);
  });
}

document.getElementById('admin-view').addEventListener('click', () => {
  const pass = prompt('Enter admin password:');
  if (pass === SECRET_KEY) renderItems(true);
  else alert('❌ Incorrect password');
});

form.addEventListener('submit', handleSubmit);
searchEl.addEventListener('input', () => renderItems());
filterStatusEl.addEventListener('change', () => renderItems());
document.getElementById('clear-all').addEventListener('click', () => {
  if (confirm('Clear all saved items?')) {
    localStorage.removeItem(FORM_KEY);
    renderItems();
  }
});

renderItems();

