// Экран продавца: продажа, сегодня (касса), приход, «я».
'use strict';

const Seller = {
  render() {
    const s = App.state, me = App.me;
    const spot = (s.spots || []).find(x => x.id === s.spot) || { name: '' };
    if (!App.tab || !['sell', 'today', 'intake', 'me'].includes(App.tab)) App.tab = 'sell';
    const body = { sell: this.sellTab, today: this.todayTab, intake: this.intakeTab, me: this.meTab }[App.tab].call(this, s);
    const tabs = [['sell', 'tag', t('tab_sell')], ['today', 'today', t('tab_today')], ['intake', 'box', t('tab_intake')], ['me', 'user', t('tab_me')]];
    return '<div class="screen"><header class="top"><h1>' + h(spot.name || t('no_spot')) + '<small>' + h(me.name) + '</small></h1>' + netHtml() + '</header>' +
      '<main class="wrap">' + body + '</main>' +
      '<nav class="tabbar">' + tabs.map(([id, ic, label]) => '<button data-act="tab" data-v="' + id + '"' + (App.tab === id ? ' aria-current="page"' : '') + '>' + icon(ic) + '<span>' + h(label) + '</span>' +
        (id === 'me' && App.failed.length ? '<span class="badge">' + App.failed.length + '</span>' : '') + '</button>').join('') + '</nav></div>';
  },

  // ── Продажа ──────────────────────────────────────────
  sellTab(s) {
    if (!s.spot) return '<div class="empty-box">' + h(t('no_spot_text')) + '</div>';
    const q = App.ui.q || '';
    return '<div class="search" style="margin:4px 0 8px">' + icon('search') +
      '<input class="input" id="q" type="search" data-in="q" placeholder="' + h(t('search_model')) + '" aria-label="' + h(t('search_model')) + '" value="' + h(q) + '" autocomplete="off"></div>' +
      '<div class="row between" style="margin:0 0 10px"><span class="muted small" id="q-count"></span>' +
      '<button class="btn link small" data-act="demand-open">' + h(t('asked_missing')) + '</button></div>' +
      '<div id="grid">' + this.grid(s, q) + '</div>';
  },

  grid(s, q) {
    const list = this.filterModels(s, q);
    if (!s.models.length) return '<div class="card empty-box"><p>' + h(t('no_models')) + '</p><button class="btn primary" data-act="tab" data-v="intake">' + icon('box') + h(t('go_intake')) + '</button></div>';
    if (!list.length) return '<div class="empty-box">' + h(t('nothing_found')) + '</div>';
    return '<div class="models">' + list.map(m => {
      const n = this.total(s, m.id);
      return '<button class="model' + (n > 0 ? '' : ' empty') + '" data-act="sell-open" data-id="' + h(m.id) + '">' + Photos.html(m) +
        '<span class="meta"><span class="name">' + h(m.name) + '</span><span class="sub">' + h(m.color || ' ') + '</span>' +
        '<span class="line"><span class="price">' + (m.price ? money(m.price) : '—') + '</span>' +
        '<span class="tag ' + (n > 0 ? '' : 'warn') + '">' + (n > 0 ? h(pairs(n)) : h(t('none'))) + '</span></span></span></button>';
    }).join('') + '</div>';
  },

  filterModels(s, q) {
    const words = norm(q).split(/\s+/).filter(Boolean);
    const sizesQ = words.filter(w => /^\d{2}([.,]5)?$/.test(w)).map(w => w.replace(',', '.'));
    const textQ = words.filter(w => !/^\d{2}([.,]5)?$/.test(w)).join(' ');
    // Порядок — раз в несколько часов (наличие, продаваемость): после продажи плитки остаются на своих местах
    const now = Date.now();
    if (!App.ui.rank || now - (App.ui.rankAt || 0) > 3 * 3600e3 || App.ui.rankFor !== App.me.id) {
      const r = {};
      s.models.slice().sort((a, b) => (this.total(s, b.id) > 0) - (this.total(s, a.id) > 0) || (b.sold14 || 0) - (a.sold14 || 0) || a.name.localeCompare(b.name))
        .forEach((m, i) => { r[m.id] = i; });
      App.ui.rank = r; App.ui.rankAt = now; App.ui.rankFor = App.me.id;
    }
    const rank = App.ui.rank;
    return s.models.filter(m => textMatch(m.name + ' ' + m.color + ' ' + m.id, textQ) &&
        sizesQ.every(z => ((s.stock[m.id] || {})[z] || 0) > 0))
      .sort((a, b) => (a.id in rank ? rank[a.id] : -1) - (b.id in rank ? rank[b.id] : -1) || a.name.localeCompare(b.name));
  },

  total(s, id) { const st = s.stock[id] || {}; return Object.values(st).reduce((a, b) => a + Math.max(0, b), 0); },

  sizesOf(s, m) {
    const set = new Set(Object.keys(s.stock[m.id] || {}));
    sizesBetween(m.sizeFrom, m.sizeTo).forEach(x => set.add(x));
    Object.keys(m.pattern || {}).forEach(x => set.add(x));
    return Array.from(set).sort(sizeSort);
  },

  // ── Сегодня ──────────────────────────────────────────
  todayTab(s) {
    const live = s.sales.filter(x => !/^Отмен/.test(x.status));
    let pairsN = 0, sum = 0, cash = 0, kaspi = 0;
    live.forEach(x => { pairsN += x.qty; sum += x.sum; cash += cashPart(x); kaspi += kaspiPart(x); });
    const c = s.cash;
    let html = installCard() + '<h2>' + h(t('today')) + ', ' + h(dateLabel(today())) + '</h2>' +
      '<div class="stats"><div class="stat"><div class="l">' + h(t('sold')) + '</div><div class="v">' + h(pairs(pairsN)) + '</div></div>' +
      '<div class="stat"><div class="l">' + h(t('sum')) + '</div><div class="v">' + money(sum) + '</div></div>' +
      '<div class="stat"><div class="l">' + h(t('pay_cash')) + '</div><div class="v">' + money(cash) + '</div></div>' +
      '<div class="stat"><div class="l">' + h(t('pay_kaspi')) + '</div><div class="v">' + money(kaspi) + '</div></div></div>';
    html += '<h3>' + h(t('cash_title')) + '</h3><div class="card"><div class="l muted small">' + h(t('cash_now')) + '</div>' +
      '<div style="font-size:32px;font-weight:500" class="num' + (c.balance < 0 ? ' bad' : '') + '">' + money(c.balance) + '</div>' +
      '<p class="muted small" style="margin:4px 0 12px">' + h(t('cash_explain')) + '</p>' +
      (c.pendingExp ? '<p class="note small">' + h(t('exp_pending_note', { sum: money(c.pendingExp) })) + '</p>' : '') +
      (c.lastCount ? '<p class="small ' + (c.lastCount.diff < 0 ? 'bad' : 'muted') + '" style="margin:0 0 12px">' + h(t('last_count_line', { when: whenLabel(c.lastCount.ts), res: c.lastCount.diff ? signedMoney(c.lastCount.diff) : t('count_match') })) + '</p>' : '') +
      '<div class="btns"><button class="btn primary" data-act="handover-open">' + h(t('handover')) + '</button><button class="btn" data-act="expense-open">' + h(t('expense')) + '</button></div>' +
      '<button class="btn block" data-act="cashcount-open" style="margin-top:8px">' + icon('count') + h(t('cash_count')) + '</button></div>';
    html += '<div class="row between"><h3>' + h(t('sales_today')) + '</h3><button class="btn small" data-act="return-open">' + icon('undo') + h(t('customer_return')) + '</button></div>';
    html += s.sales.length ? '<div class="list">' + s.sales.map(x => this.saleRow(x)).join('') + '</div>' : '<div class="card empty-box">' + h(t('no_sales_today')) + '</div>';
    if (c.list && c.list.length) {
      html += '<h3>' + h(t('cash_moves')) + '</h3><div class="list">' + c.list.map(x => cashRow(x)).join('') + '</div>';
    }
    return html;
  },

  saleRow(x) {
    const cancelled = /^Отмен/.test(x.status);
    const ret = x.qty < 0;
    let tag = '';
    if (x.pending) tag = '<span class="tag warn">' + h(t('not_sent')) + '</span>';
    else if (cancelled) tag = '<span class="tag">' + h(t('cancelled')) + '</span>';
    else if (/^Возврат/.test(x.status)) tag = '<span class="tag warn">' + h(t('returned')) + '</span>';
    else if (ret) tag = '<span class="tag warn">' + h(t('return_word')) + '</span>';
    return '<button class="item' + (cancelled ? ' cancelled' : '') + '" data-act="sale-open" data-id="' + h(x.id) + '"><div class="grow"><div class="t">' + h(x.modelName) + ', ' + h(x.size) + '</div>' +
      '<div class="s">' + h(timeOf(x.ts)) + ', ' + h(payLabel(x)) + (x.user && x.userId !== App.me.id ? ', ' + h(x.user) : '') + '</div></div>' +
      '<div class="r"><b class="num">' + money(x.sum) + '</b><br>' + tag + '</div></button>';
  },

  // ── Приход ───────────────────────────────────────────
  intakeTab(s) {
    const q = App.ui.iq || '';
    let html = '<h2>' + h(t('intake_title')) + '</h2>' +
      '<button class="btn primary block" data-act="intake-new">' + icon('plus') + h(t('new_model')) + '</button>' +
      '<p class="muted small">' + h(t('intake_first_hint')) + '</p>';
    if (s.models.length) {
      html += '<h3>' + h(t('intake_existing')) + '</h3><div class="search" style="margin-bottom:10px">' + icon('search') +
        '<input class="input" id="iq" type="search" data-in="iq" placeholder="' + h(t('search_model')) + '" aria-label="' + h(t('search_model')) + '" value="' + h(q) + '" autocomplete="off"></div>' +
        '<div id="igrid">' + this.intakeList(s, q) + '</div>';
    }
    if (s.intakes && s.intakes.length) {
      html += '<h3>' + h(t('intake_recent')) + '</h3><div class="list">' + s.intakes.map(p => '<div class="item"><div class="grow"><div class="t">' + h(p.modelName) + '</div>' +
        '<div class="s">' + h(whenLabel(p.ts)) + ', ' + h(p.user) + '</div></div><div class="r"><b>' + h(pairs(p.pairs)) + '</b><br>' +
        (p.pending ? '<span class="tag warn">' + h(t('not_sent')) + '</span>' : p.checked ? '<span class="tag ok">' + h(t('checked')) + '</span>' : '<span class="tag">' + h(t('not_checked')) + '</span>') + '</div></div>').join('') + '</div>';
    }
    return html;
  },

  intakeList(s, q) {
    const all = this.filterModels(s, q), list = all.slice(0, 60);
    if (!list.length) return '<div class="empty-box">' + h(t('nothing_found')) + '</div>';
    const more = all.length - list.length;
    return '<div class="list">' + list.map(m => '<button class="item" data-act="intake-existing" data-id="' + h(m.id) + '">' + Photos.html(m, 'thumb') +
      '<div class="grow"><div class="t">' + h(m.name) + '</div><div class="s">' + h(m.color) + (m.sizeFrom ? ', ' + h(m.sizeFrom + '–' + m.sizeTo) : '') + '</div></div>' +
      '<div class="r muted">' + h(pairs(this.total(s, m.id))) + '</div></button>').join('') + '</div>' +
      (more > 0 ? '<p class="muted small center" style="margin-top:8px">' + h(t('more_type', { n: more })) + '</p>' : '');
  },

  // ── Я ────────────────────────────────────────────────
  meTab(s) {
    const my = s.my || {};
    const bonus = Math.round((my.monthSum || 0) * (my.percent || 0) / 100);
    let html = '<h2>' + h(App.me.name) + '</h2><div class="stats">' +
      '<div class="stat"><div class="l">' + h(t('today')) + '</div><div class="v">' + money(my.todaySum) + '</div><div class="d">' + h(pairs(my.todayPairs || 0)) + '</div></div>' +
      '<div class="stat"><div class="l">' + h(t('this_month')) + '</div><div class="v">' + money(my.monthSum) + '</div><div class="d">' + h(pairs(my.monthPairs || 0)) + '</div></div></div>';
    if (my.percent || my.base) {
      html += '<h3>' + h(t('salary_month')) + '</h3><div class="card">' +
        (my.base ? '<div class="kv"><span>' + h(t('base_salary')) + '</span><b class="num">' + money(my.base) + '</b></div>' : '') +
        (my.percent ? '<div class="kv"><span>' + h(t('bonus_line', { p: my.percent, sum: money(my.monthSum) })) + '</span><b class="num">' + money(bonus) + '</b></div>' : '') +
        '<div class="kv total"><span>' + h(t('salary_total')) + '</span><b class="num">' + money((my.base || 0) + bonus) + '</b></div>' +
        '<p class="muted small" style="margin:8px 0 0">' + h(t('salary_note')) + '</p></div>';
    }
    html += '<h3>' + h(t('language')) + '</h3>' + langSwitch();
    html += '<h3>' + h(t('settings')) + '</h3><div class="list">' +
      '<button class="item" data-act="net"><div class="grow"><div class="t">' + h(t('net_title')) + '</div><div class="s">' + h(netState()[1]) + '</div></div>' +
      (App.failed.length ? '<span class="tag bad">' + App.failed.length + '</span>' : '') + '</button>' +
      '<button class="item" data-act="install-open"><div class="grow"><div class="t">' + h(t('install_title')) + '</div><div class="s">' + h(t('install_sub')) + '</div></div></button>' +
      '<button class="item" data-act="logout"><div class="grow"><div class="t bad">' + h(t('logout')) + '</div></div></button></div>';
    html += '<p class="muted small center">' + h(t('version_line', { app: APP_VERSION, server: App.serverVersion || '—' })) + '</p>';
    return html;
  },

  // ── операции с телефона, пока они в очереди ─────────
  applyPending(s, queue) {
    if (!s || !s.models) return s;
    s.stock = s.stock || {}; s.sales = s.sales || []; s.recent = s.recent || []; s.intakes = s.intakes || [];
    s.cash = s.cash || { sales: 0, expenses: 0, handed: 0, adjust: 0, balance: 0, list: [] };
    s.cash.list = s.cash.list || [];
    s.my = s.my || {};
    // данные с сервера за прошлый день (телефон без связи после полуночи): вчерашние продажи — в «недавние», итоги дня — с нуля
    const td = serverToday();
    if (s.today && s.today < td) {
      s.recent = s.sales.filter(x => x.qty > 0 && !x.status).concat(s.recent);
      s.sales = [];
      s.my.todaySum = 0; s.my.todayPairs = 0;
      if (s.today.slice(0, 7) !== td.slice(0, 7)) { s.my.monthSum = 0; s.my.monthPairs = 0; }
      s.today = td;
    }
    const add = (m, size, q) => { const x = s.stock[m] = s.stock[m] || {}; x[size] = (x[size] || 0) + q; };
    // итоги «сегодня» и «месяц» — только за свой день/месяц: продажа 23:50 без связи после полуночи — вчерашняя
    const off = Number(App.clockOff) || 0;
    const opDay = ts => dayOf(Number(ts || Date.now()) + off), rowDay = x => (x.pending ? opDay(x.ts) : dayOf(x.ts));
    const my = (sum, n, day) => {
      day = day || td;
      if (day.slice(0, 7) !== td.slice(0, 7)) return;
      s.my.monthSum = (s.my.monthSum || 0) + sum; s.my.monthPairs = (s.my.monthPairs || 0) + n;
      if (day === td) { s.my.todaySum = (s.my.todaySum || 0) + sum; s.my.todayPairs = (s.my.todayPairs || 0) + n; }
    };
    const title = m => m.name + (m.color ? ' (' + m.color + ')' : '');
    const exch = {}; // обмен: продажа нового размера — на того, кто продал первую пару (как на сервере)
    for (const op of queue) {
      if (op.op === 'sale') {
        const m = s.models.find(x => x.id === op.model);
        add(op.model, String(op.size), -1);
        const who = (op.after && exch[op.after]) || { user: App.me.name, userId: App.me.id };
        const row = { id: 'q:' + op.id, ts: op.ts, model: op.model, modelName: m ? title(m) : '', size: String(op.size), qty: 1, price: op.price, sum: op.price,
          pay: op.pay === 'split' ? 'cash' : op.pay, kaspi: op.pay === 'split' ? Number(op.kaspi) || 0 : 0, status: '', user: who.user, userId: who.userId, pending: true,
          ref: op.after ? ((App.refs || {})[op.after] || 'q:' + op.after) : '' };
        const d = opDay(op.ts);
        (d < td ? s.recent : s.sales).unshift(row);
        s.cash.sales += cashPart(row); s.cash.balance += cashPart(row);
        if (row.userId === App.me.id) my(op.price, 1, d);
      } else if (op.op === 'cancel') {
        const sid = op.sale || (op.saleOp && ((App.refs || {})[op.saleOp] || 'q:' + op.saleOp));
        // после полуночи вчерашние продажи уже в «недавних» — отмену ищем и там
        const x = s.sales.find(y => y.id === sid) || s.recent.find(y => y.id === sid);
        const undo = y => {
          y.status = 'Отменена'; add(y.model, y.size, y.qty > 0 ? 1 : -1);
          s.cash.sales -= cashPart(y); s.cash.balance -= cashPart(y);
          if (y.userId === App.me.id) my(-y.sum, -y.qty, rowDay(y));
          // отменили возврат — исходная продажа снова обычная
          if (y.qty < 0 && y.ref) { const o = s.sales.find(z => z.id === y.ref) || s.recent.find(z => z.id === y.ref); if (o && /^Возврат/.test(o.status)) o.status = ''; }
        };
        if (x && !x.status) {
          const pair = exchangePair(s.sales.concat(s.recent), x); // обмен отменяется целиком, как на сервере
          undo(x); if (pair) undo(pair);
        }
      } else if (op.op === 'return') {
        const x = s.sales.find(y => y.id === op.sale) || s.recent.find(y => y.id === op.sale);
        if (x && !x.status) {
          const price = op.price || x.price, pay = op.pay || x.pay;
          x.status = 'Возврат';
          add(x.model, x.size, 1);
          // возврат записывается на продавшего (как на сервере); оплата частями — возвращается так же
          const k = pay === 'cash' && x.kaspi > 0 && !op.pay ? Math.min(x.kaspi, price) : 0;
          const row = { id: 'q:' + op.id, ts: op.ts, model: x.model, modelName: x.modelName, size: x.size, qty: -1, price, sum: -price,
            pay, kaspi: -k, status: '', user: x.user || App.me.name, userId: x.userId || App.me.id, by: App.me.name, pending: true, ref: x.id };
          exch[op.id] = { user: row.user, userId: row.userId };
          const d = opDay(op.ts);
          if (d >= td) s.sales.unshift(row);
          s.cash.sales += cashPart(row); s.cash.balance += cashPart(row);
          if (row.userId === App.me.id) my(-price, -1, d);
        }
      } else if (op.op === 'intake') {
        let mid = op.model;
        if (op.newModel) {
          mid = op.tempId;
          if (!s.models.find(x => x.id === mid)) s.models.unshift({ id: mid, spot: s.spot, name: op.newModel.name, color: op.newModel.color || '', sizeFrom: String(op.newModel.sizeFrom || ''),
            sizeTo: String(op.newModel.sizeTo || ''), price: Number(op.newModel.price) || 0, minPrice: 0, pattern: op.pattern || {}, photo: 0, sold14: 0, pending: true });
        }
        Object.keys(op.sizes || {}).forEach(k => add(mid, String(k), Number(op.sizes[k]) || 0));
        const m = s.models.find(x => x.id === mid);
        s.intakes.unshift({ id: 'q:' + op.id, ts: op.ts, user: App.me.name, model: mid, modelName: m ? title(m) : '', pairs: Object.values(op.sizes || {}).reduce((a, b) => a + Number(b), 0), pending: true });
      } else if (op.op === 'cash') {
        const row = { id: 'q:' + op.id, ts: op.ts, kind: op.kind, amount: op.amount, how: op.how || '', note: op.note || '', user: App.me.name, pending: true, status: 'pending' };
        if (op.kind === 'count') {
          row.expected = s.cash.balance; row.diff = op.amount - s.cash.balance;
          s.cash.lastCount = { ts: op.ts, expected: row.expected, actual: op.amount, diff: row.diff, user: App.me.name };
        } else if (op.kind === 'expense') { s.cash.expenses += op.amount; s.cash.pendingExp = (s.cash.pendingExp || 0) + op.amount; s.cash.balance -= op.amount; }
        else { s.cash.handed += op.amount; s.cash.balance -= op.amount; }
        s.cash.list.unshift(row);
      } else if (op.op === 'count') {
        const st = s.stock[op.model] = s.stock[op.model] || {};
        Object.keys(op.actual || {}).forEach(k => { st[k] = Number(op.actual[k]) || 0; });
      }
    }
    return s;
  },
};

// ─── окна продавца ───────────────────────────────────────

function findModel(id) { return App.state && App.state.models.find(m => m.id === id); }
function findSale(id) {
  const s = App.state; if (!s) return null;
  const look = x => s.sales.find(y => y.id === x) || (s.recent || []).find(y => y.id === x);
  // окно открыто на неотправленной продаже, а она тем временем записалась — ищем по номеру документа
  return look(id) || (/^q:/.test(id) && App.refs[id.slice(2)] ? look(App.refs[id.slice(2)]) : null);
}

SHEETS.sale = function (d) {
  const s = App.state, m = findModel(d.model) || d.m;
  if (!m) return { title: '', body: '<p>' + h(t('model_gone')) + '</p>' };
  d.m = m;
  const stock = s.stock[m.id] || {};
  const sizes = Seller.sizesOf(s, m);
  const price = d.price;
  let body = '<div class="row" style="margin-bottom:14px">' + Photos.html(m, 'thumb big') + '<div class="grow"><div style="font-weight:500">' + h(m.color || '') + '</div>' +
    '<div class="muted small">' + h(t('rec_price')) + ': ' + (m.price ? money(m.price) : '—') + (m.minPrice ? '<br>' + h(t('min_price')) + ': ' + money(m.minPrice) : '') + '</div></div></div>';
  body += '<div class="field-label">' + h(t('size')) + '</div><div class="sizes" role="group" aria-label="' + h(t('size')) + '">' + (sizes.length ? sizes.map(z => {
    const q = stock[z] || 0;
    return '<button class="size' + (q <= 0 ? ' zero' : '') + (q < 0 ? ' neg' : '') + '" data-act="pick-size" data-v="' + h(z) + '" aria-pressed="' + (d.size === z) + '"><b' + (String(z).length > 3 ? ' class="long"' : '') + '>' + h(z) + '</b><i>' + (q > 0 ? h(t('pcs', { n: q })) : h(t('none'))) + '</i></button>';
  }).join('') : '<p class="muted">' + h(t('no_sizes')) + '</p>') + '</div>';
  if (d.size && (stock[d.size] || 0) <= 0) {
    body += '<div class="note warn" style="margin-top:10px">' + h(t('size_zero', { size: d.size })) +
      ' <button class="btn link small" data-act="demand-from-sale">' + h(t('record_demand')) + '</button></div>';
  }
  body += '<div class="field-label" style="margin-top:16px">' + h(t('sold_for')) + '</div><div class="stepper">' +
    '<button data-act="price-step" data-v="-500" aria-label="−500">−</button>' +
    '<input class="input num" id="sale-price" inputmode="numeric" data-in="sale-price" value="' + (price || '') + '" aria-label="' + h(t('sold_for')) + '">' +
    '<button data-act="price-step" data-v="500" aria-label="+500">+</button></div>';
  body += '<div id="price-warn">' + priceWarn(m, price) + '</div>';
  // оплата и продажа — одним нажатием: «Наличные» или «Kaspi»
  body += '<div class="field-label" style="margin-top:16px">' + h(t('sell_how')) + '</div><div class="foot">' + saleButton(d) + '</div>';
  return { title: h(m.name), body };
};

function priceWarn(m, price) {
  if (!price) return '';
  if (m.minPrice && price < m.minPrice) return '<div class="note warn" style="margin-top:8px">' + h(t('below_min', { min: money(m.minPrice) })) + '</div>';
  if (m.price && Math.abs(price - m.price) >= m.price * 0.3) return '<div class="note warn" style="margin-top:8px">' + h(t('price_far', { rec: money(m.price) })) + '</div>';
  return '';
}
function saleButton(d) {
  if (!d.size || !(d.price > 0)) return '<div id="sale-go"><button class="btn primary block" disabled>' + h(!d.size ? t('pick_size') : t('enter_price')) + '</button></div>';
  const b = (pay, ic, label) => '<button class="btn primary sell-pay" data-act="sale-go" data-pay="' + pay + '">' + icon(ic) +
    '<span>' + h(label) + '<small class="num">' + money(d.price) + '</small></span></button>';
  if (!d.splitOpen) return '<div id="sale-go"><div class="seg">' + b('cash', 'cash', t('pay_cash')) + b('kaspi', 'phone', t('pay_kaspi')) + '</div>' +
    '<button class="btn link small" style="margin-top:6px" data-act="split-open">' + h(t('pay_split_open')) + '</button></div>';
  // оплата частями: сколько пришло на Kaspi, остальное — наличными
  return '<div id="sale-go"><label class="field" style="margin-bottom:8px"><span>' + h(t('split_kaspi_q')) + '</span>' +
    '<input class="input num" id="split-kaspi" inputmode="numeric" data-in="split-kaspi" value="' + h(d.kaspi || '') + '"></label>' +
    '<div id="split-btn">' + splitButton(d) + '</div>' +
    '<button class="btn link small" style="margin-top:6px" data-act="split-close">' + h(t('split_cancel')) + '</button></div>';
}
function splitButton(d) {
  const k = Number(d.kaspi) || 0, ok = k > 0 && k < d.price;
  return '<button class="btn primary block sell-pay" data-act="sale-go" data-pay="split"' + (ok ? '' : ' disabled') + '>' +
    (ok ? '<span>' + h(t('sell_go')) + '<small class="num">' + h(t('pay_split_n', { cash: money(d.price - k), kaspi: money(k) })) + '</small></span>' : h(t('split_enter'))) + '</button>';
}

SHEETS.saleInfo = function (d) {
  const x = findSale(d.id);
  if (!x) return { title: '', body: '<p>' + h(t('sale_gone')) + '</p>' };
  const cancelled = /^Отмен/.test(x.status);
  // возврат и обмен отменяет тот, кто их оформил (в их строке «Продавец» — автор первой продажи), как на сервере
  const mine = x.by ? x.by === App.me.name : x.userId === App.me.id;
  // неотправленная — время с этого телефона; записанная — по часам сервера (телефон может спешить или отставать)
  const fresh = (x.pending ? Date.now() : Date.now() + (Number(App.clockOff) || 0)) - x.ts < (App.state.undoMin || 15) * 60000;
  const pair = exchangePair(App.state.sales.concat(App.state.recent || []), x);
  let body = '<div class="card"><div class="kv"><span>' + h(t('when')) + '</span><b>' + h(whenLabel(x.ts)) + '</b></div>' +
    '<div class="kv"><span>' + h(t('size')) + '</span><b>' + h(x.size) + '</b></div>' +
    '<div class="kv"><span>' + h(x.qty < 0 ? t('refunded') : t('price')) + '</span><b class="num">' + money(Math.abs(x.sum)) + '</b></div>' +
    '<div class="kv"><span>' + h(t('payment')) + '</span><b>' + h(payLabel(x)) + '</b></div>' +
    '<div class="kv"><span>' + h(t('seller')) + '</span><b>' + h(x.user) + '</b></div>' +
    (x.status ? '<div class="kv"><span>' + h(t('status')) + '</span><b>' + h(/^Отмен/.test(x.status) ? t('cancelled') : t('returned')) + '</b></div>' : '') + '</div>';
  if (!cancelled && !/^Возврат/.test(x.status)) {
    if ((x.pending || mine) && fresh) {
      const a = pair && x.qty > 0 ? pair.size : x.size, b = pair && x.qty > 0 ? x.size : pair && pair.size;
      body += '<div class="foot"><button class="btn danger block" data-act="sale-cancel" data-id="' + h(x.id) + '">' + h(pair ? t('cancel_exchange', { a, b }) : x.qty < 0 ? t('cancel_return') : t('cancel_sale')) + '</button>' +
        '<p class="muted small">' + h(pair ? t('cancel_hint_exchange', { a, b }) : x.qty < 0 ? t('cancel_hint_return') : t('cancel_hint')) + '</p></div>';
    } else {
      body += '<p class="note" style="margin-top:12px">' + h(!mine && fresh ? t('cancel_other', { name: x.user, n: App.state.undoMin || 15 }) : t('cancel_owner_only', { n: App.state.undoMin || 15 })) + '</p>';
      if (x.qty > 0 && !x.pending) body += '<div class="foot"><button class="btn block" data-act="return-pick" data-id="' + h(x.id) + '">' + icon('undo') + h(t('customer_return')) + '</button></div>';
    }
  }
  return { title: h(x.modelName), body };
};

SHEETS.returns = function (d) {
  const s = App.state;
  const list = returnable(s, d.q);
  let body = '<p class="muted">' + h(t('return_pick')) + '</p><div class="search" style="margin-bottom:10px">' + icon('search') +
    '<input class="input" id="rq" type="search" data-in="rq" value="' + h(d.q || '') + '" placeholder="' + h(t('search_model')) + '" aria-label="' + h(t('search_model')) + '"></div><div id="rlist">' + returnList(list) + '</div>';
  return { title: h(t('customer_return')), body };
};
function returnable(s, q) {
  const seen = new Set();
  return s.sales.filter(x => x.qty > 0 && !x.status && !x.pending).concat((s.recent || []).filter(x => x.qty > 0 && !x.status && !x.pending))
    .filter(x => { if (seen.has(x.id)) return false; seen.add(x.id); return true; })
    .filter(x => textMatch(x.modelName + ' ' + x.size + ' ' + (x.user || ''), q));
}
function returnList(list) {
  if (!list.length) return '<div class="empty-box">' + h(t('return_none')) + '</div>';
  const more = list.length > 80 ? '<p class="muted small center">' + h(t('more_refine', { n: list.length - 80 })) + '</p>' : '';
  return '<div class="list">' + list.slice(0, 80).map(x => '<button class="item" data-act="return-pick" data-id="' + h(x.id) + '"><div class="grow"><div class="t">' + h(x.modelName) + ', ' + h(x.size) + '</div>' +
    '<div class="s">' + h(whenLabel(x.ts)) + ', ' + h(payLabel(x)) + '</div></div><div class="r num"><b>' + money(x.sum) + '</b></div></button>').join('') + '</div>' + more;
}

SHEETS.returnConfirm = function (d) {
  const x = findSale(d.id);
  if (!x) return { title: '', body: '<p>' + h(t('sale_gone')) + '</p>' };
  const m = findModel(x.model), s = App.state;
  const old = (s.returnDays || 14) * 86400e3 < Date.now() + (Number(App.clockOff) || 0) - x.ts;
  const ex = d.xsize && !old;
  let body;
  if (ex) {
    // обмен: деньги не двигаются — возврат старой пары и продажа новой по той же цене и оплате
    body = '<p>' + h(t('exchange_text', { name: x.modelName, a: x.size, b: d.xsize, pay: payLabel(x) })) + '</p>';
  } else {
    body = '<p>' + h(t('return_text', { name: x.modelName, size: x.size })) + '</p>' +
      '<div class="card"><div class="kv"><span>' + h(t('sold_when')) + '</span><b>' + h(whenLabel(x.ts)) + '</b></div>' +
      '<div class="kv"><span>' + h(t('refund_sum')) + '</span><b class="num">' + money(x.price) + '</b></div>' +
      '<div class="kv"><span>' + h(t('refund_how')) + '</span><b>' + h(x.kaspi ? payLabel(x) : t(x.pay === 'cash' ? 'refund_cash' : 'refund_kaspi')) + '</b></div></div>' +
      '<p class="muted small">' + h(x.kaspi ? t('return_note_split') : x.pay === 'cash' ? t('return_note_cash') : t('return_note_kaspi')) + '</p>';
  }
  if (old) body += '<p class="note warn">' + h(t('return_too_old', { n: s.returnDays || 14 })) + '</p>';
  else if (m) {
    const stock = s.stock[m.id] || {};
    const sizes = Seller.sizesOf(s, m).filter(z => String(z) !== String(x.size));
    if (sizes.length) body += '<div class="field-label" style="margin-top:14px">' + h(ex ? t('size') : t('exchange_pick')) + '</div><div class="sizes" role="group">' + sizes.map(z => {
      const q = stock[z] || 0;
      return '<button class="size' + (q <= 0 ? ' zero' : '') + '" data-act="exch-size" data-v="' + h(z) + '" aria-pressed="' + (d.xsize === z) + '"><b' + (String(z).length > 3 ? ' class="long"' : '') + '>' + h(z) + '</b><i>' + (q > 0 ? h(t('pcs', { n: q })) : h(t('none'))) + '</i></button>';
    }).join('') + '</div>';
  }
  body += '<div class="foot">' + (ex
    ? '<button class="btn primary block" data-act="exchange-go">' + h(t('exchange_go', { a: x.size, b: d.xsize })) + '</button>' +
      '<button class="btn block" style="margin-top:8px" data-act="return-go">' + h(t('exchange_refund', { sum: money(x.price) })) + '</button>'
    : '<button class="btn primary block" data-act="return-go"' + (old ? ' disabled' : '') + '>' + h(t('return_go_sum', { sum: money(x.price) })) + '</button>') + '</div>';
  return { title: h(t(ex ? 'exchange_title' : 'customer_return')), body };
};

// Пересчёт кассы: продавец считает наличные, разница записывается и видна владельцу.
SHEETS.cashCount = function (d) {
  const c = App.state.cash;
  const amount = d.amount === '' ? null : Number(d.amount);
  const diff = amount == null ? null : amount - c.balance;
  let body = '<p class="muted">' + h(t('cash_count_text')) + '</p>' +
    '<div class="card"><div class="kv"><span>' + h(t('cash_expected')) + (App.lastOk ? '<br><span class="muted small">' + h(t('as_of', { when: whenLabel(App.lastOk) })) + '</span>' : '') + '</span><b class="num">' + money(c.balance) + '</b></div></div>' +
    '<label class="field"><span>' + h(t('cash_actual')) + '</span><input class="input num" id="cc-amount" inputmode="numeric" data-in="cc-amount" value="' + h(d.amount) + '" autocomplete="off"></label>' +
    '<div id="cc-diff">' + cashCountDiff(diff) + '</div>' +
    '<div class="foot"><button class="btn primary block" data-act="cashcount-go" id="cc-go"' + (amount == null ? ' disabled' : '') + '>' + h(t('save')) + '</button></div>';
  return { title: h(t('cash_count')), body, focus: 'cc-amount' };
};
function cashCountDiff(diff) {
  if (diff == null) return '';
  if (!diff) return '<p class="note ok">' + h(t('count_match_long')) + '</p>';
  return '<p class="note ' + (diff < 0 ? 'bad' : 'warn') + '">' + h(diff < 0 ? t('count_short', { sum: money(-diff) }) : t('count_over', { sum: money(diff) })) + '</p>';
}

function cashRow(x) {
  let title, tag = '';
  if (x.kind === 'expense') title = t('expense') + (x.note ? ': ' + x.note : '');
  else if (x.kind === 'handover') title = t('handed');
  else if (x.kind === 'count') title = t('cash_count_done');
  else title = t('cash_adjust') + (x.note ? ': ' + x.note : '');
  if (x.pending) tag = '<span class="tag warn">' + h(t('not_sent')) + '</span>';
  else if (x.kind === 'handover') tag = x.confirmed ? '<span class="tag ok">' + h(t('received')) + '</span>' : x.status === 'rejected' ? '<span class="tag bad">' + h(t('rejected')) + '</span>' : '<span class="tag">' + h(t('awaiting')) + '</span>';
  else if (x.kind === 'expense') tag = x.status === 'ok' ? '<span class="tag ok">' + h(t('approved')) + '</span>' : x.status === 'rejected' ? '<span class="tag bad">' + h(t('rejected')) + '</span>' : '<span class="tag">' + h(t('awaiting')) + '</span>';
  else if (x.kind === 'count') tag = x.diff ? '<span class="tag ' + (x.diff < 0 ? 'bad' : 'warn') + '">' + h(signedMoney(x.diff)) + '</span>' : '<span class="tag ok">' + h(t('count_match')) + '</span>';
  return '<div class="item"><div class="grow"><div class="t">' + h(title) + '</div>' +
    '<div class="s">' + h(whenLabel(x.ts)) + (x.how ? ', ' + h(t('how_' + x.how)) : '') + '</div></div><div class="r"><b class="num">' + money(x.amount) + '</b><br>' + tag + '</div></div>';
}

SHEETS.cashOp = function (d) {
  const s = App.state;
  const handover = d.kind === 'handover';
  let body = '';
  if (handover) body += '<p class="muted">' + h(t('handover_text', { sum: money(s.cash.balance) })) + '</p>';
  body += '<label class="field"><span>' + h(t('amount')) + '</span><input class="input num" id="cash-amount" inputmode="numeric" data-in="cash-amount" data-select value="' + (d.amount || '') + '"></label>';
  if (handover) {
    body += '<div class="field-label">' + h(t('how')) + '</div><div class="seg" style="margin-bottom:14px">' +
      '<button data-act="cash-how" data-v="kaspi" aria-pressed="' + (d.how === 'kaspi') + '">' + icon('phone') + h(t('how_kaspi')) + '</button>' +
      '<button data-act="cash-how" data-v="hand" aria-pressed="' + (d.how === 'hand') + '">' + icon('cash') + h(t('how_hand')) + '</button></div>';
  } else {
    body += '<div class="field-label">' + h(t('expense_for')) + '</div><div class="chips" style="margin-bottom:8px">' +
      t('expense_chips').split(',').map(c => '<button class="chip" data-act="cash-chip" data-v="' + h(c) + '" aria-pressed="' + (d.note === c) + '">' + h(c) + '</button>').join('') + '</div>';
  }
  body += '<label class="field"><span>' + h(t('comment')) + '</span><input class="input" id="cash-note" data-in="cash-note" value="' + h(d.note || '') + '" maxlength="120"></label>';
  body += '<div class="foot"><button class="btn primary block" data-act="cash-go">' + h(handover ? t('handover_go', { sum: money(d.amount || 0) }) : t('expense_go', { sum: money(d.amount || 0) })) + '</button></div>';
  return { title: h(handover ? t('handover') : t('expense')), body, focus: 'cash-amount' };
};

SHEETS.demand = function (d) {
  const s = App.state;
  const m = d.model ? findModel(d.model) : null;
  let body = '<p class="muted">' + h(t('demand_text')) + '</p>';
  if (m) {
    body += '<div class="row" style="margin-bottom:12px">' + Photos.html(m, 'thumb') + '<div class="grow"><b>' + h(m.name) + '</b><div class="muted small">' + h(m.color) + '</div></div>' +
      '<button class="btn small" data-act="demand-model" data-v="">' + h(t('other_model')) + '</button></div>';
    const sizes = Seller.sizesOf(s, m);
    body += '<div class="field-label">' + h(t('size')) + '</div><div class="sizes">' + sizes.map(z => '<button class="size mini' + ((s.stock[m.id] || {})[z] > 0 ? '' : ' zero') + '" data-act="demand-size" data-v="' + h(z) + '" aria-pressed="' + (d.size === z) + '"><b>' + h(z) + '</b></button>').join('') + '</div>';
  }
  body += '<label class="field" style="margin-top:14px"><span>' + h(m ? t('demand_note_opt') : t('demand_note')) + '</span><input class="input" id="dem-note" data-in="dem-note" value="' + h(d.note || '') + '" maxlength="150" placeholder="' + h(t('demand_ph')) + '"></label>';
  body += '<div class="foot"><button class="btn primary block" data-act="demand-go">' + h(t('save')) + '</button></div>';
  return { title: h(t('asked_missing')), body };
};

// Приход: новая модель или существующая. Ростовка × коробки.
SHEETS.intake = function (d) {
  const s = App.state || {};
  const isOwner = App.me.role === 'owner';
  const m = d.model ? (findModel(d.model) || (Owner.model && Owner.model(d.model))) : null;
  const nm = d.newModel;
  let body = '';
  if (m) {
    body += '<div class="row" style="margin-bottom:12px">' + Photos.html(m, 'thumb big') + '<div class="grow"><b>' + h(m.name) + '</b><div class="muted small">' + h(m.color) +
      (m.price ? ', ' + money(m.price) : '') + '</div></div></div>';
  } else {
    body += '<label class="card row" style="cursor:pointer;margin-bottom:14px;border-style:dashed">' +
      (d.photo ? '<span class="ph thumb big"><img src="' + h(d.photo) + '" alt=""></span>' : '<span class="ph thumb big" style="display:grid;place-items:center;color:var(--kraft-ink)">' + icon('camera') + '</span>') +
      '<span class="grow"><b>' + h(d.photo ? t('photo_change') : t('photo_take')) + '</b><br><span class="muted small">' + h(t('photo_hint')) + '</span></span>' +
      '<input type="file" accept="image/*" data-change="intake-photo" class="sr"></label>';
    body += '<label class="field"><span>' + h(t('model_name')) + '</span><input class="input" id="nm-name" data-in="nm" data-k="name" value="' + h(nm.name || '') + '" maxlength="60" placeholder="' + h(t('model_name_ph')) + '"></label>';
    body += '<label class="field"><span>' + h(t('color')) + '</span><input class="input" id="nm-color" data-in="nm" data-k="color" value="' + h(nm.color || '') + '" maxlength="40" placeholder="' + h(t('color_ph')) + '"></label>';
    body += '<div class="row" style="align-items:flex-end"><label class="field grow"><span>' + h(t('size_from')) + '</span><input class="input num" id="nm-from" inputmode="decimal" data-in="nm-range" data-k="sizeFrom" value="' + h(nm.sizeFrom || '') + '"></label>' +
      '<label class="field grow"><span>' + h(t('size_to')) + '</span><input class="input num" id="nm-to" inputmode="decimal" data-in="nm-range" data-k="sizeTo" value="' + h(nm.sizeTo || '') + '"></label></div>';
    body += '<label class="field"><span>' + h(t('sale_price_label')) + '</span><input class="input num" id="nm-price" inputmode="numeric" data-in="nm" data-k="price" value="' + h(nm.price || '') + '" placeholder="7000"></label>';
    if (isOwner) body += '<label class="field"><span>' + h(t('cost_label')) + '</span><input class="input num" id="nm-cost" inputmode="numeric" data-in="nm" data-k="cost" value="' + h(nm.cost || '') + '"></label>';
  }
  const sizes = intakeSizes(d, m);
  body += '<div class="field-label" style="margin-top:6px">' + h(t('in_one_box')) + '</div>';
  if (sizes.length) {
    body += '<div class="boxrow">' + sizes.map(z => {
      const n = d.pattern[z] || 0;
      return '<div class="boxcell"><div class="size' + (n ? '' : ' zero') + '"><b>' + h(z) + '</b><i>×' + n + '</i></div>' +
        '<div class="pm"><button data-act="pat" data-v="' + h(z) + '" data-d="-1" aria-label="' + h(z) + ' −1">−</button><button data-act="pat" data-v="' + h(z) + '" data-d="1" aria-label="' + h(z) + ' +1">+</button></div></div>';
    }).join('') + '</div>';
    body += '<div class="row wrap-row" style="margin:10px 0 0"><button class="btn small" data-act="pat-all" data-v="1">' + h(t('one_each')) + '</button><button class="btn small" data-act="pat-all" data-v="0">' + h(t('clear')) + '</button>' +
      '<button class="btn small" data-act="pat-extra">' + h(t('add_size')) + '</button></div>';
    if (d.extraOpen) body += '<div class="row" style="margin-top:8px;align-items:flex-end"><label class="field grow" style="margin:0"><span>' + h(t('add_size_prompt')) + '</span>' +
      '<input class="input" id="extra-size" data-in="extra-size" value="' + h(d.extraVal || '') + '" maxlength="6" autocomplete="off"></label><button class="btn" data-act="pat-extra-add">' + h(t('add')) + '</button></div>';
  } else {
    body += '<p class="note">' + h(t('enter_range_first')) + '</p>';
  }
  const perBox = Object.values(d.pattern).reduce((a, b) => a + b, 0);
  body += '<div class="field-label" style="margin-top:16px">' + h(t('boxes_count')) + '</div><div class="stepper">' +
    '<button data-act="boxes" data-d="-1" aria-label="−1">−</button><input class="input num" id="boxes" inputmode="numeric" data-in="boxes" value="' + d.boxes + '" aria-label="' + h(t('boxes_count')) + '">' +
    '<button data-act="boxes" data-d="1" aria-label="+1">+</button></div>';
  body += '<p class="muted small" id="intake-total">' + h(intakeTotalText(d)) + '</p>';
  body += '<label class="row" style="gap:12px;margin:8px 0 4px;min-height:44px"><input type="checkbox" data-change="intake-initial" ' + (d.initial ? 'checked' : '') + ' style="width:22px;height:22px">' +
    '<span>' + h(t('initial_label')) + '<br><span class="muted small">' + h(t('initial_hint')) + '</span></span></label>';
  if (isOwner && App.state.spots && m) {
    const sp = App.state.spots.find(x => x.id === m.spot);
    body += '<p class="muted small">' + h(t('spot')) + ': ' + h(sp ? sp.name : m.spot) + '</p>';
  } else if (isOwner && App.state.spots) {
    body += '<label class="field"><span>' + h(t('spot')) + '</span><select class="input" data-change="intake-spot">' + App.state.spots.map(sp => '<option value="' + h(sp.id) + '"' + (sp.id === d.spot ? ' selected' : '') + '>' + h(sp.name) + '</option>').join('') + '</select></label>';
  }
  const total = perBox * (d.boxes || 0);
  body += '<div class="foot"><button class="btn primary block" id="intake-go" data-act="intake-go"' + (total ? '' : ' disabled') + '>' + h(total ? t('intake_go', { n: pairs(total) }) : t('intake_empty')) + '</button>' +
    // первый ввод остатков: много моделей подряд — окно не закрываем, диапазон и галочка остаются
    (!m ? '<button class="btn block" data-act="intake-go" data-next="1" style="margin-top:8px"' + (total ? '' : ' disabled') + '>' + h(t('intake_go_next')) + '</button>' : '') + '</div>';
  return { title: h(m ? t('intake_of') : t('new_model')), body, focus: m ? '' : 'nm-name' };
};

function intakeSizes(d, m) {
  const set = new Set(Object.keys(d.pattern));
  if (m) {
    sizesBetween(m.sizeFrom, m.sizeTo).forEach(x => set.add(x));
    Object.keys(m.pattern || {}).forEach(x => set.add(x));
  } else sizesBetween(d.newModel.sizeFrom, d.newModel.sizeTo).forEach(x => set.add(x));
  (d.extra || []).forEach(x => set.add(x));
  return Array.from(set).sort(sizeSort);
}
function intakeTotalText(d) {
  const perBox = Object.values(d.pattern).reduce((a, b) => a + b, 0);
  return t('intake_total', { box: pairs(perBox), boxes: d.boxes || 0, total: pairs(perBox * (d.boxes || 0)) });
}

SHEETS.install = function () {
  return { title: h(t('install_title')), body: '<div class="stack"><p>' + h(t('install_android')) + '</p><p>' + h(t('install_ios')) + '</p><p class="muted small">' + h(t('install_note')) + '</p></div>' };
};

// ─── действия продавца ───────────────────────────────────

Object.assign(ACTS, {
  tab(el) { App.tab = el.dataset.v; window.scrollTo(0, 0); render(); },
  'sell-open'(el) {
    const m = findModel(el.dataset.id); if (!m) return;
    Sheet.open('sale', { model: m.id, size: '', pay: '', price: m.price || 0 });
  },
  'pick-size'(el) { const d = Sheet.cur.data; d.size = el.dataset.v; Sheet.refresh(); },
  'pick-pay'(el) { const d = Sheet.cur.data; d.pay = el.dataset.v; Sheet.refresh(); },
  'price-step'(el) {
    const d = Sheet.cur.data; d.price = Math.max(0, (Number(d.price) || 0) + Number(el.dataset.v)); Sheet.refresh();
  },
  async 'sale-go'(el) {
    const d = Sheet.cur.data, s = App.state, m = findModel(d.model) || d.m;
    if (el && el.dataset && el.dataset.pay) d.pay = el.dataset.pay;
    if (!m || !d.size || !d.pay || !(d.price > 0) || d.busy) return;
    d.busy = true; // двойное нажатие — одна продажа
    try {
      if (((s.stock[m.id] || {})[d.size] || 0) <= 0 && !(await ask(t('size_zero_confirm', { size: d.size }), t('sell_anyway')))) return;
      // 800 вместо 8 000 (или лишний ноль) — один вопрос, про ноль; иначе — про минимальную цену
      if (d.price > 10000000) { toast(t('price_too_big'), { bad: true }); return; }
      if (!m.price && priceOdd(d.price, m) && !(await ask(t('price_big_confirm', { sum: money(d.price) }), t('sell_for', { sum: money(d.price) })))) return;
      const far = m.price && Math.abs(d.price - m.price) >= m.price * 0.3;
      if (far && !(await ask(t('price_far_confirm', { sum: money(d.price), rec: money(m.price) }), t('sell_for', { sum: money(d.price) })))) return;
      if (!far && m.minPrice && d.price < m.minPrice && !(await ask(t('below_min_confirm', { min: money(m.minPrice) }), t('sell_anyway')))) return;
    } finally { d.busy = false; }
    if (Sheet.cur && Sheet.cur.data !== d) return; // открыли другое окно
    const price = Math.round(d.price), split = d.pay === 'split', k = split ? Math.round(Number(d.kaspi) || 0) : 0;
    if (split && !(k > 0 && k < price)) return;
    const op = enqueue(split ? { op: 'sale', model: m.id, size: d.size, price, pay: 'split', kaspi: k } : { op: 'sale', model: m.id, size: d.size, price, pay: d.pay });
    if (Sheet.cur) closeSheet();
    const how = split ? t('pay_split_n', { cash: money(price - k), kaspi: money(k) }) : t('pay_' + d.pay);
    toast(t('sold_toast', { name: m.name, size: d.size, sum: money(price) + ', ' + how }), { action: t('cancel'), ms: 8000,
      fn: async () => { if (await ask(t('cancel_confirm', { name: m.name, size: d.size }), t('cancel_sale'), { danger: true, cancel: t('keep') })) cancelSaleOp(op); } });
  },
  'sale-open'(el) { Sheet.open('saleInfo', { id: el.dataset.id }); },
  async 'sale-cancel'(el) {
    const x = findSale(el.dataset.id); if (!x) return;
    const pair = exchangePair(App.state.sales.concat(App.state.recent || []), x);
    const a = pair && x.qty > 0 ? pair.size : x.size, b = pair && x.qty > 0 ? x.size : pair && pair.size;
    const q = pair ? t('cancel_exchange_q', { name: x.modelName, a, b }) : x.qty < 0 ? t('cancel_return_q', { name: x.modelName, size: x.size }) : t('cancel_confirm', { name: x.modelName, size: x.size });
    if (!(await ask(q, pair ? t('cancel_exchange_go') : x.qty < 0 ? t('cancel_return') : t('cancel_sale'), { danger: true, cancel: t('keep') }))) return;
    cancelSale(x, pair);
    closeSheet();
  },
  'return-open'() { Sheet.open('returns', { q: '' }); },
  'return-pick'(el) {
    const x = findSale(el.dataset.id); if (!x) return;
    Sheet.open('returnConfirm', { id: x.id });
  },
  'return-go'() {
    const x = findSale(Sheet.cur.data.id); if (!x) return;
    enqueue({ op: 'return', sale: x.id });
    closeSheet();
    toast(t('return_done_sum', { sum: money(x.price), how: x.kaspi ? payLabel(x) : t(x.pay === 'cash' ? 'refund_cash' : 'refund_kaspi') }));
  },
  'split-open'() { const d = Sheet.cur.data; d.splitOpen = true; d.pay = 'split'; document.getElementById('sale-go').outerHTML = saleButton(d); const el = document.getElementById('split-kaspi'); if (el) el.focus(); },
  'split-close'() { const d = Sheet.cur.data; d.splitOpen = false; d.pay = ''; d.kaspi = ''; document.getElementById('sale-go').outerHTML = saleButton(d); },
  'exch-size'(el) { const d = Sheet.cur.data; d.xsize = el.dataset.v && d.xsize !== el.dataset.v ? el.dataset.v : ''; Sheet.refresh(); },
  async 'exchange-go'() {
    const d = Sheet.cur.data, x = findSale(d.id), s = App.state;
    if (!x || !d.xsize || d.busy) return;
    d.busy = true;
    try { if (((s.stock[x.model] || {})[d.xsize] || 0) <= 0 && !(await ask(t('size_zero_confirm', { size: d.xsize }), t('sell_anyway')))) return; }
    finally { d.busy = false; }
    if (!Sheet.cur || Sheet.cur.data !== d) return;
    const r = enqueue({ op: 'return', sale: x.id, note: t('exchange_note', { b: d.xsize }) });
    enqueue(Object.assign({ op: 'sale', model: x.model, size: d.xsize, price: x.price, after: r.id }, x.kaspi > 0 ? { pay: 'split', kaspi: x.kaspi } : { pay: x.pay }));
    closeSheet();
    toast(t('exchange_done', { a: x.size, b: d.xsize }));
  },
  'cashcount-open'() { Sheet.open('cashCount', { amount: '' }); if (App.net !== 'offline') sync(); },
  async 'cashcount-go'() {
    const d = Sheet.cur.data;
    if (d.amount === '') return;
    const amount = Math.round(Number(d.amount) || 0);
    const diff = amount - App.state.cash.balance;
    if (diff && !(await ask(diff < 0 ? t('count_short_confirm', { sum: money(-diff) }) : t('count_over_confirm', { sum: money(diff) }), t('save')))) return;
    const stale = App.net !== 'ok' && App.net !== 'sending'; // до enqueue: он сразу начинает отправку
    enqueue({ op: 'cash', kind: 'count', amount, seen: diff });
    closeSheet();
    toast(stale ? t('count_saved_offline') : diff ? t('count_saved_diff', { sum: signedMoney(diff) }) : t('count_match_long'), !stale && App.state.cash.balance > 0 ? { action: t('handover'), fn: () => ACTS['handover-open'](), ms: 8000 } : {});
  },
  'handover-open'() { Sheet.open('cashOp', { kind: 'handover', amount: Math.max(0, App.state.cash.balance), how: 'kaspi', note: '' }); },
  'expense-open'() { Sheet.open('cashOp', { kind: 'expense', amount: '', note: '' }); },
  'cash-how'(el) { Sheet.cur.data.how = el.dataset.v; Sheet.refresh(); },
  'cash-chip'(el) { Sheet.cur.data.note = el.dataset.v; Sheet.refresh(); },
  async 'cash-go'() {
    const d = Sheet.cur.data;
    if (d.busy) return;
    const amount = Math.round(Number(String(d.amount).replace(/\s/g, '')) || 0);
    if (!(amount > 0)) { toast(t('enter_amount'), { bad: true }); return; }
    if (d.kind === 'expense' && !d.note) { toast(t('expense_need_note'), { bad: true }); return; }
    const bal = App.me.role === 'owner' ? null : App.state.cash.balance;
    if (bal != null && amount > Math.max(0, bal)) {
      d.busy = true;
      let ok; try { ok = await ask(t('cash_over_q', { sum: money(amount), bal: money(Math.max(0, bal)) }), d.kind === 'expense' ? t('expense_go', { sum: money(amount) }) : t('handover_go', { sum: money(amount) })); } finally { d.busy = false; }
      if (!ok || !Sheet.cur || Sheet.cur.data !== d) return;
    }
    const op = { op: 'cash', kind: d.kind, amount, how: d.how || '', note: d.note || '' };
    if (App.me.role === 'owner') op.spot = d.spot;
    enqueue(op);
    closeSheet();
    toast(d.kind === 'expense' ? t('expense_done', { sum: money(amount) }) : t('handover_done', { sum: money(amount) }));
  },
  'demand-open'() { Sheet.open('demand', { model: '', size: '', note: '' }); },
  'demand-from-sale'() { const d = Sheet.cur.data; Sheet.open('demand', { model: d.model, size: d.size, note: '' }); },
  'demand-model'(el) { Sheet.cur.data.model = el.dataset.v; Sheet.cur.data.size = ''; Sheet.refresh(); },
  'demand-size'(el) { const d = Sheet.cur.data; d.size = d.size === el.dataset.v ? '' : el.dataset.v; Sheet.refresh(); },
  'demand-go'() {
    const d = Sheet.cur.data;
    if (!d.model && !(d.note || '').trim()) { toast(t('demand_need'), { bad: true }); return; }
    enqueue({ op: 'demand', model: d.model || '', size: d.size || '', note: (d.note || '').trim() });
    closeSheet();
    toast(t('demand_done'));
  },
  'intake-new'() {
    const s = App.state;
    // владелец: точка — выбранная сверху (или первая); размеры по умолчанию — как на этой точке
    const spId = s.spot || App.me.spot || App.ui.spot || (s.spots && s.spots[0] && s.spots[0].id) || '';
    const spot = (s.spots || []).find(x => x.id === spId) || {};
    const d = { model: '', newModel: { name: '', color: '', sizeFrom: spot.sizeFrom || '', sizeTo: spot.sizeTo || '', price: '', cost: '' }, pattern: {}, boxes: 1, initial: false, photo: '', spot: spId };
    sizesBetween(d.newModel.sizeFrom, d.newModel.sizeTo).forEach(z => { d.pattern[z] = 1; });
    Sheet.open('intake', d);
  },
  'intake-existing'(el) {
    const m = findModel(el.dataset.id) || (Owner.model && Owner.model(el.dataset.id)); if (!m) return;
    const d = { model: m.id, pattern: {}, boxes: 1, initial: false, spot: m.spot };
    if (m.pattern && Object.keys(m.pattern).length) Object.assign(d.pattern, m.pattern);
    else sizesBetween(m.sizeFrom, m.sizeTo).forEach(z => { d.pattern[z] = 1; });
    Sheet.open('intake', d);
  },
  pat(el) {
    const d = Sheet.cur.data, z = el.dataset.v;
    d.pattern[z] = Math.max(0, Math.min(99, (d.pattern[z] || 0) + Number(el.dataset.d)));
    if (!d.pattern[z]) delete d.pattern[z];
    Sheet.refresh();
  },
  'pat-all'(el) {
    const d = Sheet.cur.data, m = d.model ? (findModel(d.model) || (Owner.model && Owner.model(d.model))) : null;
    const v = Number(el.dataset.v);
    const sizes = intakeSizes(d, m);
    d.pattern = {};
    if (v) sizes.forEach(z => { d.pattern[z] = v; });
    Sheet.refresh();
  },
  'pat-extra'() { Sheet.cur.data.extraOpen = true; Sheet.refresh(); const el = document.getElementById('extra-size'); if (el) el.focus(); },
  'pat-extra-add'() {
    const d = Sheet.cur.data;
    const z = normSize(d.extraVal);
    if (!z) { toast(t('bad_size'), { bad: true }); return; }
    d.extra = (d.extra || []).concat([z]); d.pattern[z] = d.pattern[z] || 1; d.extraOpen = false; d.extraVal = '';
    Sheet.refresh();
  },
  boxes(el) { const d = Sheet.cur.data; d.boxes = Math.max(1, Math.min(99, (Number(d.boxes) || 1) + Number(el.dataset.d))); Sheet.refresh(); },
  async 'intake-go'(el) {
    const d = Sheet.cur.data;
    if (d.busy) return;
    const next = !!(el && el.dataset && el.dataset.next);
    const perBox = Object.values(d.pattern).reduce((a, b) => a + b, 0);
    const boxes = Math.max(1, Number(d.boxes) || 1);
    if (!perBox) { toast(t('intake_empty'), { bad: true }); return; }
    const sizes = {};
    Object.keys(d.pattern).forEach(z => { if (d.pattern[z]) sizes[z] = d.pattern[z] * boxes; });
    const op = { op: 'intake', sizes, pattern: d.pattern, boxes, initial: !!d.initial };
    if (App.me.role === 'owner') op.spot = d.spot;
    let name;
    if (d.model) { op.model = d.model; const m = findModel(d.model) || (Owner.model && Owner.model(d.model)); name = m ? m.name : ''; }
    else {
      const nm = d.newModel;
      if (!(nm.name || '').trim()) { toast(t('need_name'), { bad: true }); document.getElementById('nm-name') && document.getElementById('nm-name').focus(); return; }
      if (!(digits(nm.price) > 0) && !(App.me.role === 'owner')) { toast(t('need_price'), { bad: true }); document.getElementById('nm-price') && document.getElementById('nm-price').focus(); return; }
      // такая модель на точке уже есть (то же название и цвет) — предлагаем добавить пары к ней, а не заводить вторую плитку
      const norm = v => String(v || '').trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ');
      const spot = App.me.role === 'owner' ? d.spot : App.me.spot;
      const twin = (App.state.models || []).find(m => m.active !== false && (!m.spot || m.spot === spot) &&
        norm(m.name) === norm(nm.name) && norm(m.color) === norm(nm.color));
      if (twin) {
        d.busy = true;
        let same;
        try { same = await ask(t('twin_q', { name: twin.name + (twin.color ? ' (' + twin.color + ')' : ''), price: twin.price ? money(twin.price) : '—' }), t('twin_add'), { cancel: t('twin_new') }); }
        finally { d.busy = false; }
        if (Sheet.cur && Sheet.cur.data !== d) return; // окно закрыли, пока спрашивали
        if (same) {
          op.model = twin.id;
          enqueue(op);
          toast(t('intake_done', { name: twin.name, n: pairs(perBox * boxes) }));
          if (next) {
            const pat = {};
            sizesBetween(nm.sizeFrom, nm.sizeTo).forEach(z => { pat[z] = 1; });
            Sheet.cur.data = { model: '', newModel: { name: '', color: '', sizeFrom: nm.sizeFrom, sizeTo: nm.sizeTo, price: '', cost: '' }, pattern: pat, boxes: 1, initial: d.initial, photo: '', spot: d.spot };
            Sheet.refresh(true);
          } else closeSheet();
          return;
        }
      }
      op.tempId = 'new-' + uuid().slice(0, 8);
      op.newModel = { name: nm.name.trim(), color: (nm.color || '').trim(), sizeFrom: nm.sizeFrom, sizeTo: nm.sizeTo, price: digits(nm.price) || '', cost: digits(nm.cost) || '' };
      if (d.photo) { op.newModel.photo = d.photo; Photos.set(op.tempId, d.photo); }
      name = op.newModel.name;
    }
    enqueue(op);
    toast(t('intake_done', { name, n: pairs(perBox * boxes) }));
    if (next && !d.model) {
      // следующая модель: то же окно, тот же диапазон размеров, точка и «уже было на точке»
      const nm = d.newModel, pat = {};
      sizesBetween(nm.sizeFrom, nm.sizeTo).forEach(z => { pat[z] = 1; });
      Sheet.cur.data = { model: '', newModel: { name: '', color: '', sizeFrom: nm.sizeFrom, sizeTo: nm.sizeTo, price: '', cost: '' }, pattern: pat, boxes: 1, initial: d.initial, photo: '', spot: d.spot };
      Sheet.refresh(true);
      return;
    }
    closeSheet();
  },
  'install-open'() { Sheet.open('install'); },
});

Object.assign(INPUTS, {
  q(el) { App.ui.q = el.value; const g = document.getElementById('grid'); if (g) g.innerHTML = Seller.grid(App.state, el.value); },
  iq(el) { App.ui.iq = el.value; const g = document.getElementById('igrid'); if (g) g.innerHTML = Seller.intakeList(App.state, el.value); },
  rq(el) {
    const d = Sheet.cur.data; d.q = el.value;
    document.getElementById('rlist').innerHTML = returnList(returnable(App.state, el.value));
  },
  'sale-price'(el) {
    const d = Sheet.cur.data; d.price = digits(el.value);
    const m = findModel(d.model) || d.m;
    document.getElementById('price-warn').innerHTML = m ? priceWarn(m, d.price) : '';
    document.getElementById('sale-go').outerHTML = saleButton(d);
  },
  'cc-amount'(el) {
    const d = Sheet.cur.data; d.amount = amountIn(el.value);
    const c = App.state.cash;
    document.getElementById('cc-diff').innerHTML = cashCountDiff(d.amount === '' ? null : d.amount - c.balance);
    document.getElementById('cc-go').disabled = d.amount === '';
  },
  'extra-size'(el) { Sheet.cur.data.extraVal = el.value; },
  'split-kaspi'(el) { const d = Sheet.cur.data; d.kaspi = digits(el.value); const b = document.getElementById('split-btn'); if (b) b.innerHTML = splitButton(d); },
  'cash-amount'(el) {
    const d = Sheet.cur.data; d.amount = digits(el.value);
    const b = document.querySelector('[data-act="cash-go"]');
    if (b) b.textContent = d.kind === 'handover' ? t('handover_go', { sum: money(d.amount) }) : t('expense_go', { sum: money(d.amount) });
  },
  'cash-note'(el) { Sheet.cur.data.note = el.value; },
  'dem-note'(el) { Sheet.cur.data.note = el.value; },
  nm(el) { Sheet.cur.data.newModel[el.dataset.k] = el.value; },
  'nm-range'(el) {
    const d = Sheet.cur.data; d.newModel[el.dataset.k] = el.value.replace(',', '.');
    clearTimeout(INPUTS._rt);
    INPUTS._rt = setTimeout(() => {
      // новый размерный ряд: уже выставленные количества сохраняем, новые размеры — по одной паре
      const list = sizesBetween(d.newModel.sizeFrom, d.newModel.sizeTo);
      if (list.length) { const old = d.pattern || {}; d.pattern = {}; list.forEach(z => { d.pattern[z] = old[z] != null ? old[z] : 1; }); }
      const a = document.activeElement; const id = a && a.id;
      Sheet.refresh();
      if (id) { const e2 = document.getElementById(id); if (e2) e2.focus(); }
    }, 700);
  },
  boxes(el) {
    // «1.5» или «2 шт» — не 15 и не 2: только целое число коробок, иначе 0 (кнопка «Записать» неактивна)
    const v = el.value.trim();
    const d = Sheet.cur.data; d.boxes = /^\d{1,2}$/.test(v) ? Math.min(99, Number(v)) : 0;
    document.getElementById('intake-total').textContent = intakeTotalText(d);
    const perBox = Object.values(d.pattern).reduce((a, b) => a + b, 0), total = perBox * d.boxes;
    const b = document.getElementById('intake-go'); b.disabled = !total; b.textContent = total ? t('intake_go', { n: pairs(total) }) : perBox ? t('boxes_need') : t('intake_empty');
  },
  async 'intake-photo'(el) {
    const f = el.files && el.files[0]; if (!f) return;
    try { Sheet.cur.data.photo = await compressPhoto(f); Sheet.refresh(); }
    catch (e) { toast(t('photo_fail'), { bad: true }); }
  },
  'intake-initial'(el) { Sheet.cur.data.initial = el.checked; },
  'intake-spot'(el) {
    const d = Sheet.cur.data; d.spot = el.value;
    // новая модель без размеров — берём размеры точки (женская 36–41, мужская 40–45)
    const sp = (App.state.spots || []).find(x => x.id === el.value);
    if (d.newModel && !d.newModel.sizeFrom && !d.newModel.sizeTo && sp && sp.sizeFrom) {
      d.newModel.sizeFrom = sp.sizeFrom; d.newModel.sizeTo = sp.sizeTo;
      if (!Object.keys(d.pattern).length) sizesBetween(sp.sizeFrom, sp.sizeTo).forEach(z => { d.pattern[z] = 1; });
      Sheet.refresh();
    }
  },
});

// Отмена продажи. Ещё не ушла — просто убираем с телефона. Уже в пути или записана —
// отправляем отмену; сервер найдёт продажу по номеру документа или по id операции.
function cancelSaleOp(op) {
  if (unqueue(op.id)) { toast(t('cancelled_done')); return; }
  const ref = App.refs[op.id];
  enqueue(ref ? { op: 'cancel', sale: ref } : { op: 'cancel', saleOp: op.id });
  toast(t('cancelled_done'));
}
// у модели нет рекомендованной цены: лишний или потерянный ноль видно по ценам других моделей точки
function priceOdd(price, m) {
  const ps = (App.state.models || []).filter(y => y.id !== m.id && y.price > 0 && (!m.spot || !y.spot || y.spot === m.spot)).map(y => y.price);
  const top = ps.length ? Math.max.apply(null, ps) : 0, low = ps.length ? Math.min.apply(null, ps) : 0;
  return price < 1000 || price > Math.max(top * 2, 50000) || (low >= 3000 && price < low / 3);
}
function cancelSale(x, pair) {
  const one = y => {
    if (!y.pending) { enqueue({ op: 'cancel', sale: y.id }); return; }
    const id = y.id.slice(2);
    if (unqueue(id)) return;
    const ref = App.refs[id];
    enqueue(ref ? { op: 'cancel', sale: ref } : { op: 'cancel', saleOp: id });
  };
  one(x);
  // обмен: обе половины на сервере — он отменит вторую сам; неотправленную половину убираем отдельно
  if (pair && (pair.pending || x.pending)) one(pair);
  toast(pair ? t('exchange_cancelled') : x.qty < 0 ? t('return_cancelled') : t('cancelled_done'));
}
