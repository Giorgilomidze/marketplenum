/* =========================================================================
   Marketplenum — test-site.js (C9 Marketplenum, 8 Dec 2026, MKT-12)

   test.marketplenum.com (repo marketplenum-test) and marketplenum.com (repo
   marketplenum) serve the same files: every change is built and checked on
   the test site first, then a release copies the files unchanged to the live
   site (tools/release.py). This file is the only place that knows which of
   the two it is on. On the test site it
     - draws an orange frame round the window and a "TEST SITE" tag
       (bottom left; clicks pass through both),
     - puts "TEST · " before the tab title, so test and live tabs differ,
     - tells search engines not to index the page (the test repo's
       robots.txt keeps them out as well).
   On marketplenum.com, and on a local copy, it does nothing.

   Every page loads it: the site's own pages (./test-site.js) and the apps
   (../test-site.js), with defer.
   ========================================================================= */
(function () {
  'use strict';

  const TEST_HOST = 'test.marketplenum.com';
  if (location.hostname !== TEST_HOST) return;

  const KA = document.documentElement.lang === 'ka';
  const PREFIX = 'TEST · ';

  // 1. Search engines: never index the test site.
  let robots = document.querySelector('meta[name="robots"]');
  if (!robots) {
    robots = document.createElement('meta');
    robots.name = 'robots';
    document.head.appendChild(robots);
  }
  robots.content = 'noindex, nofollow';

  // 2. Tab title. The apps change the title per screen, so keep the mark on.
  function markTitle() {
    if (!document.title.startsWith(PREFIX)) document.title = PREFIX + document.title;
  }
  markTitle();
  new MutationObserver(markTitle).observe(document.head, { childList: true, subtree: true, characterData: true });

  // 3. Frame + tag. Plain colours with fallbacks: the site's own pages load
  //    core.css and the apps load styles.css, which name their tokens differently.
  const style = document.createElement('style');
  style.textContent =
    '.mp-test-frame{position:fixed;inset:0;border:3px solid #C2410C;pointer-events:none;z-index:2147483646}' +
    '.mp-test-tag{position:fixed;left:var(--space-2,8px);bottom:var(--space-2,8px);z-index:2147483647;' +
    'padding:2px 10px;border-radius:999px;background:#C2410C;color:#FFFFFF;pointer-events:none;' +
    'font:700 12px/1.5 system-ui,"Noto Sans Georgian",sans-serif;letter-spacing:.06em;' +
    'box-shadow:0 1px 4px rgba(0,0,0,.25)}' +
    '@media print{.mp-test-frame,.mp-test-tag{display:none}}';
  document.head.appendChild(style);

  const frame = document.createElement('div');
  frame.className = 'mp-test-frame';
  frame.setAttribute('aria-hidden', 'true');
  const tag = document.createElement('div');
  tag.className = 'mp-test-tag';
  tag.setAttribute('aria-hidden', 'true'); // the tab title says it for screen readers
  tag.textContent = KA ? 'სატესტო საიტი' : 'TEST SITE';
  document.body.append(frame, tag);
})();
