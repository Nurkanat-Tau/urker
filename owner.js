// Экран владельца: обзор (деньги, выручка, прибыль), остатки и «что докупить», журнал, настройки.
'use strict';

const C_CASH = '#C2830A', C_KASPI = '#2445B0'; // проверено validate_palette.js: оба проходят все проверки

const Owner = {
  render() {
    if (!App.tab || !['dash', 'stock', 'log', 'more'].includes(App.tab)) App.tab = 'dash';
    const s = App.state;
    const body = { dash: this.dash, stock: this.stockTab, log: this.logTab, more: this.moreTab }[App.tab].call(this, s);
    const tabs = [['dash', 'chart', t('tab_dash')], ['stock', 'layers', t('tab_stock')], ['log', 'list', t('tab_log')], ['more', 'more', t('tab_more')]];
    const att = this.attention(s).reduce((a, x) => a + (x.n || 0), 0);
    return '<div class="screen"><header class="top"><h1>' + h(t('owner_title')) + '<small>' + h(App.me.name) + '</small></h1>' + netHtml() + '</header>' +
      '<main class="wrap">' + body + '</main>' +
      '<nav class="tabbar">' + tabs.map(([id, ic, label]) => '<button data-act="tab" data-v="' + id + '"' + (App.tab === id ? ' aria-current="page"' : '') + '>' + icon(ic) + '<span>' + h(label) + '</span>' +
        (id === 'log' && att ? '<span class="badge">' + att + '</span>' : '') + '</button>').join('') + '</nav></div>';
  },

  // ── период и точка ───────────────────────────────────
  range() {
    const td = serverToday(), p = App.ui.period || 'month';
    if (p === 'today') return { from: td, to: td };
    if (p === 'yesterday') { const y = addDays(td, -1); return { from: y, to: y }; }
    if (p === '7d') return { from: addDays(td, -6), to: td };
    if (p === '30d') return { from: addDays(td, -29), to: td };
    if (p === 'prev') {
      const first = td.slice(0, 7) + '-01', last = addDays(first, -1);
      return { from: last.slice(0, 7) + '-01', to: last };
    }
    return { from: td.slice(0, 7) + '-01', to: td };
  },
  // период, за который реально показываем цифры: без связи — тот, за который данные есть на телефоне
  viewRange() { const s = App.state; return this.stale() ? { from: s.from, to: s.to } : this.range(); },
  loaded() { const r = this.range(), s = App.state; return !!(s && ((s.from === r.from && s.to === r.to) || this.stale())); },
  // нет связи, а на телефоне данные за другой период — показываем их с пометкой, а не «Загрузка…» без конца
  stale() {
    const r = this.range(), s = App.state;
    return !!(s && s.from && (s.from !== r.from || s.to !== r.to) && (App.net === 'offline' || App.net === 'error'));
  },
  controls(withPeriod) {
    const s = App.state;
    const periods = [['today', t('p_today')], ['yesterday', t('p_yesterday')], ['7d', t('p_7d')], ['month', t('p_month')], ['30d', t('p_30d')], ['prev', t('p_prev')]];
    const spot = App.ui.spot || '';
    let html = '';
    if (withPeriod) html += '<div class="chips" role="group" aria-label="' + h(t('period')) + '">' + periods.map(([id, l]) => '<button class="chip" data-act="period" data-v="' + id + '" aria-pressed="' + ((App.ui.period || 'month') === id) + '">' + h(l) + '</button>').join('') + '</div>';
    if (s.spots.length > 1) html += '<div class="chips" role="group" aria-label="' + h(t('spot')) + '"><button class="chip" data-act="spot-f" data-v="" aria-pressed="' + (!spot) + '">' + h(t('all_spots')) + '</button>' +
      s.spots.map(sp => '<button class="chip" data-act="spot-f" data-v="' + h(sp.id) + '" aria-pressed="' + (spot === sp.id) + '">' + h(sp.name) + '</button>').join('') + '</div>';
    if (withPeriod) {
      const r = this.viewRange();
      html += '<p class="muted small" style="margin:2px 0 8px">' + h(r.from === r.to ? dateLabel(r.from, true) : dateLabel(r.from) + ' — ' + dateLabel(r.to, true)) +
        (this.loaded() ? '' : ', ' + h(t('loading'))) + '</p>';
      this._stale = this.stale();
      if (this._stale) html += '<p class="note warn">' + h(t('offline_old', { range: s.from === s.to ? dateLabel(s.from, true) : dateLabel(s.from) + ' — ' + dateLabel(s.to, true), when: App.lastOk ? whenLabel(App.lastOk) : '—' })) + '</p>';
    }
    return html;
  },
  spotName(id) { const sp = App.state.spots.find(x => x.id === id); return sp ? sp.name : id; },
  model(id) { return App.state && App.state.models.find(m => m.id === id); },
  inSpot(x) { return !App.ui.spot || x.spot === App.ui.spot; },
  // модели без закупки, которые портят прибыль: есть на точке или продавались без закупки (один список для подсказки и вкладки)
  noCostModels() {
    const s = App.state, soldNoCost = new Set((s.sales || []).filter(x => !(x.cost > 0) && x.qty > 0).map(x => x.model));
    return s.models.filter(m => !m.cost && this.inSpot(m) && (soldNoCost.has(m.id) || (m.active && this.totalStock(m.id) > 0)));
  },
  // список «Все модели»: поиск по словам (ё = е), сверху — в продаже и с большим остатком
  listModels(q) {
    return App.state.models.filter(m => this.inSpot(m) && (!q || textMatch(m.name + ' ' + m.color + ' ' + m.id, q)))
      .sort((a, b) => (b.active - a.active) || this.totalStock(b.id) - this.totalStock(a.id) || a.name.localeCompare(b.name));
  },

  // ── расчёты ──────────────────────────────────────────
  // обмен размера (возврат + новая пара без денег) — не возврат денег
  exchSet() { return new Set((App.state.sales || []).filter(x => x.qty > 0 && x.ref).map(x => x.ref)); },
  isExch(x, set) { return x.qty < 0 && !!(x.exch || (set && set.has(x.id)) || /^обмен на |өлшеміне ауыстыру$/.test(x.note || '')); },
  // allSpots: без фильтра точки (зарплата человека — за все точки, где он работал в месяце)
  calc(from, to, allSpots) {
    const s = App.state, ex = this.exchSet(), inSp = x => allSpots || this.inSpot(x);
    const r = { revenue: 0, pairs: 0, cash: 0, kaspi: 0, gross: 0, costKnownPairs: 0, costUnknownPairs: 0, disc: 0, discPairs: 0,
      cancelled: 0, returns: 0, belowMin: 0, byModel: {}, bySeller: {}, bySpot: {}, expenses: 0 };
    // расходы точек за период (отклонённые не считаются) — для «прибыль после расходов»
    (s.cash || []).forEach(c => {
      const d = dayOf(c.ts);
      if (c.kind === 'expense' && c.status !== 'rejected' && d >= from && d <= to && inSp(c)) r.expenses += c.amount;
    });
    s.sales.forEach(x => {
      const d = dayOf(x.ts);
      if (d < from || d > to || !inSp(x)) return;
      if (/^Отмен/.test(x.status)) { r.cancelled++; return; }
      const back = x.qty < 0 && !this.isExch(x, ex);
      r.revenue += x.sum; r.pairs += x.qty;
      r.cash += cashPart(x); r.kaspi += kaspiPart(x);
      if (x.cost > 0) { r.gross += x.sum - x.cost * x.qty; r.costKnownPairs += x.qty; } else r.costUnknownPairs += x.qty;
      if (back) r.returns++;
      if (x.qty > 0 && x.rec > 0) { r.disc += x.rec - x.price; r.discPairs++; }
      const m = this.model(x.model);
      if (x.qty > 0 && m && m.minPrice && x.price < m.minPrice) r.belowMin++;
      const bm = r.byModel[x.model] = r.byModel[x.model] || { pairs: 0, sum: 0, name: x.modelName };
      bm.pairs += x.qty; bm.sum += x.sum;
      const bs = r.bySeller[x.userId] = r.bySeller[x.userId] || { pairs: 0, sum: 0, name: x.user, disc: 0, discPairs: 0, returns: 0 };
      bs.pairs += x.qty; bs.sum += x.sum; if (x.qty > 0 && x.rec > 0) { bs.disc += x.rec - x.price; bs.discPairs++; } if (back) bs.returns++;
      const sp = r.bySpot[x.spot] = r.bySpot[x.spot] || { cash: 0, kaspi: 0, sum: 0, pairs: 0 };
      sp.sum += x.sum; sp.pairs += x.qty; sp.cash += cashPart(x); sp.kaspi += kaspiPart(x);
    });
    return r;
  },

  attention(s) {
    if (!s || !s.intakes) return [];
    const out = [];
    // в Google Таблице сдвинули колонки — сервер остановил запись, пока их не вернут
    if (/^sheet_changed/.test(App.netErr || '')) out.push({ n: 1, text: errText(App.netErr), act: 'net' });
    const unchecked = s.intakes.filter(p => !p.checked && this.inSpot(p));
    if (unchecked.length) out.push({ n: unchecked.length, text: t('att_intakes', { n: unchecked.length }), act: 'goto-log', v: 'intakes' });
    const unconf = s.cash.filter(c => c.kind === 'handover' && !c.confirmed && c.status !== 'rejected' && this.inSpot(c));
    if (unconf.length) out.push({ n: unconf.length, text: t('att_cash', { n: unconf.length, sum: money(unconf.reduce((a, c) => a + c.amount, 0)) }), act: 'goto-log', v: 'cash' });
    const exp = s.cash.filter(c => c.kind === 'expense' && c.status === 'pending' && this.inSpot(c));
    if (exp.length) out.push({ n: exp.length, text: t('att_expenses', { n: exp.length, sum: money(exp.reduce((a, c) => a + c.amount, 0)) }), act: 'goto-log', v: 'cash' });
    Object.keys(s.balances || {}).forEach(sp => {
      const lc = s.balances[sp].lastCount;
      if (!lc || lc.diff >= 0 || !this.inSpot({ spot: sp }) || Date.now() - lc.ts > 7 * DAY) return;
      out.push({ n: 1, text: t('att_short', { spot: this.spotName(sp), sum: money(-lc.diff), when: whenLabel(lc.ts), who: lc.user }), act: 'goto-log', v: 'cash' });
    });
    // отмены и возвраты продавцов за 2 дня — так из кассы чаще всего «уходят» деньги
    const since = Date.now() - 2 * DAY;
    const undoSrc = s.undo2 || s.sales, ex = this.exchSet();
    const undo = undoSrc.filter(x => x.ts >= since && this.inSpot(x) && x.userId !== App.me.id && !(x.by && x.by === App.me.name) &&
      ((x.qty < 0 && !this.isExch(x, ex)) || (/^Отмен/.test(x.status) && x.status !== 'Отменена: ' + App.me.name)));
    if (undo.length) out.push({ n: 0, text: t('att_undo', { n: undo.length, sum: money(undo.reduce((a, x) => a + Math.abs(x.price || 0), 0)) }), act: 'goto-undo' });
    if (s.security && s.security.locked) out.push({ n: 1, text: t('att_locked'), act: 'goto-more' });
    else if (s.security && s.security.failsToday >= 5) out.push({ n: 0, text: t('att_fails', { n: s.security.failsToday }), act: 'goto-more' });
    let neg = 0;
    Object.keys(s.stock).forEach(sp => { if (App.ui.spot && sp !== App.ui.spot) return; Object.values(s.stock[sp]).forEach(sz => { if (Object.values(sz).some(q => q < 0)) neg++; }); });
    if (neg) out.push({ n: neg, text: t('att_negative', { n: neg }), act: 'goto-stock', v: 'all' });
    const noCost = this.noCostModels().length;
    if (noCost) out.push({ n: 0, text: t('att_nocost', { n: noCost }), act: 'goto-stock', v: 'nocost' });
    if (App.failed.length) out.push({ n: App.failed.length, text: t('att_failed', { n: App.failed.length }), act: 'net' });
    return out;
  },

  totalStock(modelId, spot) {
    const s = App.state; let n = 0;
    Object.keys(s.stock).forEach(sp => {
      if (spot && sp !== spot) return;
      if (!spot && App.ui.spot && sp !== App.ui.spot) return;
      Object.values(s.stock[sp][modelId] || {}).forEach(q => { n += q; });
    });
    return n;
  },
  stockOf(modelId, spot) {
    const out = {}; const st = App.state.stock;
    Object.keys(st).forEach(sp => {
      if (spot ? sp !== spot : (App.ui.spot && sp !== App.ui.spot)) return;
      Object.entries(st[sp][modelId] || {}).forEach(([z, q]) => { out[z] = (out[z] || 0) + q; });
    });
    return out;
  },

  // ── Обзор ────────────────────────────────────────────
  dash(s) {
    const r = this.viewRange();
    let html = this.controls(true);
    const att = this.attention(s);
    if (att.length) html += '<div class="list" style="margin-bottom:16px">' + att.map(a => '<button class="item" data-act="' + a.act + '" data-v="' + h(a.v || '') + '"><span class="tag ' + (a.n ? 'bad' : 'warn') + '">!</span><div class="grow t" style="font-weight:400">' + h(a.text) + '</div></button>').join('') + '</div>';
    html += installCard();
    if (!this.loaded()) return html + '<div class="card empty-box">' + h(t('loading')) + '</div>';
    const c = this.calc(r.from, r.to);
    const avgDisc = c.discPairs ? Math.round(c.disc / c.discPairs) : 0;
    html += '<div class="stats four">' +
      '<div class="stat hero"><div class="l">' + h(t('revenue')) + '</div><div class="v">' + money(c.revenue) + '</div><div class="d">' + h(pairs(c.pairs)) + (c.pairs ? ', ' + h(t('avg_pair', { sum: money(Math.round(c.revenue / Math.max(1, c.pairs))) })) : '') + '</div></div>' +
      '<div class="stat"><div class="l">' + h(t('gross')) + '</div><div class="v">' + money(c.gross) + '</div><div class="d">' + h(c.costUnknownPairs ? t('gross_partial', { n: c.costUnknownPairs }) : c.revenue ? t('margin', { p: Math.round(c.gross / c.revenue * 100) }) : '') + '</div>' + (c.expenses ? '<div class="d">' + h(t('after_exp', { sum: money(c.gross - c.expenses) })) + '</div>' : '') + '</div>' +
      '<div class="stat"><div class="l">' + h(t('vs_rec')) + '</div><div class="v">' + (avgDisc > 0 ? '−' + money(avgDisc) : avgDisc < 0 ? '+' + money(-avgDisc) : money(0)) + '</div><div class="d">' + h(t('per_pair_avg')) + '</div></div>' +
      '<div class="stat"><div class="l">' + h(t('pay_cash')) + '</div><div class="v">' + money(c.cash) + '</div></div>' +
      '<div class="stat"><div class="l">' + h(t('pay_kaspi')) + '</div><div class="v">' + money(c.kaspi) + '</div></div></div>';

    html += '<div class="dash two">';
    // Деньги по точкам
    html += '<section><h2>' + h(t('money_title')) + '</h2>' + s.spots.filter(sp => !App.ui.spot || sp.id === App.ui.spot).map(sp => this.moneyCard(sp, r)).join('') + '</section>';
    // График
    html += '<section><h2>' + h(t('by_days')) + '</h2><div class="card">' + this.dayChart(r) + '</div></section>';
    html += '</div><div class="dash two">';
    // Модели
    const top = Object.entries(c.byModel).sort((a, b) => b[1].pairs - a[1].pairs || b[1].sum - a[1].sum).slice(0, 8);
    const maxP = top.length ? Math.max(...top.map(x => x[1].pairs)) : 1;
    html += '<section><h2>' + h(t('top_models')) + '</h2>' + (top.length ? '<div class="list">' + top.map(([id, x]) => {
      const m = this.model(id);
      return '<button class="item" data-act="model-open" data-id="' + h(id) + '">' + Photos.html(m || { id, name: x.name }, 'thumb') + '<div class="grow"><div class="t">' + h(x.name) + '</div>' +
        '<div class="bar-inline" style="margin:6px 0 4px"><span style="width:' + Math.max(4, Math.round(x.pairs / maxP * 100)) + '%"></span></div>' +
        '<div class="s">' + h(t('sold_left', { sold: pairs(x.pairs), left: pairs(this.totalStock(id)) })) + '</div></div><div class="r num"><b>' + money(x.sum) + '</b></div></button>';
    }).join('') + '</div>' : '<div class="card empty-box">' + h(t('no_sales_period')) + '</div>') + '</section>';
    // Продавцы
    html += '<section><h2>' + h(t('sellers')) + '</h2>' + this.sellersCard(r) + '</section></div>';
    // Спрос
    const dem = this.demandTop(r.from, r.to);
    if (dem.length) html += '<h2>' + h(t('demand_title')) + '</h2><div class="list">' + dem.slice(0, 8).map(d => '<div class="item"><div class="grow"><div class="t">' + h(d.label) + '</div><div class="s">' + h(d.sizes) + '</div></div><div class="r"><b>' + d.n + '</b></div></div>').join('') + '</div>';
    return html;
  },

  moneyCard(sp, r) {
    const s = App.state;
    let kaspi = 0, cash = 0, exp = 0, handed = 0, conf = 0, handedKaspi = 0;
    s.sales.forEach(x => {
      const d = dayOf(x.ts);
      if (x.spot !== sp.id || d < r.from || d > r.to || /^Отмен/.test(x.status)) return;
      cash += cashPart(x); kaspi += kaspiPart(x);
    });
    s.cash.forEach(c => {
      const d = dayOf(c.ts);
      if (c.spot !== sp.id || d < r.from || d > r.to) return;
      if (c.kind === 'expense' && c.status !== 'rejected') exp += c.amount;
      else if (c.kind === 'handover' && c.status !== 'rejected') { handed += c.amount; if (c.confirmed) conf += c.amount; if (c.how === 'kaspi') handedKaspi += c.amount; }
    });
    const b = (s.balances || {})[sp.id] || { balance: 0, unconfirmed: 0, pendingExp: 0 };
    const lc = b.lastCount;
    return '<div class="card"><h3 style="margin-top:0">' + h(sp.name) + '</h3>' +
      '<div class="kv total" style="border-top:0;margin-top:0;padding-top:0"><span>' + h(t('m_now')) + '<br><span class="muted small" style="font-weight:400">' + h(t('m_balance_hint')) + '</span></span><b class="num' + (b.balance < 0 ? ' bad' : '') + '" style="font-size:22px">' + money(b.balance) + '</b></div>' +
      (b.unconfirmed ? '<div class="kv small"><span class="muted">' + h(t('m_unconfirmed')) + '</span><b class="num">' + money(b.unconfirmed) + '</b></div>' : '') +
      (b.pendingExp ? '<div class="kv small"><span class="muted">' + h(t('m_pending_exp')) + '</span><b class="num">' + money(b.pendingExp) + '</b></div>' : '') +
      (lc ? '<div class="kv small"><span class="muted">' + h(t('m_last_count', { when: whenLabel(lc.ts) })) + '</span><b class="num ' + (lc.diff < 0 ? 'bad' : lc.diff > 0 ? 'warn' : 'ok') + '">' + (lc.diff ? signedMoney(lc.diff) : h(t('count_match'))) + '</b></div>' : '') +
      '<div class="field-label" style="margin-top:14px">' + h(t('m_period')) + '</div>' +
      '<div class="kv"><span>' + h(t('m_kaspi')) + '<br><span class="muted small">' + h(t('m_kaspi_hint')) + '</span></span><b class="num">' + money(kaspi) + '</b></div>' +
      '<div class="kv"><span>' + h(t('m_cash')) + '</span><b class="num">' + money(cash) + '</b></div>' +
      '<div class="kv"><span>' + h(t('m_expenses')) + '</span><b class="num">' + money(-exp) + '</b></div>' +
      '<div class="kv"><span>' + h(t('m_handed')) + (handed !== conf ? '<br><span class="muted small">' + h(t('m_confirmed', { sum: money(conf) })) + '</span>' : '') +
        (handedKaspi ? '<br><span class="muted small">' + h(t('kaspi_handed', { sum: money(handedKaspi) })) + '</span>' : '') + '</span><b class="num">' + money(handed) + '</b></div>' +
      (kaspi && handedKaspi ? '<div class="kv total"><span>' + h(t('kaspi_total')) + '</span><b class="num">' + money(kaspi + handedKaspi) + '</b></div>' : '') + '</div>';
  },

  dayChart(r) {
    const s = App.state;
    let from = r.from;
    const span = Math.round((dayStart(r.to) - dayStart(r.from)) / DAY) + 1;
    if (span < 14) from = addDays(r.to, -13);
    if (from < s.wideFrom) from = s.wideFrom;
    const days = [];
    for (let d = from; d <= r.to; d = addDays(d, 1)) days.push(d);
    const by = {};
    days.forEach(d => { by[d] = { cash: 0, kaspi: 0 }; });
    s.sales.forEach(x => {
      const d = dayOf(x.ts);
      if (!by[d] || !this.inSpot(x) || /^Отмен/.test(x.status)) return;
      by[d].cash += cashPart(x); by[d].kaspi += kaspiPart(x);
    });
    const W = Math.max(280, Math.min(560, (document.documentElement.clientWidth || 375) - (window.innerWidth >= 900 ? 160 : 66)));
    // день с возвратом наличными (наличные < 0): столбик Kaspi стоит от нуля, а не уходит под ось
    const max = Math.max(1, ...days.map(d => Math.max(0, by[d].cash) + Math.max(0, by[d].kaspi)));
    const step = niceStep(max);
    const top = Math.ceil(max / step) * step;
    const H = 200, padL = 10 + 6.4 * shortMoney(top).length, padB = 22, padT = 10, plotW = W - padL - 6, plotH = H - padB - padT;
    const slot = plotW / days.length;
    const bw = Math.max(3, Math.min(22, slot * 0.62));
    const y = v => padT + plotH - (v / top) * plotH;
    let g = '';
    for (let v = 0; v <= top; v += step) g += '<line class="grid" x1="' + padL + '" x2="' + (W - 6) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (padL - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + shortMoney(v) + '</text>';
    let bars = '', hits = '';
    const labelEvery = Math.ceil(days.length / 7);
    days.forEach((d, i) => {
      const cx = padL + slot * i + slot / 2, x0 = cx - bw / 2;
      const v1 = by[d].cash, v2 = by[d].kaspi, inPeriod = d >= r.from;
      const op = inPeriod ? '' : ' opacity=".35"';
      // наличные снизу, Kaspi сверху; 2 px зазор; скругление только у верхнего конца
      if (v1 > 0) { const top1 = y(v1), hgt = y(0) - top1 - (v2 > 0 ? 1 : 0); bars += roundTopRect(x0, top1 + (v2 > 0 ? 1 : 0), bw, Math.max(1, hgt), v2 > 0 ? 0 : 4, C_CASH, op); }
      if (v2 > 0) { const b = Math.max(0, v1), t2 = y(b + v2), hgt = y(b) - t2 - (v1 > 0 ? 1 : 0); bars += roundTopRect(x0, t2, bw, Math.max(1, hgt), 4, C_KASPI, op); }
      if (i % labelEvery === 0 || i === days.length - 1) g += '<text x="' + cx + '" y="' + (H - 6) + '" text-anchor="middle">' + Number(d.slice(8)) + '</text>';
      hits += '<rect x="' + (padL + slot * i) + '" y="' + padT + '" width="' + slot + '" height="' + plotH + '" fill="transparent" data-tip="' + h(dateLabel(d) + '|' + money(v1 + v2) + '|' + money(v1) + '|' + money(v2)) + '"/>';
    });
    const axis = '<line class="axis" x1="' + padL + '" x2="' + (W - 6) + '" y1="' + y(0) + '" y2="' + y(0) + '"/>';
    const table = '<details style="margin-top:8px"><summary class="muted small" style="cursor:pointer;min-height:32px">' + h(t('as_table')) + '</summary><div class="scroll-x"><table class="tbl"><tr><th>' + h(t('date')) + '</th><th class="n">' + h(t('pay_cash')) + '</th><th class="n">' + h(t('pay_kaspi')) + '</th><th class="n">' + h(t('total')) + '</th></tr>' +
      days.slice().reverse().map(d => '<tr><td>' + h(dateLabel(d)) + '</td><td class="n">' + money(by[d].cash) + '</td><td class="n">' + money(by[d].kaspi) + '</td><td class="n">' + money(by[d].cash + by[d].kaspi) + '</td></tr>').join('') + '</table></div></details>';
    return '<div class="legend"><span style="--c:' + C_CASH + '">' + h(t('pay_cash')) + '</span><span style="--c:' + C_KASPI + '">' + h(t('pay_kaspi')) + '</span></div>' +
      '<div style="position:relative" class="chart-wrap"><svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + h(t('by_days')) + '">' + g + bars + axis + hits + '</svg><div class="tip" hidden></div></div>' + table;
  },

  sellersCard(r) {
    const s = App.state;
    // зарплата — за календарный месяц, в котором кончается период, по сегодняшний день и по ВСЕМ точкам:
    // продавца могли перевести с точки на точку, а оклад платится один раз
    const td = serverToday(), mFrom = r.to.slice(0, 7) + '-01', mEnd = addDays(addDays(mFrom, 32).slice(0, 7) + '-01', -1);
    const month = this.calc(mFrom, mEnd < td ? mEnd : td, true);
    // сервер считает месяц по всем продажам (на телефоне может не быть продаж после конца периода, например при «Вчера»)
    const um = s.userMonth && s.userMonth.month === mFrom.slice(0, 7) ? s.userMonth.sums : null;
    if (um) Object.keys(um).forEach(id => { (month.bySeller[id] = month.bySeller[id] || { pairs: 0, sum: 0 }).sum = um[id]; });
    const period = this.calc(r.from, r.to);
    // уволенный или переведённый продавец остаётся в отчёте, пока у него есть продажи за период на этой точке или за месяц
    const sellers = s.people.filter(p => p.role === 'seller' && ((p.active && this.inSpot({ spot: p.spot })) || period.bySeller[p.id] || (!App.ui.spot && month.bySeller[p.id])));
    if (!sellers.length) return '<div class="card empty-box">' + h(t('no_sellers')) + '</div>';
    return sellers.map(p => {
      const ps = period.bySeller[p.id] || { pairs: 0, sum: 0, disc: 0, discPairs: 0, returns: 0 };
      const ms = month.bySeller[p.id] || { sum: 0 };
      // отключённому без продаж в этом месяце платить нечего — строку зарплаты не показываем
      const paid = p.active || !!month.bySeller[p.id];
      const bonus = Math.round(ms.sum * (p.percent || 0) / 100);
      const avgDisc = ps.discPairs ? Math.round(ps.disc / ps.discPairs) : 0;
      return '<div class="card"><div class="row between"><b>' + h(p.name) + (p.active ? '' : ' <span class="tag">' + h(t('inactive')) + '</span>') + '</b><span class="muted small">' + h(this.spotName(p.spot)) + '</span></div>' +
        '<div class="kv"><span>' + h(t('sold_period')) + '</span><b class="num">' + h(pairs(ps.pairs)) + ', ' + money(ps.sum) + '</b></div>' +
        '<div class="kv"><span>' + h(t('vs_rec')) + '</span><b class="num">' + (avgDisc > 0 ? '−' + money(avgDisc) : avgDisc < 0 ? '+' + money(-avgDisc) : money(0)) + '</b></div>' +
        (ps.returns ? '<div class="kv"><span>' + h(t('returns')) + '</span><b>' + ps.returns + '</b></div>' : '') +
        (!paid ? '' : '<div class="kv total"><span>' + h(t('salary_for', { month: t('months_nom').split(',')[Number(r.to.slice(5, 7)) - 1] })) + '<br><span class="muted small" style="font-weight:400">' +
        h(t('salary_formula', { base: money(p.base || 0), p: p.percent || 0, sum: money(ms.sum) })) + '</span></span><b class="num">' + money((p.base || 0) + bonus) + '</b></div>') + '</div>';
    }).join('');
  },

  demandTop(from, to) {
    const s = App.state, map = {};
    (s.demand || []).forEach(d => {
      const day = dayOf(d.ts);
      if (day < from || day > to || !this.inSpot(d)) return;
      const key = d.model || 'note:' + d.note.toLowerCase();
      const x = map[key] = map[key] || { label: d.model ? d.modelName : d.note, n: 0, sizes: {} };
      x.n++;
      if (d.size !== '') x.sizes[d.size] = (x.sizes[d.size] || 0) + 1;
    });
    return Object.values(map).sort((a, b) => b.n - a.n).map(x => ({ label: x.label, n: x.n,
      sizes: Object.keys(x.sizes).length ? t('sizes_asked') + ': ' + Object.keys(x.sizes).sort(sizeSort).map(z => z + (x.sizes[z] > 1 ? ' (' + x.sizes[z] + ')' : '')).join(', ') : '' }));
  },

  // ── Остатки ──────────────────────────────────────────
  stockTab(s) {
    const seg = App.ui.stockSeg || 'buy';
    let html = this.controls(false);
    let total = 0, costV = 0, priceV = 0, noCost = 0;
    s.models.forEach(m => {
      const n = this.totalStock(m.id);
      if (n <= 0) return;
      total += n; priceV += n * (m.price || 0);
      if (m.cost) costV += n * m.cost; else noCost += n;
    });
    html += '<div class="stats"><div class="stat hero"><div class="l">' + h(t('stock_total')) + '</div><div class="v">' + h(pairs(total)) + '</div></div>' +
      '<div class="stat"><div class="l">' + h(t('stock_cost')) + '</div><div class="v">' + money(costV) + '</div><div class="d">' + (noCost ? h(t('without_cost', { n: pairs(noCost) })) : '') + '</div></div>' +
      '<div class="stat"><div class="l">' + h(t('stock_price')) + '</div><div class="v">' + money(priceV) + '</div></div></div>';
    // мало моделей — подсказка: остатки удобнее вписать в таблицу на компьютере
    if (s.models.length < 15) html += '<p class="note small" style="margin-top:12px">' + h(t('stock_input_hint')) + '</p>';
    html += '<div class="chips" style="margin-top:14px">' + [['buy', t('seg_buy')], ['all', t('seg_all')], ['slow', t('seg_slow')], ['nocost', t('seg_nocost')]].map(([id, l]) =>
      '<button class="chip" data-act="stock-seg" data-v="' + id + '" aria-pressed="' + (seg === id) + '">' + h(l) + '</button>').join('') + '</div>';
    if (seg === 'buy') html += this.buyList();
    else if (seg === 'slow') html += this.slowList();
    else html += this.allList(seg === 'nocost');
    return html;
  },

  sold14(modelId) {
    const s = App.state, since = Date.now() - 14 * DAY, by = {}; let n = 0;
    if (s.sold14) {
      Object.keys(s.sold14).forEach(sp => {
        if (!this.inSpot({ spot: sp })) return;
        const z = s.sold14[sp][modelId] || {};
        Object.keys(z).forEach(k => { by[k] = (by[k] || 0) + z[k]; n += z[k]; });
      });
      return { n, by };
    }
    s.sales.forEach(x => {
      if (x.model !== modelId || x.ts < since || /^Отмен/.test(x.status) || !this.inSpot(x)) return;
      n += x.qty; by[x.size] = (by[x.size] || 0) + x.qty;
    });
    return { n, by };
  },

  buyList() {
    const s = App.state;
    const rows = s.models.filter(m => this.inSpot(m)).map(m => {
      const sold = this.sold14(m.id), st = this.stockOf(m.id);
      const sizes = Array.from(new Set(Object.keys(sold.by).concat(Object.keys(m.pattern || {}), sizesBetween(m.sizeFrom, m.sizeTo)))).sort(sizeSort);
      const out = sizes.filter(z => (st[z] || 0) <= 0);
      const dem = (s.demand14 || s.demand || []).filter(d => d.model === m.id && this.inSpot(d) && Date.now() - d.ts < 14 * DAY).length;
      return { m, sold, st, sizes, out, dem, left: Object.values(st).reduce((a, b) => a + Math.max(0, b), 0) };
    }).filter(x => x.sold.n > 0 || x.dem > 0)
      .sort((a, b) => (b.sold.n + b.dem) / Math.max(1, b.left) - (a.sold.n + a.dem) / Math.max(1, a.left));
    if (!rows.length) return '<div class="card empty-box">' + h(t('buy_empty')) + '</div>';
    let html = '<p class="muted small">' + h(t('buy_hint')) + '</p><button class="btn block" data-act="copy-buy" style="margin-bottom:12px">' + icon('share') + h(t('copy_list')) + '</button>';
    html += rows.map(x => {
      const weeks = x.sold.n ? x.left / (x.sold.n / 2) : 99;
      const tag = x.left <= 0 ? '<span class="tag bad">' + h(t('sold_out')) + '</span>' : weeks < 1.5 ? '<span class="tag warn">' + h(t('runs_out')) + '</span>' : '';
      return '<button class="card" data-act="model-open" data-id="' + h(x.m.id) + '" style="display:block;width:100%;text-align:left"><div class="row">' + Photos.html(x.m, 'thumb') +
        '<div class="grow"><div style="font-weight:500">' + h(x.m.name) + (x.m.color ? ' <span class="muted">' + h(x.m.color) + '</span>' : '') + '</div>' +
        '<div class="muted small">' + h(t('sold14', { n: pairs(x.sold.n), left: pairs(x.left) })) + (x.dem ? ', ' + h(t('asked_n', { n: x.dem })) : '') + '</div></div>' + tag + '</div>' +
        '<div class="matrix">' + x.sizes.map(z => '<span class="size mini' + ((x.st[z] || 0) <= 0 ? ' zero' : '') + '" title=""><b>' + h(z) + '</b><i>' + (x.st[z] || 0) + (x.sold.by[z] ? ' / ' + x.sold.by[z] : '') + '</i></span>').join('') + '</div>' +
        '<div class="muted small" style="margin-top:4px">' + h(t('matrix_legend')) + '</div></button>';
    }).join('');
    return html;
  },

  buyText() {
    const s = App.state;
    const lines = [];
    const dem14 = (s.demand14 || s.demand || []).filter(d => this.inSpot(d) && Date.now() - d.ts < 14 * DAY);
    s.models.filter(m => this.inSpot(m)).forEach(m => {
      const sold = this.sold14(m.id), st = this.stockOf(m.id);
      const asked = dem14.filter(d => d.model === m.id);
      if (!sold.n && !asked.length) return;
      const askedSizes = asked.map(d => String(d.size)).filter(Boolean);
      const sizes = Array.from(new Set(Object.keys(sold.by).concat(Object.keys(m.pattern || {}), askedSizes))).sort(sizeSort);
      const out = sizes.filter(z => (st[z] || 0) <= 0);
      const left = Object.values(st).reduce((a, b) => a + Math.max(0, b), 0);
      if (!out.length && left > sold.n && !asked.length) return;
      lines.push({ n: sold.n + asked.length, text: '• ' + m.name + (m.color ? ' ' + m.color : '') + ' — ' + (left <= 0 ? t('buy_line_all') : out.length ? t('buy_line_out', { sizes: out.join(', ') }) : t('buy_line_low', { n: left })) +
        ' (' + [sold.n ? t('buy_line_sold', { n: sold.n }) : '', asked.length ? t('asked_n', { n: asked.length }) : ''].filter(Boolean).join(', ') + ')' });
    });
    // спросили то, чего вообще нет в списке моделей
    const notes = {};
    dem14.filter(d => !d.model && d.note).forEach(d => { const k = norm(d.note).trim(); notes[k] = notes[k] || { label: d.note, n: 0 }; notes[k].n++; });
    Object.values(notes).forEach(x => lines.push({ n: x.n, text: '• ' + x.label + ' (' + t('asked_n', { n: x.n }) + ')' }));
    lines.sort((a, b) => b.n - a.n);
    return t('buy_head', { date: dateLabel(today()) }) + '\n' + (lines.map(l => l.text).join('\n') || t('buy_empty'));
  },

  slowList() {
    const s = App.state, now = Date.now();
    const rows = s.models.filter(m => this.inSpot(m) && this.totalStock(m.id) > 0).map(m => {
      const last = Math.max(m.lastSale || 0);
      const since = last ? now - last : now - (m.lastIn || m.created || now);
      return { m, last, days: Math.floor(since / DAY), n: this.totalStock(m.id) };
    }).filter(x => x.days >= 21).sort((a, b) => b.days * b.n - a.days * a.n);
    if (!rows.length) return '<div class="card empty-box">' + h(t('slow_empty')) + '</div>';
    return '<p class="muted small">' + h(t('slow_hint')) + '</p><div class="list">' + rows.map(x => '<button class="item" data-act="model-open" data-id="' + h(x.m.id) + '">' + Photos.html(x.m, 'thumb') +
      '<div class="grow"><div class="t">' + h(x.m.name) + ' <span class="muted">' + h(x.m.color) + '</span></div><div class="s">' + h(x.last ? t('last_sale_days', { n: x.days }) : t('never_sold', { n: x.days })) + '</div></div>' +
      '<div class="r"><b>' + h(pairs(x.n)) + '</b>' + (x.m.cost ? '<br><span class="muted small num">' + money(x.n * x.m.cost) + '</span>' : '') + '</div></button>').join('') + '</div>';
  },

  allList(onlyNoCost) {
    const list = onlyNoCost ? this.noCostModels().sort((a, b) => this.totalStock(b.id) - this.totalStock(a.id) || a.name.localeCompare(b.name)) : this.listModels(App.ui.sq || '');
    let html = onlyNoCost ? '<p class="muted small">' + h(t('nocost_hint')) + '</p>' : '<div class="search" style="margin-bottom:10px">' + icon('search') + '<input class="input" id="sq" type="search" data-in="sq" value="' + h(App.ui.sq || '') + '" placeholder="' + h(t('search_model')) + '" aria-label="' + h(t('search_model')) + '"></div>';
    html += '<div class="row wrap-row" style="margin-bottom:10px"><button class="btn small" data-act="intake-new">' + icon('plus') + h(t('new_model')) + '</button></div>';
    html += '<div id="slist">' + this.modelCards(list) + '</div>';
    return html;
  },
  modelCards(list) {
    if (!list.length) return '<div class="card empty-box">' + h(t('nothing_found')) + '</div>';
    return list.map(m => {
      const st = this.stockOf(m.id);
      const sizes = Array.from(new Set(Object.keys(st).concat(sizesBetween(m.sizeFrom, m.sizeTo)))).sort(sizeSort);
      const n = Object.values(st).reduce((a, b) => a + b, 0);
      return '<button class="card" data-act="model-open" data-id="' + h(m.id) + '" style="display:block;width:100%;text-align:left' + (m.active ? '' : ';opacity:.6') + '"><div class="row">' + Photos.html(m, 'thumb') +
        '<div class="grow"><div style="font-weight:500">' + h(m.name) + (m.color ? ' <span class="muted">' + h(m.color) + '</span>' : '') + '</div>' +
        '<div class="muted small">' + h(this.spotName(m.spot)) + ', ' + (m.price ? money(m.price) : '—') + (m.cost ? ', ' + h(t('cost_short')) + ' ' + money(m.cost) : ', ' + h(t('no_cost'))) + (m.active ? '' : ', ' + h(t('archived'))) + '</div></div>' +
        '<b>' + h(pairs(n)) + '</b></div>' +
        (sizes.length ? '<div class="matrix">' + sizes.map(z => '<span class="size mini' + ((st[z] || 0) <= 0 ? ' zero' : '') + ((st[z] || 0) < 0 ? ' neg' : '') + '"><b>' + h(z) + '</b><i>' + (st[z] || 0) + '</i></span>').join('') + '</div>' : '') + '</button>';
    }).join('');
  },

  // ── Журнал ───────────────────────────────────────────
  logTab(s) {
    const seg = App.ui.logSeg || 'sales';
    let html = this.controls(true);
    const unchecked = s.intakes.filter(p => !p.checked && this.inSpot(p)).length;
    const unconf = s.cash.filter(c => (c.kind === 'handover' || c.kind === 'expense') && c.status === 'pending' && this.inSpot(c)).length;
    html += '<div class="chips">' + [['sales', t('seg_sales'), 0], ['intakes', t('seg_intakes'), unchecked], ['cash', t('seg_cash'), unconf], ['demand', t('seg_demand'), 0], ['counts', t('seg_counts'), 0]].map(([id, l, n]) =>
      '<button class="chip" data-act="log-seg" data-v="' + id + '" aria-pressed="' + (seg === id) + '">' + h(l) + (n ? ' <span class="tag bad">' + n + '</span>' : '') + '</button>').join('') + '</div>';
    if (!this.loaded()) return html + '<div class="card empty-box">' + h(t('loading')) + '</div>';
    const r = this.viewRange();
    const inR = x => { const d = dayOf(x.ts); return d >= r.from && d <= r.to && this.inSpot(x); };
    if (seg === 'sales') {
      const f = App.ui.salesF || 'all';
      html += '<div class="chips">' + [['all', t('f_all')], ['below', t('f_below')], ['undo', t('f_undo')]].map(([id, l]) => '<button class="chip" data-act="sales-f" data-v="' + id + '" aria-pressed="' + (f === id) + '">' + h(l) + '</button>').join('') + '</div>';
      let list = s.sales.filter(inR);
      if (f === 'below') list = list.filter(x => { const m = this.model(x.model); return x.qty > 0 && m && m.minPrice && x.price < m.minPrice; });
      if (f === 'cancel') list = list.filter(x => /^Отмен/.test(x.status));
      if (f === 'return') list = list.filter(x => x.qty < 0 || /^Возврат/.test(x.status));
      if (f === 'undo') list = list.filter(x => x.qty < 0 || /^Отмен/.test(x.status));
      list = list.slice().sort((a, b) => b.ts - a.ts);
      this._sales = list;
      html += '<div class="search" style="margin-bottom:10px">' + icon('search') + '<input class="input" type="search" data-in="lq" value="' + h(App.ui.lq || '') + '" placeholder="' + h(t('search_sales')) + '" aria-label="' + h(t('search_sales')) + '"></div>';
      html += list.length ? '<div id="lglist">' + this.salesList(list, App.ui.lq) + '</div>' : '<div class="card empty-box">' + h(t('no_sales_period')) + '</div>';
    } else if (seg === 'intakes') {
      const list = s.intakes.filter(p => this.inSpot(p)).sort((a, b) => (!!a.checked - !!b.checked) || b.ts - a.ts);
      html += list.length ? '<div class="list">' + list.map(p => '<button class="item" data-act="intake-check-open" data-id="' + h(p.id) + '"><div class="grow"><div class="t">' + h(p.modelName) + '</div>' +
        '<div class="s">' + h(whenLabel(p.ts)) + ', ' + h(this.spotName(p.spot)) + ', ' + h(p.user) + (p.kind === 'Начальный остаток' ? ', ' + h(t('initial_short')) : '') + '</div>' +
        '<div class="s">' + h(Object.keys(p.sizes).sort(sizeSort).map(z => z + '×' + p.sizes[z]).join('  ')) + '</div></div>' +
        '<div class="r"><b>' + h(pairs(p.pairs)) + '</b><br>' + (p.checked ? '<span class="tag ok">' + h(t('checked')) + '</span>' : '<span class="tag bad">' + h(t('to_check')) + '</span>') + '</div></button>').join('') + '</div>' : '<div class="card empty-box">' + h(t('no_intakes')) + '</div>';
    } else if (seg === 'cash') {
      const waiting = c => (c.kind === 'handover' || c.kind === 'expense') && c.status === 'pending' ? 0 : 1;
      const list = s.cash.filter(c => this.inSpot(c)).sort((a, b) => waiting(a) - waiting(b) || b.ts - a.ts);
      html += '<div class="row wrap-row" style="margin-bottom:10px"><button class="btn small" data-act="owner-cash" data-v="handover">' + h(t('record_handover')) + '</button><button class="btn small" data-act="owner-cash" data-v="adjust">' + h(t('cash_adjust')) + '</button></div>';
      html += list.length ? '<div class="list">' + list.map(c => this.cashRow(c)).join('') + '</div>' : '<div class="card empty-box">' + h(t('no_cash')) + '</div>';
    } else if (seg === 'demand') {
      const list = (s.demand || []).filter(inR).sort((a, b) => b.ts - a.ts);
      html += list.length ? '<div class="list">' + list.map(d => '<div class="item"><div class="grow"><div class="t">' + h(d.modelName || d.note) + (d.size !== '' ? ', ' + h(d.size) : '') + '</div><div class="s">' + h(whenLabel(d.ts)) + ', ' + h(d.user) + (d.modelName && d.note ? ', ' + h(d.note) : '') + '</div></div></div>').join('') + '</div>' : '<div class="card empty-box">' + h(t('no_demand')) + '</div>';
    } else {
      const list = (s.counts || []).filter(x => this.inSpot(x)).sort((a, b) => b.ts - a.ts);
      html += '<p class="muted small">' + h(t('counts_hint')) + '</p>';
      html += list.length ? '<div class="list">' + list.map(c => '<div class="item"><div class="grow"><div class="t">' + h(c.modelName) + '</div><div class="s">' + h(whenLabel(c.ts)) + ', ' + h(c.user) + ', ' + h(t('count_line', { exp: c.expected, act: c.actual })) + '</div></div>' +
        '<div class="r"><b class="' + (c.diff < 0 ? 'bad' : c.diff > 0 ? 'ok' : '') + '">' + (c.diff > 0 ? '+' : '') + c.diff + '</b>' + (c.diffSum ? '<br><span class="small num">' + money(c.diffSum) + '</span>' : '') + '</div></div>').join('') + '</div>' : '<div class="card empty-box">' + h(t('no_counts')) + '</div>';
    }
    return html;
  },

  cashRow(c) {
    let title, sub = whenLabel(c.ts) + ', ' + this.spotName(c.spot) + (c.user ? ', ' + c.user : ''), right = '';
    if (c.kind === 'expense') title = t('expense') + (c.note ? ': ' + c.note : '');
    else if (c.kind === 'handover') title = t('handed_by', { name: c.user });
    else if (c.kind === 'count') title = t('cash_count_by', { name: c.user });
    else title = t('cash_adjust') + (c.note ? ': ' + c.note : '');
    if (c.how) sub += ', ' + t('how_' + c.how);
    if (c.kind === 'handover' && c.note) sub += ', ' + c.note;
    if (c.kind === 'count') sub += ', ' + t('count_cash_line', { exp: money(c.expected), act: money(c.amount) });
    let acts = '';
    const btn = (s, label, cls) => '<button class="btn small' + (cls ? ' ' + cls : '') + '" data-act="cash-confirm" data-id="' + h(c.id) + '" data-s="' + s + '">' + label + '</button>';
    if (String(c.id).indexOf('q:') === 0) right = '<span class="tag warn">' + h(t('not_sent')) + '</span>';
    else if (c.kind === 'handover' && c.status === 'rejected') right = btn('undo', h(t('rejected')), 'link');
    else if (c.kind === 'handover' && c.confirmed) right = btn('undo', icon('check') + h(t('received')), 'link');
    else if (c.kind === 'handover') acts = '<div class="acts">' + btn('reject', h(t('reject'))) + btn('ok', h(t('confirm_received')), 'primary') + '</div>';
    else if (c.kind === 'expense' && c.status === 'pending') acts = '<div class="acts">' + btn('reject', h(t('reject'))) + btn('ok', h(t('approve')), 'primary') + '</div>';
    else if (c.kind === 'expense') right = btn('undo', h(c.status === 'rejected' ? t('rejected') : t('approved')), 'link');
    else if (c.kind === 'count') right = c.diff ? '<span class="tag ' + (c.diff < 0 ? 'bad' : 'warn') + '">' + h(signedMoney(c.diff)) + '</span>' : '<span class="tag ok">' + h(t('count_match')) + '</span>';
    return '<div class="item' + (acts ? ' has-acts' : '') + '"><div class="grow"><div class="t">' + h(title) + '</div><div class="s">' + h(sub) + '</div></div>' +
      '<div class="r"><b class="num' + (c.kind === 'expense' && c.status === 'rejected' ? ' muted strike' : '') + '">' + money(c.amount) + '</b>' + (right ? '<br>' + right : '') + '</div>' + acts + '</div>';
  },

  // поиск продажи (например, для возврата): модель, цвет, размер, продавец, сумма или номер S-…
  salesList(list, q) {
    const found = q ? list.filter(x => textMatch(x.modelName + ' ' + x.size + ' ' + x.user + ' ' + (x.by || '') + ' ' + x.id + ' ' + x.price + ' ' + x.sum, q)) : list;
    if (!found.length) return '<div class="card empty-box">' + h(t('nothing_found')) + '</div>';
    return '<div class="list">' + found.slice(0, 300).map(x => this.saleRow(x)).join('') + '</div>' + (found.length > 300 ? '<p class="muted small">' + h(t('first_n', { n: 300 })) + '</p>' : '');
  },
  saleRow(x) {
    const cancelled = /^Отмен/.test(x.status);
    const m = this.model(x.model);
    const below = x.qty > 0 && m && m.minPrice && x.price < m.minPrice;
    const diff = x.qty > 0 && x.rec ? x.price - x.rec : 0;
    let tag = cancelled ? '<span class="tag">' + h(t('cancelled')) + '</span>' : x.qty < 0 ? '<span class="tag warn">' + h(t('return_word')) + '</span>' : /^Возврат/.test(x.status) ? '<span class="tag warn">' + h(t('returned')) + '</span>' :
      below ? '<span class="tag bad">' + h(t('below_min_tag')) + '</span>' : diff ? '<span class="tag">' + (diff > 0 ? '+' : '') + money(diff) + '</span>' : '';
    return '<button class="item' + (cancelled ? ' cancelled' : '') + '" data-act="osale-open" data-id="' + h(x.id) + '"><div class="grow"><div class="t">' + h(x.modelName) + ', ' + h(x.size) + '</div>' +
      '<div class="s">' + h(whenLabel(x.ts)) + ', ' + h(x.user) + (x.by && x.by !== x.user ? ' (' + h(t('by_who', { name: x.by })) + ')' : '') + ', ' + h(payLabel(x)) + (App.ui.spot ? '' : ', ' + h(this.spotName(x.spot))) + '</div>' +
      (x.late ? '<div class="s warn-text">' + h(t('late_saved')) + '</div>' : '') + '</div>' +
      '<div class="r"><b class="num">' + money(x.sum) + '</b><br>' + tag + '</div></button>';
  },

  // ── Ещё ──────────────────────────────────────────────
  moreTab(s) {
    let html = '<h2>' + h(t('people')) + '</h2><div class="list">' + s.people.map(p => '<button class="item" data-act="person-open" data-id="' + h(p.id) + '"><div class="grow"><div class="t">' + h(p.name) + (p.active ? '' : ' <span class="tag">' + h(t('inactive')) + '</span>') + '</div>' +
      '<div class="s">' + h(p.role === 'owner' ? t('role_owner') : t('role_seller') + ', ' + this.spotName(p.spot)) + (p.role === 'seller' ? ', ' + h(t('salary_short', { base: money(p.base || 0), p: p.percent || 0 })) : '') + '</div></div></button>').join('') +
      '<button class="item" data-act="person-open" data-id=""><span class="ph thumb" style="display:grid;place-items:center;width:40px;height:40px;background:var(--pen-soft);color:var(--pen)">' + icon('plus') + '</span><div class="grow t">' + h(t('add_person')) + '</div></button></div>';
    html += '<h2>' + h(t('spots')) + '</h2><div class="list">' + s.spots.map(sp => '<button class="item" data-act="spot-open" data-id="' + h(sp.id) + '"><div class="grow"><div class="t">' + h(sp.name) + '</div><div class="s">' + h(sp.what) + (sp.sizeFrom ? ', ' + h(t('sizes_range', { a: sp.sizeFrom, b: sp.sizeTo })) : '') + '</div></div></button>').join('') +
      '<button class="item" data-act="spot-open" data-id=""><span class="ph thumb" style="display:grid;place-items:center;width:40px;height:40px;background:var(--pen-soft);color:var(--pen)">' + icon('plus') + '</span><div class="grow t">' + h(t('add_spot')) + '</div></button></div>';
    html += '<h2>' + h(t('devices')) + '</h2>' + this.devicesCard(s);
    html += '<div class="card"><h3 style="margin-top:0">' + h(t('how_to_connect')) + '</h3><p class="muted small" style="margin:0">' + h(t('how_to_connect_text', { site: location.host })) + '</p></div>';
    html += '<h2>' + h(t('settings')) + '</h2><div class="list">' +
      (s.sheetUrl ? '<a class="item" href="' + h(s.sheetUrl) + '" target="_blank" rel="noopener" style="text-decoration:none;color:inherit"><div class="grow"><div class="t">' + h(t('open_sheet')) + '</div><div class="s">' + h(t('open_sheet_sub')) + '</div></div></a>' : '') +
      '<button class="item" data-act="net"><div class="grow"><div class="t">' + h(t('net_title')) + '</div><div class="s">' + h(netState()[1]) + '</div></div></button>' +
      '<div class="item"><div class="grow t">' + h(t('language')) + '</div>' + langSwitch() + '</div>' +
      '<button class="item" data-act="logout"><div class="grow t bad">' + h(t('logout')) + '</div></button></div>';
    html += '<p class="muted small center">' + h(t('version_line', { app: APP_VERSION, server: App.serverVersion || s.version || '—' })) + '</p>';
    return html;
  },

  devicesCard(s) {
    const list = s.sessions || [];
    let html = '';
    if (s.security && (s.security.failsToday || s.security.locked)) html += '<p class="note ' + (s.security.locked ? 'bad' : 'warn') + '">' + h(s.security.locked ? t('att_locked') : t('fails_today', { n: s.security.failsToday })) + '</p>';
    if (!list.length) return html + '<div class="card empty-box">' + h(t('no_devices')) + '</div>';
    return html + '<p class="muted small">' + h(t('devices_hint')) + '</p><div class="list">' + list.map(x => '<div class="item"><div class="grow"><div class="t">' + h(x.name) + (x.current ? ' <span class="tag ok">' + h(t('this_device')) + '</span>' : '') + '</div>' +
      '<div class="s">' + h(x.device || '—') + ', ' + h(t('last_seen', { when: agoLabel(x.lastSeen) })) + '</div></div>' +
      (x.current ? '' : '<button class="btn small" data-act="session-revoke" data-id="' + h(x.id) + '" data-name="' + h(x.name) + '">' + h(t('sign_out')) + '</button>') + '</div>').join('') + '</div>';
  },

  // Владелец видит свои правки сразу, не дожидаясь ответа сервера.
  applyPending(s, queue) {
    if (!s || !s.models) return s;
    // касса точки — как на сервере: продажи наличными − расходы − сдано + поправки (отклонённое не считается)
    const bal = sp => ((s.balances = s.balances || {})[sp] = s.balances[sp] || { balance: 0, unconfirmed: 0, pendingExp: 0 });
    const part = (c, st) => st === 'rejected' || (c.kind !== 'expense' && c.kind !== 'handover') ? [0, 0, 0] :
      [-c.amount, c.kind === 'handover' && st === 'pending' ? c.amount : 0, c.kind === 'expense' && st === 'pending' ? c.amount : 0];
    const shift = (sp, d) => { const b = bal(sp); b.balance += d[0]; b.unconfirmed += d[1]; b.pendingExp += d[2]; };
    const stock = (sp, model, size, q) => { const ms = ((s.stock[sp] = s.stock[sp] || {})[model] = s.stock[sp][model] || {}); ms[size] = (ms[size] || 0) + q; };
    for (const op of queue) {
      if (op.op === 'confirm') {
        const c = s.cash.find(x => x.id === op.cash);
        if (c) {
          const st = op.status || (op.undo ? 'undo' : 'ok'), was = c.status;
          c.status = st === 'undo' ? 'pending' : st === 'reject' ? 'rejected' : 'ok'; c.confirmed = c.status === 'ok';
          const a = part(c, was), b = part(c, c.status);
          shift(c.spot, [b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
        }
      }
      else if (op.op === 'revoke') { s.sessions = (s.sessions || []).filter(x => op.session ? x.id !== op.session : (x.person !== op.person || x.current)); }
      else if (op.op === 'check') {
        const p = s.intakes.find(x => x.id === op.intake);
        if (p) {
          p.checked = 'да';
          if (op.sizes) {
            // поправка прихода сразу меняет остаток — на точке, где модель сейчас
            const m = s.models.find(x => x.id === p.model), sp = m ? m.spot : p.spot, old = p.sizes || {};
            const ms = ((s.stock[sp] = s.stock[sp] || {})[p.model] = s.stock[sp][p.model] || {});
            new Set(Object.keys(old).concat(Object.keys(op.sizes))).forEach(z => {
              const d = (Number(op.sizes[z]) || 0) - (Number(old[z]) || 0);
              if (d) ms[z] = (ms[z] || 0) + d;
            });
            p.sizes = op.sizes; p.pairs = Object.values(op.sizes).reduce((a, b) => a + b, 0);
          }
        }
      }
      else if (op.op === 'model') {
        const m = s.models.find(x => x.id === op.model);
        if (m && op.fields.spot && op.fields.spot !== m.spot && s.stock[m.spot] && s.stock[m.spot][m.id]) {
          const to = s.stock[op.fields.spot] = s.stock[op.fields.spot] || {}, from = s.stock[m.spot][m.id], dst = to[m.id] = to[m.id] || {};
          Object.keys(from).forEach(z => { dst[z] = (dst[z] || 0) + from[z]; });
          delete s.stock[m.spot][m.id];
        }
        if (m) Object.keys(op.fields).forEach(k => { if (k !== 'photo') m[k] = op.fields[k]; });
      }
      else if (op.op === 'cancel') {
        const x = s.sales.find(y => y.id === op.sale);
        const undo = x => {
          x.status = 'Отменена: ' + App.me.name;
          shift(x.spot, [-cashPart(x), 0, 0]); stock(x.spot, x.model, x.size, x.qty);
          if (x.qty < 0 && x.ref) { const o = s.sales.find(y => y.id === x.ref); if (o && /^Возврат/.test(o.status)) o.status = ''; }
        };
        if (x && !/^Отмен/.test(x.status)) {
          const pair = exchangePair(s.sales, x); // обмен отменяется целиком, как на сервере
          undo(x); if (pair) undo(pair);
        }
      }
      else if (op.op === 'person') {
        const data = Object.assign({}, op.person); delete data.pin;
        const p = data.id ? s.people.find(x => x.id === data.id) : null;
        if (p) Object.assign(p, data); else s.people.push(Object.assign({}, data, { id: 'q:' + op.id, pending: true }));
      }
      else if (op.op === 'spot') {
        const sp = op.spotData.id && s.spots.find(x => x.id === op.spotData.id);
        if (sp) Object.assign(sp, op.spotData); else s.spots.push(Object.assign({}, op.spotData, { id: 'q:' + op.id, pending: true }));
      }
      else if (op.op === 'cash') {
        const c = { id: 'q:' + op.id, ts: op.ts, spot: op.spot, user: App.me.name, kind: op.kind, amount: op.amount, how: op.how || '', note: op.note || '', confirmed: true, status: 'ok' };
        s.cash.unshift(c);
        if (op.kind === 'adjust') shift(op.spot, [op.amount, 0, 0]); else shift(op.spot, part(c, 'ok'));
      }
      else if (op.op === 'return') {
        const x = s.sales.find(y => y.id === op.sale);
        if (x && !x.status) {
          x.status = 'Возврат';
          const price = op.price || x.price, pay = op.pay || x.pay, k = pay === 'cash' && x.kaspi > 0 && !op.pay ? Math.min(x.kaspi, price) : 0;
          const r = Object.assign({}, x, { id: 'q:' + op.id, ts: op.ts, qty: -1, price, sum: -price, pay, kaspi: -k, status: '', ref: x.id, note: op.note || '', by: App.me.name, pending: true });
          s.sales.unshift(r);
          shift(x.spot, [cashPart(r), 0, 0]); stock(x.spot, x.model, x.size, 1);
        }
      }
      else if (op.op === 'count') {
        const st = (s.stock[op.spot] = s.stock[op.spot] || {}); const ms = st[op.model] = st[op.model] || {};
        Object.keys(op.actual).forEach(z => { ms[z] = op.actual[z]; });
      } else if (op.op === 'intake' && op.model) {
        const st = (s.stock[op.spot] = s.stock[op.spot] || {}); const ms = st[op.model] = st[op.model] || {};
        Object.keys(op.sizes).forEach(z => { ms[z] = (ms[z] || 0) + op.sizes[z]; });
      }
    }
    return s;
  },
};

function niceStep(max) {
  const raw = max / 4, p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}
function shortMoney(v) {
  if (v >= 1e6) return (v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + t('mln');
  if (v >= 1000) return Math.round(v / 1000) + t('k');
  return String(v);
}
function roundTopRect(x, y, w, hgt, r, fill, extra) {
  r = Math.min(r, w / 2, hgt);
  if (!r) return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + hgt.toFixed(1) + '" fill="' + fill + '"' + (extra || '') + '/>';
  const d = 'M' + x + ',' + (y + hgt) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + (y + hgt) + 'Z';
  return '<path d="' + d + '" fill="' + fill + '"' + (extra || '') + '/>';
}
// Простые PIN (111111, 123456, 121212…) сервер не примет — проверяем заранее.
function weakPin(pin) {
  if (/^(\d)\1+$/.test(pin)) return true;
  if ('01234567890123'.indexOf(pin) >= 0 || '98765432109876'.indexOf(pin) >= 0) return true;
  return /^(\d\d)\1\1$/.test(pin) || /^(\d\d\d)\1$/.test(pin);
}
function randomPin() {
  const b = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(b);
    const pin = String(b[0] % 1000000).padStart(6, '0');
    if (!weakPin(pin)) return pin;
  }
}

// подсказка над столбиком (мышь или касание)
function showTip(el) {
  const wrap = el.closest('.chart-wrap'); if (!wrap) return;
  const tip = wrap.querySelector('.tip');
  const [day, total, cash, kaspi] = el.dataset.tip.split('|');
  tip.innerHTML = '<b>' + h(day) + ': ' + h(total) + '</b><br><span style="color:' + C_CASH + '">■</span> ' + h(t('pay_cash')) + ' ' + h(cash) + '<br><span style="color:' + C_KASPI + '">■</span> ' + h(t('pay_kaspi')) + ' ' + h(kaspi);
  tip.hidden = false;
  const svg = wrap.querySelector('svg'), k = svg.clientWidth / svg.viewBox.baseVal.width;
  const x = (Number(el.getAttribute('x')) + Number(el.getAttribute('width')) / 2) * k;
  tip.style.left = Math.max(0, Math.min(wrap.clientWidth - 170, x - 85)) + 'px';
  wrap.querySelectorAll('[data-tip]').forEach(r => r.setAttribute('fill', r === el ? 'rgba(36,69,176,.07)' : 'transparent'));
}
document.addEventListener('pointerover', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el) showTip(el); });
document.addEventListener('click', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el) showTip(el); });
document.addEventListener('pointerout', e => {
  const wrap = e.target.closest && e.target.closest('.chart-wrap');
  if (wrap && !wrap.contains(e.relatedTarget)) { const tip = wrap.querySelector('.tip'); if (tip) tip.hidden = true; wrap.querySelectorAll('[data-tip]').forEach(r => r.setAttribute('fill', 'transparent')); }
});
let resizeT = 0;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (App.me && App.me.role === 'owner' && App.tab === 'dash') render(); }, 250); });

// ─── окна владельца ──────────────────────────────────────

SHEETS.model = function (d) {
  const m = Owner.model(d.id);
  if (!m) return { title: '', body: '<p>' + h(t('model_gone')) + '</p>' };
  const f = d.f;
  const s = App.state;
  const spotsWith = Object.keys(s.stock).filter(sp => s.stock[sp][m.id]);
  if (!spotsWith.includes(m.spot)) spotsWith.unshift(m.spot);
  let body = '<div class="row" style="margin-bottom:12px"><label style="cursor:pointer">' + Photos.html(m, 'thumb big') + '<input type="file" accept="image/*" data-change="model-photo" class="sr"></label>' +
    '<div class="grow"><div class="muted small">' + h(m.id) + ', ' + h(Owner.spotName(m.spot)) + '</div><button class="btn link small" data-act="pick-photo">' + h(t('photo_change')) + '</button></div></div>';
  body += spotsWith.map(sp => {
    const st = Owner.stockOf(m.id, sp);
    const sizes = Array.from(new Set(Object.keys(st).concat(sizesBetween(m.sizeFrom, m.sizeTo)))).sort(sizeSort);
    return '<div class="card" style="margin-bottom:10px"><div class="row between"><b>' + h(Owner.spotName(sp)) + '</b><span>' + h(pairs(Object.values(st).reduce((a, b) => a + b, 0))) + '</span></div>' +
      '<div class="matrix">' + sizes.map(z => '<span class="size mini' + ((st[z] || 0) <= 0 ? ' zero' : '') + ((st[z] || 0) < 0 ? ' neg' : '') + '"><b>' + h(z) + '</b><i>' + (st[z] || 0) + '</i></span>').join('') + '</div>' +
      '<div class="btns" style="margin-top:10px"><button class="btn small" data-act="count-open" data-id="' + h(m.id) + '" data-spot="' + h(sp) + '">' + h(t('count_do')) + '</button>' +
      // приход существующей модели сервер всегда ставит на её точку — кнопку показываем только там
      (sp === m.spot ? '<button class="btn small" data-act="model-intake" data-id="' + h(m.id) + '" data-spot="' + h(sp) + '">' + icon('plus') + h(t('tab_intake')) + '</button>' : '') + '</div></div>';
  }).join('');
  const field = (k, label, mode) => '<label class="field"><span>' + h(label) + '</span><input class="input' + (mode ? ' num' : '') + '" ' + (mode ? 'inputmode="' + mode + '"' : '') + ' data-in="mf" data-k="' + k + '" id="mf-' + k + '" value="' + h(f[k] == null ? '' : f[k]) + '"></label>';
  body += '<h3>' + h(t('model_edit')) + '</h3>' + field('name', t('model_name')) + field('color', t('color')) +
    '<div class="row">' + '<div class="grow">' + field('sizeFrom', t('size_from'), 'decimal') + '</div><div class="grow">' + field('sizeTo', t('size_to'), 'decimal') + '</div></div>' +
    '<div class="row"><div class="grow">' + field('price', t('rec_price'), 'numeric') + '</div><div class="grow">' + field('minPrice', t('min_price'), 'numeric') + '</div></div>' +
    field('cost', t('cost_label_owner'), 'numeric') +
    (m.cost && f.cost !== '' && digits(f.cost) !== m.cost ? '<label class="row" style="gap:12px;min-height:44px;margin:-6px 0 8px"><input type="checkbox" data-change="mf-fixpast" ' + (d.fixPast ? 'checked' : '') + ' style="width:22px;height:22px"><span class="small">' + h(t('fix_past_cost')) + '</span></label>' : '') +
    (f.cost && f.price ? '<p class="muted small" style="margin-top:-8px">' + h(t('markup', { sum: money(f.price - f.cost), p: Math.round((f.price - f.cost) / f.price * 100) })) + '</p>' : '') +
    '<label class="row" style="gap:12px;min-height:44px;margin-bottom:8px"><input type="checkbox" data-change="mf-active" ' + (f.active ? 'checked' : '') + ' style="width:22px;height:22px"><span>' + h(t('model_active')) + '<br><span class="muted small">' + h(t('model_active_hint')) + '</span></span></label>';
  const sales = s.sales.filter(x => x.model === m.id).sort((a, b) => b.ts - a.ts).slice(0, 15);
  if (sales.length) body += '<h3>' + h(t('last_sales')) + '</h3><div class="list">' + sales.map(x => Owner.saleRow(x)).join('') + '</div>';
  body += '<div class="foot"><button class="btn primary block" data-act="model-save">' + h(t('save')) + '</button></div>';
  return { title: h(m.name) + (m.color ? ' <span class="muted">' + h(m.color) + '</span>' : ''), body };
};

// «Другой размер» в ревизии и проверке прихода: размер вне «от–до» модели
function extraSizeRow(d) {
  if (!d.xOpen) return '<button class="btn small" data-act="x-size-open" style="margin-top:8px">' + icon('plus') + h(t('add_size')) + '</button>';
  return '<div class="row" style="margin-top:8px;align-items:flex-end"><label class="field grow" style="margin:0"><span>' + h(t('add_size_prompt')) + '</span>' +
    '<input class="input" id="x-size" data-in="x-size" value="' + h(d.xVal || '') + '" maxlength="6" autocomplete="off" inputmode="decimal"></label>' +
    '<button class="btn" data-act="x-size-add">' + h(t('add')) + '</button></div>';
}

SHEETS.count = function (d) {
  const m = Owner.model(d.id);
  if (!m) return { title: '', body: '' };
  const st = Owner.stockOf(m.id, d.spot);
  const sizes = Array.from(new Set(Object.keys(st).concat(sizesBetween(m.sizeFrom, m.sizeTo), d.extra || []))).sort(sizeSort);
  let body = '<p class="muted">' + h(t('count_text', { spot: Owner.spotName(d.spot) })) + '</p>';
  body += '<table class="tbl"><tr><th>' + h(t('size')) + '</th><th class="n">' + h(t('by_records')) + '</th><th class="n">' + h(t('actual')) + '</th></tr>' + sizes.map(z => {
    const v = d.actual[z] != null ? d.actual[z] : '';
    return '<tr><td><b>' + h(z) + '</b></td><td class="n">' + (st[z] || 0) + '</td><td class="n" style="width:120px"><input class="input num" style="min-height:44px;text-align:center" inputmode="numeric" data-in="count" data-k="' + h(z) + '" id="cnt-' + h(z) + '" value="' + h(v) + '" placeholder="' + (st[z] || 0) + '"></td></tr>';
  }).join('') + '</table>' + extraSizeRow(d);
  body += '<p class="muted small">' + h(t('count_empty_hint')) + '</p>';
  body += '<label class="field"><span>' + h(t('comment')) + '</span><input class="input" data-in="count-note" value="' + h(d.note || '') + '"></label>';
  body += '<div class="foot"><button class="btn primary block" data-act="count-go">' + h(t('count_save')) + '</button></div>';
  return { title: h(t('count_title', { name: m.name })), body };
};

SHEETS.check = function (d) {
  const p = App.state.intakes.find(x => x.id === d.id);
  if (!p) return { title: '', body: '<p>' + h(t('model_gone')) + '</p>' };
  const m = Owner.model(p.model) || {};
  const sizes = Object.keys(d.sizes).sort(sizeSort);
  let body = '<div class="row" style="margin-bottom:10px">' + Photos.html(m.id ? m : { id: p.model, name: p.modelName }, 'thumb big') + '<div class="grow"><b>' + h(p.modelName) + '</b><div class="muted small">' + h(whenLabel(p.ts)) + ', ' + h(Owner.spotName(p.spot)) + ', ' + h(p.user) +
    (p.boxes ? ', ' + h(t('boxes_n', { n: p.boxes })) : '') + (p.kind === 'Начальный остаток' ? ', ' + h(t('initial_short')) : '') + '</div></div></div>';
  if (p.note) body += '<p class="note">' + h(p.note) + '</p>';
  body += '<div class="field-label">' + h(t('check_sizes')) + '</div><div class="boxrow">' + sizes.map(z => '<div class="boxcell"><div class="size' + (d.sizes[z] ? '' : ' zero') + '"><b>' + h(z) + '</b><i>' + d.sizes[z] + '</i></div>' +
    '<div class="pm"><button data-act="chk-size" data-v="' + h(z) + '" data-d="-1">−</button><button data-act="chk-size" data-v="' + h(z) + '" data-d="1">+</button></div></div>').join('') + '</div>' + extraSizeRow(d);
  body += '<p class="muted small">' + h(t('total')) + ': ' + h(pairs(Object.values(d.sizes).reduce((a, b) => a + b, 0))) + '</p>';
  body += '<div class="row"><label class="field grow"><span>' + h(t('cost_label_owner')) + '</span><input class="input num" inputmode="numeric" data-in="chk" data-k="cost" id="chk-cost" value="' + h(d.cost || '') + '"></label>' +
    '<label class="field grow"><span>' + h(t('rec_price')) + '</span><input class="input num" inputmode="numeric" data-in="chk" data-k="price" id="chk-price" value="' + h(d.price || '') + '"></label></div>';
  body += '<div class="foot"><button class="btn primary block" data-act="check-go">' + h(p.checked ? t('save') : t('check_ok')) + '</button></div>';
  return { title: h(t('check_title')), body };
};

function cancelLabel(x) {
  const pair = exchangePair(App.state.sales, x);
  if (pair) return t('cancel_exchange', { a: x.qty > 0 ? pair.size : x.size, b: x.qty > 0 ? x.size : pair.size });
  return x.qty < 0 ? t('cancel_return') : t('cancel_sale');
}
function cancelHint(x) {
  const pair = exchangePair(App.state.sales, x);
  if (pair) return t('cancel_hint_exchange', { a: x.qty > 0 ? pair.size : x.size, b: x.qty > 0 ? x.size : pair.size });
  return x.qty < 0 ? t('cancel_hint_return') : t('owner_cancel_hint');
}
SHEETS.osale = function (d) {
  const x = App.state.sales.find(y => y.id === d.id);
  if (!x) return { title: '', body: '' };
  const m = Owner.model(x.model);
  let body = '<div class="card">' +
    '<div class="kv"><span>' + h(t('when')) + '</span><b>' + h(whenLabel(x.ts)) + '</b></div>' +
    '<div class="kv"><span>' + h(t('spot')) + '</span><b>' + h(Owner.spotName(x.spot)) + '</b></div>' +
    '<div class="kv"><span>' + h(t('seller')) + '</span><b>' + h(x.user) + '</b></div>' +
    (x.by && x.by !== x.user ? '<div class="kv"><span>' + h(t('done_by')) + '</span><b>' + h(x.by) + '</b></div>' : '') +
    '<div class="kv"><span>' + h(t('size')) + '</span><b>' + h(x.size) + '</b></div>' +
    '<div class="kv"><span>' + h(t('rec_price')) + '</span><b class="num">' + money(x.rec) + '</b></div>' +
    '<div class="kv"><span>' + h(x.qty < 0 ? t('refunded') : t('price')) + '</span><b class="num">' + money(Math.abs(x.sum)) + '</b></div>' +
    (m && m.minPrice ? '<div class="kv"><span>' + h(t('min_price')) + '</span><b class="num">' + money(m.minPrice) + '</b></div>' : '') +
    '<div class="kv"><span>' + h(t('payment')) + '</span><b>' + h(payLabel(x)) + '</b></div>' +
    (x.cost ? '<div class="kv"><span>' + h(t('profit_pair')) + '</span><b class="num">' + money(x.sum - x.cost * x.qty) + '</b></div>' : '') +
    (x.status ? '<div class="kv"><span>' + h(t('status')) + '</span><b>' + h(x.status) + '</b></div>' : '') +
    (x.note ? '<div class="kv"><span>' + h(t('comment')) + '</span><b>' + h(x.note) + '</b></div>' : '') + '</div>';
  if (!x.status && String(x.id).indexOf('q:') !== 0) body += '<div class="foot">' + (x.qty > 0 ? '<button class="btn block" data-act="oreturn-open" data-id="' + h(x.id) + '">' + icon('undo') + h(t('customer_return')) + '</button>' : '') +
    '<button class="btn danger block" data-act="osale-cancel" data-id="' + h(x.id) + '">' + h(cancelLabel(x)) + '</button><p class="muted small">' + h(cancelHint(x)) + '</p></div>';
  return { title: h(x.modelName), body };
};

SHEETS.oreturn = function (d) {
  const x = App.state.sales.find(y => y.id === d.id);
  if (!x) return { title: '', body: '' };
  const body = '<p>' + h(t('return_text', { name: x.modelName, size: x.size })) + '</p>' +
    '<label class="field"><span>' + h(t('refund_sum_max', { max: money(x.price) })) + '</span><input class="input num" id="oret-price" inputmode="numeric" data-in="oret-price" value="' + h(d.price) + '"></label>' +
    '<div class="field-label">' + h(t('refund_how')) + '</div><div class="seg">' +
    '<button data-act="oret-pay" data-v="cash" aria-pressed="' + (d.pay === 'cash') + '">' + icon('cash') + h(t('pay_cash')) + '</button>' +
    '<button data-act="oret-pay" data-v="kaspi" aria-pressed="' + (d.pay === 'kaspi') + '">' + icon('phone') + h(t('pay_kaspi')) + '</button>' +
    (x.kaspi ? '<button data-act="oret-pay" data-v="split" aria-pressed="' + (d.pay === 'split') + '">' + h(t('pay_split')) + '</button>' : '') + '</div>' +
    (d.pay !== (x.kaspi ? 'split' : x.pay) ? '<p class="note warn">' + h(t('refund_other_method')) + '</p>' : '') +
    '<div class="foot"><button class="btn primary block" data-act="oreturn-go">' + h(t('return_go')) + '</button></div>';
  return { title: h(t('customer_return')), body };
};

SHEETS.person = function (d) {
  const s = App.state, p = d.p;
  let body = '<label class="field"><span>' + h(t('name')) + '</span><input class="input" data-in="pf" data-k="name" id="pf-name" value="' + h(p.name || '') + '" maxlength="40"></label>' +
    '<div class="field-label">' + h(t('role')) + '</div><div class="seg" style="margin-bottom:14px"><button data-act="pf-role" data-v="seller" aria-pressed="' + (p.role !== 'owner') + '">' + h(t('role_seller')) + '</button>' +
    '<button data-act="pf-role" data-v="owner" aria-pressed="' + (p.role === 'owner') + '">' + h(t('role_owner')) + '</button></div>';
  if (p.role !== 'owner') {
    body += '<label class="field"><span>' + h(t('spot')) + '</span><select class="input" data-change="pf-spot">' + s.spots.map(sp => '<option value="' + h(sp.id) + '"' + (sp.id === p.spot ? ' selected' : '') + '>' + h(sp.name) + '</option>').join('') + '</select></label>' +
      '<div class="row"><label class="field grow"><span>' + h(t('base_salary')) + '</span><input class="input num" inputmode="numeric" data-in="pf" data-k="base" id="pf-base" value="' + h(p.base || '') + '"></label>' +
      '<label class="field grow"><span>' + h(t('percent')) + '</span><input class="input num" inputmode="decimal" data-in="pf" data-k="percent" id="pf-percent" value="' + h(p.percent || '') + '"></label></div>';
  }
  body += '<div class="row" style="align-items:flex-end"><label class="field grow" style="margin-bottom:0"><span>' + h(p.id ? t('pin_new') : t('pin')) + '</span><input class="input num pin-input" inputmode="numeric" data-in="pf" data-k="pin" id="pf-pin" value="' + h(d.pin || '') + '" maxlength="6" autocomplete="off" placeholder="••••••"></label>' +
    '<button class="btn" data-act="pf-gen">' + h(t('pin_generate')) + '</button></div>' +
    '<p class="muted small">' + h(d.pin ? t('pin_tell') : t('pin_rules')) + '</p>';
  if (p.id) {
    const n = (App.state.sessions || []).filter(x => x.person === p.id).length;
    body += '<label class="row" style="gap:12px;min-height:44px"><input type="checkbox" data-change="pf-active" ' + (p.active ? 'checked' : '') + ' style="width:22px;height:22px"><span>' + h(t('works')) + '<br><span class="muted small">' + h(t('works_hint')) + '</span></span></label>';
    if (n) body += '<button class="btn block" data-act="person-revoke" style="margin-top:8px">' + h(t('sign_out_all_n', { n })) + '</button>';
  }
  body += '<div class="foot"><button class="btn primary block" data-act="person-save">' + h(t('save')) + '</button></div>';
  return { title: h(p.id ? p.name : t('add_person')), body };
};

SHEETS.spot = function (d) {
  const sp = d.sp;
  const body = '<label class="field"><span>' + h(t('name')) + '</span><input class="input" data-in="spf" data-k="name" id="spf-name" value="' + h(sp.name || '') + '" maxlength="40"></label>' +
    '<label class="field"><span>' + h(t('what_sold')) + '</span><input class="input" data-in="spf" data-k="what" id="spf-what" value="' + h(sp.what || '') + '" maxlength="60"></label>' +
    '<p class="muted small">' + h(t('spot_sizes_hint')) + '</p><div class="row"><label class="field grow"><span>' + h(t('size_from')) + '</span><input class="input num" inputmode="decimal" data-in="spf" data-k="sizeFrom" id="spf-from" value="' + h(sp.sizeFrom || '') + '"></label>' +
    '<label class="field grow"><span>' + h(t('size_to')) + '</span><input class="input num" inputmode="decimal" data-in="spf" data-k="sizeTo" id="spf-to" value="' + h(sp.sizeTo || '') + '"></label></div>' +
    '<div class="foot"><button class="btn primary block" data-act="spot-save">' + h(t('save')) + '</button></div>';
  return { title: h(sp.id ? sp.name : t('add_spot')), body };
};

SHEETS.ownerCash = function (d) {
  const s = App.state;
  const adjust = d.kind === 'adjust';
  let body = '<p class="muted">' + h(adjust ? t('adjust_text') : t('owner_handover_text')) + '</p>' +
    '<label class="field"><span>' + h(t('spot')) + '</span><select class="input" data-change="oc-spot">' + s.spots.map(sp => '<option value="' + h(sp.id) + '"' + (sp.id === d.spot ? ' selected' : '') + '>' + h(sp.name) + '</option>').join('') + '</select></label>' +
    '<label class="field"><span>' + h(adjust ? t('adjust_amount') : t('amount')) + '</span><input class="input num" inputmode="' + (adjust ? 'text' : 'numeric') + '" data-in="oc" data-k="amount" id="oc-amount" value="' + h(d.amount || '') + '"></label>';
  if (!adjust) body += '<div class="seg" style="margin-bottom:14px"><button data-act="oc-how" data-v="kaspi" aria-pressed="' + (d.how === 'kaspi') + '">' + h(t('how_kaspi')) + '</button><button data-act="oc-how" data-v="hand" aria-pressed="' + (d.how === 'hand') + '">' + h(t('how_hand')) + '</button></div>';
  body += '<label class="field"><span>' + h(t('comment')) + '</span><input class="input" data-in="oc" data-k="note" id="oc-note" value="' + h(d.note || '') + '"></label>' +
    '<div class="foot"><button class="btn primary block" data-act="oc-go">' + h(t('save')) + '</button></div>';
  return { title: h(adjust ? t('cash_adjust') : t('record_handover')), body };
};

// ─── действия владельца ──────────────────────────────────

Object.assign(ACTS, {
  noop() {},
  period(el) { App.ui.period = el.dataset.v; render(); if (!Owner.loaded()) sync(); },
  'spot-f'(el) { App.ui.spot = el.dataset.v; render(); },
  'stock-seg'(el) { App.ui.stockSeg = el.dataset.v; render(); },
  'log-seg'(el) { App.ui.logSeg = el.dataset.v; render(); },
  'goto-undo'() { App.tab = 'log'; App.ui.logSeg = 'sales'; App.ui.salesF = 'undo'; window.scrollTo(0, 0); render(); },
  'sales-f'(el) { App.ui.salesF = el.dataset.v; render(); },
  'goto-log'(el) { App.tab = 'log'; App.ui.logSeg = el.dataset.v; window.scrollTo(0, 0); render(); },
  'goto-stock'(el) { App.tab = 'stock'; App.ui.stockSeg = el.dataset.v; window.scrollTo(0, 0); render(); },
  'model-open'(el) {
    const m = Owner.model(el.dataset.id); if (!m) return;
    Sheet.open('model', { id: m.id, f: { name: m.name, color: m.color, sizeFrom: m.sizeFrom, sizeTo: m.sizeTo, price: m.price || '', minPrice: m.minPrice || '', cost: m.cost || '', active: m.active } });
  },
  'model-save'() {
    const d = Sheet.cur.data, f = d.f, m = Owner.model(d.id);
    const fields = {};
    ['name', 'color', 'sizeFrom', 'sizeTo'].forEach(k => { if (String(f[k] || '') !== String(m[k] || '')) fields[k] = f[k]; });
    ['price', 'minPrice', 'cost'].forEach(k => { const v = f[k] === '' ? '' : digits(f[k]) || ''; if (String(v) !== String(m[k] || '')) fields[k] = v; });
    if (f.active !== m.active) fields.active = f.active;
    if (d.photo) fields.photo = d.photo;
    if (!Object.keys(fields).length) { closeSheet(); return; }
    const op = { op: 'model', model: m.id, fields };
    if ('cost' in fields && d.fixPast) op.fixPast = true;
    enqueue(op);
    closeSheet(); toast(t('saved'));
  },
  'model-intake'(el) {
    const m = Owner.model(el.dataset.id); if (!m) return;
    const d = { model: m.id, pattern: {}, boxes: 1, initial: false, spot: el.dataset.spot || m.spot };
    if (m.pattern && Object.keys(m.pattern).length) Object.assign(d.pattern, m.pattern); else sizesBetween(m.sizeFrom, m.sizeTo).forEach(z => { d.pattern[z] = 1; });
    Sheet.open('intake', d);
  },
  'count-open'(el) { Sheet.open('count', { id: el.dataset.id, spot: el.dataset.spot, actual: {}, note: '' }); },
  async 'count-go'() {
    const d = Sheet.cur.data, m = Owner.model(d.id);
    const st = Owner.stockOf(d.id, d.spot);
    const actual = {};
    Object.keys(d.actual).forEach(z => { if (d.actual[z] !== '' && d.actual[z] != null) actual[z] = Number(d.actual[z]) || 0; });
    if (!Object.keys(actual).length) { toast(t('count_nothing'), { bad: true }); return; }
    const diff = Object.keys(actual).reduce((a, z) => a + actual[z] - (st[z] || 0), 0);
    if (diff && !(await ask(t('count_confirm', { diff: (diff > 0 ? '+' : '') + diff, sum: m.cost ? money(diff * m.cost) : '' }), t('count_save')))) return;
    enqueue({ op: 'count', model: d.id, spot: d.spot, actual, note: d.note || '' });
    closeSheet(); toast(diff ? t('count_done_diff', { n: (diff > 0 ? '+' : '') + diff }) : t('count_done_ok'));
  },
  'intake-check-open'(el) {
    const p = App.state.intakes.find(x => x.id === el.dataset.id); if (!p) return;
    const m = Owner.model(p.model) || {};
    Sheet.open('check', { id: p.id, sizes: Object.assign({}, p.sizes), cost: p.cost || m.cost || '', price: p.price || m.price || '' });
  },
  'x-size-open'() { Sheet.cur.data.xOpen = true; Sheet.refresh(); const el = document.getElementById('x-size'); if (el) el.focus(); },
  'x-size-add'() {
    const d = Sheet.cur.data, z = normSize(d.xVal);
    if (!z) { toast(t('bad_size'), { bad: true }); return; }
    d.xOpen = false; d.xVal = '';
    if (Sheet.cur.name === 'check') { if (!d.sizes[z]) d.sizes[z] = 1; Sheet.refresh(); return; }
    d.extra = (d.extra || []).concat([z]); Sheet.refresh();
    const el = document.getElementById('cnt-' + z); if (el) el.focus();
  },
  'chk-size'(el) { const d = Sheet.cur.data, z = el.dataset.v; d.sizes[z] = Math.max(0, (d.sizes[z] || 0) + Number(el.dataset.d)); Sheet.refresh(); },
  'check-go'() {
    const d = Sheet.cur.data, p = App.state.intakes.find(x => x.id === d.id);
    const op = { op: 'check', intake: d.id };
    const changed = Object.keys(Object.assign({}, p.sizes, d.sizes)).some(z => (p.sizes[z] || 0) !== (d.sizes[z] || 0));
    if (changed) { op.sizes = {}; Object.keys(d.sizes).forEach(z => { if (d.sizes[z]) op.sizes[z] = d.sizes[z]; }); }
    if (d.cost !== '' && Number(d.cost) !== p.cost) op.cost = Number(d.cost) || '';
    if (d.price !== '' && Number(d.price) !== p.price) op.price = Number(d.price) || '';
    enqueue(op);
    closeSheet(); toast(t('checked_done'));
  },
  async 'cash-confirm'(el) {
    const st = el.dataset.s || 'ok', c = App.state.cash.find(x => x.id === el.dataset.id);
    if (st === 'undo' && !(await ask(t('undo_decision_q'), t('ok')))) return;
    if (st === 'reject' && c && c.kind === 'handover' && !(await ask(t('handover_reject_q', { sum: money(c.amount), name: c.user }), t('reject'), { danger: true }))) return;
    enqueue({ op: 'confirm', cash: el.dataset.id, status: st });
    if (st === 'reject' && c && c.kind === 'handover') toast(t('handover_rejected'));
  },
  'owner-cash'(el) { Sheet.open('ownerCash', { kind: el.dataset.v, spot: App.ui.spot || App.state.spots[0].id, amount: '', how: 'hand', note: '' }); },
  'oc-how'(el) { Sheet.cur.data.how = el.dataset.v; Sheet.refresh(); },
  'oc-go'() {
    const d = Sheet.cur.data;
    const amount = (/^\s*[-−–]/.test(String(d.amount)) ? -1 : 1) * digits(String(d.amount).replace(/₸/g, ''));
    if (!amount || (d.kind !== 'adjust' && amount < 0)) { toast(t('enter_amount'), { bad: true }); return; }
    enqueue({ op: 'cash', kind: d.kind, amount, how: d.how || '', note: d.note || '', spot: d.spot });
    closeSheet(); toast(t('saved'));
  },
  'osale-open'(el) { Sheet.open('osale', { id: el.dataset.id }); },
  async 'osale-cancel'(el) {
    const x = App.state.sales.find(y => y.id === el.dataset.id); if (!x) return;
    const pair = exchangePair(App.state.sales, x);
    const a = pair && x.qty > 0 ? pair.size : x.size, b = pair && x.qty > 0 ? x.size : pair && pair.size;
    const q = pair ? t('cancel_exchange_q', { name: x.modelName, a, b }) : x.qty < 0 ? t('cancel_return_q', { name: x.modelName, size: x.size }) : t('cancel_confirm', { name: x.modelName, size: x.size });
    if (!(await ask(q, pair ? t('cancel_exchange_go') : cancelLabel(x), { danger: true, cancel: t('keep') }))) return;
    enqueue({ op: 'cancel', sale: x.id });
    closeSheet(); toast(pair ? t('exchange_cancelled') : x.qty < 0 ? t('return_cancelled') : t('cancelled_done'));
  },
  'person-open'(el) {
    // человек, которого только что добавили и ещё не отправили, — пока не открываем (у него нет номера на сервере)
    if (/^q:/.test(el.dataset.id || '')) { toast(t('wait_sync')); return; }
    const p = el.dataset.id ? App.state.people.find(x => x.id === el.dataset.id) : { role: 'seller', spot: App.state.spots[0] && App.state.spots[0].id, active: true };
    Sheet.open('person', { p: Object.assign({}, p), pin: '' });
  },
  'pf-role'(el) {
    const p = Sheet.cur.data.p; p.role = el.dataset.v;
    if (p.role === 'seller' && !p.spot && App.state.spots[0]) p.spot = App.state.spots[0].id;
    Sheet.refresh();
  },
  async 'person-save'() {
    const d = Sheet.cur.data, p = d.p;
    // отключаем работающего продавца: его неотправленные записи уйдут, только пока он может войти
    const was = p.id && App.state.people.find(x => x.id === p.id);
    if (was && was.active !== false && p.active === false && p.role !== 'owner' &&
        !(await ask(t('deactivate_q', { name: p.name || was.name }), t('deactivate_go'), { danger: true }))) return;
    const pin = String(d.pin || '').replace(/\D/g, '');
    if (!(p.name || '').trim()) { toast(t('need_name'), { bad: true }); return; }
    if (!p.id && !pin) { toast(t('need_pin'), { bad: true }); return; }
    if (pin && pin.length !== 6) { toast(t('err_bad_pin_len'), { bad: true }); return; }
    if (pin && weakPin(pin)) { toast(t('err_weak_pin'), { bad: true }); return; }
    const person = { id: p.id || '', name: p.name.trim(), role: p.role, spot: p.role === 'owner' ? '' : p.spot, base: digits(p.base), percent: Number(String(p.percent || '').replace(/[\s%]/g, '').replace(',', '.')) || 0, active: p.active !== false };
    if (pin) person.pin = pin;
    enqueue({ op: 'person', person });
    closeSheet(); toast(t('saved'));
  },
  'spot-open'(el) {
    const sp = el.dataset.id ? App.state.spots.find(x => x.id === el.dataset.id) : {};
    Sheet.open('spot', { sp: Object.assign({}, sp) });
  },
  'spot-save'() {
    const sp = Sheet.cur.data.sp;
    if (!(sp.name || '').trim()) { toast(t('need_name'), { bad: true }); return; }
    enqueue({ op: 'spot', spotData: { id: sp.id || '', name: sp.name.trim(), what: (sp.what || '').trim(), sizeFrom: sp.sizeFrom || '', sizeTo: sp.sizeTo || '' } });
    closeSheet(); toast(t('saved'));
  },
  'pick-photo'() { const el = document.querySelector('#sheet-root input[type=file]'); if (el) el.click(); },
  async 'copy-buy'() {
    const text = Owner.buyText();
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    copyText(text);
  },
  'goto-more'() { App.tab = 'more'; window.scrollTo(0, 0); render(); },
  async 'session-revoke'(el) {
    if (!(await ask(t('revoke_q', { name: el.dataset.name }), t('sign_out'), { danger: true }))) return;
    enqueue({ op: 'revoke', session: el.dataset.id });
    toast(t('revoked'));
  },
  async 'person-revoke'() {
    const p = Sheet.cur.data.p;
    if (!(await ask(t('revoke_all_q', { name: p.name }), t('sign_out_all'), { danger: true }))) return;
    enqueue({ op: 'revoke', person: p.id });
    closeSheet(); toast(t('revoked'));
  },
  'pf-gen'() { Sheet.cur.data.pin = randomPin(); Sheet.refresh(); },
  'oreturn-open'(el) { const x = App.state.sales.find(y => y.id === el.dataset.id); if (x) Sheet.open('oreturn', { id: x.id, price: x.price, pay: x.kaspi ? 'split' : x.pay }); },
  'oret-pay'(el) { Sheet.cur.data.pay = el.dataset.v; Sheet.refresh(); },
  async 'oreturn-go'() {
    const d = Sheet.cur.data, x = App.state.sales.find(y => y.id === d.id); if (!x) return;
    const price = Math.round(Number(d.price) || 0);
    if (!(price > 0) || price > x.price) { toast(t('refund_bad', { max: money(x.price) }), { bad: true }); return; }
    // «частями» — без pay: сервер вернёт так же, как платили
    enqueue(d.pay === 'split' ? { op: 'return', sale: x.id, price } : { op: 'return', sale: x.id, price, pay: d.pay });
    closeSheet(); toast(t('return_done_sum', { sum: money(price), how: d.pay === 'split' ? t('pay_split') : t(d.pay === 'cash' ? 'refund_cash' : 'refund_kaspi') }));
  },
});

Object.assign(INPUTS, {
  sq(el) { App.ui.sq = el.value; const box = document.getElementById('slist'); if (box) box.innerHTML = Owner.modelCards(Owner.listModels(el.value)); },
  mf(el) { Sheet.cur.data.f[el.dataset.k] = el.value; },
  'mf-active'(el) { Sheet.cur.data.f.active = el.checked; },
  'mf-fixpast'(el) { Sheet.cur.data.fixPast = el.checked; },
  async 'model-photo'(el) {
    const f = el.files && el.files[0]; if (!f) return;
    try { const data = await compressPhoto(f); Sheet.cur.data.photo = data; Photos.set(Sheet.cur.data.id, data); Sheet.refresh(); }
    catch (e) { toast(t('photo_fail'), { bad: true }); }
  },
  count(el) { Sheet.cur.data.actual[el.dataset.k] = el.value.replace(/\D/g, ''); },
  'count-note'(el) { Sheet.cur.data.note = el.value; },
  chk(el) { Sheet.cur.data[el.dataset.k] = amountIn(el.value); },
  'x-size'(el) { Sheet.cur.data.xVal = el.value; },
  pf(el) { if (el.dataset.k === 'pin') { el.value = el.value.replace(/\D/g, '').slice(0, 6); Sheet.cur.data.pin = el.value; } else Sheet.cur.data.p[el.dataset.k] = el.value; },
  lq(el) { App.ui.lq = el.value; const box = document.getElementById('lglist'); if (box) box.innerHTML = Owner.salesList(Owner._sales || [], el.value); },
  'oret-price'(el) { Sheet.cur.data.price = amountIn(el.value); },
  'pf-spot'(el) { Sheet.cur.data.p.spot = el.value; },
  'pf-active'(el) { Sheet.cur.data.p.active = el.checked; },
  spf(el) { Sheet.cur.data.sp[el.dataset.k] = el.value; },
  oc(el) { Sheet.cur.data[el.dataset.k] = el.value; },
  'oc-spot'(el) { Sheet.cur.data.spot = el.value; },
});
