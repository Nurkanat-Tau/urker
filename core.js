// Общее: хранение, связь с Google, очередь операций (работает без интернета), окна, формат.
'use strict';

const CFG = window.SHOE_CONFIG || {};
const TZ_H = CFG.tzHours || 5;
const DAY = 864e5;

const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};

const App = {
  api: '',
  token: LS.get('ss-token', ''),
  me: LS.get('ss-me', null),
  lang: LS.get('ss-lang', CFG.lang || 'ru'),
  server: LS.get('ss-state', null),   // последнее состояние с сервера
  queue: LS.get('ss-queue', []),      // ещё не отправленные операции
  failed: LS.get('ss-failed', []),    // операции, которые сервер отклонил
  state: null,                        // server + очередь (то, что видит человек)
  net: 'idle', netErr: '', lastOk: LS.get('ss-last-ok', 0),
  tab: null, ui: {},
};

// ─── текст и формат ──────────────────────────────────────

function t(key, vars) {
  const d = (window.I18N && I18N[App.lang]) || {};
  let s = d[key];
  if (s == null) s = (I18N.ru && I18N.ru[key]) != null ? I18N.ru[key] : key;
  if (typeof s === 'function') return s(vars || {});
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
  return s;
}

function h(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function money(n, noSign) {
  const v = Math.round(Number(n) || 0);
  const s = Math.abs(v).toLocaleString('ru-RU').replace(/\s/g, ' ');
  return (v < 0 ? '−' : '') + s + (noSign ? '' : ' ₸');
}

function plural(n, forms) { // forms: [1, 2-4, 5+] — для русского; в казахском одна форма
  n = Math.abs(n) % 100; const n1 = n % 10;
  if (n > 10 && n < 20) return forms[2];
  if (n1 > 1 && n1 < 5) return forms[1];
  if (n1 === 1) return forms[0];
  return forms[2];
}
function pairs(n) { return n + ' ' + (App.lang === 'kk' ? 'жұп' : plural(n, ['пара', 'пары', 'пар'])); }

function dayOf(ts) { return new Date(Number(ts) + TZ_H * 3600e3).toISOString().slice(0, 10); }
function dayStart(day) { return Date.parse(day + 'T00:00:00Z') - TZ_H * 3600e3; }
function addDays(day, n) { return dayOf(dayStart(day) + n * DAY + 3600e3); }
function today() { return dayOf(Date.now()); }
function timeOf(ts) { const d = new Date(Number(ts) + TZ_H * 3600e3); return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0'); }
function dateLabel(day, withYear) {
  const [y, m, d] = day.split('-').map(Number);
  const months = t('months').split(',');
  return d + ' ' + months[m - 1] + (withYear ? ' ' + y : '');
}
function whenLabel(ts) {
  const d = dayOf(ts), td = today();
  const dl = d === td ? t('today') : d === addDays(td, -1) ? t('yesterday') : dateLabel(d);
  return dl + ', ' + timeOf(ts);
}
function sizeSort(a, b) { return (Number(a) - Number(b)) || String(a).localeCompare(String(b)); }
function sizesBetween(from, to) {
  const a = Number(from), b = Number(to), out = [];
  if (!isFinite(a) || !isFinite(b) || b < a || b - a > 30) return out;
  for (let s = a; s <= b; s++) out.push(String(s));
  return out;
}
function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }

// ─── значки ──────────────────────────────────────────────

const ICONS = {
  tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  today: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  box: '<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  layers: '<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h2M7 17h2"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
  more: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
  cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9.5v5M18 9.5v5"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4"/>',
  share: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>',
};
function icon(name, cls) { return '<svg class="i ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[name] || '') + '</svg>'; }

// ─── фото моделей (кэш на телефоне) ──────────────────────

const Photos = {
  mem: new Map(),
  key(id) { return new Request(location.origin + '/__photo/' + encodeURIComponent(id)); },
  async load(models) {
    const need = [];
    for (const m of models) {
      if (!m.photo) continue;
      const have = this.mem.get(m.id);
      if (have && have.ts >= m.photo) continue;
      const cached = await this.fromCache(m.id);
      if (cached && cached.ts >= m.photo) { this.mem.set(m.id, cached); continue; }
      need.push(m.id);
    }
    let changed = need.length === 0 ? false : null;
    for (let i = 0; i < need.length; i += 30) {
      try {
        const j = await post({ a: 'photos', t: App.token, ids: need.slice(i, i + 30) });
        if (!j.ok) break;
        for (const id of Object.keys(j.photos || {})) {
          const p = j.photos[id];
          this.mem.set(id, p);
          this.toCache(id, p);
          changed = true;
        }
      } catch (e) { break; }
    }
    return changed;
  },
  async fromCache(id) {
    try {
      if (!window.caches) return null;
      const c = await caches.open('ss-photos');
      const r = await c.match(this.key(id));
      return r ? await r.json() : null;
    } catch (e) { return null; }
  },
  async toCache(id, p) {
    try { if (window.caches) await (await caches.open('ss-photos')).put(this.key(id), new Response(JSON.stringify(p))); } catch (e) {}
  },
  set(id, data) { const p = { data, ts: Date.now() }; this.mem.set(id, p); this.toCache(id, p); },
  html(m, cls) {
    const p = m && this.mem.get(m.id);
    const title = m ? m.name + (m.color ? ' ' + m.color : '') : '';
    if (p && p.data) return '<span class="ph ' + (cls || '') + '"><img src="' + h(p.data) + '" alt="" loading="lazy"></span>';
    // маленькая плитка — инициалы (название + цвет), большая — название целиком
    const label = /thumb/.test(cls || '') ? title.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join('') : title;
    return '<span class="ph ' + (cls || '') + '"><span class="stamp">' + h(label) + '</span></span>';
  },
};

// Сжать фото с камеры до маленькой картинки (≈15 КБ), чтобы оно влезло в ячейку таблицы.
function compressPhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let side = 360, q = 0.72, out = '';
      for (let i = 0; i < 6; i++) {
        const k = Math.min(1, side / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * k)), hh = Math.max(1, Math.round(img.height * k));
        const c = document.createElement('canvas'); c.width = w; c.height = hh;
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh); g.drawImage(img, 0, 0, w, hh);
        out = c.toDataURL('image/jpeg', q);
        if (out.length < 40000) return resolve(out);
        side = Math.round(side * 0.82); q = Math.max(0.5, q - 0.06);
      }
      out.length < 45000 ? resolve(out) : reject(new Error('big'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('img')); };
    img.src = url;
  });
}

// ─── связь с сервером ────────────────────────────────────

function resolveApi() {
  const m = location.hash.match(/api=([^&]+)/);
  if (m) {
    const u = decodeURIComponent(m[1]);
    if (/^https:\/\/script\.google(usercontent)?\.com\/[\w\-\/.]+$/.test(u) || u === '/api') {
      if (u !== LS.get('ss-api', '')) { LS.set('ss-api', u); }
    }
    history.replaceState(null, '', location.pathname + location.search);
  }
  return LS.get('ss-api', '') || CFG.apiUrl || (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '/api' : '');
}

async function post(body, timeout) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout || 30000);
  try {
    const r = await fetch(App.api, {
      method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      signal: ctl.signal, redirect: 'follow', cache: 'no-store',
    });
    if (!r.ok) { const e = new Error('http ' + r.status); e.net = true; throw e; }
    const j = await r.json();
    if (!j.ok && j.err === 'auth' && body.a !== 'login') { logout(true); }
    return j;
  } catch (e) {
    if (e.name === 'AbortError' || e instanceof TypeError) e.net = true;
    throw e;
  } finally { clearTimeout(timer); }
}

let syncing = null, syncAgain = false;
function sync() {
  if (syncing) { syncAgain = true; return syncing; }
  syncing = doSync().finally(() => {
    syncing = null;
    if (syncAgain) { syncAgain = false; sync(); }
  });
  return syncing;
}

async function doSync() {
  if (!App.token || !App.api) return;
  const ops = App.queue.slice(0, 40);
  App.net = 'sending'; renderNet();
  try {
    const body = { a: 'sync', t: App.token, ops };
    if (App.me && App.me.role === 'owner') body.report = Owner.range();
    const j = await post(body, ops.length ? 60000 : 30000);
    if (!App.token) return;
    if (!j.ok) {
      App.net = 'error'; App.netErr = j.err || '';
      if (j.err === 'busy') setTimeout(sync, 4000);
    } else {
      handleResults(ops, j.results || []);
      if (j.me) { App.me = j.me; LS.set('ss-me', j.me); }
      if (j.state) setServer(j.state);
      App.net = 'ok'; App.netErr = ''; App.lastOk = Date.now(); LS.set('ss-last-ok', App.lastOk);
      if (App.queue.length && ops.length === 40) syncAgain = true;
    }
  } catch (e) {
    App.net = e.net ? 'offline' : 'error';
    App.netErr = e.net ? '' : String(e.message || e);
  }
  recompute();
  render();
}

function handleResults(ops, results) {
  const byId = {};
  results.forEach(r => { byId[r.id] = r; });
  const drop = new Set();
  const errors = [];
  ops.forEach(op => {
    const r = byId[op.id];
    if (!r) return;
    if (r.ok) {
      drop.add(op.id);
      if (r.ref) { App.refs = App.refs || {}; App.refs[op.id] = String(r.ref).split(' ')[0]; }
      if (r.model && op.tempId) {
        App.queue.forEach(q => { if (q.model === op.tempId) q.model = r.model; });
        if (App.ui.model === op.tempId) App.ui.model = r.model;
        const ph = Photos.mem.get(op.tempId);
        if (ph) { Photos.mem.set(r.model, ph); Photos.toCache(r.model, ph); }
      }
    } else if (r.fatal) {
      drop.add(op.id);
      errors.push({ op, err: r.err, at: Date.now() });
    } else {
      op.tries = (op.tries || 0) + 1;
      if (op.tries >= 8) { drop.add(op.id); errors.push({ op, err: r.err || 'server', at: Date.now() }); }
    }
  });
  App.queue = App.queue.filter(op => !drop.has(op.id));
  LS.set('ss-queue', App.queue);
  if (errors.length) {
    App.failed = errors.concat(App.failed).slice(0, 30);
    LS.set('ss-failed', App.failed);
    toast(t('err_rejected', { n: errors.length, why: t('err_' + errors[0].err) }), { bad: true, ms: 9000 });
  }
}

function setServer(state) {
  App.server = state;
  if (!LS.set('ss-state', state)) { LS.del('ss-state'); }
  if (state && state.models) Photos.load(state.models).then(ch => { if (ch) render(); });
}

// Добавить операцию: сначала на телефон, потом — на сервер (когда будет связь).
function enqueue(op) {
  op.id = uuid();
  op.ts = Date.now();
  App.queue.push(op);
  if (!LS.set('ss-queue', App.queue)) toast(t('err_storage'), { bad: true });
  recompute();
  render();
  sync();
  return op;
}

function recompute() {
  App.state = App.me && App.me.role === 'owner' ? Owner.applyPending(clone(App.server), App.queue) : Seller.applyPending(clone(App.server), App.queue);
}

// ─── вход / выход ────────────────────────────────────────

async function login(pin) {
  const j = await post({ a: 'login', pin });
  if (!j.ok) return j;
  App.token = j.token; App.me = j.me;
  LS.set('ss-token', j.token); LS.set('ss-me', j.me);
  App.server = null; App.state = null; App.tab = null;
  try { await doSync(); } catch (e) {}
  return j;
}

function logout(expired) {
  if (App.queue.length && !expired && !confirm(t('logout_pending', { n: App.queue.length }))) return;
  App.token = ''; App.me = null; App.server = null; App.state = null;
  ['ss-token', 'ss-me', 'ss-state'].forEach(LS.del);
  if (!expired) { App.queue = []; LS.set('ss-queue', []); }
  closeSheet(true);
  render();
  if (expired) toast(t('err_auth'), { bad: true });
}

// ─── экран ───────────────────────────────────────────────

function render() {
  const root = document.getElementById('app');
  document.documentElement.lang = App.lang === 'kk' ? 'kk' : 'ru';
  if (!App.api) { root.innerHTML = renderSetup(); return; }
  if (!App.token || !App.me) { root.innerHTML = renderLogin(); return; }
  if (!App.state) { root.innerHTML = '<div class="login"><p class="muted">' + h(App.net === 'offline' ? t('net_offline_first') : t('loading')) + '</p>' +
    (App.net === 'offline' || App.net === 'error' ? '<button class="btn" data-act="retry">' + icon('refresh') + h(t('retry')) + '</button>' : '') + '</div>'; return; }
  const scrollY = window.scrollY;
  root.innerHTML = App.me.role === 'owner' ? Owner.render() : Seller.render();
  window.scrollTo(0, scrollY);
  // Окно перерисовываем, только если человек сейчас ничего в нём не печатает.
  if (Sheet.cur) {
    const a = document.activeElement;
    const typing = a && a.closest && a.closest('.sheet') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
    if (!typing) Sheet.refresh();
  }
}

function netState() {
  if (App.net === 'sending') return ['sending', t('net_sending')];
  if (App.queue.length) return [App.net === 'offline' ? 'offline' : 'waiting', t('net_waiting', { n: App.queue.length })];
  if (App.net === 'offline') return ['offline', t('net_offline')];
  if (App.net === 'error') return ['error', t('net_error')];
  return ['ok', t('net_ok')];
}
function netHtml() {
  const [cls, label] = netState();
  return '<button class="net ' + cls + '" data-act="net" id="net">' + h(label) + '</button>';
}
function renderNet() { const el = document.getElementById('net'); if (el) el.outerHTML = netHtml(); }

function langSwitch() {
  return '<div class="lang" role="group" aria-label="' + h(t('language')) + '">' +
    '<button data-act="lang" data-v="kk" aria-pressed="' + (App.lang === 'kk') + '">ҚАЗ</button>' +
    '<button data-act="lang" data-v="ru" aria-pressed="' + (App.lang === 'ru') + '">РУС</button></div>';
}

function renderSetup() {
  return '<div class="login">' + logoSvg() + '<h1>' + h(t('setup_title')) + '</h1>' +
    '<p class="muted" style="max-width:420px;text-align:center">' + h(t('setup_text')) + '</p>' +
    '<label class="field" style="width:100%;max-width:420px"><span>' + h(t('setup_label')) + '</span>' +
    '<input class="input" id="api-url" inputmode="url" placeholder="https://script.google.com/macros/s/…/exec"></label>' +
    '<button class="btn primary" data-act="save-api" style="min-width:200px">' + h(t('save')) + '</button>' + langSwitch() + '</div>';
}

let pinBuf = '';
function renderLogin() {
  const dots = Array.from({ length: Math.max(4, pinBuf.length) }, (_, i) => '<span class="' + (i < pinBuf.length ? 'on' : '') + '"></span>').join('');
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'];
  return '<div class="login">' + logoSvg() + '<h1>' + h(t('app_name')) + '</h1>' +
    '<p class="muted" id="pin-msg" role="status">' + h(App.ui.pinMsg || t('enter_pin')) + '</p>' +
    '<div class="dots" aria-hidden="true">' + dots + '</div>' +
    '<div class="keypad">' + keys.map(k => k === 'del' ? '<button class="ghost" data-act="pin-del" aria-label="' + h(t('erase')) + '">' + h(t('erase')) + '</button>'
      : k === 'ok' ? '<button class="ghost" data-act="pin-ok" style="color:var(--pen);font-weight:500">' + h(t('enter')) + '</button>'
      : '<button data-act="pin" data-v="' + k + '">' + k + '</button>').join('') + '</div>' +
    langSwitch() + '</div>';
}

function logoSvg() {
  return '<svg class="logo" viewBox="0 0 64 64" aria-hidden="true"><rect x="4" y="14" width="56" height="40" rx="6" fill="#DDBF95" stroke="#B98F5C" stroke-width="2"/>' +
    '<rect x="14" y="24" width="36" height="20" rx="3" fill="none" stroke="#3F2A16" stroke-width="2"/><path d="M22 38h20M22 31h12" stroke="#2445B0" stroke-width="3" stroke-linecap="round"/></svg>';
}

// ─── нижняя панель (окно) ────────────────────────────────

const Sheet = {
  cur: null,
  open(name, data) {
    const wasOpen = !!this.cur;
    this.cur = { name, data: data || {} };
    this.refresh(true);
    if (!wasOpen) history.pushState({ sheet: 1 }, '');
  },
  refresh(first) {
    const root = document.getElementById('sheet-root');
    if (!this.cur) { root.innerHTML = ''; return; }
    const fn = SHEETS[this.cur.name];
    if (!fn) { root.innerHTML = ''; return; }
    const prev = root.querySelector('.sheet');
    const scroll = prev ? prev.scrollTop : 0;
    const active = document.activeElement && root.contains(document.activeElement) ? document.activeElement.id : '';
    const out = fn(this.cur.data);
    root.innerHTML = '<div class="overlay" data-act="sheet-bg"><div class="sheet" role="dialog" aria-modal="true" aria-label="' + h(out.title) + '">' +
      '<div class="sheet-head"><h2>' + out.title + '</h2><button class="x" data-act="close" aria-label="' + h(t('close')) + '">' + icon('x') + '</button></div>' +
      out.body + '</div></div>';
    const sh = root.querySelector('.sheet');
    if (!first) sh.scrollTop = scroll;
    if (active) { const el = document.getElementById(active); if (el) { el.focus(); if (el.setSelectionRange && el.type !== 'number' && typeof el.value === 'string') { const n = el.value.length; try { el.setSelectionRange(n, n); } catch (e) {} } } }
    else if (first && out.focus) { const el = document.getElementById(out.focus); if (el) el.focus(); }
    document.body.style.overflow = 'hidden';
  },
  close(fromPop) {
    if (!this.cur) return;
    this.cur = null;
    document.getElementById('sheet-root').innerHTML = '';
    document.body.style.overflow = '';
    if (!fromPop && history.state && history.state.sheet) history.back();
  },
};
const SHEETS = {};
function closeSheet(fromPop) { Sheet.close(fromPop); }
window.addEventListener('popstate', () => { if (Sheet.cur) Sheet.close(true); });

// Простое окно «да/нет» поверх всего
function ask(text, okLabel, opts) {
  return new Promise(resolve => {
    const box = document.createElement('div');
    box.className = 'overlay'; box.style.zIndex = 90;
    box.innerHTML = '<div class="sheet" role="alertdialog" aria-modal="true" style="max-width:440px"><p style="font-size:17px;margin:12px 0 18px">' + h(text) + '</p>' +
      (opts && opts.extra ? opts.extra : '') +
      '<div class="btns"><button class="btn" data-x="0">' + h((opts && opts.cancel) || t('cancel')) + '</button>' +
      '<button class="btn ' + (opts && opts.danger ? 'danger' : 'primary') + '" data-x="1">' + h(okLabel || t('ok')) + '</button></div></div>';
    document.body.appendChild(box);
    box.querySelector('[data-x="1"]').focus();
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-x]');
      if (b || e.target === box) { box.remove(); resolve(b ? b.dataset.x === '1' : false); }
    });
  });
}

let toastTimer = 0;
function toast(text, opts) {
  opts = opts || {};
  const el = document.getElementById('toast');
  el.innerHTML = '<div class="msg' + (opts.bad ? ' bad' : '') + '"><span class="grow">' + h(text) + '</span>' +
    (opts.action ? '<button data-act="toast-action">' + h(opts.action) + '</button>' : '') + '</div>';
  App.toastFn = opts.fn || null;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.innerHTML = ''; App.toastFn = null; }, opts.ms || 4500);
}

// ─── события ─────────────────────────────────────────────

const ACTS = {
  retry() { sync(); },
  net() { Sheet.open('net'); },
  close() { closeSheet(); },
  'sheet-bg'(el, e) { if (e.target === el) closeSheet(); },
  lang(el) {
    App.lang = el.dataset.v; LS.set('ss-lang', App.lang); render();
  },
  'toast-action'() { const fn = App.toastFn; document.getElementById('toast').innerHTML = ''; if (fn) fn(); },
  'save-api'() {
    const v = (document.getElementById('api-url').value || '').trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(v)) { toast(t('setup_bad'), { bad: true }); return; }
    LS.set('ss-api', v); App.api = v; render();
  },
  pin(el) { if (pinBuf.length < 8) pinBuf += el.dataset.v; App.ui.pinMsg = ''; render(); if (pinBuf.length >= 4) tryAutoLogin(); },
  'pin-del'() { pinBuf = pinBuf.slice(0, -1); render(); },
  'pin-ok'() { doLogin(); },
  logout() { logout(false); },
  'clear-failed'() { App.failed = []; LS.set('ss-failed', []); Sheet.refresh(); },
};
const INPUTS = {};

let autoTimer = 0;
function tryAutoLogin() {
  clearTimeout(autoTimer);
  // 4–6 цифр: ждём чуть-чуть, вдруг человек вводит длинный PIN
  autoTimer = setTimeout(doLogin, pinBuf.length >= 6 ? 50 : 900);
}
async function doLogin() {
  clearTimeout(autoTimer);
  if (pinBuf.length < 4) { App.ui.pinMsg = t('pin_short'); render(); return; }
  const pin = pinBuf;
  App.ui.pinMsg = t('checking'); render();
  try {
    const j = await login(pin);
    pinBuf = '';
    if (!j.ok) App.ui.pinMsg = j.err === 'locked' ? t('pin_locked') : t('pin_wrong');
    else App.ui.pinMsg = '';
  } catch (e) {
    App.ui.pinMsg = t('net_offline_login');
  }
  render();
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACTS[el.dataset.act];
  if (fn) { if (el.tagName === 'A' && el.getAttribute('href') === '#') e.preventDefault(); fn(el, e); }
});
document.addEventListener('input', e => {
  const el = e.target.closest('[data-in]');
  if (el && INPUTS[el.dataset.in]) INPUTS[el.dataset.in](el, e);
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]');
  if (el && INPUTS[el.dataset.change]) INPUTS[el.dataset.change](el, e);
});
document.addEventListener('keydown', e => {
  if (!App.token && App.api && !Sheet.cur) {
    if (/^\d$/.test(e.key)) { ACTS.pin({ dataset: { v: e.key } }); }
    else if (e.key === 'Backspace') ACTS['pin-del']();
    else if (e.key === 'Enter') doLogin();
  }
  if (e.key === 'Escape' && Sheet.cur) closeSheet();
});

// Окно «связь»: что не отправлено, что отклонено
SHEETS.net = function () {
  const [, label] = netState();
  const q = App.queue, f = App.failed;
  let body = '<p class="note' + (q.length ? ' warn' : ' ok') + '">' + h(label) + (App.lastOk ? '. ' + h(t('net_last', { when: whenLabel(App.lastOk) })) : '') + '</p>';
  body += '<p class="muted small">' + h(t('net_explain')) + '</p>';
  if (q.length) body += '<h3>' + h(t('net_queue')) + '</h3><div class="list">' + q.map(op => '<div class="item"><div class="grow"><div class="t">' + h(opLabel(op)) + '</div><div class="s">' + h(whenLabel(op.ts)) + '</div></div></div>').join('') + '</div>';
  if (f.length) body += '<h3>' + h(t('net_failed')) + '</h3><div class="list">' + f.map(x => '<div class="item"><div class="grow"><div class="t">' + h(opLabel(x.op)) + '</div><div class="s bad">' + h(t('err_' + x.err)) + '</div></div></div>').join('') + '</div>' +
    '<button class="btn link" data-act="clear-failed">' + h(t('clear_list')) + '</button>';
  body += '<div class="foot"><button class="btn primary block" data-act="retry">' + icon('refresh') + h(t('sync_now')) + '</button></div>';
  return { title: h(t('net_title')), body };
};

function opLabel(op) {
  const m = App.state && App.state.models ? App.state.models.find(x => x.id === op.model) : null;
  const name = m ? m.name + (m.color ? ' ' + m.color : '') : op.newModel ? op.newModel.name : '';
  switch (op.op) {
    case 'sale': return t('op_sale', { name, size: op.size, sum: money(op.price) });
    case 'cancel': return t('op_cancel');
    case 'return': return t('op_return');
    case 'intake': return t('op_intake', { name });
    case 'cash': return t(op.kind === 'expense' ? 'op_expense' : 'op_handover', { sum: money(op.amount) });
    case 'demand': return t('op_demand', { name: name || op.note || '' });
    case 'count': return t('op_count', { name });
    default: return t('op_other');
  }
}

// ─── запуск ──────────────────────────────────────────────

function start() {
  App.api = resolveApi();
  recompute();
  render();
  if (App.token) {
    if (App.server && App.server.models) Photos.load(App.server.models).then(ch => { if (ch) render(); });
    sync();
  }
  setInterval(() => {
    if (document.visibilityState === 'visible' && App.token && navigator.onLine !== false) sync();
  }, App.me && App.me.role === 'owner' ? 120000 : 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && App.token) sync(); });
  window.addEventListener('online', () => { if (App.token) sync(); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
