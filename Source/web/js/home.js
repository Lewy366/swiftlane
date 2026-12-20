// Home screen: logo, name and tool filter, optional recent shortcuts, then group tiles that open into tool tiles.
(() => {
  const TOOLS_KEY = 'swiftlane-recent-tools';
  const FILES_KEY = 'swiftlane-recent-files';
  const IGNORED_PAGES = new Set(['home', 'settings', 'connect']);
  const JOB_SOURCES = {
    convert: 'File converter',
    images: 'Image editor',
    download: 'Video downloader',
    trimmer: 'Video trimmer',
    trim: 'Video trimmer',
    shrink: 'Shrink to size',
    pdf: 'PDF tools',
  };

  let receivedLive = [];
  let filesSeq = 0;
  let phoneSeq = 0, driveSeq = 0, heroReady = false, pinnedHas = false;

  const tr = s => (typeof t === 'function' ? t(s) : s);

  function readStore(key) {
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function writeStore(key, list) {
    try { localStorage.setItem(key, JSON.stringify(list)); } catch (e) {}
  }

  function normTs(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return n > 1e12 ? n : Math.round(n * 1000);
  }

  function toolMeta(id) {
    return typeof TOOLS !== 'undefined' ? TOOLS.find(x => x.id === id) : null;
  }

  function toolEnabled(tl) {
    if (!tl) return false;
    if (App.isToolEnabled) return App.isToolEnabled(tl);
    if (!tl.feature) return true;
    return !(App.state && App.state.features && App.state.features[tl.feature] === false);
  }

  function shortAge(ts) {
    if (!ts) return '';
    const ms = normTs(ts);
    if (!ms) return '';
    const sec = Math.max(0, (Date.now() - ms) / 1000);
    if (sec < 60) return tr('Now');
    if (sec < 3600) return Math.floor(sec / 60) + 'm';
    if (sec < 21600) return Math.floor(sec / 3600) + 'h';
    const d = new Date(ms);
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (sameDay) return tr('Today');
    const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (d.getFullYear() === yest.getFullYear() && d.getMonth() === yest.getMonth() && d.getDate() === yest.getDate()) return tr('Yesterday');
    if (sec < 7 * 86400) return Math.floor(sec / 86400) + 'd';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function syncRecentWrap() {
    const wrap = $('homeRecentWrap');
    const tWrap = $('homeRecentToolsWrap');
    const fWrap = $('homeRecentFilesWrap');
    if (!wrap || !tWrap || !fWrap) return;
    const filtering = !!($('homeSearch') && $('homeSearch').value.trim());
    wrap.hidden = filtering || !!openGroup || (tWrap.hidden && fWrap.hidden);
    syncHomeRows();
  }

  // The hero cards and the pinned row show only on the plain Home page (not filtering, not inside a group).
  function syncHomeRows() {
    const filtering = !!($('homeSearch') && $('homeSearch').value.trim());
    const off = filtering || !!openGroup;
    const hero = $('homeHero'), pin = $('homePinned');
    if (hero) hero.hidden = off || !heroReady;
    if (pin) pin.hidden = off || !pinnedHas;
  }

  // ---------- hero cards: drive and phone
  // Bytes as "184.6 GB" parts (GB = 2^30 bytes); the tenth is rounded, so 0 gives '0' with no decimal.
  function formatFree(bytes) {
    const tenths = Math.round(Math.max(0, Number(bytes) || 0) / 1073741824 * 10);
    const dec = tenths % 10;
    return { whole: String(Math.floor(tenths / 10)), dec: dec ? '.' + dec : '', unit: 'GB' };
  }

  function homeBtn(kind, label, fn) {
    const b = el('button', 'home-btn ' + kind, label);
    b.type = 'button';
    b.onclick = fn;
    return b;
  }

  function driveCard(drives) {
    const card = $('homeDrive');
    const d = drives.find(x => x && /^C:/i.test(String(x.path || ''))) || drives[0];
    const total = Number(d && d.total) || 0;
    if (!card) return;
    if (!total) { card.hidden = true; return; }
    const free = Math.max(0, Number(d.free) || 0);
    const used = d.used != null ? Number(d.used) : total - free;
    const usedPct = Math.min(100, Math.max(0, Math.round(used / total * 100)));
    const freeFrac = free / total;
    const state = freeFrac < 0.08 ? 'full' : freeFrac < 0.12 ? 'warn' : '';

    const kicker = el('div', 'home-card-kicker');
    const letter = el('span', null, ' ' + String(d.path).replace(/[\\/]+$/, ''));
    letter.setAttribute('translate', 'no');
    kicker.append(el('span', null, 'Drive'), letter);
    const f = formatFree(free);
    const big = el('span', 'home-num');
    big.setAttribute('translate', 'no');
    big.append(f.whole, el('span', 'dec', f.dec), ' ' + f.unit);
    const stat = el('p', 'home-card-stat');
    const tot = el('span', 'home-num', formatFree(total).whole + ' GB');
    tot.setAttribute('translate', 'no');
    stat.append(big, ' ', el('span', null, 'free of'), ' ', tot);
    const bar = el('div', 'home-bar');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Used space');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-valuenow', String(usedPct));
    const fill = el('i');
    fill.style.width = usedPct + '%';
    bar.append(fill);
    const kids = [kicker, stat, bar];
    if (state) kids.push(el('p', 'home-card-note ' + state, state === 'full' ? 'Almost full' : 'Getting full'));
    if (!App.state || !App.state.features || App.state.features.diskmap !== false) {
      const actions = el('div', 'home-card-actions');
      actions.append(
        homeBtn('primary', 'Free up space', () => showPage('diskmap')),
        homeBtn('secondary', 'Open drive map', () => showPage('diskmap')),
      );
      kids.push(actions);
    }
    card.replaceChildren(...kids);
    card.hidden = false;
  }

  function isTailscale(host) {
    const m = /^100\.(\d+)\./.exec(String(host || ''));
    return !!m && +m[1] >= 64 && +m[1] <= 127;
  }

  function phoneCard(receivedToday) {
    const card = $('homePhone');
    if (!card) return;
    const st = App.state || {};
    const kicker = el('div', 'home-card-kicker', 'Phone');
    const kids = [kicker];
    const title = el('p', 'home-card-title');
    const actions = el('div', 'home-card-actions');
    if (!(st.features && st.features.transfer)) {
      title.textContent = 'Phone transfer is off';
      actions.append(homeBtn('secondary', 'Open Settings', () => showPage('settings')));
      kids.push(title, actions);
    } else if (st.server_error) {
      title.textContent = 'Phone transfer unavailable';
      kids.push(title);
    } else {
      const host = st.addresses && st.addresses[0] ? st.addresses[0].host : '';
      const net = el('p', 'home-card-note');
      const hostEl = el('span', null, host);
      hostEl.setAttribute('translate', 'no');
      net.append(hostEl, ' · ', el('span', null, isTailscale(host) ? 'Tailscale' : 'Home network'));
      const tls = st.tls || {};
      if (tls.https_only) net.append(' · ', el('span', null, 'Encrypted'));
      else if (tls.ready) net.append(' · ', el('span', null, 'Encryption available'));
      title.textContent = 'Ready for your phone';
      const n = el('span', 'home-num', String(receivedToday));
      n.setAttribute('translate', 'no');
      const count = el('p', 'home-card-stat');
      count.append(el('span', null, 'Received today'), ': ', n);
      actions.append(
        homeBtn('primary', 'Send to phone', () => showPage('transfer')),
        homeBtn('secondary', 'Show QR code', () => showPage('connect')),
      );
      kids.push(title, net, count, actions);
    }
    card.replaceChildren(...kids);
  }

  // Phone and drive load on their own, so a slow drive query never holds up the phone card.
  async function renderPhone() {
    if (!$('homePhone')) return;
    const seq = ++phoneSeq;
    const today = (await receivedRaw()).filter(e => {
      if (!e || !e.path) return false;
      const ms = normTs(e.time != null ? e.time : e.ts);
      return ms > 0 && new Date(ms).toDateString() === new Date().toDateString();
    }).length;
    if (seq !== phoneSeq) return;
    phoneCard(today);
    heroReady = true;
    syncHomeRows();
  }

  async function renderDrive() {
    if (!$('homeDrive')) return;
    const seq = ++driveSeq;
    let drives = [];
    if (App.api && typeof App.api.disk_drives === 'function') {
      try {
        const raw = await App.api.disk_drives();
        if (Array.isArray(raw)) drives = raw;
      } catch (e) {}
    }
    if (seq !== driveSeq) return;
    driveCard(drives);
  }

  function renderHero() { renderPhone(); renderDrive(); }
  // Called when the phone transfer state changes (core.js applyFeatures).
  App.renderHomeHero = () => { if (App.page === 'home') renderPhone(); };

  // ---------- pinned row: the pinned tools as chips (no API, rebuilt with the groups)
  function renderPinned() {
    const box = $('homePinned');
    if (!box || !App.getToolGroups) return;
    const items = App.getToolGroups().pinned.filter(tl => tl && toolEnabled(tl));
    box.replaceChildren();
    for (const tl of items) {
      const chip = el('button', 'home-tool-chip');
      chip.type = 'button';
      const ico = el('span', 'home-tool-ico');
      ico.append(icon(tl.icon));
      chip.append(ico, el('span', 'home-tool-name', tl.name));
      chip.onclick = () => showPage(tl.id);
      box.append(chip);
    }
    if (items.length) box.prepend(el('span', 'label', 'Pinned'));
    pinnedHas = items.length > 0;
  }

  // ---------- recent tools (hidden when empty on Day 1)
  function recordToolVisit(id) {
    if (!id || IGNORED_PAGES.has(id) || !toolMeta(id)) return;
    const list = readStore(TOOLS_KEY).filter(x => x && x.id && x.id !== id && !IGNORED_PAGES.has(x.id));
    list.unshift({ id, ts: Date.now() });
    writeStore(TOOLS_KEY, list.slice(0, 12));
  }
  App.recordToolVisit = recordToolVisit;

  function renderRecentTools() {
    const wrap = $('homeRecentToolsWrap');
    const box = $('homeRecentTools');
    if (!wrap || !box) return;
    box.replaceChildren();

    const stored = readStore(TOOLS_KEY)
      .filter(x => x && x.id && !IGNORED_PAGES.has(x.id))
      .map(x => ({ tl: toolMeta(x.id), ts: normTs(x.ts) }))
      .filter(x => toolEnabled(x.tl));

    const seen = new Set();
    const picks = [];
    for (const item of stored) {
      if (seen.has(item.tl.id)) continue;
      seen.add(item.tl.id);
      picks.push(item);
      if (picks.length >= 5) break;
    }

    wrap.hidden = picks.length === 0;
    for (const { tl, ts } of picks) {
      const chip = el('button', 'home-tool-chip');
      chip.type = 'button';
      const ico = el('span', 'home-tool-ico');
      ico.append(icon(tl.icon));
      const name = el('span', 'home-tool-name', tl.name);
      chip.append(ico, name);
      const age = shortAge(ts);
      if (age) {
        const ageEl = el('span', 'home-tool-age', age);
        ageEl.setAttribute('translate', 'no');
        chip.append(ageEl);
      }
      chip.onclick = () => showPage(tl.id);
      box.append(chip);
    }
    syncRecentWrap();
  }

  // ---------- recent files (Phone transfer + completed non-Vault jobs; hidden when empty)
  function recordJobOutputs(job) {
    if (!job || job.status !== 'done' || job.kind === 'vault') return;
    if (!Array.isArray(job.outputs) || !job.outputs.length) return;
    const source = JOB_SOURCES[job.kind] || 'Swiftlane';
    const now = Date.now();
    const list = readStore(FILES_KEY).filter(x => x && x.path && x.kind !== 'vault' && x.source !== 'Vault');
    const seen = new Set();
    const added = [];
    for (const out of job.outputs) {
      const path = typeof out === 'string' ? out : (out && out.path);
      if (!path) continue;
      const key = path.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const name = (typeof out === 'object' && out && out.name) || baseName(path);
      const size = (typeof out === 'object' && out && Number(out.size)) || 0;
      added.push({ name, path, size, ts: now, source });
    }
    if (!added.length) return;
    const merged = [...added, ...list.filter(x => !seen.has(String(x.path).toLowerCase()))].slice(0, 20);
    writeStore(FILES_KEY, merged);
    if (App.page === 'home') renderRecentFiles();
  }

  async function receivedRaw() {
    let raw = null;
    if (App.api && typeof App.api.get_received === 'function') {
      try {
        const res = await App.api.get_received();
        if (Array.isArray(res)) raw = res;
      } catch (e) {}
    }
    return raw || receivedLive;
  }

  async function fetchReceived() {
    return (await receivedRaw())
      .filter(e => e && e.path)
      .slice(0, 5)
      .map(e => ({
        name: e.name || baseName(e.path),
        path: e.path,
        size: Number(e.size) || 0,
        ts: normTs(e.time != null ? e.time : e.ts),
        source: 'Phone transfer',
      }));
  }

  async function renderRecentFiles() {
    const wrap = $('homeRecentFilesWrap');
    const box = $('homeRecentFiles');
    if (!wrap || !box) return;
    const seq = ++filesSeq;

    const received = await fetchReceived();
    if (seq !== filesSeq) return;

    const stored = readStore(FILES_KEY)
      .filter(x => x && x.path && x.kind !== 'vault' && x.source !== 'Vault')
      .map(x => ({
        name: x.name || baseName(x.path),
        path: x.path,
        size: Number(x.size) || 0,
        ts: normTs(x.ts),
        source: x.source || 'Swiftlane',
      }));

    const combined = [...received, ...stored].sort((a, b) => b.ts - a.ts);
    const seen = new Set();
    const top = [];
    for (const item of combined) {
      const key = String(item.path).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      top.push(item);
      if (top.length >= 4) break;
    }

    box.replaceChildren();
    wrap.hidden = top.length === 0;
    for (const item of top) {
      const row = el('div', 'home-file-row');
      row.setAttribute('role', 'button');
      row.tabIndex = 0;
      row.title = item.path;

      const k = kindOf(item.name);
      const badge = el('div', 'kind ' + k.cls, k.label);
      badge.setAttribute('translate', 'no');
      const meta = el('div', 'meta');
      const nameEl = el('div', 'name', item.name);
      nameEl.setAttribute('translate', 'no');
      const subText = item.size > 0 ? tr(item.source) + ' · ' + fmtSize(item.size) : tr(item.source);
      const subEl = el('div', 'sub', subText);
      subEl.setAttribute('translate', 'no');
      meta.append(nameEl, subEl);

      const reveal = miniBtn('folder', tr('Show in folder'), () => App.api.reveal_path(item.path));
      reveal.type = 'button';

      const open = () => App.api.open_path(item.path);
      row.onclick = open;
      row.onkeydown = e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      };

      row.append(badge, meta, reveal);
      box.append(row);
    }
    syncRecentWrap();
  }

  // ---------- tool directory: group tiles first, then the tools inside the group you open (mirrors sidebar groups)
  let openGroup = null;

  function toolTile(tl) {
    const on = toolEnabled(tl);
    const tile = el('button', 'home-tool' + (on ? '' : ' off'));
    tile.type = 'button';
    tile.append(icon(tl.icon), el('span', 'home-tool-label', tl.name), el('span', 'home-tool-desc', tl.desc));
    tile.title = on ? tl.desc : 'Switched off in Settings';
    tile.onclick = () => showPage(on ? tl.id : 'settings');
    tile.oncontextmenu = e => { if (App.toolMenu) App.toolMenu(e, tl.id); };
    return tile;
  }

  function setGroup(name) {
    openGroup = name;
    renderGroups();
    const first = $('homeGroups') && $('homeGroups').querySelector('button');
    if (first) first.focus();
  }

  function renderGroups() {
    const host = $('homeGroups');
    if (!host || !App.getToolGroups) return;
    const search = $('homeSearch');
    const q = search ? search.value.trim().toLowerCase() : '';
    renderPinned();
    const { pinned, folders } = App.getToolGroups();
    const sections = [];
    for (const f of folders) if (f.items.length) sections.push(f);
    if (openGroup && !sections.some(s => s.name === openGroup)) openGroup = null;

    host.replaceChildren();
    let shown = 0;

    if (q) {
      // Filtering skips the groups: every matching tool, once.
      const grid = el('div', 'home-tool-grid');
      const seen = new Set();
      for (const sec of [{ name: 'Pinned', builtIn: true, items: pinned }, ...sections]) {
        const secText = `${sec.builtIn ? tr(sec.name) : ''} ${sec.name}`.toLowerCase();
        for (const tl of sec.items) {
          if (!tl || seen.has(tl.id)) continue;
          const hay = `${tr(tl.name)} ${tl.name} ${tr(tl.desc)} ${tl.desc} ${tl.keys || ''} ${secText}`.toLowerCase();
          if (!hay.includes(q)) continue;
          seen.add(tl.id);
          grid.append(toolTile(tl));
          shown++;
        }
      }
      host.append(grid);
    } else if (openGroup) {
      const sec = sections.find(s => s.name === openGroup);
      const crumb = el('nav', 'home-crumb');
      crumb.setAttribute('aria-label', 'Where you are');
      const back = el('button', 'btn ghost home-back');
      back.type = 'button';
      back.append(icon('up'), el('span', null, 'Home'));
      back.title = 'Back to all groups (Esc)';
      back.onclick = () => setGroup(null);
      const here = el('h2', null, sec.name);
      here.setAttribute('translate', sec.builtIn ? 'yes' : 'no');
      crumb.append(back, el('span', 'home-crumb-sep', '›'), here);
      const grid = el('div', 'home-tool-grid');
      for (const tl of sec.items) grid.append(toolTile(tl));
      shown = sec.items.length;
      host.append(crumb, grid);
    } else {
      const grid = el('div', 'home-cat-grid');
      for (const sec of sections) {
        const tile = el('button', 'home-cat');
        tile.type = 'button';
        const icons = el('span', 'home-cat-icons');
        for (const tl of sec.items.slice(0, 4)) icons.append(icon(tl.icon));
        const name = el('span', 'home-cat-name', sec.name);
        name.setAttribute('translate', sec.builtIn ? 'yes' : 'no');
        const count = el('span', 'home-cat-count');
        const num = el('span', null, String(sec.items.length));
        num.setAttribute('translate', 'no');
        count.append(num, ' ', el('span', null, sec.items.length === 1 ? 'tool' : 'tools'));
        tile.append(icons, name, count);
        tile.onclick = () => setGroup(sec.name);
        grid.append(tile);
        shown++;
      }
      host.append(grid);
    }

    const empty = $('homeEmpty');
    if (empty) empty.hidden = shown > 0;
    syncRecentWrap();
    if (App.syncTabs) App.syncTabs();
  }
  App.renderHomeTools = renderGroups;
  // The top bar's folder tabs: open Home with one group (null = all groups).
  App.homeGroup = () => openGroup;
  App.openHomeGroup = name => { showPage('home'); setGroup(name); };

  // ---------- live events
  App.on('job', recordJobOutputs);

  App.on('received', data => {
    if (data && data.entry && data.entry.path) {
      const key = String(data.entry.path).toLowerCase();
      receivedLive = [data.entry, ...receivedLive.filter(e => e && String(e.path).toLowerCase() !== key)].slice(0, 20);
      if (App.page === 'home') { renderRecentFiles(); renderHero(); }
    }
  });

  // ---------- page lifecycle
  App.pages.home = {
    init() {
      receivedLive = Array.isArray(App.state && App.state.received) ? [...App.state.received] : [];

      const search = $('homeSearch');
      if (search) {
        search.oninput = renderGroups;
        search.onkeydown = e => {
          if (e.key === 'Escape' && search.value) {
            e.stopPropagation();
            search.value = '';
            renderGroups();
          } else if (e.key === 'Enter' && search.value.trim()) {
            const first = $('homeGroups') && $('homeGroups').querySelector('.home-tool:not(.off)');
            if (first) first.click();
          }
        };
      }

      // Esc inside a group goes back to the group tiles (the filter box handles its own Esc first).
      document.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || App.page !== 'home' || !openGroup || e.defaultPrevented) return;
        if (!$('palette').hidden || document.querySelector('.ctx-menu')) return;
        if (e.target.closest && e.target.closest('input, textarea, select') && e.target.id !== 'homeSearch') return;
        setGroup(null);
      });

      const news = $('homeWhatsNew');
      if (news) news.onclick = () => { showPage('settings'); $('updatesCard').scrollIntoView({ behavior: 'smooth', block: 'center' }); };

      renderRecentTools();
      renderRecentFiles();
      renderGroups();
      renderHero();

      setInterval(() => {
        if (App.page === 'home') {
          renderRecentTools();
          renderHero();
        }
      }, 60000);
    },

    show() {
      const search = $('homeSearch');
      if (search && search.value) search.value = '';
      openGroup = null;
      renderRecentTools();
      renderRecentFiles();
      renderGroups();
      renderHero();
    },

    relang() {
      renderRecentTools();
      renderRecentFiles();
      renderGroups();
      renderHero();
    },
  };
})();
