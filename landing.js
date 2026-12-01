/* =========================================================================
   Marketplenum — landing.js (2 Dec 2026): the front page's explainers.

   Three explainers, each a [data-stage] box with four steps drawn on a
   480 x 300 canvas (core.css § 8): the hero (Connect → Create → Approve →
   Publish), the Advertising row (Write → Pictures → Messages → Team) and the
   Marketplace row (Connect → Data → SEO → A+). This file only scales each
   canvas to its box, switches the steps and pauses: the moving is CSS.
   - Each plays only while at least a third of it is on screen.
   - The step bar running out moves on to the next step (so pausing the CSS
     also pauses the timing); the pause button stops it (WCAG 2.2.2).
   - Visitors who ask for reduced motion get no autoplay; each step button
     shows that step finished.
   Login, the header and the service links are core.js (C5's file).
   ========================================================================= */
(function () {
  'use strict';

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function bootStage(stage) {
    var view = stage.querySelector('.st-view');
    var canvas = stage.querySelector('.st-canvas');
    var scenes = stage.querySelectorAll('.scene');
    var caps = stage.querySelectorAll('.st-caps p');
    var tabs = stage.querySelectorAll('.st-tab');
    var toggle = stage.querySelector('.st-toggle');
    if (!view || !canvas || !scenes.length || !toggle) return;
    var step = 0;
    var stopped = reduce;
    var visible = false;

    // Scale the 480 x 300 drawing to the width of its box.
    function fit() { canvas.style.setProperty('--s', String(view.clientWidth / 480)); }
    fit();
    if ('ResizeObserver' in window) new ResizeObserver(fit).observe(view);
    else window.addEventListener('resize', fit);

    // Texts marked data-typed "type" in word by word (each word its own delay in CSS).
    stage.querySelectorAll('[data-typed]').forEach(function (p) {
      var words = p.textContent.trim().split(/\s+/);
      p.textContent = '';
      words.forEach(function (w, i) {
        var s = document.createElement('span');
        s.style.setProperty('--i', String(i));
        s.textContent = w + (i < words.length - 1 ? ' ' : '');
        p.appendChild(s);
      });
    });

    function show(i) {
      step = i;
      scenes.forEach(function (s) { s.hidden = true; });
      tabs.forEach(function (t) { t.removeAttribute('aria-current'); });
      void stage.offsetWidth;                       // restart the CSS animations
      scenes[i].hidden = false;
      caps.forEach(function (c, k) { c.classList.toggle('is-on', k === i); });
      tabs.forEach(function (t, k) {
        if (k === i) t.setAttribute('aria-current', 'step');
        t.classList.toggle('is-done', k < i);
      });
    }

    function setPaused() { stage.classList.toggle('is-paused', stopped || !visible); }

    tabs.forEach(function (t, k) {
      t.addEventListener('click', function () { show(k); });
      t.querySelector('.st-bar i').addEventListener('animationend', function () {
        if (k === step && !stopped) show((step + 1) % scenes.length);
      });
    });

    toggle.addEventListener('click', function () {
      stopped = !stopped;
      stage.classList.toggle('is-stopped', stopped);
      toggle.setAttribute('aria-label', toggle.getAttribute(stopped ? 'data-label-play' : 'data-label-pause'));
      setPaused();
    });

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        visible = entries[0].isIntersecting;
        setPaused();
      }, { threshold: 0.35 }).observe(stage);
    } else {
      visible = true;
    }

    stage.classList.toggle('is-stopped', stopped);
    show(0);
    setPaused();
  }

  function boot() { document.querySelectorAll('[data-stage]').forEach(bootStage); }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
