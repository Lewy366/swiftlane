// PC health: a verdict and one plain sentence per check. Read-only; buttons only open Windows pages or tools.
(() => {
  let result = null, busy = false;
  const VERDICT = {
    ok: ['Your PC looks healthy', 'Nothing here needs your attention.'],
    warn: ['A few things to look at', 'Nothing urgent, but the yellow items are worth a look.'],
    bad: ['Something needs your attention', 'Start with the red items.'],
    unknown: ['Some checks didn’t work', 'Windows didn’t answer everything. See the grey items.'],
  };
  const UNKNOWN = 'Couldn’t check this. Windows gave no answer.';
  // id: [name, text when fine, text when not, button label, where it goes when not fine]
  const CHECKS = {
    drives: ['Drives', 'Windows reports every drive as healthy.', 'Windows says this drive is failing. Back up your files now.'],
    disk_errors: ['Drive errors', 'No damaged spots or failure warnings recorded.', 'A drive reported damage or an expected failure. Back up your files now.'],
    space: ['Free space', 'Enough room for Windows and its updates.', 'Windows needs free space for updates and to run well.', 'Free up space', () => showPage('diskmap')],
    memory: ['Memory (RAM)', 'Enough free right now.', 'Almost full right now. Close apps you don’t need.'],
    bluescreens: ['Blue screens', 'None recorded.', 'Windows crashed completely. If it keeps happening, update your drivers and check recently added hardware.', 'Show history', 'crashes'],
    shutdowns: ['Sudden shutdowns', 'None recorded.', 'The PC went off without shutting down: a power cut, holding the power button or a crash. If it happens often, check the power supply.', 'Show history', 'crashes'],
    hardware: ['Hardware errors', 'None recorded.', 'The processor, memory or another part reported a serious error. If you overclock, undo that first.', 'Show history', 'crashes'],
    devices: ['Devices', 'Every connected device works.', 'Windows can’t use these properly. A new driver often helps.', 'Open Device Manager', 'devices'],
    crashes: ['Apps that crashed', 'None recorded.', 'An update often fixes an app that keeps crashing.', 'Show history', 'crashes'],
    restart: ['Restart', 'No restart is waiting.', 'Windows needs a restart to finish an update.', 'Open Windows Update', 'restart'],
    battery: ['Battery', 'Still holds most of its original charge.', 'Holds clearly less than when it was new. That’s normal wear, and a new battery would bring it back.'],
  };

  // the dot's meaning in words, for screen readers and as a tooltip
  const STATE = { ok: 'Fine', info: 'Good to know', warn: 'Worth a look', bad: 'Urgent', unknown: 'Not checked' };

  function value(c) {
    if (!c.value) return '';
    if (c.id === 'space' || c.id === 'memory') return `${fmtSize(c.value.free)} / ${fmtSize(c.value.total)} ${t('free')}`;
    if (c.id === 'restart') return t('Last start') + ': ' + new Date(c.value * 1000).toLocaleString(LANG, { dateStyle: 'medium', timeStyle: 'short' });
    return c.value + (c.id === 'battery' ? ' %' : ' ×');
  }

  function finding(c) {
    const [name, fine, notFine, label, go] = CHECKS[c.id];
    const row = el('div', 'xp-item xp-' + c.state), body = el('div', 'meta');
    body.append(el('div', 'name', t(name)), el('div', 'sub', t(c.state === 'unknown' ? UNKNOWN : c.state === 'ok' ? fine : notFine)));
    const facts = [value(c), c.items.join(', ')].filter(Boolean).join(' · ');
    if (facts) { const d = el('div', 'sub', facts); d.setAttribute('translate', 'no'); body.append(d); }
    const dot = el('span', 'xp-dot'); dot.title = t(STATE[c.state]); dot.setAttribute('role', 'img'); dot.setAttribute('aria-label', dot.title);
    row.append(dot, body);
    if (go && c.state !== 'ok' && c.state !== 'unknown') {
      const b = el('button', 'btn small', t(label)); b.type = 'button';
      b.onclick = typeof go === 'function' ? go : async () => { const r = await App.api.health_open(go); if (r && r.error) toast(r.error); };
      row.append(b);
    }
    return row;
  }

  function render() {
    $('phResult').hidden = !result;
    if (!result) return;
    const [title, text] = VERDICT[result.verdict];
    $('phVerdict').className = 'card xp-verdict xp-' + (result.verdict === 'unknown' ? 'warn' : result.verdict);
    $('phTitle').textContent = t(title); $('phText').textContent = t(text);
    $('phList').replaceChildren(...result.checks.map(finding));
    $('phDays').hidden = !result.days;
    $('phDays').textContent = `${t('Errors, shutdowns and crashes: days looked back')}: ${result.days}`;
  }

  async function run() {
    if (busy) return;
    busy = true; $('phRun').disabled = true; $('phRun').textContent = t('Checking…');
    let r = null;
    try { r = await App.api.health_check(); } catch (e) {}
    busy = false; $('phRun').disabled = false; $('phRun').textContent = t('Check again');
    if (!r || r.error) { toast((r && r.error) || t('Something went wrong. Please try again.')); return; }
    result = r; render();
  }

  App.pages.health = {
    init() { $('phRun').onclick = run; },
    show() { run(); },
    relang() { render(); },
  };
})();
