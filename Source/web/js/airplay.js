// Screen mirroring page: AirPlay (iPhone, iPad, Mac), Miracast (Android, through Windows' own
// Wireless Display) and casting from a laptop's browser, plus the Allow/Deny prompt for casts.
(() => {
  let state = null, jobId = null;

  function render(s) {
    if (s) state = s;
    if (!state) return;
    const s2 = state;
    $('apGet').hidden = s2.installed;
    $('apMain').hidden = !s2.installed;
    $('apInstall').hidden = !s2.available || s2.installing;
    $('apNotYet').hidden = s2.available;
    $('apName').textContent = s2.name;
    $('apOn').checked = s2.on && s2.status !== 'error';
    $('apError').textContent = s2.error ? t(s2.error) : '';
    $('apError').hidden = !s2.error;
    const live = s2.status === 'ready' || s2.status === 'showing';
    $('apLive').hidden = !live;
    if (live) {
      $('apDot').className = 'ap-dot ' + s2.status;
      $('apStatus').textContent = s2.status === 'showing'
        ? `${t('Showing now')}: ${s2.client || t('a phone')}` : t('Ready: pick this PC on your iPhone');
      $('apPin').textContent = s2.pin || '';
    }
    const phones = s2.phones || [];
    $('apForget').hidden = !phones.length;
    $('apNoPhones').hidden = phones.length > 0;
    $('apPhones').replaceChildren(...phones.map(p => {
      const { row, sub } = fileRow(p.name);
      row.querySelector('.kind').replaceChildren(icon('phone'));
      sub.textContent = p.id;
      return row;
    }));
  }

  async function checkNetwork() {
    try {
      const priv = await App.api.airplay_network();
      $('apPublic').hidden = priv !== false;
    } catch (e) {}
  }

  App.on('airplay', render);
  App.on('job', job => {
    if (job.kind !== 'airplay' || job.id !== jobId) return;
    const busy = job.status === 'running';
    $('apBar').hidden = !busy; $('apStep').hidden = !busy;
    if (busy) {
      $('apFill').style.width = Math.round((job.progress || 0) * 100) + '%';
      $('apStep').textContent = t(job.text || 'Starting…');
    } else {
      jobId = null;
      if (job.status === 'error') { $('apInstall').hidden = false; toast(t(job.text)); }
      if (job.status === 'done') toast(t('AirPlay receiver installed'));
    }
  });

  // ---- Android (Miracast through Windows' own Wireless Display)
  function renderMiracast(m) {
    if (!m) return;
    $('mcNo').hidden = m.supported !== false;
    $('mcSetup').hidden = m.supported === false || m.installed;
    $('mcReady').hidden = !m.installed;
    $('mcInstall').hidden = !!m.installing;
    $('mcBar').hidden = !m.installing;
  }
  App.on('miracast', renderMiracast);

  // ---- Laptops (casting from a browser)
  function renderCast(c) {
    if (!c) return;
    $('caOn').checked = c.on;
    $('caLink').hidden = !c.link;
    if (c.link) {
      $('caUrl').textContent = c.link;
      $('caQr').innerHTML = c.qr;   // SVG made by Swiftlane itself (core.qr_svg)
      $('caFp').textContent = c.fingerprint;
    }
  }
  const asked = new Set(), castQueue = [];
  let activeCastId = null;
  function nextCast() {
    const o = castQueue.shift();
    if (!o) {
      activeCastId = null;
      App.closeDialog($('castModal'));
      return;
    }
    activeCastId = o.id;
    $('castWho').textContent = `${o.name} · ${o.ip}`;
    const answer = async ok => {
      if (activeCastId !== o.id) return;
      activeCastId = null;
      nextCast();
      try {
        const r = await App.api.cast_decide(o.id, ok);
        if (r && r.error) toast(t(r.error));
      } catch (e) {
        toast(t('Something went wrong. Please try again.'));
      }
    };
    $('castAllow').onclick = () => answer(true);
    $('castDeny').onclick = () => answer(false);
    App.openDialog($('castModal'), { initialFocus: $('castAllow'), onCancel: () => answer(false) });
  }
  App.on('cast-offer', o => {
    if (!o || !o.id || asked.has(o.id)) return;
    asked.add(o.id);
    castQueue.push(o);
    if (!activeCastId) nextCast();
  });

  App.pages.airplay = {
    init() {
      bindSeg('smTabs', v => {
        document.querySelectorAll('#page-airplay [data-sm-panel]').forEach(p => { p.hidden = p.dataset.smPanel !== v; });
      });
      $('mcInstall').onclick = async () => {
        renderMiracast({ supported: true, installed: false, installing: true });
        try {
          const r = await App.api.miracast_install();
          if (r && r.error) toast(t(r.error));
        } catch (e) {
          toast(t('Something went wrong. Please try again.'));
        } finally {
          try { renderMiracast(await App.api.miracast_state()); } catch (e) {}
        }
      };
      $('mcStart').onclick = async () => {
        try { const r = await App.api.miracast_start(); if (r && r.error) toast(t(r.error)); }
        catch (e) { toast(t('Something went wrong. Please try again.')); }
      };
      $('mcSettings').onclick = () => App.api.miracast_settings();
      $('caOn').onchange = async () => {
        const on = $('caOn').checked;
        try {
          const r = await App.api.cast_switch(on);
          if (!r || r.error) {
            $('caError').textContent = (r && r.error) ? t(r.error) : t('Something went wrong. Please try again.');
            $('caError').hidden = false; $('caOn').checked = !on; return;
          }
          $('caError').hidden = true;
          renderCast(r);
        } catch (e) {
          $('caOn').checked = !on;
          toast(t('Something went wrong. Please try again.'));
        }
      };
      $('caCopy').onclick = async () => {
        try { await navigator.clipboard.writeText($('caUrl').textContent); toast(t('Link copied')); }
        catch (e) { toast(t('Couldn\'t copy. Select the link and press Ctrl+C.')); }
      };
      $('apInstall').onclick = async () => {
        if (jobId) return;
        $('apInstall').hidden = true;
        try {
          const id = await App.api.airplay_install();
          if (typeof id === 'string' && id) { jobId = id; return; }
          $('apInstall').hidden = false;
          toast(id === null ? t('Already installing…') : t((id && id.error) || 'Something went wrong. Please try again.'));
        } catch (e) {
          $('apInstall').hidden = false;
          toast(t('Something went wrong. Please try again.'));
        }
      };
      $('apOn').onchange = async () => {
        const on = $('apOn').checked;
        try {
          const r = await App.api.airplay_switch(on);
          if (!r || r.error) { $('apOn').checked = !on; toast(r && r.error ? t(r.error) : t('Something went wrong. Please try again.')); return; }
          render(r);
          if (on) checkNetwork();
        } catch (e) {
          $('apOn').checked = !on;
          toast(t('Something went wrong. Please try again.'));
        }
      };
      $('apForget').onclick = async () => {
        if (!confirm(t('Forget every phone? Each one has to type the PIN again next time.'))) return;
        try { const r = await App.api.airplay_forget(); if (r) render(r); }
        catch (e) { toast(t('Something went wrong. Please try again.')); }
      };
      $('apSource').onclick = e => { e.preventDefault(); App.api.airplay_open_source(); };
    },
    async show() {
      const [apRes, caRes, mcRes] = await Promise.allSettled([
        App.api.airplay_state(),
        App.api.cast_state(),
        App.api.miracast_state(),
      ]);
      if (apRes.status === 'fulfilled' && apRes.value) {
        render(apRes.value);
        $('apSize').textContent = `${t('One-time download')} · ${Math.round((state.size || 0) / 1e6)} MB`;
        if (state.on) checkNetwork();
      }
      if (caRes.status === 'fulfilled') renderCast(caRes.value);
      if (mcRes.status === 'fulfilled') renderMiracast(mcRes.value);
      if ([apRes, caRes, mcRes].some(x => x.status === 'rejected')) {
        toast(t('Something went wrong. Please try again.'));
      }
    },
  };
})();
