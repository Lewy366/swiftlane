// Apps: silent winget installer catalogue, available app updates, and reversible HKCU Windows tweaks.
(() => {
  const EFFECT_LABELS = {
    now: 'Applies immediately',
    explorer: 'Restart Explorer',
    signout: 'Sign out to finish',
  };

  let tab = 'install';
  let info = null;
  let infoLoading = false;

  const catalogMap = new Map();
  const installedIds = new Set();
  const selectedInstall = new Set();
  let installQueue = []; // [{ id, name, store, state, code }]

  let updates = null; // null before first load, else array of { id, name, version, available }
  let updatesLoading = false;
  const selectedUpdates = new Set();
  const updateStates = new Map(); // id -> { state, code, store }

  let tweaks = null;
  let tweaksLoading = false;
  let needsExplorerRestart = false;

  let activeRun = null; // { kind: 'install' | 'update', ids: Set }
  const retryingKind = new Map(); // id -> 'install' | 'update'

  function isBusy() {
    return activeRun !== null || retryingKind.size > 0;
  }

  function queryText() {
    return ($('appsSearch').value || '').trim().toLowerCase();
  }

  function syncNotices() {
    const onWingetTab = tab === 'install' || tab === 'updates';
    $('appsWingetMissing').hidden = !(onWingetTab && info && !info.winget);
    $('appsArmNote').hidden = !(onWingetTab && info && info.arm);

    let hasStoreSelected = false;
    for (const id of selectedInstall) {
      const app = catalogMap.get(id);
      if (app && app.store) {
        hasStoreSelected = true;
        break;
      }
    }
    $('appsStoreNote').hidden = !(tab === 'install' && hasStoreSelected);
    $('appsTweaksRestartBar').hidden = !(tab === 'tweaks' && needsExplorerRestart);
  }

  function stateLabel(kind, st) {
    if (!st) return null;
    switch (st.state) {
      case 'waiting':
        return { cls: 'wait', text: 'Waiting' };
      case 'running':
        return { cls: 'run', text: kind === 'update' ? 'Updating…' : 'Installing…' };
      case 'done':
        return { cls: 'ok', text: kind === 'update' ? 'Updated' : 'Installed' };
      case 'done_restart':
        return {
          cls: 'ok',
          text: kind === 'update' ? 'Updated · restart to finish' : 'Installed · restart to finish',
        };
      case 'up_to_date':
        return { cls: 'ok', text: 'Already up to date' };
      case 'needs_admin':
        return { cls: 'warn', text: 'Needs administrator' };
      case 'cancelled':
        return { cls: 'wait', text: 'Stopped' };
      case 'refused':
        return { cls: 'err', text: 'Not allowed' };
      case 'failed':
        return {
          cls: 'err',
          text: st.code != null && st.code !== '' ? `Failed (code ${st.code})` : 'Failed',
        };
      default:
        return { cls: 'wait', text: String(st.state || '') };
    }
  }

  function appendStateActionButtons(acts, kind, id, st) {
    if (st && st.state === 'needs_admin') {
      const retry = el('button', 'btn small');
      retry.type = 'button';
      retry.disabled = isBusy() || retryingKind.has(id);
      retry.append(icon('shield'), document.createTextNode(' Retry as administrator'));
      retry.onclick = () => retryAdmin(kind, id);
      acts.append(retry);
    }

    if (st && st.state === 'failed' && st.store) {
      const openBtn = el('button', 'btn small');
      openBtn.type = 'button';
      openBtn.append(icon('open'), document.createTextNode(' Open in Store'));
      openBtn.onclick = () => openStore(id);
      acts.append(openBtn);
    }

    const lbl = stateLabel(kind, st);
    if (lbl) {
      acts.append(el('span', 'apps-state ' + lbl.cls, lbl.text));
    }
  }

  async function openStore(id) {
    const r = await App.api.apps_open_store(id);
    if (r && r.error) toast(r.error);
  }

  async function retryAdmin(kind, id) {
    if (isBusy() || retryingKind.has(id)) return;
    retryingKind.set(id, kind);

    if (kind === 'install') {
      const q = installQueue.find(x => x.id === id);
      if (q) {
        q.state = 'waiting';
        q.code = null;
      }
    } else {
      const prev = updateStates.get(id) || {};
      updateStates.set(id, { ...prev, state: 'waiting', code: null });
    }
    renderInstallCatalog();
    renderInstallQueue();
    renderUpdates();

    let r;
    try {
      r = await App.api.apps_retry_admin(kind, id);
    } catch (err) {
      r = { error: String(err) };
    }

    if (r && r.error) {
      retryingKind.delete(id);
      const errState = { state: 'failed', code: null, store: !!(catalogMap.get(id) && catalogMap.get(id).store) };
      if (kind === 'install') {
        const q = installQueue.find(x => x.id === id);
        if (q) Object.assign(q, errState);
      } else {
        updateStates.set(id, errState);
      }
      renderInstallCatalog();
      renderInstallQueue();
      renderUpdates();
      toast(r.error);
    }
  }

  function updateButtons() {
    const hasWinget = !!(info && info.winget);
    const installRunning = activeRun && activeRun.kind === 'install';
    const updateRunning = activeRun && activeRun.kind === 'update';

    const selCount = selectedInstall.size;
    $('appsInstallClear').disabled = selCount === 0 || isBusy();
    const installBtn = $('appsInstallBtn');
    installBtn.hidden = !!installRunning;
    installBtn.disabled = !hasWinget || selCount === 0 || isBusy();
    installBtn.replaceChildren(
      icon('download'),
      document.createTextNode(' ' + (selCount > 0 ? `Install (${selCount})` : 'Install selected')),
    );
    $('appsInstallStop').hidden = !installRunning;
    if (!installRunning) $('appsInstallStop').disabled = false;

    if (selCount > 0) {
      $('appsInstallSummary').textContent = selCount === 1 ? 'Will install 1 app' : `Will install ${selCount} apps`;
    } else if (!hasWinget && info) {
      $('appsInstallSummary').textContent = 'Install App Installer (winget) from the Microsoft Store to begin.';
    } else {
      $('appsInstallSummary').textContent = 'Tick apps to install them together, silently, from their official sources.';
    }

    const updItems = Array.isArray(updates) ? updates : [];
    const checkedUpd = updItems.filter(it => selectedUpdates.has(it.id)).length;
    $('appsUpdatesCheck').disabled = !hasWinget || updatesLoading || isBusy();
    const updBtn = $('appsUpdatesBtn');
    updBtn.hidden = !!updateRunning;
    updBtn.disabled = !hasWinget || checkedUpd === 0 || updatesLoading || isBusy();
    updBtn.replaceChildren(
      icon('download'),
      document.createTextNode(' ' + (checkedUpd > 0 ? `Update (${checkedUpd})` : 'Update selected')),
    );
    $('appsUpdatesStop').hidden = !updateRunning;
    if (!updateRunning) $('appsUpdatesStop').disabled = false;

    const badge = $('appsUpdatesBadge');
    if (updItems.length > 0) {
      badge.textContent = String(updItems.length);
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }

    if (!hasWinget && info) {
      $('appsUpdatesSummary').textContent = 'Install App Installer (winget) from the Microsoft Store to check for updates.';
    } else if (checkedUpd > 0) {
      $('appsUpdatesSummary').textContent = checkedUpd === 1 ? 'Will update 1 app' : `Will update ${checkedUpd} apps`;
    } else if (updatesLoading) {
      $('appsUpdatesSummary').textContent = 'Checking installed apps for updates…';
    } else if (updates === null) {
      $('appsUpdatesSummary').textContent = 'Check installed apps for available updates.';
    } else if (updItems.length === 0) {
      $('appsUpdatesSummary').textContent = 'Everything is up to date';
    } else if (updItems.length === 1) {
      $('appsUpdatesSummary').textContent = '1 update available';
    } else {
      $('appsUpdatesSummary').textContent = `${updItems.length} updates available`;
    }
  }

  function renderInstallCatalog() {
    const root = $('appsCatalog');
    const empty = $('appsCatalogEmpty');
    if (!info || !Array.isArray(info.groups)) {
      root.replaceChildren();
      empty.textContent = infoLoading ? 'Loading app catalogue…' : 'Could not load app catalogue.';
      empty.hidden = false;
      syncNotices();
      updateButtons();
      return;
    }

    const q = queryText();
    const cards = [];
    for (const group of info.groups) {
      const groupMatch = q && group.name.toLowerCase().includes(q);
      const visibleApps = (group.apps || []).filter(app => {
        if (!q || groupMatch) return true;
        return app.name.toLowerCase().includes(q) || app.id.toLowerCase().includes(q);
      });
      if (!visibleApps.length) continue;

      const card = el('section', 'card');
      const h2 = el('h2');
      h2.append(el('span', null, group.name));
      card.append(h2);

      const grid = el('div', 'apps-grid');
      for (const app of visibleApps) {
        const installed = installedIds.has(app.id);
        const checked = selectedInstall.has(app.id);
        const disabled = isBusy();
        const tile = el(
          'label',
          'apps-tile' + (checked ? ' checked' : '') + (disabled ? ' disabled' : ''),
        );

        const cb = el('input');
        cb.type = 'checkbox';
        cb.checked = checked;
        cb.disabled = disabled;
        cb.onchange = () => {
          if (cb.checked) selectedInstall.add(app.id);
          else selectedInstall.delete(app.id);
          tile.classList.toggle('checked', cb.checked);
          syncNotices();
          updateButtons();
        };

        const nameEl = el('span', 'apps-tile-name', app.name);
        nameEl.setAttribute('translate', 'no');
        nameEl.title = app.id;

        const tags = el('span', 'apps-tile-tags');
        if (app.store) {
          tags.append(el('span', 'tag', 'Store'));
        }
        if (installed) {
          tags.append(el('span', 'tag ok', 'Installed'));
        }

        tile.append(cb, nameEl);
        if (tags.childNodes.length) tile.append(tags);
        grid.append(tile);
      }

      card.append(grid);
      cards.push(card);
    }

    root.replaceChildren(...cards);
    empty.textContent = 'No matching apps.';
    empty.hidden = cards.length > 0;
    syncNotices();
    updateButtons();
  }

  function renderInstallQueue() {
    const card = $('appsInstallQueueCard');
    const list = $('appsInstallQueue');
    if (!installQueue.length) {
      card.hidden = true;
      list.replaceChildren();
      return;
    }
    card.hidden = false;
    $('appsInstallQueueClear').disabled = isBusy();

    const rows = installQueue.map(entry => {
      const row = el('div', 'row');
      const meta = el('div', 'meta');
      const nameEl = el('div', 'name', entry.name);
      nameEl.setAttribute('translate', 'no');
      const subEl = el('div', 'sub', entry.id);
      subEl.setAttribute('translate', 'no');
      meta.append(nameEl, subEl);

      const acts = el('div', 'apps-row-acts');
      appendStateActionButtons(acts, 'install', entry.id, entry);
      row.append(meta, acts);
      return row;
    });
    list.replaceChildren(...rows);
  }

  function renderUpdates() {
    const list = $('appsUpdatesList');
    const empty = $('appsUpdatesEmpty');
    const head = $('appsUpdatesHead');

    if (!info || !info.winget) {
      head.hidden = true;
      list.replaceChildren();
      empty.textContent = info ? 'App Installer (winget) is needed to check for updates.' : 'Loading…';
      empty.hidden = false;
      updateButtons();
      return;
    }

    if (updatesLoading && updates === null) {
      head.hidden = true;
      list.replaceChildren();
      empty.textContent = 'Checking for updates…';
      empty.hidden = false;
      updateButtons();
      return;
    }

    const pool = Array.isArray(updates) ? updates : [];
    const q = queryText();
    const visible = pool.filter(it => {
      if (!q) return true;
      return (
        (it.name && it.name.toLowerCase().includes(q)) ||
        (it.id && it.id.toLowerCase().includes(q))
      );
    });

    head.hidden = pool.length === 0;
    if (pool.length > 0) {
      const allBox = $('appsUpdatesAll');
      allBox.disabled = isBusy();
      const selectedVisible = visible.length > 0 && visible.every(it => selectedUpdates.has(it.id));
      allBox.checked = selectedVisible;
      allBox.indeterminate = !selectedVisible && visible.some(it => selectedUpdates.has(it.id));
      $('appsUpdatesCount').textContent =
        visible.length === pool.length
          ? `${pool.length} shown`
          : `${visible.length} of ${pool.length} shown`;
    }

    const rows = visible.map(it => {
      const row = el('div', 'row');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.style.accentColor = 'var(--accent)';
      cb.style.width = '15px';
      cb.style.height = '15px';
      cb.style.margin = '0';
      cb.style.cursor = 'pointer';
      cb.checked = selectedUpdates.has(it.id);
      cb.disabled = isBusy();
      cb.onchange = () => {
        if (cb.checked) selectedUpdates.add(it.id);
        else selectedUpdates.delete(it.id);
        renderUpdates();
      };

      const meta = el('div', 'meta');
      const nameEl = el('div', 'name', it.name || it.id);
      nameEl.setAttribute('translate', 'no');
      nameEl.title = it.id;

      const sub = el('div', 'sub');
      const vCur = el('span', null, it.version || '');
      vCur.setAttribute('translate', 'no');
      const vNext = el('span', null, it.available || '');
      vNext.setAttribute('translate', 'no');
      sub.append(vCur, document.createTextNode(' → '), vNext);
      meta.append(nameEl, sub);

      const acts = el('div', 'apps-row-acts');
      const st = updateStates.get(it.id);
      appendStateActionButtons(acts, 'update', it.id, st);

      row.append(cb, meta, acts);
      return row;
    });

    list.replaceChildren(...rows);
    if (!pool.length) {
      empty.textContent = updatesLoading ? 'Checking for updates…' : 'Everything is up to date';
    } else {
      empty.textContent = 'No matching updates.';
    }
    empty.hidden = visible.length > 0;
    updateButtons();
  }

  function renderTweaks() {
    const list = $('appsTweaksList');
    const empty = $('appsTweaksEmpty');
    if (tweaks === null) {
      list.replaceChildren();
      empty.textContent = tweaksLoading ? 'Loading Windows settings…' : 'Could not read Windows settings.';
      empty.hidden = false;
      syncNotices();
      return;
    }

    const q = queryText();
    const visible = tweaks.filter(item => {
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.desc.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q)
      );
    });

    const rows = visible.map(item => {
      const row = el('div', 'row st-row');
      const meta = el('div', 'meta');
      const nameEl = el('div', 'name', item.name);
      const subEl = el('div', 'sub', item.desc);
      meta.append(nameEl, subEl);

      const acts = el('div', 'apps-row-acts');
      const effText = EFFECT_LABELS[item.effect];
      if (effText) {
        acts.append(el('span', 'tag faint', effText));
      }

      const sw = el('label', 'switch');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = !!item.on;
      cb.onchange = async () => {
        const want = cb.checked;
        cb.disabled = true;
        let r;
        try {
          r = await App.api.tweaks_set(item.id, want);
        } catch (err) {
          r = { error: String(err) };
        }
        cb.disabled = false;

        if (!r || r.error) {
          cb.checked = !want;
          toast((r && r.error) || t('Could not change setting'));
          return;
        }

        item.on = !!r.on;
        cb.checked = item.on;

        if (r.effect === 'explorer') {
          needsExplorerRestart = true;
          syncNotices();
        }

        if (r.note === 'default') {
          toast(t('Restored Windows default'));
        } else if (r.effect === 'explorer') {
          toast(t('Saved · restart File Explorer to apply'));
        } else if (r.effect === 'signout') {
          toast(t('Saved · sign out and back in if parts do not update'));
        } else {
          toast(t(item.name) + ' · ' + t(item.on ? 'On' : 'Off'));
        }
      };

      sw.append(cb, el('span'));
      acts.append(sw);
      row.append(meta, acts);
      return row;
    });

    list.replaceChildren(...rows);
    empty.textContent = 'No matching tweaks.';
    empty.hidden = visible.length > 0;
    syncNotices();
  }

  async function loadInstalled() {
    if (!info || !info.winget) return;
    try {
      const r = await App.api.apps_installed();
      if (r && Array.isArray(r.ids)) {
        installedIds.clear();
        for (const id of r.ids) {
          installedIds.add(id);
        }
        renderInstallCatalog();
      }
    } catch (_) {
      // winget list errors are non-fatal; user can still select apps manually
    }
  }

  async function loadUpdates() {
    if (!info || !info.winget || updatesLoading) return;
    updatesLoading = true;
    renderUpdates();
    try {
      const r = await App.api.apps_updates();
      if (r && r.error) {
        toast(r.error);
        updates = updates || [];
      } else {
        const items = (r && Array.isArray(r.items)) ? r.items : [];
        const presentIds = new Set(items.map(x => x.id));
        for (const id of [...selectedUpdates]) {
          if (!presentIds.has(id)) selectedUpdates.delete(id);
        }
        for (const id of [...updateStates.keys()]) {
          const st = updateStates.get(id);
          if (!presentIds.has(id) && st && st.state !== 'needs_admin' && st.state !== 'failed') {
            updateStates.delete(id);
          }
        }
        updates = items;
      }
    } catch (err) {
      toast(String(err));
      updates = updates || [];
    } finally {
      updatesLoading = false;
      renderUpdates();
    }
  }

  async function loadTweaks() {
    if (tweaksLoading) return;
    tweaksLoading = true;
    if (tweaks === null) renderTweaks();
    try {
      const r = await App.api.tweaks_list();
      if (r && r.error) {
        toast(r.error);
        tweaks = tweaks || [];
      } else {
        tweaks = (r && Array.isArray(r.items)) ? r.items : [];
      }
    } catch (err) {
      toast(String(err));
      tweaks = tweaks || [];
    } finally {
      tweaksLoading = false;
      renderTweaks();
    }
  }

  async function loadInfo() {
    if (infoLoading) return;
    infoLoading = true;
    renderInstallCatalog();
    try {
      const r = await App.api.apps_info();
      if (r && r.error) {
        toast(r.error);
        return;
      }
      info = r || { winget: false, arm: false, groups: [] };
      catalogMap.clear();
      for (const g of info.groups || []) {
        for (const app of g.apps || []) {
          catalogMap.set(app.id, { ...app, group: g.name });
        }
      }
    } catch (err) {
      toast(String(err));
    } finally {
      infoLoading = false;
      renderInstallCatalog();
      renderUpdates();
    }

    if (info && info.winget) {
      loadInstalled();
      loadUpdates();
    }
  }

  async function startInstall() {
    const ids = [...selectedInstall];
    if (!ids.length || isBusy() || !info || !info.winget) return;

    installQueue = ids.map(id => {
      const app = catalogMap.get(id) || { id, name: id, store: false };
      return { id, name: app.name, store: !!app.store, state: 'waiting', code: null };
    });
    activeRun = { kind: 'install', ids: new Set(ids) };
    renderInstallCatalog();
    renderInstallQueue();
    renderUpdates();

    let r;
    try {
      r = await App.api.apps_run('install', ids);
    } catch (err) {
      r = { error: String(err) };
    }
    if (r && r.error) {
      activeRun = null;
      installQueue = [];
      renderInstallCatalog();
      renderInstallQueue();
      renderUpdates();
      toast(r.error);
    }
  }

  async function startUpdates() {
    const pool = Array.isArray(updates) ? updates : [];
    const ids = pool.filter(it => selectedUpdates.has(it.id)).map(it => it.id);
    if (!ids.length || isBusy() || !info || !info.winget) return;

    updateStates.clear();
    for (const id of ids) {
      const cat = catalogMap.get(id);
      updateStates.set(id, { state: 'waiting', code: null, store: !!(cat && cat.store) });
    }
    activeRun = { kind: 'update', ids: new Set(ids) };
    renderInstallCatalog();
    renderUpdates();

    let r;
    try {
      r = await App.api.apps_run('update', ids);
    } catch (err) {
      r = { error: String(err) };
    }
    if (r && r.error) {
      activeRun = null;
      updateStates.clear();
      renderInstallCatalog();
      renderUpdates();
      toast(r.error);
    }
  }

  async function stopRun(btn) {
    if (!isBusy()) return;
    btn.disabled = true;
    const r = await App.api.apps_stop();
    if (r && r.error) {
      btn.disabled = false;
      toast(r.error);
    }
  }

  function applyProgressToInstall(ev) {
    const entry = installQueue.find(x => x.id === ev.id);
    if (entry) {
      entry.state = ev.state;
      entry.code = ev.code;
      if (ev.store !== undefined) entry.store = !!ev.store;
    }
    if (ev.state === 'done' || ev.state === 'done_restart' || ev.state === 'up_to_date') {
      installedIds.add(ev.id);
      selectedInstall.delete(ev.id);
      renderInstallCatalog();
    }
    renderInstallQueue();
  }

  function applyProgressToUpdate(ev) {
    const prev = updateStates.get(ev.id) || {};
    const cat = catalogMap.get(ev.id);
    updateStates.set(ev.id, {
      state: ev.state,
      code: ev.code,
      store: ev.store !== undefined ? !!ev.store : !!(prev.store || (cat && cat.store)),
    });
    if (ev.state === 'done' || ev.state === 'done_restart' || ev.state === 'up_to_date') {
      selectedUpdates.delete(ev.id);
    }
    renderUpdates();
  }

  App.on('apps_progress', ev => {
    if (!ev || !ev.id) return;
    const terminal = ev.state !== 'waiting' && ev.state !== 'running';

    let targetKind = null;
    if (activeRun && activeRun.ids.has(ev.id)) {
      targetKind = activeRun.kind;
    } else if (retryingKind.has(ev.id)) {
      targetKind = retryingKind.get(ev.id);
      if (terminal) retryingKind.delete(ev.id);
    }
    if (!targetKind) return;

    if (targetKind === 'install') {
      applyProgressToInstall(ev);
      if (terminal && !activeRun) {
        renderInstallCatalog();
        renderUpdates();
        if (ev.state === 'done' || ev.state === 'done_restart' || ev.state === 'up_to_date') {
          loadInstalled();
        }
      }
    } else {
      applyProgressToUpdate(ev);
      if (terminal && !activeRun) {
        renderInstallCatalog();
        if (ev.state === 'done' || ev.state === 'done_restart' || ev.state === 'up_to_date') {
          loadUpdates();
        }
      }
    }
  });

  App.on('apps_done', ev => {
    const finished = activeRun;
    activeRun = null;
    const stopped = !!(ev && ev.stopped);

    if (finished && finished.kind === 'install') {
      if (stopped) {
        for (const q of installQueue) {
          if (q.state === 'waiting') q.state = 'cancelled';
        }
      }
      renderInstallCatalog();
      renderInstallQueue();
      renderUpdates();
      loadInstalled();
      loadUpdates();
    } else if (finished && finished.kind === 'update') {
      if (stopped) {
        for (const [, st] of updateStates) {
          if (st.state === 'waiting') st.state = 'cancelled';
        }
      }
      renderInstallCatalog();
      renderUpdates();
      loadUpdates();
    } else {
      renderInstallCatalog();
      renderUpdates();
    }

    if (stopped) toast(t('Stopped'));
  });

  function setTab(next) {
    tab = next;
    $('appsTabs').querySelectorAll('.st-tab').forEach(b => {
      const on = b.dataset.tab === next;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $('appsPanelInstall').hidden = next !== 'install';
    $('appsPanelUpdates').hidden = next !== 'updates';
    $('appsPanelTweaks').hidden = next !== 'tweaks';
    syncNotices();
    if (next === 'updates' && info && info.winget && updates === null && !updatesLoading) {
      loadUpdates();
    }
    if (next === 'tweaks') {
      loadTweaks();
    }
  }

  App.pages.apps = {
    init() {
      $('appsTabs').querySelectorAll('.st-tab').forEach(b => {
        b.onclick = () => setTab(b.dataset.tab);
      });

      $('appsSearch').oninput = () => {
        renderInstallCatalog();
        renderUpdates();
        renderTweaks();
      };

      $('appsGetWinget').onclick = () => openStore('9NBLGGH4NNS1');
      $('appsRecheckWinget').onclick = () => {
        info = null;
        loadInfo();
      };

      $('appsInstallClear').onclick = () => {
        selectedInstall.clear();
        renderInstallCatalog();
      };
      $('appsInstallBtn').onclick = startInstall;
      $('appsInstallStop').onclick = () => stopRun($('appsInstallStop'));
      $('appsInstallQueueClear').onclick = () => {
        installQueue = installQueue.filter(q => q.state === 'waiting' || q.state === 'running');
        renderInstallQueue();
      };

      $('appsUpdatesCheck').onclick = () => loadUpdates();
      $('appsUpdatesBtn').onclick = startUpdates;
      $('appsUpdatesStop').onclick = () => stopRun($('appsUpdatesStop'));
      $('appsUpdatesAll').onchange = () => {
        const want = $('appsUpdatesAll').checked;
        const pool = Array.isArray(updates) ? updates : [];
        const q = queryText();
        for (const it of pool) {
          if (!q || (it.name && it.name.toLowerCase().includes(q)) || (it.id && it.id.toLowerCase().includes(q))) {
            if (want) selectedUpdates.add(it.id);
            else selectedUpdates.delete(it.id);
          }
        }
        renderUpdates();
      };

      $('appsRestartExplorerBtn').onclick = async () => {
        if (!confirm(t('Restart File Explorer? Open File Explorer windows will close.'))) return;
        const btn = $('appsRestartExplorerBtn');
        btn.disabled = true;
        let r;
        try {
          r = await App.api.tweaks_restart_explorer();
        } catch (err) {
          r = { error: String(err) };
        }
        btn.disabled = false;
        if (r && r.error) {
          toast(r.error);
          return;
        }
        needsExplorerRestart = false;
        syncNotices();
        toast(t('File Explorer restarted'));
      };
    },

    async show() {
      if (info === null && !infoLoading) {
        await loadInfo();
      } else {
        syncNotices();
        renderInstallCatalog();
        renderUpdates();
      }
      if (tab === 'tweaks') {
        await loadTweaks();
      }
    },
  };
})();
