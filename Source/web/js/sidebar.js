// Sidebar with pinned tools and folders (drag to rearrange), shared tool groups, and Ctrl+K.
// Folder names are typed by the user: always shown as text (textContent), never as HTML.
const TOOLS = [
  { id: 'transfer', name: 'Phone transfer', icon: 'transfer', feature: 'transfer', cat: 'transfer', desc: 'Send and receive files with your phone over your network', keys: 'phone iphone android send receive', home: 'Phone & sharing' },
  { id: 'share', name: 'Share links', icon: 'link', feature: 'share', cat: 'transfer', desc: 'Send files to anyone with a link, through Tailscale', keys: 'link send upload friend', home: 'Phone & sharing' },
  { id: 'contacts', name: 'Send to contacts', icon: 'people', feature: 'contacts', cat: 'transfer', desc: 'Straight to another Swiftlane, no link needed', keys: 'send friend contact p2p peer computer pc another swiftlane', home: 'Phone & sharing' },
  { id: 'findfiles', name: 'Find files', icon: 'search', feature: 'findfiles', cat: 'files', desc: 'Instant file search with optional NTFS MFT scan', keys: 'find search files everything locate mft ntfs fast index', home: 'Files & media' },
  { id: 'duplicates', name: 'Duplicate finder', icon: 'copy', feature: 'duplicates', cat: 'files', desc: 'Find exact duplicate files and clean them safely', keys: 'duplicate copies cleanup sha256 identical storage disk', home: 'Files & media' },
  { id: 'converter', name: 'File converter', icon: 'convert', feature: 'converter', cat: 'files', desc: 'Images, video, audio and PDF', keys: 'convert jpg png mp4 mp3 heic', home: 'Files & media' },
  { id: 'pdf', name: 'PDF tools', icon: 'pdf', feature: 'pdf', cat: 'files', desc: 'Merge, split, reorder, rotate, sign, make smaller', keys: 'pdf merge split sign compress pages', home: 'Files & media' },
  { id: 'trimmer', name: 'Video trimmer', icon: 'scissors', feature: 'trimmer', cat: 'files', desc: 'Cut clips, shrink them to send, keep the sound', keys: 'video cut trim clip discord whatsapp mp3', home: 'Files & media' },
  { id: 'shrink', name: 'Shrink to size', icon: 'shrink', feature: 'trimmer', cat: 'files', desc: 'Make a video or picture fit Discord, WhatsApp or email', keys: 'shrink compress smaller size discord whatsapp email 10mb 25mb video picture photo reduce', home: 'Files & media' },
  { id: 'vault', name: 'Vault', icon: 'lock', feature: 'vault', cat: 'security', desc: 'Files only your password opens', keys: 'vault encrypt password private safe secret lock', home: 'PC & security' },
  { id: 'diskmap', name: 'Storage & Cleanup', icon: 'disk', feature: 'diskmap', cat: 'files', desc: 'Drive map, quick cache cleaner, Downloads tidy & Steam games', keys: 'storage cleanup disk space cleaner drive treemap steam downloads cache free', home: 'Files & media' },
  { id: 'netscan', name: 'Network devices', icon: 'wifi', feature: 'netscan', cat: 'network', desc: 'Who is on your home network', keys: 'network devices wifi scan lan who router intruder', home: 'Network' },
  { id: 'exposure', name: 'Is my PC exposed?', icon: 'radar', feature: 'exposure', cat: 'network', desc: 'Firewall, open ports, remote access, router', keys: 'security exposed firewall ports upnp remote desktop safe check hacker', home: 'Network' },
  { id: 'apps', name: 'Apps', icon: 'apps', feature: 'apps', cat: 'security', desc: 'Install apps, update them and tune Windows', keys: 'apps install update upgrade winget software programs tweaks winutil', home: 'PC & security' },
  { id: 'startup', name: 'Startup check', icon: 'bolt', feature: 'startup', cat: 'security', desc: 'See and toggle apps that start with Windows', keys: 'startup boot autostart launch task manager registry scheduled tasks background', home: 'PC & security' },
  { id: 'biosusb', name: 'BIOS update USB', icon: 'bios', feature: 'biosusb', cat: 'security', desc: 'Prepare and verify a FAT32 USB stick for a motherboard BIOS update', keys: 'bios uefi flash usb motherboard flashback qflash mflash ezflash fat32 update', home: 'PC & security' },
  { id: 'qrstudio', name: 'QR Studio', icon: 'qr', feature: 'qrstudio', cat: 'everyday', desc: 'Make Wi-Fi or link QR codes and decode screenshots offline', keys: 'qr code barcode wifi scan decode screenshot generate png svg', home: 'Everyday' },
  { id: 'worldclock', name: 'World clock', icon: 'globe', feature: 'worldclock', cat: 'everyday', desc: 'Live times on a map, plan across time zones', keys: 'time zone clock world map city convert meeting utc', home: 'Everyday' },
  { id: 'airplay', name: 'Screen mirroring', icon: 'airplay', feature: 'airplay', cat: 'everyday', desc: 'Phone or laptop screen on this PC: AirPlay, Miracast, browser', keys: 'airplay miracast mirror mirroring screen iphone ipad mac android samsung smart view laptop browser cast stream tv project', home: 'Everyday' },
  { id: 'remote', name: 'PC remote', icon: 'remote', cat: 'everyday', desc: 'Music, volume and slides from your phone', keys: 'remote control phone volume music play pause slides presentation', home: 'Everyday' },
  { id: 'images', name: 'Image editor', icon: 'image', feature: 'images', cat: 'files', desc: 'Crop, resize, straighten, adjust colours, compress', keys: 'photo crop resize edit picture', home: 'Files & media' },
  { id: 'downloader', name: 'Video downloader', icon: 'download', feature: 'downloader', cat: 'files', desc: 'YouTube and other sites', keys: 'youtube video mp3 download', home: 'Files & media' },
  { id: 'currency', name: 'Currency', icon: 'currency', feature: 'currency', cat: 'everyday', desc: 'Live exchange rates', keys: 'money euro dollar zloty exchange', home: 'Everyday' },
  { id: 'calculator', name: 'Calculator', icon: 'calc', feature: 'calculator', cat: 'everyday', desc: 'Scientific, ClassWiz style', keys: 'math casio maths', home: 'Everyday' },
  { id: 'speedtest', name: 'Speed test', icon: 'gauge', feature: 'speedtest', cat: 'network', desc: 'Download, upload and ping', keys: 'internet speed mbps ping', home: 'Network' },
  { id: 'adblock', name: 'Ad blocker test', icon: 'shield', feature: 'adblock', cat: 'network', desc: 'Are ads and trackers blocked?', keys: 'ads tracker dns', home: 'Network' },
  { id: 'phonecam', name: 'Phone camera', icon: 'camera', feature: 'transfer', cat: 'transfer', desc: 'Photos from your phone camera, and document scans to JPG or PDF', keys: 'phone camera scan document photo pdf flatten perspective page', home: 'Phone & sharing' },
];
const DEFAULT_LAYOUT = {
  pinned: [],
  folders: [
    { name: 'Phone & sharing', items: ['transfer', 'phonecam', 'share', 'contacts'], open: true },
    { name: 'Files & media', items: ['diskmap', 'findfiles', 'duplicates', 'pdf', 'converter', 'images', 'trimmer', 'shrink', 'downloader'], open: false },
    { name: 'PC & security', items: ['vault', 'apps', 'startup', 'biosusb'], open: false },
    { name: 'Network', items: ['speedtest', 'adblock', 'netscan', 'exposure'], open: false },
    { name: 'Everyday', items: ['qrstudio', 'worldclock', 'airplay', 'remote', 'currency', 'calculator'], open: false },
  ],
};

(() => {
  const tool = id => TOOLS.find(t => t.id === id);
  let layout = null;

  const sameList = (a, b) => Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i]);
  function cloneDefault() {
    return { pinned: [...DEFAULT_LAYOUT.pinned], folders: DEFAULT_LAYOUT.folders.map(f => ({ name: f.name, items: [...f.items], open: f.open })) };
  }
  function isLegacyDefault(raw) {
    if (!raw || typeof raw !== 'object') return false;
    if (!sameList(raw.pinned, ['transfer', 'share', 'contacts'])) return false;
    const fs = raw.folders;
    if (!Array.isArray(fs) || fs.length !== 4) return false;
    const filesBase = ['phonecam', 'findfiles', 'duplicates', 'converter', 'images', 'pdf', 'trimmer', 'diskmap', 'downloader'];
    return fs[0] && fs[0].name === 'Files & media' && (sameList(fs[0].items, filesBase) || sameList(fs[0].items, [...filesBase, 'shrink']))
        && fs[1] && fs[1].name === 'Everyday' && sameList(fs[1].items, ['qrstudio', 'worldclock', 'airplay', 'remote', 'currency', 'calculator'])
        && fs[2] && fs[2].name === 'Network' && sameList(fs[2].items, ['speedtest', 'adblock'])
        && fs[3] && fs[3].name === 'Security' && sameList(fs[3].items, ['vault', 'startup', 'biosusb', 'netscan', 'exposure']);
  }

  // Keep the layout valid: every known tool appears once; untouched legacy defaults upgrade to the 5 task groups.
  function normalise(raw) {
    if (!raw || (!Array.isArray(raw.pinned) && !Array.isArray(raw.folders)) || isLegacyDefault(raw)) return cloneDefault();
    const l = { pinned: [], folders: [] }, seen = new Set();
    const take = ids => (Array.isArray(ids) ? ids : []).filter(id => tool(id) && !seen.has(id) && seen.add(id));
    l.pinned = take(raw.pinned);
    for (const f of (Array.isArray(raw.folders) ? raw.folders : []).slice(0, 20))
      l.folders.push({ name: String(f.name || 'Folder').slice(0, 40), items: take(f.items), open: f.open !== false });
    let rest = TOOLS.map(t => t.id).filter(id => !seen.has(id));
    for (const id of [...rest]) if (tool(id).pin) { l.pinned.push(id); rest = rest.filter(x => x !== id); }  // new main tools join the pinned ones
    for (const id of [...rest]) {  // new tools go to their usual folder if you still have it
      let home = l.folders.find(f => f.name === tool(id).home);
      if (!home && DEFAULT_LAYOUT.folders.some(f => f.name === tool(id).home)) { home = { name: tool(id).home, items: [], open: false }; l.folders.push(home); }
      if (home) { home.items.push(id); rest = rest.filter(x => x !== id); }
    }
    if (rest.length) {
      let more = l.folders.find(f => f.name === 'More');
      if (!more) { more = { name: 'More', items: [], open: true }; l.folders.push(more); }
      more.items.push(...rest);
    }
    return l;
  }
  function save() { App.api.set_sidebar(layout); }
  const enabled = t => !t.feature || App.state.features[t.feature] !== false;

  const BADGE_IDS = { transfer: 'navTransferBadge', share: 'navShareBadge', phonecam: 'navPhonecamBadge' };

  function navButton(t) {
    const b = el('button', 'nav'); b.dataset.page = t.id; b.dataset.tool = t.id; b.draggable = true;
    if (t.feature) b.dataset.feature = t.feature;
    b.append(icon(t.icon), document.createTextNode(t.name));
    if (BADGE_IDS[t.id]) {
      const badge = el('span', 'badge'); badge.id = BADGE_IDS[t.id]; badge.hidden = true; b.append(badge);
    }
    b.onclick = () => showPage(t.id);
    b.oncontextmenu = e => toolMenu(e, t.id);
    b.ondragstart = e => { e.dataTransfer.setData('text/x-swiftlane-tool', t.id); e.dataTransfer.effectAllowed = 'move'; b.classList.add('dragging-tool'); };
    b.ondragend = () => b.classList.remove('dragging-tool');
    dropTarget(b, id => moveTool(id, place(t.id)));
    return b;
  }
  function place(id) {  // where a tool sits: {list, index}
    let i = layout.pinned.indexOf(id); if (i >= 0) return { list: layout.pinned, index: i };
    for (const f of layout.folders) { i = f.items.indexOf(id); if (i >= 0) return { list: f.items, index: i }; }
    return null;
  }
  function moveTool(id, to) {
    if (!to) return;
    const from = place(id); if (!from) return;
    from.list.splice(from.index, 1);
    const index = to.list === from.list && from.index < to.index ? to.index - 1 : to.index;
    to.list.splice(Math.max(0, Math.min(index, to.list.length)), 0, id);
    save(); render();
  }
  function dropTarget(node, onDrop) {
    node.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('text/x-swiftlane-tool')) { e.preventDefault(); e.stopPropagation(); node.classList.add('drop-here'); } });
    node.addEventListener('dragleave', () => node.classList.remove('drop-here'));
    node.addEventListener('drop', e => {
      const id = e.dataTransfer.getData('text/x-swiftlane-tool'); node.classList.remove('drop-here');
      if (id) { e.preventDefault(); e.stopPropagation(); onDrop(id); }
    });
  }

  function ensureLayout() {
    layout = layout || normalise((App.state && App.state.sidebar) || DEFAULT_LAYOUT);
    return layout;
  }

  function render() {
    if (!App.state) return;
    ensureLayout();
    const box = $('navTools'); box.replaceChildren();
    const pinned = el('div', 'nav-pinned');
    const pinnedTools = layout.pinned.map(tool).filter(enabled);
    if (pinnedTools.length) {
      pinned.append(el('div', 'nav-sec-label', 'Pinned'));
      for (const t of pinnedTools) pinned.append(navButton(t));
    } else {
      pinned.classList.add('empty');
    }
    dropTarget(pinned, id => moveTool(id, { list: layout.pinned, index: layout.pinned.length }));
    box.append(pinned);
    layout.folders.forEach((f, fi) => {
      const visible = f.items.map(tool).filter(enabled);
      const hasActive = !!App.page && visible.some(t => t.id === App.page);
      const wrap = el('div', 'folder' + (f.open ? ' open' : '') + (hasActive ? ' has-active' : ''));
      const head = el('button', 'folder-head');
      const chev = el('span', 'chev', '›'), name = el('span', 'folder-name', f.name); name.setAttribute('translate', f.name === 'More' || DEFAULT_LAYOUT.folders.some(d => d.name === f.name) ? 'yes' : 'no');
      head.append(chev, name);
      head.title = 'Click to open or close · right-click to rename or delete';
      head.onclick = () => { f.open = !f.open; save(); render(); numberNav(); };
      head.oncontextmenu = e => { e.preventDefault(); folderMenu(fi); };
      dropTarget(head, id => { f.open = true; moveTool(id, { list: f.items, index: f.items.length }); });
      const items = el('div', 'folder-items');
      for (const t of visible) items.append(navButton(t));
      wrap.append(head, items);
      if (!visible.length && f.items.length) wrap.hidden = true;  // only switched-off tools inside
      box.append(wrap);
    });
    const add = el('button', 'folder-add', '+ New folder');
    add.onclick = () => {
      const n = prompt(t('Folder name:'), ''); if (!n || !n.trim()) return;
      layout.folders.push({ name: n.trim().slice(0, 40), items: [], open: true }); save(); render();
      toast('Folder made · drag tools onto it');
    };
    box.append(add);
    numberNav();
    if (App.page) document.querySelectorAll('.nav').forEach(n => n.classList.toggle('on', n.dataset.page === App.page));
    if (App.syncPhonecamBadge) App.syncPhonecamBadge();
    if (App.renderHomeTools && App.page === 'home') App.renderHomeTools();
  }
  function folderMenu(fi) {
    const f = layout.folders[fi];
    const choice = prompt(t('Rename this folder, or leave it empty to delete it (its tools move to the top):'), f.name);
    if (choice === null) return;
    if (!choice.trim()) { layout.pinned.push(...f.items); layout.folders.splice(fi, 1); toast('Folder deleted'); }
    else f.name = choice.trim().slice(0, 40);
    save(); render();
  }
  function togglePin(id) {
    const p = place(id); if (!p) return;
    if (p.list === layout.pinned) {
      p.list.splice(p.index, 1);
      const tl = tool(id);
      let dest = tl && tl.home && layout.folders.find(f => f.name === tl.home);
      if (!dest) dest = layout.folders.find(f => f.name === 'More') || layout.folders[0];
      if (!dest) { dest = { name: (tl && tl.home) || 'More', items: [], open: true }; layout.folders.push(dest); }
      dest.items.push(id);
    } else { p.list.splice(p.index, 1); layout.pinned.push(id); }
    save(); render(); syncPinButton(App.page);
  }
  // Right-click a tool (sidebar or Home) to pin or unpin it.
  function closeToolMenu() { document.querySelectorAll('.ctx-menu').forEach(m => m.remove()); }
  function toolMenu(e, id) {
    e.preventDefault(); closeToolMenu();
    const m = el('div', 'ctx-menu'); m.setAttribute('role', 'menu');
    const b = el('button', null, App.isToolPinned(id) ? 'Unpin from the top of the sidebar' : 'Pin to the top of the sidebar');
    b.setAttribute('role', 'menuitem');
    b.onclick = () => { closeToolMenu(); togglePin(id); };
    m.append(b); document.body.append(m);
    m.style.left = Math.max(8, Math.min(e.clientX, innerWidth - m.offsetWidth - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(e.clientY, innerHeight - m.offsetHeight - 8)) + 'px';
    b.focus();
  }
  document.addEventListener('click', closeToolMenu);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented) closeToolMenu(); });
  window.addEventListener('blur', closeToolMenu);
  // The pin button in a tool page's head.
  function syncPinButton(page) {
    document.querySelectorAll('.pin-btn').forEach(b => b.remove());
    const slot = tool(page) && document.querySelector(`#page-${page} .page-actions`);
    if (!slot) return;
    const on = App.isToolPinned(page);
    const b = el('button', 'btn ghost pin-btn', on ? 'Unpin' : 'Pin');
    b.type = 'button'; b.setAttribute('aria-pressed', String(on));
    b.title = on ? 'Unpin from the top of the sidebar' : 'Pin to the top of the sidebar';
    b.onclick = () => togglePin(page);
    slot.append(b);
  }
  App.renderSidebar = render;
  App.getToolGroups = () => {
    const l = ensureLayout();
    const builtIn = name => name === 'More' || DEFAULT_LAYOUT.folders.some(d => d.name === name);
    return {
      pinned: l.pinned.map(tool).filter(Boolean),
      folders: l.folders.map(f => ({ name: f.name, builtIn: builtIn(f.name), items: f.items.map(tool).filter(Boolean) })),
    };
  };
  App.isToolPinned = id => ensureLayout().pinned.includes(id);
  App.toggleToolPin = togglePin;
  App.togglePin = togglePin;
  App.toolMenu = toolMenu;
  App.syncPinButton = syncPinButton;
  App.isToolEnabled = enabled;
  App.syncSidebarActive = page => {
    document.querySelectorAll('#navTools .folder').forEach(f => {
      f.classList.toggle('has-active', !!page && !!f.querySelector(`.nav[data-page="${page}"]`));
    });
  };

  // ---------- Ctrl+K: jump to any tool or action by typing
  const ACTIONS = [
    { name: 'Home', icon: 'home', run: () => showPage('home'), keys: 'start tools overview all' },
    { name: 'Settings', icon: 'gear', run: () => showPage('settings'), keys: 'options preferences appearance language' },
    { name: 'Connect phone', icon: 'phone', run: () => showPage('connect'), keys: 'qr pair pairing code', feature: 'transfer' },
    { name: 'Check for updates', icon: 'refresh', run: () => { showPage('settings'); $('updCheck').click(); }, keys: 'update new version' },
    { name: 'Change background', icon: 'image', run: () => { showPage('settings'); $('bgChoose').scrollIntoView({ block: 'center' }); }, keys: 'wallpaper picture gif video' },
  ];
  let results = [], sel = 0;
  function openPalette() {
    $('palInput').value = '';
    filter();
    App.openDialog($('palette'), { initialFocus: $('palInput'), onCancel: closePalette });
  }
  App.openPalette = openPalette;
  function closePalette() { App.closeDialog($('palette')); }
  function filter() {
    const q = $('palInput').value.trim().toLowerCase();
    const all = [...TOOLS.filter(enabled).map(tl => ({ name: tl.name, icon: tl.icon, desc: tl.desc, keys: tl.keys, run: () => showPage(tl.id) })),
                 ...ACTIONS.filter(a => !a.feature || App.state.features[a.feature] !== false)];
    results = all.filter(r => !q || `${t(r.name)} ${r.name} ${r.desc ? t(r.desc) : ''} ${r.keys || ''}`.toLowerCase().includes(q))
                 .sort((a, b) => (t(b.name).toLowerCase().startsWith(q) ? 1 : 0) - (t(a.name).toLowerCase().startsWith(q) ? 1 : 0))
                 .slice(0, 9);
    sel = 0; draw();
  }
  function draw() {
    const list = $('palList'); list.replaceChildren();
    results.forEach((r, i) => {
      const row = el('button', 'pal-row' + (i === sel ? ' on' : ''));
      row.append(icon(r.icon), el('span', null, r.name)); if (r.desc) row.append(el('small', null, r.desc));
      row.onmouseenter = () => { sel = i; draw(); };
      row.onclick = () => { closePalette(); r.run(); };
      list.append(row);
    });
    $('palEmpty').hidden = results.length > 0;
  }
  document.addEventListener('keydown', e => {
    if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k' && App.state && !App.state.popout) {
      e.preventDefault(); $('palette').hidden ? openPalette() : closePalette(); return;
    }
    if ($('palette').hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(results.length - 1, sel + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
    else if (e.key === 'Enter' && results[sel] && (!document.activeElement || !document.activeElement.closest('#palList'))) { e.preventDefault(); const r = results[sel]; closePalette(); r.run(); }
  });
  document.addEventListener('DOMContentLoaded', () => {
    $('palInput').oninput = filter;
    $('palette').onclick = e => { if (e.target === $('palette')) closePalette(); };
    $('searchBtn').onclick = openPalette;
  });
})();
