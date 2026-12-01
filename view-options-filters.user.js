// ==UserScript==
// @name         Dwell Board - Dot + Header Filters (main page)
// @namespace    https://tampermonkey.net/
// @version      2.0
// @description  Purple dot + filter bar on the main page. The table lives in a cross-origin iframe, so the two parts talk via postMessage.
// @match        https://logistics.azon.co.uk/*
// @match        https://*.last-mile.azon.dev/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  /* ---------------- CONFIG ---------------- */
  const TOP_HOST = 'logistics.azon.co.uk';            // main page (dot + filter bar)
  const FRAME_HOST_SUFFIX = '.last-mile.azon.dev';    // iframe with the table
  const TAG = '__tmv2';
  const COLUMNS_TO_ENABLE = [
    'State', 'Route Code', 'Last Scan By', 'Cluster', 'Aisle',
    'Minutes in State', 'Sort Zone',
    'Package Length', 'Package Width', 'Package Height', 'Package Weight'
  ];
  const FILTER_COLUMNS = ['State', 'Last Scan By', 'Cluster', 'Aisle', 'Route Code'];
  const VIEW_OPTIONS_TEXT = 'view options';

  const IS_TOP = window === window.top && location.hostname === TOP_HOST;
  const IS_WORKER = window !== window.top && location.hostname.endsWith(FRAME_HOST_SUFFIX);
  if (!IS_TOP && !IS_WORKER) return;   // e.g. the chatbot iframe on the main host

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
    const TOP_ORIGIN = 'https://' + TOP_HOST;
    const filters = {};
    FILTER_COLUMNS.forEach(c => (filters[c] = new Set()));
    let active = false, running = false;

    const post = msg => {
      try { window.parent.postMessage(Object.assign({ [TAG]: 1 }, msg), TOP_ORIGIN); } catch (e) { /* ignore */ }
    };
    const toast = (msg, ms) => post({ type: 'toast', msg, ms });

    window.addEventListener('message', e => {
      if (e.origin !== TOP_ORIGIN) return;
      const d = e.data;
      if (!d || !d[TAG]) return;
      if (d.type === 'hello') post({ type: 'ready' });
      else if (d.type === 'run') run();
      else if (d.type === 'filters') {
        FILTER_COLUMNS.forEach(c => (filters[c] = new Set((d.filters && d.filters[c]) || [])));
        sync();
      } else if (d.type === 'refresh') sync();
    });
    post({ type: 'ready' });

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

    /* ---- step 1: tick the columns ---- */
    async function enableColumns() {
      let fs = findColumnFieldset();
      if (!fs) {
        const btn = findViewOptionsBtn();
        if (!btn) { toast('"View Options" button not found in the table frame'); return false; }
        btn.click();
        fs = await waitFor(findColumnFieldset, 5000);
        if (!fs) { toast('View Options popup did not open'); return false; }
      }

      const labels = [...fs.querySelectorAll('label')];
      const missing = [];
      for (const name of COLUMNS_TO_ENABLE) {
        const lab = labels.find(l => norm(l.textContent) === norm(name));
        const cb = lab && lab.querySelector('input[type="checkbox"]');
        if (!cb) { missing.push(name); continue; }
        if (!cb.checked && !cb.disabled) { cb.click(); await sleep(60); }
      }
      if (missing.length) toast('Checkbox not found: ' + missing.join(', '), 6000);

      // close / apply popup
      await sleep(250);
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
      await sleep(600);
      return true;
    }

    /* ---- table access ---- */
    function findRows(headRow) {
      const table = headRow.closest('table');
      if (table) return [...table.querySelectorAll('tr')].filter(r => r !== headRow && !r.querySelector('th'));
      const n = headRow.children.length;
      let anc = headRow;
      for (let i = 0; i < 5 && anc.parentElement; i++) {
        anc = anc.parentElement;
        const rows = [...anc.getElementsByTagName(headRow.tagName)].filter(el =>
          el !== headRow && el.children.length === n && !el.contains(headRow) && !headRow.contains(el));
        if (rows.length) return rows;
      }
      return [];
    }

    function getColumn(name) {
      const target = norm(name);
      const cands = [...document.querySelectorAll('th, [role="columnheader"], button, [role="button"]')]
        .filter(e => norm(e.textContent) === target &&
          !e.closest('fieldset, [role="dialog"], [role="listbox"], [id^="popover"]'));
      for (const c of cands) {
        let cell = c.closest('th, [role="columnheader"]') || c;
        while (cell.parentElement && cell.parentElement.children.length === 1) cell = cell.parentElement;
        const headRow = cell.parentElement;
        if (!headRow || headRow.children.length < 3) continue;
        const idx = [...headRow.children].indexOf(cell);
        const rows = findRows(headRow);
        if (rows.length) return { idx, rows };
      }
      return null;
    }
    const cellText = (row, idx) => (row.children[idx] ? clean(row.children[idx].textContent) : '');

    function headerDebug() {
      const th = document.querySelectorAll('th').length;
      const ch = document.querySelectorAll('[role="columnheader"]').length;
      const btns = [...document.querySelectorAll('button')].map(b => clean(b.textContent)).filter(Boolean).slice(0, 14);
      return 'th: ' + th + ', columnheader: ' + ch + ', buttons: ' + btns.join(' | ');
    }

    /* ---- apply filters + report options back to the main page ---- */
    function sync() {
      const cols = FILTER_COLUMNS.map(c => ({ c, info: getColumn(c) }));
      const base = cols.find(x => x.info);
      if (!base) { post({ type: 'options', ok: false }); return; }

      const options = {};
      cols.forEach(({ c, info }) => {
        if (!info) { options[c] = null; return; }
        const counts = new Map();
        base.info.rows.forEach(r => {
          const v = cellText(r, info.idx);
          counts.set(v, (counts.get(v) || 0) + 1);
        });
        options[c] = [...counts.entries()];
      });

      let shown = 0;
      base.info.rows.forEach(row => {
        let ok = true;
        for (const { c, info } of cols) {
          if (!info || !filters[c].size) continue;
          if (!filters[c].has(cellText(row, info.idx))) { ok = false; break; }
        }
        row.style.display = ok ? '' : 'none';
        if (ok) shown++;
      });
      post({ type: 'options', ok: true, options, shown, total: base.info.rows.length });
    }

    let timer;
    new MutationObserver(() => {
      if (!active) return;
      clearTimeout(timer);
      timer = setTimeout(sync, 400);
    }).observe(document.body, { childList: true, subtree: true });

    async function run() {
      if (running) return;
      running = true;
      post({ type: 'busy', value: true });
      try {
        if (!(await enableColumns())) return;
        const ready = await waitFor(() => getColumn('State') || getColumn('Route Code'), 6000);
        if (!ready) {
          toast('Columns ticked, but table headers not found. ' + headerDebug(), 12000);
          return;
        }
        active = true;
        sync();
        toast('Done: columns enabled, filters ready');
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
    let bar, countEl;

    /* ---- messaging ---- */
    const findFrame = () =>
      document.querySelector('iframe#DwellMeridianBlock') ||
      [...document.querySelectorAll('iframe')].find(f => (f.src || '').includes(FRAME_HOST_SUFFIX));

    function toWorker(msg) {
      const f = findFrame();
      if (!f || !f.contentWindow) return false;
      let origin;
      try { origin = new URL(f.src).origin; } catch (e) { return false; }
      f.contentWindow.postMessage(Object.assign({ [TAG]: 1 }, msg), origin);
      return true;
    }

    window.addEventListener('message', e => {
      if (!e.origin.endsWith(FRAME_HOST_SUFFIX)) return;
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
          font: '13px Arial, sans-serif', maxWidth: '380px', boxShadow: '0 2px 10px rgba(0,0,0,.35)',
          display: 'none', wordBreak: 'break-word'
        });
        document.body.appendChild(toastEl);
      }
      toastEl.textContent = msg;
      toastEl.style.display = 'block';
      clearTimeout(toast._t);
      toast._t = setTimeout(() => (toastEl.style.display = 'none'), ms);
    }

    /* ---- purple dot ---- */
    const dot = document.createElement('div');
    dot.title = 'Enable columns + build filters';
    Object.assign(dot.style, {
      position: 'fixed', right: '18px', bottom: '18px', width: '22px', height: '22px',
      borderRadius: '50%', background: '#8a2be2', border: '2px solid #fff',
      boxShadow: '0 2px 8px rgba(0,0,0,.4)', cursor: 'pointer', zIndex: 2147483647,
      transition: 'transform .15s, opacity .15s'
    });
    dot.addEventListener('mouseenter', () => (dot.style.transform = 'scale(1.2)'));
    dot.addEventListener('mouseleave', () => (dot.style.transform = 'scale(1)'));
    dot.addEventListener('click', () => {
      if (!toWorker({ type: 'run' })) { toast('Table iframe not found on this page'); return; }
      gotReply = false;
      clearTimeout(noReplyTimer);
      noReplyTimer = setTimeout(() => {
        if (!gotReply) toast('No response from the table frame. Make sure this script is installed and enabled for https://*.last-mile.azon.dev/*', 9000);
      }, 8000);
    });
    document.body.appendChild(dot);

    /* ---- filter bar ---- */
    function sendFilters() {
      const o = {};
      FILTER_COLUMNS.forEach(c => (o[c] = [...filters[c]]));
      toWorker({ type: 'filters', filters: o });
    }

    function onOptions(d) {
      if (!d.ok) { if (!bar) toast('Columns ticked, but the table columns were not found in the frame'); return; }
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
      bar = document.createElement('div');
      bar.id = 'tm-filter-bar';
      Object.assign(bar.style, {
        position: 'fixed', top: 0, left: 0, right: 0, zIndex: 2147483000,
        background: '#2d1b4e', color: '#fff', padding: '6px 12px',
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px',
        font: '13px Arial, sans-serif', boxShadow: '0 2px 8px rgba(0,0,0,.3)'
      });

      const title = document.createElement('strong');
      title.textContent = 'Filters:';
      bar.appendChild(title);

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
          boxShadow: '0 4px 14px rgba(0,0,0,.3)', minWidth: '200px', zIndex: 2147483001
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
          if (!open) { panel.style.display = 'block'; search.focus(); }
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

      document.body.appendChild(bar);
      document.addEventListener('click', closeAllPanels);
      const pad = () => (document.body.style.paddingTop = bar.offsetHeight + 'px');
      pad();
      window.addEventListener('resize', pad);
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
