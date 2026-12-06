// ==UserScript==
// @name         Dwell Board - Dot + Header Filters (main page)
// @namespace    https://tampermonkey.net/
// @version      3.5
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
// @downloadURL  https://raw.githubusercontent.com/akshayparakh036-ctrl/CheckViewOption/refs/heads/main/view-options-filters.user.js?v=3.5
// @updateURL    https://raw.githubusercontent.com/akshayparakh036-ctrl/CheckViewOption/refs/heads/main/view-options-filters.user.js?v=3.5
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