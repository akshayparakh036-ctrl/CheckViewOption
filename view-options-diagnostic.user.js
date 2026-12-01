// ==UserScript==
// @name         View Options - Diagnostic
// @namespace    https://tampermonkey.net/
// @version      1.0
// @description  Scans every frame of the page for the "View Options" button and shows a copyable report.
// @match        *://*/*
// @match        about:blank
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const SEARCH = 'view options';
  const TOP = window === window.top;
  const ID = Math.random().toString(36).slice(2, 8);

  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const norm = s => clean(s).toLowerCase();

  function deepAll(selector, root) {
    root = root || document;
    const out = [...root.querySelectorAll(selector)];
    root.querySelectorAll('*').forEach(el => {
      if (el.shadowRoot) out.push(...deepAll(selector, el.shadowRoot));
    });
    return out;
  }

  const short = (s, n) => (s.length > n ? s.slice(0, n) + '...' : s);
  const label = el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
    (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : '');

  /* ---------- scan this frame ---------- */
  function scan() {
    const r = {
      id: ID, href: location.href, isTop: TOP,
      readyState: document.readyState, title: document.title
    };

    const buttons = deepAll('button, [role="button"]');
    r.buttonCount = buttons.length;
    r.buttonTexts = buttons.map(b => clean(b.textContent)).filter(Boolean).slice(0, 15);
    r.cssClassButtons = document.querySelectorAll('button.css-1b1xeme').length;
    r.fieldsets = deepAll('fieldset').length;
    r.checkboxes = deepAll('input[type="checkbox"]').length;
    r.canvases = document.querySelectorAll('canvas').length;
    r.bodyTextHasIt = !!(document.body && norm(document.body.innerText).includes(SEARCH));

    // text-node search (also inside open shadow roots)
    const matches = [];
    let shadowRoots = 0;
    (function walk(root, inShadow) {
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = tw.nextNode())) {
        if (norm(n.nodeValue).includes(SEARCH) && n.parentElement) {
          const el = n.parentElement;
          const btn = el.closest('button, [role="button"], a');
          const rect = (btn || el).getBoundingClientRect();
          const cs = getComputedStyle(btn || el);
          const chain = [];
          for (let p = el, i = 0; p && i < 5; p = p.parentElement, i++) chain.push(label(p));
          matches.push({
            inShadow,
            tag: el.tagName.toLowerCase(),
            insideClickable: btn ? btn.tagName.toLowerCase() : null,
            visible: rect.width > 0 && rect.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden',
            rect: [Math.round(rect.x), Math.round(rect.y), Math.round(rect.width), Math.round(rect.height)],
            ancestors: chain.join(' < '),
            html: short((btn || el).outerHTML, 300)
          });
        }
      }
      root.querySelectorAll('*').forEach(el => {
        if (el.shadowRoot) { shadowRoots++; walk(el.shadowRoot, true); }
      });
    })(document.body || document, false);
    r.matches = matches;
    r.shadowRoots = shadowRoots;

    r.iframes = [...document.querySelectorAll('iframe')].map(f => {
      let accessible = false;
      try { accessible = !!f.contentDocument; } catch (e) { /* cross-origin */ }
      return {
        src: short(f.getAttribute('src') || f.src || '(none/srcdoc)', 120),
        id: f.id || '', sandbox: f.getAttribute('sandbox'), sameOrigin: accessible
      };
    });
    return r;
  }

  /* ---------- messaging ---------- */
  const reports = new Map(); // id -> report (top frame only)

  function send(r) {
    console.log('[TM diag]', r);
    if (TOP) { reports.set(r.id, r); render(); }
    else { try { window.top.postMessage({ __tmDiag: true, type: 'report', data: r }, '*'); } catch (e) { /* ignore */ } }
  }

  function forwardPing(d) {
    document.querySelectorAll('iframe').forEach(f => {
      try { f.contentWindow.postMessage(d, '*'); } catch (e) { /* ignore */ }
    });
  }

  window.addEventListener('message', e => {
    const d = e.data;
    if (!d || !d.__tmDiag) return;
    if (d.type === 'ping') { send(scan()); forwardPing(d); }
    else if (d.type === 'report' && TOP) { reports.set(d.data.id, d.data); render(); }
  });

  setTimeout(() => send(scan()), 2000);
  setTimeout(() => send(scan()), 6000);

  if (!TOP) return; // UI only in the top frame

  /* ---------- UI (top frame) ---------- */
  const toggle = document.createElement('button');
  toggle.textContent = '\uD83D\uDD0D Diag';
  Object.assign(toggle.style, {
    position: 'fixed', left: '14px', bottom: '14px', zIndex: 2147483647,
    background: '#ff8c00', color: '#000', border: '2px solid #fff', borderRadius: '16px',
    padding: '4px 12px', font: 'bold 12px Arial, sans-serif', cursor: 'pointer',
    boxShadow: '0 2px 8px rgba(0,0,0,.4)'
  });
  document.body.appendChild(toggle);

  const panel = document.createElement('div');
  Object.assign(panel.style, {
    position: 'fixed', left: '14px', bottom: '52px', width: '620px', maxWidth: '90vw',
    height: '60vh', zIndex: 2147483647, background: '#111', color: '#d6f5d6',
    border: '2px solid #ff8c00', borderRadius: '8px', display: 'none',
    flexDirection: 'column', font: '12px Consolas, monospace', boxShadow: '0 4px 20px rgba(0,0,0,.6)'
  });
  const bar = document.createElement('div');
  Object.assign(bar.style, { display: 'flex', gap: '8px', padding: '6px', borderBottom: '1px solid #444' });
  const mkBtn = (txt, fn) => {
    const b = document.createElement('button');
    b.textContent = txt;
    Object.assign(b.style, { background: '#333', color: '#fff', border: '1px solid #777', borderRadius: '4px', padding: '3px 10px', cursor: 'pointer' });
    b.addEventListener('click', fn);
    return b;
  };
  const pre = document.createElement('pre');
  Object.assign(pre.style, { margin: 0, padding: '8px', overflow: 'auto', flex: 1, whiteSpace: 'pre-wrap', wordBreak: 'break-word', userSelect: 'text' });

  bar.append(
    mkBtn('Rescan all frames', rescan),
    mkBtn('Copy report', copyReport),
    mkBtn('Close', () => (panel.style.display = 'none'))
  );
  panel.append(bar, pre);
  document.body.appendChild(panel);
  toggle.addEventListener('click', () => {
    panel.style.display = panel.style.display === 'none' ? 'flex' : 'none';
    if (panel.style.display === 'flex') rescan();
  });

  function rescan() {
    reports.clear();
    const d = { __tmDiag: true, type: 'ping' };
    send(scan());
    forwardPing(d);
    setTimeout(() => { send(scan()); forwardPing(d); }, 1500);
  }

  let text = '';
  function buildText() {
    const list = [...reports.values()];
    const found = list.filter(r => r.matches.length);
    const L = [];
    L.push('=== VIEW OPTIONS DIAGNOSTIC ===');
    L.push('Time: ' + new Date().toISOString());
    L.push('Frames that reported (script ran in): ' + list.length);
    L.push('');
    if (found.length) {
      L.push('VERDICT: "View Options" text FOUND in ' + found.length + ' frame(s):');
      found.forEach(r => L.push('  -> ' + (r.isTop ? '[TOP] ' : '[IFRAME] ') + r.href));
    } else {
      L.push('VERDICT: "View Options" NOT found in any frame the script ran in.');
      L.push('  Possible causes: (a) it is in an iframe where the script did not run (check @match / about:blank),');
      L.push('  (b) it is inside a CLOSED shadow root, (c) it has not rendered yet (click Rescan after it appears),');
      L.push('  (d) the text is an image/canvas. Compare "iframes in top doc" below with the frames that reported.');
    }
    list.sort((a, b) => (b.isTop - a.isTop) || (b.matches.length - a.matches.length));
    list.forEach((r, i) => {
      L.push('');
      L.push('--- Frame ' + (i + 1) + (r.isTop ? ' [TOP]' : ' [IFRAME]') + ' ---');
      L.push('URL: ' + r.href);
      L.push('Title: ' + r.title + ' | readyState: ' + r.readyState);
      L.push('buttons: ' + r.buttonCount + ' | button.css-1b1xeme: ' + r.cssClassButtons +
        ' | fieldsets: ' + r.fieldsets + ' | checkboxes: ' + r.checkboxes +
        ' | canvases: ' + r.canvases + ' | open shadow roots: ' + r.shadowRoots);
      L.push('body text contains "View Options": ' + r.bodyTextHasIt);
      L.push('Button texts: ' + (r.buttonTexts.join(' | ') || '(none)'));
      L.push('Child iframes: ' + (r.iframes.length
        ? r.iframes.map(f => '\n    src=' + f.src + ' id=' + f.id + ' sameOrigin=' + f.sameOrigin + (f.sandbox !== null ? ' sandbox="' + f.sandbox + '"' : '')).join('')
        : '(none)'));
      if (r.matches.length) {
        r.matches.forEach((m, j) => {
          L.push('MATCH ' + (j + 1) + ': <' + m.tag + '> inside=' + m.insideClickable +
            ' visible=' + m.visible + ' inShadow=' + m.inShadow + ' rect=' + m.rect.join(','));
          L.push('   ancestors: ' + m.ancestors);
          L.push('   html: ' + m.html);
        });
      }
    });
    return L.join('\n');
  }

  function render() {
    text = buildText();
    pre.textContent = text;
  }

  function copyReport() {
    const done = () => { toggle.textContent = '\u2705 Copied'; setTimeout(() => (toggle.textContent = '\uD83D\uDD0D Diag'), 1500); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else fallback();
    function fallback() {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      done();
    }
  }

  render();
})();
