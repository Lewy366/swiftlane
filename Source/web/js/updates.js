// Updates: shows what a new version adds, and updates only when the user clicks.
(() => {
  // Release notes are plain text: lines starting with "- " become a list.
  function renderNotes(box, text) {
    box.replaceChildren();
    let list = null;
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) { list = null; continue; }
      if (/^[-*•]\s+/.test(line)) {
        if (!list) { list = el('ul'); box.append(list); }
        list.append(el('li', null, line.replace(/^[-*•]\s+/, '')));
      } else { list = null; box.append(el('p', null, line)); }
    }
    if (!box.children.length) box.append(el('p', 'muted', 'No details were given for this update.'));
  }

  function render() {
    const u = App.state.update;
    $('updVersion').textContent = 'Swiftlane ' + App.state.version;
    $('updBox').hidden = !u;
    $('updatePill').hidden = !u;
    if (u) {
      $('updatePillText').textContent = 'Update to ' + u.version;
      $('updStatus').textContent = 'A new version is ready';
      $('updTitle').textContent = 'Swiftlane ' + u.version;
      $('updMeta').textContent = fmtSize(u.size) + (u.published ? ' · ' + new Date(u.published).toLocaleDateString() : '');
      renderNotes($('updNotes'), u.notes);
    }
  }

  // The big popup: shown as soon as an update is found, again every time Swiftlane starts
  // until it's installed. "Later" only hides it for this run.
  let laterFor = null;
  function popup() {
    const u = App.state.update;
    if (!u || laterFor === u.version || !$('updModal')) return;
    $('umTitle').textContent = t('Update available') + ': Swiftlane ' + u.version;
    $('umMeta').textContent = t('You have') + ' ' + App.state.version + ' · ' + fmtSize(u.size) + (u.published ? ' · ' + new Date(u.published).toLocaleDateString() : '');
    $('umLead').textContent = t("A new version of Swiftlane is ready to install. Here's what it changes:");
    renderNotes($('umNotes'), u.notes);
    App.openDialog($('updModal'), {
      initialFocus: $('umGo'),
      onCancel: () => { if (!$('umLater').disabled) $('umLater').click(); },
    });
  }

  async function check(manual) {
    $('updCheck').disabled = true; $('updStatus').textContent = 'Checking…';
    try {
      const r = await App.api.check_update();
      if (!r || r.error) { $('updStatus').textContent = (r && r.error) || t('Something went wrong. Please try again.'); return; }
      App.state.update = r.update;
      render();
      if (!r.update) $('updStatus').textContent = 'You have the latest version';
      else if (manual) { laterFor = null; popup(); }
      if (manual && !r.update) toast('Swiftlane is up to date');
    } catch (e) {
      $('updStatus').textContent = t('Something went wrong. Please try again.');
      toast(t('Something went wrong. Please try again.'));
    } finally {
      $('updCheck').disabled = false;
    }
  }

  async function install() {
    const go = $('updGo'), pop = $('umGo');
    for (const b of [go, pop]) { b.disabled = true; b.textContent = 'Downloading…'; }
    $('umLater').disabled = true;
    $('updBar').hidden = false; $('umBar').hidden = false;
    let r;
    try {
      r = await App.api.install_update();
      if (r && r.confirm) {
        if (!confirm(t(r.confirm) + '\n\n' + t('Update now?'))) { reset(); return; }
        r = await App.api.install_update();
      }
    } catch (e) {
      toast(t('Something went wrong. Please try again.'));
      reset();
      return;
    }
    if (!r || r.error) { toast((r && r.error) || t('Something went wrong. Please try again.')); reset(); return; }
    go.textContent = pop.textContent = 'Starting the update…';
    toast('Swiftlane closes now and reopens updated');
  }
  function reset() {
    for (const b of [$('updGo'), $('umGo')]) { b.disabled = false; b.textContent = 'Update now'; }
    $('umLater').disabled = false;
    $('updBar').hidden = true; $('umBar').hidden = true;
  }

  App.on('update-available', u => { App.state.update = u; render(); popup(); });
  App.on('update-progress', d => { const w = Math.round(d.fraction * 100) + '%'; $('updFill').style.width = w; $('umFill').style.width = w; });

  App.pages.updates = {
    init() {
      $('updAuto').checked = App.state.update_check !== false;
      $('updAuto').onchange = async e => {
        try { await App.api.set_option('update_check', e.target.checked); }
        catch (err) { e.target.checked = !e.target.checked; toast(t('Something went wrong. Please try again.')); }
      };
      $('crashAuto').checked = App.state.crash_reports !== false;
      $('crashAuto').onchange = async e => {
        try { await App.api.set_option('crash_reports', e.target.checked); }
        catch (err) { e.target.checked = !e.target.checked; toast(t('Something went wrong. Please try again.')); }
      };
      $('updCheck').onclick = () => check(true);
      $('updGo').onclick = install;
      $('umGo').onclick = install;
      $('umLater').onclick = () => { laterFor = App.state.update && App.state.update.version; App.closeDialog($('updModal')); };
      $('updatePill').onclick = () => { showPage('settings'); $('updatesCard').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
      render();
      popup();
      const n = App.state.updated;  // just updated: say what's new, once
      if (n) {
        $('wnTitle').textContent = 'Updated to Swiftlane ' + n.version;
        renderNotes($('wnNotes'), n.notes);
        App.openDialog($('whatsNew'), { initialFocus: $('wnOk') });
        $('wnOk').onclick = () => App.closeDialog($('whatsNew'));
      }
    },
  };
})();
