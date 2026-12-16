// Общее: хранение, связь с сервером, очередь операций (работает без интернета), вход, окна, формат.
'use strict';

const CFG = window.SHOE_CONFIG || {};
const APP_VERSION = '2.2.7';
const TZ_H = CFG.tzHours || 5;
const DAY = 864e5;
const PIN_LEN = 6;
const LOCK_AFTER = { owner: 12 * 3600e3, seller: 7 * DAY }; // не пользовались столько — снова спросить PIN
const POLL = { owner: 180e3, seller: 90e3 };
const BATCH = 40;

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
  serverKey: '',                      // отпечаток состояния — перерисовываем, только если что-то изменилось
  queue: [],                          // ещё не отправленные операции ЭТОГО человека
  failed: [],                         // операции, которые сервер отклонил
  sending: new Set(),                 // id операций, которые сейчас в пути
  refs: LS.get('ss-refs', {}),        // id операции → номер документа (S-0012)
  state: null,                        // server + очередь (то, что видит человек)
  net: 'idle', netErr: '', lastOk: LS.get('ss-last-ok', 0), serverVersion: '', clockOff: LS.get('ss-clock-off', 0),
  active: LS.get('ss-active', Date.now()), locked: false,
  tab: null, ui: {},
};

// ─── очередь — у каждого человека своя ─────────────────────
// Записи Айгерим уходят только с её входом, даже если на этом телефоне потом вошёл Ерлан.

const Q = {
  key: id => 'ss-queue:' + id,
  fkey: id => 'ss-failed:' + id,
  base: [],   // id операций, какими мы их последний раз прочитали/записали (чтобы видеть изменения из другой вкладки)
  load() {
    if (!App.me) { App.queue = []; App.failed = []; Q.base = []; return; }
    App.queue = LS.get(Q.key(App.me.id), []);
    App.failed = LS.get(Q.fkey(App.me.id), []);
    Q.base = App.queue.map(o => o.id);
    Q.fbase = App.failed.map(Q.fid);
  },
  fid: x => (x && x.op && x.op.id) || (x && (x.at + ':' + x.err)) || '',
  fbase: [],
  // то, что другая вкладка добавила в «Не записалось» после нашего последнего чтения, — берём к себе
  freshFailed() {
    if (!App.me) return false;
    const disk = LS.get(Q.fkey(App.me.id), []);
    if (!Array.isArray(disk)) return false;
    const known = new Set(Q.fbase), mine = new Set(App.failed.map(Q.fid));
    const extra = disk.filter(x => !known.has(Q.fid(x)) && !mine.has(Q.fid(x)));
    Q.fbase = disk.map(Q.fid);
    if (!extra.length) return false;
    App.failed = capFailed(extra.concat(App.failed));
    return true;
  },
  // Приложение могли открыть второй раз (значок + вкладка браузера). Перед записью берём то,
  // что добавила или уже отправила другая вкладка, — иначе одна вкладка затрёт записи другой.
  fresh() {
    if (!App.me) return false;
    const disk = LS.get(Q.key(App.me.id), []);
    if (!Array.isArray(disk)) return false;
    const base = new Set(Q.base), diskIds = new Set(disk.map(o => o.id)), mine = new Set(App.queue.map(o => o.id));
    const added = disk.filter(o => !base.has(o.id) && !mine.has(o.id));
    const removed = new Set(Q.base.filter(id => !diskIds.has(id) && !App.sending.has(id)));
    Q.base = disk.map(o => o.id);
    if (!added.length && !removed.size) return false;
    App.queue = App.queue.filter(o => !removed.has(o.id)).concat(added).sort((a, b) => (a.ts || 0) - (b.ts || 0));
    return true;
  },
  save() {
    if (!App.me) return true;
    Q.fresh();
    const ok = LS.set(Q.key(App.me.id), App.queue);
    Q.base = App.queue.map(o => o.id);
    Q.index();
    return ok;
  },
  saveFailed() { if (!App.me) return; Q.freshFailed(); LS.set(Q.fkey(App.me.id), App.failed); Q.fbase = App.failed.map(Q.fid); },
  // кто ещё ждёт отправки на этом телефоне (показываем на экране входа)
  index() {
    const idx = LS.get('ss-pending', {});
    if (App.me) { if (App.queue.length) idx[App.me.id] = { name: App.me.name, n: App.queue.length }; else delete idx[App.me.id]; }
    LS.set('ss-pending', idx);
    return idx;
  },
  others() {
    const idx = LS.get('ss-pending', {});
    return Object.keys(idx).filter(id => !App.me || id !== App.me.id).map(id => idx[id]).filter(x => x && x.n > 0);
  },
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
// код ошибки может нести подробность после двоеточия: sheet_changed:Продажи
function errText(code) {
  code = String(code || '');
  const i = code.indexOf(':'), k = 'err_' + (i > 0 ? code.slice(0, i) : code);
  const s = t(k, { sheet: i > 0 ? code.slice(i + 1) : '' });
  return s === k ? t('err_unknown') : s;
}

function h(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function money(n, noSign) {
  const v = Math.round(Number(n) || 0);
  // неразрывные пробелы: «1 250 000 ₸» не разрывается на две строки
  const s = Math.abs(v).toLocaleString('ru-RU').replace(/\s/g, '\u00a0');
  return (v < 0 ? '−' : '') + s + (noSign ? '' : '\u00a0₸');
}
function signedMoney(n) { return (n > 0 ? '+' : '') + money(n); }
// размер как на сервере (sizeVal_): 36, 36.5, «36,0» → 36; буквенные — до 6 знаков; иначе ''
// размер, который вводят руками («Другой размер»): 15–50 и половинки, «38-39» или до 4 букв (S, XL).
// Опечатки «8», «360», «38A» не принимаем — иначе появится отдельный «размер» с остатком (как на сервере, sizeOk_)
function normSize(v) {
  const s = String(v == null ? '' : v).trim().replace(',', '.').replace(/^(\d{1,2})\.0$/, '$1');
  if (/^\d{1,2}(\.5)?$/.test(s)) { const n = Number(s); return n >= 15 && n <= 50 ? String(n) : ''; }
  const r = s.match(/^(\d{2})[-\/](\d{2})$/);
  if (r) return +r[1] >= 15 && +r[2] <= 50 && +r[1] < +r[2] ? s : '';
  if (/^[A-Za-zА-Яа-яЁё]{1,4}$/.test(s)) return s.toUpperCase();
  return '';
}
// оплата частями: продажа «наличными» с частью «из них Kaspi» (у возврата обе суммы отрицательные)
// обмен размера: возврат ↔ новая пара (сервер: ref новой пары = номер возврата; без связи — q:<номер операции возврата>)
function exchangePair(list, x) {
  if (!x || !list) return null;
  const live = y => !/^Отмен/.test(y.status || '');
  if (x.qty < 0) return list.find(y => y.qty > 0 && y.ref && y.ref === x.id && live(y)) || null;
  if (x.qty > 0 && x.ref) return list.find(y => y.id === x.ref && y.qty < 0 && live(y)) || null;
  return null;
}
function cashPart(x) { return x.pay === 'cash' ? x.sum - (Number(x.kaspi) || 0) : 0; }
function kaspiPart(x) { return x.sum - cashPart(x); }
function payLabel(x) { return x.pay === 'cash' && x.kaspi ? t('pay_split_n', { cash: money(Math.abs(cashPart(x))), kaspi: money(Math.abs(x.kaspi)) }) : t('pay_' + x.pay); }
// поле суммы: пусто → '', иначе как digits() («7 000,50» → 7000)
function amountIn(v) { return String(v == null ? '' : v).trim() === '' ? '' : digits(v); }
function digits(v) { return Number(String(v == null ? '' : v).replace(/\s/g, '').replace(/[.,]\d{1,2}$/, '').replace(/\D/g, '')) || 0; }
// поиск: без регистра, «ё» = «е», каждое слово отдельно (порядок слов не важен)
function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/ё/g, 'е'); }
function textMatch(hay, q) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  hay = norm(hay);
  return words.every(w => hay.includes(w));
}

function plural(n, forms) { // forms: [1, 2-4, 5+] — для русского; в казахском одна форма
  n = Math.abs(n) % 100; const n1 = n % 10;
  if (n > 10 && n < 20) return forms[2];
  if (n1 > 1 && n1 < 5) return forms[1];
  if (n1 === 1) return forms[0];
  return forms[2];
}
function pairs(n) { return n + ' ' + (App.lang === 'kk' ? 'жұп' : plural(n, ['пара', 'пары', 'пар'])); }

function dayOf(ts) { return new Date(Number(ts) + TZ_H * 3600e3).toISOString().slice(0, 10); }
function dayStart(day) { return Date.parse(day + 'T00:00:00Z') - TZ_H * 3600e3; }
function addDays(day, n) { return dayOf(dayStart(day) + n * DAY + 3600e3); }
function today() { return dayOf(Date.now()); }
// «сегодня» по часам сервера: телефон может спешить или отставать (важно около полуночи)
function serverToday() { return dayOf(Date.now() + (Number(App.clockOff) || 0)); }
function timeOf(ts) { const d = new Date(Number(ts) + TZ_H * 3600e3); return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0'); }
function dateLabel(day, withYear) {
  const [y, m, d] = day.split('-').map(Number);
  const months = t('months').split(',');
  return d + ' ' + months[m - 1] + (withYear ? ' ' + y : '');
}
function whenLabel(ts) {
  const d = dayOf(ts), td = today();
  const dl = d === td ? t('today') : d === addDays(td, -1) ? t('yesterday') : dateLabel(d);
  return dl + ', ' + timeOf(ts);
}
function agoLabel(ts) {
  const min = Math.floor((Date.now() - ts) / 60000);
  if (min < 2) return t('just_now');
  if (min < 60) return t('min_ago', { n: min });
  return whenLabel(ts);
}
function sizeSort(a, b) { return (Number(a) - Number(b)) || String(a).localeCompare(String(b)); }
function sizesBetween(from, to) {
  const a = Number(String(from).replace(',', '.')), b = Number(String(to).replace(',', '.')), out = [];
  if (!isFinite(a) || !isFinite(b) || !a || b < a || b - a > 30) return out;
  if (a !== Math.ceil(a)) out.push(String(a)); // «от 36,5» — первый размер 36.5, дальше целые
  for (let s = Math.ceil(a); s <= b; s++) out.push(String(s));
  if (b !== Math.floor(b) && b !== a) out.push(String(b)); // «до 41,5»
  return out;
}
function uuid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  const b = new Uint8Array(16); (window.crypto || {}).getRandomValues ? crypto.getRandomValues(b) : b.forEach((_, i) => { b[i] = Math.random() * 256; });
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}
function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
function isCancelled(x) { return /^Отмен/.test(x.status || ''); }
function isReturned(x) { return /^Возврат/.test(x.status || ''); }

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
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  count: '<path d="M4 7h16M4 12h16M4 17h10"/><path d="M17 15l2 2 3-4"/>',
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
    let changed = false;
    for (let i = 0; i < need.length; i += 30) {
      try {
        const j = await post({ a: 'photos', t: App.token, ids: need.slice(i, i + 30) });
        if (!j.ok) break;
        for (const id of Object.keys(j.photos || {})) {
          const p = j.photos[id];
          if (!/^data:image\/(jpeg|webp|png);base64,/.test(String(p.data || ''))) continue;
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
async function compressPhoto(file) {
  if (!file || (file.type && !/^image\//.test(file.type))) throw new Error('img');
  if (window.createImageBitmap) {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const out = shrinkPhoto(bmp, bmp.width, bmp.height);
      if (bmp.close) bmp.close();
      if (out) return out;
    } catch (e) { /* старый браузер — ниже через <img> */ }
  }
  return compressPhotoImg(file);
}
function shrinkPhoto(src, W, H) {
  let side = 360, q = 0.72, out = '';
  for (let i = 0; i < 6; i++) {
    const k = Math.min(1, side / Math.max(W, H));
    const w = Math.max(1, Math.round(W * k)), hh = Math.max(1, Math.round(H * k));
    const c = document.createElement('canvas'); c.width = w; c.height = hh;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh); g.drawImage(src, 0, 0, w, hh);
    out = c.toDataURL('image/jpeg', q);
    if (out.length < 40000) return out;
    side = Math.round(side * 0.82); q = Math.max(0.5, q - 0.06);
  }
  return out.length < 45000 ? out : '';
}
function compressPhotoImg(file) {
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

// Адрес сервера вшит в приложение (config.js). Ссылок и ручной настройки нет:
// человек открывает сайт и вводит PIN.
function resolveApi() {
  LS.del('ss-api'); // старая версия запоминала адрес из ссылки — больше не используем
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return '/api';
  const u = String(CFG.apiUrl || '').trim();
  return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u) ? u : '';
}

async function post(body, timeout, signal) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout || 30000);
  if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', () => ctl.abort()); }
  try {
    const r = await fetch(App.api, {
      method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      signal: ctl.signal, redirect: 'follow', cache: 'no-store', credentials: 'omit',
    });
    if (!r.ok) { const e = new Error('http ' + r.status); e.net = true; throw e; }
    let j;
    try { j = await r.json(); } catch (e) { const e2 = new Error('bad_response'); e2.net = false; throw e2; }
    if (j && j.version) App.serverVersion = j.version;
    if (j && !j.ok && j.err === 'auth' && body.a !== 'login' && body.a !== 'logout' && body.t === App.token) sessionEnded();
    return j || {};
  } catch (e) {
    if (e.name === 'AbortError' || e instanceof TypeError) e.net = true;
    throw e;
  } finally { clearTimeout(timer); }
}

let syncing = null, syncAgain = false, busyTimer = 0, syncCtl = null;
function sync() {
  if (syncing) { syncAgain = true; return syncing; }
  syncing = doSync().finally(() => {
    syncing = null;
    if (syncAgain) { syncAgain = false; sync(); }
  });
  return syncing;
}

async function doSync() {
  if (!App.token || !App.api || !App.me) return;
  const token = App.token, me = App.me.id;
  if (Q.fresh()) { recompute(); render(); }
  const orphans = failOrphans();
  if (orphans.length) {
    App.failed = capFailed(orphans.concat(App.failed)); Q.save(); Q.saveFailed(); recompute(); render();
    toast(t('err_rejected', { n: orphans.length, why: errText('model_failed') }), { bad: true, ms: 9000, action: t('details'), fn: () => Sheet.open('net') });
  }
  const ops = App.queue.slice(0, BATCH);
  ops.forEach(op => App.sending.add(op.id));
  // ответ может потеряться, а запись — остаться на сервере: такую операцию отменяем только через сервер
  if (ops.some(op => !op.sent)) { ops.forEach(op => { op.sent = 1; }); Q.save(); }
  const prevNet = App.net;
  App.net = 'sending'; renderNet();
  let changed = false;
  const ctl = new AbortController(); syncCtl = ctl;
  try {
    const body = { a: 'sync', t: token, ops, sentAt: Date.now() };
    if (App.me.role === 'owner') body.report = Owner.range();
    const j = await post(body, ops.length ? 60000 : 30000, ctl.signal);
    if (App.token !== token || !App.me || App.me.id !== me) return; // пока ждали ответа, человек вышел
    if (!j.ok) {
      App.net = 'error'; App.netErr = j.err || '';
      if (j.err === 'busy') { clearTimeout(busyTimer); busyTimer = setTimeout(sync, 4000 + Math.random() * 3000); }
    } else {
      const n0 = App.queue.length;
      if (handleResults(ops, j.results || [])) changed = true;
      const moved = App.queue.length < n0;
      if (j.me) { App.me = Object.assign({}, App.me, j.me); LS.set('ss-me', App.me); }
      if (j.state) changed = setServer(j.state) || changed;
      countRecheck(ops);
      App.net = 'ok'; App.netErr = ''; App.lastOk = Date.now(); LS.set('ss-last-ok', App.lastOk);
      // следующая пачка — сразу, но только если эта продвинулась (иначе — по таймеру, без бесконечного круга)
      if (App.queue.length && ops.length === BATCH && moved) syncAgain = true;
    }
  } catch (e) {
    if (App.token !== token || !App.me || App.me.id !== me) return; // вход сменился — этот ответ уже не нужен
    App.net = e.net ? 'offline' : 'error';
    App.netErr = e.net ? '' : String(e.message || e);
  } finally {
    ops.forEach(op => App.sending.delete(op.id));
    if (syncCtl === ctl) syncCtl = null;
  }
  // у владельца без связи экран переключается на сохранённые данные с пометкой (и обратно) — перерисовать
  const staleFlip = App.me && App.me.role === 'owner' && typeof Owner !== 'undefined' && Owner.stale() !== !!Owner._stale;
  if (changed || !App.state || staleFlip) { recompute(); render(); }
  else if (App.net !== prevNet || ops.length) renderNet();
}

// пересчёт кассы записан: сервер сверил его со свежими записями — если вышло не то, что видел продавец, сказать
function countRecheck(ops) {
  const lc = App.server && App.server.cash && App.server.cash.lastCount;
  if (!lc) return;
  const op = ops.find(o => o.op === 'cash' && o.kind === 'count' && o.seen != null && App.refs[o.id] && App.refs[o.id] === lc.id);
  if (op && lc.diff !== op.seen) toast(t('count_recheck', { diff: lc.diff, sum: money(Math.abs(lc.diff)) }), { bad: lc.diff < 0, ms: 12000 });
}

// Ответ сервера по каждой операции: записано / отклонено (насовсем) / сбой (повторим).
// «Не записалось»: неотправленные (сбой, отложено) не обрезаются никогда, отклонённые — до 30 последних
const UNSENT_ERR = /^(busy|server|wait)$/;
function capFailed(list) { let n = 0; return list.filter(x => UNSENT_ERR.test(x.err) || ++n <= 30); }

// Приход новой модели отклонён — её продажи и прочие записи не будут приняты никогда: сразу в «Не записалось».
// Также подбираем «сирот»: запись про модель new-…, чьего прихода нет ни в очереди, ни среди отложенных.
function failOrphans(extraDead) {
  const alive = new Set();
  App.queue.forEach(q => { if (q.tempId) alive.add(q.tempId); });
  App.failed.forEach(x => { if (x.op && x.op.tempId && UNSENT_ERR.test(x.err)) alive.add(x.op.tempId); });
  (extraDead || []).forEach(id => alive.delete(id));
  const dead = App.queue.filter(q => !q.tempId && /^new-/.test(String(q.model || '')) && !alive.has(q.model) && !App.sending.has(q.id));
  if (!dead.length) return [];
  const ids = new Set(dead.map(q => q.id));
  App.queue = App.queue.filter(q => !ids.has(q.id));
  return dead.map(q => ({ op: noPin(q), err: 'model_failed', at: Date.now() }));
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
      if (r.ref) App.refs[op.id] = String(r.ref).split(' ')[0];
      // свой PIN сменили: старый больше не должен открывать телефон без связи (новый считается в фоне)
      if (op.op === 'person' && op.person && op.person.pin && App.me && op.person.id === App.me.id) { LS.del('ss-pinv:' + App.me.id); savePinCheck(App.me.id, op.person.pin); }
      if (r.model && op.tempId) {
        App.queue.forEach(q => { if (q.model === op.tempId) q.model = r.model; });
        App.failed.forEach(x => { if (x.op && x.op.model === op.tempId) x.op.model = r.model; });
        if (App.ui.model === op.tempId) App.ui.model = r.model;
        if (Sheet.cur && Sheet.cur.data) {
          if (Sheet.cur.data.model === op.tempId) Sheet.cur.data.model = r.model;
          if (Sheet.cur.data.id === op.tempId) Sheet.cur.data.id = r.model;
        }
        const ph = Photos.mem.get(op.tempId);
        if (ph) { Photos.mem.set(r.model, ph); Photos.toCache(r.model, ph); }
      }
    } else if (r.fatal) {
      drop.add(op.id);
      errors.push({ op: noPin(op), err: r.err, at: Date.now() });
    } else {
      // сбой на сервере: операция остаётся в очереди и уйдёт со следующей попыткой — ничего не теряем
      const q = App.queue.find(x => x.id === op.id);
      if (q) { q.tries = (q.tries || 0) + 1; q.lastErr = r.err || 'server'; }
    }
  });
  if (!drop.size && !errors.length) { Q.save(); return false; }
  App.queue = App.queue.filter(op => !drop.has(op.id));
  const deadTemp = ops.filter(op => op.tempId && byId[op.id] && !byId[op.id].ok && byId[op.id].fatal).map(op => op.tempId);
  if (deadTemp.length) errors.push.apply(errors, failOrphans(deadTemp));
  Q.save();
  // номера документов храним недолго — они нужны только для быстрой отмены
  const keys = Object.keys(App.refs);
  if (keys.length > 200) keys.slice(0, keys.length - 200).forEach(k => delete App.refs[k]);
  LS.set('ss-refs', App.refs);
  if (errors.length) {
    App.failed = capFailed(errors.concat(App.failed));
    Q.saveFailed();
    toast(t('err_rejected', { n: errors.length, why: errText(errors[0].err) }), { bad: true, ms: 9000, action: t('details'), fn: () => Sheet.open('net') });
  }
  return true;
}

// PIN в списке «не записалось» не храним
function noPin(op) {
  if (!op || !op.person || !op.person.pin) return op;
  const c = clone(op); delete c.person.pin; c.pinDropped = 1; return c;
}

function stateKey(state) {
  if (!state) return '';
  const copy = Object.assign({}, state);
  delete copy.now;
  return JSON.stringify(copy);
}

function setServer(state) {
  // разница часов телефона и сервера (для «какой сейчас день» без связи); сохраняется — нужна и после перезапуска
  if (state && state.now > 0) { App.clockOff = state.now - Date.now(); LS.set('ss-clock-off', App.clockOff); }
  const key = stateKey(state);
  if (key === App.serverKey && App.server) return false;
  App.server = state; App.serverKey = key;
  if (!LS.set('ss-state', state)) LS.del('ss-state');
  if (state && state.models) Photos.load(state.models).then(ch => { if (ch) render(); });
  return true;
}

// Добавить операцию: сначала на телефон, потом — на сервер (когда будет связь).
function enqueue(op) {
  op.id = uuid();
  op.ts = Date.now();
  op.by = App.me.id;
  App.queue.push(op);
  if (!Q.save()) toast(t('err_storage'), { bad: true });
  recompute();
  render();
  sync();
  return op;
}

// Убрать ещё не отправленную операцию. Если она уже в пути — вернуть false.
function unqueue(opId, force) {
  if (App.sending.has(opId)) return false;
  const i = App.queue.findIndex(q => q.id === opId);
  if (i < 0) return false;
  if (App.queue[i].sent && !force) return false; // уже уходила на сервер — могла записаться
  App.queue.splice(i, 1);
  Q.save(); recompute(); render();
  return true;
}

function recompute() {
  if (!App.me || !App.server) { App.state = null; return; }
  App.state = App.me.role === 'owner' ? Owner.applyPending(clone(App.server), App.queue) : Seller.applyPending(clone(App.server), App.queue);
}

// ─── вход, выход, блокировка ─────────────────────────────

function deviceLabel() {
  const ua = navigator.userAgent || '';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /YaBrowser/.test(ua) ? 'Яндекс' : /SamsungBrowser/.test(ua) ? 'Samsung' : /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' :
    /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  const m = ua.match(/Android [\d.]+; ([^;)]+)\)/);
  const model = m && !/^K$/.test(m[1].trim()) ? m[1].trim() : '';
  const app = window.matchMedia && matchMedia('(display-mode: standalone)').matches ? ' (' + t('as_app') + ')' : '';
  return ([model || os, br].filter(Boolean).join(', ') || 'Браузер') + app;
}

// случайный номер этого телефона (не меняется при выходе): по нему сервер узнаёт телефон, с которого уже входили,
// и чужие неверные PIN не закрывают на нём вход
function deviceId() {
  let id = LS.get('ss-dev', '');
  if (!/^[0-9a-f]{32}$/.test(id)) { id = uuid().replace(/-/g, '').toLowerCase().slice(0, 32).padEnd(32, '0'); LS.set('ss-dev', id); }
  return id;
}

async function login(pin) {
  let j;
  if (App.token && App.locked && App.me && !App.ui.notMe) {
    j = await post({ a: 'unlock', t: App.token, pin, device: deviceLabel(), dev: deviceId() });
    if (!j.ok && j.err === 'auth') { endSession(); return { ok: false, err: 'unlock_auth' }; }
    if (!j.ok && j.err === 'unknown_action') j = await post({ a: 'login', pin, device: deviceLabel(), dev: deviceId() }); // старый сервер
  } else j = await post({ a: 'login', pin, device: deviceLabel(), dev: deviceId() });
  if (!j.ok) return j;
  savePinCheck(j.me && j.me.id, pin);
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {}
  const prev = App.me;
  const oldToken = App.token;
  App.token = j.token; App.me = j.me;
  LS.set('ss-token', j.token); LS.set('ss-me', j.me);
  // тот же человек после блокировки — оставляем экран; другой — всё с чистого листа
  if (!prev || prev.id !== j.me.id || prev.role !== j.me.role || (prev.spot || '') !== (j.me.spot || '')) { App.server = null; App.serverKey = ''; App.state = null; App.tab = null; App.ui = {}; LS.del('ss-state'); }
  if (oldToken && oldToken !== j.token) postLogout(oldToken);
  flushLogouts();
  Q.load();
  migrateLegacy();
  App.locked = false; markActive(true);
  recompute();
  // Пока экран был закрыт, могла идти отправка со старым входом. Её прерываем и ждём, чтобы одни и те же
  // записи не ушли двумя запросами сразу (сервер повторы отсеет, но «отменить» тогда может не сработать).
  if (syncing) { if (syncCtl) syncCtl.abort(); try { await syncing; } catch (e) {} }
  sync(); // не ждём: экран открывается сразу, данные подтянутся
  return j;
}

async function pinCheckHash(pin, salt) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 120000 }, key, 256);
  return Array.from(new Uint8Array(bits), b => b.toString(16).padStart(2, '0')).join('');
}
async function savePinCheck(id, pin) {
  try {
    if (!id || !(window.crypto && crypto.subtle)) return;
    const salt = uuid();
    LS.set('ss-pinv:' + id, { salt, hash: await pinCheckHash(pin, salt), tries: 0 });
  } catch (e) {}
}
// noCount: вводит, возможно, другой человек («Это не я») — его неверный PIN не тратит попытки хозяина телефона
async function offlineUnlock(pin, noCount) {
  if (!App.me || !App.token || !(window.crypto && crypto.subtle)) return null;
  const key = 'ss-pinv:' + App.me.id, v = LS.get(key, null);
  if (!v || !v.salt) return null;
  if ((v.tries || 0) >= 5) return 'locked';
  if (await pinCheckHash(pin, v.salt) === v.hash) { v.tries = 0; LS.set(key, v); return true; }
  if (!noCount) { v.tries = (v.tries || 0) + 1; LS.set(key, v); }
  return false;
}

// Старая версия (1.x) хранила одну очередь на телефон. Переносим её первому, кто войдёт, —
// так она и уходила раньше; отклонённое сервером будет видно в «Связь и отправка».
function migrateLegacy() {
  if (!App.me) return;
  const legacy = LS.get('ss-queue', null), lf = LS.get('ss-failed', null);
  if (Array.isArray(legacy) && legacy.length) {
    const have = new Set(App.queue.map(o => o.id));
    App.queue = App.queue.concat(legacy.filter(op => op && op.id && !have.has(op.id)).map(op => Object.assign({ by: App.me.id }, op)));
    Q.save();
  }
  if (Array.isArray(lf) && lf.length) { App.failed = capFailed(lf.concat(App.failed)); Q.saveFailed(); }
  if (legacy != null) LS.del('ss-queue');
  if (lf != null) LS.del('ss-failed');
}

// Закрыть вход на сервере. Нет связи — запомним и отправим при следующей связи (иначе вход висит в «Входы» 60 дней).
function postLogout(token) {
  if (!token || !App.api) return;
  post({ a: 'logout', t: token }, 8000).catch(() => { const l = LS.get('ss-logout-pending', []); if (!l.includes(token)) LS.set('ss-logout-pending', l.concat(token).slice(-10)); });
}
function flushLogouts() {
  const l = LS.get('ss-logout-pending', []);
  if (!Array.isArray(l) || !l.length || !App.api) return;
  LS.del('ss-logout-pending');
  l.forEach(postLogout);
}

async function logout() {
  const n = App.queue.length;
  const ok = await ask(n ? t('logout_pending', { n, name: App.me ? App.me.name : '' }) : t('logout_q'), t('logout'));
  if (!ok) return;
  postLogout(App.token);
  endSession();
}

// Сервер не принял вход (PIN сменили, вход отозвали, долго не заходили).
function sessionEnded() {
  if (!App.token) return;
  const n = App.queue.length;
  endSession();
  toast(t('err_auth') + (n ? '. ' + t('auth_kept', { n }) : ''), { ms: 8000 });
}

function endSession() {
  Q.save(); // очередь остаётся на телефоне и уйдёт при следующем входе этого человека
  if (App.me) LS.del('ss-pinv:' + App.me.id);
  App.token = ''; App.me = null; App.server = null; App.serverKey = ''; App.state = null; App.locked = false;
  App.queue = []; App.failed = []; App.tab = null; App.ui = {};
  ['ss-token', 'ss-me', 'ss-state', 'ss-refs'].forEach(LS.del);
  App.refs = {};
  pinBuf = '';
  closeSheet(true);
  render();
}

function markActive(force) {
  const n = Date.now();
  if (force || n - App.active > 60000) { App.active = n; LS.set('ss-active', n); }
}
function checkLock() {
  if (!App.token || !App.me || App.locked) return;
  // часы телефона перевели назад — тоже спрашиваем PIN (иначе блокировка не наступит никогда)
  if (Date.now() - App.active > LOCK_AFTER[App.me.role] || App.active > Date.now() + 5 * 60000) {
    App.locked = true; App.lockedAt = Date.now(); pinBuf = ''; App.ui.pinMsg = ''; App.ui.notMe = false;
    closeSheet(true);
    render();
  }
}

// ─── экран ───────────────────────────────────────────────

function render() {
  const root = document.getElementById('app');
  document.documentElement.lang = App.lang === 'kk' ? 'kk' : 'ru';
  if (!App.api) { root.innerHTML = renderNoServer(); return; }
  const onLogin = !App.token || !App.me || App.locked;
  document.body.classList.toggle('on-login', onLogin);
  if (onLogin) { root.innerHTML = renderLogin(); return; }
  if (!App.state) {
    root.innerHTML = '<div class="login"><p class="muted">' + h(App.net === 'offline' ? t('net_offline_first') : t('loading')) + '</p>' +
      (App.net === 'offline' || App.net === 'error' ? '<button class="btn" data-act="retry">' + icon('refresh') + h(t('retry')) + '</button>' : '') + '</div>';
    return;
  }
  // запоминаем, где человек печатал, — после перерисовки курсор останется там же
  const a = document.activeElement;
  const keep = a && a.id && root.contains(a) ? { id: a.id, s: a.selectionStart, e: a.selectionEnd } : null;
  const scrollY = window.scrollY;
  root.innerHTML = App.me.role === 'owner' ? Owner.render() : Seller.render();
  window.scrollTo(0, scrollY);
  if (keep) {
    const el = document.getElementById(keep.id);
    if (el) { el.focus({ preventScroll: true }); try { if (keep.s != null) el.setSelectionRange(keep.s, keep.e); } catch (e) {} }
  }
  // Окно перерисовываем, только если человек сейчас ничего в нём не печатает.
  if (Sheet.cur) {
    const ae = document.activeElement;
    const typing = ae && ae.closest && ae.closest('.sheet') && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);
    if (!typing) Sheet.refresh();
  }
}

function netState() {
  if (App.net === 'sending') return ['sending', t('net_sending')];
  if (App.queue.length) return [App.net === 'offline' ? 'offline' : 'waiting', t('net_waiting', { n: App.queue.length })];
  if (App.failed.length) return ['error', t('net_failed_n', { n: App.failed.length })];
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

function renderNoServer() {
  return '<div class="login">' + logoSvg() + '<h1>' + h(t('app_name')) + '</h1>' +
    '<p class="muted center" style="max-width:420px">' + h(t('no_server')) + '</p>' + langSwitch() + '</div>';
}

let pinBuf = '', pinBusy = false;
function renderLogin() {
  const dots = Array.from({ length: PIN_LEN }, (_, i) => '<span class="' + (i < pinBuf.length ? 'on' : '') + '"></span>').join('');
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', ''];
  const locked = App.locked && App.me && !App.ui.notMe;
  const others = Q.others();
  const pm = App.ui.pinMsg, msg = pm && typeof pm === 'object' ? (pm.e ? errText(pm.e) : t(pm.k)) : pm;
  return '<div class="login">' + logoSvg() + '<h1>' + h(locked ? App.me.name : t('app_name')) + '</h1>' +
    '<p class="muted" id="pin-msg" role="status" aria-live="polite">' + h(msg || (locked ? t('locked_hint') : t('enter_pin'))) + '</p>' +
    '<div class="dots' + (pinBusy ? ' busy' : '') + '" aria-hidden="true">' + dots + '</div>' +
    '<div class="keypad">' + keys.map(k => k === 'del' ? '<button class="ghost" data-act="pin-del" aria-label="' + h(t('erase')) + '">' + h(t('erase')) + '</button>'
      : k === '' ? '<span></span>'
      : '<button data-act="pin" data-v="' + k + '"' + (pinBusy ? ' disabled' : '') + '>' + k + '</button>').join('') + '</div>' +
    (App.locked && App.me ? '<button class="btn link" data-act="not-me">' + h(App.ui.notMe ? t('back_to', { name: App.me.name }) : t('not_me')) + '</button>' : '') +
    (others.length ? '<p class="note small" style="max-width:360px">' + h(t('others_pending', { list: others.map(o => o.name + ' (' + o.n + ')').join(', ') })) + '</p>' : '') +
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
    if (App.locked && name !== 'copy') return; // экран заблокирован — окна не открываем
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
    const ae = document.activeElement && root.contains(document.activeElement) ? document.activeElement : null;
    const active = ae ? ae.id : '';
    const out = fn(this.cur.data);
    root.innerHTML = '<div class="overlay" data-act="sheet-bg"><div class="sheet" role="dialog" aria-modal="true" aria-label="' + h(out.title.replace(/<[^>]*>/g, '')) + '">' +
      '<div class="sheet-head"><h2>' + out.title + '</h2><button class="x" data-act="close" aria-label="' + h(t('close')) + '">' + icon('x') + '</button></div>' +
      out.body + '</div></div>';
    const sh = root.querySelector('.sheet');
    if (!first) sh.scrollTop = scroll;
    if (active) { const el = document.getElementById(active); if (el) { this.busy = true; try { el.focus({ preventScroll: true }); } finally { this.busy = false; } if (el.setSelectionRange && el.type !== 'number' && typeof el.value === 'string') { const n = el.value.length; try { el.setSelectionRange(n, n); } catch (e) {} } } }
    else if (first && out.focus) { const el = document.getElementById(out.focus); if (el) el.focus(); }
    else if (first) { const x = sh.querySelector('.x'); if (x) x.focus({ preventScroll: true }); }
    document.body.style.overflow = 'hidden';
    document.body.classList.add('has-sheet');
  },
  close(fromPop) {
    if (!this.cur) return;
    this.cur = null;
    document.getElementById('sheet-root').innerHTML = '';
    document.body.style.overflow = '';
    document.body.classList.remove('has-sheet');
    if (!fromPop && history.state && history.state.sheet) history.back();
  },
};
const SHEETS = {};
function closeSheet(fromPop) { Sheet.close(fromPop); }
let askBack = null; // открыт вопрос «да/нет»: «Назад» отвечает «нет»
// в окне набрано то, что жалко потерять (новая модель: название или фото)
Sheet.dirty = function () { const c = this.cur, d = c && c.data; return !!(c && c.name === 'intake' && d && d.newModel && ((d.newModel.name || '').trim() || d.photo)); };
function closeSheetAsk() {
  if (!Sheet.dirty()) { closeSheet(); return; }
  ask(t('discard_q'), t('discard'), { danger: true, cancel: t('keep_editing') }).then(ok => { if (ok) closeSheet(); });
}
window.addEventListener('popstate', () => {
  if (askBack) { const f = askBack; askBack = null; f(false); if (Sheet.cur) history.pushState({ sheet: 1 }, ''); return; }
  if (!Sheet.cur) return;
  if (Sheet.dirty()) { history.pushState({ sheet: 1 }, ''); closeSheetAsk(); return; }
  Sheet.close(true);
});

// Простое окно «да/нет» поверх всего
function ask(text, okLabel, opts) {
  return new Promise(resolve => {
    const prevFocus = document.activeElement;
    const box = document.createElement('div');
    box.className = 'overlay'; box.style.zIndex = 90;
    box.innerHTML = '<div class="sheet" role="alertdialog" aria-modal="true" style="max-width:440px"><p style="font-size:17px;margin:12px 0 18px">' + h(text) + '</p>' +
      (opts && opts.extra ? opts.extra : '') +
      '<div class="btns"><button class="btn" data-x="0">' + h((opts && opts.cancel) || t('cancel')) + '</button>' +
      '<button class="btn ' + (opts && opts.danger ? 'danger' : 'primary') + '" data-x="1">' + h(okLabel || t('ok')) + '</button></div></div>';
    document.body.appendChild(box);
    box.querySelector('[data-x="1"]').focus();
    const done = v => { if (askBack === done) askBack = null; box.remove(); document.removeEventListener('keydown', onKey, true); if (prevFocus && prevFocus.focus) try { prevFocus.focus({ preventScroll: true }); } catch (e) {} resolve(v); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
    document.addEventListener('keydown', onKey, true);
    askBack = done;
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-x]');
      if (b || e.target === box) done(b ? b.dataset.x === '1' : false);
    });
  });
}

let toastTimer = 0;
function toast(text, opts) {
  opts = opts || {};
  text = String(text || '');
  text = text.charAt(0).toUpperCase() + text.slice(1);
  const el = document.getElementById('toast');
  el.innerHTML = '<div class="msg' + (opts.bad ? ' bad' : '') + '"><span class="grow">' + h(text) + '</span>' +
    (opts.action ? '<button data-act="toast-action">' + h(opts.action) + '</button>' : '') + '</div>';
  App.toastFn = opts.fn || null;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.innerHTML = ''; App.toastFn = null; }, opts.ms || 4500);
}

// Скопировать текст; если буфер обмена недоступен — показать текст в окне, чтобы скопировать вручную.
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast(t('copied')); return; } catch (e) {}
  Sheet.open('copy', { text });
}
SHEETS.copy = function (d) {
  return { title: h(t('copy_manual_title')), body: '<p class="muted small">' + h(t('copy_manual')) + '</p><textarea class="input" id="copy-text" rows="10" readonly>' + h(d.text) + '</textarea>', focus: 'copy-text' };
};

// ─── события ─────────────────────────────────────────────

// ─── значок на экране телефона ───────────────────────────
// Android (Chrome): событие beforeinstallprompt — кнопка «Установить» в одно нажатие.
// iPhone: такой кнопки нет — короткая подсказка «Поделиться → На экран „Домой“».
// Без значка Safari может стереть данные сайта (вход и неотправленные записи) после недели без открытия.
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (App.token && !App.locked) render(); });
window.addEventListener('appinstalled', () => { installEvt = null; LS.set('ss-installed', 1); if (App.token && !App.locked) render(); });
function isStandalone() { return !!((window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone); }
function installCard() {
  if (isStandalone() || LS.get('ss-installed', 0) || Date.now() < (Number(LS.get('ss-install-later', 0)) || 0)) return '';
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent || '');
  if (!installEvt && !ios) return '';
  return '<div class="card install-card"><b>' + h(t('install_card')) + '</b><p class="muted small" style="margin:6px 0 10px">' + h(installEvt ? t('install_card_sub') : t('install_ios')) + '</p>' +
    '<div class="row">' + (installEvt ? '<button class="btn primary small" data-act="install-go">' + h(t('install_go')) + '</button>' : '') +
    '<button class="btn small" data-act="install-later">' + h(t('install_later')) + '</button></div></div>';
}

const ACTS = {
  async 'install-go'() {
    const e = installEvt; if (!e) return;
    installEvt = null;
    try { e.prompt(); const c = await e.userChoice; if (c && c.outcome === 'accepted') LS.set('ss-installed', 1); } catch (err) {}
    render();
  },
  'install-later'() { LS.set('ss-install-later', Date.now() + 14 * 86400e3); render(); },
  retry() { sync(); },
  net() { Sheet.open('net'); },
  close() { closeSheet(); },
  'sheet-bg'(el, e) { if (e.target === el) closeSheetAsk(); },
  lang(el) {
    App.lang = el.dataset.v; LS.set('ss-lang', App.lang); render();
  },
  'toast-action'() { const fn = App.toastFn; document.getElementById('toast').innerHTML = ''; App.toastFn = null; if (fn) fn(); },
  pin(el) {
    if (pinBusy || pinBuf.length >= PIN_LEN || Date.now() - (App.lockedAt || 0) < 600) return;
    pinBuf += el.dataset.v; App.ui.pinMsg = '';
    render();
    if (pinBuf.length === PIN_LEN) doLogin();
  },
  'pin-del'() { if (pinBusy) return; pinBuf = pinBuf.slice(0, -1); App.ui.pinMsg = ''; render(); },
  logout() { logout(); },
  // «Это не я»: вход прежнего человека не трогаем (случайное нажатие ничего не ломает) — просто вводят свой PIN.
  // Вход другого человека закроет прежний сам (login()).
  'not-me'() { if (pinBusy) return; App.ui.notMe = !App.ui.notMe; pinBuf = ''; App.ui.pinMsg = ''; render(); },
  // запись, которую сервер раз за разом не может принять, можно отложить в «Сервер не принял» (там есть «Повторить»)
  'park-op'(el) {
    const op = App.queue.find(x => x.id === el.dataset.id);
    if (!op || App.sending.has(op.id)) return;
    unqueue(op.id, true);
    App.failed = capFailed([{ op: noPin(op), err: 'server', at: Date.now() }].concat(App.failed)); Q.saveFailed();
    recompute(); render(); Sheet.refresh();
  },
  async 'clear-failed'() {
    const n = App.failed.filter(x => !UNSENT_ERR.test(x.err)).length; if (!n) return;
    if (!(await ask(t('clear_failed_q', { n }), t('clear_list'), { danger: true }))) return;
    App.failed = App.failed.filter(x => UNSENT_ERR.test(x.err)); Q.saveFailed(); Sheet.refresh(); render();
  },
  async 'drop-failed'(el) {
    const x = App.failed[Number(el.dataset.i)]; if (!x) return;
    if (!(await ask(t('drop_unsent_q', { what: opLabel(x.op) }), t('delete_forever'), { danger: true }))) return;
    const i = App.failed.indexOf(x); if (i >= 0) App.failed.splice(i, 1);
    Q.saveFailed(); recompute(); Sheet.refresh(); render();
  },
  'retry-failed'(el) {
    const x = App.failed[Number(el.dataset.i)]; if (!x) return;
    App.failed.splice(Number(el.dataset.i), 1); Q.saveFailed();
    // сбой сервера: та же операция (тот же номер — сервер не запишет её дважды) и то же время продажи
    const op = Object.assign({}, x.op); delete op.tries; delete op.lastErr; delete op.sent;
    if (!(/^(busy|server|wait)$/.test(x.err) && op.id)) op.id = uuid(); // отклонённую — под новым номером
    if (!op.ts) op.ts = Date.now();
    op.by = App.me.id;
    App.queue.push(op);
    App.queue.sort((a, b) => (a.ts || 0) - (b.ts || 0));
    Q.save(); recompute(); render(); sync();
    Sheet.refresh();
  },
};
const INPUTS = {};

async function doLogin() {
  if (pinBuf.length !== PIN_LEN || pinBusy) return;
  const pin = pinBuf;
  pinBusy = true; App.ui.pinMsg = { k: 'checking' }; render();
  let bad = false;
  const KEYS = { locked: 'pin_locked', bad_pin: 'pin_wrong', inactive: 'pin_inactive', unlock_auth: 'err_auth', busy: 'login_busy', server: 'login_busy', not_setup: 'err_not_setup' };
  try {
    let j = await login(pin);
    // сервер занят — одна повторная попытка через 3 с, PIN заново не набирать
    if (!j.ok && (j.err === 'busy' || j.err === 'server')) { await new Promise(r => setTimeout(r, 3000)); j = await login(pin); }
    if (!j.ok) {
      bad = true;
      App.ui.pinMsg = KEYS[j.err] ? { k: KEYS[j.err] } : { e: j.err };
    } else { App.ui.pinMsg = ''; App.ui.notMe = false; }
  } catch (e) {
    // нет связи: на экране блокировки свой PIN проверим на телефоне — продавать можно и без интернета
    // («Это не я» и нет связи: чужой PIN проверить нечем, а свой — откроет телефон как обычно)
    let ok = App.locked && !(e && e.message === 'bad_response') ? await offlineUnlock(pin, App.ui.notMe).catch(() => null) : null;
    if (ok === false && App.ui.notMe) ok = null;
    if (ok === true) { App.locked = false; App.ui.pinMsg = ''; App.ui.notMe = false; markActive(true); recompute(); }
    else {
      bad = true;
      App.ui.pinMsg = { k: ok === false ? 'pin_wrong' : ok === 'locked' ? 'pin_offline_locked' : e && e.message === 'bad_response' ? 'err_bad_response' : 'net_offline_login' };
    }
  }
  pinBuf = ''; pinBusy = false;
  if (bad && navigator.vibrate) try { navigator.vibrate(120); } catch (e) {}
  render();
}

document.addEventListener('focusin', e => { const el = e.target; if (!Sheet.busy && el && el.dataset && el.dataset.select != null && el.select) try { el.select(); } catch (x) {} });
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
  if ((!App.token || App.locked) && App.api && !Sheet.cur && !document.querySelector('.overlay') && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (/^\d$/.test(e.key)) { ACTS.pin({ dataset: { v: e.key } }); }
    else if (e.key === 'Backspace') ACTS['pin-del']();
  }
  if (e.key === 'Escape' && Sheet.cur && !document.querySelector('[role=alertdialog]')) closeSheet();
});
// Сначала проверяем, не пора ли спросить PIN (экран мог быть открыт весь день), и только потом отмечаем активность.
['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, () => { if (!App.token || App.locked) return; checkLock(); if (!App.locked) markActive(); }, { passive: true, capture: true }));

// Окно «связь»: что не отправлено, что отклонено
SHEETS.net = function () {
  const [, label] = netState();
  const q = App.queue, f = App.failed;
  let body = '<p class="note' + (q.length ? ' warn' : ' ok') + '">' + h(label) + (App.lastOk ? '. ' + h(t('net_last', { when: agoLabel(App.lastOk) })) : '') + '</p>';
  if (App.net === 'error' && App.netErr) body += '<p class="note bad">' + h(errText(App.netErr)) + '</p>';
  body += '<p class="muted small">' + h(t('net_explain')) + '</p>';
  if (q.length) body += '<h3>' + h(t('net_queue')) + '</h3><div class="list">' + q.map(op => '<div class="item"><div class="grow"><div class="t">' + h(opLabel(op)) + '</div><div class="s">' + h(whenLabel(op.ts)) +
    (op.tries > 2 ? ', ' + h(t('net_tries', { n: op.tries })) : '') + '</div></div>' +
    (op.tries >= 5 && !App.sending.has(op.id) ? '<button class="btn small" data-act="park-op" data-id="' + h(op.id) + '">' + h(t('net_park')) + '</button>' : '') + '</div>').join('') + '</div>';
  if (f.length) body += '<h3>' + h(t('net_failed')) + '</h3><p class="muted small">' + h(t('net_failed_hint')) + '</p><div class="list">' + f.map((x, i) => '<div class="item"><div class="grow"><div class="t">' + h(opLabel(x.op)) + '</div><div class="s">' + h(whenLabel(x.op.ts)) + '</div><div class="s bad">' + h(errText(x.err)) + '</div></div>' +
    (/^(busy|server|unknown_op)$/.test(x.err) ? '<button class="btn small" data-act="retry-failed" data-i="' + i + '">' + h(t('retry')) + '</button>' : '') +
    (UNSENT_ERR.test(x.err) ? '<button class="btn small link" data-act="drop-failed" data-i="' + i + '">' + h(t('delete_forever')) + '</button>' : '') + '</div>').join('') + '</div>' +
    (f.some(x => !UNSENT_ERR.test(x.err)) ? '<button class="btn link" data-act="clear-failed">' + h(t('clear_list')) + '</button>' : '');
  body += '<p class="muted small">' + h(t('version_line', { app: APP_VERSION, server: App.serverVersion || '—' })) + '</p>';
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
    case 'cash': return t(op.kind === 'expense' ? 'op_expense' : op.kind === 'count' ? 'op_cashcount' : op.kind === 'adjust' ? 'op_adjust' : 'op_handover', { sum: money(op.amount) });
    case 'demand': return t('op_demand', { name: name || op.note || '' });
    case 'count': return t('op_count', { name });
    case 'person': return t('op_person', { name: op.person && op.person.name || '' });
    default: return t('op_other');
  }
}

// ─── запуск ──────────────────────────────────────────────

let pollTimer = 0;
function schedulePoll() {
  clearTimeout(pollTimer);
  const ms = App.me ? POLL[App.me.role] || POLL.seller : POLL.seller;
  pollTimer = setTimeout(() => {
    checkLock();
    if (document.visibilityState === 'visible' && App.token && !App.locked && navigator.onLine !== false) sync();
    else if (App.token && App.queue.length && navigator.onLine !== false) sync(); // неотправленное — отправляем и в фоне
    schedulePoll();
  }, ms);
}

function start() {
  App.api = resolveApi();
  Q.load();
  // старая версия хранила одну общую очередь — переносим её тому, кто вошёл; если никто — ждём входа
  migrateLegacy();
  if (App.server) App.serverKey = stateKey(App.server);
  checkLock();
  recompute();
  render();
  if (App.token) {
    if (App.server && App.server.models) Photos.load(App.server.models).then(ch => { if (ch) render(); });
    sync();
  }
  schedulePoll();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    checkLock();
    if (App.token) sync();
  });
  window.addEventListener('online', () => { if (App.token) sync(); });
  // Другая вкладка вошла/вышла — подхватываем, чтобы не отправить чужое под своим входом.
  window.addEventListener('storage', e => {
    if (e.key === 'ss-token' && (e.newValue ? JSON.parse(e.newValue) : '') !== App.token) location.reload();
    else if (App.me && e.key === Q.key(App.me.id) && Q.fresh()) { recompute(); render(); }
    else if (App.me && e.key === Q.fkey(App.me.id) && Q.freshFailed()) { recompute(); render(); Sheet.refresh(); }
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    const hadWorker = !!navigator.serviceWorker.controller; // при первой установке «новая версия» не показываем
    navigator.serviceWorker.register('sw.js').then(reg => {
      // новая версия приложения установилась — предложить обновить экран
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (w) w.addEventListener('statechange', () => { if (w.state === 'activated' && hadWorker) toast(t('update_ready'), { action: t('update_now'), fn: () => location.reload(), ms: 20000 }); });
      });
    }).catch(() => {});
  }
}

document.addEventListener('DOMContentLoaded', start);
