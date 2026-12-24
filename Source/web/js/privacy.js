// Privacy check: which apps may use the camera, microphone and location, and Windows' tracking switches.
(() => {
  let access = null, kind = 'camera';

  function line(name, sub, allowed, own) {
    const row = el('div', 'row st-row'), meta = el('div', 'meta'), n = el('div', 'name', name);
    if (own) n.setAttribute('translate', 'no');
    meta.append(n); if (sub) meta.append(el('div', 'sub', sub));
    row.append(meta, el('span', allowed ? 'tag' : 'tag faint', t(allowed ? 'Allowed' : 'Blocked')));
    return row;
  }
  function renderAccess() {
    const a = (access || {})[kind] || {};
    for (const b of $('pvKinds').children) {
      b.classList.toggle('on', b.dataset.v === kind);
      b.setAttribute('aria-pressed', b.dataset.v === kind);
    }
    $('pvState').textContent = !a.readable ? t('Couldn’t read this from Windows.')
      : a.on ? t('Switched on in Windows. These may use it:')
      : t('Switched off in Windows, so no app gets it. If you switch it on, these may use it:');
    $('pvList').replaceChildren(...(a.readable ? [
      ...(a.desktop === null ? [] : [line(t('Desktop programs'), t('Ordinary programs such as browsers and games. Windows allows or blocks them all together.'), a.desktop)]),
      ...a.apps.map(x => line(x.name, '', x.allowed, true))] : []));
  }
  async function loadAccess() {
    try { access = await App.api.privacy_access(); } catch (e) { access = null; }
    renderAccess();
  }

  async function loadSwitches() {
    let items = [];
    try { items = (await App.api.privacy_switches()).items || []; } catch (e) {}
    $('pvSwitchEmpty').hidden = items.length > 0;
    $('pvSwitches').replaceChildren(...items.map(item => {
      const row = el('div', 'row st-row'), meta = el('div', 'meta'), sw = el('label', 'switch'), cb = el('input');
      meta.append(el('div', 'name', item.name), el('div', 'sub', item.desc));
      cb.type = 'checkbox'; cb.checked = item.on; cb.setAttribute('aria-label', t(item.name));
      cb.onchange = async () => {
        cb.disabled = true;
        let r;
        try { r = await App.api.tweaks_set(item.id, cb.checked); } catch (e) { r = null; }
        cb.disabled = false;
        if (!r || r.error) { cb.checked = !cb.checked; toast((r && r.error) || t('Could not change setting')); return; }
        cb.checked = r.on;
        toast(r.note === 'default' ? t('Restored Windows default') : t(item.name) + ' · ' + t(r.on ? 'On' : 'Off'));
      };
      sw.append(cb, el('span')); row.append(meta, sw); return row;
    }));
  }

  App.pages.privacy = {
    init() {
      for (const b of $('pvKinds').children) b.onclick = () => { kind = b.dataset.v; renderAccess(); };
      $('pvOpen').onclick = async () => { const r = await App.api.privacy_settings(kind); if (r && r.error) toast(r.error); };
      window.addEventListener('focus', () => { if (App.page === 'privacy') loadAccess(); });  // back from Windows Settings
    },
    show() { loadAccess(); loadSwitches(); },
    relang() { renderAccess(); loadSwitches(); },
  };
})();
