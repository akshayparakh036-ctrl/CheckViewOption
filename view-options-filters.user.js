// ==UserScript==
// @name         Dwell Board - Dot + Header Filters (main page)
// @namespace    https://tampermonkey.net/
// @version      4.5
// @description  ONE script: purple dot sets the table columns, reads ALL pages of the table and gives a floating filter panel + combined results table. Includes a forced self-update watchdog.
// @match        https://logistics.amazon.co.uk/*
// @match        https://logistics.azon.co.uk/*
// @match        https://*.last-mile.amazon.dev/*
// @match        https://*.last-mile.azon.dev/*
// @grant        GM_xmlhttpRequest
// @grant        GM_openInTab
// @grant        GM_notification
// @grant        GM_registerMenuCommand
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addValueChangeListener
// @connect      raw.githubusercontent.com
// @downloadURL  https://raw.githubusercontent.com/akshayparakh036-ctrl/CheckViewOption/refs/heads/main/view-options-filters.user.js?v=4.5
// @updateURL    https://raw.githubusercontent.com/akshayparakh036-ctrl/CheckViewOption/refs/heads/main/view-options-filters.user.js?v=4.5
// @author       Akshay(akparaks)
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  /* ---------------- CONFIG ---------------- */
  // Both spellings are accepted (amazon / azon) so the script works whichever one your network uses.
  const TOP_HOST_RE = /^logistics\.(amazon|azon)\.co\.uk$/;          // main page (dot + filter panel)
  const FRAME_HOST_RE = /\.last-mile\.(amazon|azon)\.dev$/;          // iframe with the table
  const isTopHost = h => TOP_HOST_RE.test(h || '');
  const isFrameHost = h => FRAME_HOST_RE.test(h || '');
  const hostOf = u => { try { return new URL(u).hostname; } catch (e) { return ''; } };
  const TAG = '__tmv2';
  const COLUMNS_TO_ENABLE = [
    'State', 'Route Code', 'Last Scan By', 'Cluster', 'Aisle',
    'Minutes in State', 'Sort Zone',
    'Package Length', 'Package Width', 'Package Height', 'Package Weight'
  ];
  const FILTER_COLUMNS = ['State', 'Last Scan By', 'Cluster', 'Aisle', 'Route Code'];
  const ANCHOR_COLUMN = 'Tracking Id';                // always-visible column, used to find the header row
  const VIEW_OPTIONS_TEXT = 'view options';
  const MAX_PAGES = 500;                              // safety limit while reading pages
  const RENDER_LIMIT = 1000;                          // max rows drawn in the results table (CSV has all)

  // The results tab is the dwell site opened with #tm-results; the script turns that page into the results viewer.
  const IS_VIEWER = window === window.top && isTopHost(location.hostname) && location.hash === '#tm-results';
  const IS_TOP = window === window.top && isTopHost(location.hostname) && !IS_VIEWER;
  const parentOrigin = (location.ancestorOrigins && location.ancestorOrigins[0]) || '';
  const IS_WORKER = window !== window.top && !isTopHost(location.hostname) &&
    (isFrameHost(location.hostname) ||
      isTopHost(hostOf(parentOrigin)) ||
      isTopHost(hostOf(document.referrer)));
  if (!IS_TOP && !IS_WORKER && !IS_VIEWER) return;   // every other site / frame: do nothing

  /* ---------------- UPDATE WATCHDOG (main page only, so it runs once) ---------------- */
  // Raw GitHub URL of this script (same as @downloadURL, without ?v=...)
  const SCRIPT_URL = 'https://raw.githubusercontent.com/akshayparakh036-ctrl/CheckViewOption/refs/heads/main/view-options-filters.user.js';
  let lastPrompted = '';   // last remote version we already opened the installer for
  let lastErr = '';        // last update-check error shown (avoids repeating it every 30s)
  let uiToast = null;      // set by the main-page UI once it exists
  function say(msg, ms) {
    console.log('[Dwell filters updater] ' + msg);
    if (uiToast) uiToast(msg, ms || 8000);
  }

  function versionParts(v) {
    return String(v).split(/[.\-_]/).map(p => {
      const n = parseInt(p, 10);
      return Number.isFinite(n) ? n : 0;
    });
  }
  function isNewerVersion(remote, current) {
    const a = versionParts(remote), b = versionParts(current);
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      const x = a[i] || 0, y = b[i] || 0;
      if (x > y) return true;
      if (x < y) return false;
    }
    return false;
  }

  // Forced update check: on load, every 30 seconds, whenever the tab regains focus,
  // and from the Tampermonkey menu. A unique ?check= value on every request bypasses GitHub's raw cache.
  function checkForUpdate(force) {
    if (typeof GM_xmlhttpRequest !== 'function' || typeof GM_openInTab !== 'function') {
      if (force) say('Update check unavailable: the GM_ permissions are missing from the script header.', 8000);
      return;
    }
    const current = (typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) || '0';
    const fail = why => {
      console.warn('[Dwell filters updater] ' + why);
      if (force || why !== lastErr) say('Update check failed: ' + why, 14000);
      lastErr = why;
    };
    GM_xmlhttpRequest({
      method: 'GET',
      url: SCRIPT_URL + '?check=' + Date.now(),
      headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' },
      timeout: 10000,
      onload: function (res) {
        if (!res || res.status !== 200 || !res.responseText) {
          const st = res ? res.status : '?';
          fail('GitHub answered HTTP ' + st + (st === 404 ? ' (wrong path/file name, or the repo is private)' : ''));
          return;
        }
        const m = res.responseText.match(/^\/\/ @version\s+(\S+)/m);
        if (!m) { fail('no "// @version" line found in the GitHub file'); return; }
        lastErr = '';
        const remote = m[1];
        if (!isNewerVersion(remote, current)) {
          if (force) say('Up to date (installed ' + current + ', GitHub ' + remote + ').', 6000);
          return;
        }
        if (remote === lastPrompted && !force) return;   // already prompted for this version
        lastPrompted = remote;
        const message = 'New version ' + remote + ' found (installed ' + current + '). Opening the installer.';
        say(message, 8000);
        if (typeof GM_notification === 'function') {
          GM_notification({ title: 'Dwell Board filters update', text: message, timeout: 8000 });
        }
        GM_openInTab(SCRIPT_URL + '?v=' + encodeURIComponent(remote), { active: true });
      },
      onerror: function () { fail('request blocked or network error (click "Always allow" for raw.githubusercontent.com if Tampermonkey asks)'); },
      ontimeout: function () { fail('request timed out'); }
    });
  }

  if (IS_TOP) {
    checkForUpdate();
    setInterval(() => checkForUpdate(), 30 * 1000);
    window.addEventListener('focus', () => checkForUpdate());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForUpdate(); });
    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('Force Dwell filters update check', () => checkForUpdate(true));
    }
  }

  /* ---------------- SHARED HELPERS ---------------- */
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const norm = s => clean(s).toLowerCase();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function waitFor(fn, timeout = 5000, step = 100) {
    const t = Date.now();
    while (Date.now() - t < timeout) {
      const v = fn();
      if (v) return v;
      await sleep(step);
    }
    return null;
  }
  function deepAll(selector, root = document) {
    const out = [...root.querySelectorAll(selector)];
    root.querySelectorAll('*').forEach(el => {
      if (el.shadowRoot) out.push(...deepAll(selector, el.shadowRoot));
    });
    return out;
  }

  if (IS_VIEWER) viewerMode(); else if (IS_WORKER) worker(); else topUI();

  /* =====================================================================
   *  WORKER  (runs inside the table iframe: no UI, does all DOM work)
   * ===================================================================== */
  function worker() {
    let running = false, stopFlag = false;

    const post = msg => {
      try { window.parent.postMessage(Object.assign({ [TAG]: 1 }, msg), '*'); } catch (e) { /* ignore */ }
    };
    const toast = (msg, ms) => post({ type: 'toast', msg, ms });

    window.addEventListener('message', e => {
      if (e.source !== window.parent && !isTopHost(hostOf(e.origin))) return;
      const d = e.data;
      if (!d || !d[TAG]) return;
      if (d.type === 'hello') post({ type: 'ready' });
      else if (d.type === 'run') run(true);
      else if (d.type === 'reload') run(false);
      else if (d.type === 'stop') stopFlag = true;
    });
    post({ type: 'ready' });

    // tiny marker so you can SEE the script is running inside the table frame
    const mark = document.createElement('div');
    mark.title = 'Dot/filter script is running in this frame';
    Object.assign(mark.style, {
      position: 'fixed', left: '4px', bottom: '4px', width: '8px', height: '8px',
      borderRadius: '50%', background: '#8a2be2', opacity: '.6',
      zIndex: 2147483647, pointerEvents: 'none'
    });
    document.body.appendChild(mark);

    /* ---- find things ---- */
    function findViewOptionsBtn() {
      return deepAll('button, [role="button"], a, input[type="button"]').find(b =>
        norm(b.textContent).includes(VIEW_OPTIONS_TEXT) ||
        norm(b.getAttribute('aria-label')).includes(VIEW_OPTIONS_TEXT) ||
        norm(b.value).includes(VIEW_OPTIONS_TEXT)) || null;
    }
    function findColumnFieldset() {
      const sets = deepAll('fieldset').filter(f => f.querySelector('input[value="Select All"]'));
      return sets.find(f => f.querySelector('input[value="Tracking ID"]')) || sets[0] || null;
    }

    /* ---- step 1: UNTICK everything, then TICK only the needed columns ---- */
    async function enableColumns() {
      let fs = findColumnFieldset();
      if (!fs) {
        const btn = findViewOptionsBtn();
        if (!btn) { toast('"View Options" button not found in the table frame'); return false; }
        btn.click();
        fs = await waitFor(findColumnFieldset, 5000);
        if (!fs) { toast('View Options popup did not open'); return false; }
      }

      const want = new Set(COLUMNS_TO_ENABLE.map(norm));
      const seen = new Set();
      const names = [...fs.querySelectorAll('label')].map(l => norm(l.textContent));

      for (const nm of names) {
        if (!nm || nm === 'select all') continue;
        fs = findColumnFieldset() || fs;                       // re-query: React may re-render
        const lab = [...fs.querySelectorAll('label')].find(l => norm(l.textContent) === nm);
        const cb = lab && lab.querySelector('input[type="checkbox"]');
        if (!cb) continue;
        seen.add(nm);
        if (cb.disabled) continue;                              // e.g. Tracking Id is locked on
        const should = want.has(nm);
        if (cb.checked !== should) { cb.click(); await sleep(50); }
      }

      const missing = COLUMNS_TO_ENABLE.filter(n => !seen.has(norm(n)));
      if (missing.length) toast('Checkbox not found: ' + missing.join(', '), 6000);

      // close / apply popup
      await sleep(250);
      fs = findColumnFieldset() || fs;
      const popover = fs.closest('[id^="popover"]') || fs.parentElement;
      const applyBtn = popover && [...popover.querySelectorAll('button')]
        .find(b => /^(apply|done|save|ok|update|close)$/i.test(clean(b.textContent)));
      if (applyBtn) {
        applyBtn.click();
      } else {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
        await sleep(400);
        if (document.contains(fs)) {
          const btn = findViewOptionsBtn();
          if (btn) btn.click();
        }
      }
      await sleep(800);
      return true;
    }

    /* ---- table detection: layout based (works without <th>, <table> or ARIA roles) ---- */
    const IN_POPUP = '[role="dialog"], [role="listbox"], [id^="popover"], fieldset';
    const IN_PAGER = 'nav, [role="navigation"], [aria-label*="agination" i]';
    const range = document.createRange();

    // Returns { ok, rows:[{el, all:[...]}], headers:[...] } for the CURRENT page of the table.
    function scanTable() {
      // 1) every visible text node with its position
      const items = [];
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = tw.nextNode())) {
        const t = clean(n.nodeValue);
        if (!t) continue;
        const el = n.parentElement;
        if (!el || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName) || el.closest(IN_POPUP) || el.closest(IN_PAGER)) continue;
        if (el === mark || mark.contains(el)) continue;
        range.selectNodeContents(n);
        const r = range.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        items.push({ el, r, t: t.toLowerCase(), raw: t, cx: r.left + r.width / 2 });
      }

      // 2) header row: find the anchor header ("Tracking Id") or any wanted header
      const wantedNames = [ANCHOR_COLUMN, ...FILTER_COLUMNS].map(norm);
      const anchors = items.filter(i => i.t === norm(ANCHOR_COLUMN));
      const pool = anchors.length ? anchors : items.filter(i => wantedNames.includes(i.t));
      if (!pool.length) return { ok: false, debug: 'No header text found (looked for "' + ANCHOR_COLUMN + '" and ' + FILTER_COLUMNS.join(', ') + ')' };
      const bandTop = Math.min(...pool.map(i => i.r.top));

      // 3) all header cells in that row -> column boundaries
      const headerItems = items.filter(i => Math.abs(i.r.top - bandTop) <= 24 && i.r.height < 70);
      const cells = [];
      headerItems.forEach(i => {
        let el = i.el;
        while (el.parentElement && el.parentElement !== document.body &&
          norm(el.parentElement.textContent) === i.t) el = el.parentElement;
        if (cells.some(c => c.el === el)) return;
        const br = el.getBoundingClientRect();
        cells.push({ el, name: i.t, raw: i.raw, left: br.left, bottom: br.bottom });
      });
      cells.sort((a, b) => a.left - b.left);
      const bandBottom = Math.max(...cells.map(c => c.bottom));

      const colOf = cx => {
        let idx = -1;
        for (let k = 0; k < cells.length; k++) if (cx >= cells[k].left - 4) idx = k; else break;
        return idx;
      };
      const colIdxByName = {};
      FILTER_COLUMNS.forEach(c => {
        const k = cells.findIndex(x => x.name === norm(c));
        if (k >= 0) colIdxByName[c] = k;
      });
      const found = Object.keys(colIdxByName);
      if (found.length < 2) {
        return { ok: false, debug: 'Header row found (' + cells.map(c => c.name).join(' | ') +
          ') but fewer than 2 of the filter columns are visible: ' + (found.join(', ') || 'none') };
      }

      // 4) data pieces in the filter columns
      const nameByIdx = {};
      found.forEach(c => (nameByIdx[colIdxByName[c]] = c));
      const pieces = [];
      items.forEach(i => {
        if (i.r.top < bandBottom - 2) return;                  // header row or above
        const k = colOf(i.cx);
        if (k in nameByIdx) pieces.push({ el: i.el, col: nameByIdx[k], text: i.raw });
      });
      if (!pieces.length) return { ok: false, debug: 'Header row found but no data cells under the filter columns' };

      // 5) row element = lowest ancestor that holds text from enough different filter columns
      const need = Math.min(found.length, Math.max(2, Math.ceil(found.length * 0.6)));
      const colsAt = new Map();
      pieces.forEach(p => {
        for (let a = p.el; a && a !== document.documentElement; a = a.parentElement) {
          let s = colsAt.get(a);
          if (!s) { s = new Set(); colsAt.set(a, s); }
          s.add(p.col);
        }
      });
      const primary = found[0];
      const primaryPieces = pieces.filter(p => p.col === primary);
      const rowSet = new Set();
      primaryPieces.forEach(p => {
        for (let a = p.el; a && a !== document.body; a = a.parentElement) {
          if (colsAt.get(a).size >= need) { rowSet.add(a); break; }
        }
      });
      if (!rowSet.size || (primaryPieces.length > 3 && rowSet.size * 2 < primaryPieces.length)) {
        return { ok: false, debug: 'Could not separate table rows (cells are not wrapped per row). Columns seen: ' +
          found.join(', ') + '; data cells: ' + pieces.length + '; row elements: ' + rowSet.size };
      }

      // 6) text of EVERY column per row
      const nCols = cells.length;
      const rowMap = new Map();
      rowSet.forEach(el => rowMap.set(el, { el, all: Array(nCols).fill('') }));
      items.forEach(i => {
        if (i.r.top < bandBottom - 2) return;
        const k = colOf(i.cx);
        if (k < 0) return;
        for (let a = i.el; a && a !== document.body; a = a.parentElement) {
          if (rowMap.has(a)) {
            const row = rowMap.get(a);
            row.all[k] = row.all[k] ? row.all[k] + ' ' + i.raw : i.raw;
            break;
          }
        }
      });
      return { ok: true, rows: [...rowMap.values()], headers: cells.map(c => c.raw) };
    }

    /* ---- pagination ---- */
    const CLICKABLE = 'button, a, li, [role="button"], [role="link"]';

    function labelOf(e) {
      const own = clean(e.getAttribute('aria-label') || e.getAttribute('title') || e.textContent);
      if (own) return own;
      const inner = e.querySelector('[aria-label], [title]');
      return inner ? clean(inner.getAttribute('aria-label') || inner.getAttribute('title')) : '';
    }
    function isDisabled(el) {
      let e = el;
      for (let i = 0; i < 3 && e && e !== document.body; i++, e = e.parentElement) {
        if (e.disabled || e.getAttribute('aria-disabled') === 'true' || /disabled/i.test(String(e.className))) return true;
      }
      return false;
    }
    function nextCandidates() {
      return [...document.querySelectorAll(CLICKABLE)].filter(e => {
        if (e.closest(IN_POPUP)) return false;
        const l = labelOf(e);
        if (!l || l.length > 30) return false;
        return /^(next|next page|go to next page)$/i.test(l) || /^(\u203A|>|\u00BB|\u2192|\u25B6)$/.test(l) || /\bnext page\b/i.test(l);
      }).sort((a, b) =>
        (isDisabled(a) ? 1 : 0) - (isDisabled(b) ? 1 : 0) ||
        (/^(BUTTON|A)$/.test(a.tagName) ? 0 : 1) - (/^(BUTTON|A)$/.test(b.tagName) ? 0 : 1)).slice(0, 6);
    }
    function pageNumberFrom(label) {
      if (/next|previous|prev/i.test(label)) return 0;
      if (/^\d+$/.test(label)) return Number(label);
      const m = label.match(/\bpage\s+(\d+)\b/i);
      return m ? Number(m[1]) : 0;
    }
    function pageButtons() {
      const out = {};
      document.querySelectorAll(CLICKABLE).forEach(e => {
        if (e.closest(IN_POPUP) || isDisabled(e)) return;
        const n = pageNumberFrom(labelOf(e));
        if (n > 0 && (!out[n] || /^(BUTTON|A)$/.test(e.tagName))) out[n] = e;
      });
      return out;
    }
    function clickPageNumber(n) {
      const el = pageButtons()[n];
      if (el) el.click();
      return !!el;
    }

    const sigOf = () => document.body.innerText || '';
    async function waitStable() {
      let last = sigOf(), since = Date.now();
      const end = Date.now() + 4000;
      while (Date.now() < end) {
        await sleep(150);
        const cur = sigOf();
        if (cur !== last) { last = cur; since = Date.now(); }
        else if (Date.now() - since >= 500) return;
      }
    }
    async function waitChange(prev, timeout) {
      const end = Date.now() + timeout;
      while (Date.now() < end) {
        if (stopFlag) return false;
        if (sigOf() !== prev) { await waitStable(); return true; }
        await sleep(200);
      }
      return false;
    }

    // Reads page 1, then clicks "next" until there are no new rows. Returns the combined data.
    async function loadAll() {
      const seen = new Set();
      const rows = [];
      let headers = null, pages = 0;

      const addPage = () => {
        const s = scanTable();
        if (!s.ok) return { ok: false, debug: s.debug, added: 0 };
        if (!headers) headers = s.headers;
        let added = 0;
        s.rows.forEach(r => {
          const key = r.all.join('\u0001');
          if (!seen.has(key)) { seen.add(key); rows.push(r.all); added++; }
        });
        return { ok: true, added };
      };

      let sig = sigOf();
      if (clickPageNumber(1)) await waitChange(sig, 1500);

      let r = addPage();
      if (!r.ok) return { error: r.debug };
      pages = 1;
      post({ type: 'progress', pages, rows: rows.length });

      while (pages < MAX_PAGES && !stopFlag) {
        let advanced = false;

        for (const el of nextCandidates()) {
          if (stopFlag) break;
          if (isDisabled(el)) continue;
          const prev = sigOf();
          el.click();
          if (await waitChange(prev, 3500)) { advanced = true; break; }
        }
        if (!advanced && !stopFlag) {                           // fallback: the numbered page button
          const prev = sigOf();
          if (clickPageNumber(pages + 1) && await waitChange(prev, 3500)) advanced = true;
        }
        if (!advanced || stopFlag) break;

        r = addPage();
        if (!r.ok || r.added === 0) break;                      // nothing new: reached the end
        pages++;
        post({ type: 'progress', pages, rows: rows.length });
      }

      if (pages > 1) clickPageNumber(1);                        // leave the table on page 1
      return { headers, rows, pages, complete: !stopFlag };
    }

    async function run(withColumns) {
      if (running) return;
      running = true;
      stopFlag = false;
      post({ type: 'busy', value: true });
      try {
        if (withColumns && !(await enableColumns())) return;
        const ready = await waitFor(() => scanTable().ok, 8000, 500);
        if (!ready) {
          toast('Columns were set, but the table could not be read. ' + (scanTable().debug || ''), 15000);
          return;
        }
        const res = await loadAll();
        if (res.error) { toast('Could not read the table. ' + res.error, 15000); return; }
        post({ type: 'dataset', headers: res.headers, rows: res.rows, pages: res.pages, complete: res.complete });
      } catch (err) {
        console.error('[TM filters]', err);
        toast('Error: ' + err.message);
      } finally {
        running = false;
        post({ type: 'busy', value: false });
      }
    }
  }

  /* =====================================================================
   *  NEW-TAB VIEWER  (all collected rows + the filter header bar)
   *  Draws the page into the given window; hooks.onFilters(filters) is called when a filter changes.
   * ===================================================================== */
  function buildViewer(win, data, hooks) {
    const doc = win.document;
    const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    const norm = s => clean(s).toLowerCase();
    const H = data.headers, ROWS = data.rows, FC = data.filterColumns;
    const LIMIT = 5000;
    const colIdx = {}, filters = {}, ui = {};
    FC.forEach(c => {
      colIdx[c] = H.findIndex(h => norm(h) === norm(c));
      filters[c] = new Set((data.filters && data.filters[c]) || []);
    });
    const val = (r, c) => (r[colIdx[c]] == null ? '' : String(r[colIdx[c]]));
    const notify = () => {
      if (hooks && hooks.onFilters) hooks.onFilters(FC.reduce((o, c) => { o[c] = [...filters[c]]; return o; }, {}));
    };

    doc.title = 'Dwell results (' + ROWS.length + ' rows)';
    doc.body.textContent = '';
    const style = doc.createElement('style');
    style.textContent = [
      'html,body{margin:0;background:#f6f3fb;font:13px Arial,sans-serif;color:#111}',
      '#tm-bar{position:sticky;top:0;z-index:20;background:#2d1b4e;color:#fff;padding:8px 14px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;box-shadow:0 2px 10px rgba(0,0,0,.4)}',
      '#tm-bar button{font:inherit;cursor:pointer;border-radius:6px;padding:5px 12px;color:#fff;background:#4b2c82;border:1px solid #8a2be2}',
      '#tm-bar button.on{background:#8a2be2}',
      '#tm-bar button.ghost{background:transparent;border-color:#fff}',
      '#tm-bar button.print{background:#ffc107;color:#1b1b1b;border-color:#fff;font-weight:bold;font-size:15px;padding:3px 12px;box-shadow:0 0 0 3px rgba(255,193,7,.45)}',
      '.dd{position:relative}',
      '.panel{display:none;position:absolute;top:100%;left:0;margin-top:4px;background:#fff;color:#222;border:1px solid #bbb;border-radius:6px;box-shadow:0 4px 14px rgba(0,0,0,.3);min-width:220px;z-index:30}',
      '.panel input[type=text]{width:calc(100% - 12px);margin:6px;padding:4px 6px;border:1px solid #ccc;border-radius:4px;font:inherit;box-sizing:border-box}',
      '.list{max-height:320px;overflow:auto;padding:0 6px 6px}',
      '.list label{display:flex;gap:6px;align-items:center;padding:3px 2px;cursor:pointer}',
      '.credit{background:#f4f4f4;color:#111;border:1px solid #555;border-radius:2px 2px 2px 12px;padding:2px 9px 2px 8px;font:bold 11px Arial,sans-serif;white-space:nowrap}',
      '#tm-count{margin-left:auto}',
      '#tm-wrap{padding:0 0 24px}',
      'table{border-collapse:collapse;width:100%;background:#fff;font:12px Arial,sans-serif}',
      'th{position:sticky;top:var(--barh,48px);z-index:10;background:#ece6f7;color:#2d1b4e;text-align:left;padding:6px 10px;border-bottom:2px solid #8a2be2;white-space:nowrap}',
      'td{padding:4px 10px;border-bottom:1px solid #e6e6e6;white-space:nowrap}',
      'tr:nth-child(even) td{background:#faf8fe}',
      '.note{padding:10px 14px;color:#555}',
      '#tm-printhead{display:none}',
      '@media print{#tm-bar,.credit{display:none !important}#tm-printhead{display:block;padding:0 0 8px;font:12px Arial,sans-serif;color:#000}html,body{background:#fff}th{position:static !important;background:#eee !important}table{font-size:10px}td,th{white-space:normal !important;padding:3px 6px}thead{display:table-header-group}tr{page-break-inside:avoid}tr:nth-child(even) td{background:#fff !important}.note{display:none}@page{size:landscape;margin:10mm}}'
    ].join('\n');
    doc.head.appendChild(style);

    const root = doc.createElement('div');
    root.id = 'tm-viewer-root';
    doc.body.appendChild(root);
    const bar = doc.createElement('div');
    bar.id = 'tm-bar';
    root.appendChild(bar);
    const ph = doc.createElement('div');
    ph.id = 'tm-printhead';
    root.appendChild(ph);
    const wrap = doc.createElement('div');
    wrap.id = 'tm-wrap';
    root.appendChild(wrap);

    const title = doc.createElement('strong');
    title.textContent = '\u2630 Filters';
    bar.appendChild(title);

    const closeAll = () => FC.forEach(c => { if (ui[c]) ui[c].panel.style.display = 'none'; });
    const updateBtn = c => {
      const n = filters[c].size;
      ui[c].btn.textContent = c + (n ? ' (' + n + ')' : '') + ' \u25BE';
      ui[c].btn.className = n ? 'on' : '';
    };

    let countEl, filtered = ROWS;
    function renderTable(all) {
      wrap.textContent = '';
      const table = doc.createElement('table');
      const thead = doc.createElement('thead');
      const hr = doc.createElement('tr');
      H.forEach(h => { const th = doc.createElement('th'); th.textContent = h; hr.appendChild(th); });
      thead.appendChild(hr);
      table.appendChild(thead);
      const tbody = doc.createElement('tbody');
      (all ? filtered : filtered.slice(0, LIMIT)).forEach(r => {
        const tr = doc.createElement('tr');
        H.forEach((h, k) => { const td = doc.createElement('td'); td.textContent = r[k] == null ? '' : String(r[k]); tr.appendChild(td); });
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
      const note = doc.createElement('div');
      note.className = 'note';
      if (!filtered.length) note.textContent = 'No rows match these filters.';
      else if (!all && filtered.length > LIMIT) note.textContent = 'Showing the first ' + LIMIT + ' of ' + filtered.length + ' rows. Use the CSV button to get all of them.';
      if (note.textContent) wrap.appendChild(note);
    }
    function apply() {
      const act = FC.filter(c => colIdx[c] >= 0 && filters[c].size);
      filtered = ROWS.filter(r => act.every(c => filters[c].has(val(r, c))));
      countEl.textContent = 'Showing ' + filtered.length + ' / ' + ROWS.length + ' rows (' + data.pages +
        ' page' + (data.pages === 1 ? '' : 's') + (data.complete ? '' : ', partial') + ')';
      renderTable();
    }

    FC.forEach(c => {
      if (colIdx[c] < 0) return;
      const dd = doc.createElement('div');
      dd.className = 'dd';
      const btn = doc.createElement('button');
      btn.type = 'button';
      const panel = doc.createElement('div');
      panel.className = 'panel';
      const search = doc.createElement('input');
      search.type = 'text';
      search.placeholder = 'Search...';
      const list = doc.createElement('div');
      list.className = 'list';
      panel.appendChild(search);
      panel.appendChild(list);
      dd.appendChild(btn);
      dd.appendChild(panel);
      bar.appendChild(dd);

      const counts = new Map();
      ROWS.forEach(r => { const v = val(r, c); counts.set(v, (counts.get(v) || 0) + 1); });
      [...counts.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).forEach(v => {
        const lab = doc.createElement('label');
        const cb = doc.createElement('input');
        cb.type = 'checkbox';
        cb.checked = filters[c].has(v);
        cb.addEventListener('change', () => {
          if (cb.checked) filters[c].add(v); else filters[c].delete(v);
          updateBtn(c);
          apply();
          notify();
        });
        const span = doc.createElement('span');
        span.textContent = (v === '' ? '(blank)' : v) + ' (' + counts.get(v) + ')';
        lab.appendChild(cb);
        lab.appendChild(span);
        list.appendChild(lab);
      });
      search.addEventListener('input', () => {
        const q = norm(search.value);
        [...list.children].forEach(li => { li.style.display = norm(li.textContent).indexOf(q) >= 0 ? '' : 'none'; });
      });
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const open = panel.style.display === 'block';
        closeAll();
        if (!open) {
          panel.style.display = 'block';
          panel.style.left = '0'; panel.style.right = 'auto';
          if (panel.getBoundingClientRect().right > win.innerWidth - 8) { panel.style.left = 'auto'; panel.style.right = '0'; }
          search.focus();
        }
      });
      panel.addEventListener('click', e => e.stopPropagation());
      ui[c] = { btn, panel };
      updateBtn(c);
    });
    doc.addEventListener('click', closeAll);

    const mk = (text, fn) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'ghost';
      b.textContent = text;
      b.addEventListener('click', fn);
      bar.appendChild(b);
      return b;
    };
    mk('Clear all', () => {
      FC.forEach(c => {
        filters[c].clear();
        if (ui[c]) { updateBtn(c); ui[c].panel.querySelectorAll('input[type=checkbox]').forEach(cb => { cb.checked = false; }); }
      });
      apply();
      notify();
    });
    mk('\u2B07 CSV', () => {
      const q = v => (/[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
      const lines = [H.map(q).join(',')].concat(filtered.map(r => H.map((h, k) => q(r[k] == null ? '' : String(r[k]))).join(',')));
      const blob = new win.Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const url = win.URL.createObjectURL(blob);
      const a = doc.createElement('a');
      a.href = url;
      a.download = 'dwell_filtered.csv';
      doc.body.appendChild(a);
      a.click();
      a.remove();
      win.setTimeout(() => win.URL.revokeObjectURL(url), 1000);
    });

    // Print: draws EVERY filtered row (no row limit), then opens the print dialog.
    function doPrint() {
      const act = FC.filter(c => colIdx[c] >= 0 && filters[c].size).map(c => c + ': ' + [...filters[c]].join(', '));
      ph.textContent = 'Dwell results - ' + filtered.length + ' of ' + ROWS.length + ' rows - ' +
        (act.length ? act.join(' | ') : 'no filters') + ' - ' + new Date().toLocaleString();
      renderTable(true);
      const back = () => { win.removeEventListener('afterprint', back); renderTable(false); };
      win.addEventListener('afterprint', back);
      win.setTimeout(() => { try { win.focus(); win.print(); } catch (e) { /* ignore */ } }, 150);
    }
    const printBtn = mk('\uD83D\uDDA8', doPrint);
    printBtn.className = 'print';
    printBtn.title = 'Print all rows that match the filters';

    countEl = doc.createElement('span');
    countEl.id = 'tm-count';
    bar.appendChild(countEl);
    const credit = doc.createElement('div');
    credit.className = 'credit';
    credit.textContent = 'Made by Akshay (akparaks)';
    bar.appendChild(credit);

    const setBarH = () => root.style.setProperty('--barh', bar.offsetHeight + 'px');
    win.addEventListener('resize', setBarH);
    apply();
    setBarH();
    if (data.autoPrint) win.setTimeout(doPrint, 400);
  }

  /* =====================================================================
   *  VIEWER MODE  (the new tab: the dwell site opened with #tm-results)
   *  The main page stores the data with GM_setValue; this tab reads it, replaces the
   *  site's page with the results viewer and keeps a heartbeat so the main page knows it is open.
   * ===================================================================== */
  function viewerMode() {
    const KEY = 'tm_payload', PING = 'tm_viewer_ping', STATE = 'tm_viewer_state';
    let observer = null;
    const render = () => {
      let data = null;
      try { data = JSON.parse(GM_getValue(KEY, '') || 'null'); } catch (e) { data = null; }
      if (observer) observer.disconnect();
      document.open();
      document.write('<!doctype html><html><head><meta charset="utf-8"><title>Dwell results</title></head><body></body></html>');
      document.close();
      if (!data) {
        document.body.textContent = 'No results loaded yet. Go back to the dwell page and click the purple dot.';
        return;
      }
      try {
        const st = JSON.parse(GM_getValue(STATE, '') || 'null');
        if (st && st.id === data.id && st.filters) data.filters = st.filters;
      } catch (e) { /* ignore */ }
      buildViewer(window, data, {
        onFilters: f => { try { GM_setValue(STATE, JSON.stringify({ id: data.id, filters: f })); } catch (e) { /* ignore */ } }
      });
      // the site's own scripts may still add things to the page after we replaced it: remove them
      observer = new MutationObserver(muts => {
        muts.forEach(m => m.addedNodes.forEach(n => {
          if (n.parentNode === document.body && n.id !== 'tm-viewer-root') n.remove();
        }));
      });
      observer.observe(document.body, { childList: true });
    };
    render();
    if (typeof GM_addValueChangeListener === 'function') {
      GM_addValueChangeListener(KEY, (name, oldV, newV, remote) => { if (remote) render(); });
    }
    const ping = () => { try { GM_setValue(PING, Date.now()); } catch (e) { /* ignore */ } };
    ping();
    setInterval(ping, 2000);
    window.addEventListener('beforeunload', () => { try { GM_setValue(PING, 0); } catch (e) { /* ignore */ } });
  }

  /* =====================================================================
   *  TOP  (main page: purple dot, toast, floating filter panel + results)
   * ===================================================================== */
  function topUI() {
    let ready = false, gotReply = false, noReplyTimer, busy = false;
    const filters = {};
    const ui = {};
    FILTER_COLUMNS.forEach(c => (filters[c] = new Set()));

    // The dot and the message box also live in a Shadow DOM so the site's CSS can't distort them.
    let uiHost = null, uiShadow = null;
    function uiRoot() {
      if (!uiHost) {
        uiHost = document.createElement('tm-ui-host');
        uiHost.id = 'tm-ui-host';
        uiHost.style.cssText = 'all:initial !important;position:fixed !important;right:0 !important;' +
          'bottom:0 !important;width:0 !important;height:0 !important;display:block !important;' +
          'z-index:2147483647 !important;';
        uiShadow = uiHost.attachShadow({ mode: 'open' });
        document.body.appendChild(uiHost);
      }
      return uiShadow;
    }

    let bar, countEl, host, resultsBox, toggleBtn, moved = false;
    let allowBar = false;        // true between a dot click and closing the panel
    let listenersAdded = false;
    let dataset = null;          // { headers, rows, pages, complete } = ALL pages of the table
    let colIdx = {};             // filter column -> index in dataset.headers
    let filtered = [];           // rows matching the filters
    let tableHidden = false;
    let autoTab = true;          // open the results tab automatically when loading finishes
    try { autoTab = localStorage.getItem('tmAutoTab') !== '0'; } catch (e) { /* ignore */ }
    uiToast = toast;             // lets the update watchdog show messages

    // Hide our panel (with the credit badge), the dot and the messages while the browser prints this page.
    const hideForPrint = on => {
      [uiHost, host].forEach(h => { if (h) h.style.setProperty('display', on ? 'none' : 'block', 'important'); });
    };
    window.addEventListener('beforeprint', () => hideForPrint(true));
    window.addEventListener('afterprint', () => hideForPrint(false));

    function setPos(l, t) {                     // used once the panel has been dragged
      host.style.setProperty('left', l + 'px', 'important');
      host.style.setProperty('right', 'auto', 'important');
      host.style.setProperty('margin', '0', 'important');
      host.style.setProperty('top', t + 'px', 'important');
    }
    function keepInView() {                     // after a window resize
      if (!host || !moved) return;
      const r = host.getBoundingClientRect();
      setPos(Math.max(0, Math.min(window.innerWidth - r.width, r.left)),
             Math.max(0, Math.min(window.innerHeight - r.height, r.top)));
    }

    /* ---- messaging ---- */
    const frames = () => [...document.querySelectorAll('iframe')].filter(f => f.contentWindow);

    function toWorker(msg) {
      const list = frames();
      list.forEach(f => {
        try { f.contentWindow.postMessage(Object.assign({ [TAG]: 1 }, msg), '*'); } catch (e) { /* ignore */ }
      });
      return list.length > 0;
    }

    window.addEventListener('message', e => {
      if (!frames().some(f => f.contentWindow === e.source) &&
          !isFrameHost(hostOf(e.origin))) return;
      const d = e.data;
      if (!d || !d[TAG]) return;
      gotReply = true;
      if (d.type === 'ready') ready = true;
      else if (d.type === 'toast') toast(d.msg, d.ms);
      else if (d.type === 'busy') {
        busy = !!d.value;
        dot.style.opacity = busy ? '.5' : '1';
        dot.title = busy ? 'Reading pages... click to stop' : 'Reset columns, read ALL pages, build filters';
      }
      else if (d.type === 'progress') toast('Reading all pages: page ' + d.pages + ', ' + d.rows + ' rows so far. Click the purple dot to stop.', 6000);
      else if (d.type === 'dataset') onDataset(d);
    });
    setInterval(() => { if (!ready) toWorker({ type: 'hello' }); }, 1500);

    /* ---- toast ---- */
    let toastEl;
    function toast(msg, ms = 3500) {
      if (!toastEl) {
        toastEl = document.createElement('div');
        Object.assign(toastEl.style, {
          position: 'fixed', right: '56px', bottom: '22px', zIndex: 2147483647,
          background: '#2d1b4e', color: '#fff', padding: '8px 12px', borderRadius: '8px',
          font: '13px Arial, sans-serif', maxWidth: '420px', boxShadow: '0 2px 10px rgba(0,0,0,.35)',
          display: 'none', wordBreak: 'break-word'
        });
        uiRoot().appendChild(toastEl);
      }
      toastEl.textContent = msg;
      toastEl.style.display = 'block';
      clearTimeout(toast._t);
      toast._t = setTimeout(() => (toastEl.style.display = 'none'), ms);
    }

    /* ---- purple dot ---- */
    const dot = document.createElement('div');
    dot.id = 'tm-dot';
    dot.title = 'Reset columns, read ALL pages, build filters';
    Object.assign(dot.style, {
      position: 'fixed', right: '18px', bottom: '18px', width: '22px', height: '22px',
      borderRadius: '50%', background: '#8a2be2', border: '2px solid #fff',
      boxShadow: '0 2px 8px rgba(0,0,0,.4)', cursor: 'pointer', zIndex: 2147483647,
      transition: 'transform .15s, opacity .15s'
    });
    dot.addEventListener('mouseenter', () => (dot.style.transform = 'scale(1.2)'));
    dot.addEventListener('mouseleave', () => (dot.style.transform = 'scale(1)'));
    dot.addEventListener('click', () => {
      if (busy) { toWorker({ type: 'stop' }); toast('Stopping after the current page...'); return; }
      allowBar = true;
      if (!toWorker({ type: 'run' })) { toast('Table iframe not found on this page'); return; }
      gotReply = false;
      clearTimeout(noReplyTimer);
      noReplyTimer = setTimeout(() => {
        if (!gotReply) {
          const hosts = frames().map(f => { try { return new URL(f.src).host; } catch (e) { return '?'; } });
          toast('The table frame did not answer. Iframes on this page: ' + (hosts.join(', ') || 'none') +
            '. When the script runs inside the table frame, a tiny purple dot shows at the frame\'s bottom-left corner. ' +
            'If it is missing, Tampermonkey did not inject the script into the frame.', 14000);
        }
      }, 6000);
    });
    uiRoot().appendChild(dot);
    // show the dot only on the dwell page (re-checked every second, so it follows in-app navigation)
    setInterval(() => {
      if (!document.body.contains(uiHost)) document.body.appendChild(uiHost);   // the page removed it: put it back
      dot.style.display = /dwell/i.test(location.href) ? '' : 'none';
    }, 1000);

    /* ---- filtering over ALL pages ---- */
    function norm2(v) { return v === undefined || v === null ? '' : String(v); }

    function applyAndRender() {
      if (!dataset) return;
      const active = FILTER_COLUMNS.filter(c => colIdx[c] >= 0 && filters[c].size);
      filtered = dataset.rows.filter(r => active.every(c => filters[c].has(norm2(r[colIdx[c]]))));
      if (countEl) {
        countEl.textContent = 'Showing ' + filtered.length + ' / ' + dataset.rows.length + ' rows (' +
          dataset.pages + ' page' + (dataset.pages === 1 ? '' : 's') + (dataset.complete ? '' : ', partial') + ')';
      }
      renderResults();
    }

    function refreshOptions() {
      FILTER_COLUMNS.forEach(c => {
        if (!(colIdx[c] >= 0) || !ui[c]) return;
        const counts = new Map();
        dataset.rows.forEach(r => {
          const v = norm2(r[colIdx[c]]);
          counts.set(v, (counts.get(v) || 0) + 1);
        });
        renderOptions(c, counts);
      });
    }

    function onDataset(d) {
      if (!allowBar) return;
      dataset = { headers: d.headers || [], rows: d.rows || [], pages: d.pages || 1, complete: d.complete !== false };
      colIdx = {};
      FILTER_COLUMNS.forEach(c => { colIdx[c] = dataset.headers.findIndex(h => norm(h) === norm(c)); });
      buildBar();
      refreshOptions();
      applyAndRender();
      toast((dataset.complete ? 'Done: ' : 'Stopped: ') + dataset.rows.length + ' rows from ' + dataset.pages +
        ' page' + (dataset.pages === 1 ? '' : 's') + ' loaded. Filters now cover all of them.', 6000);
      if (autoTab) openViewer({ auto: true });
    }

    function renderResults() {
      if (!resultsBox || !dataset) return;
      if (tableHidden) { resultsBox.style.display = 'none'; return; }
      resultsBox.style.display = 'block';
      resultsBox.textContent = '';
      const table = document.createElement('table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      dataset.headers.forEach(h => { const th = document.createElement('th'); th.textContent = h; hr.appendChild(th); });
      thead.appendChild(hr);
      table.appendChild(thead);
      const tbody = document.createElement('tbody');
      filtered.slice(0, RENDER_LIMIT).forEach(r => {
        const tr = document.createElement('tr');
        dataset.headers.forEach((h, k) => { const td = document.createElement('td'); td.textContent = norm2(r[k]); tr.appendChild(td); });
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      resultsBox.appendChild(table);
      const note = document.createElement('div');
      Object.assign(note.style, { padding: '6px 10px', font: '11px Arial, sans-serif', color: '#555' });
      if (!filtered.length) note.textContent = 'No rows match these filters.';
      else if (filtered.length > RENDER_LIMIT) note.textContent = 'Showing the first ' + RENDER_LIMIT + ' of ' + filtered.length + ' rows. Use the CSV button to get all of them.';
      if (note.textContent) resultsBox.appendChild(note);
    }

    function exportCsv() {
      if (!dataset) return;
      const q = v => (/[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
      const lines = [dataset.headers.map(q).join(',')]
        .concat(filtered.map(r => dataset.headers.map((h, k) => q(norm2(r[k]))).join(',')));
      const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'dwell_filtered.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // Opens a tab with ALL collected rows + the filter header bar.
    // The data goes through GM_setValue; Tampermonkey opens an ordinary page of this site (#tm-results),
    // which is not affected by the pop-up blocker, and the script turns that page into the viewer.
    // opts.print = also open the print dialog; opts.auto = opened automatically after loading.
    function openViewer(opts) {
      opts = opts || {};
      if (!dataset) { toast('Nothing loaded yet. Click the purple dot first.'); return; }
      const payload = {
        id: Date.now(),
        headers: dataset.headers, rows: dataset.rows, pages: dataset.pages, complete: dataset.complete,
        filterColumns: FILTER_COLUMNS, autoPrint: !!opts.print,
        filters: FILTER_COLUMNS.reduce((o, c) => { o[c] = [...filters[c]]; return o; }, {})
      };
      try {
        GM_setValue('tm_payload', JSON.stringify(payload));
      } catch (e) {
        toast('Could not hand the results to the new tab: ' + e.message, 8000);
        return;
      }
      const lastPing = () => Number(GM_getValue('tm_viewer_ping', 0)) || 0;
      if (opts.auto && Date.now() - lastPing() < 75000) {     // a results tab is already open: it updates itself
        toast('Results updated in the open results tab.', 4000);
        return;
      }
      const viewerUrl = location.origin + '/station/dashboard/dwell#tm-results';
      const t0 = Date.now();
      let opened = false;
      if (typeof GM_openInTab === 'function') {
        try { GM_openInTab(viewerUrl, { active: true, insert: true }); opened = true; } catch (e) { opened = false; }
      }
      if (!opened) { try { opened = !!window.open(viewerUrl, '_blank'); } catch (e) { opened = false; } }
      setTimeout(() => {
        if (lastPing() < t0) {
          toast(opts.auto
            ? 'The results tab did not open automatically. Click "\u2197 New tab" once, or allow pop-ups for this site.'
            : 'The new tab did not open. Allow pop-ups for this site and try again.', 12000);
        }
      }, 12000);
    }

    /* ---- panel ---- */
    function closeBar() {
      allowBar = false;
      if (!bar) return;
      if (busy) toWorker({ type: 'stop' });
      FILTER_COLUMNS.forEach(c => filters[c].clear());
      host.remove();
      host = null;
      moved = false;
      bar = null;
      countEl = null;
      resultsBox = null;
      toggleBtn = null;
      dataset = null;
      filtered = [];
      Object.keys(ui).forEach(k => delete ui[k]);
    }

    // auto-close when the page URL changes (also catches in-app navigation)
    let lastHref = location.href;
    setInterval(() => {
      if (location.href !== lastHref) { lastHref = location.href; closeBar(); }
    }, 500);

    function closeAllPanels() {
      FILTER_COLUMNS.forEach(c => ui[c] && (ui[c].panel.style.display = 'none'));
    }

    function updateBtn(col) {
      const n = filters[col].size;
      ui[col].btn.textContent = col + (n ? ' (' + n + ')' : '') + ' \u25BE';
      ui[col].btn.style.background = n ? '#8a2be2' : '#4b2c82';
    }

    function buildBar() {
      if (bar) return;
      // The panel lives in a Shadow DOM, so the website's own CSS can't stretch or squash it.
      host = document.createElement('tm-filter-host');
      host.id = 'tm-filter-host';
      host.style.cssText = 'all:initial !important;position:fixed !important;top:10px !important;' +
        'left:0 !important;right:0 !important;margin:0 auto !important;width:max-content !important;' +
        'max-width:calc(100vw - 20px) !important;height:auto !important;display:block !important;' +
        'z-index:2147483000 !important;';
      const shadow = host.attachShadow({ mode: 'open' });
      const css = document.createElement('style');
      css.textContent =
        '*{box-sizing:border-box} button{font:inherit} input{font:inherit}' +
        'table{border-collapse:collapse;width:100%;font:11px Arial,sans-serif;color:#111}' +
        'th{position:sticky;top:0;background:#ece6f7;color:#2d1b4e;text-align:left;padding:4px 8px;' +
        'border-bottom:2px solid #8a2be2;white-space:nowrap}' +
        'td{padding:3px 8px;border-bottom:1px solid #e6e6e6;white-space:nowrap}' +
        'tr:nth-child(even) td{background:#faf8fe}';
      shadow.appendChild(css);
      moved = false;

      bar = document.createElement('div');
      bar.id = 'tm-filter-bar';
      Object.assign(bar.style, {
        position: 'relative', zIndex: 2, width: 'max-content', maxWidth: '100%', margin: '0 auto',
        background: '#2d1b4e', color: '#fff', textAlign: 'left', lineHeight: '1.3',
        border: '1px solid #8a2be2', borderRadius: '12px', padding: '6px 10px',
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px',
        font: '12px Arial, sans-serif', boxShadow: '0 6px 22px rgba(0,0,0,.45)'
      });
      shadow.appendChild(bar);

      resultsBox = document.createElement('div');
      Object.assign(resultsBox.style, {
        display: 'none', marginTop: '6px', background: '#fff', borderRadius: '10px',
        border: '1px solid #8a2be2', boxShadow: '0 6px 22px rgba(0,0,0,.45)',
        width: 'min(1100px, calc(100vw - 20px))', maxHeight: '55vh', overflow: 'auto'
      });
      shadow.appendChild(resultsBox);

      const title = document.createElement('strong');
      title.textContent = '\u2630 Filters';
      title.title = 'Drag to move';
      Object.assign(title.style, { cursor: 'move', userSelect: 'none', touchAction: 'none' });
      bar.appendChild(title);

      // drag the panel by its title (pointer capture keeps it working over the table iframe)
      let drag = null;
      title.addEventListener('pointerdown', e => {
        const r = host.getBoundingClientRect();
        moved = true;
        setPos(r.left, r.top);
        drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
        try { title.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        e.preventDefault();
      });
      title.addEventListener('pointermove', e => {
        if (!drag) return;
        const w = host.offsetWidth, h = host.offsetHeight;
        setPos(Math.max(0, Math.min(window.innerWidth - w, e.clientX - drag.dx)),
               Math.max(0, Math.min(window.innerHeight - h, e.clientY - drag.dy)));
      });
      const endDrag = () => { drag = null; };
      title.addEventListener('pointerup', endDrag);
      title.addEventListener('pointercancel', endDrag);

      FILTER_COLUMNS.forEach(col => {
        const wrap = document.createElement('div');
        wrap.style.position = 'relative';

        const btn = document.createElement('button');
        btn.type = 'button';
        Object.assign(btn.style, {
          background: '#4b2c82', color: '#fff', border: '1px solid #8a2be2',
          borderRadius: '6px', padding: '4px 10px', cursor: 'pointer', font: 'inherit'
        });

        const panel = document.createElement('div');
        Object.assign(panel.style, {
          display: 'none', position: 'absolute', top: '100%', left: 0, marginTop: '4px',
          background: '#fff', color: '#222', border: '1px solid #bbb', borderRadius: '6px',
          boxShadow: '0 4px 14px rgba(0,0,0,.3)', minWidth: '200px', maxWidth: '80vw', zIndex: 5
        });

        const search = document.createElement('input');
        search.type = 'text';
        search.placeholder = 'Search...';
        Object.assign(search.style, {
          width: 'calc(100% - 12px)', margin: '6px', padding: '4px 6px', boxSizing: 'border-box',
          border: '1px solid #ccc', borderRadius: '4px', font: 'inherit', color: '#222'
        });
        const list = document.createElement('div');
        Object.assign(list.style, { maxHeight: '260px', overflowY: 'auto', padding: '0 6px 6px' });
        search.addEventListener('input', () => {
          const q = norm(search.value);
          [...list.children].forEach(li => (li.style.display = norm(li.textContent).includes(q) ? '' : 'none'));
        });

        panel.append(search, list);
        wrap.append(btn, panel);
        bar.appendChild(wrap);

        btn.addEventListener('click', e => {
          e.stopPropagation();
          const open = panel.style.display === 'block';
          closeAllPanels();
          if (!open) {
            panel.style.display = 'block';
            panel.style.left = '0'; panel.style.right = 'auto';
            if (panel.getBoundingClientRect().right > window.innerWidth - 8) {
              panel.style.left = 'auto'; panel.style.right = '0';   // would overflow: open leftwards
            }
            search.focus();
          }
        });
        panel.addEventListener('click', e => e.stopPropagation());

        ui[col] = { btn, panel, list, search, key: null };
        updateBtn(col);
      });

      const small = (text, title, fn) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        b.title = title;
        Object.assign(b.style, {
          background: 'transparent', color: '#fff', border: '1px solid #fff',
          borderRadius: '6px', padding: '4px 10px', cursor: 'pointer', font: 'inherit'
        });
        b.addEventListener('click', fn);
        bar.appendChild(b);
        return b;
      };

      small('Clear all', 'Remove every filter', () => {
        FILTER_COLUMNS.forEach(c => { filters[c].clear(); ui[c].key = null; updateBtn(c); });
        refreshOptions();
        applyAndRender();
      });
      toggleBtn = small(tableHidden ? '\u25B8 Table' : '\u25BE Table', 'Show / hide the results table', () => {
        tableHidden = !tableHidden;
        toggleBtn.textContent = tableHidden ? '\u25B8 Table' : '\u25BE Table';
        renderResults();
      });
      small('\u2B07 CSV', 'Download the filtered rows (all pages) as CSV', exportCsv);
      small('\u2197 New tab', 'Open all results + filters in a new tab', () => openViewer());
      const printBtn = small('\uD83D\uDDA8', 'Print all rows that match the filters', () => openViewer({ print: true }));
      Object.assign(printBtn.style, {      // the only highlighted button, so it is easy to spot
        background: '#ffc107', color: '#1b1b1b', borderColor: '#fff', fontWeight: 'bold',
        fontSize: '15px', padding: '2px 11px', boxShadow: '0 0 0 3px rgba(255,193,7,.45)'
      });
      const autoLabel = () => '\u2197 Auto: ' + (autoTab ? 'on' : 'off');
      const autoBtn = small(autoLabel(), 'Open the results tab automatically when all pages are loaded', () => {
        autoTab = !autoTab;
        try { localStorage.setItem('tmAutoTab', autoTab ? '1' : '0'); } catch (e) { /* ignore */ }
        autoBtn.textContent = autoLabel();
      });
      small('\u21BB', 'Read all pages again (after a new search)', () => {
        allowBar = true;
        toWorker({ type: 'reload' });
        toast('Reading all pages again...');
      });

      countEl = document.createElement('span');
      countEl.style.marginLeft = 'auto';
      bar.appendChild(countEl);

      // small credit badge (styled like the "Next Automatic Update In" box)
      const credit = document.createElement('div');
      const ver = (typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) || '';
      credit.textContent = 'Made by Akshay (akparaks)';
      credit.title = 'Dwell Board filters' + (ver ? ' v' + ver : '');
      Object.assign(credit.style, {
        background: '#f4f4f4', color: '#111', border: '1px solid #555',
        borderRadius: '2px 2px 2px 12px', padding: '2px 9px 2px 8px',
        font: 'bold 11px "Amazon Ember", Arial, sans-serif', whiteSpace: 'nowrap',
        userSelect: 'none'
      });
      bar.appendChild(credit);

      const x = document.createElement('button');
      x.type = 'button';
      x.textContent = '\u2715';
      x.title = 'Close filters (also clears them)';
      Object.assign(x.style, {
        background: 'transparent', color: '#fff', border: '1px solid #fff',
        borderRadius: '6px', padding: '2px 9px', cursor: 'pointer', font: 'bold 14px Arial, sans-serif'
      });
      x.addEventListener('click', closeBar);
      bar.appendChild(x);

      document.body.appendChild(host);
      if (!listenersAdded) {
        listenersAdded = true;
        document.addEventListener('click', closeAllPanels);
        window.addEventListener('resize', keepInView);
      }
    }

    function renderOptions(col, counts) {
      const values = [...counts.keys()];
      filters[col].forEach(v => { if (!counts.has(v)) { counts.set(v, 0); values.push(v); } });
      values.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      const key = values.map(v => v + '|' + counts.get(v)).join('\n');
      if (ui[col].key === key) return;
      ui[col].key = key;

      const list = ui[col].list;
      list.textContent = '';
      values.forEach(v => {
        const lab = document.createElement('label');
        Object.assign(lab.style, { display: 'flex', alignItems: 'center', gap: '6px', padding: '3px 2px', cursor: 'pointer' });
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = filters[col].has(v);
        cb.addEventListener('change', () => {
          cb.checked ? filters[col].add(v) : filters[col].delete(v);
          updateBtn(col);
          applyAndRender();
        });
        const txt = document.createElement('span');
        txt.textContent = (v === '' ? '(blank)' : v) + ' (' + counts.get(v) + ')';
        lab.append(cb, txt);
        list.appendChild(lab);
      });
      const q = norm(ui[col].search.value);
      if (q) [...list.children].forEach(li => (li.style.display = norm(li.textContent).includes(q) ? '' : 'none'));
    }
  }
})();
