(() => {
  'use strict';
  const api = window.metel;
  const $ = (s, r = document) => r.querySelector(s);

  /* ============================================================ helpers */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) sk.startsWith('--') ? el.style.setProperty(sk, sv) : (el.style[sk] = sv); }
      else if (k === 'html') el.innerHTML = v; // static markup only
      else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k in el) el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
    return el;
  }
  const textInput = (props) => { const i = h('input', { class: 'input', type: 'text', ...props }); i.spellcheck = false; i.autocomplete = 'off'; return i; };
  const fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' МБ' : Math.max(1, Math.round(b / 1024)) + ' КБ');
  const fmtNum = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K' : String(n));
  const gb = (mb) => (mb / 1024).toFixed(mb % 1024 ? 1 : 0);
  const fill = (el) => el.style.setProperty('--fill', ((el.value - el.min) / (el.max - el.min)) * 100 + '%');
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  /* ============================================================ sounds (WebAudio, no assets) */
  let actx = null;
  function tone(freq, dur = 0.07, type = 'sine', vol = 0.04, slide = 0) {
    if (!S.settings || !S.settings.sounds) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(actx.destination);
      o.start(t); o.stop(t + dur + 0.02);
    } catch {}
  }
  const sClick = () => tone(880, 0.06, 'sine', 0.035, -200);
  const sNav = () => tone(640, 0.09, 'triangle', 0.035, 220);
  const sOn = () => { tone(740, 0.08); setTimeout(() => tone(1100, 0.1), 60); };
  const sOff = () => { tone(1000, 0.08); setTimeout(() => tone(640, 0.1), 60); };
  document.addEventListener('click', (e) => { if (e.target.closest('.btn, .opt, .seg button, .skin-card')) sClick(); });

  /* ============================================================ state */
  const S = { settings: null, versions: ['1.21.11'], skins: [], page: 'home' };
  const prof = () => S.settings.profiles.find((p) => p.id === S.settings.activeProfile) || S.settings.profiles[0];
  const profLabel = (p) => ({ label: p.name, sub: `${p.version} · Fabric`, value: p.id });
  const PALETTES = [['#2f7bff', '#8d7bff'], ['#18c5b0', '#2f7bff'], ['#ff8a5b', '#ff4f8b'], ['#9a7bff', '#ff6fd8'], ['#3fb6ff', '#5ef0b0'], ['#ffb347', '#ff6b6b']];
  const palette = (id) => { let n = 0; for (const c of id) n = (n * 31 + c.charCodeAt(0)) >>> 0; return PALETTES[n % PALETTES.length]; };

  /* ============================================================ toast / modal */
  function toast(msg, ok = false) {
    const t = h('div', { class: 'toast' + (ok ? ' ok' : '') }, msg);
    $('#toasts').append(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, 4200);
    while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove();
  }

  function modal({ title, body, actions, text }) {
    const bg = h('div', { class: 'modal-bg' });
    const close = () => { bg.classList.remove('show'); setTimeout(() => bg.remove(), 260); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    const box = h('div', { class: 'modal' }, h('h3', {}, title), text ? h('p', { class: 't' }, text) : null, body || null,
      h('div', { class: 'modal-a' }, actions(close).map((a) => h('button', { class: 'btn ' + (a.cls || ''), onClick: a.onClick }, a.label))));
    bg.append(box);
    bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
    document.addEventListener('keydown', esc);
    document.body.append(bg);
    requestAnimationFrame(() => bg.classList.add('show'));
    return close;
  }

  /* ============================================================ select */
  function Select({ options, value, onChange }) {
    let opts = options, cur = value;
    const label = h('span', { class: 'sel-l' });
    const btn = h('button', { class: 'select-btn', type: 'button' }, label, icon('chevron'));
    const menu = h('div', { class: 'select-menu' });
    const root = h('div', { class: 'select' }, btn, menu);
    const paint = () => {
      const o = opts.find((x) => x.value === cur) || opts[0];
      label.replaceChildren(o ? o.label : '—', o && o.sub ? h('small', {}, o.sub) : '');
      [...menu.children].forEach((c, i) => c.classList.toggle('on', opts[i] && opts[i].value === cur));
    };
    const outside = (e) => { if (!root.contains(e.target)) close(); };
    const close = () => { root.classList.remove('open'); document.removeEventListener('mousedown', outside); };
    const build = () => {
      menu.replaceChildren(...opts.map((o) => h('button', { class: 'opt', type: 'button', onClick: () => { cur = o.value; paint(); close(); onChange && onChange(o.value); } }, h('span', {}, o.label), o.sub ? h('small', {}, o.sub) : '')));
      paint();
    };
    btn.addEventListener('click', () => {
      if (root.classList.contains('open')) close();
      else { root.classList.add('open'); document.addEventListener('mousedown', outside); }
    });
    root.set = (o, v) => { opts = o; cur = v; build(); };
    build();
    return root;
  }

  /* ============================================================ skin rendering */
  let defaultSkin = null;
  function getDefaultSkin() {
    if (defaultSkin) return defaultSkin;
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d');
    const R = (col, a, b, w, hh) => { x.fillStyle = col; x.fillRect(a, b, w, hh); };
    R('#e6b48e', 0, 0, 32, 16);               // head skin
    R('#2b2f4a', 8, 0, 8, 8);                 // hair top
    R('#2b2f4a', 0, 8, 32, 2);                // hair rim
    R('#2b2f4a', 24, 8, 8, 8);                // hair back
    R('#fff', 9, 12, 2, 1); R('#fff', 13, 12, 2, 1); R('#2f7bff', 10, 12, 1, 1); R('#2f7bff', 14, 12, 1, 1);
    R('#b5705a', 11, 14, 2, 1);
    R('#4aa8ff', 16, 16, 24, 16);             // body
    R('#2a3b6b', 0, 16, 16, 16); R('#2a3b6b', 16, 48, 16, 16);  // legs
    R('#141b33', 0, 29, 16, 3); R('#141b33', 16, 61, 16, 3);    // shoes
    R('#4aa8ff', 40, 16, 16, 16); R('#4aa8ff', 32, 48, 16, 16); // arms
    R('#e6b48e', 40, 29, 16, 3); R('#e6b48e', 32, 61, 16, 3);   // hands
    R('#eaf6ff', 23, 23, 2, 1); R('#eaf6ff', 22, 25, 4, 2); R('#eaf6ff', 23, 27, 2, 1); // snowflake
    return (defaultSkin = c);
  }

  const imgCache = new Map();
  function loadImg(src) {
    if (!imgCache.has(src)) imgCache.set(src, new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }));
    return imgCache.get(src);
  }
  const skinSource = async (sk) => (sk && sk.data ? loadImg(sk.data).catch(() => getDefaultSkin()) : getDefaultSkin());

  function drawSkin(canvas, src, { slim = false, back = false, scale = 6 } = {}) {
    const sc = scale, ctx = canvas.getContext('2d');
    canvas.width = 16 * sc; canvas.height = 32 * sc;
    ctx.imageSmoothingEnabled = false;
    const legacy = src.height <= 32, aw = slim ? 3 : 4;
    const put = (sx, sy, w, hh, dx, dy, flip) => {
      if (flip) { ctx.save(); ctx.translate((dx + w) * sc, dy * sc); ctx.scale(-1, 1); ctx.drawImage(src, sx, sy, w, hh, 0, 0, w * sc, hh * sc); ctx.restore(); }
      else ctx.drawImage(src, sx, sy, w, hh, dx * sc, dy * sc, w * sc, hh * sc);
    };
    const f = !back;
    const hx = f ? 8 : 24, hatx = f ? 40 : 56, bx = f ? 20 : 32;
    const rArm = f ? 44 : 44 + aw + 4, lArm = f ? 36 : 40 + aw, rLeg = f ? 4 : 12, lLeg = f ? 20 : 28;
    const RA = { b: [rArm, 20], o: [rArm, 36] }, RL = { b: [rLeg, 20], o: [rLeg, 36] };
    const LA = legacy ? { b: [rArm, 20], o: null, flip: true } : { b: [lArm, 52], o: [lArm + 16, 52] };
    const LL = legacy ? { b: [rLeg, 20], o: null, flip: true } : { b: [lLeg, 52], o: [lLeg - 16, 52] };
    const armL = f ? RA : LA, armR = f ? LA : RA, legL = f ? RL : LL, legR = f ? LL : RL;
    const ax = 4 - aw;
    // base layer
    put(hx, 8, 8, 8, 4, 0);
    put(bx, 20, 8, 12, 4, 8);
    put(...armL.b, aw, 12, ax, 8, armL.flip);
    put(...armR.b, aw, 12, 12, 8, armR.flip);
    put(...legL.b, 4, 12, 4, 20, legL.flip);
    put(...legR.b, 4, 12, 8, 20, legR.flip);
    // overlay layer
    put(hatx, 8, 8, 8, 4, 0);
    if (!legacy) {
      put(bx, 36, 8, 12, 4, 8);
      [[armL, ax, aw], [armR, 12, aw]].forEach(([a, dx, w]) => a.o && put(...a.o, w, 12, dx, 8));
      [[legL, 4], [legR, 8]].forEach(([l, dx]) => l.o && put(...l.o, 4, 12, dx, 20));
    }
  }
  function drawHead(canvas, src, px = 6) {
    canvas.width = canvas.height = 8 * px;
    const ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, 8, 8, 8, 8, 0, 0, 8 * px, 8 * px);
    ctx.drawImage(src, 40, 8, 8, 8, 0, 0, 8 * px, 8 * px);
  }
  const activeSkin = () => S.skins.find((s) => s.id === S.settings.activeSkin) || null;

  /* ============================================================ pages registry */
  const pages = {};
  const pagesEl = $('#pages');
  function addPage(id, build) {
    const el = h('section', { class: 'page', id: 'page-' + id });
    pagesEl.append(el);
    pages[id] = { el, ...build(el) };
  }

  /* ============================================================ HOME */
  function heroArt() {
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let stars = '';
    for (let i = 0; i < 54; i++) stars += `<circle cx="${(rnd() * 760).toFixed(1)}" cy="${(rnd() * 130).toFixed(1)}" r="${(rnd() * 1.1 + 0.3).toFixed(2)}" fill="#fff" opacity="${(rnd() * 0.55 + 0.25).toFixed(2)}"/>`;
    const ridge = (base, amp, n, fill, op) => {
      let d = `M0 252 L0 ${base}`;
      for (let i = 1; i <= n; i++) d += ` L${Math.round((760 * i) / n)} ${Math.round(base - amp * (rnd() * 0.85 + 0.15) * (i % 2 ? 1 : 0.35))}`;
      return `<path d="${d} L760 252Z" fill="${fill}" opacity="${op}"/>`;
    };
    const pine = (x, y, s) => `<path d="M${x} ${y - 30 * s} L${x + 9 * s} ${y - 11 * s} L${x + 4.5 * s} ${y - 11 * s} L${x + 12 * s} ${y + 4 * s} L${x - 12 * s} ${y + 4 * s} L${x - 4.5 * s} ${y - 11 * s} L${x - 9 * s} ${y - 11 * s}Z" fill="#050b18"/>`;
    let pines = '';
    for (let i = 0; i < 16; i++) pines += pine(430 + i * 21 + rnd() * 10, 236 + rnd() * 8, 0.7 + rnd() * 0.9);
    return `<svg viewBox="0 0 760 252" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#070d20"/><stop offset=".6" stop-color="#1a2a62"/><stop offset="1" stop-color="#3e62a8"/></linearGradient>
        <linearGradient id="au1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34e8c8" stop-opacity="0"/><stop offset=".5" stop-color="#34e8c8" stop-opacity=".5"/><stop offset="1" stop-color="#4a8bff" stop-opacity="0"/></linearGradient>
        <linearGradient id="au2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9a7bff" stop-opacity="0"/><stop offset=".5" stop-color="#9a7bff" stop-opacity=".45"/><stop offset="1" stop-color="#4a8bff" stop-opacity="0"/></linearGradient>
        <radialGradient id="moon"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset=".25" stop-color="#cfe8ff" stop-opacity=".35"/><stop offset="1" stop-color="#cfe8ff" stop-opacity="0"/></radialGradient>
        <linearGradient id="snowg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dff0ff"/><stop offset="1" stop-color="#8fb4e6"/></linearGradient>
      </defs>
      <rect width="760" height="252" fill="url(#sky)"/>${stars}
      <path class="au au1" d="M0 64 C140 14 260 112 400 52 S640 16 760 70 L760 134 C640 92 520 156 400 112 S140 84 0 134Z" fill="url(#au1)"/>
      <path class="au au2" d="M0 96 C120 60 280 150 430 90 S660 70 760 110 L760 158 C650 126 520 176 420 138 S130 120 0 160Z" fill="url(#au2)"/>
      <circle cx="640" cy="62" r="62" fill="url(#moon)"/><circle cx="640" cy="62" r="17" fill="#f4faff"/>
      ${ridge(150, 70, 10, '#2c4a8c', 0.75)}${ridge(180, 60, 12, '#1a2f66', 0.95)}${ridge(205, 44, 14, '#0e1c42', 1)}
      ${pines}
      <path d="M0 236 Q190 220 380 234 T760 228 L760 252 L0 252Z" fill="url(#snowg)"/>
    </svg>`;
  }

  addPage('home', (el) => {
    const NEWS = [
      ['flake', 'Зимнее обновление', 'Новая тема, снегопад и зимнее меню.', '#2f7bff', '#8d7bff'],
      ['bolt', 'Эффекты убийств', 'Шахед, сгорание, сингулярность.', '#ff8a5b', '#ff4f8b'],
      ['star', 'Target ESP', 'Кольцо, призраки, кристаллы.', '#18c5b0', '#2f7bff']
    ];
    const art = h('div', { class: 'hero-art', html: heroArt() });
    const sel = Select({ options: [], value: null, onChange: async (id) => { S.settings = await api.profiles.setActive(id); refresh(); } });
    const playLabel = h('span', {}, 'ИГРАТЬ');
    const playBtn = h('button', { class: 'btn play', onClick: launch }, h('i', { class: 'shine' }), icon('play'), playLabel);
    const progT = h('span', {}, 'Подготовка…'), progP = h('b', {}, '0%'), progF = h('i');
    const prog = h('div', { class: 'prog' }, h('div', { class: 'prog-t' }, progT, progP), h('div', { class: 'prog-bar' }, progF));
    const hero = h('div', { class: 'hero' }, art,
      h('div', { class: 'hero-body' },
        h('div', {}, h('div', { class: 'tag' }, h('i'), 'WINTER EDITION'),
          h('h1', {}, 'Добро пожаловать в ', h('em', {}, 'Metel Visuals')),
          h('p', {}, 'Премиальный клиент: эффекты убийств и Target ESP.')),
        h('div', { class: 'hero-ctl' }, playBtn, sel, h('button', { class: 'btn icon', style: { height: '52px', width: '52px', borderRadius: '15px' }, title: 'Папка сборки', onClick: () => api.profiles.openDir(prof().id) }, icon('folder')))),
      prog);

    const news = h('div', { class: 'card panel' }, h('h3', {}, 'Новости', h('span', {}, '19 дек')),
      h('div', { class: 'news' }, NEWS.map(([ic, t, d, c1, c2]) => h('div', { class: 'new' }, h('div', { class: 'new-i', style: { '--c1': c1, '--c2': c2 } }, icon(ic, 22)), h('div', {}, h('b', {}, t), h('span', {}, d))))));

    const skinCv = h('canvas');
    const nick = textInput({ placeholder: 'Никнейм', maxLength: 16 });
    const ram = h('input', { type: 'range', min: 2048, max: 16384, step: 512 });
    const ramV = h('b', {});
    const buildChip = h('span', { class: 'chip' });
    nick.addEventListener('input', () => { nick.value = nick.value.replace(/[^A-Za-z0-9_]/g, ''); });
    nick.addEventListener('change', async () => { if (nick.value.length >= 3) { S.settings = await api.settings.set({ nickname: nick.value }); renderMe(); } });
    ram.addEventListener('input', () => { ramV.textContent = gb(+ram.value) + ' ГБ'; fill(ram); });
    ram.addEventListener('change', async () => { S.settings = await api.settings.set({ ram: +ram.value }); });
    const player = h('div', { class: 'card panel player' },
      h('div', { class: 'player-skin' }, skinCv),
      h('div', { class: 'player-f' },
        h('div', {}, h('div', { class: 'lbl' }, 'Игрок'), nick),
        h('div', {}, h('div', { class: 'ram-row' }, h('div', { class: 'lbl', style: { margin: 0 } }, 'Память'), ramV), ram),
        h('div', {}, buildChip)));

    el.append(hero, h('div', { class: 'home-grid' }, news, player));

    function refresh() {
      const s = S.settings, p = prof();
      sel.set(s.profiles.map(profLabel), p.id);
      nick.value = s.nickname;
      ram.max = Math.max(4096, Math.min(32768, Math.floor((s.totalRam * 0.75) / 512) * 512));
      ram.value = Math.min(s.ram, ram.max);
      ramV.textContent = gb(+ram.value) + ' ГБ'; fill(ram);
      buildChip.className = 'chip' + (p.client ? '' : ' mute');
      buildChip.textContent = p.client ? 'Клиент Metel включён' : 'Чистый Fabric';
      skinSource(activeSkin()).then((src) => drawSkin(skinCv, src, { slim: !!(activeSkin() && activeSkin().slim), scale: 4 }));
    }

    let busy = false;
    const setProg = (text, p) => { prog.classList.add('show'); hero.classList.add('running'); progT.textContent = text; progP.textContent = Math.round(p * 100) + '%'; progF.style.width = p * 100 + '%'; };
    const reset = () => { busy = false; playBtn.classList.remove('busy'); playLabel.textContent = 'ИГРАТЬ'; };
    async function launch() {
      if (busy) return;
      const n = nick.value.trim();
      if (n.length < 3) { toast('Ник: минимум 3 символа (латиница, цифры, _)'); nick.focus(); return; }
      S.settings = await api.settings.set({ nickname: n });
      busy = true; playBtn.classList.add('busy'); playLabel.textContent = 'ЗАПУСК…'; setProg('Подготовка…', 0.01);
      const r = await api.game.launch(prof().id);
      if (!r.ok) { toast(r.error || 'Не удалось запустить игру'); prog.classList.remove('show'); hero.classList.remove('running'); reset(); }
    }
    api.game.onStatus((s) => { setProg(s.text, s.progress); if (s.stage === 'running') { playLabel.textContent = 'В ИГРЕ'; sOn(); } });
    api.game.onClosed((code) => {
      reset(); prog.classList.remove('show'); hero.classList.remove('running');
      if (code !== 0) toast(`Игра завершилась с кодом ${code}. Проверьте Java 21 и память.`);
    });
    return { refresh };
  });

  /* ============================================================ CONTENT (mods / resource packs) */
  function contentPage(id, kind, title, sub, ext) {
    addPage(id, (el) => {
      const st = { mode: 'installed', items: [], q: '', hits: [], offset: 0, total: 0, loading: false, err: null, token: 0, done: new Set(), busy: new Set() };
      const body = h('div', { class: 'scroll' });
      const seg = h('div', { class: 'seg' },
        h('button', { class: 'on', onClick: () => setMode('installed') }, 'Установленные'),
        h('button', { onClick: () => setMode('catalog') }, 'Каталог'));
      const head = h('div', { class: 'ph' }, h('div', {}, h('h2', {}, title), h('p', { id: id + '-sub' }, sub)),
        h('div', { class: 'ph-r' }, seg,
          h('button', { class: 'btn', onClick: addFiles }, icon('plus'), 'Добавить'),
          h('button', { class: 'btn icon', title: 'Открыть папку', onClick: () => api.content.openDir(kind, prof().id) }, icon('folder'))));
      const catBar = h('div', { class: 'cat-bar' });
      const search = textInput({ placeholder: 'Поиск на Modrinth…' });
      catBar.append(h('div', { class: 'search' }, icon('search'), search), h('span', { class: 'chip', id: id + '-ver', style: { alignSelf: 'center' } }));
      search.addEventListener('input', debounce(() => { st.q = search.value.trim(); st.offset = 0; st.hits = []; runSearch(); }, 350));
      el.append(head, catBar, body);

      function setMode(m) {
        st.mode = m;
        [...seg.children].forEach((b, i) => b.classList.toggle('on', (i === 0) === (m === 'installed')));
        refresh();
      }
      async function addFiles() { const r = await api.content.add(kind, prof().id); if (r.added) { toast(`Добавлено файлов: ${r.added}`, true); refresh(); } }

      el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('drop'); });
      el.addEventListener('dragleave', (e) => { if (e.target === el || !el.contains(e.relatedTarget)) el.classList.remove('drop'); });
      el.addEventListener('drop', async (e) => {
        e.preventDefault(); el.classList.remove('drop');
        const r = await api.content.addFiles(kind, prof().id, e.dataTransfer.files);
        if (r.added) { toast(`Добавлено файлов: ${r.added}`, true); setMode('installed'); } else toast(`Подходят только файлы ${ext}`);
      });

      async function renderInstalled() {
        catBar.style.display = 'none';
        st.items = await api.content.list(kind, prof().id);
        if (!st.items.length) {
          body.replaceChildren(h('div', { class: 'empty', style: { height: '100%' } }, h('div', {}, icon(kind === 'mods' ? 'mods' : 'packs'), h('b', {}, 'Пока пусто'), `Перетащите ${ext} сюда или откройте каталог Modrinth.`, h('div', { style: { marginTop: '14px' } }, h('button', { class: 'btn primary', onClick: () => setMode('catalog') }, icon('search'), 'Открыть каталог')))));
          return;
        }
        body.replaceChildren(h('div', { class: 'list' }, st.items.map((it) => {
          const tg = it.core ? null : h('button', { class: 'toggle' + (it.enabled ? ' on' : ''), role: 'switch', title: it.enabled ? 'Отключить' : 'Включить', onClick: async () => { const r = await api.content.toggle(kind, prof().id, it.file); if (r.error) toast(r.error); else { it.enabled ? sOff() : sOn(); refresh(); } } }, h('i'));
          const rm = it.core ? null : h('button', { class: 'btn sm icon danger', title: 'Удалить', onClick: () => modal({ title: 'Удалить файл?', text: it.title, actions: (c) => [{ label: 'Отмена', onClick: c }, { label: 'Удалить', cls: 'danger', onClick: async () => { c(); await api.content.remove(kind, prof().id, it.file); refresh(); } }] }) }, icon('trash'));
          return h('div', { class: 'row' + (it.enabled ? '' : ' off') },
            h('div', { class: 'ico' }, it.icon ? h('img', { src: it.icon, alt: '' }) : icon(kind === 'mods' ? 'mods' : 'packs', 22)),
            h('div', { class: 'row-m' }, h('b', {}, h('span', {}, it.title), it.version ? h('span', { class: 'chip mute' }, it.version) : null, it.core ? h('span', { class: 'chip' }, 'Ядро клиента') : null), h('p', {}, it.desc || `${it.file.replace(/\.disabled$/, '')} · ${fmtSize(it.size)}`)),
            h('div', { class: 'row-a' }, tg, rm));
        })));
      }

      async function runSearch(more) {
        const my = ++st.token;
        st.loading = true; st.err = null;
        if (!more) renderCatalog();
        const r = await api.modrinth.search({ kind, query: st.q, version: prof().version, offset: st.offset });
        if (my !== st.token) return;
        st.loading = false;
        if (r.error) st.err = r.error; else { st.total = r.total; st.hits = more ? st.hits.concat(r.hits) : r.hits; }
        renderCatalog();
      }

      async function install(hit, btn) {
        st.busy.add(hit.id); renderCatalog();
        const r = await api.modrinth.install({ kind, projectId: hit.id, profileId: prof().id });
        st.busy.delete(hit.id);
        if (r.error) toast(r.error); else { st.done.add(hit.id); sOn(); toast(`${hit.title}: установлено${r.files.length > 1 ? ` (+${r.files.length - 1} завис.)` : ''}`, true); }
        renderCatalog();
      }

      function renderCatalog() {
        catBar.style.display = '';
        $('#' + id + '-ver').textContent = `Minecraft ${prof().version}` + (kind === 'mods' ? ' · Fabric' : '');
        if (st.loading && !st.hits.length) { body.replaceChildren(h('div', { class: 'grid2' }, Array.from({ length: 8 }, () => h('div', { class: 'sk' })))); return; }
        if (st.err) { body.replaceChildren(h('div', { class: 'empty', style: { height: '100%' } }, h('div', {}, icon('info'), h('b', {}, 'Каталог недоступен'), st.err, h('div', { style: { marginTop: '14px' } }, h('button', { class: 'btn', onClick: () => runSearch() }, icon('rotate'), 'Повторить'))))); return; }
        if (!st.hits.length) { body.replaceChildren(h('div', { class: 'hint' }, 'Ничего не найдено для этой версии')); return; }
        body.replaceChildren(h('div', { class: 'grid2' }, st.hits.map((hit) => {
          const done = st.done.has(hit.id), busy = st.busy.has(hit.id);
          const b = h('button', { class: 'btn sm' + (done ? ' done' : ' primary'), disabled: busy, onClick: () => !done && install(hit) }, busy ? h('i', { class: 'spin' }) : icon(done ? 'check' : 'dl', 15), done ? 'Готово' : busy ? 'Загрузка' : 'Скачать');
          return h('div', { class: 'mrc' }, h('div', { class: 'ico' }, hit.icon ? h('img', { src: hit.icon, alt: '', loading: 'lazy' }) : icon(kind === 'mods' ? 'mods' : 'packs', 22)),
            h('div', { style: { minWidth: 0 } }, h('b', {}, hit.title), h('small', {}, `${hit.author} · ${fmtNum(hit.downloads)} загрузок`), h('p', {}, hit.desc),
              h('div', { class: 'mrc-f' }, h('div', { class: 'chips' }, hit.categories.map((c) => h('span', { class: 'chip mute' }, c))), b)));
        })), st.hits.length < st.total ? h('div', { style: { display: 'flex', justifyContent: 'center' } }, h('button', { class: 'btn more', onClick: () => { st.offset += 20; runSearch(true); } }, 'Показать ещё')) : null);
      }

      function refresh() {
        $('#' + id + '-sub').textContent = `${sub} · сборка «${prof().name}»`;
        if (st.mode === 'installed') renderInstalled();
        else { if (!st.hits.length && !st.loading) runSearch(); else renderCatalog(); }
      }
      return { refresh, reset: () => { st.hits = []; st.offset = 0; st.done.clear(); if (st.mode === 'catalog') st.q = search.value.trim(); } };
    });
  }
  contentPage('mods', 'mods', 'Моды', 'Fabric-моды для вашей сборки', '.jar');
  contentPage('packs', 'resourcepacks', 'Ресурспаки', 'Текстуры и оформление', '.zip');

  /* ============================================================ BUILDS */
  function buildModal(existing) {
    const p = existing || { name: '', version: S.versions[0], ram: 0, client: true };
    const name = textInput({ value: p.name, placeholder: 'Название сборки', maxLength: 32 });
    let version = p.version, client = p.client;
    const verSel = Select({ options: S.versions.map((v) => ({ value: v, label: v, sub: 'Fabric' })), value: version, onChange: (v) => (version = v) });
    const maxRam = Math.max(4096, Math.min(32768, Math.floor((S.settings.totalRam * 0.75) / 512) * 512));
    const ram = h('input', { type: 'range', min: 0, max: maxRam, step: 512, value: p.ram, style: { width: '100%' } });
    const ramV = h('b', { style: { color: 'var(--ice)' } });
    const upd = () => { ramV.textContent = +ram.value ? gb(+ram.value) + ' ГБ' : 'Авто (из настроек)'; fill(ram); };
    ram.addEventListener('input', upd); upd();
    const tg = h('button', { class: 'toggle' + (client ? ' on' : ''), role: 'switch', onClick: () => { client = !client; tg.classList.toggle('on', client); client ? sOn() : sOff(); } }, h('i'));
    const body = h('div', {},
      h('div', { class: 'f' }, h('div', { class: 'lbl' }, 'Название'), name),
      h('div', { class: 'f' }, h('div', { class: 'lbl' }, 'Версия Minecraft'), verSel),
      h('div', { class: 'f' }, h('div', { class: 'ram-row' }, h('div', { class: 'lbl', style: { margin: 0 } }, 'Память'), ramV), ram),
      h('div', { class: 'f', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' } }, h('div', {}, h('b', {}, 'Клиент Metel Visuals'), h('div', { style: { color: 'var(--muted)', fontSize: '11.5px' } }, 'Выключите, чтобы запускать чистый Fabric')), tg));
    modal({
      title: existing ? 'Редактировать сборку' : 'Новая сборка', body,
      actions: (c) => [{ label: 'Отмена', onClick: c }, {
        label: existing ? 'Сохранить' : 'Создать', cls: 'primary', onClick: async () => {
          if (!name.value.trim()) { name.focus(); return; }
          const data = { name: name.value.trim(), version, ram: +ram.value, client };
          S.settings = existing ? await api.profiles.update(existing.id, data) : await api.profiles.create(data);
          c(); syncAll(); toast(existing ? 'Сборка сохранена' : 'Сборка создана', true);
        }
      }]
    });
  }

  addPage('builds', (el) => {
    const body = h('div', { class: 'scroll' });
    el.append(h('div', { class: 'ph' }, h('div', {}, h('h2', {}, 'Сборки'), h('p', {}, 'У каждой сборки свои моды, ресурспаки, миры и версия игры')),
      h('div', { class: 'ph-r' }, h('button', { class: 'btn primary', onClick: () => buildModal() }, icon('plus'), 'Новая сборка'))), body);

    function refresh() {
      const s = S.settings;
      body.replaceChildren(h('div', { class: 'builds' }, s.profiles.map((p) => {
        const on = p.id === s.activeProfile, [c1, c2] = palette(p.id);
        return h('div', { class: 'build' + (on ? ' on' : '') },
          h('div', { class: 'build-top', style: { '--c1': c1, '--c2': c2 } }, on ? h('span', { class: 'chip ok' }, 'Активна') : null, icon('builds')),
          h('div', { class: 'build-b' }, h('div', {}, h('h4', {}, p.name), h('div', { class: 'meta' }, h('span', { class: 'chip' }, p.version), h('span', { class: 'chip mute' }, 'Fabric'), h('span', { class: 'chip mute' }, p.ram ? gb(p.ram) + ' ГБ' : 'Авто'), p.client ? h('span', { class: 'chip' }, 'Metel') : null)),
            h('div', { class: 'build-a' },
              h('button', { class: 'btn sm' + (on ? '' : ' primary'), disabled: on, onClick: async () => { S.settings = await api.profiles.setActive(p.id); syncAll(); } }, on ? 'Выбрана' : 'Выбрать'),
              h('button', { class: 'btn sm icon', title: 'Изменить', onClick: () => buildModal(p) }, icon('edit', 15)),
              h('button', { class: 'btn sm icon', title: 'Дублировать', onClick: async () => { const r = await api.profiles.duplicate(p.id); if (r.error) toast(r.error); else { S.settings = r; syncAll(); toast('Сборка скопирована', true); } } }, icon('copy', 15)),
              h('button', { class: 'btn sm icon', title: 'Папка', onClick: () => api.profiles.openDir(p.id) }, icon('folder', 15)),
              h('button', { class: 'btn sm icon danger', title: 'Удалить', onClick: () => deleteModal(p) }, icon('trash', 15)))));
      }), h('button', { class: 'build add', onClick: () => buildModal() }, icon('plus'), 'Создать сборку')));
    }
    function deleteModal(p) {
      let files = false;
      const tg = h('button', { class: 'toggle', role: 'switch', onClick: () => { files = !files; tg.classList.toggle('on', files); } }, h('i'));
      modal({
        title: `Удалить «${p.name}»?`, text: 'Сборка исчезнет из лаунчера.',
        body: h('div', { class: 'f', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px' } }, h('div', {}, h('b', {}, 'Удалить и файлы'), h('div', { style: { color: 'var(--muted)', fontSize: '11.5px' } }, 'Моды, ресурспаки, миры и настройки')), tg),
        actions: (c) => [{ label: 'Отмена', onClick: c }, { label: 'Удалить', cls: 'danger', onClick: async () => { const r = await api.profiles.remove(p.id, files); c(); if (r.error) toast(r.error); else { S.settings = r; syncAll(); } } }]
      });
    }
    return { refresh };
  });

  /* ============================================================ SKINS */
  addPage('skins', (el) => {
    let sel = null, back = false;           // sel: skin id or null (default)
    const cv = h('canvas');
    const nameEl = h('div', { class: 'skin-name' });
    const segView = h('div', { class: 'seg view-seg' }, h('button', { class: 'on', onClick: () => { back = false; paint(); } }, 'Спереди'), h('button', { onClick: () => { back = true; paint(); } }, 'Сзади'));
    const segModel = h('div', { class: 'seg' }, h('button', { onClick: () => setSlim(false) }, 'Classic'), h('button', { onClick: () => setSlim(true) }, 'Slim'));
    const applyBtn = h('button', { class: 'btn primary', style: { flex: '1' }, onClick: async () => { S.settings = await api.skins.select(sel); syncAll(); toast('Скин выбран, он применится при запуске', true); } }, icon('check'), 'Использовать');
    const delBtn = h('button', { class: 'btn icon danger', title: 'Удалить скин', onClick: async () => { S.settings = await api.skins.remove(sel); sel = S.settings.activeSkin; await load(); syncAll(); } }, icon('trash'));
    const stage = h('div', { class: 'card skin-stage' }, h('div', { class: 'skin-view' }, segView, cv), nameEl, segModel, h('div', { class: 'stage-a' }, applyBtn, delBtn));

    const nickIn = textInput({ placeholder: 'Ник игрока', maxLength: 16 });
    const grid = h('div', { class: 'skin-grid' });
    const lib = h('div', { class: 'skin-lib' },
      h('div', { class: 'skin-tools' },
        h('button', { class: 'btn', onClick: async () => { const r = await api.skins.import(); if (r.error) toast(r.error); else if (r.ok) { S.settings = r.settings; sel = r.id; await load(); syncAll(); toast('Скин добавлен', true); } } }, icon('upload'), 'Загрузить PNG'),
        nickIn,
        h('button', { class: 'btn', onClick: importNick }, icon('dl', 16), 'Импорт по нику')),
      h('div', { class: 'scroll' }, grid));
    el.append(h('div', { class: 'ph' }, h('div', {}, h('h2', {}, 'Скины'), h('p', {}, 'Скин передаётся клиенту Metel — в офлайн-режиме Minecraft сам его не покажет'))),
      h('div', { class: 'skins' }, stage, lib));

    async function importNick() {
      const n = nickIn.value.trim();
      const r = await api.skins.importByName(n);
      if (r.error) toast(r.error); else { S.settings = r.settings; sel = r.id; nickIn.value = ''; await load(); syncAll(); toast('Скин импортирован', true); }
    }
    async function setSlim(v) { if (!sel) return; S.settings = await api.skins.setSlim(sel, v); await load(); }
    async function load() { S.skins = await api.skins.list(); paint(); renderGrid(); }
    async function paint() {
      const sk = S.skins.find((s) => s.id === sel) || null;
      const src = await skinSource(sk);
      drawSkin(cv, src, { slim: !!(sk && sk.slim), back, scale: 9 });
      nameEl.textContent = sk ? sk.name : 'Стандартный';
      [...segView.children].forEach((b, i) => b.classList.toggle('on', (i === 1) === back));
      [...segModel.children].forEach((b, i) => b.classList.toggle('on', (i === 1) === !!(sk && sk.slim)));
      segModel.style.opacity = sk ? 1 : .4; segModel.style.pointerEvents = sk ? '' : 'none';
      delBtn.style.display = sk ? '' : 'none';
      const isActive = (S.settings.activeSkin || null) === (sel || null);
      applyBtn.disabled = isActive; applyBtn.lastChild.textContent = isActive ? 'Используется' : 'Использовать';
    }
    async function renderGrid() {
      const cards = [{ id: null, name: 'Стандартный', slim: false, data: null }, ...S.skins];
      const els = await Promise.all(cards.map(async (sk) => {
        const cvs = h('canvas', { style: { width: '48px', height: '96px' } });
        drawSkin(cvs, await skinSource(sk), { slim: sk.slim, scale: 3 });
        const act = (S.settings.activeSkin || null) === sk.id;
        return h('button', { class: 'skin-card' + (sk.id === sel ? ' on' : ''), onClick: () => { sel = sk.id; paint(); renderGrid(); } }, act ? h('span', { class: 'dot', title: 'Активен' }, icon('check', 11)) : null, cvs, h('span', {}, sk.name));
      }));
      grid.replaceChildren(...els);
    }
    async function refresh() { if (sel === undefined) sel = null; if (sel === null && S.settings.activeSkin) sel = S.settings.activeSkin; await load(); }
    return { refresh };
  });

  /* ============================================================ SETTINGS */
  addPage('settings', (el) => {
    const body = h('div', { class: 'scroll' });
    el.append(h('div', { class: 'ph' }, h('div', {}, h('h2', {}, 'Настройки'), h('p', {}, 'Запуск, производительность и внешний вид'))), body);
    const row = (t, s, ...ctl) => h('div', { class: 'set-r' }, h('div', {}, h('b', {}, t), h('span', { class: 's' }, s)), h('div', { class: 'set-c' }, ...ctl));
    const tgl = (key, after) => { const b = h('button', { class: 'toggle' + (S.settings[key] ? ' on' : ''), role: 'switch', onClick: async () => { const v = !S.settings[key]; b.classList.toggle('on', v); v ? sOn() : sOff(); S.settings = await api.settings.set({ [key]: v }); after && after(); } }, h('i')); return b; };

    function refresh() {
      const s = S.settings;
      const ram = h('input', { type: 'range', min: 2048, max: Math.max(4096, Math.min(32768, Math.floor((s.totalRam * 0.75) / 512) * 512)), step: 512, value: s.ram });
      const ramV = h('b', { style: { width: '54px', textAlign: 'right', color: 'var(--ice)' } }, gb(s.ram) + ' ГБ');
      fill(ram);
      ram.addEventListener('input', () => { ramV.textContent = gb(+ram.value) + ' ГБ'; fill(ram); });
      ram.addEventListener('change', async () => { S.settings = await api.settings.set({ ram: +ram.value }); });
      const java = textInput({ value: s.javaPath, placeholder: 'java' });
      java.addEventListener('change', async () => { S.settings = await api.settings.set({ javaPath: java.value.trim() || 'java' }); });
      const rw = h('input', { class: 'input res', type: 'number', value: s.width, min: 640 }), rh = h('input', { class: 'input res', type: 'number', value: s.height, min: 480 });
      rw.addEventListener('change', async () => { S.settings = await api.settings.set({ width: Math.max(640, +rw.value || 1280) }); });
      rh.addEventListener('change', async () => { S.settings = await api.settings.set({ height: Math.max(480, +rh.value || 720) }); });
      const dirT = h('span', { class: 's' }, s.rootDir);
      const snow = h('input', { type: 'range', min: 0, max: 2, step: 0.25, value: s.snow });
      fill(snow);
      snow.addEventListener('input', () => { fill(snow); S.settings.snow = +snow.value; snowEngine.rebuild(); });
      snow.addEventListener('change', async () => { S.settings = await api.settings.set({ snow: +snow.value }); });
      body.replaceChildren(h('div', { class: 'card set' },
        row('Оперативная память', 'Значение по умолчанию для всех сборок', ram, ramV),
        row('Путь к Java', 'Для Minecraft 1.21.x нужна Java 21', java),
        h('div', { class: 'set-r' }, h('div', {}, h('b', {}, 'Папка данных'), dirT), h('div', { class: 'set-c' },
          h('button', { class: 'btn', onClick: async () => { const p = await api.settings.pickRoot(); if (p) { S.settings = await api.settings.set({ rootDir: p }); refresh(); } } }, 'Изменить'),
          h('button', { class: 'btn icon', title: 'Открыть', onClick: () => api.profiles.openDir(prof().id) }, icon('folder')))),
        row('Разрешение окна игры', 'Если не включён полный экран', rw, h('i', { style: { color: 'var(--dim)', fontStyle: 'normal' } }, '×'), rh),
        row('Полный экран', 'Запускать игру во весь экран', tgl('fullscreen')),
        row('Сворачивать при запуске', 'Лаунчер свернётся на время игры', tgl('closeOnLaunch')),
        row('Снегопад', 'Плотность снега на фоне', snow),
        row('Эко-режим', 'Меньше анимаций и снега — для слабых ПК', tgl('eco', applyEco)),
        row('Звуки интерфейса', 'Мягкие отклики кнопок', tgl('sounds'))));
    }
    return { refresh };
  });

  /* ============================================================ nav / router */
  const NAV = [['home', 'Главная', 'home'], ['mods', 'Моды', 'mods'], ['packs', 'Ресурспаки', 'packs'], ['builds', 'Сборки', 'builds'], ['skins', 'Скины', 'skins'], 'sep', ['settings', 'Настройки', 'settings']];
  const navEl = $('#nav');
  NAV.forEach((n) => {
    if (n === 'sep') return navEl.append(h('div', { class: 'nav-sep' }));
    navEl.append(h('button', { class: 'nav-btn', 'data-p': n[0], onClick: () => go(n[0]) }, icon(n[2]), n[1]));
  });
  function go(id) {
    if (S.page === id && pages[id].el.classList.contains('active')) return;
    if (S.page !== id) sNav();
    S.page = id;
    Object.entries(pages).forEach(([k, p]) => p.el.classList.toggle('active', k === id));
    navEl.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.p === id));
    pages[id].refresh && pages[id].refresh();
  }
  $('#me').addEventListener('click', () => go('skins'));
  function syncAll() {
    renderMe();
    Object.entries(pages).forEach(([k, p]) => { if (k === S.page && p.refresh) p.refresh(); else if (p.reset) p.reset(); });
    pages.home.refresh();
  }
  async function renderMe() {
    const cv = h('canvas'), sk = activeSkin();
    drawHead(cv, await skinSource(sk), 4);
    $('#me').replaceChildren(cv, h('div', { class: 'me-t' }, h('b', {}, S.settings.nickname), h('span', {}, h('i'), 'Офлайн')));
  }

  /* ============================================================ window buttons */
  const wMax = $('#wMax');
  const setMax = (m) => { wMax.replaceChildren(icon(m ? 'restore' : 'max')); wMax.title = m ? 'Восстановить' : 'Развернуть'; };
  $('#wMin').append(icon('min')); $('#wClose').append(icon('x')); setMax(false);
  $('#wMin').addEventListener('click', () => api.win.minimize());
  wMax.addEventListener('click', () => api.win.maximize());
  $('#wClose').addEventListener('click', () => api.win.close());
  api.win.onState((s) => setMax(s.maximized));

  /* ============================================================ snow (sprites, capped fps, pauses when hidden) */
  const snowEngine = (() => {
    const cv = $('#snow'), ctx = cv.getContext('2d');
    let W = 0, H = 0, flakes = [], last = 0, raf = 0;
    const mouse = { x: .5, y: .5, tx: .5, ty: .5 };
    const sprite = (r, a) => { const c = document.createElement('canvas'), s = Math.ceil(r * 4); c.width = c.height = s; const x = c.getContext('2d'), g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, r * 1.8); g.addColorStop(0, `rgba(235,247,255,${a})`); g.addColorStop(.45, `rgba(225,240,255,${a * .8})`); g.addColorStop(1, 'rgba(225,240,255,0)'); x.fillStyle = g; x.fillRect(0, 0, s, s); return c; };
    const SPR = [sprite(1.2, .55), sprite(2, .75), sprite(4, .4)];
    const LAYERS = [{ n: 55, v: [16, 28], par: 5 }, { n: 34, v: [32, 50], par: 12 }, { n: 12, v: [58, 90], par: 26 }];
    const eco = () => !!(S.settings && S.settings.eco);
    function build() {
      const d = (S.settings ? S.settings.snow : 1) * (eco() ? 0.35 : 1), k = Math.max(.6, W / 960);
      flakes = [];
      LAYERS.forEach((L, li) => { for (let i = 0, n = Math.round(L.n * d * k); i < n; i++) flakes.push(make(li, true)); });
    }
    function make(li, any) { const L = LAYERS[li]; return { li, x: Math.random() * W, y: any ? Math.random() * H : -12, v: L.v[0] + Math.random() * (L.v[1] - L.v[0]), ph: Math.random() * 6.28, sw: 6 + Math.random() * 16 }; }
    function resize() { const dpr = Math.min(devicePixelRatio || 1, 1.5); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); build(); }
    function frame(t) {
      raf = requestAnimationFrame(frame);
      const step = eco() ? 66 : 33;
      if (t - last < step) return;
      const dt = Math.min(.08, (t - last) / 1000); last = t;
      mouse.x += (mouse.tx - mouse.x) * .06; mouse.y += (mouse.ty - mouse.y) * .06;
      ctx.clearRect(0, 0, W, H);
      for (const f of flakes) {
        const L = LAYERS[f.li];
        f.y += f.v * dt; f.ph += dt * .8;
        if (f.y > H + 12) Object.assign(f, make(f.li, false));
        const s = SPR[f.li], px = f.x + Math.sin(f.ph) * f.sw - (eco() ? 0 : (mouse.x - .5) * L.par * 2), py = f.y - (eco() ? 0 : (mouse.y - .5) * L.par);
        ctx.drawImage(s, px - s.width / 2, py - s.height / 2);
      }
    }
    const start = () => { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    addEventListener('resize', debounce(resize, 120));
    addEventListener('mousemove', (e) => { mouse.tx = e.clientX / innerWidth; mouse.ty = e.clientY / innerHeight; });
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
    return { init() { resize(); start(); }, rebuild: build };
  })();

  function applyEco() { document.body.classList.toggle('eco', !!S.settings.eco); snowEngine.rebuild(); }

  /* ============================================================ init */
  (async () => {
    S.settings = await api.settings.get();
    api.profiles.versions().then((v) => { if (v && v.length) S.versions = v; });
    try { S.skins = await api.skins.list(); } catch {}
    applyEco(); snowEngine.init(); renderMe();
    go('home');
  })();
})();
