// Storage & Cleanup — Drive Map:
// Pick a drive or folder, scan it (parallel Win32 walk or 3-second Admin NTFS $MFT),
// then explore via a mathematically inset, resizable squarified treemap + live hover inspector
// + ranked detail panel (Folders & files, Biggest files, Cleanup tips).
(() => {
  const MAP_PAD = 6;       // symmetric inner margin inside .dm-map (concentric with 12px outer radius & 6px tile radius)
  const TILE_GAP = 3;      // crisp uniform gap between adjacent tiles (1px left/top + 2px right/bottom)
  const MIN_TILE_W = 54;   // minimum readable & clickable tile width before tail rollup
  const MIN_TILE_H = 32;   // minimum readable & clickable tile height before tail rollup
  const MIN_TILE_AREA = 1900;
  const MAX_INDIVIDUAL_TILES = 36;

  const ADV_LABELS = {
    safe: 'Safe to remove',
    consider: 'Consider',
    keep: 'Should stay',
  };
  const ADV_BADGES = {
    safe: 'Safe',
    consider: 'Review',
    keep: 'Keep',
  };

  let view = null;
  let rootTop = [];       // cached top files from root so Biggest files stays useful during drilldown
  let drivesList = [];
  let activeDrive = '';
  let scanning = null;
  let detailTab = 'items';
  let advTab = 'safe';
  let rafDraw = 0;
  let lastRolledStart = -1;

  const tr = s => (typeof t === 'function' ? t(s) : s);

  function normDrive(p) {
    return String(p || '').replace(/[\\/]+$/, '').toUpperCase();
  }

  function itemLabel(i) {
    if (!i) return '';
    if (i.kind === 'group') {
      const n = i.count || (i.members ? i.members.length : 0);
      return `+${n.toLocaleString()} ${tr('smaller items')}`;
    }
    if (i.kind === 'small') {
      if (i.bucket === 'overflow' || /^\d+\s+more$/i.test(String(i.name || ''))) {
        return `+${(i.count || 0).toLocaleString()} ${tr('more items')}`;
      }
      return `${tr(i.name || 'Smaller files')} (${(i.count || 0).toLocaleString()})`;
    }
    return i.name || '';
  }

  function tileClass(i) {
    if (!i) return 'dm-k-other';
    if (i.kind === 'group') return 'dm-small dm-group';
    if (i.kind === 'small') return 'dm-small';
    if (i.kind === 'dir') return 'dm-dir';
    return 'dm-' + kindOf(i.name || '').cls;
  }

  function swatchClass(i) {
    if (!i) return 'dm-k-other';
    if (i.kind === 'group' || i.kind === 'small') return 'dm-small';
    if (i.kind === 'dir') return 'dm-dir';
    return 'dm-' + kindOf(i.name || '').cls;
  }

  function humanKind(i) {
    if (!i) return '';
    if (i.kind === 'group') {
      const n = i.count || (i.members ? i.members.length : 0);
      return `${n.toLocaleString()} ${tr('smaller items grouped')}`;
    }
    if (i.kind === 'small') {
      const n = i.count || 0;
      return `${n.toLocaleString()} ${tr('files')}`;
    }
    if (i.kind === 'dir') {
      const cnt = typeof i.count === 'number' ? ` · ${i.count.toLocaleString()} ${tr('files')}` : '';
      return tr('Folder') + cnt;
    }
    const k = kindOf(i.name || '').cls;
    if (k === 'k-vid') return tr('Video file');
    if (k === 'k-img') return tr('Picture');
    if (k === 'k-aud') return tr('Audio file');
    if (k === 'k-zip') return tr('Archive');
    if (k === 'k-pdf') return tr('PDF document');
    if (k === 'k-doc') return tr('Document');
    return tr('File');
  }

  function fmtPct(part, total) {
    if (!total || total <= 0) return '0%';
    const p = (part / total) * 100;
    if (p >= 10) return Math.round(p) + '%';
    if (p >= 0.1) return p.toFixed(1) + '%';
    return '<0.1%';
  }

  function setBusy(jobId) {
    scanning = jobId || null;
    const busy = !!scanning;
    const status = $('diskStatus');
    if (status) status.hidden = !busy;
    const folderBtn = $('diskFolder');
    if (folderBtn) folderBtn.disabled = busy;
    const mftBtn = $('diskMftBtn');
    const mftSel = $('diskMftDrive');
    if (mftBtn) mftBtn.disabled = busy || !(mftSel && mftSel.options.length);
    if (busy && $('diskStatusText')) $('diskStatusText').textContent = tr('Starting…');
    updateEmptyGuide();
  }

  function updateEmptyGuide() {
    const guide = $('diskEmptyState');
    if (guide) guide.hidden = !!view || !!scanning;
  }

  // ---------- Airtight Integer-Snapped Squarified Treemap Layout ----------

  function worstAspectRatio(rowAreas, side) {
    if (!rowAreas.length || side <= 0) return Infinity;
    let sum = 0, max = 0, min = Infinity;
    for (let i = 0; i < rowAreas.length; i++) {
      const a = rowAreas[i];
      sum += a;
      if (a > max) max = a;
      if (a < min) min = a;
    }
    if (sum <= 0 || min <= 0) return Infinity;
    const s2 = side * side;
    const sum2 = sum * sum;
    return Math.max((s2 * max) / sum2, sum2 / (s2 * min));
  }

  // Partition [pad, W - pad] x [pad, H - pad] strictly on integer boundaries so
  // tiles never drift, overlap, or clip against rounded outer corners.
  function squarifyExact(items, W, H, pad, gap) {
    const out = [];
    const iw = Math.floor(W) - pad * 2;
    const ih = Math.floor(H) - pad * 2;
    if (iw <= 0 || ih <= 0 || !items.length) return out;

    let remTotal = 0;
    for (let i = 0; i < items.length; i++) remTotal += items[i].size;
    if (remTotal <= 0) return out;

    const maxRight = pad + iw;
    const maxBottom = pad + ih;
    const gapLead = Math.floor(gap / 2);      // 1px on internal left/top edges
    const gapTrail = gap - gapLead;           // 2px on internal right/bottom edges

    let rx = pad;
    let ry = pad;
    let rw = iw;
    let rh = ih;
    let idx = 0;

    while (idx < items.length && rw > 0 && rh > 0 && remTotal > 0) {
      const horizontalSplit = rw >= rh; // true => carve vertical column strip of width `thick` along left
      const side = horizontalSplit ? rh : rw;
      const span = horizontalSplit ? rw : rh;
      const scale = (rw * rh) / remTotal;

      // Greedily build a row/column strip while aspect ratio improves.
      const row = [items[idx]];
      const rowAreas = [items[idx].size * scale];
      let worst = worstAspectRatio(rowAreas, side);
      let nextIdx = idx + 1;
      while (nextIdx < items.length) {
        const candArea = items[nextIdx].size * scale;
        rowAreas.push(candArea);
        const nextWorst = worstAspectRatio(rowAreas, side);
        if (nextWorst > worst) {
          rowAreas.pop();
          break;
        }
        row.push(items[nextIdx]);
        worst = nextWorst;
        nextIdx++;
      }

      let rowSize = 0;
      for (let j = 0; j < row.length; j++) rowSize += row[j].size;

      const isLastStrip = nextIdx >= items.length;
      const stripsRemaining = items.length - nextIdx;
      let stripThick;
      if (isLastStrip) {
        stripThick = span;
      } else {
        const rawThick = Math.round((rowSize / remTotal) * span);
        const maxThick = Math.max(1, span - (stripsRemaining > 0 ? 1 : 0));
        stripThick = Math.max(1, Math.min(maxThick, rawThick));
      }

      // Snap each cell inside the strip along `side` using cumulative size proportions.
      let cum = 0;
      let prevPx = 0;
      for (let j = 0; j < row.length; j++) {
        cum += row[j].size;
        let nextPx = (j === row.length - 1) ? side : Math.round((cum / rowSize) * side);
        if (nextPx < prevPx) nextPx = prevPx;
        if (nextPx > side) nextPx = side;

        const cx0 = horizontalSplit ? rx : rx + prevPx;
        const cx1 = horizontalSplit ? rx + stripThick : rx + nextPx;
        const cy0 = horizontalSplit ? ry + prevPx : ry;
        const cy1 = horizontalSplit ? ry + nextPx : ry + stripThick;

        const leftIn = cx0 > pad ? gapLead : 0;
        const rightIn = cx1 < maxRight ? gapTrail : 0;
        const topIn = cy0 > pad ? gapLead : 0;
        const botIn = cy1 < maxBottom ? gapTrail : 0;

        let x = cx0 + leftIn;
        let y = cy0 + topIn;
        let x2 = cx1 - rightIn;
        let y2 = cy1 - botIn;

        // Hard clamp to strictly inside [pad, maxRight] x [pad, maxBottom]
        if (x < pad) x = pad;
        if (y < pad) y = pad;
        if (x2 > maxRight) x2 = maxRight;
        if (y2 > maxBottom) y2 = maxBottom;
        if (x2 <= x) {
          if (x < maxRight) x2 = Math.min(maxRight, x + 1);
          else x = Math.max(pad, x2 - 1);
        }
        if (y2 <= y) {
          if (y < maxBottom) y2 = Math.min(maxBottom, y + 1);
          else y = Math.max(pad, y2 - 1);
        }

        out.push({
          item: row[j],
          x,
          y,
          w: Math.max(1, x2 - x),
          h: Math.max(1, y2 - y),
        });
        prevPx = nextPx;
      }

      if (horizontalSplit) {
        rx += stripThick;
        rw -= stripThick;
      } else {
        ry += stripThick;
        rh -= stripThick;
      }
      remTotal -= rowSize;
      idx = nextIdx;
    }

    return out;
  }

  function makeGroupItem(members) {
    let size = 0;
    for (const m of members) {
      size += m.size || 0;
    }
    const count = members.length;
    return {
      kind: 'group',
      name: `+${count} smaller items`,
      size,
      count,
      members,
    };
  }

  // Iteratively roll unreadable tail slivers into one clean "+N smaller items" tile.
  function layoutTreemap(rawItems, W, H) {
    const positive = rawItems
      .filter(i => i && i.size > 0)
      .slice()
      .sort((a, b) => b.size - a.size);

    if (!positive.length || W < MAP_PAD * 2 + 20 || H < MAP_PAD * 2 + 20) {
      return { rects: [], rolledStart: -1 };
    }

    let visible = positive.slice(0, MAX_INDIVIDUAL_TILES);
    const grouped = positive.slice(MAX_INDIVIDUAL_TILES);

    const buildCandidate = () => {
      if (!grouped.length) return visible;
      const gItem = makeGroupItem(grouped);
      // Keep candidate sorted largest-first so the rollup tile gets an honest, square-ish spot
      return [...visible, gItem].sort((a, b) => b.size - a.size);
    };

    let rects = squarifyExact(buildCandidate(), W, H, MAP_PAD, TILE_GAP);

    // Pop smallest individual items until every individual tile is readable/clickable
    // AND if a group tile exists, try to keep it readable too when there are enough items.
    while (visible.length > 1) {
      const hasUnreadableIndividual = rects.some(r =>
        r.item.kind !== 'group' && (r.w < MIN_TILE_W || r.h < MIN_TILE_H || (r.w * r.h) < MIN_TILE_AREA)
      );
      const groupRect = rects.find(r => r.item.kind === 'group');
      const groupTooSmall = groupRect && grouped.length >= 1 && (groupRect.w < MIN_TILE_W || groupRect.h < MIN_TILE_H);

      if (!hasUnreadableIndividual && !groupTooSmall) break;

      grouped.unshift(visible.pop());
      rects = squarifyExact(buildCandidate(), W, H, MAP_PAD, TILE_GAP);
    }

    // Avoid a meaningless "+1 smaller items" rollup if only 1 normal item ended up grouped.
    if (grouped.length === 1 && grouped[0].kind !== 'small') {
      if (visible.length > 1) {
        // Check whether adding 1 more makes a clean "+2 smaller items" group, OR showing it directly is fine
        const directRects = squarifyExact([...visible, grouped[0]], W, H, MAP_PAD, TILE_GAP);
        const directOk = directRects.every(r => r.w >= 44 && r.h >= 26);
        if (directOk) {
          return { rects: directRects, rolledStart: -1 };
        }
        grouped.unshift(visible.pop());
        rects = squarifyExact(buildCandidate(), W, H, MAP_PAD, TILE_GAP);
      } else {
        // Only 2 total items: show both directly instead of "+1 smaller items"
        rects = squarifyExact([...visible, grouped[0]], W, H, MAP_PAD, TILE_GAP);
        return { rects, rolledStart: -1 };
      }
    }

    return {
      rects,
      rolledStart: grouped.length ? visible.length : -1,
    };
  }

  // ---------- Live Hover Inspector Bar ----------

  function setInspector(item) {
    const bar = $('diskInspector');
    const dot = $('diskInspDot');
    const nameEl = $('diskInspName');
    const statsEl = $('diskInspStats');
    const kindEl = $('diskInspKind');
    const hintEl = $('diskInspHint');
    if (!bar || !nameEl) return;

    if (!item) {
      bar.classList.add('idle');
      bar.classList.remove('active');
      if (dot) dot.className = 'dm-insp-dot';
      nameEl.removeAttribute('translate');
      nameEl.textContent = tr('Hover any block to inspect · Click a folder to open it · Click a file to show in Explorer');
      if (statsEl) statsEl.hidden = true;
      if (kindEl) kindEl.hidden = true;
      if (hintEl) hintEl.hidden = true;
      return;
    }

    bar.classList.remove('idle');
    bar.classList.add('active');
    if (dot) dot.className = 'dm-insp-dot ' + swatchClass(item);

    const total = (view && view.size) || 0;
    const pct = fmtPct(item.size, total);
    const label = itemLabel(item);
    nameEl.setAttribute('translate', (item.kind === 'dir' || item.kind === 'file') ? 'no' : 'yes');
    nameEl.textContent = label;
    nameEl.title = item.path || label;

    if (statsEl) {
      statsEl.hidden = false;
      statsEl.textContent = `${fmtSize(item.size)} · ${pct}`;
    }

    if (kindEl) {
      kindEl.hidden = false;
      if (item.kind === 'group' && item.members && item.members.length) {
        const preview = item.members.slice(0, 3).map(m => `${m.name} (${fmtSize(m.size)})`).join(', ');
        const extra = item.members.length > 3 ? ` +${item.members.length - 3}` : '';
        kindEl.textContent = `${tr('Includes')}: ${preview}${extra}`;
      } else {
        kindEl.textContent = humanKind(item);
      }
    }

    if (hintEl) {
      let hint = '';
      if (item.kind === 'dir') hint = tr('Click to open folder');
      else if (item.kind === 'file') hint = tr('Click to show in Explorer');
      else if (item.kind === 'group') hint = tr('Click to view all in list');
      hintEl.hidden = !hint;
      hintEl.textContent = hint;
    }
  }

  // ---------- Treemap Renderer ----------

  function drawMap() {
    const box = $('diskMap');
    if (!box) return;
    box.replaceChildren();
    if (!view) return;

    const W = box.clientWidth;
    const H = box.clientHeight;
    if (W < 40 || H < 40) return;

    const total = view.size || view.items.reduce((a, x) => a + (x.size || 0), 0);
    const { rects, rolledStart } = layoutTreemap(view.items || [], W, H);
    lastRolledStart = rolledStart;

    const frag = document.createDocumentFragment();
    for (const r of rects) {
      const i = r.item;
      const tile = el('div', 'dm-tile ' + tileClass(i));
      tile.style.left = r.x + 'px';
      tile.style.top = r.y + 'px';
      tile.style.width = r.w + 'px';
      tile.style.height = r.h + 'px';

      const label = itemLabel(i);
      const pct = fmtPct(i.size, total);
      const isInteractive = i.kind === 'dir' || i.kind === 'file' || i.kind === 'group';
      if (isInteractive) {
        tile.tabIndex = 0;
        tile.setAttribute('role', 'button');
      }

      // Adaptive label rendering matched strictly to tile geometry (zero vertical/horizontal clipping)
      if (r.w >= 130 && r.h >= 54) {
        const nm = el('b', null, label);
        nm.setAttribute('translate', (i.kind === 'dir' || i.kind === 'file') ? 'no' : 'yes');
        const meta = el('span', 'dm-tile-meta', `${fmtSize(i.size)} · ${pct}`);
        meta.setAttribute('translate', 'no');
        tile.append(nm, meta);
      } else if (r.w >= 62 && r.h >= 44) {
        tile.classList.add('dm-medium');
        if (i.kind === 'group' && r.h >= 62) tile.classList.add('dm-wrap');
        const nm = el('b', null, label);
        nm.setAttribute('translate', (i.kind === 'dir' || i.kind === 'file') ? 'no' : 'yes');
        const meta = el('span', 'dm-tile-meta', fmtSize(i.size));
        meta.setAttribute('translate', 'no');
        tile.append(nm, meta);
      } else if (r.w >= 46 && r.h >= 26) {
        tile.classList.add('dm-compact');
        if (r.h >= 44) tile.classList.add('dm-tall');
        const nm = el('b', null, label);
        nm.setAttribute('translate', (i.kind === 'dir' || i.kind === 'file') ? 'no' : 'yes');
        tile.append(nm);
      } else {
        tile.classList.add('dm-micro');
      }

      if (i.kind === 'group' && i.members && i.members.length) {
        const topNames = i.members.slice(0, 5).map(m => `${m.name} (${fmtSize(m.size)})`).join(', ');
        const moreCount = i.members.length > 5 ? ` … +${i.members.length - 5}` : '';
        tile.title = `${label} · ${fmtSize(i.size)} (${pct})\n${topNames}${moreCount}`;
      } else {
        tile.title = `${label} · ${fmtSize(i.size)} (${pct})`;
      }

      tile.addEventListener('mouseenter', () => setInspector(i));
      tile.addEventListener('focus', () => setInspector(i));

      const activate = () => {
        if (i.kind === 'dir' && i.path) open(i.path);
        else if (i.kind === 'file' && i.path) App.api.disk_reveal(i.path);
        else if (i.kind === 'group') revealRolledItems();
      };
      if (isInteractive) {
        tile.onclick = activate;
        tile.onkeydown = e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            activate();
          }
        };
      }

      frag.append(tile);
    }

    box.append(frag);
    setInspector(null);
  }

  function scheduleDrawMap() {
    if (rafDraw) cancelAnimationFrame(rafDraw);
    rafDraw = requestAnimationFrame(() => {
      rafDraw = 0;
      drawMap();
    });
  }

  function revealRolledItems() {
    switchDetailTab('items');
    const list = $('diskList');
    if (!list) return;
    const rows = list.querySelectorAll('.dm-rank-row');
    rows.forEach(row => row.classList.remove('dm-highlight'));
    const idx = lastRolledStart >= 0 ? Math.min(lastRolledStart, rows.length - 1) : 0;
    if (idx >= 0 && rows[idx]) {
      rows[idx].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      for (let k = idx; k < Math.min(rows.length, idx + 8); k++) {
        rows[k].classList.add('dm-highlight');
      }
      setTimeout(() => {
        for (let k = idx; k < Math.min(rows.length, idx + 8); k++) {
          if (rows[k]) rows[k].classList.remove('dm-highlight');
        }
      }, 2200);
    }
  }

  // ---------- Right-Hand Ranked Detail Panel ----------

  function switchDetailTab(next) {
    detailTab = next || 'items';
    const tabs = $('diskDetailTabs');
    if (tabs) {
      tabs.querySelectorAll('button[data-v]').forEach(btn => {
        const on = btn.dataset.v === detailTab;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    }
    const pItems = $('diskPanelItems');
    const pTop = $('diskTopCard');
    const pAdv = $('diskAdvisorCard');
    if (pItems) pItems.hidden = detailTab !== 'items';
    if (pTop) pTop.hidden = detailTab !== 'top';
    if (pAdv) pAdv.hidden = detailTab !== 'advice';
  }

  function rankItemRow(i, total, showPathHint) {
    const row = el('div', 'dm-rank-row' + (i.kind === 'dir' && i.path ? ' clickable' : ''));
    const swatch = el('i', 'dm-rank-swatch ' + swatchClass(i));
    const meta = el('div', 'dm-rank-meta');

    const top = el('div', 'dm-rank-top');
    const nm = el('span', 'dm-rank-name', itemLabel(i));
    nm.setAttribute('translate', (i.kind === 'dir' || i.kind === 'file') ? 'no' : 'yes');
    const sz = el('span', 'dm-rank-size', fmtSize(i.size || 0));
    sz.setAttribute('translate', 'no');
    top.append(nm, sz);

    const sub = el('div', 'dm-rank-sub');
    const parts = [];
    if (total > 0) parts.push(fmtPct(i.size || 0, total));
    if (i.kind === 'dir' && typeof i.count === 'number') parts.push(`${i.count.toLocaleString()} ${tr('files')}`);
    else if (showPathHint && i.path) parts.push(i.path);
    if (i.denied) parts.push(tr('some contents not readable'));
    sub.textContent = parts.join(' · ');
    if (showPathHint && i.path) sub.setAttribute('translate', 'no');

    meta.append(top);
    if (sub.textContent) meta.append(sub);
    if (total > 0) {
      const bar = el('div', 'dm-bar');
      bar.style.setProperty('--p', Math.min(1, Math.max(0, (i.size || 0) / total)));
      meta.append(bar);
    }

    row.append(swatch, meta);
    if (i.path) {
      row.title = i.path;
      const acts = el('div', 'dm-rank-acts');
      acts.append(miniBtn('open', tr('Show in File Explorer'), () => App.api.disk_reveal(i.path)));
      if (!i.protected) {
        acts.append(miniBtn('trash', tr('Move to the Recycle Bin'), () => trash(i)));
      }
      row.append(acts);
      if (i.kind === 'dir') {
        row.onclick = () => open(i.path);
      }
    }
    return row;
  }

  function advisorRow(item, tier) {
    const row = el('div', 'dm-rank-row' + (item.kind === 'dir' && item.path ? ' clickable' : ''));
    const swatch = el('i', 'dm-rank-swatch ' + swatchClass(item));
    const meta = el('div', 'dm-rank-meta');

    const top = el('div', 'dm-rank-top');
    const nm = el('span', 'dm-rank-name', item.name);
    nm.setAttribute('translate', 'no');
    const sz = el('span', 'dm-rank-size', fmtSize(item.size || 0));
    sz.setAttribute('translate', 'no');
    top.append(nm, sz);

    const sub = el('div', 'dm-rank-sub wrap', tr(item.reason || ''));
    meta.append(top, sub);
    row.append(swatch, meta);

    row.title = item.path || '';
    const acts = el('div', 'dm-rank-acts');
    acts.style.opacity = '1';
    acts.append(el('span', `dm-adv-tag dm-adv-${tier}`, tr(ADV_BADGES[tier] || tier)));
    if (item.path) {
      acts.append(miniBtn('open', tr('Show in File Explorer'), () => App.api.disk_reveal(item.path)));
      // Never offer a Recycle Bin button on `keep` items or any protected path.
      if (tier !== 'keep' && !item.protected) {
        acts.append(miniBtn('trash', tr('Move to the Recycle Bin'), () => trash(item)));
      }
      if (item.kind === 'dir') {
        row.onclick = () => open(item.path);
      }
    }
    row.append(acts);
    return row;
  }

  function renderAdvisor() {
    const advice = view && view.advice;
    const safe = (advice && Array.isArray(advice.safe)) ? advice.safe : [];
    const consider = (advice && Array.isArray(advice.consider)) ? advice.consider : [];
    const keep = (advice && Array.isArray(advice.keep)) ? advice.keep : [];
    const tiers = { safe, consider, keep };

    const safeBytes = safe.reduce((a, x) => a + (x.size || 0), 0);
    const totalCount = safe.length + consider.length + keep.length;
    const badge = $('diskTabCountAdvice');
    if (badge) {
      badge.textContent = safeBytes > 0 ? fmtSize(safeBytes) : String(totalCount);
    }

    const tabs = $('diskAdvTabs');
    if (tabs) {
      tabs.querySelectorAll('button[data-v]').forEach(btn => {
        const key = btn.dataset.v;
        const list = tiers[key] || [];
        const totalBytes = list.reduce((a, x) => a + (x.size || 0), 0);
        const base = tr(ADV_LABELS[key] || key);
        btn.textContent = list.length ? `${base} (${list.length} · ${fmtSize(totalBytes)})` : `${base} (0)`;
        btn.classList.toggle('on', key === advTab);
      });
    }

    const active = tiers[advTab] || [];
    const empty = $('diskAdvEmpty');
    if (empty) empty.hidden = active.length > 0;
    const listEl = $('diskAdvList');
    if (listEl) listEl.replaceChildren(...active.map(item => advisorRow(item, advTab)));
  }

  function currentTopFiles() {
    if (!view) return [];
    if (Array.isArray(view.top) && view.top.length) {
      rootTop = view.top.slice();
      return view.top;
    }
    if (!rootTop.length) return [];
    const curPath = String(view.path || '').toLowerCase().replace(/[\\/]+$/, '');
    if (!curPath) return rootTop;
    const prefix = curPath + '\\';
    return rootTop.filter(f => {
      const fp = String(f.path || '').toLowerCase();
      return fp.startsWith(prefix) || fp.startsWith(curPath + '/');
    });
  }

  function render(v) {
    if (v !== undefined) {
      view = v;
      if (v && Array.isArray(v.top) && v.top.length) rootTop = v.top.slice();
      else if (v && v.crumbs && v.crumbs.length <= 1) rootTop = (v.top || []).slice();
      if (v && v.root) {
        const drv = normDrive(v.root);
        if (drivesList.some(d => normDrive(d.path) === drv)) {
          activeDrive = drivesList.find(d => normDrive(d.path) === drv).path;
          syncDriveSelection();
        }
      }
    }
    const result = $('diskResult');
    if (result) result.hidden = !view;
    updateEmptyGuide();
    if (!view) return;

    const crumbs = $('diskCrumbs');
    if (crumbs) {
      crumbs.replaceChildren();
      (view.crumbs || []).forEach((c, n) => {
        if (n) crumbs.append(el('span', 'sep', '›'));
        const b = el('button', 'crumb', n ? c.name : c.path);
        b.setAttribute('translate', 'no');
        b.title = c.path;
        b.onclick = () => open(c.path);
        crumbs.append(b);
      });
    }

    const totalEl = $('diskTotal');
    if (totalEl) totalEl.textContent = `${fmtSize(view.size || 0)} · ${(view.files || 0).toLocaleString()} ${tr('files')}`;
    const upBtn = $('diskUp');
    if (upBtn) upBtn.disabled = !view.crumbs || view.crumbs.length < 2;

    // Right panel header
    const detailTitle = $('diskDetailTitle');
    const detailSub = $('diskDetailSub');
    const lastCrumb = view.crumbs && view.crumbs.length ? view.crumbs[view.crumbs.length - 1] : null;
    if (detailTitle) detailTitle.textContent = lastCrumb ? (view.crumbs.length > 1 ? lastCrumb.name : lastCrumb.path) : tr('In this folder');
    if (detailSub) detailSub.textContent = fmtSize(view.size || 0);

    // Folders & files list (all items, ranked biggest first)
    const items = (view.items || []).filter(i => i && i.size > 0);
    const listEl = $('diskList');
    if (listEl) listEl.replaceChildren(...items.map(i => rankItemRow(i, view.size || 0, false)));
    const countItems = $('diskTabCountItems');
    if (countItems) countItems.textContent = String(items.length);

    // Biggest files list (uses cached rootTop filtered to subfolder when drilled down)
    const topFiles = currentTopFiles();
    const topEl = $('diskTop');
    const topEmpty = $('diskTopEmpty');
    if (topEl) topEl.replaceChildren(...topFiles.map(i => rankItemRow({ ...i, kind: 'file' }, view.size || 0, true)));
    if (topEmpty) topEmpty.hidden = topFiles.length > 0;
    const countTop = $('diskTabCountTop');
    if (countTop) countTop.textContent = String(topFiles.length);

    renderAdvisor();
    switchDetailTab(detailTab);
    drawMap();
  }

  // ---------- Actions & Drive Overview ----------

  async function open(path) {
    const v = await App.api.disk_view(path);
    if (v) render(v);
  }

  async function trash(i) {
    const what = i.kind === 'dir' ? tr('the folder') + ` "${i.name}" (${fmtSize(i.size)})` : `"${i.name}" (${fmtSize(i.size)})`;
    if (!confirm(tr('Move') + ' ' + what + ' ' + tr('to the Recycle Bin? You can restore it from there.'))) return;
    const r = await App.api.disk_trash(i.path);
    if (r && r.error) toast(r.error);
    else if (r) {
      render(r);
      toast(tr('Moved to the Recycle Bin'));
    }
  }

  async function scan(path) {
    if (scanning) return;
    const r = await App.api.disk_scan(path);
    if (r && r.error) { toast(r.error); return; }
    if (r) setBusy(r);
  }

  async function scanMft(explicitDrive) {
    if (scanning) return;
    const sel = $('diskMftDrive');
    const drive = explicitDrive || activeDrive || (sel ? sel.value : '');
    if (!drive) { toast(tr('No NTFS drive selected')); return; }
    const r = await App.api.disk_scan_mft(drive);
    if (r && r.error) { toast(r.error); return; }
    if (r) setBusy(r);
  }

  function syncDriveSelection() {
    const sel = $('diskMftDrive');
    if (sel && activeDrive && [...sel.options].some(o => o.value === activeDrive)) {
      sel.value = activeDrive;
    }
    const letter = normDrive(activeDrive || (sel && sel.value) || '');
    const mftLabel = $('diskMftLabel');
    if (mftLabel) {
      mftLabel.textContent = letter
        ? `${tr('Quick full scan')} ${letter} (${tr('Admin · ~3s')})`
        : `${tr('Quick full scan')} (${tr('Admin · ~3s')})`;
    }
    const box = $('diskDrives');
    if (box) {
      box.querySelectorAll('.dm-drive').forEach(btn => {
        btn.classList.toggle('active', normDrive(btn.dataset.path) === letter);
      });
    }
  }

  function populateMftDrives(ds) {
    const sel = $('diskMftDrive');
    if (!sel) return;
    const prev = activeDrive || sel.value;
    const fixed = ds.filter(d => !d.removable);
    const choices = fixed.length ? fixed : ds;
    sel.replaceChildren();
    for (const d of choices) {
      const opt = el('option');
      const letter = normDrive(d.path);
      opt.value = d.path || letter;
      opt.setAttribute('translate', 'no');
      opt.textContent = d.label ? `${letter} · ${d.label}` : letter;
      sel.append(opt);
    }
    if (prev && [...sel.options].some(o => normDrive(o.value) === normDrive(prev))) {
      const match = [...sel.options].find(o => normDrive(o.value) === normDrive(prev));
      sel.value = match.value;
      activeDrive = match.value;
    } else if (sel.options.length) {
      activeDrive = sel.options[0].value;
      sel.value = activeDrive;
    }
    const mftBtn = $('diskMftBtn');
    if (mftBtn && !scanning) mftBtn.disabled = !sel.options.length;
    syncDriveSelection();
  }

  async function loadDrives() {
    const raw = await App.api.disk_drives();
    const ds = Array.isArray(raw) ? raw : [];
    drivesList = ds;

    const container = $('diskDrives');
    if (container) {
      container.replaceChildren(...ds.map(d => {
        const c = el('button', 'dm-drive');
        c.type = 'button';
        c.dataset.path = d.path || '';
        const total = d.total || 0;
        const used = d.used != null ? d.used : Math.max(0, total - (d.free || 0));
        const usedFrac = total > 0 ? used / total : 0;
        const freeFrac = total > 0 ? (d.free || 0) / total : 1;
        const usedPct = Math.round(usedFrac * 100);
        const isFull = freeFrac < 0.08 || usedFrac > 0.92;
        const isWarn = !isFull && (freeFrac < 0.12 || usedFrac > 0.85);

        const head = el('div', 'dm-drive-head');
        const letterPill = el('span', 'dm-drive-letter', normDrive(d.path));
        letterPill.setAttribute('translate', 'no');
        const nameEl = el('span', 'dm-drive-name', d.label || tr('Local disk'));
        nameEl.setAttribute('translate', 'no');
        const pctEl = el('span', 'dm-drive-pct' + (isFull ? ' full' : isWarn ? ' warn' : ''), `${usedPct}%`);
        pctEl.setAttribute('translate', 'no');
        head.append(letterPill, nameEl, pctEl);

        const bar = el('div', 'dm-bar big' + (isFull ? ' full' : isWarn ? ' warn' : ''));
        bar.style.setProperty('--p', Math.min(1, Math.max(0, usedFrac)));

        const foot = el('div', 'dm-drive-foot');
        const freeTxt = el('span', null, `${fmtSize(d.free || 0)} ${tr('free of')} ${fmtSize(total)}`);
        foot.append(freeTxt);
        if (isFull || isWarn) {
          foot.append(el('span', 'dm-drive-flag' + (isFull ? ' full' : ''), tr('nearly full')));
        }

        c.append(head, bar, foot);
        c.title = `${normDrive(d.path)} ${d.label || ''} · ${fmtSize(d.free || 0)} ${tr('free of')} ${fmtSize(total)} — ${tr('Click to scan')}`;
        c.onclick = () => {
          activeDrive = d.path;
          syncDriveSelection();
          scan(d.path);
        };
        return c;
      }));
    }
    populateMftDrives(ds);
  }

  App.on('disk', render);
  App.on('job', job => {
    if (job.kind !== 'disk' || job.id !== scanning) return;
    if (job.status === 'running') {
      if ($('diskStatusText')) $('diskStatusText').textContent = job.text || '';
    } else {
      setBusy(null);
      if (job.status === 'error') toast(job.text);
    }
  });

  // Expose pure layout helper for automated geometry verification tests
  App._diskmapLayout = { layoutTreemap, squarifyExact, MAP_PAD, TILE_GAP };

  App.pages.diskmap = {
    init() {
      const folderBtn = $('diskFolder');
      if (folderBtn) folderBtn.onclick = async () => { const f = await App.api.disk_pick(); if (f) scan(f); };
      const mftBtn = $('diskMftBtn');
      if (mftBtn) mftBtn.onclick = () => scanMft();
      const cancelBtn = $('diskCancel');
      if (cancelBtn) cancelBtn.onclick = () => scanning && App.api.cancel_job(scanning);
      const upBtn = $('diskUp');
      if (upBtn) upBtn.onclick = () => view && view.crumbs && view.crumbs.length > 1 && open(view.crumbs[view.crumbs.length - 2].path);
      const rescanBtn = $('diskRescan');
      if (rescanBtn) rescanBtn.onclick = () => view && scan(view.root);

      const detailTabs = $('diskDetailTabs');
      if (detailTabs) {
        detailTabs.querySelectorAll('button[data-v]').forEach(btn => {
          btn.onclick = () => switchDetailTab(btn.dataset.v || 'items');
        });
      }

      const advTabs = $('diskAdvTabs');
      if (advTabs) {
        advTabs.querySelectorAll('button[data-v]').forEach(btn => {
          btn.onclick = () => {
            advTab = btn.dataset.v || 'safe';
            renderAdvisor();
          };
        });
      }

      const mapBox = $('diskMap');
      if (mapBox) {
        mapBox.addEventListener('mouseleave', () => setInspector(null));
        new ResizeObserver(() => scheduleDrawMap()).observe(mapBox);
      }
      window.addEventListener('resize', scheduleDrawMap);
    },
    show() {
      loadDrives();
      if (view) scheduleDrawMap();
    },
    drop() { toast(tr('Drop a folder, or pick a drive above')); },
    dropAll(data) { if (data.folders && data.folders.length) scan(data.folders[0]); },
  };
})();
