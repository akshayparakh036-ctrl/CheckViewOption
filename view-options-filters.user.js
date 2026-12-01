// ==UserScript==
// @name         Tracking Table - Auto Columns + Header Filters
// @namespace    https://tampermonkey.net/
// @version      1.0
// @description  Purple dot (bottom-right): ticks the needed columns in "View Options", then adds a filter bar at the top of the page.
// @match        https://*.last-mile.azon.dev/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

// NOTE: the "View Options" button lives inside an iframe served from
// ui.package-summary-euzaz.last-mile.azon.dev (the page at
// logistics.azon.co.uk only embeds it), so the script is matched to that domain.

(function () {
  'use strict';

  /* ---------------- CONFIG ---------------- */
  const COLUMNS_TO_ENABLE = [
    'State', 'Route Code', 'Last Scan By', 'Cluster', 'Aisle',
    'Minutes in State', 'Sort Zone',
    'Package Length', 'Package Width', 'Package Height', 'Package Weight'
  ];
  const FILTER_COLUMNS = ['State', 'Last Scan By', 'Cluster', 'Aisle', 'Route Code'];
  const VIEW_OPTIONS_TEXT = 'view options';

  /* ---------------- HELPERS ---------------- */
  const norm = s => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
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

  /* ---------------- TOAST ---------------- */
  let toastEl;
  function toast(msg, ms = 3500) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      Object.assign(toastEl.style, {
        position: 'fixed', right: '56px', bottom: '22px', zIndex: 2147483647,
        background: '#2d1b4e', color: '#fff', padding: '8px 12px', borderRadius: '8px',
        font: '13px Arial, sans-serif', maxWidth: '320px', boxShadow: '0 2px 10px rgba(0,0,0,.35)',
        display: 'none'
      });
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.style.display = 'block';
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (toastEl.style.display = 'none'), ms);
  }

  /* ---------------- PURPLE DOT ---------------- */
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
  dot.addEventListener('click', run);
  document.body.appendChild(dot);

  // If the script is running inside an iframe, only show the dot in the frame
  // that actually contains the "View Options" button (avoids clicking a dead dot).
  // (This now applies to the top frame too, so its dot can't cover the iframe's dot.)
  dot.style.display = 'none';
  setInterval(() => { dot.style.display = findViewOptionsBtn() ? '' : 'none'; }, 1000);

  /* ---------------- STEP 1: TICK COLUMNS ---------------- */
  // querySelectorAll that also looks inside open shadow roots
  function deepAll(selector, root = document) {
    const out = [...root.querySelectorAll(selector)];
    root.querySelectorAll('*').forEach(el => {
      if (el.shadowRoot) out.push(...deepAll(selector, el.shadowRoot));
    });
    return out;
  }

  function findViewOptionsBtn() {
    return deepAll('button, [role="button"], a, input[type="button"]').find(b =>
      norm(b.textContent).includes(VIEW_OPTIONS_TEXT) ||
      norm(b.getAttribute('aria-label')).includes(VIEW_OPTIONS_TEXT) ||
      norm(b.value).includes(VIEW_OPTIONS_TEXT)
    ) || null;
  }

  const findColumnFieldset = () => {
    const sets = deepAll('fieldset')
      .filter(f => f.querySelector('input[value="Select All"]'));
    return sets.find(f => f.querySelector('input[value="Tracking ID"]')) || sets[0] || null;
  };

  async function enableColumns() {
    let fs = findColumnFieldset();
    if (!fs) {
      const btn = findViewOptionsBtn();
      if (!btn) {
        const names = deepAll('button').map(b => clean(b.textContent)).filter(Boolean).slice(0, 8);
        console.warn('[TM filters] View Options not found. Frame:', location.href,
          '| top frame:', window === window.top, '| buttons seen:', names);
        toast('"View Options" button not found in this frame (' +
          (window === window.top ? 'top' : 'iframe') + '). Buttons seen: ' +
          (names.join(', ') || 'none'), 8000);
        return false;
      }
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
      if (!cb.checked && !cb.disabled) {
        cb.click();
        await sleep(60);
      }
    }
    if (missing.length) toast('Checkbox not found: ' + missing.join(', '), 6000);

    // Close / apply the popup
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

  /* ---------------- TABLE ACCESS ---------------- */
  function getColumn(colName) {
    const target = norm(colName);
    const headers = [...document.querySelectorAll('th, [role="columnheader"]')]
      .filter(h => !h.closest('#tm-filter-bar'));
    const h = headers.find(x => norm(x.textContent) === target || norm(x.getAttribute('aria-label')) === target);
    if (!h) return null;
    const headRow = h.parentElement;
    const idx = [...headRow.children].indexOf(h);
    const container = h.closest('table, [role="table"], [role="grid"]') || headRow.parentElement.parentElement;
    let rows;
    if (container.tagName === 'TABLE') {
      rows = [...container.querySelectorAll('tbody tr')];
    } else {
      rows = [...container.querySelectorAll('[role="row"]')]
        .filter(r => r !== headRow && !r.querySelector('[role="columnheader"]'));
    }
    return { idx, rows };
  }
  const cellText = (row, idx) => (row.children[idx] ? clean(row.children[idx].textContent) : '');

  /* ---------------- STEP 2: FILTER BAR ---------------- */
  const filters = {};          // column -> Set of selected values
  const ui = {};               // column -> {btn, list, search, key}
  FILTER_COLUMNS.forEach(c => (filters[c] = new Set()));
  let bar, countEl;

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
      search.addEventListener('input', () => {
        const q = norm(search.value);
        [...list.children].forEach(li => (li.style.display = norm(li.textContent).includes(q) ? '' : 'none'));
      });

      const list = document.createElement('div');
      Object.assign(list.style, { maxHeight: '260px', overflowY: 'auto', padding: '0 6px 6px' });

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
      FILTER_COLUMNS.forEach(c => filters[c].clear());
      FILTER_COLUMNS.forEach(c => { ui[c].key = null; updateBtn(c); });
      refresh();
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

  function closeAllPanels() {
    FILTER_COLUMNS.forEach(c => ui[c] && (ui[c].panel.style.display = 'none'));
  }

  function updateBtn(col) {
    const n = filters[col].size;
    ui[col].btn.textContent = col + (n ? ' (' + n + ')' : '') + ' \u25BE';
    ui[col].btn.style.background = n ? '#8a2be2' : '#4b2c82';
  }

  // Rebuild a dropdown's option list only when the set of values changed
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
        applyFilters();
      });
      const txt = document.createElement('span');
      txt.textContent = (v === '' ? '(blank)' : v) + ' (' + counts.get(v) + ')';
      lab.append(cb, txt);
      list.appendChild(lab);
    });
    const q = norm(ui[col].search.value);
    if (q) [...list.children].forEach(li => (li.style.display = norm(li.textContent).includes(q) ? '' : 'none'));
  }

  function refresh() {
    if (!bar) return;
    const cols = FILTER_COLUMNS.map(c => ({ c, info: getColumn(c) }));
    const base = cols.find(x => x.info);
    if (!base) { countEl.textContent = 'Table columns not found'; return; }

    cols.forEach(({ c, info }) => {
      if (!info) return;
      const counts = new Map();
      base.info.rows.forEach(r => {
        const v = cellText(r, info.idx);
        counts.set(v, (counts.get(v) || 0) + 1);
      });
      renderOptions(c, counts);
    });
    applyFilters();
  }

  function applyFilters() {
    const cols = FILTER_COLUMNS.map(c => ({ c, info: getColumn(c) }));
    const base = cols.find(x => x.info);
    if (!base) return;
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
    countEl.textContent = 'Showing ' + shown + ' / ' + base.info.rows.length + ' rows';
  }

  // Keep filters applied when the table re-renders (pagination, refresh, sorting...)
  let timer;
  const observer = new MutationObserver(muts => {
    if (!bar) return;
    if (muts.every(m => bar.contains(m.target))) return;
    clearTimeout(timer);
    timer = setTimeout(refresh, 300);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  /* ---------------- MAIN ---------------- */
  let running = false;
  async function run() {
    if (running) return;
    running = true;
    dot.style.opacity = '.5';
    try {
      const ok = await enableColumns();
      if (!ok) return;
      const ready = await waitFor(() => getColumn('State') || getColumn('Route Code'), 6000);
      if (!ready) { toast('Columns ticked, but the table headers were not found'); return; }
      buildBar();
      refresh();
      toast('Done: columns enabled, filters ready');
    } catch (err) {
      console.error('[TM filters]', err);
      toast('Error: ' + err.message);
    } finally {
      dot.style.opacity = '1';
      running = false;
    }
  }
})();
