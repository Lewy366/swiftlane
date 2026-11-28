// Storage & Cleanup: Quick clean, Downloads, and Steam Games tabs inside #page-diskmap.
// DiskCleaner-inspired columnar DataGrid tables with section-header select-all checkboxes,
// table-header select-all checkboxes (with indeterminate state), Shift+Click range select,
// Ctrl+Click toggle, Ctrl+A select-all, live Before -> After gauge, pinned bottom action bar,
// and collapsible Activity log.
// Pairs with Rust/src/tools/cleaner.rs (clean_scan, clean_run, clean_open, clean_reveal).
(() => {
  let initialized = false;
  let mode = 'map';
  let data = null;
  let loading = false;
  let cleaning = false;
  const selected = new Set();
  const rowRefs = new Map();     // id -> { row, cb, item }
  const groupChecks = new Map(); // groupKey -> { cb, ids }
  const visualOrder = { quick: [], downloads: [] };
  const lastAnchor = {
    quick: { id: null, checked: true },
    downloads: { id: null, checked: true },
  };
  const logEntries = [];

  // Sort state for Downloads and Games tables
  const dlSort = { key: 'size', dir: -1 };
  const gameSort = { key: 'size', dir: -1 };

  const tr = s => (typeof t === 'function' ? t(s) : s);

  function fmtDate(sec) {
    if (!sec) return '';
    try {
      return new Date(sec * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    } catch (_) {
      return new Date(sec * 1000).toLocaleDateString();
    }
  }

  function timeStamp() {
    const now = new Date();
    return [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map(n => String(n).padStart(2, '0'))
      .join(':');
  }

  function addLog(msg, level) {
    logEntries.unshift({ ts: timeStamp(), msg, level: level || '' });
    if (logEntries.length > 80) logEntries.length = 80;
    renderLog();
  }

  function renderLog() {
    const body = $('clLogBody');
    const count = $('clLogCount');
    if (count) {
      count.textContent = `${logEntries.length} ${logEntries.length === 1 ? tr('entry') : tr('entries')}`;
    }
    if (!body) return;
    body.replaceChildren();
    if (!logEntries.length) {
      const empty = el('div', 'cl-log-line');
      empty.append(el('span', 'cl-log-ts', '--:--:--'), el('span', 'cl-log-msg', tr('No cleanup actions yet.')));
      body.append(empty);
      return;
    }
    for (const entry of logEntries) {
      const line = el('div', 'cl-log-line');
      const ts = el('span', 'cl-log-ts', entry.ts);
      ts.setAttribute('translate', 'no');
      const msg = el('span', 'cl-log-msg' + (entry.level ? ' ' + entry.level : ''), entry.msg);
      line.append(ts, msg);
      body.append(line);
    }
  }

  function cleanableItems() {
    const out = [];
    if (!data) return out;
    for (const q of (data.quick || [])) {
      if (q.kind === 'empty_cache' || q.kind === 'recycle') out.push(q);
    }
    for (const d of (data.downloads || [])) {
      out.push({ ...d, _source: 'downloads', kind_clean: 'recycle' });
    }
    return out;
  }

  function pruneSelection() {
    const valid = new Set(cleanableItems().map(i => i.id));
    for (const id of [...selected]) {
      if (!valid.has(id)) selected.delete(id);
    }
    if (lastAnchor.quick.id && !valid.has(lastAnchor.quick.id)) lastAnchor.quick.id = null;
    if (lastAnchor.downloads.id && !valid.has(lastAnchor.downloads.id)) lastAnchor.downloads.id = null;
  }

  function selectionStats() {
    let count = 0;
    let bytes = 0;
    let recycleCount = 0;
    let cacheCount = 0;
    for (const item of cleanableItems()) {
      if (!selected.has(item.id)) continue;
      count++;
      bytes += item.size || 0;
      if (item.kind === 'empty_cache') cacheCount++;
      else recycleCount++;
    }
    return { count, bytes, recycleCount, cacheCount };
  }

  function syncCheckboxTriState(cb, ids) {
    if (!cb) return;
    const total = ids.length;
    if (!total) {
      cb.disabled = true;
      cb.checked = false;
      cb.indeterminate = false;
      return;
    }
    let ticked = 0;
    for (let i = 0; i < total; i++) {
      if (selected.has(ids[i])) ticked++;
    }
    cb.disabled = false;
    cb.checked = ticked === total;
    cb.indeterminate = ticked > 0 && ticked < total;
  }

  function syncMasterCheckboxes() {
    syncCheckboxTriState($('clQuickAll'), visualOrder.quick);
    syncCheckboxTriState($('clDlAll'), visualOrder.downloads);
    for (const { cb, ids } of groupChecks.values()) {
      syncCheckboxTriState(cb, ids);
    }
  }

  function setCheckedBatch(ids, checked) {
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (checked) selected.add(id);
      else selected.delete(id);
      const ref = rowRefs.get(id);
      if (ref) {
        if (ref.cb) ref.cb.checked = checked;
        ref.row.classList.toggle('cl-selected', checked);
      }
    }
    syncMasterCheckboxes();
    updateSpaceBar();
  }

  function setChecked(id, checked) {
    setCheckedBatch([id], checked);
  }

  function toggleGroupIds(ids) {
    if (!ids.length) return;
    const allTicked = ids.every(id => selected.has(id));
    setCheckedBatch(ids, !allTicked);
  }

  function handleRowSelect(tableKey, itemId, event, fromCheckbox) {
    const order = visualOrder[tableKey] || [];
    const anchor = lastAnchor[tableKey];

    if (event && event.shiftKey) {
      if (window.getSelection) {
        try { window.getSelection().removeAllRanges(); } catch (_) {}
      }
      const toIdx = order.indexOf(itemId);
      const fromIdx = anchor.id ? order.indexOf(anchor.id) : -1;
      if (fromIdx !== -1 && toIdx !== -1) {
        const targetState = anchor.checked !== undefined ? anchor.checked : true;
        const lo = Math.min(fromIdx, toIdx);
        const hi = Math.max(fromIdx, toIdx);
        setCheckedBatch(order.slice(lo, hi + 1), targetState);
        return;
      }
    }

    const nextState = fromCheckbox && event && event.target
      ? !!event.target.checked
      : !selected.has(itemId);
    setChecked(itemId, nextState);
    anchor.id = itemId;
    anchor.checked = nextState;
  }

  function updateTabBadges() {
    const bQuick = $('stBadgeQuick');
    const bDl = $('stBadgeDownloads');
    const bGames = $('stBadgeGames');
    if (!data) {
      if (bQuick) bQuick.hidden = true;
      if (bDl) bDl.hidden = true;
      if (bGames) bGames.hidden = true;
      return;
    }

    const safeBytes = (data.quick || [])
      .filter(q => q.group === 'safe' && (q.kind === 'empty_cache' || q.kind === 'recycle'))
      .reduce((a, q) => a + (q.size || 0), 0);
    if (bQuick) {
      if (safeBytes > 0) {
        bQuick.hidden = false;
        bQuick.textContent = fmtSize(safeBytes);
      } else {
        bQuick.hidden = true;
      }
    }

    const dls = data.downloads || [];
    if (bDl) {
      if (dls.length > 0) {
        bDl.hidden = false;
        bDl.textContent = String(dls.length);
      } else {
        bDl.hidden = true;
      }
    }

    const games = data.games || [];
    if (bGames) {
      if (games.length > 0) {
        bGames.hidden = false;
        bGames.textContent = String(games.length);
      } else {
        bGames.hidden = true;
      }
    }
  }

  function updateSpaceBar() {
    const freeEl = $('clFreeText');
    const afterEl = $('clAfterText');
    const hintEl = $('clAfterHint');
    const barUsed = $('clBarUsed');
    const barSel = $('clBarSel');
    const barFree = $('clBarFree');
    const removeBtn = $('clRemoveBtn');
    const refreshBtn = $('clRefresh');
    const selSummary = $('clSelSummary');
    const selSub = $('clSelSub');

    if (refreshBtn) refreshBtn.disabled = loading || cleaning;

    const { count, bytes } = selectionStats();
    const onGames = mode === 'games';

    if (removeBtn) {
      removeBtn.hidden = onGames;
      removeBtn.disabled = loading || cleaning || count === 0;
      removeBtn.replaceChildren(
        icon('trash'),
        document.createTextNode(
          cleaning
            ? ' ' + tr('Removing…')
            : count > 0
              ? ` ${tr('Remove ticked')} (${count.toLocaleString()} · ${fmtSize(bytes)})`
              : ' ' + tr('Remove ticked items…')
        )
      );
    }

    if (selSummary && selSub) {
      if (onGames) {
        const games = (data && data.games) || [];
        const totalGames = games.reduce((a, g) => a + (g.size || 0), 0);
        selSummary.classList.remove('has-sel');
        selSummary.textContent = loading && !data
          ? tr('Scanning Steam libraries…')
          : games.length
            ? `${games.length.toLocaleString()} ${games.length === 1 ? tr('Steam game') : tr('Steam games')} · ${fmtSize(totalGames)}`
            : tr('No Steam games found');
        selSub.textContent = tr('Use Uninstall on any game row to remove it cleanly through Steam');
      } else if (count > 0) {
        selSummary.classList.add('has-sel');
        selSummary.textContent = `${count.toLocaleString()} ${tr('ticked')} · ${tr('frees about')} ${fmtSize(bytes)}`;
        selSub.textContent = tr('Nothing is removed until you click Remove and confirm');
      } else {
        selSummary.classList.remove('has-sel');
        selSummary.textContent = tr('Nothing ticked yet');
        selSub.textContent = tr('Everything unticked stays untouched');
      }
    }

    if (!data || !data.drive) {
      if (freeEl) freeEl.textContent = loading ? tr('Measuring storage…') : '';
      if (afterEl) { afterEl.textContent = ''; afterEl.hidden = true; }
      if (hintEl) {
        hintEl.hidden = false;
        hintEl.textContent = onGames ? tr('Uninstall games via Steam below to free space') : tr('Tick items below to preview space recovered');
      }
      if (barUsed) barUsed.style.flexBasis = '0%';
      if (barSel) barSel.style.flexBasis = '0%';
      if (barFree) barFree.style.flexBasis = '100%';
      return;
    }

    const d = data.drive;
    const label = (d.path || 'C:').replace(/\\+$/, '');
    const total = d.total || 0;
    const free = d.free || 0;
    const used = d.used != null ? d.used : Math.max(0, total - free);

    if (freeEl) {
      freeEl.replaceChildren();
      const chip = el('span', 'cl-drive-chip', label);
      chip.setAttribute('translate', 'no');
      freeEl.append(
        chip,
        document.createTextNode(`${tr('has')} ${fmtSize(free)} ${tr('free of')} ${fmtSize(total)}`)
      );
    }

    const clampedSel = Math.min(used, bytes);
    const remUsed = Math.max(0, used - clampedSel);
    const pUsed = total > 0 ? (remUsed / total) * 100 : 0;
    const pSel = total > 0 ? (clampedSel / total) * 100 : 0;
    const pFree = total > 0 ? Math.max(0, 100 - pUsed - pSel) : 100;

    if (barUsed) barUsed.style.flexBasis = pUsed.toFixed(2) + '%';
    if (barSel) barSel.style.flexBasis = pSel.toFixed(2) + '%';
    if (barFree) barFree.style.flexBasis = pFree.toFixed(2) + '%';

    if (afterEl && hintEl) {
      if (count > 0 && bytes > 0 && !onGames) {
        const afterFree = free + bytes;
        const afterPct = total > 0 ? Math.round((afterFree / total) * 100) : 0;
        afterEl.hidden = false;
        hintEl.hidden = true;
        afterEl.textContent = `${tr('After removing')}: ${fmtSize(afterFree)} ${tr('free')} (${afterPct}% · +${fmtSize(bytes)})`;
      } else {
        afterEl.hidden = true;
        afterEl.textContent = '';
        hintEl.hidden = false;
        hintEl.textContent = onGames
          ? tr('Uninstall games via Steam below to free space')
          : tr('Tick items below to preview space recovered');
      }
    }
  }

  function emptyTableRow(colspan, text, showSpinner) {
    const trEl = el('tr');
    const td = el('td', 'cl-empty-cell');
    td.colSpan = colspan;
    if (showSpinner) td.append(el('span', 'spinner'));
    td.append(document.createTextNode(text));
    trEl.append(td);
    return trEl;
  }

  function focusTableWrap(node) {
    const wrap = node && node.closest ? node.closest('.cl-table-wrap') : null;
    if (wrap && wrap.focus) {
      try { wrap.focus({ preventScroll: true }); } catch (_) {}
    }
  }

  // ---------- Quick Clean Columnar DataGrid ----------

  function renderQuick() {
    const tbody = $('clQuickList');
    if (!tbody) return;
    tbody.replaceChildren();
    groupChecks.clear();
    visualOrder.quick = [];

    if (loading && !data) {
      tbody.append(emptyTableRow(5, tr('Measuring caches and leftover folders…'), true));
      syncMasterCheckboxes();
      return;
    }

    const items = (data && data.quick) || [];
    if (!items.length) {
      tbody.append(emptyTableRow(5, tr('Nothing found to clean right now.'), false));
      syncMasterCheckboxes();
      return;
    }

    const groups = [
      {
        key: 'safe',
        title: `1 · ${tr('Safe to clear')}`,
        desc: tr('Temporary caches apps rebuild automatically'),
        badgeCls: 'dm-adv-safe',
        badge: tr('Safe'),
      },
      {
        key: 'consider',
        title: `2 · ${tr('Probably not needed')}`,
        desc: tr('Older caches, leftover folders, or Windows tools to review'),
        badgeCls: 'dm-adv-consider',
        badge: tr('Review'),
      },
    ];

    for (const grp of groups) {
      const members = items
        .filter(i => i.group === grp.key)
        .slice()
        .sort((a, b) => {
          const aOpen = a.kind === 'open' ? 1 : 0;
          const bOpen = b.kind === 'open' ? 1 : 0;
          if (aOpen !== bOpen) return aOpen - bOpen;
          return (b.size || 0) - (a.size || 0);
        });
      if (!members.length) continue;

      const cleanableIds = members
        .filter(m => m.kind === 'empty_cache' || m.kind === 'recycle')
        .map(m => m.id);
      const groupBytes = members.reduce((acc, m) => acc + (m.kind === 'open' ? 0 : (m.size || 0)), 0);

      // Section header row with aligned master checkbox in column 1
      const gTr = el('tr', 'cl-group-row' + (cleanableIds.length ? ' cl-group-clickable' : ''));
      gTr.dataset.group = grp.key;
      const gCheckTd = el('td', 'td-check cl-group-check-cell');
      if (cleanableIds.length) {
        const gCb = el('input', 'cl-check cl-group-check');
        gCb.type = 'checkbox';
        gCb.dataset.groupCheck = grp.key;
        gCb.title = `${tr('Select or deselect all in')} ${grp.title}`;
        gCb.setAttribute('aria-label', `${tr('Select all in')} ${grp.title}`);
        gCb.onclick = e => {
          e.stopPropagation();
          toggleGroupIds(cleanableIds);
        };
        gCheckTd.append(gCb);
        groupChecks.set(grp.key, { cb: gCb, ids: cleanableIds });
        gTr.onclick = () => {
          focusTableWrap(gTr);
          toggleGroupIds(cleanableIds);
        };
      }

      const gTd = el('td');
      gTd.colSpan = 4;
      const gInner = el('div', 'cl-group-inner');
      gInner.append(
        el('span', 'cl-group-title-text', grp.title),
        el('span', 'dm-adv-tag ' + grp.badgeCls, grp.badge),
        el('span', 'cl-group-desc', grp.desc)
      );
      if (groupBytes > 0) {
        const tot = el('span', 'cl-group-total', fmtSize(groupBytes));
        tot.setAttribute('translate', 'no');
        gInner.append(tot);
      }
      gTd.append(gInner);
      gTr.append(gCheckTd, gTd);
      tbody.append(gTr);

      for (const item of members) {
        const cleanable = item.kind === 'empty_cache' || item.kind === 'recycle';
        if (cleanable) visualOrder.quick.push(item.id);

        const trEl = el('tr', 'cl-row' + (cleanable ? ' cl-clickable' : '') + (cleanable && selected.has(item.id) ? ' cl-selected' : ''));
        trEl.dataset.id = item.id;
        if (item.path) trEl.title = item.path;

        // Col 1: Remove checkbox (blank for `open` tools)
        const tdCheck = el('td', 'td-check');
        let cb = null;
        if (cleanable) {
          cb = el('input', 'cl-check');
          cb.type = 'checkbox';
          cb.checked = selected.has(item.id);
          cb.setAttribute('aria-label', item.name);
          cb.onmousedown = e => { if (e.shiftKey) e.preventDefault(); };
          cb.onclick = e => {
            e.stopPropagation();
            handleRowSelect('quick', item.id, e, true);
          };
          tdCheck.append(cb);
          trEl.onmousedown = e => { if (e.shiftKey) e.preventDefault(); };
          trEl.onclick = e => {
            focusTableWrap(trEl);
            handleRowSelect('quick', item.id, e, false);
          };
        }

        // Col 2: What
        const tdWhat = el('td');
        const whatEl = el('div', 'cl-what');
        if (item.id && item.id.startsWith('steamleft-')) {
          const prefix = 'Leftover game folder: ';
          if (item.name.startsWith(prefix)) {
            const folderName = el('span', null, item.name.slice(prefix.length));
            folderName.setAttribute('translate', 'no');
            whatEl.append(document.createTextNode(tr('Leftover game folder') + ': '), folderName);
          } else {
            whatEl.textContent = item.name;
            whatEl.setAttribute('translate', 'no');
          }
        } else {
          whatEl.textContent = tr(item.name);
        }
        tdWhat.append(whatEl);

        // Col 3: Size
        const tdSize = el('td', 'cl-size' + (item.kind === 'open' ? ' muted' : ''));
        tdSize.setAttribute('translate', 'no');
        tdSize.textContent = item.kind === 'open' ? '—' : fmtSize(item.size || 0);

        // Col 4: Details
        const tdDetail = el('td');
        tdDetail.append(el('div', 'cl-detail', tr(item.detail || '')));

        // Col 5: Action
        const tdAct = el('td', 'cl-acts-cell');
        const actInner = el('div', 'cl-acts-inner');
        if (cleanable && item.path) {
          actInner.append(miniBtn('folder', tr('Show in File Explorer'), () => App.api.clean_reveal(item.id)));
        } else if (item.kind === 'open') {
          const btn = el('button', 'btn small', tr(item.button || 'Open'));
          btn.onclick = e => {
            e.stopPropagation();
            App.api.clean_open(item.id, 'primary');
            addLog(`${tr('Opened')} ${tr(item.name)}`);
          };
          actInner.append(btn);
        }
        tdAct.append(actInner);

        trEl.append(tdCheck, tdWhat, tdSize, tdDetail, tdAct);
        tbody.append(trEl);

        if (cleanable) rowRefs.set(item.id, { row: trEl, cb, item });
      }
    }

    syncMasterCheckboxes();
  }

  // ---------- Downloads Sortable Columnar DataGrid ----------

  function downloadKindLabel(kind) {
    if (kind === 'archive') return tr('Archive');
    if (kind === 'installer') return tr('Installer');
    if (kind === 'folder') return tr('Folder');
    return tr('File');
  }

  function updateSortHeaders(attrName, state) {
    document.querySelectorAll(`[${attrName}]`).forEach(btn => {
      const key = btn.getAttribute(attrName);
      const on = key === state.key;
      btn.classList.toggle('on', on);
      const arrow = btn.querySelector('.cl-sort-arrow');
      if (arrow) arrow.textContent = on ? (state.dir < 0 ? '▼' : '▲') : '';
    });
  }

  function renderDownloads() {
    const tbody = $('clDlList');
    if (!tbody) return;
    tbody.replaceChildren();
    visualOrder.downloads = [];
    updateSortHeaders('data-dl-sort', dlSort);

    if (loading && !data) {
      tbody.append(emptyTableRow(6, tr('Scanning Downloads…'), true));
      syncMasterCheckboxes();
      return;
    }

    const raw = (data && data.downloads) || [];
    if (!raw.length) {
      tbody.append(emptyTableRow(6, tr('Your Downloads folder is empty.'), false));
      syncMasterCheckboxes();
      return;
    }

    const items = raw.slice().sort((a, b) => {
      const k = dlSort.key;
      let cmp = 0;
      if (k === 'name') cmp = String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
      else if (k === 'kind') cmp = String(a.kind || '').localeCompare(String(b.kind || ''));
      else if (k === 'modified') cmp = (a.modified || 0) - (b.modified || 0);
      else cmp = (a.size || 0) - (b.size || 0);
      return cmp * dlSort.dir;
    });

    for (const item of items) {
      visualOrder.downloads.push(item.id);
      const trEl = el('tr', 'cl-row cl-clickable' + (selected.has(item.id) ? ' cl-selected' : ''));
      trEl.dataset.id = item.id;
      if (item.path) trEl.title = item.path;

      // Col 1: Remove
      const tdCheck = el('td', 'td-check');
      const cb = el('input', 'cl-check');
      cb.type = 'checkbox';
      cb.checked = selected.has(item.id);
      cb.setAttribute('aria-label', item.name);
      cb.onmousedown = e => { if (e.shiftKey) e.preventDefault(); };
      cb.onclick = e => {
        e.stopPropagation();
        handleRowSelect('downloads', item.id, e, true);
      };
      tdCheck.append(cb);

      // Col 2: Name
      const tdName = el('td');
      const nameEl = el('div', 'cl-what', item.name);
      nameEl.setAttribute('translate', 'no');
      tdName.append(nameEl);

      // Col 3: Size
      const tdSize = el('td', 'cl-size', fmtSize(item.size || 0));
      tdSize.setAttribute('translate', 'no');

      // Col 4: Changed
      const tdDate = el('td', 'cl-date', fmtDate(item.modified) || '—');
      tdDate.setAttribute('translate', 'no');

      // Col 5: Type
      const tdType = el('td');
      tdType.append(el('span', 'cl-tag cl-tag-' + (item.kind || 'file'), downloadKindLabel(item.kind)));

      // Col 6: Action
      const tdAct = el('td', 'cl-acts-cell');
      const actInner = el('div', 'cl-acts-inner');
      actInner.append(miniBtn('open', tr('Show in File Explorer'), () => App.api.clean_reveal(item.id)));
      tdAct.append(actInner);

      trEl.onmousedown = e => { if (e.shiftKey) e.preventDefault(); };
      trEl.onclick = e => {
        focusTableWrap(trEl);
        handleRowSelect('downloads', item.id, e, false);
      };
      trEl.ondblclick = e => {
        e.stopPropagation();
        App.api.clean_reveal(item.id);
      };

      trEl.append(tdCheck, tdName, tdSize, tdDate, tdType, tdAct);
      tbody.append(trEl);
      rowRefs.set(item.id, { row: trEl, cb, item });
    }

    syncMasterCheckboxes();
  }

  // ---------- Steam Games Sortable Columnar DataGrid ----------

  function renderGames() {
    const tbody = $('clGamesList');
    const empty = $('clGamesEmpty');
    const table = $('clGamesTable');
    if (!tbody) return;
    tbody.replaceChildren();
    updateSortHeaders('data-game-sort', gameSort);

    if (loading && !data) {
      if (empty) empty.hidden = true;
      if (table) table.hidden = false;
      tbody.append(emptyTableRow(5, tr('Scanning Steam libraries…'), true));
      return;
    }

    const raw = (data && data.games) || [];
    if (empty) empty.hidden = raw.length > 0;
    if (table) table.hidden = raw.length === 0;
    if (!raw.length) return;

    const games = raw.slice().sort((a, b) => {
      const k = gameSort.key;
      let cmp = 0;
      if (k === 'name') cmp = String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
      else if (k === 'drive') cmp = String(a.drive || '').localeCompare(String(b.drive || ''));
      else if (k === 'last_played') cmp = (a.last_played || 0) - (b.last_played || 0);
      else cmp = (a.size || 0) - (b.size || 0);
      return cmp * gameSort.dir;
    });

    for (const g of games) {
      const trEl = el('tr', 'cl-row');
      if (g.path) trEl.title = g.path;

      // Col 1: Game
      const tdName = el('td');
      const nameEl = el('div', 'cl-what', g.name);
      nameEl.setAttribute('translate', 'no');
      tdName.append(nameEl);

      // Col 2: Size
      const tdSize = el('td', 'cl-size', fmtSize(g.size || 0));
      tdSize.setAttribute('translate', 'no');

      // Col 3: Last played
      const tdPlayed = el('td', 'cl-date left');
      if (g.last_played) {
        tdPlayed.textContent = fmtDate(g.last_played);
        tdPlayed.setAttribute('translate', 'no');
      } else {
        tdPlayed.textContent = tr('Never');
      }

      // Col 4: Drive
      const tdDrive = el('td', 'cl-drive-cell');
      if (g.drive) {
        const drv = el('span', 'cl-drive-badge', g.drive);
        drv.setAttribute('translate', 'no');
        tdDrive.append(drv);
      } else {
        tdDrive.textContent = '—';
      }

      // Col 5: Actions
      const tdAct = el('td', 'cl-acts-cell');
      const actInner = el('div', 'cl-acts-inner');
      const uninstallBtn = el('button', 'btn small danger', tr('Uninstall…'));
      uninstallBtn.onclick = e => {
        e.stopPropagation();
        App.api.clean_open(g.id, 'primary');
        addLog(`${tr('Opened Steam uninstall prompt for')} ${g.name}`);
      };
      const steamBtn = el('button', 'btn small ghost', tr('Open in Steam'));
      steamBtn.onclick = e => {
        e.stopPropagation();
        App.api.clean_open(g.id, 'secondary');
      };
      actInner.append(uninstallBtn, steamBtn);
      if (g.path) {
        actInner.append(miniBtn('folder', tr('Show in File Explorer'), () => App.api.clean_reveal(g.id)));
      }
      tdAct.append(actInner);

      trEl.append(tdName, tdSize, tdPlayed, tdDrive, tdAct);
      tbody.append(trEl);
    }
  }

  function renderAll() {
    rowRefs.clear();
    pruneSelection();
    renderQuick();
    renderDownloads();
    renderGames();
    updateTabBadges();
    updateSpaceBar();
  }

  // ---------- Scan & Cleanup Execution ----------

  async function scan() {
    if (loading || !App.api || !App.api.clean_scan) return;
    loading = true;
    renderAll();
    try {
      const res = await App.api.clean_scan();
      if (res && res.error) {
        toast(res.error);
        addLog(res.error, 'err');
      } else if (res) {
        data = res;
        const safeBytes = (res.quick || [])
          .filter(q => q.group === 'safe' && (q.kind === 'empty_cache' || q.kind === 'recycle'))
          .reduce((a, q) => a + (q.size || 0), 0);
        const dlCount = (res.downloads || []).length;
        const gameCount = (res.games || []).length;
        addLog(`${tr('Measured storage')}: ${fmtSize(safeBytes)} ${tr('safe to clear')}, ${dlCount} ${tr('Downloads')}, ${gameCount} ${tr('Games')}`);
      }
    } catch (e) {
      toast(tr('Could not measure storage right now.'));
      addLog(tr('Could not measure storage right now.'), 'err');
    } finally {
      loading = false;
      renderAll();
    }
  }

  async function runClean() {
    if (cleaning || loading || !App.api || !App.api.clean_run) return;
    const ids = [...selected];
    const { count, bytes, recycleCount, cacheCount } = selectionStats();
    if (!count) return;

    const lines = [
      `${tr('Remove')} ${count.toLocaleString()} ${count === 1 ? tr('ticked item') : tr('ticked items')} (~${fmtSize(bytes)})?`,
    ];
    if (recycleCount > 0) {
      lines.push(tr('Downloads and leftover game folders are moved to the Recycle Bin so you can restore them later.'));
    }
    if (cacheCount > 0) {
      lines.push(tr('Cache folders are cleared safely in place; any files currently in use are skipped.'));
    }
    if (!confirm(lines.join('\n\n'))) return;

    cleaning = true;
    const logPanel = $('clLogPanel');
    if (logPanel) logPanel.open = true;
    addLog(`${tr('Removing')} ${count.toLocaleString()} ${count === 1 ? tr('item') : tr('items')} (~${fmtSize(bytes)})…`);
    updateSpaceBar();

    try {
      const res = await App.api.clean_run(ids);
      if (!res || res.error) {
        const errText = (res && res.error) || tr('Cleanup failed.');
        toast(errText);
        addLog(errText, 'err');
        return;
      }
      selected.clear();
      if (res.scan) data = res.scan;
      renderAll();

      if (Array.isArray(res.results)) {
        for (const r of res.results) {
          if (r.freed > 0 && r.failed > 0) {
            addLog(`${r.name}: ${tr('Freed')} ${fmtSize(r.freed)} (${r.failed} ${tr('skipped or in use')})`, 'warn');
          } else if (r.freed > 0) {
            addLog(`${r.name}: ${tr('Freed')} ${fmtSize(r.freed)}`, 'ok');
          } else if (r.failed > 0) {
            addLog(`${r.name}: ${r.error || tr('Some items could not be removed because they are in use.')}`, 'warn');
          }
        }
      }

      const freed = res.freed || 0;
      const failed = res.failed || 0;
      if (freed > 0 && failed > 0) {
        const msg = `${tr('Freed')} ${fmtSize(freed)} (${failed.toLocaleString()} ${tr('skipped or in use')})`;
        toast(msg);
        addLog(msg, 'warn');
      } else if (freed > 0) {
        const msg = `${tr('Freed')} ${fmtSize(freed)}`;
        toast(msg);
        addLog(msg, 'ok');
      } else if (failed > 0) {
        const msg = res.first_error || tr('Some items could not be removed because they are in use.');
        toast(msg);
        addLog(msg, 'warn');
      } else {
        const msg = tr('Nothing needed removing.');
        toast(msg);
        addLog(msg);
      }
    } catch (e) {
      toast(tr('Cleanup failed.'));
      addLog(tr('Cleanup failed.'), 'err');
    } finally {
      cleaning = false;
      updateSpaceBar();
    }
  }

  function applyMode(next) {
    mode = next || 'map';
    const tabs = $('stModeTabs');
    if (tabs) {
      tabs.querySelectorAll('button[data-v]').forEach(btn => {
        const on = btn.dataset.v === mode;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    }

    const panels = {
      map: $('diskTabMap'),
      quick: $('diskTabQuick'),
      downloads: $('diskTabDownloads'),
      games: $('diskTabGames'),
    };
    for (const [k, node] of Object.entries(panels)) {
      if (node) node.hidden = k !== mode;
    }

    const card = $('clSpaceCard');
    if (card) card.hidden = mode === 'map';
    const dock = $('clBottomDock');
    if (dock) dock.hidden = mode === 'map';

    if (mode !== 'map' && !data && !loading) {
      scan();
    } else if (mode !== 'map') {
      updateSpaceBar();
    } else if (App.pages && App.pages.diskmap && App.pages.diskmap.show) {
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    }
  }

  function tickQuickSafe() {
    if (!data || !data.quick) return;
    const ids = data.quick
      .filter(item => item.group === 'safe' && (item.kind === 'empty_cache' || item.kind === 'recycle'))
      .map(item => item.id);
    setCheckedBatch(ids, true);
  }

  function untickQuick() {
    setCheckedBatch(visualOrder.quick, false);
  }

  function tickDownloadsKind(kind) {
    if (!data || !data.downloads) return;
    const ids = data.downloads.filter(item => item.kind === kind).map(item => item.id);
    setCheckedBatch(ids, true);
  }

  function untickDownloads() {
    setCheckedBatch(visualOrder.downloads, false);
  }

  function handleKeyDown(e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    if (String(e.key || '').toLowerCase() !== 'a') return;
    const page = $('page-diskmap');
    if (!page || page.hidden) return;
    if (mode !== 'quick' && mode !== 'downloads') return;

    const active = document.activeElement;
    if (!active || !active.closest) return;
    const targetPane = mode === 'quick' ? '#diskTabQuick .cl-table-wrap' : '#diskTabDownloads .cl-table-wrap';
    if (!active.closest(targetPane)) return;
    if (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(active.tagName) || active.isContentEditable) return;

    const ids = visualOrder[mode] || [];
    if (!ids.length) return;
    e.preventDefault();
    setCheckedBatch(ids, true);
  }

  function initCleaner() {
    if (initialized) return;
    const tabs = $('stModeTabs');
    if (!tabs) return;
    initialized = true;

    bindSeg('stModeTabs', v => applyMode(v));

    const refreshBtn = $('clRefresh');
    if (refreshBtn) refreshBtn.onclick = () => scan();

    const removeBtn = $('clRemoveBtn');
    if (removeBtn) removeBtn.onclick = () => runClean();

    const selSafe = $('clSelSafe');
    if (selSafe) selSafe.onclick = () => tickQuickSafe();

    const selNoneQ = $('clSelNoneQ');
    if (selNoneQ) selNoneQ.onclick = () => untickQuick();

    const selArch = $('clSelArch');
    if (selArch) selArch.onclick = () => tickDownloadsKind('archive');

    const selInst = $('clSelInst');
    if (selInst) selInst.onclick = () => tickDownloadsKind('installer');

    const selNoneD = $('clSelNoneD');
    if (selNoneD) selNoneD.onclick = () => untickDownloads();

    const quickAll = $('clQuickAll');
    if (quickAll) quickAll.onclick = () => toggleGroupIds(visualOrder.quick);

    const dlAll = $('clDlAll');
    if (dlAll) dlAll.onclick = () => toggleGroupIds(visualOrder.downloads);

    document.querySelectorAll('[data-dl-sort]').forEach(btn => {
      btn.onclick = () => {
        const key = btn.getAttribute('data-dl-sort');
        if (dlSort.key === key) dlSort.dir *= -1;
        else { dlSort.key = key; dlSort.dir = (key === 'name' || key === 'kind') ? 1 : -1; }
        renderDownloads();
      };
    });

    document.querySelectorAll('[data-game-sort]').forEach(btn => {
      btn.onclick = () => {
        const key = btn.getAttribute('data-game-sort');
        if (gameSort.key === key) gameSort.dir *= -1;
        else { gameSort.key = key; gameSort.dir = (key === 'name' || key === 'drive') ? 1 : -1; }
        renderGames();
      };
    });

    document.addEventListener('keydown', handleKeyDown);

    renderLog();
    const activeBtn = tabs.querySelector('button.on');
    applyMode(activeBtn ? activeBtn.dataset.v : 'map');
  }

  App.initCleaner = initCleaner;

  // Hook into App.pages.diskmap if already registered so init/show stay seamless.
  if (App.pages && App.pages.diskmap) {
    const prevInit = App.pages.diskmap.init;
    App.pages.diskmap.init = function () {
      if (prevInit) prevInit.apply(this, arguments);
      initCleaner();
    };
    const prevShow = App.pages.diskmap.show;
    App.pages.diskmap.show = function () {
      if (prevShow) prevShow.apply(this, arguments);
      initCleaner();
      if (mode !== 'map' && !data && !loading) scan();
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCleaner);
  } else {
    initCleaner();
  }
})();
