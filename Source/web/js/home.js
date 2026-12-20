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

  async function fetchReceived() {
    let raw = null;
    if (App.api && typeof App.api.get_received === 'function') {
      try {
        const res = await App.api.get_received();
        if (Array.isArray(res)) raw = res;
      } catch (e) {}
    }
    if (!raw) raw = receivedLive;
    return raw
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
    const { pinned, folders } = App.getToolGroups();
    const sections = [];
    if (pinned.length) sections.push({ name: 'Pinned', builtIn: true, items: pinned });
    for (const f of folders) if (f.items.length) sections.push(f);
    if (openGroup && !sections.some(s => s.name === openGroup)) openGroup = null;

    host.replaceChildren();
    let shown = 0;

    if (q) {
      // Filtering skips the groups: every matching tool, once.
      const grid = el('div', 'home-tool-grid');
      const seen = new Set();
      for (const sec of sections) {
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
      if (App.page === 'home') renderRecentFiles();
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

      setInterval(() => {
        if (App.page === 'home') {
          renderRecentTools();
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
    },

    relang() {
      renderRecentTools();
      renderRecentFiles();
      renderGroups();
    },
  };
})();
