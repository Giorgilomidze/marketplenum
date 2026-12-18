// Marketplenum site check (C9 Marketplenum, 8 Dec 2026, MKT-12) — the same check as the website's
// tests/site-check.mjs, for the two Marketplenum repos (test.marketplenum.com and marketplenum.com).
// Layout standard: Phantasma Library\workstreams\website-details.md § Layout standard (owner, 18 Nov 2026).
//
// Run from the repo folder:   node --experimental-websocket --no-warnings tests/site-check.mjs
// or for another folder:      node --experimental-websocket --no-warnings tests/site-check.mjs "D:\Web Development\Marketplenum"
// Exit code 0 = all fine, 1 = problems (details in tests/last-report.txt of that folder). The pre-push hook
// (tests/pre-push, copied to .git/hooks/pre-push) runs it before every push. No packages needed.
//
// What it checks
//   1. The site's own public pages in Chrome (headless) at 1535 px (owner's laptop), 1920 px and 375 px:
//      no sideways scroll, no script or browser errors, no missing files, and at 1535 px the limits below.
//   2. Every page of the repo, the apps' pages included, read as text: every local file it loads exists,
//      every file is loaded with one ?v= value, and nothing is loaded from solvephantasma.com
//      (full separation, owner 8 Dec 2026). Links to solvephantasma.com and pages without test-site.js
//      are listed as notes.
//   3. English and Georgian pages say the same (the website's tests/lang-check.mjs, which takes a folder).

import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(process.argv[2] || fileURLToPath(new URL('..', import.meta.url)));
// The report goes to the checked folder's tests/; a folder without tests/ (the live repo before its first
// release) gets it next to this script, so the check never leaves a stray file there.
const REPORT = fs.existsSync(path.join(ROOT, 'tests'))
  ? path.join(ROOT, 'tests', 'last-report.txt')
  : fileURLToPath(new URL('./last-report-' + path.basename(ROOT).replace(/\W+/g, '-') + '.txt', import.meta.url));
const LANG_CHECK = process.env.LANG_CHECK || 'D:/Web Development/Solve Phantasma web page development/tests/lang-check.mjs';
const PORT = 8124;          // the website's check uses 8123 / 9339, so both can run at once
const DEBUG_PORT = 9340;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

// The site's own public pages (signed out). The apps need a login: they get the text checks (part 2).
// admin.html (MKT-14, 18 Dec 2026) is Marketplenum's own admin panel: the check sees its signed-out state.
const PAGES = ['index.html', 'index.ka.html', 'account.html', 'services.html', 'services.ka.html', 'admin.html'];
// Pages that only forward elsewhere carry no test-site.js (none since admin.html became a real page).
const FORWARDS = [];
const SIZES = [
  { name: 'laptop 1535', width: 1535, height: 864, standard: true },
  { name: 'desktop 1920', width: 1920, height: 1080 },
  { name: 'phone 375', width: 375, height: 812, mobile: true },
];
// Limits at 1535 px (the owner's laptop) — the same as on the website. Raise one only with the owner's OK.
const LIMITS = { maxFont: 40, maxControl: 52, maxGap: 120 };
const OLD_SITE = /(^|\.)solvephantasma\.com$/i;

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- 1. a small file server for the folder ----------------------------------------------
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.xml': 'application/xml', '.txt': 'text/plain', '.woff2': 'font/woff2' };
const missing = new Set();
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://local').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    missing.add(p);
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});

// ---- 2. Chrome DevTools Protocol over Node's WebSocket ---------------------------------
class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.handlers = new Map();
    this.ready = new Promise((ok, bad) => { this.ws.onopen = ok; this.ws.onerror = bad; });
    this.ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.id) {
        const p = this.pending.get(m.id);
        if (!p) return;
        this.pending.delete(m.id);
        m.error ? p.bad(new Error(m.error.message)) : p.ok(m.result);
      } else {
        (this.handlers.get(m.method) || []).forEach(f => f(m.params));
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((ok, bad) => this.pending.set(id, { ok, bad }));
  }
  on(method, f) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(f);
  }
  once(method, ms) {
    return new Promise((ok, bad) => {
      const t = setTimeout(() => bad(new Error('timeout waiting for ' + method)), ms);
      const f = p => {
        clearTimeout(t);
        this.handlers.set(method, this.handlers.get(method).filter(x => x !== f));
        ok(p);
      };
      this.on(method, f);
    });
  }
}

async function getJson(url, tries = 50) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('Chrome did not start (' + url + ')');
}

// ---- 3. what is measured inside each page (runs in the browser; same as the website's) ---
function inPage(limits) {
  const out = { overflow: document.documentElement.scrollWidth > innerWidth + 1 ? document.documentElement.scrollWidth : 0 };
  const same = u => { try { const x = new URL(u, location.href); return x.origin === location.origin ? x.pathname : null; } catch { return null; } };
  out.links = [...new Set([...document.querySelectorAll('a[href]')].map(a => same(a.getAttribute('href'))).filter(Boolean))];
  const imgs = new Set();
  document.querySelectorAll('img').forEach(i => {
    if (i.getAttribute('src')) imgs.add(same(i.getAttribute('src')));
    (i.getAttribute('srcset') || '').split(',').forEach(c => { const u = c.trim().split(/\s+/)[0]; if (u) imgs.add(same(u)); });
  });
  out.images = [...imgs].filter(Boolean);
  if (!limits) return out;

  const describe = e => e.tagName.toLowerCase()
    + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '')
    + ' "' + (e.textContent || e.getAttribute('alt') || e.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 40) + '"';
  const shown = e => {
    const r = e.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) return false;
    const s = getComputedStyle(e);
    return s.visibility !== 'hidden' && s.display !== 'none' && parseFloat(s.opacity) > 0;
  };
  // the fixed parts (dialogs, the test-site tag) and the sticky page header are not page content
  const pinned = e => { for (let x = e; x && x !== document.body; x = x.parentElement) { if (x.id === 'site-header' || getComputedStyle(x).position === 'fixed') return true; } return false; };

  let maxFont = { px: 0, what: '' }, maxControl = { px: 0, what: '' };
  const items = [];
  for (const e of document.body.querySelectorAll('*')) {
    if (e.closest('.visually-hidden, template, dialog:not([open]), [hidden]')) continue;
    if (!shown(e) || pinned(e)) continue;
    const text = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    const media = /^(IMG|SVG|CANVAS|VIDEO|INPUT|SELECT|TEXTAREA|BUTTON|IFRAME)$/i.test(e.tagName);
    if (text) {
      const px = parseFloat(getComputedStyle(e).fontSize);
      if (px > maxFont.px) maxFont = { px: Math.round(px), what: describe(e) };
    }
    if (e.matches('.btn, select, input:not([type=hidden]):not([type=checkbox]):not([type=radio])') || (e.tagName === 'BUTTON' && !/card|toggle|tile|reel|dot|arrow/i.test(e.className))) {
      const h = Math.round(e.getBoundingClientRect().height);
      if (h > maxControl.px) maxControl = { px: h, what: describe(e) };
    }
    const s = getComputedStyle(e), r = e.getBoundingClientRect();
    const boxed = r.height < 600 && (!/rgba\(0, 0, 0, 0\)|transparent/.test(s.backgroundColor) || parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderBottomWidth) > 0);
    if (text || media || boxed) items.push([r.top + scrollY, r.bottom + scrollY, e]);
  }
  items.sort((a, b) => a[0] - b[0]);
  const header = document.querySelector('#site-header');
  let bottom = header ? header.getBoundingClientRect().bottom + scrollY : 0, last = header, maxGap = { px: 0, above: '', below: '' };
  for (const [top, bot, e] of items) {
    if (top - bottom > maxGap.px) maxGap = { px: Math.round(top - bottom), above: last ? describe(last) : 'top of page', below: describe(e) };
    if (bot > bottom) { bottom = bot; last = e; }
  }
  return Object.assign(out, { maxFont, maxControl, maxGap });
}

// ---- 4. the pages read as text ------------------------------------------------------------
// The site's own pages at the top, and each app's index.html (campaigns/, ecommerce/, ...).
function allPages() {
  const own = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && !f.startsWith('_'));
  const apps = fs.readdirSync(ROOT, { withFileTypes: true })
    .filter(d => d.isDirectory() && !d.name.startsWith('.') && !['tests', 'tools', 'images'].includes(d.name))
    .map(d => d.name + '/index.html').filter(f => fs.existsSync(path.join(ROOT, f)));
  return own.concat(apps);
}

function textChecks(problems, notes) {
  const hasMark = fs.existsSync(path.join(ROOT, 'test-site.js'));
  const versions = new Map();   // local file -> Map(?v= value -> pages)
  for (const page of allPages()) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const dir = path.posix.dirname(page);
    let oldLinks = 0;
    for (const m of html.matchAll(/<(script|link|img|a)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi)) {
      const tag = m[1].toLowerCase();
      const attr = /\s(src|href)\s*=\s*("([^"]*)"|'([^']*)')/i.exec(m[2]);
      if (!attr) continue;
      const url = (attr[3] ?? attr[4] ?? '').replace(/&amp;/g, '&').trim();
      let host = null;
      try { host = new URL(url, 'https://local.invalid/').hostname; } catch { continue; }
      if (OLD_SITE.test(host)) {
        if (tag === 'a') oldLinks++;
        else problems.push(`${page}: loads from solvephantasma.com: ${url}`);
        continue;
      }
      if (tag === 'a' || host !== 'local.invalid' || /^(data|mailto|tel|javascript):/i.test(url)) continue;
      if (tag === 'link' && /\brel\s*=\s*["']?(canonical|alternate)/i.test(m[2])) continue;
      const [file, query = ''] = url.split('#')[0].split('?');
      if (!file) continue;
      const local = path.posix.normalize(file.startsWith('/') ? file.slice(1) : path.posix.join(dir, file));
      if (!fs.existsSync(path.join(ROOT, local))) problems.push(`${page}: loads a file that does not exist: ${url}`);
      const v = new URLSearchParams(query).get('v');
      if (v) {
        if (!versions.has(local)) versions.set(local, new Map());
        const seen = versions.get(local);
        seen.set(v, (seen.get(v) || []).concat(page));
      }
    }
    if (oldLinks) notes.push(`${page}: ${oldLinks} link(s) to solvephantasma.com (MKT-15 removes them)`);
    if (!FORWARDS.includes(page) && !/test-site\.js/.test(html)) {
      // the live repo has no test-site.js until its first release from the test repo: a note there
      if (PAGES.includes(page) && hasMark) problems.push(`${page}: does not load test-site.js (the TEST SITE mark)`);
      else if (!hasMark) notes.push(`${page}: no test-site.js in this folder yet (comes with the first release from the test repo)`);
      else notes.push(`${page}: does not load test-site.js yet (the app adds <script src="../test-site.js" defer></script>)`);
    }
  }
  for (const [file, seen] of versions) {
    if (seen.size > 1) problems.push(`${file}: pages load it with different ?v= values (${[...seen].map(([v, p]) => v + ' in ' + p.join(', ')).join('; ')})`);
  }
}

// ---- 5. the run -------------------------------------------------------------------------
const started = Date.now();
const problems = [];
const notes = [];
const lines = [];
let pairs = 0;
let chrome, profile;
try {
  if (typeof WebSocket === 'undefined') throw new Error('run with: node --experimental-websocket --no-warnings tests/site-check.mjs');
  if (!fs.existsSync(CHROME)) throw new Error('Chrome not found at ' + CHROME + ' (set CHROME_PATH)');
  for (const p of PAGES) if (!fs.existsSync(path.join(ROOT, p))) throw new Error('page not found: ' + path.join(ROOT, p));
  textChecks(problems, notes);

  await new Promise(ok => server.listen(PORT, '127.0.0.1', ok));
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-site-check-'));
  chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--mute-audio', 'about:blank'],
    { stdio: 'ignore' });
  await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
  const target = (await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).find(t => t.type === 'page');
  const cdp = new Cdp(target.webSocketDebuggerUrl);
  await cdp.ready;

  let errors = [];
  let oldSite = new Set();
  cdp.on('Runtime.exceptionThrown', p => errors.push('script error: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text).split('\n')[0]));
  cdp.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push('console error: ' + p.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 160)); });
  cdp.on('Log.entryAdded', p => {
    const e = p.entry;
    if (e.level === 'error' && !/ERR_BLOCKED_BY_CLIENT/.test(e.text) && !(e.url || '').includes(':' + PORT + '/')) errors.push('browser: ' + e.text.slice(0, 160) + (e.url ? ' (' + e.url.slice(0, 80) + ')' : ''));
  });
  cdp.on('Network.requestWillBeSent', p => {
    try { if (OLD_SITE.test(new URL(p.request.url).hostname)) oldSite.add(p.request.url.slice(0, 100)); } catch { /* not a URL */ }
  });
  for (const m of ['Page.enable', 'Runtime.enable', 'Log.enable', 'Network.enable']) await cdp.send(m);

  const linked = new Map();
  for (const size of SIZES) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: !!size.mobile });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: !!size.mobile, maxTouchPoints: size.mobile ? 5 : 1 });
    for (const page of PAGES) {
      errors = [];
      oldSite = new Set();
      missing.clear();
      const loaded = cdp.once('Page.loadEventFired', 30000);
      await cdp.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/${page}` });
      await loaded;
      await sleep(900);
      const { result } = await cdp.send('Runtime.evaluate', { expression: `(${inPage})(${JSON.stringify(size.standard ? LIMITS : null)})`, returnByValue: true });
      const r = result.value;
      const where = `${page} @ ${size.name}`;
      if (r.overflow) problems.push(`${where}: the page scrolls sideways (${r.overflow} px wide)`);
      [...new Set(errors)].forEach(e => problems.push(`${where}: ${e}`));
      [...missing].forEach(m => problems.push(`${where}: file not found ${m}`));
      [...oldSite].forEach(u => problems.push(`${where}: loads from solvephantasma.com: ${u}`));
      if (size.standard) {
        if (r.maxFont.px > LIMITS.maxFont) problems.push(`${where}: text too big, ${r.maxFont.px} px (limit ${LIMITS.maxFont}): ${r.maxFont.what}`);
        if (r.maxControl.px > LIMITS.maxControl) problems.push(`${where}: button or field too tall, ${r.maxControl.px} px (limit ${LIMITS.maxControl}): ${r.maxControl.what}`);
        if (r.maxGap.px > LIMITS.maxGap) problems.push(`${where}: empty band of ${r.maxGap.px} px (limit ${LIMITS.maxGap}) between ${r.maxGap.above} and ${r.maxGap.below}`);
        lines.push(`${page}: biggest text ${r.maxFont.px} px, tallest control ${r.maxControl.px} px, biggest empty band ${r.maxGap.px} px`);
      }
      for (const u of [...r.links, ...r.images]) if (!linked.has(u)) linked.set(u, page);
    }
  }
  // every local link and picture on those pages must exist
  for (const [u, page] of linked) {
    const res = await fetch(`http://127.0.0.1:${PORT}${u}`); // already URL-encoded by the browser
    if (res.status !== 200) problems.push(`${page}: link or picture points to a missing file: ${u}`);
  }

  // English and Georgian say the same (owner, 30 Nov 2026): the website's checker, run on this folder.
  if (!fs.existsSync(LANG_CHECK)) throw new Error('language check not found at ' + LANG_CHECK + ' (set LANG_CHECK)');
  const lang = await import(pathToFileURL(LANG_CHECK).href);
  pairs = lang.pairsIn(ROOT).length;
  lang.checkFolder(ROOT).forEach(p => problems.push('language: ' + p));
} catch (e) {
  problems.push('the check itself failed: ' + e.message);
} finally {
  try { chrome && chrome.kill(); } catch { /* already gone */ }
  server.close();
  await sleep(300);
  try { profile && fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome may still hold a file */ }
}

const secs = Math.round((Date.now() - started) / 1000);
const what = `${PAGES.length} pages × ${SIZES.length} sizes + ${allPages().length} pages read + ${pairs} English/Georgian pair(s)`;
const summary = problems.length
  ? `Marketplenum site check: ${problems.length} problem(s) — ${what} (${secs} s) — see ${REPORT}`
  : `Marketplenum site check: all fine — ${what} (${secs} s)`;
fs.writeFileSync(REPORT, [summary, 'Folder: ' + ROOT, '', ...problems.map(p => '- ' + p), '',
  'Notes (not problems):', ...(notes.length ? notes.map(n => '  ' + n) : ['  none']), '',
  'Measured at 1535 px:', ...lines.map(l => '  ' + l), ''].join('\n'));
console.log(summary);
problems.slice(0, 12).forEach(p => console.log('  - ' + p));
if (notes.length) console.log(`  (${notes.length} note(s) in ${REPORT})`);
process.exit(problems.length ? 1 : 0);
