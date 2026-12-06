// ==UserScript==
// @name         Dwell Board - Dot + Header Filters (main page)
// @namespace    https://tampermonkey.net/
// @version      3.7
// @description  ONE script: purple dot + filter bar on the main page; the same script also runs inside the table iframe and does the DOM work (talks via postMessage). Includes a forced self-update watchdog.
// @match        https://logistics.amazon.co.uk/*
// @match        https://logistics.azon.co.uk/*
// @match        https://*.last-mile.amazon.dev/*
// @match        https://*.last-mile.azon.dev/*
// @grant        GM_xmlhttpRequest
// @grant        GM_openInTab
// @grant        GM_notification
// @grant        GM_registerMenuCommand
// @connect      raw.githubusercontent.com
// @downloadURL  https://raw.githubusercontent.com/akshayparakh036-ctrl/CheckViewOption/refs/heads/main/view-options-filters.user.js?v=3.7
// @updateURL    https://raw.githubusercontent.com/akshayparakh036-ctrl/CheckViewOption/refs/heads/main/view-options-filters.user.js?v=3.7
// @author       Akshay(akparaks)
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  /* ---------------- CONFIG ---------------- */
  // Both spellings are accepted (amazon / azon) so the script works whichever one your network uses.
  const TOP_HOST_RE = /^logistics\.(amazon|azon)\.co\.uk$/;          // main page (dot + filter bar)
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

  const IS_TOP = window === window.top && isTopHost(location.hostname);
  const parentOrigin = (location.ancestorOrigins && location.ancestorOrigins[0]) || '';
  const IS_WORKER = window !== window.top && !isTopHost(location.hostname) &&
    (isFrameHost(location.hostname) ||
      isTopHost(hostOf(parentOrigin)) ||
      isTopHost(hostOf(document.referrer)));
  if (!IS_TOP && !IS_WORKER) return;   // every other site / frame: do nothing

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

  if (IS_WORKER) worker(); else topUI();

  /* =====================================================================
   *  WORKER  (runs inside the table iframe: no UI, does all DOM work)
   * ===================================================================== */
  function worker() {
    const filters = {};
    FILTER_COLUMNS.forEach(c => (filters[c] = new Set()));
    let active = false, running = false, lastDebug = '';
    let hidden = [];                       // rows we hid
    const origDisplay = new WeakMap();

    const post = msg => {
      try { window.parent.postMessage(Object.assign({ [TAG]: 1 }, msg), '*'); } catch (e) { /* ignore */ }
    };
    const toast = (msg, ms) => post({ type: 'toast', msg, ms });

    window.addEventListener('message', e => {
      if (e.source !== window.parent && !isTopHost(hostOf(e.origin))) return;
      const d = e.data;
      if (!d || !d[TAG]) return;
      if (d.type === 'hello') post({ type: 'ready' });
      else if (d.type === 'run') run();
      else if (d.type === 'filters') {
        FILTER_COLUMNS.forEach(c => (filters[c] = new Set((d.filters && d.filters[c]) || [])));
        sync();
      } else if (d.type === 'refresh') sync();
      else if (d.type === 'stop') {            // filter bar was closed: stop and show all rows again
        active = false;
        FILTER_COLUMNS.forEach(c => filters[c].clear());
        restoreRows();
      }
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
    const range = document.createRange();

    function scanTable() {
      // 1) every visible text node with its position
      const items = [];
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = tw.nextNode())) {
        const t = clean(n.nodeValue);
        if (!t) continue;
        const el = n.parentElement;
        if (!el || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName) || el.closest(IN_POPUP)) continue;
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
      const headerItems = items.filter(i => Math.abs(i.r.top - bandTop) <= 14 && i.r.height < 60);
      const cells = [];
      headerItems.forEach(i => {
        let el = i.el;
        while (el.parentElement && el.parentElement !== document.body &&
          norm(el.parentElement.textContent) === i.t) el = el.parentElement;
        if (cells.some(c => c.el === el)) return;
        cells.push({ el, name: i.t, left: el.getBoundingClientRect().left, bottom: el.getBoundingClientRect().bottom });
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

      // 5) row element = lowest ancestor that holds text from at least 2 different filter columns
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
          if (colsAt.get(a).size >= 2) { rowSet.add(a); break; }
        }
      });
      if (!rowSet.size || (primaryPieces.length > 3 && rowSet.size * 2 < primaryPieces.length)) {
        return { ok: false, debug: 'Could not separate table rows (cells are not wrapped per row). Columns seen: ' +
          found.join(', ') + '; data cells: ' + pieces.length + '; row elements: ' + rowSet.size };
      }

      // 6) text per row/column
      const rowMap = new Map();
      rowSet.forEach(el => rowMap.set(el, { el, cells: {} }));
      pieces.forEach(p => {
        for (let a = p.el; a && a !== document.body; a = a.parentElement) {
          if (rowMap.has(a)) {
            const row = rowMap.get(a);
            row.cells[p.col] = row.cells[p.col] ? row.cells[p.col] + ' ' + p.text : p.text;
            break;
          }
        }
      });
      return { ok: true, rows: [...rowMap.values()], found };
    }

    function restoreRows() {
      hidden.forEach(el => { el.style.display = origDisplay.has(el) ? origDisplay.get(el) : ''; });
      hidden = [];
    }

    /* ---- apply filters + report options back to the main page ---- */
    function sync() {
      restoreRows();                       // hidden rows have no layout, so unhide before scanning
      const scan = scanTable();
      if (!scan.ok) { lastDebug = scan.debug; post({ type: 'options', ok: false, debug: scan.debug }); return scan; }

      const options = {};
      FILTER_COLUMNS.forEach(c => {
        if (!scan.found.includes(c)) { options[c] = null; return; }
        const counts = new Map();
        scan.rows.forEach(r => {
          const v = r.cells[c] === undefined ? '' : r.cells[c];
          counts.set(v, (counts.get(v) || 0) + 1);
        });
        options[c] = [...counts.entries()];
      });

      let shown = 0;
      scan.rows.forEach(row => {
        let ok = true;
        for (const c of scan.found) {
          if (!filters[c].size) continue;
          const v = row.cells[c] === undefined ? '' : row.cells[c];
          if (!filters[c].has(v)) { ok = false; break; }
        }
        if (ok) { shown++; return; }
        origDisplay.set(row.el, row.el.style.display);
        row.el.style.display = 'none';
        hidden.push(row.el);
      });
      post({ type: 'options', ok: true, options, shown, total: scan.rows.length });
      return scan;
    }

    let timer;
    new MutationObserver(() => {
      if (!active || running) return;
      clearTimeout(timer);
      timer = setTimeout(sync, 400);
    }).observe(document.body, { childList: true, subtree: true });

    async function run() {
      if (running) return;
      running = true;
      post({ type: 'busy', value: true });
      try {
        if (!(await enableColumns())) return;
        let scan = null;
        const ok = await waitFor(() => { scan = sync(); return scan && scan.ok; }, 8000, 500);
        if (!ok) {
          toast('Columns were set, but the table could not be read. ' + lastDebug, 15000);
          return;
        }
        active = true;
        toast('Done: columns set, filters ready');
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
   *  TOP  (main page: purple dot, toast, filter bar)
   * ===================================================================== */
  function topUI() {
    let ready = false, gotReply = false, noReplyTimer;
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
    let bar, countEl, host, moved = false;   // host = fixed-position element holding a shadow root; bar = the panel inside it
    let allowBar = false;        // true between a dot click and closing the bar
    let listenersAdded = false;
    uiToast = toast;     // lets the update watchdog show messages
    function setPos(l, t) {                     // used once the panel has been dragged
      host.style.setProperty('left', l + 'px', 'important');
      host.style.setProperty('right', 'auto', 'important');
      host.style.setProperty('margin', '0', 'important');
      host.style.setProperty('top', t + 'px', 'important');
    }
    function padBody() {   // floating panel: only keep it inside the window after a resize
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
      else if (d.type === 'busy') dot.style.opacity = d.value ? '.5' : '1';
      else if (d.type === 'options') onOptions(d);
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
    dot.title = 'Reset columns + build filters';
    Object.assign(dot.style, {
      position: 'fixed', right: '18px', bottom: '18px', width: '22px', height: '22px',
      borderRadius: '50%', background: '#8a2be2', border: '2px solid #fff',
      boxShadow: '0 2px 8px rgba(0,0,0,.4)', cursor: 'pointer', zIndex: 2147483647,
      transition: 'transform .15s, opacity .15s'
    });
    dot.addEventListener('mouseenter', () => (dot.style.transform = 'scale(1.2)'));
    dot.addEventListener('mouseleave', () => (dot.style.transform = 'scale(1)'));
    dot.addEventListener('click', () => {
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

    /* ---- filter bar ---- */
    function closeBar() {
      allowBar = false;
      if (!bar) return;
      FILTER_COLUMNS.forEach(c => filters[c].clear());
      toWorker({ type: 'stop' });              // table frame shows every row again
      host.remove();
      host = null;
      moved = false;
      bar = null;
      countEl = null;
      Object.keys(ui).forEach(k => delete ui[k]);
    }

    // auto-close when the page URL changes (also catches in-app navigation)
    let lastHref = location.href;
    setInterval(() => {
      if (location.href !== lastHref) { lastHref = location.href; closeBar(); }
    }, 500);

    function sendFilters() {
      const o = {};
      FILTER_COLUMNS.forEach(c => (o[c] = [...filters[c]]));
      toWorker({ type: 'filters', filters: o });
    }

    function onOptions(d) {
      if (!d.ok || !allowBar) return;
      buildBar();
      FILTER_COLUMNS.forEach(c => { if (d.options[c]) renderOptions(c, new Map(d.options[c])); });
      countEl.textContent = 'Showing ' + d.shown + ' / ' + d.total + ' rows';
    }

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
      css.textContent = '*{box-sizing:border-box} button{font:inherit} input{font:inherit}';
      shadow.appendChild(css);
      moved = false;

      bar = document.createElement('div');
      bar.id = 'tm-filter-bar';
      Object.assign(bar.style, {
        background: '#2d1b4e', color: '#fff', textAlign: 'left', lineHeight: '1.3',
        border: '1px solid #8a2be2', borderRadius: '12px', padding: '6px 10px',
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px',
        font: '12px Arial, sans-serif', boxShadow: '0 6px 22px rgba(0,0,0,.45)'
      });
      shadow.appendChild(bar);

      const title = document.createElement('strong');
      title.textContent = '\u2630 Filters';
      title.title = 'Drag to move';
      Object.assign(title.style, { cursor: 'move', userSelect: 'none', touchAction: 'none' });
      bar.appendChild(title);

      // drag the bar by its title (pointer capture keeps it working over the table iframe)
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
          boxShadow: '0 4px 14px rgba(0,0,0,.3)', minWidth: '200px', maxWidth: '80vw', zIndex: 2147483001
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

      const clear = document.createElement('button');
      clear.type = 'button';
      clear.textContent = 'Clear all';
      Object.assign(clear.style, {
        background: 'transparent', color: '#fff', border: '1px solid #fff',
        borderRadius: '6px', padding: '4px 10px', cursor: 'pointer', font: 'inherit'
      });
      clear.addEventListener('click', () => {
        FILTER_COLUMNS.forEach(c => { filters[c].clear(); ui[c].key = null; updateBtn(c); });
        sendFilters();
      });
      bar.appendChild(clear);

      countEl = document.createElement('span');
      countEl.style.marginLeft = 'auto';
      bar.appendChild(countEl);

      // small credit badge (styled like the "Next Automatic Update In" box: light box, dark border, bold text, rounded bottom-left)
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
        window.addEventListener('resize', padBody);
      }
      padBody();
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
          sendFilters();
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
