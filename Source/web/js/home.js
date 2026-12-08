// Home screen: compact greeting & search, optional recent shortcuts, and grouped tool directory.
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

  function greetingPhrase() {
    const h = new Date().getHours();
    if (h >= 5 && h < 12) return 'Good morning';
    if (h >= 12 && h < 18) return 'Good afternoon';
    return 'Good evening';
  }

  function renderGreeting() {
    const g = $('homeGreeting');
    if (!g) return;
    const ver = App.state && App.state.version ? ' · v' + App.state.version : '';
    g.textContent = tr(greetingPhrase()) + ver;
  }

  function syncRecentWrap() {
    const wrap = $('homeRecentWrap');
    const tWrap = $('homeRecentToolsWrap');
    const fWrap = $('homeRecentFilesWrap');
    if (!wrap || !tWrap || !fWrap) return;
    const filtering = !!($('homeSearch') && $('homeSearch').value.trim());
    wrap.hidden = filtering || (tWrap.hidden && fWrap.hidden);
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
      const ico = el('span', 'home-tool-ico cat-' + (tl.cat || 'files'));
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

  // ---------- grouped tool directory (mirrors sidebar groups)
  function renderGroups() {
    const host = $('homeGroups');
    if (!host || !App.getToolGroups) return;
    const search = $('homeSearch');
    const q = search ? search.value.trim().toLowerCase() : '';
    const { pinned, folders } = App.getToolGroups();
    const sections = [];
    if (pinned.length) sections.push({ name: 'Pinned', builtIn: true, items: pinned });
    for (const f of folders) sections.push(f);

    host.replaceChildren();
    let totalShown = 0;

    for (const sec of sections) {
      const secMatchText = `${sec.builtIn ? tr(sec.name) : ''} ${sec.name}`.toLowerCase();
      const matched = [];
      for (const tl of sec.items) {
        if (!tl) continue;
        if (q) {
          const hay = `${tr(tl.name)} ${tl.name} ${tr(tl.desc)} ${tl.desc} ${tl.keys || ''} ${secMatchText}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        matched.push(tl);
      }
      if (!matched.length) continue;

      const group = el('section', 'home-group');
      const head = el('div', 'home-group-head');
      const title = el('h2', null, sec.name);
      title.setAttribute('translate', sec.builtIn ? 'yes' : 'no');
      const count = el('span', 'home-group-count', String(matched.length));
      count.setAttribute('translate', 'no');
      head.append(title, count);

      const grid = el('div', 'tool-grid');
      for (const tl of matched) {
        const on = toolEnabled(tl);
        const tile = el('div', 'tool-tile card' + (on ? '' : ' off'));
        tile.setAttribute('role', 'button');
        tile.tabIndex = 0;

        const top = el('div', 'tt-top');
        const ic = el('div', 'tt-icon cat-' + (tl.cat || 'files'));
        ic.append(icon(tl.icon));
        const pinnedNow = App.isToolPinned && App.isToolPinned(tl.id);
        const pin = el('button', 'mini tt-pin' + (pinnedNow ? ' pinned' : ''));
        pin.type = 'button';
        pin.title = pinnedNow ? 'Unpin from the top of the sidebar' : 'Pin to the top of the sidebar';
        pin.setAttribute('aria-label', pin.title);
        pin.append(icon('star'));
        pin.onclick = e => {
          e.stopPropagation();
          if (App.toggleToolPin) App.toggleToolPin(tl.id);
        };
        top.append(ic, pin);

        const openTile = () => showPage(on ? tl.id : 'settings');
        tile.append(top, el('b', null, tl.name), el('small', null, on ? tl.desc : 'Switched off in Settings'));
        tile.onclick = openTile;
        tile.onkeydown = e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openTile();
          }
        };
        grid.append(tile);
        totalShown++;
      }

      group.append(head, grid);
      host.append(group);
    }

    const empty = $('homeEmpty');
    if (empty) empty.hidden = totalShown > 0;
    syncRecentWrap();
  }
  App.renderHomeTools = renderGroups;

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
            const first = $('homeGroups') && $('homeGroups').querySelector('.tool-tile:not(.off)');
            if (first) first.click();
          }
        };
      }

      const kbdBtn = $('homeSearchKbd');
      if (kbdBtn) kbdBtn.onclick = () => { if (App.openPalette) App.openPalette(); };

      renderGreeting();
      renderRecentTools();
      renderRecentFiles();
      renderGroups();

      setInterval(() => {
        if (App.page === 'home') {
          renderGreeting();
          renderRecentTools();
        }
      }, 60000);
    },

    show() {
      const search = $('homeSearch');
      if (search && search.value) search.value = '';
      renderGreeting();
      renderRecentTools();
      renderRecentFiles();
      renderGroups();
    },

    relang() {
      renderGreeting();
      renderRecentTools();
      renderRecentFiles();
      renderGroups();
    },
  };
})();
