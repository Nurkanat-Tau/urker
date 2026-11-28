/* Ürker — логика страницы: языки, макеты, конструктор заказа, отправка в таблицу и WhatsApp. */
(function () {
  'use strict';

  var C = window.URKER_CONTENT;
  var CFG = window.URKER_CONFIG || {};
  var ART = window.UrkerArt;
  var LANGS = ['kk', 'ru'];
  var STORAGE_KEY = 'urker-lang';

  var params = new URLSearchParams(location.search);
  var isDraft = params.get('draft') === '1';
  var isLocal = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var source = (params.get('utm_source') || '').replace(/[^\w.\-]/g, '').slice(0, 60);

  // Две языковые страницы для Google: «/» — казахская, «/ru/» — русская.
  // На страницах с data-page-lang язык задаёт сама страница; кнопки ҚАЗ/РУС переходят между ними.
  var PAGE_LANG = document.documentElement.getAttribute('data-page-lang');
  var ROOT = document.documentElement.getAttribute('data-root') || '';
  function pageUrl(code) {
    var q = new URLSearchParams(location.search); q.delete('lang');
    var qs = q.toString();
    return (code === 'ru' ? ROOT + 'ru/' : (ROOT || './')) + (qs ? '?' + qs : '') + location.hash;
  }
  if (PAGE_LANG) {
    var asked = params.get('lang');
    var remembered = (function () { try { return localStorage.getItem('urker-lang'); } catch (e) { return null; } })();
    if (asked === 'kk' || asked === 'ru') { try { localStorage.setItem('urker-lang', asked); } catch (e) { /* ничего */ } }
    var target = (asked === 'kk' || asked === 'ru') ? asked : (PAGE_LANG === 'kk' && remembered === 'ru' ? 'ru' : PAGE_LANG);
    if (target !== PAGE_LANG) { location.replace(pageUrl(target)); return; }
  }
  var lang = 'kk';
  var t = C.kk;

  // Состояние конструктора
  var MODELS = CFG.models || [];
  var state = { model: MODELS.length ? MODELS[0].id : '', color: C.colors[0].id, engraving: '', font: C.engravingFonts[0].id, qty: 1 };
  var MAX_QTY = CFG.maxQty || 9;
  var MAX_LEN = CFG.maxEngraving || 20;
  // Только кириллица и латиница (их умеют шрифты гравировки); знаки — те же, что проверяет Apps Script
  var ENGRAVING_OK = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{M}\p{N} .,\-&'’!?«»"]*$/u;
  // «Уменьшить движение» — прокрутка без анимации
  function smoothOrAuto() { return window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'; }

  document.documentElement.classList.add('js');

  // Выбор в конструкторе помним на время визита (случайная перезагрузка не сбрасывает)
  var ORDER_KEY = 'urker-order';
  try {
    var savedOrder = JSON.parse(sessionStorage.getItem(ORDER_KEY) || 'null');
    if (savedOrder) {
      if (MODELS.some(function (m) { return m.id === savedOrder.model; })) state.model = savedOrder.model;
      if (C.colors.some(function (c) { return c.id === savedOrder.color; })) state.color = savedOrder.color;
      if (C.engravingFonts.some(function (f) { return f.id === savedOrder.font; })) state.font = savedOrder.font;
      if (typeof savedOrder.engraving === 'string' && ENGRAVING_OK.test(savedOrder.engraving)) state.engraving = Array.from(savedOrder.engraving).slice(0, MAX_LEN).join('');
      var q = parseInt(savedOrder.qty, 10); if (q >= 1 && q <= MAX_QTY) state.qty = q;
    }
  } catch (e) { /* нет доступа к sessionStorage — не страшно */ }
  function saveOrderState() { try { sessionStorage.setItem(ORDER_KEY, JSON.stringify(state)); } catch (e) { /* ничего */ } }

  /* ---------- Вспомогательное ---------- */

  function $(id) { return document.getElementById(id); }
  function get(obj, path) { return path.split('.').reduce(function (o, k) { return o == null ? o : o[k]; }, obj); }
  function storageGet() { try { return localStorage.getItem(STORAGE_KEY); } catch (e) { return null; } }
  function storageSet(v) { try { localStorage.setItem(STORAGE_KEY, v); } catch (e) { /* Instagram может запрещать */ } }

  function money(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₸'; }
  function fill(s) { return String(s == null ? '' : s).replace(/\{price\}/g, money(CFG.price)).replace(/\{delivery\}/g, t.delivery); }

  // Незаполненные заглушки [ ... ]: в обычном режиме такие строки прячем целиком,
  // в режиме ?draft=1 — показываем и подсвечиваем.
  // Ориентировочные даты готовности: сегодня + readyWeeks из config.js (например, «20–27 декабря»)
  function readyDates() {
    // Названия месяцев — из content.js: в браузерах часто нет казахских (выходит «M12»)
    var w = CFG.readyWeeks, m = t.months; if (!w || !w.length || !m || m.length !== 12) return '';
    var a = new Date(), b = new Date(); a.setDate(a.getDate() + w[0] * 7); b.setDate(b.getDate() + (w[1] || w[0]) * 7);
    return a.getMonth() === b.getMonth() ? a.getDate() + '–' + b.getDate() + ' ' + m[b.getMonth()]
      : a.getDate() + ' ' + m[a.getMonth()] + ' – ' + b.getDate() + ' ' + m[b.getMonth()];
  }
  function readyLine() { var d = readyDates(); var base = fill(t.builder.readyNote || ''); return d && t.builder.readyDates ? base + ' · ' + t.builder.readyDates.replace('{dates}', d) : base; }
  function hasGap(s) { return !isDraft && /\[[^\]]*\]/.test(fill(s)); }

  function setText(node, text) {
    text = fill(text);
    if (node.toggleAttribute) node.toggleAttribute('data-gap', hasGap(text));
    if (!isDraft || text.indexOf('[') === -1) { node.textContent = text; return; }
    node.textContent = '';
    text.split(/(\[[^\]]*\])/).forEach(function (part) {
      if (!part) return;
      if (part.charAt(0) === '[') { var m = document.createElement('mark'); m.className = 'draft'; m.textContent = part; node.appendChild(m); }
      else node.appendChild(document.createTextNode(part));
    });
  }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) setText(n, text); return n; }
  function waLink(text) { return 'https://wa.me/' + String(CFG.whatsapp || '').replace(/\D/g, '') + '?text=' + encodeURIComponent(text); }
  function colorById(id) { return C.colors.filter(function (c) { return c.id === id; })[0] || C.colors[0]; }
  function modelName(id) { var m = ((t.models && t.models.items) || []).filter(function (x) { return x.id === id; })[0]; return m ? m.name : ''; }
  function fontById(id) { return C.engravingFonts.filter(function (f) { return f.id === id; })[0] || C.engravingFonts[0]; }

  /* ---------- Картинки: макеты или настоящие фото ---------- */

  // Размеры фото (width/height в разметке — чтобы страница не прыгала при загрузке)
  var ART_SIZE = { hero: [800, 600], openLed: [680, 560], charging: [960, 720], engraving: [600, 400], colors: [870, 420] };
  function artFor(key) {
    var black = C.colors[0].hex, serif = C.engravingFonts[0].css;
    switch (key) {
      case 'hero': return ART.hero({ color: black, text: 'Айгерім', font: serif });
      case 'openLed': return ART.openLed({ color: black });
      case 'charging': return ART.charging({ color: black });
      case 'engraving': return ART.engraving({ color: black, text: 'Ә. Қасым', font: serif });
      case 'colors': return ART.colors({ colors: C.colors });
    }
    return '';
  }
  function renderArt(box, key) {
    if (CFG.useRealPhotos && CFG.photos && CFG.photos[key]) {
      var img = document.createElement('img');
      img.src = ROOT + CFG.photos[key]; // на русской странице (/ru/) путь на уровень выше
      img.width = ART_SIZE[key][0]; img.height = ART_SIZE[key][1];
      img.alt = box.getAttribute('aria-label') || ''; img.decoding = 'async';
      if (key === 'hero') img.setAttribute('fetchpriority', 'high'); else img.loading = 'lazy';
      box.classList.add('is-photo');
      box.removeAttribute('role'); box.textContent = ''; box.appendChild(img);
    } else {
      box.innerHTML = artFor(key);
    }
  }

  /* ---------- Модели и голоса «нравится» (config.js → models) ---------- */
  // Отметки хранятся у посетителя (localStorage) и анонимно уходят в Таблицу: модель, цвет, +1/−1. Без имён и номеров.
  var LIKES_KEY = 'urker-likes';
  var likes = (function () { try { return JSON.parse(localStorage.getItem(LIKES_KEY) || '{}') || {}; } catch (e) { return {}; } })();
  function saveLikes() { try { localStorage.setItem(LIKES_KEY, JSON.stringify(likes)); } catch (e) { /* Instagram может запрещать */ } }
  function sendVote(model, color, on) {
    var url = scriptUrl();
    if (!url) return;
    try {
      fetch(url, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ kind: 'vote', model: model, color: color || '', on: on ? 1 : -1, lang: lang, source: source }) }).catch(function () { /* не страшно */ });
    } catch (e) { /* ничего */ }
  }
  var thanksTimer = 0;
  function sayThanks() {
    var n = $('models-thanks'); if (!n) return;
    n.textContent = t.models.thanks; n.classList.add('is-on');
    clearTimeout(thanksTimer); thanksTimer = setTimeout(function () { n.classList.remove('is-on'); }, 2600);
  }
  // Семь искр, как звёзды Үркер, когда человек отмечает «Нравится»
  function burst(btn) {
    var box = el('span', 'burst'); box.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 7; i++) { var s = el('i'); s.style.setProperty('--a', (i * 51.4 - 90) + 'deg'); s.style.setProperty('--d', (22 + (i % 3) * 8) + 'px'); box.appendChild(s); }
    btn.appendChild(box);
    setTimeout(function () { box.remove(); }, 800);
  }
  function checkIcon() { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'; }
  function renderModels() {
    var grid = $('model-grid');
    if (!grid) return;
    var section = grid.closest('section');
    if (section) section.hidden = !MODELS.length || !t.models;
    if (!MODELS.length || !t.models) return;
    grid.textContent = '';
    MODELS.forEach(function (m) {
      var txt = t.models.items.filter(function (x) { return x.id === m.id; })[0];
      if (!txt) return;
      // голоса: likes[модель].colors[цвет] = true
      var mine = likes[m.id] || (likes[m.id] = { colors: {} });
      if (!mine.colors) mine.colors = {};
      var shown = C.colors[0].id;
      var card = el('article', 'model-card');
      var art = el('div', 'model-art studio'); art.setAttribute('role', 'img');
      art.addEventListener('click', function () { openProduct(m.id, shown); });
      card.appendChild(art);
      var body = el('div', 'model-body');
      var head = el('div', 'model-head');
      var h = el('h3'); var more = el('button', 'model-more', txt.name); more.type = 'button';
      more.addEventListener('click', function () { openProduct(m.id, shown); });
      h.appendChild(more); head.appendChild(h);
      var colorName = el('span', 'model-color-name');
      head.appendChild(colorName); body.appendChild(head);
      body.appendChild(el('p', 'model-text', txt.text));
      var row = el('div', 'model-colors'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', t.models.colorsLabel + ' — ' + txt.name);
      var swatches = {};
      C.colors.forEach(function (c) {
        var sb = el('button', 'vote-swatch'); sb.type = 'button'; sb.title = c[lang];
        var dot = el('span'); dot.style.background = c.hex; sb.appendChild(dot);
        sb.insertAdjacentHTML('beforeend', checkIcon());
        sb.addEventListener('click', function () { show(c.id, true); });
        swatches[c.id] = sb; row.appendChild(sb);
      });
      body.appendChild(row);
      var actions = el('div', 'model-actions');
      var like = el('button', 'like-btn'); like.type = 'button';
      like.innerHTML = checkIcon(); var likeText = el('span', null, t.models.like); like.appendChild(likeText);
      var pick = el('a', 'model-order', t.models.order); pick.href = '#order';
      // сразу в корзину (без гравировки — её можно добавить потом через «Изменить»)
      var quick = el('button', 'quick-add'); quick.type = 'button'; quick.innerHTML = bagIcon();
      var right = el('div', 'model-actions-end'); right.appendChild(pick); right.appendChild(quick);
      actions.appendChild(like); actions.appendChild(right); body.appendChild(actions);
      card.appendChild(body); grid.appendChild(card);

      function show(colorId, animate) {
        shown = colorId;
        var c = colorById(colorId);
        art.innerHTML = ART.hero({ model: m.id, color: c.hex });
        art.setAttribute('aria-label', txt.name + ', ' + c[lang]);
        if (animate) { art.classList.remove('swap'); void art.offsetWidth; art.classList.add('swap'); }
        colorName.textContent = c[lang];
        refresh();
      }
      function refresh() {
        C.colors.forEach(function (c) {
          var sb = swatches[c.id], liked = !!mine.colors[c.id];
          sb.setAttribute('aria-pressed', c.id === shown ? 'true' : 'false');
          sb.classList.toggle('is-liked', liked);
          sb.setAttribute('aria-label', c[lang] + (liked ? ' — ' + t.models.like.toLowerCase() : ''));
        });
        var on = !!mine.colors[shown];
        like.setAttribute('aria-pressed', on ? 'true' : 'false');
        like.setAttribute('aria-label', t.models.like + ': ' + txt.name + ', ' + colorById(shown)[lang]);
        quick.setAttribute('aria-label', t.builder.addToCart + ': ' + txt.name + ', ' + colorById(shown)[lang]); quick.title = t.builder.addToCart;
        card.classList.toggle('is-liked', Object.keys(mine.colors).some(function (k) { return mine.colors[k]; }));
      }
      like.addEventListener('click', function () {
        var on = !mine.colors[shown];
        mine.colors[shown] = on;
        sendVote(m.id, shown, on); saveLikes(); refresh();
        if (on) { sayThanks(); burst(like); }
      });
      quick.addEventListener('click', function () {
        if (!addToCart({ product: 'executive', model: m.id, color: shown, engraving: '', font: C.engravingFonts[0].id, qty: 1 })) { openCart('cart'); return; }
        flyToCart(function () { toast(t.cart.added + ': ' + txt.name + ', ' + colorById(shown)[lang]); }, art);
      });
      pick.addEventListener('click', function () {
        ['model', 'color'].forEach(function (name) {
          var input = document.querySelector('input[name="' + name + '"][value="' + (name === 'model' ? m.id : shown) + '"]');
          if (input) { input.checked = true; input.dispatchEvent(new Event('change', { bubbles: true })); }
        });
      });
      // первым показываем цвет, который человек уже отметил
      var firstLiked = C.colors.filter(function (c) { return mine.colors[c.id]; })[0];
      show(firstLiked ? firstLiked.id : shown, false);
    });
  }

  /* ---------- Гравировка: примеры, которые можно примерить одним нажатием ---------- */
  function renderEngrExamples() {
    var box = $('engr-examples');
    if (!box) return;
    box.textContent = '';
    if (!t.builder.examples || !t.builder.examples.length) { box.hidden = true; return; }
    box.setAttribute('aria-label', t.builder.examplesLabel.replace(/:$/, ''));
    box.appendChild(el('span', 'engr-examples-label', t.builder.examplesLabel));
    t.builder.examples.forEach(function (s) {
      var b = el('button', 'engr-chip', s); b.type = 'button';
      b.addEventListener('click', function () {
        var inp = $('f-engraving');
        inp.value = inp.value === s ? '' : s; // повторное нажатие — убрать
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      });
      box.appendChild(b);
    });
    markEngrExamples();
  }
  function markEngrExamples() {
    document.querySelectorAll('.engr-chip').forEach(function (b) { b.setAttribute('aria-pressed', b.textContent === state.engraving ? 'true' : 'false'); });
  }

  /* ---------- Для компаний: веер из трёх обложек с логотипом ---------- */
  function renderBusinessArt() {
    var box = $('business-art');
    if (!box || box.childNodes.length) return;
    ['navy', 'black', 'cognac'].forEach(function (id, i) {
      var col = C.colors.filter(function (x) { return x.id === id; })[0] || C.colors[i % C.colors.length];
      var card = el('div', 'ba-card ba-' + i);
      card.innerHTML = ART.hero({ model: 'classic', color: col.hex, text: t.business.engrave || 'LOGO', font: C.engravingFonts[0].css, lite: true });
      box.appendChild(card);
    });
  }

  /* ---------- Пять цветов: сетка «как в студии»; нажатие выбирает цвет в конструкторе ---------- */
  function renderColorGrid() {
    var box = $('color-grid'), title = $('color-grid-title');
    if (!box) return;
    if (title && t.specs.colorsLabel) title.textContent = t.specs.colorsLabel.replace('{n}', C.colors.length).replace(/:$/, '');
    box.textContent = '';
    C.colors.forEach(function (c, i) {
      var tile = el('button', 'color-tile'); tile.type = 'button';
      tile.style.setProperty('--i', i);
      tile.setAttribute('aria-label', t.builder.colorLabel + ': ' + c[lang]);
      var art = el('span', 'color-art studio'); art.setAttribute('aria-hidden', 'true');
      art.innerHTML = ART.hero({ model: 'classic', color: c.hex });
      tile.appendChild(art);
      tile.appendChild(el('span', 'color-tile-name', c[lang]));
      tile.addEventListener('click', function () {
        var input = document.querySelector('input[name="color"][value="' + c.id + '"]');
        if (input) { input.checked = true; input.dispatchEvent(new Event('change', { bubbles: true })); }
        var order = $('order'); if (order) order.scrollIntoView({ behavior: smoothOrAuto() });
      });
      box.appendChild(tile);
    });
  }

  /* ---------- Списки из content.js ---------- */

  var openFaq = {};
  var renderers = {
    'hero.facts': function (box, items) { items.forEach(function (f) { box.appendChild(el('li', null, f)); }); },
    'features.items': function (box, items) {
      items.forEach(function (it) {
        var card = el('article', 'feature');
        var art = el('div', 'art'); art.setAttribute('role', 'img'); art.setAttribute('aria-label', it.imageAlt);
        renderArt(art, it.id);
        card.appendChild(art);
        card.appendChild(el('h3', null, it.title));
        card.appendChild(el('p', null, it.text));
        box.appendChild(card);
      });
    },
    'specs.items': function (box, items) {
      items.forEach(function (it) { if (hasGap(it.v)) return; var row = el('div'); row.appendChild(el('dt', null, it.k)); row.appendChild(el('dd', null, it.v)); box.appendChild(row); });
    },
    'steps.items': function (box, items) { items.forEach(function (s) { var li = el('li'); li.appendChild(el('p', null, s)); box.appendChild(li); }); },
    'faq.items': function (box, items) {
      items.forEach(function (it, i) {
        if (hasGap(it.a) || hasGap(it.q)) return;
        var d = document.createElement('details');
        d.appendChild(el('summary', null, it.q));
        var a = el('div', 'answer'); a.appendChild(el('p', null, it.a)); d.appendChild(a);
        if (openFaq[i]) d.open = true;
        d.addEventListener('toggle', function () { openFaq[i] = d.open; });
        box.appendChild(d);
      });
    },
    'privacy.sections': function (box, items) { items.forEach(function (s) { if (hasGap(s.p)) return; box.appendChild(el('h2', null, s.h)); box.appendChild(el('p', null, s.p)); }); },
  };

  /* ---------- Язык ---------- */

  function applyLang(next) {
    lang = LANGS.indexOf(next) === -1 ? 'kk' : next;
    t = C[lang];
    document.querySelectorAll('.hero-swatches').forEach(function (g) { g.setAttribute('aria-label', t.builder.colorLabel); });
    document.querySelectorAll('.hero-swatch').forEach(function (b) {
      var c = colorById(b.getAttribute('data-color')); b.setAttribute('aria-label', c[lang]); b.title = c[lang];
    });
    document.documentElement.lang = lang;
    document.title = document.body.getAttribute('data-page') === 'privacy' ? t.privacy.title + ' — Ürker' : t.meta.title;
    var md = document.querySelector('meta[name="description"]'); if (md) md.setAttribute('content', t.meta.description);

    document.querySelectorAll('[data-t]').forEach(function (n) { setText(n, get(t, n.getAttribute('data-t'))); });
    document.querySelectorAll('[data-t-attr]').forEach(function (n) {
      n.getAttribute('data-t-attr').split(';').forEach(function (pair) { var b = pair.split(':'); n.setAttribute(b[0].trim(), fill(get(t, b[1].trim()) || '')); });
    });
    document.querySelectorAll('[data-list]').forEach(function (box) {
      var key = box.getAttribute('data-list'); box.textContent = ''; renderers[key](box, get(t, key) || []);
      // Если в списке не осталось ни одной заполненной строки — прячем список и его заголовок
      var empty = box.children.length === 0;
      box.toggleAttribute('data-gap', empty);
      var h = box.parentNode && box.parentNode.querySelector('h2');
      if (h && box.parentNode.contains(box)) h.toggleAttribute('data-gap', empty);
    });
    document.querySelectorAll('.lang-switch button').forEach(function (b) {
      var code = b.getAttribute('data-lang'); b.textContent = C.langButtons[code]; b.setAttribute('aria-pressed', code === lang ? 'true' : 'false');
    });

    // Подписи фото обновляем вместе с языком
    document.querySelectorAll('[data-art] > img').forEach(function (img) { img.alt = img.parentNode.getAttribute('aria-label') || ''; });
    renderModels();
    document.querySelectorAll('.js-price').forEach(function (n) { n.textContent = money(CFG.price); });
    renderColorGrid();
    renderBusinessArt();
    renderEngrExamples();
    document.querySelectorAll('.js-wa').forEach(function (a) { a.href = waLink(t.whatsappText); });
    document.querySelectorAll('.js-wa-business').forEach(function (a) { a.href = waLink(t.business.whatsappText); });
    // Кнопки «Отправить в WhatsApp» на экранах заказа: пока заказа нет — обычная ссылка (ссылка без адреса — плохо для поиска)
    if (!lastOrder) document.querySelectorAll('.js-order-wa').forEach(function (a) { a.href = waLink(t.whatsappText); });
    var ig = 'https://instagram.com/' + (CFG.instagram || '');
    document.querySelectorAll('.js-ig').forEach(function (a) { a.href = ig; });
    document.querySelectorAll('.js-ig-text').forEach(function (a) { a.textContent = '@' + (CFG.instagram || ''); });

    if ($('product') && $('product').open) renderProduct(true);
    if (form) { renderBuilder(); refreshMessages(); renderCartBadge(); renderOrderDone(); if (cartDlg && cartDlg.open) showView(cartDlg.querySelector(".drawer-view:not([hidden])").id.replace("view-", "")); }
    observeReveal();
  }

  function setLang(next) {
    applyLang(next);
    storageSet(lang);
    if (params.has('lang')) { params.set('lang', lang); try { history.replaceState(null, '', location.pathname + '?' + params.toString() + location.hash); } catch (e) { /* ничего */ } }
  }
  document.querySelectorAll('.lang-switch button').forEach(function (b) {
    b.addEventListener('click', function () {
      var code = b.getAttribute('data-lang');
      if (!PAGE_LANG) { setLang(code); return; }
      storageSet(code);
      if (code === PAGE_LANG) return;
      // Открываем другую страницу на том же разделе, где человек сейчас (выбор в конструкторе и так сохраняется)
      var cur = Array.prototype.filter.call(document.querySelectorAll('main section[id]'), function (s) {
        return s.getBoundingClientRect().top <= window.innerHeight * 0.35;
      }).pop();
      location.href = pageUrl(code).replace(/#.*$/, '') + (cur && cur.id !== 'top' ? '#' + cur.id : '');
    });
  });

  document.querySelectorAll('[data-art]').forEach(function (box) { renderArt(box, box.getAttribute('data-art')); });

  /* ---------- Первый экран: звёзды загораются, имя «гравируется» ---------- */
  // Работает только на рисованном макете (не на фото). Нажатие на обложку — повтор.
  (function animateHero() {
    var box = document.querySelector('[data-art="hero"]');
    if (!box || CFG.useRealPhotos) return;
    var svg = box.querySelector('svg');
    var led = svg && svg.querySelector('.u-led');
    if (!led) return;
    var dots = Array.prototype.slice.call(led.querySelectorAll('.u-dots circle'));
    var texts = Array.prototype.slice.call(svg.querySelectorAll('.u-engr'));
    var word = texts.length ? texts[0].textContent : '';
    var ORDER = [6, 5, 0, 3, 4, 1, 2]; // от Тайгеты к Плейоне — по линии созвездия
    // Анимация только меняет свет и цвет (ничего не двигается), поэтому её можно показывать и при «уменьшить движение».
    var reduce = false;
    var timers = [];

    function light(on) {
      led.classList.toggle('lit', on);
      if (on) led.setAttribute('filter', led.getAttribute('data-glow')); else led.removeAttribute('filter');
    }
    function writeText(s) { texts.forEach(function (t) { t.textContent = s; }); }

    svg.classList.add('u-anim');
    if (reduce) { dots.forEach(function (d) { d.classList.add('on'); }); light(true); return; }

    function play() {
      timers.forEach(clearTimeout); timers = [];
      dots.forEach(function (d) { d.classList.remove('on'); });
      light(false);
      writeText('');
      var start = 350, step = 170;
      ORDER.forEach(function (i, k) {
        timers.push(setTimeout(function () {
          var d = led.querySelector('circle[data-i="' + i + '"]'); if (d) d.classList.add('on');
        }, start + k * step));
      });
      var lit = start + ORDER.length * step;
      timers.push(setTimeout(function () { light(true); }, lit));
      var chars = Array.from(word);
      chars.forEach(function (_, k) {
        timers.push(setTimeout(function () { writeText(chars.slice(0, k + 1).join('')); }, lit + 350 + k * 120));
      });
    }

    box.classList.add('is-playable');
    box.addEventListener('click', play);
    play();

    // После «гравировки» обложка медленно меняет цвета — сразу видно все пять
    var ci = 0, visible = true, cycle = 0, held = false;
    // место под кружки уже есть в разметке (иначе на медленном интернете текст первого экрана «прыгает»)
    var sw = $('hero-swatches') || el('div', 'hero-swatches');
    sw.setAttribute('role', 'group'); sw.textContent = '';
    C.colors.forEach(function (c, i) {
      var b = el('button', 'hero-swatch'); b.type = 'button';
      b.style.setProperty('--c', c.hex); b.setAttribute('data-color', c.id);
      b.setAttribute('aria-pressed', i === 0 ? 'true' : 'false');
      b.addEventListener('click', function () {
        held = true; clearInterval(cycle); cycle = 0;
        svg.classList.add('u-tint');
        showColor(i);
        // тот же цвет — в конструктор (без прокрутки: кнопка «Заказать» рядом)
        var input = document.querySelector('input[name="color"][value="' + c.id + '"]');
        if (input && !input.checked) { input.checked = true; input.dispatchEvent(new Event('change', { bubbles: true })); }
      });
      sw.appendChild(b);
    });
    if (!sw.parentNode) box.parentNode.insertBefore(sw, box.parentNode.querySelector('.sketch-note'));
    function showColor(i) {
      ci = i;
      ART.tint(svg, C.colors[i].hex);
      Array.prototype.forEach.call(sw.children, function (b, k) { b.setAttribute('aria-pressed', k === i ? 'true' : 'false'); });
    }
    function nextColor() {
      if (held || !visible || document.hidden) return;
      showColor((ci + 1) % C.colors.length);
    }
    // отдельный таймер: повтор анимации по нажатию его не отменяет
    setTimeout(function () {
      svg.classList.add('u-tint');
      if (!cycle && !held) cycle = setInterval(nextColor, 3800);
      // посетитель уже выбрал цвет (в этой вкладке) — показываем его, без смены цветов
      var saved = C.colors.map(function (c) { return c.id; }).indexOf(state.color);
      if (saved > 0) { held = true; clearInterval(cycle); cycle = 0; showColor(saved); }
    }, 350 + ORDER.length * 170 + 350 + Array.from(word).length * 120 + 1800);
    if ('IntersectionObserver' in window) new IntersectionObserver(function (en) { visible = en[0].isIntersecting; }).observe(box);
  })();

  /* ---------- Конструктор ---------- */

  // Макет крупно: гравировку на маленькой обложке плохо видно
  (function zoomPreview() {
    var open = $('zoom-open'), dlg = $('zoom');
    if (!open || !dlg || typeof dlg.showModal !== 'function') { if (open) open.hidden = true; return; }
    open.addEventListener('click', function () {
      var c = colorById(state.color), f = fontById(state.font);
      $('zoom-art').innerHTML = ART.hero({ model: state.model, color: c.hex, text: state.engraving, font: f.css });
      $('zoom-caption').textContent = [modelName(state.model), c[lang], state.engraving ? '«' + state.engraving + '» · ' + f[lang] : ''].filter(Boolean).join(' · ');
      dlg.showModal();
    });
    $('zoom-close').addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); }); // нажатие мимо — закрыть
  })();

  // Телефон: на контактах большой макет сворачивается в узкую полоску (место для полей и клавиатуры)
  (function miniPreview() {
    var col = document.querySelector('.preview-col'), mark = document.querySelector('.contacts-title');
    if (!col || !mark || !window.matchMedia) return;
    var mq = window.matchMedia('(max-width: 1023px)'), mini = false, tick = false;
    function upd() {
      tick = false;
      var on = mq.matches && mark.offsetParent !== null && mark.getBoundingClientRect().top < window.innerHeight * 0.6;
      if (on === mini) return;
      // высоту блока в потоке не меняем — иначе форма под ним прыгнет
      if (on) col.style.minHeight = col.offsetHeight + 'px'; else col.style.minHeight = '';
      mini = on; col.classList.toggle('is-mini', on);
    }
    function onScroll() { if (!tick) { tick = true; requestAnimationFrame(upd); } }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    upd();
  })();

  var form = $('order-form');
  var checkoutForm = $('checkout-form'), cartDlg = $('cart');
  var engravingInput, nameInput, phoneInput, citySelect, consentInput, honeypot, submitBtn, summary, okBox, failBox, coSubmit, addressInput;
  var errors = {};
  var sending = false;
  var lastOrder = null;
  var samplesOn = false;

  function renderBuilder() {
    // Модели
    var mf = $('model-field'), mc = $('model-choices');
    if (mf && mc && MODELS.length && t.models) {
      mf.hidden = false; mc.textContent = '';
      MODELS.forEach(function (m) {
        var label = el('label', 'choice');
        var input = document.createElement('input'); input.type = 'radio'; input.name = 'model'; input.value = m.id; input.checked = m.id === state.model;
        input.addEventListener('change', function () { state.model = m.id; updatePreview(); });
        var thumb = el('span', 'model-thumb'); thumb.setAttribute('aria-hidden', 'true'); thumb.setAttribute('data-model', m.id);
        label.appendChild(input); label.appendChild(thumb); label.appendChild(el('span', 'sample', modelName(m.id)));
        mc.appendChild(label);
      });
    }
    // Цвета
    var sw = $('swatches'); sw.textContent = '';
    C.colors.forEach(function (c) {
      var label = el('label', 'swatch'); label.title = c[lang];
      var input = document.createElement('input'); input.type = 'radio'; input.name = 'color'; input.value = c.id;
      input.setAttribute('aria-label', c[lang]); input.checked = c.id === state.color;
      input.addEventListener('change', function () { state.color = c.id; updatePreview(); });
      var dot = el('span'); dot.style.background = c.hex;
      label.appendChild(input); label.appendChild(dot); sw.appendChild(label);
    });
    // Шрифты
    var fc = $('font-choices'); fc.textContent = '';
    C.engravingFonts.forEach(function (f) {
      var label = el('label', 'choice');
      var input = document.createElement('input'); input.type = 'radio'; input.name = 'font'; input.value = f.id; input.checked = f.id === state.font;
      input.addEventListener('change', function () { state.font = f.id; updatePreview(); });
      var sample = el('span', 'sample', f[lang]);
      if (samplesOn) sample.style.fontFamily = f.css;
      label.appendChild(input); label.appendChild(sample); fc.appendChild(label);
    });
    // Города: значение — русское название, одинаковое в таблице
    var selected = citySelect.selectedIndex;
    citySelect.textContent = '';
    var ph = document.createElement('option'); ph.value = ''; ph.textContent = t.builder.cityPlaceholder; citySelect.appendChild(ph);
    t.cities.forEach(function (label, i) { var o = document.createElement('option'); o.value = C.ru.cities[i]; o.textContent = label; citySelect.appendChild(o); });
    if (selected > 0) citySelect.selectedIndex = selected;
    restoreContacts();
    updatePreview();
  }

  // Контакты в этой вкладке: сменили язык (другая страница) — имя, номер и город остаются
  var CONTACTS_KEY = 'urker-contacts', contactsRestored = false;
  function restoreContacts() {
    if (contactsRestored || !nameInput) return;
    contactsRestored = true;
    try {
      var ct = JSON.parse(sessionStorage.getItem(CONTACTS_KEY) || 'null');
      if (!ct) return;
      if (!nameInput.value && ct.name) nameInput.value = ct.name;
      if (!phoneInput.value && ct.phone) phoneInput.value = ct.phone;
      if (citySelect.selectedIndex < 1 && ct.city) citySelect.value = ct.city; // значение — русское название, одинаковое на обеих страницах
    } catch (e) { /* ничего */ }
  }
  function saveContacts() {
    try { sessionStorage.setItem(CONTACTS_KEY, JSON.stringify({ name: nameInput.value, phone: phoneInput.value, city: citySelect.value })); } catch (e) { /* ничего */ }
  }

  var thumbColor = '';
  function updatePreview() {
    var c = colorById(state.color), f = fontById(state.font);
    $('preview').innerHTML = ART.hero({ model: state.model, color: c.hex, text: state.engraving, font: f.css });
    $('color-name').textContent = c[lang];
    var mn = $('model-name'); if (mn) mn.textContent = modelName(state.model);
    // мини-рисунки моделей в выборе — перекрашиваем только при смене цвета
    if (thumbColor !== c.hex || document.querySelector('.model-thumb:empty')) {
      thumbColor = c.hex;
      document.querySelectorAll('.model-thumb').forEach(function (n) { n.innerHTML = ART.hero({ model: n.getAttribute('data-model'), color: c.hex, lite: true }); });
    }
    $('preview-color').textContent = (MODELS.length ? modelName(state.model) + ' · ' : '') + c[lang];
    var n = Array.from(state.engraving).length, has = state.engraving.trim().length > 0; // одни пробелы — без гравировки
    $('preview-font').textContent = has ? f[lang] : '';
    var counter = $('engraving-counter');
    counter.textContent = t.builder.counter.replace('{n}', n).replace('{max}', MAX_LEN);
    counter.classList.toggle('is-full', n >= MAX_LEN);
    markEngrExamples();
    // Шрифт нужен, только когда есть гравировка
    var ff = $('font-field'); if (ff) ff.classList.toggle('is-collapsed', !has);
    $('qty-value').textContent = state.qty;
    $('qty-minus').disabled = state.qty <= 1;
    $('qty-plus').disabled = state.qty >= MAX_QTY;
    $('qty-more').hidden = state.qty < MAX_QTY;
    $('total').textContent = money(CFG.price * state.qty);
    var note = $('total-note'); if (note) note.textContent = readyLine();
    if (submitBtn) submitBtn.textContent = submitLabel();
    saveOrderState();
  }
  function submitLabel() { return t.builder.addToCart + ' — ' + money(CFG.price * state.qty); }
  function checkoutLabel() {
    if (sending) return t.builder.sending;
    return (payOnlineChosen() ? t.checkout.submitPay : t.checkout.submit) + ' — ' + money(cartTotal());
  }

  // Маска номера +7 7XX XXX XX XX
  function phoneDigits(value) {
    var d = String(value).replace(/\D/g, '');
    if (/^\s*\+\s*7/.test(value)) d = d.slice(1);
    // Цифр больше 10: спереди 8 (междугородний префикс) или лишняя 7 (код страны) перед номером 7[0–7]…;
    // иначе это лишняя цифра в конце — её отбрасываем (раньше «съедалась» первая цифра номера)
    while (d.length > 10 && (d[0] === '8' || (d[0] === '7' && /^7[0-7]/.test(d.slice(1))))) d = d.slice(1);
    return d.slice(0, 10);
  }
  function formatPhone(d) {
    if (!d) return '';
    var out = '+7 ' + d.slice(0, 3);
    if (d.length > 3) out += ' ' + d.slice(3, 6);
    if (d.length > 6) out += ' ' + d.slice(6, 8);
    if (d.length > 8) out += ' ' + d.slice(8, 10);
    return out;
  }

  function validate(fields) {
    fields = fields || ['engraving', 'name', 'phone', 'city', 'consent'];
    fields.forEach(function (f) { delete errors[f]; });
    if (fields.indexOf('engraving') > -1 && !ENGRAVING_OK.test(state.engraving)) errors.engraving = 'engraving';
    if (fields.indexOf('name') > -1 && !nameInput.value.trim()) errors.name = 'name';
    if (fields.indexOf('phone') > -1) {
      var d = phoneDigits(phoneInput.value);
      if (!d) errors.phone = 'phoneEmpty'; else if (!/^7\d{9}$/.test(d)) errors.phone = 'phoneInvalid';
    }
    if (fields.indexOf('city') > -1 && !citySelect.value) errors.city = 'city';
    if (fields.indexOf('consent') > -1 && !consentInput.checked) errors.consent = 'consent';
    refreshMessages();
    return Object.keys(errors).length === 0;
  }

  function refreshMessages() {
    [['engraving', engravingInput], ['name', nameInput], ['phone', phoneInput], ['city', citySelect], ['consent', consentInput]].forEach(function (p) {
      var key = errors[p[0]], box = $('err-' + p[0]);
      if (key) { box.textContent = t.builder.errors[key]; box.hidden = false; p[1].setAttribute('aria-invalid', 'true'); }
      else { box.hidden = true; box.textContent = ''; p[1].removeAttribute('aria-invalid'); }
    });
    if (summary && !summary.hidden) summary.textContent = t.builder.errors.summary;
    if (submitBtn) submitBtn.textContent = submitLabel();
    if (coSubmit) coSubmit.textContent = checkoutLabel();
    if (lastOrder) {
      var msg = orderMessage(lastOrder);
      document.querySelectorAll('.js-order-wa').forEach(function (a) { a.href = waLink(msg); });
      $('result-order').textContent = lastOrder.id ? t.builder.orderLabel + ' ' + lastOrder.id : '';
      // Что заказано — по строке на позицию и итог
      var sm = $('result-summary');
      if (sm) {
        sm.textContent = '';
        orderItems(lastOrder).forEach(function (it) { sm.appendChild(el('span', 'result-line', itemLine(it) + ' — ' + money(CFG.price * it.qty))); });
        sm.appendChild(el('strong', 'result-line result-sum', t.cart.subtotal + ': ' + money(lastOrder.sum)));
      }
      var paid = $('result-paid'), payBtn = $('result-pay');
      if (paid) { var pm = lastOrder.paid ? t.checkout.paid : payMsg; paid.hidden = !pm; paid.textContent = pm || ''; }
      var rt = okBox && okBox.querySelector('.result-text');
      if (rt) rt.textContent = lastOrder.pay === 'online' ? (lastOrder.paid ? t.checkout.okPaid : t.checkout.okUnpaid) : t.builder.successText;
      if (payBtn) { payBtn.hidden = !(lastOrder.pay === 'online' && !lastOrder.paid && lastOrder.id && payProvider()); payBtn.textContent = t.checkout.payNow + ' — ' + money(lastOrder.sum); }
    }
  }

  // Позиции заказа (старые сохранённые заказы — одна позиция в полях model/color/…)
  function orderItems(o) {
    return o.items && o.items.length ? o.items : [{ model: o.model, color: o.color, engraving: o.engraving, font: o.font, qty: o.qty || 1 }];
  }
  // «Классика · Қара · «Айгерім» (Классикалық) × 2»
  function itemLine(it) {
    var parts = [modelName(it.model) || 'Ürker Executive', colorById(it.color)[lang]];
    parts.push(it.engraving ? '«' + it.engraving + '» (' + fontById(it.font)[lang] + ')' : (t.builder.summaryNoEngraving || t.builder.noEngraving));
    return parts.join(' · ') + ' × ' + it.qty;
  }

  function orderMessage(o) {
    var cityLabel = o.cityIndex > 0 ? t.cities[o.cityIndex - 1] : o.city;
    var lines = orderItems(o).map(function (it, i) { return (i + 1) + ') ' + itemLine(it) + ' — ' + money(CFG.price * it.qty); });
    return t.checkout.waHead.replace('{order}', o.id ? t.builder.orderLabel + ' ' + o.id : t.builder.noId) + '\n' +
      lines.join('\n') + '\n' +
      t.checkout.waTail
        .replace('{sum}', money(o.sum))
        .replace('{name}', o.name)
        .replace('{city}', cityLabel)
        .replace('{address}', o.address ? ', ' + o.address : '')
        .replace('{pay}', o.pay === 'online' ? (o.paid ? t.checkout.waPaid : t.checkout.waPayOnline) : t.checkout.waPayKaspi);
  }

  function scriptUrl() {
    var test = params.get('testScript');
    if (isLocal && test && test.charAt(0) === '/') return test;
    // На своём компьютере (localhost) в настоящую Таблицу не пишем: проверка — через ?testScript=… или ?live=1
    if (isLocal && !params.has('live')) return '/__mock-script?mode=ok';
    return CFG.appsScriptUrl;
  }

  function openWhatsApp() {
    var msg = orderMessage(lastOrder);
    // Небольшая пауза, чтобы человек увидел «Спасибо», затем открываем WhatsApp
    setTimeout(function () { location.href = waLink(msg); }, 700);
  }

  if (form) {
    engravingInput = $('f-engraving'); nameInput = $('f-name'); phoneInput = $('f-phone'); citySelect = $('f-city');
    consentInput = $('f-consent'); honeypot = $('f-website'); submitBtn = $('f-submit');
    summary = $('form-summary'); okBox = $('result-ok'); failBox = $('result-fail');
    coSubmit = $('co-submit'); addressInput = $('f-address');
    engravingInput.value = state.engraving;

    engravingInput.addEventListener('input', function () {
      var chars = Array.from(engravingInput.value);
      if (chars.length > MAX_LEN) { engravingInput.value = chars.slice(0, MAX_LEN).join(''); }
      state.engraving = engravingInput.value;
      validate(['engraving']);
      updatePreview();
    });
    // Ушли из поля — лишние пробелы убираем
    engravingInput.addEventListener('blur', function () {
      var v = engravingInput.value.replace(/\s+/g, ' ').trim();
      if (v !== engravingInput.value) { engravingInput.value = v; engravingInput.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    $('qty-minus').addEventListener('click', function () { if (state.qty > 1) { state.qty -= 1; updatePreview(); } });
    $('qty-plus').addEventListener('click', function () { if (state.qty < MAX_QTY) { state.qty += 1; updatePreview(); } });

    phoneInput.addEventListener('input', function () {
      // Сохраняем позицию курсора: считаем, сколько цифр было до него
      var pos = phoneInput.selectionStart || 0;
      var digitsBefore = phoneInput.value.slice(0, pos).replace(/\D/g, '').length;
      var formatted = formatPhone(phoneDigits(phoneInput.value));
      phoneInput.value = formatted;
      var p = 0, seen = 0;
      while (p < formatted.length && seen < digitsBefore) { if (/\d/.test(formatted[p])) seen++; p++; }
      try { phoneInput.setSelectionRange(p, p); } catch (err) { /* ничего */ }
      if (errors.phone) validate(['phone']);
    });
    phoneInput.addEventListener('focus', function () { if (!phoneInput.value) phoneInput.value = '+7 '; });
    phoneInput.addEventListener('blur', function () { if (phoneInput.value.trim() === '+7') phoneInput.value = ''; });
    nameInput.addEventListener('input', function () { saveContacts(); if (errors.name) validate(['name']); });
    citySelect.addEventListener('change', function () { saveContacts(); if (errors.city) validate(['city']); });
    phoneInput.addEventListener('input', saveContacts); // после форматирования номера (тот обработчик добавлен раньше)
    consentInput.addEventListener('change', function () { if (errors.consent) validate(['consent']); });

    // Конструктор → «В корзину»
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!validate(['engraving'])) {
        engravingInput.focus({ preventScroll: true });
        engravingInput.scrollIntoView({ block: 'center', behavior: smoothOrAuto() });
        return;
      }
      var item = { product: 'executive', model: state.model, color: state.color, engraving: state.engraving.replace(/\s+/g, ' ').trim(), font: state.font, qty: state.qty };
      if (!addToCart(item)) { openCart('cart'); return; } // корзина заполнена
      flyToCart(function () {
        // конструктор готов к следующему ежедневнику
        state.engraving = ''; engravingInput.value = ''; state.qty = 1; updatePreview();
        openCart('cart');
      });
    });
  }

  /* ---------- Корзина: хранится в браузере (localStorage), общая для / и /ru/ ---------- */
  var CART_KEY = 'urker-cart', MAX_CART = 20;
  var cart = loadCart();
  function loadCart() {
    try {
      var c = JSON.parse(localStorage.getItem(CART_KEY) || 'null');
      if (c && Array.isArray(c.items)) return c.items.filter(validItem);
    } catch (e) { /* ничего */ }
    return [];
  }
  function validItem(it) {
    return !!it && colorById(it.color).id === it.color && (!MODELS.length || MODELS.some(function (m) { return m.id === it.model; })) &&
      it.qty >= 1 && it.qty <= MAX_QTY && ENGRAVING_OK.test(it.engraving || '');
  }
  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify({ v: 1, items: cart, at: Date.now() })); } catch (e) { /* Instagram может запрещать */ }
    renderCartBadge();
  }
  function cartCount() { return cart.reduce(function (s, it) { return s + it.qty; }, 0); }
  function cartTotal() { return CFG.price * cartCount(); }
  function sameItem(a, b) {
    return a.model === b.model && a.color === b.color && (a.engraving || '') === (b.engraving || '') && (!a.engraving || a.font === b.font);
  }
  function addToCart(item) {
    var room = MAX_CART - cartCount();
    if (room <= 0) return false;
    item.qty = Math.min(item.qty, room);
    var same = cart.filter(function (x) { return sameItem(x, item); })[0];
    if (same) same.qty = Math.min(MAX_QTY, same.qty + item.qty); else cart.push(item);
    saveCart();
    return true;
  }
  function renderCartBadge() {
    if (!t.cart) return;
    var n = cartCount(), b = $('cart-count'), btn = $('cart-open');
    if (b) { b.textContent = n; b.hidden = n === 0; }
    if (btn) btn.setAttribute('aria-label', t.cart.open + (n ? ' (' + n + ')' : ''));
    // Нижняя панель на телефоне: есть покупки — ведёт в корзину
    var bb = document.querySelector('.buybar-order');
    if (bb) {
      var label = bb.querySelector('span:first-child'), price = bb.querySelector('.buybar-price');
      if (label) label.textContent = n ? t.cart.title + ' · ' + n : t.hero.ctaShort;
      if (price) price.textContent = money(n ? cartTotal() : CFG.price);
    }
  }

  function renderCart() {
    var list = $('cart-items'); if (!list) return;
    list.textContent = '';
    cart.forEach(function (it, i) {
      var li = el('li', 'cart-item');
      var art = el('span', 'cart-art studio'); art.setAttribute('aria-hidden', 'true');
      art.innerHTML = ART.hero({ model: it.model, color: colorById(it.color).hex, text: it.engraving, font: fontById(it.font).css, lite: true });
      var info = el('div', 'cart-info');
      info.appendChild(el('p', 'cart-name', (modelName(it.model) || 'Ürker Executive') + ' · ' + colorById(it.color)[lang]));
      info.appendChild(el('p', 'cart-engr', it.engraving ? '«' + it.engraving + '» · ' + fontById(it.font)[lang] : (t.builder.summaryNoEngraving || t.builder.noEngraving)));
      var row = el('div', 'cart-row');
      var qty = el('div', 'qty qty-sm'); qty.setAttribute('role', 'group'); qty.setAttribute('aria-label', t.builder.qtyLabel);
      var minus = el('button', 'qty-btn', '−'); minus.type = 'button'; minus.setAttribute('aria-label', t.builder.qtyMinus);
      var val = el('output', null, String(it.qty));
      var plus = el('button', 'qty-btn', '+'); plus.type = 'button'; plus.setAttribute('aria-label', t.builder.qtyPlus);
      plus.disabled = it.qty >= MAX_QTY || cartCount() >= MAX_CART;
      minus.addEventListener('click', function () { setQty(i, it.qty - 1); });
      plus.addEventListener('click', function () { setQty(i, it.qty + 1); });
      qty.appendChild(minus); qty.appendChild(val); qty.appendChild(plus);
      row.appendChild(qty);
      row.appendChild(el('span', 'cart-price', money(CFG.price * it.qty)));
      info.appendChild(row);
      var acts = el('div', 'cart-acts');
      var edit = el('button', 'link-btn', t.cart.edit); edit.type = 'button';
      edit.addEventListener('click', function () { editItem(i); });
      var rm = el('button', 'link-btn', t.cart.remove); rm.type = 'button';
      rm.addEventListener('click', function () { removeItem(i); });
      acts.appendChild(edit); acts.appendChild(rm); info.appendChild(acts);
      li.appendChild(art); li.appendChild(info); list.appendChild(li);
    });
    var empty = cart.length === 0;
    $('cart-empty').hidden = !empty; $('cart-foot').hidden = empty; list.hidden = empty;
    $('cart-total').textContent = money(cartTotal());
    $('cart-note').textContent = cartCount() >= MAX_CART ? t.cart.full : readyLine();
  }
  function setQty(i, q) {
    if (!cart[i]) return;
    if (q < 1) { removeItem(i); return; }
    var max = Math.min(MAX_QTY, cart[i].qty + (MAX_CART - cartCount()));
    cart[i].qty = Math.min(q, max);
    saveCart(); renderCart(); refreshMessages();
    var btns = document.querySelectorAll('#cart-items .cart-item')[i]; if (btns) { var b = btns.querySelector(q > 1 ? '.qty-btn:last-child' : '.qty-btn'); if (b && !b.disabled) b.focus(); }
  }
  function removeItem(i) {
    cart.splice(i, 1); saveCart(); renderCart(); refreshMessages();
    var next = document.querySelector('#cart-items .link-btn') || $('cart-shop'); if (next) next.focus();
  }
  // «Изменить»: позиция возвращается в конструктор
  function editItem(i) {
    var it = cart[i]; if (!it) return;
    cart.splice(i, 1); saveCart();
    state.model = it.model; state.color = it.color; state.engraving = it.engraving || ''; state.font = it.font; state.qty = it.qty;
    engravingInput.value = state.engraving;
    renderBuilder();
    closeCart();
    $('order').scrollIntoView({ behavior: smoothOrAuto() });
    engravingInput.focus({ preventScroll: true });
  }

  // Ежедневник «улетает» в корзину
  function flyToCart(done, fromEl) {
    var from = fromEl || $('preview'), to = $('cart-open');
    if (!from || !to || !from.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) { done(); return; }
    var a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
    if (!a.width || !b.width) { done(); return; }
    var ghost = from.cloneNode(true); ghost.removeAttribute('id'); ghost.removeAttribute('role'); ghost.className = 'preview fly-ghost'; ghost.setAttribute('aria-hidden', 'true');
    ghost.style.cssText = 'position:fixed;left:' + a.left + 'px;top:' + a.top + 'px;width:' + a.width + 'px;height:' + a.height + 'px;max-width:none;z-index:60;pointer-events:none;margin:0';
    document.body.appendChild(ghost);
    var dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    var anim = ghost.animate([
      { transform: 'none', opacity: 1 },
      { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.06)', opacity: .35 },
    ], { duration: 620, easing: 'cubic-bezier(.55,0,.2,1)' });
    var finished = false;
    var end = function () { if (finished) return; finished = true; ghost.remove(); to.classList.remove('bump'); void to.offsetWidth; to.classList.add('bump'); done(); };
    anim.onfinish = end; setTimeout(end, 900);
  }

  // Короткое сообщение внизу экрана (и для экранного диктора): «Добавлено в корзину · Открыть»
  var toastTimer = 0;
  function toast(msg) {
    var box = $('toast'); if (!box) return;
    box.querySelector('.toast-text').textContent = msg;
    box.hidden = false; box.classList.remove('is-out'); void box.offsetWidth; box.classList.add('is-in');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.classList.remove('is-in'); box.classList.add('is-out'); setTimeout(function () { box.hidden = true; }, 300); }, 3800);
  }
  function bagIcon() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 8.5h13l-1.1 11.2a1 1 0 0 1-1 .8H7.6a1 1 0 0 1-1-.8L5.5 8.5Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M9 8.5V7a3 3 0 0 1 6 0v1.5M12 12v5M9.5 14.5h5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
  }

  /* ---------- Карточка товара ---------- */
  var product = { model: '', color: '' };
  function openProduct(modelId, colorId) {
    var dlg = $('product'); if (!dlg || !dlg.showModal) { $('order').scrollIntoView(); return; }
    product.model = modelId; product.color = colorId || C.colors[0].id;
    renderProduct(true);
    if (!dlg.open) dlg.showModal();
    var g = $('product-gallery'); if (g) g.scrollLeft = 0;
  }
  function renderProduct(full) {
    var txt = (t.models.items || []).filter(function (x) { return x.id === product.model; })[0]; if (!txt) return;
    var c = colorById(product.color);
    $('product-title').textContent = txt.name;
    $('product-price').textContent = money(CFG.price);
    $('product-head-price').textContent = txt.name + ' · ' + money(CFG.price);
    $('product-color-name').textContent = c[lang];
    $('product-text').textContent = txt.text;
    // Галерея: обложка выбранной модели и цвета + общие виды (раскрыт со светящимся знаком, зарядка, гравировка)
    var g = $('product-gallery'), dots = $('product-dots');
    var slides = [['cover', ART.hero({ model: product.model, color: c.hex, title: txt.name + ', ' + c[lang] })], ['openLed', artFor('openLed')], ['charging', artFor('charging')], ['engraving', artFor('engraving')]];
    if (full || !g.children.length) {
      g.textContent = ''; dots.textContent = '';
      slides.forEach(function (sl, i) {
        var fig = el('figure', 'product-slide' + (i === 0 ? ' studio' : ''));
        fig.innerHTML = sl[1];
        fig.appendChild(el('figcaption', null, (t.product.slides || [])[i] || ''));
        g.appendChild(fig);
        dots.appendChild(el('span', i === 0 ? 'on' : ''));
      });
    } else {
      g.children[0].innerHTML = slides[0][1];
      g.children[0].appendChild(el('figcaption', null, (t.product.slides || [])[0] || ''));
    }
    // Цвета
    var box = $('product-colors'); box.textContent = '';
    C.colors.forEach(function (col) {
      var b = el('button', 'product-swatch'); b.type = 'button'; b.setAttribute('aria-label', col[lang]); b.title = col[lang];
      b.setAttribute('aria-pressed', col.id === product.color ? 'true' : 'false');
      var dot = el('span'); dot.style.background = col.hex; b.appendChild(dot);
      b.addEventListener('click', function () { product.color = col.id; renderProduct(false); var gg = $('product-gallery'); gg.scrollTo({ left: 0, behavior: smoothOrAuto() }); });
      box.appendChild(b);
    });
    // Общие для всех моделей возможности и условия
    var f = $('product-features'); f.textContent = '';
    (t.features.items || []).forEach(function (it) { var li = el('li'); li.appendChild(el('strong', null, it.title)); li.appendChild(el('span', null, it.text)); f.appendChild(li); });
    var facts = $('product-facts'); facts.textContent = '';
    [readyLine(), t.builder.payNote].forEach(function (s) { if (s && !hasGap(s)) facts.appendChild(el('li', null, s)); });
    var inCart = cart.some(function (x) { return x.model === product.model && x.color === product.color && !x.engraving; });
    var add = $('product-add');
    add.textContent = inCart ? t.product.inCart : t.builder.addToCart + ' — ' + money(CFG.price);
    add.classList.toggle('is-in-cart', inCart);
  }
  (function productEvents() {
    var dlg = $('product'); if (!dlg) return;
    $('product-close').addEventListener('click', function () { dlg.close(); });
    var noteTimer = 0;
    function note(msg) { var n = $('product-note'); n.textContent = msg; clearTimeout(noteTimer); noteTimer = setTimeout(function () { n.textContent = ''; }, 2600); }
    $('product-share').addEventListener('click', function () {
      var url = location.origin + location.pathname + '?p=' + product.model + '&c=' + product.color;
      var title = 'Ürker · ' + $('product-title').textContent + ', ' + colorById(product.color)[lang];
      if (navigator.share) { navigator.share({ title: title, text: title + ' — ' + money(CFG.price), url: url }).catch(function () { /* закрыли окно */ }); return; }
      var done = function () { note(t.product.copied); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, function () { note(url); });
      else note(url);
    });
    // Пришли по ссылке на товар — сразу открываем его карточку (после того как страница собралась)
    setTimeout(function () {
      var p = params.get('p'), c = params.get('c');
      if (!p || !MODELS.some(function (m) { return m.id === p; })) return;
      if (!c || colorById(c).id !== c) c = C.colors[0].id;
      try { history.replaceState(history.state, '', location.pathname + location.search.replace(/([?&])(p|c)=[^&]*/g, '$1').replace(/[?&]+$/, '').replace(/\?&+/, '?') + location.hash); } catch (e) { /* ничего */ }
      var sec = $('models'); if (sec) sec.scrollIntoView();
      openProduct(p, c);
    }, 0);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    $('product-add').addEventListener('click', function () {
      var btn = $('product-add');
      if (btn.classList.contains('is-in-cart')) { dlg.close(); openCart('cart'); return; }
      if (!addToCart({ product: 'executive', model: product.model, color: product.color, engraving: '', font: C.engravingFonts[0].id, qty: 1 })) { dlg.close(); openCart('cart'); return; }
      var to = $('cart-open'); if (to) { to.classList.remove('bump'); void to.offsetWidth; to.classList.add('bump'); }
      toast(t.cart.added + ': ' + $('product-title').textContent + ', ' + colorById(product.color)[lang]);
      renderProduct(false);
    });
    $('product-engrave').addEventListener('click', function () {
      ['model', 'color'].forEach(function (name) {
        var input = document.querySelector('input[name="' + name + '"][value="' + (name === 'model' ? product.model : product.color) + '"]');
        if (input) { input.checked = true; input.dispatchEvent(new Event('change', { bubbles: true })); }
      });
      dlg.close();
      $('order').scrollIntoView({ behavior: smoothOrAuto() });
      if (engravingInput) engravingInput.focus({ preventScroll: true });
    });
    // точки под галереей
    var g = $('product-gallery'), tick = false;
    g.addEventListener('scroll', function () {
      if (tick) return; tick = true;
      requestAnimationFrame(function () {
        tick = false;
        var i = Math.round(g.scrollLeft / Math.max(1, g.clientWidth));
        Array.prototype.forEach.call($('product-dots').children, function (d, k) { d.classList.toggle('on', k === i); });
      });
    }, { passive: true });
    // стрелки на клавиатуре листают галерею
    g.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      g.scrollBy({ left: (e.key === 'ArrowRight' ? 1 : -1) * g.clientWidth, behavior: smoothOrAuto() });
    });
  })();

  /* ---------- Панель: корзина → оформление → результат ---------- */
  function showView(v) {
    ['cart', 'checkout', 'result'].forEach(function (k) { var n = $('view-' + k); if (n) n.hidden = k !== v; });
    $('cart-title').textContent = v === 'checkout' ? t.checkout.title : v === 'result' ? t.checkout.resultTitle : t.cart.title;
    $('cart-back').classList.toggle('is-off', v !== 'checkout');
    if (v === 'cart') renderCart();
    if (v === 'checkout') {
      renderCheckout();
      // «Назад» на телефоне из оформления возвращает в корзину
      if (cartDlg && cartDlg.open && window.history && history.pushState && !(history.state && history.state.view === 'checkout')) history.pushState({ dlg: 'cart', view: 'checkout' }, '');
    }
    if (v === 'result' && lastOrder) { okBox.hidden = false; failBox.hidden = true; refreshMessages(); }
    var inner = cartDlg && cartDlg.querySelector('.drawer-inner'); if (inner) inner.scrollTop = 0;
  }
  function openCart(v) {
    if (!cartDlg) return;
    showView(v || 'cart');
    if (!cartDlg.open) { if (cartDlg.showModal) cartDlg.showModal(); else cartDlg.setAttribute('open', ''); }
  }
  function closeCart() {
    if (!cartDlg || !cartDlg.open) return;
    if (cartDlg.close) cartDlg.close(); else cartDlg.removeAttribute('open');
  }

  /* ---------- Оформление ---------- */
  function renderCheckout() {
    var box = $('co-summary'); if (!box) return;
    box.textContent = '';
    cart.forEach(function (it) {
      var row = el('div', 'co-line');
      row.appendChild(el('span', null, itemLine(it)));
      row.appendChild(el('span', 'co-price', money(CFG.price * it.qty)));
      box.appendChild(row);
    });
    var tot = el('div', 'co-line co-total'); tot.appendChild(el('span', null, t.cart.subtotal)); tot.appendChild(el('strong', null, money(cartTotal()))); box.appendChild(tot);
    renderPayOptions();
    refreshMessages();
  }

  // Оплата: '' — Kaspi после подтверждения (без договора); 'cloudpayments' — окно оплаты провайдера (нужны ключи в config.js)
  function payProvider() {
    if (isLocal && params.has('testPay')) return 'test';
    var p = CFG.payment || {};
    return p.provider === 'cloudpayments' && p.publicId ? 'cloudpayments' : '';
  }
  var payChoice = '';
  function payOnlineChosen() { return !!payProvider() && payChoice === 'online'; }
  function renderPayOptions() {
    var box = $('pay-options'); if (!box) return;
    box.textContent = '';
    var opts = [['kaspi', t.checkout.payKaspi, t.checkout.payKaspiNote]];
    if (payProvider()) { opts.unshift(['online', t.checkout.payOnline, t.checkout.payOnlineNote]); if (!payChoice) payChoice = 'online'; }
    else payChoice = 'kaspi';
    opts.forEach(function (o) {
      var label = el('label', 'pay-opt');
      var input = document.createElement('input'); input.type = 'radio'; input.name = 'pay'; input.value = o[0]; input.checked = payChoice === o[0];
      input.addEventListener('change', function () { payChoice = o[0]; refreshMessages(); payNote(); });
      var txt = el('span', 'pay-opt-text'); txt.appendChild(el('strong', null, o[1])); txt.appendChild(el('span', null, o[2]));
      label.appendChild(input); label.appendChild(txt); box.appendChild(label);
    });
    payNote();
  }
  function payNote() { var n = $('co-note'); if (n) n.textContent = payOnlineChosen() ? t.checkout.payOnlineFoot : t.builder.payNote; }

  function post(payload, ms) {
    var url = scriptUrl();
    if (!url) return Promise.reject(new Error('appsScriptUrl не указан в config.js'));
    var controller = 'AbortController' in window ? new AbortController() : null;
    var timer = setTimeout(function () { if (controller) controller.abort(); }, ms || 15000);
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload), signal: controller ? controller.signal : undefined })
      .then(function (r) { clearTimeout(timer); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); },
            function (err) { clearTimeout(timer); throw err; });
  }

  if (checkoutForm) checkoutForm.addEventListener('submit', function (e) {
    e.preventDefault();
    if (sending) return;
    if (!cart.length) { showView('cart'); return; }
    if (!validate(['name', 'phone', 'city', 'consent'])) {
      summary.hidden = false; summary.textContent = t.builder.errors.summary;
      var bad = errors.name ? nameInput : errors.phone ? phoneInput : errors.city ? citySelect : consentInput;
      bad.focus({ preventScroll: true });
      bad.scrollIntoView({ block: 'center', behavior: smoothOrAuto() });
      return;
    }
    summary.hidden = true;
    var items = cart.map(function (it) { return { product: it.product || 'executive', model: it.model, color: it.color, engraving: (it.engraving || '').trim(), font: it.font, qty: it.qty }; });
    lastOrder = {
      id: '', items: items, sum: cartTotal(), name: nameInput.value.trim().slice(0, 80), city: citySelect.value, cityIndex: citySelect.selectedIndex,
      phone: phoneInput.value, address: addressInput.value.replace(/\s+/g, ' ').trim().slice(0, 200), pay: payOnlineChosen() ? 'online' : 'kaspi', paid: false,
    };
    payMsg = '';
    if (honeypot.value) { orderPlaced(); return; } // бот — ничего не отправляем

    var payload = {
      kind: 'order', v: 2, name: lastOrder.name, phone: '+7' + phoneDigits(phoneInput.value), city: lastOrder.city, address: lastOrder.address,
      items: items.map(function (it) { return { product: it.product, model: it.model, colorId: it.color, engraving: it.engraving, font: it.engraving ? fontById(it.font).ru : '', qty: it.qty }; }),
      sum: lastOrder.sum, pay: lastOrder.pay, lang: lang, source: source, website: honeypot.value,
    };
    sending = true; coSubmit.disabled = true; refreshMessages();
    // сервер занят (очередь заказов) — одна повторная попытка через 2 с
    var send = function () { return post(payload, 15000); };
    send().then(function (data) {
      if (data && data.ok !== true && data.error === 'busy') return new Promise(function (r) { setTimeout(r, 2000); }).then(send);
      return data;
    }).then(function (data) {
      if (!data || data.ok !== true) throw new Error((data && data.error) || 'bad response');
      lastOrder.id = data.id || '';
      if (data.sum) lastOrder.sum = data.sum; // сумма — как посчитал сервер
      orderPlaced();
    }).catch(function (err) {
      if (window.console) console.warn('Заказ не записан в таблицу:', err);
      showFail();
    }).then(function () { sending = false; coSubmit.disabled = false; refreshMessages(); });
  });

  // Заказ принят: корзина пустеет; онлайн — сразу окно оплаты, иначе — WhatsApp для подтверждения
  function orderPlaced() {
    cart = []; saveCart();
    rememberOrder(lastOrder);
    if (lastOrder.pay === 'online' && lastOrder.id) { showOk(false); startPayment(); }
    else showOk(true);
  }

  // Заказ помним в этой вкладке: вернулись из WhatsApp или окна оплаты — видно «Спасибо», а не пустую форму
  var DONE_KEY = 'urker-done', DONE_TTL = 6 * 3600 * 1000;
  function remember() { try { sessionStorage.setItem(DONE_KEY, JSON.stringify({ o: lastOrder, at: Date.now() })); } catch (e) { /* ничего */ } }
  function showOk(openWa) {
    openCart('result');
    okBox.hidden = false; failBox.hidden = true;
    remember(); refreshMessages(); renderOrderDone();
    okBox.focus();
    if (openWa) openWhatsApp();
  }
  function showFail() {
    openCart('result');
    okBox.hidden = true; failBox.hidden = false;
    refreshMessages(); failBox.focus(); openWhatsApp();
  }
  function renderOrderDone() {
    var b = $('order-done'); if (!b || !t.cart) return;
    var on = !!(lastOrder && lastOrder.id);
    b.hidden = !on;
    if (on) $('order-done-text').textContent = t.cart.doneText.replace('{id}', lastOrder.id);
  }

  /* ---------- Оплата в окне провайдера (данные карты сайт не видит) ---------- */
  var payMsg = '';
  var cpLoading = null;
  function loadCloudPayments() {
    if (window.cp && window.cp.CloudPayments) return Promise.resolve();
    if (cpLoading) return cpLoading;
    cpLoading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://widget.cloudpayments.ru/bundles/cloudpayments.js';
      s.onload = resolve; s.onerror = function () { cpLoading = null; reject(new Error('widget')); };
      document.head.appendChild(s);
    });
    return cpLoading;
  }
  function payWidget(o) {
    var prov = payProvider();
    // localhost: ?testPay=ok | cancel | fail — без настоящего окна оплаты
    if (prov === 'test') return new Promise(function (r) { setTimeout(function () { r(params.get('testPay') || 'ok'); }, 300); }).then(function (m) { return m === 'ok' ? 'success' : m; });
    return loadCloudPayments().then(function () {
      var w = new window.cp.CloudPayments();
      return w.start({
        publicTerminalId: CFG.payment.publicId, paymentSchema: 'Single', amount: o.sum, currency: 'KZT',
        externalId: o.id, description: 'Ürker · ' + t.builder.orderLabel + ' ' + o.id, culture: 'ru-RU', skin: 'modern',
        userInfo: { phone: '+7' + phoneDigits(o.phone) },
      });
    }).then(function (r) {
      if (r && r.status === 'success') return 'success';
      if (r && (r.type === 'cancel' || r.status === 'cancel')) return 'cancel';
      return 'fail';
    });
  }
  function startPayment() {
    var o = lastOrder; if (!o || !o.id || o.paid) return;
    var btn = $('result-pay'); if (btn) btn.disabled = true;
    payMsg = '';
    payWidget(o).then(function (res) {
      if (res === 'success') {
        // Оплату подтверждает сервер (запрос к провайдеру по номеру заказа), а не браузер
        return post({ kind: 'paid', id: o.id, phone: '+7' + phoneDigits(o.phone) }, 20000).then(function (d) {
          if (d && d.ok && d.paid) { o.paid = true; remember(); }
          else payMsg = t.checkout.payCheckLater;
        }, function () { payMsg = t.checkout.payCheckLater; });
      }
      if (res === 'fail') payMsg = t.checkout.payFailed;
      if (res === 'cancel') payMsg = t.checkout.payCancelled;
    }).catch(function () { payMsg = t.checkout.payFailed; }).then(function () {
      if (btn) btn.disabled = false;
      refreshMessages();
    });
  }

  if (cartDlg) {
    $('cart-open').addEventListener('click', function () { openCart(lastOrder && lastOrder.id && !cart.length ? 'result' : 'cart'); });
    $('cart-close').addEventListener('click', closeCart);
    $('cart-back').addEventListener('click', function () { if (history.state && history.state.view === 'checkout') history.back(); else showView('cart'); });
    cartDlg.addEventListener('click', function (e) { if (e.target === cartDlg) closeCart(); }); // нажатие мимо панели
    $('cart-checkout').addEventListener('click', function () {
      showView('checkout');
      var first = !nameInput.value ? nameInput : !phoneDigits(phoneInput.value) ? phoneInput : coSubmit;
      first.focus({ preventScroll: true });
    });
    var toBuilder = function () { closeCart(); $('order').scrollIntoView({ behavior: smoothOrAuto() }); };
    $('cart-more').addEventListener('click', toBuilder);
    $('cart-shop').addEventListener('click', toBuilder);
    var payBtn = $('result-pay'); if (payBtn) payBtn.addEventListener('click', startPayment);
    var tOpen = $('toast-open'); if (tOpen) tOpen.addEventListener('click', function () { $('toast').hidden = true; openCart('cart'); });
    var doneOpen = $('order-done-open'); if (doneOpen) doneOpen.addEventListener('click', function () { openCart('result'); });
    // В другой вкладке изменили корзину
    window.addEventListener('storage', function (e) {
      if (e.key !== CART_KEY) return;
      cart = loadCart(); renderCartBadge();
      if (cartDlg.open && !$('view-cart').hidden) renderCart();
    });
    var bb = document.querySelector('.buybar-order');
    if (bb) bb.addEventListener('click', function (e) { if (cartCount()) { e.preventDefault(); openCart('cart'); } });
  }

  if (form) {
    try {
      var done = JSON.parse(sessionStorage.getItem(DONE_KEY) || 'null');
      if (done && done.o && Date.now() - done.at < DONE_TTL) lastOrder = done.o;
      else if (done) sessionStorage.removeItem(DONE_KEY);
    } catch (e) { /* ничего */ }
    var again = $('result-new');
    if (again) again.addEventListener('click', function () {
      try { sessionStorage.removeItem(DONE_KEY); } catch (e) { /* ничего */ }
      lastOrder = null; payMsg = ''; renderOrderDone();
      closeCart();
      $('order').scrollIntoView({ behavior: smoothOrAuto() });
      engravingInput.focus({ preventScroll: true });
    });
  }

  /* ---------- Кнопка «Назад» (телефон, браузер) закрывает панели, а не уводит со страницы ---------- */
  (function dialogHistory() {
    if (!window.history || !history.pushState) return;
    var fromPop = false;
    Array.prototype.forEach.call(document.querySelectorAll('dialog[id]'), function (d) {
      new MutationObserver(function () {
        if (d.open && !(history.state && history.state.dlg === d.id)) history.pushState({ dlg: d.id }, '');
      }).observe(d, { attributes: true, attributeFilter: ['open'] });
      d.addEventListener('close', function () {
        var st = history.state;
        if (!fromPop && st && st.dlg === d.id) history.go(st.view ? -2 : -1);
      });
    });
    window.addEventListener('popstate', function () {
      var st = history.state || {};
      // из оформления — обратно в корзину
      if (cartDlg && cartDlg.open && st.dlg === 'cart' && !st.view && !$('view-checkout').hidden) { showView('cart'); return; }
      fromPop = true;
      Array.prototype.forEach.call(document.querySelectorAll('dialog[open]'), function (d) { d.close(); });
      fromPop = false;
    });
  })();

  /* ---------- «Мои заказы»: номера заказов в этом браузере (для проверки статуса в одно нажатие) ---------- */
  var MY_KEY = 'urker-orders';
  function myOrders() { try { var a = JSON.parse(localStorage.getItem(MY_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function localDate() { var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); } // дата по часам покупателя, не UTC
  function rememberOrder(o) {
    if (!o || !o.id) return;
    var list = myOrders().filter(function (x) { return x.id !== o.id; });
    list.unshift({ id: o.id, phone: o.phone, sum: o.sum, count: orderItems(o).reduce(function (s, it) { return s + it.qty; }, 0), date: localDate() });
    try { localStorage.setItem(MY_KEY, JSON.stringify(list.slice(0, 20))); } catch (e) { /* ничего */ }
  }

  /* ---------- Статус заказа: номер + телефон ---------- */
  (function statusCheck() {
    var dlg = $('status'), openBtn = $('status-open'), f = $('status-form');
    if (!dlg || !openBtn || !f || !dlg.showModal) { if (openBtn) openBtn.hidden = true; return; }
    var sid = $('s-id'), sp = $('s-phone'), out = $('status-result'), btn = $('s-submit');
    function renderMine() {
      var box = $('my-orders'), list = $('my-orders-list'), mine = myOrders();
      box.hidden = !mine.length; list.textContent = '';
      mine.forEach(function (o) {
        var li = el('li'), b = el('button', 'my-order'); b.type = 'button';
        b.appendChild(el('strong', null, o.id));
        b.appendChild(el('span', null, [o.date ? o.date.split('-').reverse().join('.') : '', o.count ? o.count + ' ' + t.status.pcs : '', o.sum ? money(o.sum) : ''].filter(Boolean).join(' · ')));
        b.addEventListener('click', function () { sid.value = o.id; sp.value = o.phone || ''; f.requestSubmit ? f.requestSubmit() : f.dispatchEvent(new Event('submit', { cancelable: true })); });
        li.appendChild(b); list.appendChild(li);
      });
    }
    $('my-orders-clear').addEventListener('click', function () { try { localStorage.removeItem(MY_KEY); } catch (e) { /* ничего */ } renderMine(); sid.focus(); });
    openBtn.addEventListener('click', function () {
      out.textContent = '';
      renderMine();
      var mine = myOrders()[0];
      if (!sid.value) { if (lastOrder && lastOrder.id) { sid.value = lastOrder.id; sp.value = lastOrder.phone || ''; } else if (mine) { sid.value = mine.id; sp.value = mine.phone || ''; } }
      dlg.showModal();
    });
    $('status-close').addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    sp.addEventListener('focus', function () { if (!sp.value) sp.value = '+7 '; });
    sp.addEventListener('input', function () { sp.value = formatPhone(phoneDigits(sp.value)); });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var id = sid.value.trim().toUpperCase().replace(/\s+/g, '');
      if (/^\d+$/.test(id)) id = 'UR-' + ('0000' + id).slice(-4);
      var d = phoneDigits(sp.value);
      if (!/^UR-\d{4,}$/.test(id) || !/^7\d{9}$/.test(d)) { out.textContent = t.status.invalid; return; }
      out.textContent = t.builder.sending; btn.disabled = true;
      post({ kind: 'status', id: id, phone: '+7' + d }, 15000).then(function (r) {
        if (!r || !r.ok) { out.textContent = t.status.notFound; return; }
        out.textContent = '';
        [[t.status.order, r.id], [t.status.state, (t.status.names || {})[r.status] || r.status], [t.status.payment, r.paid ? t.status.paid : t.status.unpaid],
         [t.cart.subtotal, r.sum ? money(r.sum) : ''], [t.status.date, r.date]].forEach(function (p) {
          if (!p[1]) return;
          var row = el('p', 'status-row'); row.appendChild(el('span', null, p[0])); row.appendChild(el('strong', null, String(p[1]))); out.appendChild(row);
        });
      }).catch(function () { out.textContent = t.status.error; }).then(function () { btn.disabled = false; });
    });
  })();

  /* ---------- Шапка, плавающая кнопка, появление блоков ---------- */

  var header = document.querySelector('.site-header');
  function onScroll() { header.classList.toggle('is-scrolled', window.scrollY > 8); }
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();

  var revealObserver = null;
  if ('IntersectionObserver' in window) {
    // Нижняя панель заказа: прячется на первом экране (там своя кнопка), в конструкторе и подвале
    var buybar = $('buybar');
    if (buybar) {
      buybar.hidden = false;
      // прячется, пока видна своя кнопка первого экрана (на низких телефонах она ниже края — тогда панель нужна сразу)
      var heroBtn = document.querySelector('.hero-text .btn');
      if (heroBtn) heroBtn.setAttribute('data-bb', 'hero');
      var hideFor = { hero: true };
      var fo = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { var k = en.target.getAttribute('data-bb'); hideFor[k || en.target.id || 'footer'] = k ? en.intersectionRatio > 0.9 : en.isIntersecting; });
        var hide = Object.keys(hideFor).some(function (k) { return hideFor[k]; });
        buybar.classList.toggle('is-hidden', hide);
        if (hide) buybar.setAttribute('inert', ''); else buybar.removeAttribute('inert');
      }, { threshold: [0, 0.9, 1] });
      ['order', 'business'].map($).concat([heroBtn || $('top'), document.querySelector('.site-footer')]).filter(Boolean).forEach(function (n) { fo.observe(n); });
    }

    // Образцы шрифтов гравировки подгружаем, только когда конструктор рядом
    var orderSection = $('order');
    if (orderSection) {
      var so = new IntersectionObserver(function (entries) {
        if (entries.some(function (en) { return en.isIntersecting; })) { samplesOn = true; so.disconnect(); if (form) renderBuilder(); }
      }, { rootMargin: '400px 0px' });
      so.observe(orderSection);
    }

    revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-visible'); revealObserver.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
  } else {
    samplesOn = true;
  }
  function observeReveal() {
    document.querySelectorAll('.reveal:not(.is-visible)').forEach(function (n) { if (revealObserver) revealObserver.observe(n); else n.classList.add('is-visible'); });
  }

  var year = $('year'); if (year) year.textContent = new Date().getFullYear();

  /* ---------- Старт ---------- */
  if (PAGE_LANG) {
    applyLang(PAGE_LANG);
    addStructuredData();
  } else {
    var fromUrl = params.get('lang'), saved = storageGet();
    var initial = LANGS.indexOf(fromUrl) > -1 ? fromUrl : (LANGS.indexOf(saved) > -1 ? saved : 'kk');
    if (LANGS.indexOf(fromUrl) > -1) storageSet(fromUrl);
    applyLang(initial);
  }

  /* ---------- Структурированные данные для Google (цена берётся из config.js) ---------- */
  // Только правда: без рейтингов и отзывов. Картинку товара добавим, когда будут настоящие фото.
  function addStructuredData() {
    var site = 'https://urkerstore.kz/';
    var url = PAGE_LANG === 'ru' ? site + 'ru/' : site;
    var data = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Organization', '@id': site + '#org', name: 'Ürker', url: site,
          logo: site + 'apple-touch-icon.png',
          sameAs: CFG.instagram ? ['https://instagram.com/' + CFG.instagram] : [],
          contactPoint: { '@type': 'ContactPoint', telephone: '+' + String(CFG.whatsapp || '').replace(/\D/g, ''), contactType: 'customer service', availableLanguage: ['kk', 'ru'] },
        },
        { '@type': 'WebSite', '@id': site + '#site', url: site, name: 'Ürker', inLanguage: ['kk', 'ru'], publisher: { '@id': site + '#org' } },
        {
          '@type': 'Product', name: 'Ürker Executive', description: t.meta.description,
          // пока фото нет — рисунок из превью ссылки (заменить на фото товара, когда будут)
          image: site + 'images/' + (lang === 'ru' ? 'og-ru.jpg' : 'og.jpg'),
          brand: { '@type': 'Brand', name: 'Ürker' },
          offers: {
            '@type': 'Offer', url: url, price: String(CFG.price), priceCurrency: 'KZT',
            availability: 'https://schema.org/PreOrder', seller: { '@id': site + '#org' },
          },
        },
      ],
    };
    var s = document.createElement('script');
    s.type = 'application/ld+json';
    s.textContent = JSON.stringify(data);
    document.head.appendChild(s);
  }
})();
