import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DESKTOP_HTML = path.join(ROOT, 'Source/web/desktop.html');
const JS_DIR = path.join(ROOT, 'Source/web/js');
const APP_CSS = path.join(ROOT, 'Source/web/css/app.css');
const STORAGE_CSS = path.join(ROOT, 'Source/web/css/storage.css');

function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

function expandHex(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return clean.split('').map(c => c + c).join('');
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return clean;
  }
  throw new Error(`Invalid hex color: ${hex}`);
}

export function contrast(fg, bg) {
  const lum = hex => {
    const full = expandHex(hex);
    const [r, g, b] = [0, 2, 4]
      .map(i => parseInt(full.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const l1 = lum(fg);
  const l2 = lum(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export function parseCssRules(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];

  function walk(start, end) {
    let i = start;
    while (i < end) {
      while (i < end && /\s/.test(clean[i])) i++;
      if (i >= end) break;

      const openIdx = findBlockOpen(i, end);
      if (openIdx === -1) break;
      const header = clean.slice(i, openIdx).trim();
      const closeIdx = findMatchingBrace(openIdx, end);
      if (closeIdx === -1) break;

      if (/^@(?:-webkit-)?keyframes\b/i.test(header)) {
        i = closeIdx + 1;
        continue;
      }
      if (/^@(?:media|supports|layer)\b/i.test(header)) {
        walk(openIdx + 1, closeIdx);
      } else if (header) {
        out.push({ selector: header, body: clean.slice(openIdx + 1, closeIdx) });
      }
      i = closeIdx + 1;
    }
  }

  function findBlockOpen(from, end) {
    let quote = null;
    for (let i = from; i < end; i++) {
      const ch = clean[i];
      if (quote) {
        if (ch === '\\') { i++; continue; }
        if (ch === quote) quote = null;
      } else {
        if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '{') return i;
      }
    }
    return -1;
  }

  function findMatchingBrace(openIdx, end) {
    let depth = 0;
    let quote = null;
    for (let i = openIdx; i < end; i++) {
      const ch = clean[i];
      if (quote) {
        if (ch === '\\') { i++; continue; }
        if (ch === quote) quote = null;
      } else {
        if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) return i;
        }
      }
    }
    return -1;
  }

  walk(0, clean.length);
  return out;
}

function parseCssVars(body) {
  const vars = new Map();
  for (const decl of body.split(';')) {
    const idx = decl.indexOf(':');
    if (idx === -1) continue;
    const name = decl.slice(0, idx).trim();
    const val = decl.slice(idx + 1).trim();
    if (name.startsWith('--')) vars.set(name, val);
  }
  return vars;
}

function normVal(v) {
  return String(v || '').trim().toLowerCase().replace(/\s+/g, '');
}

function normRgba(v) {
  return normVal(v).replace(/,0\./g, ',.');
}

const KNOWN = new Set([
  'sEx', // created dynamically by field() helper in Source/web/js/calculator.js
  'sEy', // created dynamically by field() helper in Source/web/js/calculator.js
]);

export const rules = [
  {
    name: 'ids',
    run() {
      const html = readText(DESKTOP_HTML);
      const counts = new Map();
      for (const m of html.matchAll(/\bid="([^"]+)"/g)) {
        counts.set(m[1], (counts.get(m[1]) || 0) + 1);
      }
      const errs = [];
      for (const [id, count] of counts) {
        if (count > 1) errs.push(`Duplicate id="${id}" found ${count} times in Source/web/desktop.html`);
      }
      return errs;
    },
  },
  {
    name: 'refs',
    run() {
      const html = readText(DESKTOP_HTML);
      const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
      const jsFiles = fs.readdirSync(JS_DIR).filter(f => f.endsWith('.js')).sort();
      const jsCreated = new Set();
      const jsRefs = new Map();

      for (const file of jsFiles) {
        const src = readText(path.join(JS_DIR, file));
        for (const m of src.matchAll(/\.id\s*=\s*['"]([a-zA-Z0-9_-]+)['"]/g)) {
          jsCreated.add(m[1]);
        }
        for (const m of src.matchAll(/\bid=["']([a-zA-Z0-9_-]+)["']/g)) {
          jsCreated.add(m[1]);
        }
        for (const m of src.matchAll(/BADGE_IDS\s*=\s*\{([^}]+)\}/g)) {
          for (const v of m[1].matchAll(/:\s*['"]([a-zA-Z0-9_-]+)['"]/g)) {
            jsCreated.add(v[1]);
          }
        }
        for (const m of src.matchAll(/(?:(?<![\w$.])\$|\bgetElementById)\(\s*['"]([a-zA-Z0-9_-]+)['"]\s*\)/g)) {
          if (!jsRefs.has(m[1])) jsRefs.set(m[1], new Set());
          jsRefs.get(m[1]).add(file);
        }
        for (const m of src.matchAll(/querySelector(?:All)?\(\s*['"]#([a-zA-Z0-9_-]+)['"]\s*\)/g)) {
          if (!jsRefs.has(m[1])) jsRefs.set(m[1], new Set());
          jsRefs.get(m[1]).add(file);
        }
      }

      const errs = [];
      for (const [id, files] of jsRefs) {
        if (!htmlIds.has(id) && !jsCreated.has(id) && !KNOWN.has(id)) {
          errs.push(`Missing element id="${id}" referenced in ${[...files].join(', ')}`);
        }
      }
      return errs;
    },
  },
  {
    name: 'tokens',
    run() {
      const errs = [];
      const cssRules = parseCssRules(readText(APP_CSS));
      const rootRule = cssRules.find(r => r.selector === ':root');
      const lightRule = cssRules.find(r => r.selector === 'body.light');
      if (!rootRule) return ['Missing :root block in Source/web/css/app.css'];
      if (!lightRule) return ['Missing body.light block in Source/web/css/app.css'];

      const dark = parseCssVars(rootRule.body);
      const light = parseCssVars(lightRule.body);

      const checkHex = (scope, vars, key, expected) => {
        const got = normVal(vars.get(key));
        if (got !== expected) errs.push(`${scope} ${key} expected ${expected}, got ${vars.get(key) || '(missing)'}`);
      };
      checkHex(':root', dark, '--bg', '#09090b');
      checkHex(':root', dark, '--surface', '#18181b');
      checkHex(':root', dark, '--raised', '#27272a');
      checkHex(':root', dark, '--hover', '#3f3f46');
      if (normRgba(dark.get('--line')) !== 'rgba(244,244,245,.08)') {
        errs.push(`:root --line expected rgba(244, 244, 245, .08), got ${dark.get('--line') || '(missing)'}`);
      }
      checkHex(':root', dark, '--text', '#f4f4f5');
      checkHex(':root', dark, '--muted', '#a1a1aa');
      if (!/^#[0-9a-f]{6}$/i.test(dark.get('--faint') || '')) {
        errs.push(`:root --faint expected hex grey, got ${dark.get('--faint') || '(missing)'}`);
      }

      const sans = dark.get('--sans') || '';
      if (!sans.includes('Segoe UI Variable Text') || /Geist/i.test(sans)) {
        errs.push(`:root --sans must use Segoe UI Variable Text without Geist, got ${sans || '(missing)'}`);
      }
      const display = dark.get('--display') || '';
      if (!display.includes('Segoe UI Variable Display') || /Geist/i.test(display)) {
        errs.push(`:root --display must use Segoe UI Variable Display without Geist, got ${display || '(missing)'}`);
      }
      const mono = dark.get('--mono') || '';
      if (!mono.includes('Geist Mono')) {
        errs.push(`:root --mono must include Geist Mono, got ${mono || '(missing)'}`);
      }

      for (const [k, v] of [['--s1', '4px'], ['--s2', '8px'], ['--s3', '12px'], ['--s4', '16px'], ['--s5', '24px'], ['--s6', '32px'], ['--s7', '48px'], ['--r-sm', '4px'], ['--r-md', '8px'], ['--r-pill', '999px']]) {
        checkHex(':root', dark, k, v);
      }
      for (const [k, v] of [['--grad', 'var(--accent)'], ['--cyan', 'var(--accent)'], ['--accent-glow', 'transparent']]) {
        if (normVal(dark.get(k)) !== v) errs.push(`:root ${k} expected ${v}, got ${dark.get(k) || '(missing)'}`);
      }

      checkHex('body.light', light, '--bg', '#f4f4f5');
      checkHex('body.light', light, '--surface', '#fafafa');
      checkHex('body.light', light, '--raised', '#ffffff');
      checkHex('body.light', light, '--hover', '#e4e4e7');
      if (normRgba(light.get('--line')) !== 'rgba(24,24,27,.08)') {
        errs.push(`body.light --line expected rgba(24, 24, 27, .08), got ${light.get('--line') || '(missing)'}`);
      }
      checkHex('body.light', light, '--text', '#18181b');
      checkHex('body.light', light, '--muted', '#52525b');
      if (!/^#[0-9a-f]{6}$/i.test(light.get('--faint') || '')) {
        errs.push(`body.light --faint expected hex grey, got ${light.get('--faint') || '(missing)'}`);
      }

      for (const [scope, vars] of [['dark', dark], ['light', light]]) {
        for (const fgk of ['--text', '--muted', '--faint']) {
          const fg = vars.get(fgk);
          if (!/^#[0-9a-f]{3,6}$/i.test(fg || '')) continue;
          for (const bgk of ['--bg', '--surface', '--raised']) {
            const bg = vars.get(bgk);
            if (!/^#[0-9a-f]{3,6}$/i.test(bg || '')) continue;
            const c = contrast(fg, bg);
            if (c < 4.5) errs.push(`${scope} contrast(${fgk}=${fg}, ${bgk}=${bg}) = ${c.toFixed(2)} < 4.50`);
          }
        }
      }
      return errs;
    },
  },
  {
    name: 'wall',
    run() {
      const errs = [];
      const html = readText(DESKTOP_HTML);
      if (/\bclass="wall"/.test(html)) errs.push('desktop.html still contains class="wall"');
      const cssRules = parseCssRules(readText(APP_CSS));
      for (const r of cssRules) {
        if (/\.wall\b/.test(r.selector)) errs.push(`app.css still contains .wall selector: ${r.selector}`);
      }
      return errs;
    },
  },
  {
    name: 'decoration',
    run() {
      const errs = [];
      const nonNeutralColor = val => {
        if (/var\(--accent-glow\)|color-mix\(/i.test(val)) return true;
        if (/var\(--(?:accent|ok|good|warn|err|violet|cyan|st-good|st-warn)\b/i.test(val)) return true;
        for (const m of val.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/gi)) {
          if (m[1] !== m[2] || m[2] !== m[3]) return true;
        }
        for (const m of val.matchAll(/#([0-9a-f]{3,8})\b/gi)) {
          const h = m[1];
          if (h.length === 3 || h.length === 4) {
            if (h[0].toLowerCase() !== h[1].toLowerCase() || h[1].toLowerCase() !== h[2].toLowerCase()) return true;
          } else if (h.length === 6 || h.length === 8) {
            const [r, g, b] = [h.slice(0, 2).toLowerCase(), h.slice(2, 4).toLowerCase(), h.slice(4, 6).toLowerCase()];
            if (r !== g || g !== b) return true;
          }
        }
        return false;
      };

      for (const [label, file] of [['app.css', APP_CSS], ['storage.css', STORAGE_CSS]]) {
        const cssRules = parseCssRules(readText(file));
        for (const { selector, body } of cssRules) {
          for (const decl of body.split(';')) {
            const colon = decl.indexOf(':');
            if (colon === -1) continue;
            const prop = decl.slice(0, colon).trim().toLowerCase();
            const val = decl.slice(colon + 1).trim();

            if (prop === 'text-transform' && /^uppercase\b/i.test(val)) {
              errs.push(`${label} [${selector}] uses text-transform: uppercase`);
            }
            if (/(?:linear|radial|conic)-gradient\(/i.test(val) && !/checker|gauge|swatch\.custom/i.test(selector)) {
              errs.push(`${label} [${selector}] uses gradient in ${prop}`);
            }
            if ((prop === 'backdrop-filter' || prop === '-webkit-backdrop-filter') && !/^none\b/i.test(val)) {
              if (!/body\.(?:[\w-]+\.)*has-bg|\.modal|\bdialog\b|\.palette|\.whatsnew/i.test(selector)) {
                errs.push(`${label} [${selector}] uses ${prop}: ${val}`);
              }
            }
            if (prop === 'box-shadow' && !/^(?:none|0\s+0\s+#0000)(?:\s*!important)?$/i.test(val)) {
              if (nonNeutralColor(val)) {
                errs.push(`${label} [${selector}] uses non-neutral/glow box-shadow: ${val}`);
              }
            }
            if (/:hover\b/i.test(selector) && /translateY\(/i.test(val)) {
              errs.push(`${label} [${selector}] uses translateY() on :hover`);
            }
            if (/drop-shadow\(/i.test(val)) {
              errs.push(`${label} [${selector}] uses drop-shadow()`);
            }
          }
        }
      }

      const html = readText(DESKTOP_HTML);
      for (const banned of ['<kbd', 'brand-word', 'home-wordmark']) {
        if (html.includes(banned)) errs.push(`desktop.html still contains ${banned}`);
      }
      return errs;
    },
  },
  {
    name: 'layout',
    run() {
      const errs = [];
      const html = readText(DESKTOP_HTML);
      const voidTags = new Set([
        'meta', 'link', 'input', 'img', 'br', 'hr', 'source', 'use', 'path',
        'rect', 'circle', 'ellipse', 'stop', 'area', 'base', 'col', 'embed',
        'param', 'track', 'wbr',
      ]);
      const stack = [];
      const pages = [];

      for (const m of html.matchAll(/<(\/)?([a-zA-Z0-9]+)([^>]*)>/g)) {
        const close = !!m[1];
        const tag = m[2].toLowerCase();
        const attrs = m[3] || '';
        if (voidTags.has(tag) || attrs.trim().endsWith('/')) continue;

        if (!close) {
          const cls = (/\bclass="([^"]*)"/.exec(attrs) || [, ''])[1].split(/\s+/).filter(Boolean);
          const id = (/\bid="([^"]*)"/.exec(attrs) || [, ''])[1];
          const isCard = cls.includes('card');
          if (isCard && stack.some(s => s.isCard)) {
            const line = html.slice(0, m.index).split(/\r?\n/).length;
            errs.push(`Nested .card at desktop.html:${line} (<${tag}${id ? ` id="${id}"` : ''}>)`);
          }
          const entry = { tag, isCard, cls, id, startContent: m.index + m[0].length };
          if (tag === 'section' && cls.includes('page') && id.startsWith('page-')) {
            entry.isPage = true;
          }
          stack.push(entry);
        } else {
          for (let i = stack.length - 1; i >= 0; i--) {
            if (stack[i].tag === tag) {
              const popped = stack[i];
              stack.length = i;
              if (popped.isPage) {
                pages.push({ id: popped.id, content: html.slice(popped.startContent, m.index) });
              }
              break;
            }
          }
        }
      }

      const extractFirstDiv = str => {
        const open = /^<div\b([^>]*)>/i.exec(str);
        if (!open) return null;
        let depth = 0;
        for (const m of str.matchAll(/<(\/)?div\b[^>]*>/gi)) {
          if (!m[1]) depth++;
          else {
            depth--;
            if (depth === 0) return { attrs: open[1], inner: str.slice(open[0].length, m.index) };
          }
        }
        return null;
      };

      const toolPages = pages.filter(p => p.id !== 'page-home');
      if (toolPages.length !== 29) {
        errs.push(`Expected 29 tool pages, found ${toolPages.length}`);
      }

      for (const page of toolPages) {
        const trimmed = page.content.replace(/^\s*(?:<!--[\s\S]*?-->\s*)*/, '');
        const head = extractFirstDiv(trimmed);
        const headCls = head ? (/\bclass="([^"]*)"/.exec(head.attrs) || [, ''])[1].split(/\s+/) : [];
        if (!head || !headCls.includes('page-head')) {
          errs.push(`${page.id} must start with .page-head`);
          continue;
        }
        const firstInner = extractFirstDiv(head.inner.trimStart());
        if (!firstInner || !/<h1\b/i.test(firstInner.inner) || !/<p\b/i.test(firstInner.inner)) {
          errs.push(`${page.id} .page-head first child <div> must contain <h1> and <p>`);
        }
        if (!/<div\b[^>]*\bclass="[^"]*\bpage-actions\b[^"]*"/i.test(head.inner)) {
          errs.push(`${page.id} .page-head must contain .page-actions`);
        }
        if (/\bclass="[^"]*\bseg\b/i.test(head.inner) || /\bid="stModeTabs"/i.test(head.inner)) {
          errs.push(`${page.id} .page-head must not contain tab strip (move tabs directly under .page-head)`);
        }
      }

      return errs;
    },
  },
  {
    name: 'home',
    run() {
      const html = readText(DESKTOP_HTML);
      const m = /<section class="page" id="page-home"[\s\S]*?(?=<section class="page")/.exec(html);
      if (!m) return ['page-home missing'];
      const errs = [];
      for (const id of ['homeSearch', 'homeWhatsNew', 'homeGroups']) if (!m[0].includes(`id="${id}"`)) errs.push(`page-home needs #${id}`);
      for (const id of ['homeGreeting', 'homeMenuBtn', 'homeAllTools', 'homeSearchKbd']) if (m[0].includes(`id="${id}"`)) errs.push(`page-home must not have #${id}`);
      if (/<kbd/i.test(m[0])) errs.push('page-home must not show keyboard hints');
      return errs;
    },
  },
  {
    name: 'pin',
    run() {
      const errs = [];
      if (!/App\.togglePin = /.test(readText(path.join(JS_DIR, 'sidebar.js')))) errs.push('sidebar.js must define App.togglePin');
      for (const f of ['css/app.css', 'js/home.js']) if (/tt-pin/.test(readText(path.join(ROOT, 'Source/web', f)))) errs.push(`${f} still has the star pin (tt-pin)`);
      return errs;
    },
  },
  {
    name: 'logo',
    run() {
      const errs = [];
      const files = ['desktop.html', 'setup.html', 'setup/setup.js', 'uninstall.html', 'phone.html', 'cert.html'];
      for (const f of files) {
        const text = readText(path.join(ROOT, 'Source/web', f));
        if (/wm-l|M 152 60 H 178/.test(text)) errs.push(`${f} still has the old logo`);
        if (/SWIFT<\/b>/.test(text)) errs.push(`${f} still has the split SWIFT/LANE wordmark`);
        if (!/aria-label['"]?[:=]\s*['"]Swiftlane['"]/.test(text)) errs.push(`${f} has no labelled Swiftlane logo`);
      }
      return errs;
    },
  },
  {
    name: 'home-cards',
    run() {
      const errs = [];
      const js = readText(path.join(JS_DIR, 'home.js'));
      const m = /function formatFree\(bytes\)\s*\{[\s\S]*?\n  \}/.exec(js);
      if (!m) return ['home.js must define formatFree(bytes)'];
      const formatFree = new Function(`${m[0]}; return formatFree;`)();
      const cases = [
        [198213433344, { whole: '184', dec: '.6', unit: 'GB' }],
        [0, { whole: '0', dec: '', unit: 'GB' }],
        [5e11, { whole: '465', dec: '.7', unit: 'GB' }],
      ];
      for (const [bytes, want] of cases) {
        const got = JSON.stringify(formatFree(bytes));
        if (got !== JSON.stringify(want)) errs.push(`formatFree(${bytes}) gave ${got}, want ${JSON.stringify(want)}`);
      }
      if (/makeTab\('Pinned'/.test(readText(path.join(JS_DIR, 'sidebar.js')))) errs.push('sidebar.js still builds the Pinned tab');
      return errs;
    },
  },
  {
    name: 'topbar',
    run() {
      const errs = [];
      const html = readText(DESKTOP_HTML);
      if (!/id="topTabs"/.test(html)) errs.push('desktop.html needs #topTabs (the top bar tabs)');
      if (/<aside class="sidebar"|class="sidebar"/.test(html)) errs.push('desktop.html must not have the old .sidebar');
      const editor = /id="layoutEditor"[^\n]*/.exec(html);
      if (!editor || !editor[0].includes('id="navTools"')) errs.push('#navTools must sit inside #layoutEditor');
      const bar = /<header class="topbar"[\s\S]*?<\/header>/.exec(html);
      if (!bar) errs.push('desktop.html needs <header class="topbar">');
      else {
        for (const page of ['connect', 'settings']) {
          if (!bar[0].includes(`data-page="${page}"`)) errs.push(`top bar must keep the ${page} button (data-page="${page}")`);
        }
      }
      if (!/makeTab\(''\s*,\s*'Home'/.test(readText(path.join(JS_DIR, 'sidebar.js')))) errs.push('sidebar.js must build the Home tab (data-group="")');
      return errs;
    },
  },
  {
    // "Are you sure?" must really ask: the dialog plugin must not be able to replace confirm().
    name: 'real-confirm',
    run() {
      const out = [];
      const window = { confirm: () => 'asked', alert: () => 'asked' };
      new Function('window', readText(path.join(ROOT, 'Rust/src/keep_confirm.js')))(window);
      window.confirm = window.alert = () => 'skipped';
      if (window.confirm() !== 'asked' || window.alert() !== 'asked') out.push('keep_confirm.js lets confirm()/alert() be replaced');
      for (const file of ['Rust/src/main.rs', 'Rust/setup/src/main.rs']) {
        const src = readText(path.join(ROOT, file)), keep = src.indexOf('keep_confirm.js'), dialog = src.indexOf('tauri_plugin_dialog::init()');
        if (keep < 0 || keep > dialog) out.push(`${file}: keep-confirm must be registered before the dialog plugin`);
      }
      return out;
    },
  },
];

export function runChecks() {
  const failures = [];
  for (const rule of rules) {
    for (const msg of rule.run()) {
      failures.push(`[${rule.name}] ${msg}`);
    }
  }
  return failures;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const failures = runChecks();
  if (failures.length === 0) {
    console.log('ui ok');
    process.exit(0);
  }
  for (const line of failures) {
    console.error(line);
  }
  process.exit(1);
}
