/* =========================================================================
   Ads Management - ads.js
   UI, routing (hash: #/dashboard, #/campaigns, #/posts ...) and the login gate.
   All data goes through window.AdsApi (api.js). All text goes through
   window.AdsI18n (i18n.js). Single IIFE, no modules, as script.js.
   ========================================================================= */
(function () {
  'use strict';

  /* ---------------------------------------------------------------------
     0. Gate constants
     --------------------------------------------------------------------- */
  // Same project and PUBLISHABLE key as ../script.js (publishable by design).
  var SUPABASE_URL = 'https://muumpjtpjnoxxdkhqtik.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_R6Ruxp1ehYAGVcFRqrM_Lg_n1ahoV8e';
  // Who may open the tool is decided by the database (ads_roles, read through
  // the ads_is_member() function), also for sample data. RLS and the Edge
  // Functions check again on every live call.

  var api = AdsApi;
  // t() always offers {cur} (currency of the current business) to the strings.
  function t(key, vars) {
    vars = vars || {};
    if (vars.cur === undefined) vars.cur = curLabel();
    return AdsI18n.t(key, vars);
  }
  var $ = function (s, r) { return (r || document).querySelector(s); };

  var client = null, user = null, started = false;
  var chatSession = null; // the session handed to ../career.js (the Messages + Feedback window)
  var settings = null;
  var ctx = { business: 'edelweiss', account: 'all' };
  var viewTok = 0, viewTimer = null, firstRender = true;
  var main, shell, scrim, toastBox, sidebar, assistant;
  var dashRange = 30, campFilter = 'all', campAccount = 'all', campQuery = '';
  var postsView = 'list', postsFilter = 'all', calMonth = null;
  var wizard = null, composerPrefill = null;
  var chat = [];

  /* ---------------------------------------------------------------------
     1. Tiny helpers
     --------------------------------------------------------------------- */
  function append(e, kids) {
    [].concat(kids == null ? [] : kids).forEach(function (k) {
      if (k == null || k === false) return;
      e.appendChild(k.nodeType ? k : document.createTextNode(String(k)));
    });
  }
  // h('div', {class:'x', onclick:fn}, [children])
  function h(tag, a, kids) {
    var e = document.createElement(tag);
    Object.keys(a || {}).forEach(function (k) {
      var v = a[k];
      if (k === 'class') e.className = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else if (v !== false && v != null) e.setAttribute(k, v);
    });
    append(e, kids);
    return e;
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function locale() { return AdsI18n.lang() === 'ka' ? 'ka-GE' : 'en-GB'; }
  // Currency of the selected business: live = from ads_businesses (USD for Edelweiss), mock = GEL.
  function curCode() {
    var b = settings && settings.businesses.filter(function (x) { return x.id === ctx.business; })[0];
    return (b && b.currency) || (settings && settings.currency) || 'GEL';
  }
  function curLabel() {
    var c = curCode();
    return c === 'GEL' && AdsI18n.lang() === 'ka' ? 'ლარი' : c;
  }
  function currencyNote() { return curCode() === 'GEL' ? t('common.currencyNote') : t('common.currencyNoteOther'); }
  function money(n) {
    if (n == null) return '-';
    return new Intl.NumberFormat(locale(), { style: 'currency', currency: curCode() }).format(n);
  }
  function num(n) { return new Intl.NumberFormat(locale(), { maximumFractionDigits: 0 }).format(n); }
  // Shop (product) prices are always lari, whatever currency the ad account uses.
  function gel(n) {
    if (n == null) return '-';
    return new Intl.NumberFormat(locale(), { style: 'currency', currency: 'GEL' }).format(n);
  }
  function qty(n) { return n == null ? '-' : new Intl.NumberFormat(locale(), { maximumFractionDigits: 3 }).format(n); }
  function fmtBytes(n) {
    if (n < 1024) return n + ' B';
    if (n < 1048576) return num(n / 1024) + ' KB';
    return new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 }).format(n / 1048576) + ' MB';
  }
  // Price inside the Georgian template text, which already says "lari": 19.9 -> "19.90";
  // no price -> "___" so the user fills it in.
  function priceText(n) { return n == null ? '___' : (n % 1 ? n.toFixed(2) : String(n)); }
  // Product names compare with spaces collapsed and case ignored (as stock-import.js and api.js).
  function normName(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); }
  // "Text with *bold* parts" -> text nodes and <strong>, so translations keep whole sentences.
  function rich(s) { return String(s).split('*').map(function (part, i) { return i % 2 ? h('strong', {}, part) : part; }); }
  function fmtDate(iso, long) {
    var d = iso.length === 10 ? new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) : new Date(iso);
    return d.toLocaleDateString(locale(), long ? { day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short' });
  }
  function fmtDateTime(iso) {
    return new Date(iso).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  function dayKey(d) {
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }
  function lname(o, base) { return o[base + '_' + AdsI18n.lang()] || o[base + '_en']; }
  function bizName(id) { var b = settings.businesses.filter(function (x) { return x.id === id; })[0]; return b ? b.name : id; }
  function accounts(biz) { var b = settings.businesses.filter(function (x) { return x.id === biz; })[0]; return b ? b.accounts : []; }
  function accountName(id) {
    var n = id;
    settings.businesses.forEach(function (b) { b.accounts.forEach(function (a) { if (a.id === id) n = a.name; }); });
    return n;
  }
  function locName(id) { var l = settings.locations.filter(function (x) { return x.id === id; })[0]; return l ? l[AdsI18n.lang()] : id; }
  function stale(tok) { return tok !== viewTok; }

  /* Images: uploads carry their own address (url). The sample images are inline SVG
     placeholders, generated here (no image files). */
  function imageUri(img) {
    if (img.url) return img.url;
    if (!img.shape) return '';
    var shapes = {
      mountain: '<path d="M0 300L120 130L200 220L280 100L400 300Z" fill="' + img.c2 + '" opacity=".85"/>',
      circle: '<circle cx="200" cy="140" r="80" fill="' + img.c2 + '" opacity=".85"/>',
      wave: '<path d="M0 190Q50 150 100 190T200 190T300 190T400 190V300H0Z" fill="' + img.c2 + '" opacity=".85"/>'
    };
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="' + img.c1 + '"/>' +
      (shapes[img.shape] || '') + '<rect x="0" y="264" width="400" height="36" fill="#14213d" opacity=".75"/>' +
      '<text x="12" y="288" font-size="15" fill="#ffffff" font-family="sans-serif">MOCK IMAGE</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  var imageCache = {};
  function imageById(id) { return imageCache[id] || null; }
  // Every image list app.js receives goes in here, so imageEl() knows the uploads too.
  function cacheImages(list) { (list || []).forEach(function (im) { imageCache[im.id] = im; }); return list; }
  // The first n characters of a text (emoji count as one), with "…" when cut (1 Dec 2026, post tiles).
  function shortText(s, n) {
    var a = Array.from(String(s || '').replace(/\s+/g, ' ').trim());
    return a.length > n ? a.slice(0, n - 1).join('').trim() + '…' : a.join('');
  }
  function imageEl(id, cls) {
    var im = imageById(id), src = im ? imageUri(im) : '';
    if (!src) return h('div', { class: (cls || '') + ' camp-img-empty' }, t('common.noImage'));
    return h('img', { class: (cls || 'camp-img') + (im.kind === 'element' ? ' camp-img--element' : ''), src: src, alt: lname(im, 'title'),
      width: String(im.width || 400), height: String(im.height || 300), loading: 'lazy' });
  }

  /* Products in posts and pictures (6 Nov 2026): the display name wins over the stock name. */
  // Name shown in the tool (sample products in the UI language).
  function prodName(p) { return p.displayName || lname(p, 'name'); }
  // Georgian name written in posts and on pictures (= displayName || name for stock products).
  function kaName(p) { return p.displayName || p.name_ka || p.name; }
  // The product's own photo (a library upload in the image cache), or null.
  function photoOf(p) { var im = p && p.imageId ? imageById(p.imageId) : null; return im && !im.sample && imageUri(im) ? im : null; }
  // "First product +N" for lists; '' when the post has no product.
  function prodSummary(ids, byId) {
    var first = null;
    (ids || []).some(function (x) { first = byId[x] || null; return !!first; });
    if (!first) return '';
    return prodName(first) + (ids.length > 1 ? ' +' + (ids.length - 1) : '');
  }

  /* ---------------------------------------------------------------------
     2. Toasts, dialogs, drawers
     --------------------------------------------------------------------- */
  function toast(msg, kind) {
    var el = h('div', { class: 'camp-toast camp-toast--' + (kind || 'ok') }, msg);
    toastBox.appendChild(el);
    setTimeout(function () { el.remove(); }, 6000);
  }

  // Native <dialog> + showModal(): browser traps focus and inerts the page.
  // We store and restore focus ourselves. Resolves with the clicked action's
  // value, or null on Cancel / Esc / backdrop click.
  // o.onAction(value) (optional): runs first when an action is clicked; the dialog stays open
  // while its promise runs and closes only when it does not answer false (e.g. a failed save).
  // An action's kind: 'danger', 'ghost' (secondary look) or primary (default).
  // o.onOpen(dlg, btns, close) (optional): btns = action buttons by value; close(value) closes from inside.
  function openDialog(o) {
    return new Promise(function (resolve) {
      var prev = document.activeElement, closed = false;
      var titleId = 'camp-dlg-' + Math.floor(Math.random() * 1e6);
      var btns = {};
      var foot = h('div', { class: 'camp-dialog__foot' });
      if (!o.noCancel) {
        foot.appendChild(h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { close(null); } }, t(o.cancelLabel || 'common.cancel')));
      }
      (o.actions || []).forEach(function (a) {
        var b = h('button', { type: 'button', class: 'camp-btn ' + (a.kind === 'danger' ? 'camp-btn--danger' : a.kind === 'ghost' ? 'camp-btn--ghost' : 'camp-btn--primary'), disabled: !!a.disabled, onclick: function () {
          if (!o.onAction) { close(a.value); return; }
          b.disabled = true;
          Promise.resolve(o.onAction(a.value)).then(function (ok) { b.disabled = false; if (ok !== false) close(a.value); },
            function () { b.disabled = false; });
        } }, a.label);
        btns[a.value] = b;
        foot.appendChild(b);
      });
      var dlg = h('dialog', { class: 'camp-dialog' + (o.wide ? ' camp-dialog--wide' : ''), 'aria-labelledby': titleId }, [
        h('div', { class: 'camp-dialog__head' }, [
          h('h2', { class: 'camp-h2', id: titleId }, o.title),
          h('button', { type: 'button', class: 'camp-iconbtn', 'aria-label': t('common.close'), onclick: function () { close(null); } }, '✕')
        ]),
        h('div', { class: 'camp-dialog__body' }, o.body),
        foot
      ]);
      function close(v) {
        if (closed) return;
        closed = true;
        dlg.close(); dlg.remove();
        if (prev && prev.focus && document.contains(prev)) prev.focus();
        resolve(v);
      }
      dlg.addEventListener('cancel', function (e) { e.preventDefault(); close(null); });
      dlg.addEventListener('click', function (e) { if (e.target === dlg) close(null); });
      document.body.appendChild(dlg);
      dlg.showModal();
      if (o.onOpen) o.onOpen(dlg, btns, close);
    });
  }
  // ---- live backend: plain-word dialogs for server answers ----
  function liveMode() { return api.isLive(); }
  // The server's company checks (go-live step 3, 14 Nov 2026), in the screen's language; '' for other codes.
  function companyErrText(code) {
    return code === 'not_allowed' ? t('srv.not_allowed') : code === 'no_meta_connection' ? t('srv.no_meta_connection') : '';
  }
  function srvErrorBody(err) {
    err = err || {};
    var code = err.code || 'server', kids = [];
    if (code === 'network') return h('p', {}, t('srv.network'));
    if (code === 'not_member' || code === 'no_token' || code === 'bad_token') return h('p', {}, t('srv.access'));
    if (companyErrText(code)) return h('p', {}, companyErrText(code));
    var known = ['over_daily_cap', 'over_total_cap', 'over_days_cap', 'meta_error', 'in_progress'].indexOf(code) !== -1;
    kids.push(h('p', {}, h('strong', {}, known ? t('srv.' + code) : t('srv.default'))));
    // The server sends its own plain-English sentence (amounts, Meta wording). Shown as is; not translated.
    if (err.message) kids.push(h('p', {}, err.message));
    if (err.step) kids.push(h('p', { class: 'camp-note' }, t('res.step') + ': ' + err.step));
    if (code === 'meta_error') kids.push(h('p', { class: 'camp-note' }, t('srv.hint')));
    return h('div', {}, kids);
  }
  function showSrvError(err) {
    return openDialog({ title: t('srv.title'), body: srvErrorBody(err), noCancel: true, actions: [{ label: t('common.close'), value: true }] });
  }
  function showCreateResult(res) {
    var dry = res.dry_run !== false, kids = [];
    kids.push(h('p', { class: dry ? 'camp-warn' : 'camp-note' }, dry ? t('res.dry.text') : t('res.live.text')));
    var rows = [];
    if (res.ad_account_id) rows.push([t('res.account'), res.ad_account_id]);
    if (res.api_version) rows.push([t('res.api'), res.api_version]);
    if (res.total_minor != null && res.currency) {
      rows.push([t('res.total'), new Intl.NumberFormat(locale(), { style: 'currency', currency: res.currency }).format(res.total_minor / 100)]);
    }
    if (!dry && res.meta_ids) {
      rows.push([t('res.ids'), ['campaign', 'adset', 'creative', 'ad'].map(function (k) { return k + ': ' + (res.meta_ids[k] || '-'); }).join(' | ')]);
    }
    if (rows.length) kids.push(kv(rows));
    if (dry && res.payloads) {
      kids.push(h('h3', { class: 'camp-h3' }, t('res.payloads')));
      ['campaign', 'adset', 'creative', 'ad'].forEach(function (k) {
        if (!res.payloads[k]) return;
        kids.push(h('details', { open: true }, [h('summary', {}, t('res.p.' + k)), h('pre', { class: 'camp-code' }, JSON.stringify(res.payloads[k], null, 2))]));
      });
    }
    return openDialog({ title: dry ? t('res.dry.title') : t('res.live.title'), body: h('div', {}, kids), wide: true, noCancel: true, actions: [{ label: t('common.close'), value: true }] });
  }
  function testMetaConnection(btn) {
    btn.disabled = true;
    var biz = ctx.business;
    api.metaHealth(biz).then(function (r) {
      btn.disabled = false;
      var kids = [], rows = [];
      if (r && r.error) return showSrvError(r.error);
      if (r.ad_account) {
        var a = r.ad_account;
        rows.push([t('health.account'), a.name + ' (' + a.id + ')'], [t('health.status'), a.status], [t('health.currency'), a.currency],
          [t('health.page'), r.page ? r.page.name + ' (' + r.page.id + ')' : t('health.none')],
          [t('health.mode'), r.live_mode ? t('health.liveOn') : t('health.dry')]);
      }
      // Whose Meta key answered: the company's own, or (Edelweiss only, until its key is stored) the old server key.
      if (r.token_source) rows.push([t('health.token'), r.token_source === 'company' ? t('health.tokenOwn') : t('health.tokenServer')]);
      if (rows.length) kids.push(kv(rows));
      if (r.ok) kids.unshift(h('p', {}, h('strong', {}, t('health.okText'))));
      if (r.problems && r.problems.length) {
        kids.push(h('p', { class: 'camp-warn' }, [h('strong', {}, t('health.problems') + ': '), h('ul', {}, r.problems.map(function (x) { return h('li', {}, x); }))]));
      }
      return openDialog({ title: t('health.title') + ' - ' + bizName(biz), body: h('div', {}, kids), noCancel: true, actions: [{ label: t('common.close'), value: true }] });
    }).catch(function () { btn.disabled = false; showSrvError({ code: 'network' }); });
  }

  function confirmDialog(o) {
    return openDialog({
      title: o.title, body: h('p', {}, o.message),
      actions: [{ label: o.confirmLabel, value: true, kind: o.danger ? 'danger' : 'primary' }]
    });
  }

  // Drawers (sidebar on phones, AI assistant): focus trap, Esc, focus restore.
  var activeDrawer = null;
  function focusables(c) {
    return [].slice.call(c.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'))
      .filter(function (e) { return e.offsetParent !== null; });
  }
  function drawerKey(e) {
    if (!activeDrawer) return;
    if (e.key === 'Escape') { e.preventDefault(); closeDrawer(); return; }
    if (e.key !== 'Tab') return;
    var f = focusables(activeDrawer.el);
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (!activeDrawer.el.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  function openDrawer(el, opener, focusEl) {
    if (activeDrawer) closeDrawer(true);
    activeDrawer = { el: el, opener: opener };
    el.classList.add('is-open');
    scrim.hidden = false;
    document.body.classList.add('camp-locked');
    if (el === assistant) shell.inert = true;
    if (opener) opener.setAttribute('aria-expanded', 'true');
    document.addEventListener('keydown', drawerKey);
    (focusEl || focusables(el)[0] || el).focus();
  }
  function closeDrawer(noRestore) {
    if (!activeDrawer) return;
    var d = activeDrawer; activeDrawer = null;
    d.el.classList.remove('is-open');
    scrim.hidden = true;
    document.body.classList.remove('camp-locked');
    shell.inert = false;
    document.removeEventListener('keydown', drawerKey);
    if (d.opener) { d.opener.setAttribute('aria-expanded', 'false'); if (!noRestore) d.opener.focus(); }
  }

  /* ---------------------------------------------------------------------
     3. Shared UI pieces
     --------------------------------------------------------------------- */
  function chip(status) {
    return h('span', { class: 'camp-chip camp-chip--' + status }, [h('span', { class: 'camp-chip__dot', 'aria-hidden': 'true' }), t('status.' + status)]);
  }
  function skeleton(rows) {
    var w = h('div', { class: 'camp-skel', 'aria-hidden': 'true' });
    for (var i = 0; i < (rows || 3); i++) w.appendChild(h('div', { class: 'camp-skel__bar' }));
    return w;
  }
  function emptyState(titleKey, textKey, action, vars) {
    return h('div', { class: 'camp-empty' }, [h('h2', { class: 'camp-h2' }, t(titleKey)), h('p', {}, t(textKey, vars)), action || null]);
  }
  // Chip for things that are not a workflow status: image kind, sample, stock, connection.
  function pill(text, mod) {
    return h('span', { class: 'camp-chip camp-chip--' + mod }, [h('span', { class: 'camp-chip__dot', 'aria-hidden': 'true' }), text]);
  }
  // Small line icons (inline SVG, hidden from screen readers; the button carries the words): clock, bin.
  var LINE_ICONS = {
    time: ['M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17z', 'M12 7.5V12l3 2'],
    bin: ['M4 7h16', 'M9.5 7V4.5h5V7', 'M6.5 7l.9 12.5h9.2L17.5 7', 'M10 10.5v6M14 10.5v6']
  };
  function lineIcon(name, size) {
    var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
    [['viewBox', '0 0 24 24'], ['width', String(size || 16)], ['height', String(size || 16)], ['aria-hidden', 'true'], ['focusable', 'false']]
      .forEach(function (a) { svg.setAttribute(a[0], a[1]); });
    (LINE_ICONS[name] || []).forEach(function (d) {
      var p = document.createElementNS(ns, 'path');
      [['d', d], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.8'], ['stroke-linejoin', 'round'], ['stroke-linecap', 'round']]
        .forEach(function (a) { p.setAttribute(a[0], a[1]); });
      svg.appendChild(p);
    });
    return svg;
  }
  // Placeholder for a later round: looks like a normal button (ghost, or danger outline for
  // deletes), stays focusable (aria-disabled) and carries a "Coming soon" chip. A click only
  // says so; nothing else happens. opts: { danger, small, describedBy }.
  function soonBtn(labelKey, opts) {
    opts = opts || {};
    return h('button', {
      type: 'button', 'aria-disabled': 'true', 'aria-describedby': opts.describedBy || null,
      class: 'camp-btn camp-soon ' + (opts.danger ? 'camp-btn--danger-ghost' : 'camp-btn--ghost') + (opts.small ? ' camp-btn--small' : ''),
      onclick: function () { toast(t('soon.toast'), 'info'); }
    }, [t(labelKey), h('span', { class: 'camp-soon__chip' }, t('soon.chip'))]);
  }
  // Plain-language reason of a failed call: api.js errors may carry an i18n key.
  function errText(e) { return e && e.key ? t(e.key, e.vars) : (e && e.message) || ''; }
  function errorState(retry) {
    return h('div', { class: 'camp-empty', role: 'alert' }, [
      h('h2', { class: 'camp-h2' }, t('common.errorTitle')), h('p', {}, t('common.errorText')),
      h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: retry }, t('common.retry'))
    ]);
  }
  function pageHead(titleKey, tools) {
    return h('div', { class: 'camp-pagehead' }, [h('h1', { class: 'camp-h1', tabindex: '-1' }, t(titleKey)), h('div', { class: 'camp-pagehead__tools' }, tools)]);
  }
  function chips(keys, current, labelFn, onPick, aria) {
    return h('div', { class: 'camp-chips', role: 'group', 'aria-label': aria }, keys.map(function (k) {
      return h('button', { type: 'button', class: 'camp-filter', 'aria-pressed': String(k === current), onclick: function () { onPick(k); } }, labelFn(k));
    }));
  }
  function field(labelKey, control, hint, id) {
    return h('div', { class: 'camp-field' }, [
      h('label', { for: id, class: 'camp-label' }, t(labelKey)), control,
      hint ? h('p', { class: 'camp-hint', id: id + '-hint' }, hint) : null
    ]);
  }
  function select(id, opts, value, onchange) {
    var s = h('select', { id: id, class: 'camp-input', onchange: function () { onchange(s.value); } },
      opts.map(function (o) { return h('option', { value: o[0] }, o[1]); }));
    s.value = value;
    return s;
  }
  function kv(rows) {
    var dl = h('dl', { class: 'camp-kv' });
    rows.forEach(function (r) { dl.appendChild(h('dt', {}, r[0])); dl.appendChild(h('dd', {}, r[1])); });
    return dl;
  }
  // Radio buttons in a fieldset. options: [[value, label key, description key or null]].
  function radioGroup(name, legendKey, options, value, onPick) {
    return h('fieldset', { class: 'camp-fieldset' }, [h('legend', { class: 'camp-label' }, t(legendKey))].concat(options.map(function (o) {
      var id = name + '-' + o[0];
      var r = h('input', { type: 'radio', name: name, id: id, value: o[0], checked: o[0] === value });
      r.addEventListener('change', function () { onPick(o[0]); });
      return h('label', { class: 'camp-option', for: id }, [r, h('span', {}, [h('strong', {}, t(o[1])), o[2] ? h('span', { class: 'camp-sub' }, t(o[2])) : null])]);
    })));
  }

  // Highlights risky words and says why. Returns a node; call update(text).
  function riskBox() {
    var box = h('div', { class: 'camp-risk', 'aria-live': 'polite' });
    box.update = function (text) {
      var risks = api.findRisks(text), html = '', pos = 0, used = [];
      risks.forEach(function (r) {
        if (r.start < pos) return;
        html += esc(text.slice(pos, r.start)) + '<mark class="camp-mark">' + esc(text.slice(r.start, r.end)) + '</mark>';
        pos = r.end; used.push(r);
      });
      html += esc(text.slice(pos));
      box.innerHTML = '';
      box.dataset.count = String(used.length);
      if (!used.length) { box.appendChild(h('p', { class: 'camp-risk__ok' }, t('policy.ok'))); return; }
      box.appendChild(h('p', { class: 'camp-risk__title' }, t('policy.found', { n: used.length })));
      var txt = h('p', { class: 'camp-risk__text' }); txt.innerHTML = html;
      box.appendChild(txt);
      var ul = h('ul', { class: 'camp-risk__list' });
      used.forEach(function (r) { ul.appendChild(h('li', {}, [h('mark', { class: 'camp-mark' }, r.word), ' - ', r[AdsI18n.lang()] || r.en])); });
      box.appendChild(ul);
    };
    box.update('');
    return box;
  }

  /* Line chart: spend (solid) and messages (dashed), two axes, inline SVG. */
  function niceMax(v) {
    if (v <= 0) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
  }
  // The daily chart is drawn at the real size of its frame (owner feedback 261111-0004, 11 Nov 2026: it
  // filled only part of the card): the width follows the card, the height fills the card when it stands
  // beside a taller one (wide screens) and otherwise follows the CSS minimum. One drawing unit = one
  // pixel, so the labels keep their size; redrawn whenever the frame changes size.
  function lineChart(series) {
    var L = 52, R = 48, T = 14, B = 30, MIN_W = 300, MIN_H = 200;
    var maxS = niceMax(Math.max.apply(null, series.map(function (s) { return s.spend; })));
    var maxM = niceMax(Math.max.apply(null, series.map(function (s) { return s.messages; })));
    var wrap = h('div', { class: 'camp-chart', tabindex: '0', role: 'region', 'aria-label': t('dash.chartAria') });
    var drawn = '', shown = false;
    function draw(W, H) {
      var iw = W - L - R, ih = H - T - B;
      function x(i) { return L + (series.length > 1 ? i * iw / (series.length - 1) : iw / 2); }
      function y(v, m) { return T + ih - v / m * ih; }
      var g = '';
      for (var i = 0; i <= 4; i++) {
        var gy = T + ih - i * ih / 4;
        g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '" stroke="#ddd8cf"/>' +
          '<text x="' + (L - 6) + '" y="' + (gy + 4) + '" text-anchor="end" class="camp-chart__tick">' + Math.round(maxS * i / 4 * 10) / 10 + '</text>' +
          '<text x="' + (W - R + 6) + '" y="' + (gy + 4) + '" class="camp-chart__tick">' + Math.round(maxM * i / 4 * 10) / 10 + '</text>';
      }
      var pS = series.map(function (s, k) { return x(k).toFixed(1) + ',' + y(s.spend, maxS).toFixed(1); }).join(' ');
      var pM = series.map(function (s, k) { return x(k).toFixed(1) + ',' + y(s.messages, maxM).toFixed(1); }).join(' ');
      var xl = [0, Math.floor((series.length - 1) / 2), series.length - 1].map(function (k, n) {
        return '<text x="' + x(k) + '" y="' + (H - 8) + '" text-anchor="' + (n === 0 ? 'start' : n === 2 ? 'end' : 'middle') + '" class="camp-chart__tick">' + esc(fmtDate(series[k].date)) + '</text>';
      }).join('');
      var dots = series.length <= 31 ? series.map(function (s, k) {
        return '<circle cx="' + x(k).toFixed(1) + '" cy="' + y(s.spend, maxS).toFixed(1) + '" r="2.5" fill="#b8420a"><title>' + esc(fmtDate(s.date) + ': ' + money(s.spend) + ', ' + s.messages) + '</title></circle>';
      }).join('') : '';
      wrap.innerHTML = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(t('dash.chartAria')) + '">' + g + xl +
        '<polyline points="' + pM + '" fill="none" stroke="#0e4f6b" stroke-width="2.5" stroke-dasharray="6 4"/>' +
        '<polyline points="' + pS + '" fill="none" stroke="#b8420a" stroke-width="2.5"/>' + dots + '</svg>';
    }
    // Fit to the frame; a phone narrower than MIN_W scrolls sideways (the frame is focusable for keyboards).
    // The observer also reports while the new view is still being built off-page: wait for it; stop only
    // once the chart has been on the page and left it (the view was replaced).
    function fit() {
      if (!document.contains(wrap)) { if (shown && ro) ro.disconnect(); return; }
      shown = true;
      var W = Math.max(MIN_W, Math.floor(wrap.clientWidth)), H = Math.max(MIN_H, Math.floor(wrap.clientHeight));
      if (W + 'x' + H === drawn) return;
      drawn = W + 'x' + H;
      draw(W, H);
    }
    var ro = window.ResizeObserver ? new ResizeObserver(fit) : null;
    if (ro) {
      ro.observe(wrap);
      // First drawing right after the dashboard is on the page (the observer waits for the next painted
      // frame, which a background tab may not get); a view replaced meanwhile stops observing.
      setTimeout(function () { if (document.contains(wrap)) fit(); else ro.disconnect(); }, 0);
    } else { wrap.classList.add('camp-chart--static'); draw(640, 240); } // old browsers: the former fixed drawing, scaled
    var legend = h('p', { class: 'camp-chart__legend' }, [
      h('span', { class: 'camp-key camp-key--spend' }, t('dash.spendAxis')), h('span', { class: 'camp-key camp-key--msg' }, t('dash.msgAxis'))
    ]);
    var table = h('table', { class: 'camp-table' }, [
      h('thead', {}, h('tr', {}, [h('th', { scope: 'col' }, t('common.date')), h('th', { scope: 'col' }, t('col.spend')), h('th', { scope: 'col' }, t('col.messages'))])),
      h('tbody', {}, series.map(function (s) { return h('tr', {}, [h('td', {}, fmtDate(s.date)), h('td', {}, money(s.spend)), h('td', {}, num(s.messages))]); }))
    ]);
    return h('div', { class: 'camp-chartbox' }, [legend, wrap, h('details', { class: 'camp-details' }, [h('summary', {}, t('dash.viewTable')), h('div', { class: 'camp-tablewrap', tabindex: '0', role: 'region', 'aria-label': t('dash.viewTable') }, table)])]);
  }
  // Spend per campaign in the chosen period: thin horizontal bars, biggest first, the values as text
  // beside them (the bars only show the size). More than BARS_MAX campaigns: the rest is one "Other" row.
  // Same colour as the spend line of the daily chart. The campaigns table below is the table view.
  var BARS_MAX = 6;
  var DASH_CAMPAIGNS = 5; // owner, 17 Nov 2026: the Dashboard shows the 5 biggest campaigns (bars and table)
  function spendBars(rows) {
    var list = rows.filter(function (c) { return c.spend > 0; }).sort(function (a, b) { return b.spend - a.spend; });
    if (!list.length) return h('p', { class: 'camp-note' }, t('dash.noSpend'));
    if (list.length > BARS_MAX) {
      var rest = list.slice(BARS_MAX - 1), add = function (k) { return rest.reduce(function (n, c) { return n + (c[k] || 0); }, 0); };
      list = list.slice(0, BARS_MAX - 1).concat([{ name: t('dash.otherCampaigns', { n: rest.length }), spend: add('spend'), messages: add('messages'), other: true }]);
    }
    var max = Math.max.apply(null, list.map(function (c) { return c.spend; }));
    return h('ul', { class: 'camp-bars' }, list.map(function (c) {
      var cpm = c.messages ? c.spend / c.messages : null;
      var facts = t('dash.barFacts', { messages: num(c.messages || 0), cpm: cpm == null ? '-' : money(cpm) });
      return h('li', { class: 'camp-bars__row' + (c.other ? ' camp-bars__row--other' : ''), title: c.name + ' - ' + money(c.spend) + ' - ' + facts }, [
        h('span', { class: 'camp-bars__name' }, c.name),
        h('span', { class: 'camp-bars__value' }, money(c.spend)),
        h('span', { class: 'camp-bars__track', 'aria-hidden': 'true' }, h('span', { class: 'camp-bars__bar', style: 'width:' + Math.max(0.5, c.spend / max * 100).toFixed(1) + '%' })),
        h('span', { class: 'camp-bars__facts' }, facts)
      ]);
    }));
  }

  /* ---------------------------------------------------------------------
     4. Router and shell
     --------------------------------------------------------------------- */
  var NAV = [
    ['dashboard', 'nav.dashboard', false], ['campaigns', 'nav.campaigns', false], ['posts', 'nav.posts', false], ['messaging', 'msg.nav', false], ['approvals', 'ap.nav', false],
    ['images', 'nav.images', false], ['styles', 'sty.nav', false], ['brands', 'br.nav', false], ['products', 'nav.products', false], ['rotation', 'nav.rotation', true],
    ['settings', 'nav.settings', false], ['audit', 'nav.audit', false]
  ];
  function buildNav() {
    var ul = $('#camp-nav-list');
    ul.innerHTML = '';
    NAV.forEach(function (n) {
      var badge = n[0] === 'messaging' ? [h('span', { class: 'camp-count camp-navbadge', id: 'camp-nav-msg-badge', 'aria-hidden': 'true', hidden: true }),
        h('span', { class: 'visually-hidden', id: 'camp-nav-msg-sr' })] : null;
      ul.appendChild(h('li', {}, h('a', { href: '#/' + n[0], class: 'camp-nav__link', 'data-route': n[0] },
        [t(n[1]), n[2] ? h('span', { class: 'camp-nav__soon' }, t('common.soon')) : null].concat(badge || []))));
    });
    setMsgBadge(msgUnread);
  }
  // Unread conversations of the company in the top bar (owner, 15 Nov 2026): a badge on the menu item Messaging.
  // Refreshed on every page change, every minute, and by the Messaging page itself (every 15 seconds there).
  var msgUnread = 0, unreadTimer = null;
  function setMsgBadge(n) {
    msgUnread = n || 0;
    var b = document.getElementById('camp-nav-msg-badge'), sr = document.getElementById('camp-nav-msg-sr');
    if (!b) return;
    b.hidden = !msgUnread; b.textContent = msgUnread > 99 ? '99+' : String(msgUnread);
    if (sr) sr.textContent = msgUnread ? ', ' + t('msg.unreadConv', { n: msgUnread }) : '';
  }
  function refreshUnread() {
    if (!liveMode() || !ctx.business) { setMsgBadge(0); return; }
    var b = ctx.business;
    api.unreadCount(b).then(function (n) { if (ctx.business === b) setMsgBadge(n); }, function () { /* the badge keeps its number */ });
    if (!unreadTimer) unreadTimer = setInterval(function () { if (!document.hidden) refreshUnread(); }, 60000);
  }
  // Clients who open the TEST site (test.marketplenum.com since MKT-13, 13 Dec 2026; before: solvephantasma.com) are
  // asked to use the live site marketplenum.com (MKT-06, owner 20 Nov 2026): a slim note on top of every screen.
  // The platform owners and the admin do not see it.
  var siteNote = null;
  function bootSiteNote() {
    var testHost = location.hostname === 'test.marketplenum.com' || window.__adsTestHost === true;
    if (!testHost) return;
    Promise.all([client.rpc('ads_is_owner'), client.rpc('ads_is_platform_admin')]).then(function (r) {
      if (r[0].error || r[1].error || r[0].data === true || r[1].data === true) return;
      siteNote = h('div', { class: 'camp-sitenote', role: 'note' }, [h('span', {}, ''), h('a', { class: 'camp-sitenote__go', href: '#' }, '')]);
      placeSiteNote();
    }, function () { /* no note when the check fails */ });
  }
  function placeSiteNote() {
    if (!siteNote || !main) return;
    siteNote.firstChild.textContent = t('site.testNote');
    siteNote.lastChild.textContent = t('site.testNote.go');
    siteNote.lastChild.href = 'https://marketplenum.com/campaigns/' + location.hash;
    main.insertBefore(siteNote, main.firstChild);
  }
  function render(node, titleKey) {
    main.innerHTML = '';
    main.appendChild(node);
    placeSiteNote();
    document.title = t(titleKey) + ' - ' + t('app.name');
    if (firstRender === 'focus') { var hd = $('.camp-h1', main); if (hd) hd.focus({ preventScroll: true }); }
    firstRender = false;
  }
  function route() {
    viewTok++; clearTimeout(viewTimer);
    closeDrawer(true);
    var parts = location.hash.replace(/^#\/?/, '').split('/');
    var name = parts[0] || 'dashboard';
    [].forEach.call(document.querySelectorAll('.camp-nav__link'), function (a) {
      if (a.dataset.route === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    var tok = viewTok;
    main.scrollTop = 0; window.scrollTo(0, 0);
    if (hasCompany()) refreshUnread();
    // No company yet (D-49): the Library and Settings work; the other pages offer "Create a company".
    var navItem = NAV.filter(function (n) { return n[0] === name; })[0];
    if (!hasCompany() && name !== 'images' && name !== 'settings') return viewNoCompany(navItem ? navItem[1] : 'nav.dashboard');
    if (name === 'campaigns' && parts[1] === 'new') return viewWizard(tok);
    if (name === 'campaigns') return viewCampaigns(tok);
    if (name === 'posts' && parts[1]) return viewComposer(tok, parts[1]);
    if (name === 'posts') return viewPosts(tok);
    if (name === 'images') return viewImages(tok);
    if (name === 'styles') return viewStyles(tok);
    if (name === 'products') return viewProducts(tok);
    if (name === 'settings') return viewSettings(tok);
    if (name === 'audit') return viewAudit(tok);
    if (name === 'approvals') return viewApprovals(tok);
    if (name === 'messaging') return viewMessaging(tok);
    if (name === 'brands') return viewBrands(tok);
    var soon = NAV.filter(function (n) { return n[0] === name && n[2]; })[0];
    if (soon) {
      return render(h('div', {}, [pageHead(soon[1]), emptyState('soon.title', 'soon.text', h('a', { class: 'camp-btn camp-btn--primary', href: '#/dashboard' }, t('nav.dashboard')))]), soon[1]);
    }
    viewDashboard(tok);
  }
  function go(hash) { firstRender = 'focus'; if (location.hash === hash) route(); else location.hash = hash; }
  function refresh() { route(); } // re-render current view (language / business change)

  /* ---------------------------------------------------------------------
     5. Dashboard
     --------------------------------------------------------------------- */
  function viewDashboard(tok) {
    var body = h('div', {}, skeleton(5));
    // "Sample numbers" (owner, 1 Dec 2026) until the real Meta numbers are connected; hover or focus explains it.
    // It sits in the chart card's title row: on the filter line it pushed the line onto two rows at 1535 px.
    var sampleTag = h('span', { class: 'camp-tipwrap camp-dashsample', hidden: true }, [
      h('span', { class: 'camp-chip camp-chip--sample', tabindex: '0', 'aria-describedby': 'camp-dash-sample-tip' }, t('dash.sample')),
      h('span', { class: 'camp-tip', id: 'camp-dash-sample-tip', role: 'tooltip' }, t('dash.sample.tip'))]);
    var tools = [
      h('div', { class: 'camp-chips', role: 'group', 'aria-label': t('dash.range') }, [7, 30, 90].map(function (d) {
        return h('button', { type: 'button', class: 'camp-filter', 'aria-pressed': String(d === dashRange), onclick: function () { dashRange = d; refresh(); } }, t('dash.days', { n: d }));
      })),
      h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { toast(t('dash.refreshed')); refresh(); } }, t('common.refresh'))
    ];
    if (liveMode()) tools.push(h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function (e) { testMetaConnection(e.currentTarget); } }, t('health.btn')));
    // No visible title and no notes (owner, 16 + 17 Nov 2026): the five numbers sit on the filter line; the title stays
    // for screen readers. At most 5 numbers, 5 campaigns in the bars and the table.
    var kpiBox = h('ul', { class: 'camp-kpis', 'aria-label': t('nav.dashboard') });
    render(h('div', {}, [h('h1', { class: 'camp-h1 visually-hidden', tabindex: '-1' }, t('nav.dashboard')),
      h('div', { class: 'camp-dashhead' }, [kpiBox, h('div', { class: 'camp-pagehead__tools' }, tools)]), body]), 'nav.dashboard');
    api.getDashboard({ range: dashRange, business: ctx.business, account: ctx.account }).then(function (d) {
      if (stale(tok)) return;
      body.innerHTML = '';
      sampleTag.hidden = !d.sample;
      var k = d.kpis;
      var cards = [['col.spend', money(k.spend)], ['dash.reach', num(k.reach)], ['col.messages', num(k.messages)], ['col.cpm', money(k.costPerMessage)], ['dash.active', num(k.activeCampaigns)]];
      kpiBox.innerHTML = '';
      append(kpiBox, cards.map(function (c) {
        return h('li', { class: 'camp-kpi' }, [h('span', { class: 'camp-kpi__label' }, t(c[0])), h('span', { class: 'camp-kpi__value' }, c[1])]);
      }));
      var top = d.campaigns.slice().sort(function (a, b) { return (b.spend || 0) - (a.spend || 0); }).slice(0, DASH_CAMPAIGNS);
      // The daily chart and, beside it, where the money went (one row on wide screens, stacked below 1400px).
      body.appendChild(h('div', { class: 'camp-dashrow' }, [
        h('section', { class: 'camp-card camp-card--fill', 'aria-labelledby': 'camp-d-chart' }, [h('div', { class: 'camp-cardtop' }, [h('h2', { class: 'camp-h2', id: 'camp-d-chart' }, t('dash.chartTitle')), sampleTag]), lineChart(d.series)]),
        h('section', { class: 'camp-card', 'aria-labelledby': 'camp-d-bars' }, [h('h2', { class: 'camp-h2', id: 'camp-d-bars' }, t('dash.byCampaign')),
          h('p', { class: 'camp-chart__legend' }, t('dash.byCampaignNote', { n: dashRange })), spendBars(top)])
      ]));
      var tbody = h('tbody', {}, top.map(function (c) {
        var cpm = c.messages ? c.spend / c.messages : null;
        return h('tr', {}, [
          h('td', { 'data-label': t('col.name') }, h('a', { href: '#/campaigns', class: 'camp-link' }, c.name)),
          h('td', { 'data-label': t('col.status') }, chip(c.status)),
          h('td', { 'data-label': t('col.spend') }, money(c.spend)), h('td', { 'data-label': t('col.messages') }, num(c.messages)), h('td', { 'data-label': t('col.cpm') }, money(cpm))
        ]);
      }));
      var tbl = h('table', { class: 'camp-table camp-table--stack' }, [
        h('thead', {}, h('tr', {}, ['col.name', 'col.status', 'col.spend', 'col.messages', 'col.cpm'].map(function (c) { return h('th', { scope: 'col' }, t(c)); }))), tbody]);
      body.appendChild(h('section', { class: 'camp-card', 'aria-labelledby': 'camp-d-camps' }, [
        h('h2', { class: 'camp-h2', id: 'camp-d-camps' }, t('dash.campaigns')),
        d.campaigns.length ? h('div', { class: 'camp-tablewrap', tabindex: '0', role: 'region', 'aria-label': t('dash.campaigns') }, tbl) : h('p', {}, t('dash.noCampaigns'))
      ]));
      body.appendChild(h('section', { class: 'camp-card', 'aria-labelledby': 'camp-d-alerts' }, [
        h('h2', { class: 'camp-h2', id: 'camp-d-alerts' }, t('dash.alerts')),
        d.alerts.length ? h('ul', { class: 'camp-alerts' }, d.alerts.map(function (a) {
          return h('li', { class: 'camp-alert camp-alert--' + a.level }, [h('strong', {}, t('alert.' + a.level) + ': '), a[AdsI18n.lang()] || a.en]);
        })) : h('p', {}, t('dash.noAlerts'))
      ]));
    }).catch(function () { if (!stale(tok)) { body.innerHTML = ''; body.appendChild(errorState(refresh)); } });
  }

  /* ---------------------------------------------------------------------
     6. Campaigns: list, row actions, switch-on (with Edit details), results
     --------------------------------------------------------------------- */
  var CAMP_STATUSES = ['draft', 'paused', 'in_review', 'active', 'rejected', 'ended'];
  var RUN_PICS = 4, RUN_CAP = 80; // switch-on window: pictures shown before "+N", characters of the post caption

  function viewCampaigns(tok) {
    var body = h('div', {}, skeleton(4));
    var search = h('input', { type: 'search', id: 'camp-c-q', class: 'camp-input', value: campQuery, placeholder: t('camp.search'), 'aria-label': t('camp.search') });
    var acct = select('camp-c-acct', [['all', t('common.allAccounts')]].concat(accounts(ctx.business).map(function (a) { return [a.id, a.name]; })), campAccount, function (v) { campAccount = v; load(); });
    acct.setAttribute('aria-label', t('top.account'));
    var chipsBox = h('div', {});
    function drawChips() {
      chipsBox.innerHTML = '';
      chipsBox.appendChild(chips(['all'].concat(CAMP_STATUSES), campFilter, function (k) { return k === 'all' ? t('common.all') : t('status.' + k); }, function (k) { campFilter = k; drawChips(); load(); }, t('camp.statusFilter')));
    }
    drawChips();
    search.addEventListener('input', function () { campQuery = search.value; load(); });
    render(h('div', {}, [
      pageHead('nav.campaigns', [h('a', { class: 'camp-btn camp-btn--primary', href: '#/campaigns/new', onclick: function () { wizard = null; } }, t('camp.new'))]),
      h('div', { class: 'camp-filters' }, [chipsBox, h('div', { class: 'camp-filters__row' }, [acct, search])]), body]), 'nav.campaigns');

    function load() {
      api.listCampaigns({ business: ctx.business, account: campAccount, status: campFilter, q: campQuery }).then(function (rows) {
        if (stale(tok)) return;
        body.innerHTML = '';
        if (!rows.length) { body.appendChild(emptyState('camp.emptyTitle', 'camp.emptyText')); return; }
        var tbl = h('table', { class: 'camp-table camp-table--stack' }, [
          h('thead', {}, h('tr', {}, ['col.name', 'col.status', 'col.budget', 'col.spend', 'col.messages', 'col.cpm', 'col.actions'].map(function (c) { return h('th', { scope: 'col' }, t(c)); }))),
          h('tbody', {}, rows.map(row))]);
        body.appendChild(h('div', { class: 'camp-tablewrap', tabindex: '0', role: 'region', 'aria-label': t('nav.campaigns') }, tbl));
        // The mock "Meta review" finishes after 15 s: poll while any row is in review.
        clearTimeout(viewTimer);
        if (rows.some(function (r) { return r.status === 'in_review'; })) viewTimer = setTimeout(function () { if (!stale(tok)) load(); }, 4000);
      }).catch(function () { if (!stale(tok)) { body.innerHTML = ''; body.appendChild(errorState(load)); } });
    }
    function act(label, fn, kind) { return h('button', { type: 'button', class: 'camp-btn camp-btn--small ' + (kind || 'camp-btn--ghost'), onclick: fn }, label); }
    function row(c) {
      var cpm = c.messages ? c.spend / c.messages : null, a = [];
      if (c.status === 'active') a.push(act(t('act.pause'), function () { move(c, 'paused'); }));
      if (c.status === 'draft') a.push(act(t('act.toPaused'), function () { move(c, 'paused'); }));
      if (c.status === 'rejected') a.push(act(t('act.toPaused'), function () { move(c, 'paused'); }));
      if (c.status === 'paused') a.push(act(t('act.switchOn'), function () { switchOn(c); }, 'camp-btn--primary'));
      if (c.status === 'paused' || c.status === 'active') a.push(act(t('act.end'), function () { endIt(c); }));
      a.push(act(t('act.duplicate'), function () { api.duplicateCampaign(c.id).then(function () { toast(t('toast.duplicated')); load(); }).catch(fail); }));
      a.push(act(t('act.results'), function () { showResults(c); }));
      return h('tr', {}, [
        h('td', { 'data-label': t('col.name') }, [h('strong', {}, c.name), h('span', { class: 'camp-sub' }, accountName(c.accountId) + ' - ' + t('goal.' + c.goal)),
          c.status === 'rejected' && c.rejectReason ? h('span', { class: 'camp-sub camp-sub--act' }, c.rejectReason) : null]),
        h('td', { 'data-label': t('col.status') }, chip(c.status)),
        h('td', { 'data-label': t('col.budget') }, [money(c.dailyBudget) + t('common.perDay'), h('span', { class: 'camp-sub' }, t('camp.totalShort', { total: money(api.total(c)), days: c.days }))]),
        h('td', { 'data-label': t('col.spend') }, money(c.spend)), h('td', { 'data-label': t('col.messages') }, num(c.messages)), h('td', { 'data-label': t('col.cpm') }, money(cpm)),
        h('td', { 'data-label': t('col.actions'), class: 'camp-actions' }, a)
      ]);
    }
    function fail(e) { toast(t('toast.failed') + ' ' + (e && e.message ? e.message : ''), 'act'); load(); }
    function move(c, to) { api.moveCampaign(c.id, to).then(function () { toast(t('toast.campaign.' + to, { name: c.name })); load(); }).catch(fail); }
    function endIt(c) {
      confirmDialog({ title: t('end.title'), message: t('end.text', { name: c.name }), confirmLabel: t('act.end'), danger: true }).then(function (ok) { if (ok) move(c, 'ended'); });
    }
    // Switch-on window (paused campaigns). Since 7 Nov 2026 (ADS-19, docs/specs/ads-campaign-edit-2026-11-07.md):
    // Edit details turns name, daily budget, days and start date into fields (ad account and goal stay).
    // Cancel goes back to the saved values, Save changes keeps them (api.updateCampaign checks again and
    // logs campaign.edit), Switch on saves first. The amount to type and the button always use the
    // current total. Below the details, read-only: the post, its products and the pictures it runs.
    function switchOn(c) {
      var L = settings.limits, maxName = api.campaignRules.maxName, risks = api.findRisks(c.caption);
      var editing = false, busy = false, changed = false, draft = null, errs = {}, f = {}, btns = {}, closeDlg = null;
      var input = h('input', { type: 'text', inputmode: 'decimal', id: 'camp-confirm-amt', class: 'camp-input', autocomplete: 'off', 'aria-describedby': 'camp-confirm-hint' });
      var typeLabel = h('label', { for: 'camp-confirm-amt', class: 'camp-label' }), typeHint = h('p', { class: 'camp-hint', id: 'camp-confirm-hint' });
      var editBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', onclick: startEdit }, t('ced.edit'));
      var detailBox = h('div', {}), saveStatus = h('p', { class: 'camp-hint camp-hint--warn camp-status', role: 'alert' });
      var runsBox = h('div', {}, [h('p', { class: 'visually-hidden' }, t('ced.loading')), skeleton(2)]);
      var body = h('div', {}, [
        h('p', { class: 'camp-warn' }, t('on.warn')),
        h('section', { class: 'camp-ced', 'aria-labelledby': 'camp-ced-h' }, [
          h('div', { class: 'camp-ced__head' }, [h('h3', { class: 'camp-h3', id: 'camp-ced-h' }, t('ced.details')), editBtn]), detailBox, saveStatus]),
        h('section', { class: 'camp-ced', 'aria-labelledby': 'camp-runs-h' }, [h('h3', { class: 'camp-h3', id: 'camp-runs-h' }, t('ced.runs')), runsBox]),
        risks.length ? h('p', { class: 'camp-warn' }, t('on.risk', { words: risks.map(function (r) { return r.word; }).join(', ') })) : null,
        typeLabel, input, typeHint
      ]);
      drawDetails();
      openDialog({
        title: t('on.title'), body: body, noCancel: true,
        actions: [{ label: t('common.cancel'), value: 'cancel', kind: 'ghost' }, { label: t('ced.save'), value: 'save', kind: 'ghost' },
          { label: t('on.confirm', { total: money(api.total(c)) }), value: 'on', disabled: true }],
        onOpen: function (dlg, b, close) {
          btns = b; closeDlg = close; btns.save.hidden = true;
          input.addEventListener('input', sync);
          sync(); input.focus(); loadRuns();
        },
        onAction: function (v) {
          if (busy) return false;
          if (v === 'cancel') { if (!editing) return true; stopEdit(); return false; } // while editing: back to the saved values
          if (v === 'on') return editing ? saveDraft() : true;                          // switching on saves first
          var was = dirty();
          return saveDraft().then(function (ok) { if (ok) { toast(t(was ? 'ced.saved' : 'ced.noChange')); stopEdit(); } return false; });
        }
      }).then(function (v) {
        if (v === 'on') move(c, 'in_review');
        else if (changed) load(); // saved edits show in the list
      });

      function vals() { return editing ? draft : c; } // the values the window shows now
      function curTotal() { var v = vals(); return isFinite(v.dailyBudget) && isFinite(v.days) ? api.total(v) : 0; }
      function hasErrs() { return Object.keys(errs).length > 0; }
      function dirty() {
        return !!draft && (draft.name.trim() !== c.name || draft.dailyBudget !== c.dailyBudget || draft.days !== c.days || draft.startDate !== c.startDate);
      }
      // Inline checks while typing; api.updateCampaign checks the same again. A start date that is not
      // changed may be in the past (the campaign ran before it was paused).
      function check(d) {
        var e = {}, nm = d.name.trim();
        if (!nm) e.name = t('err.name');
        else if (nm.length > maxName) e.name = t('ced.err.nameLong', { max: maxName });
        if (!(d.dailyBudget >= L.minDailyBudget && d.dailyBudget <= L.maxDailyBudget)) e.daily = t('ced.err.daily', { min: money(L.minDailyBudget), max: money(L.maxDailyBudget) });
        if (!(d.days >= 1 && d.days <= L.maxDays && d.days % 1 === 0)) e.days = t('ced.err.days', { max: L.maxDays });
        if (!e.daily && !e.days && L.maxTotalBudget != null && api.total(d) > L.maxTotalBudget + 1e-9) e.total = t('err.total', { total: money(L.maxTotalBudget) });
        if (d.startDate !== c.startDate && !(d.startDate && d.startDate >= dayKey(new Date()))) e.start = t('ced.err.start');
        return e;
      }
      // Live regions announce a change once: text is only replaced when it differs.
      function setText(el, s) { s = s || ''; if (el.textContent !== s) el.textContent = s; }
      // Brings the window up to date: errors, total, the amount to type and the buttons.
      function sync() {
        var tot = curTotal();
        errs = editing ? check(draft) : {};
        if (editing) {
          [['name', f.name], ['daily', f.daily], ['days', f.days], ['start', f.start]].forEach(function (x) {
            setText(f[x[0] + 'Err'], errs[x[0]]);
            if (errs[x[0]]) x[1].setAttribute('aria-invalid', 'true'); else x[1].removeAttribute('aria-invalid');
          });
          setText(f.totalErr, errs.total);
          setText(f.total, money(tot));
        }
        setText(typeLabel, t('on.type', { amount: String(tot) }));
        setText(typeHint, t('on.hint', { amount: String(tot) }));
        if (!btns.on) return;
        setText(btns.on, t('on.confirm', { total: money(tot) }));
        btns.save.disabled = busy || hasErrs();
        btns.on.disabled = busy || hasErrs() || parseFloat(input.value.replace(',', '.')) !== tot;
      }
      // View: the summary rows. Editing: name, daily budget, days and start date as fields; the ad account stays text.
      function drawDetails() {
        detailBox.innerHTML = ''; f = {};
        editBtn.hidden = editing;
        if (btns.save) btns.save.hidden = !editing;
        if (!editing) {
          detailBox.appendChild(kv([[t('wiz.name'), c.name], [t('wiz.account'), accountName(c.accountId)], [t('wiz.daily'), money(c.dailyBudget)],
            [t('wiz.days'), String(c.days)], [t('wiz.start'), fmtDate(c.startDate, true)], [t('wiz.total'), h('strong', {}, money(api.total(c)))]]));
          return;
        }
        f.name = h('input', { type: 'text', id: 'camp-ced-name', class: 'camp-input', value: draft.name, maxlength: String(maxName), autocomplete: 'off', 'aria-describedby': 'camp-ced-name-err' });
        f.daily = h('input', { type: 'number', id: 'camp-ced-daily', class: 'camp-input', value: String(draft.dailyBudget), min: String(L.minDailyBudget), max: String(L.maxDailyBudget),
          step: liveMode() ? '0.01' : '0.5', inputmode: 'decimal', 'aria-describedby': 'camp-ced-limits camp-ced-daily-err camp-ced-total-err' });
        f.days = h('input', { type: 'number', id: 'camp-ced-days', class: 'camp-input', value: String(draft.days), min: '1', max: String(L.maxDays), step: '1', inputmode: 'numeric',
          'aria-describedby': 'camp-ced-limits camp-ced-days-err camp-ced-total-err' });
        f.start = h('input', { type: 'date', id: 'camp-ced-start', class: 'camp-input', value: draft.startDate, min: dayKey(new Date()), 'aria-describedby': 'camp-ced-start-hint camp-ced-start-err' });
        ['name', 'daily', 'days', 'start', 'total'].forEach(function (k) { f[k + 'Err'] = h('p', { class: 'camp-hint camp-hint--warn camp-status', id: 'camp-ced-' + k + '-err', 'aria-live': 'polite' }); });
        f.total = h('strong', {}, money(curTotal()));
        f.name.addEventListener('input', function () { draft.name = f.name.value; sync(); });
        f.daily.addEventListener('input', function () { draft.dailyBudget = parseFloat(f.daily.value); sync(); });
        f.days.addEventListener('input', function () { draft.days = parseFloat(f.days.value); sync(); });
        f.start.addEventListener('input', function () { draft.startDate = f.start.value; sync(); });
        function withErr(el, err) { el.appendChild(err); return el; }
        append(detailBox, [
          withErr(field('wiz.name', f.name, null, 'camp-ced-name'), f.nameErr),
          kv([[t('wiz.account'), accountName(c.accountId)]]),
          h('p', { class: 'camp-note', id: 'camp-ced-limits' }, L.maxTotalBudget != null
            ? t('wiz.limitsLive', { max: money(L.maxDailyBudget), total: money(L.maxTotalBudget), days: L.maxDays })
            : t('wiz.limits', { min: money(L.minDailyBudget), max: money(L.maxDailyBudget), days: L.maxDays })),
          h('div', { class: 'camp-row' }, [withErr(field('wiz.daily', f.daily, null, 'camp-ced-daily'), f.dailyErr), withErr(field('wiz.days', f.days, null, 'camp-ced-days'), f.daysErr)]),
          withErr(field('wiz.start', f.start, t('ced.startHint'), 'camp-ced-start'), f.startErr),
          h('p', { class: 'camp-total', 'aria-live': 'polite', 'aria-atomic': 'true' }, [t('wiz.total') + ': ', f.total]), f.totalErr
        ]);
      }
      function startEdit() {
        if (busy) return;
        editing = true;
        draft = { name: c.name, dailyBudget: c.dailyBudget, days: c.days, startDate: c.startDate };
        saveStatus.textContent = '';
        drawDetails(); sync();
        f.name.focus();
      }
      // Leaves editing (Cancel or a save): the saved values show again.
      function stopEdit() {
        editing = false; draft = null;
        drawDetails(); sync();
        editBtn.focus();
      }
      // Saves the edited values. Resolves true when they are kept (also when nothing changed), else false.
      function saveDraft() {
        sync();
        if (hasErrs()) return Promise.resolve(false);
        if (!dirty()) return Promise.resolve(true);
        busy = true; saveStatus.textContent = ''; sync();
        return api.updateCampaign(c.id, { name: draft.name, dailyBudget: draft.dailyBudget, days: draft.days, startDate: draft.startDate }).then(function (r) {
          c.name = r.name; c.dailyBudget = r.dailyBudget; c.days = r.days; c.startDate = r.startDate;
          busy = false; changed = true;
          return true;
        }, function (e) {
          busy = false; saveStatus.textContent = t('toast.failed') + ' ' + errText(e); sync();
          return false;
        });
      }
      // What this campaign runs (read-only): its post (caption, status, a way to open it), the post's
      // products (photo, name, price, stock) and the campaign's own pictures.
      function loadRuns() {
        Promise.all([c.postId ? api.getPost(c.postId).catch(function () { return false; }) : null, api.listProducts(c.business), api.listImages(c.business)])
          .then(function (r) { cacheImages(r[2]); drawRuns(r[0], r[1]); }, function () {
            runsBox.innerHTML = '';
            runsBox.appendChild(h('p', { class: 'camp-note' }, t('ced.loadFail')));
          });
      }
      function drawRuns(post, products) {
        var byId = {}, ids = c.imageIds || [], more = ids.length - RUN_PICS, dl = h('dl', { class: 'camp-runs' });
        products.forEach(function (p) { byId[p.id] = p; });
        dl.appendChild(h('dt', {}, t('ced.post')));
        if (!post) dl.appendChild(h('dd', {}, t(post === false ? 'ced.postGone' : 'ced.noPost')));
        else {
          var pids = post.productIds || [];
          append(dl, [
            h('dd', { class: 'camp-runs__post' }, [
              h('span', { class: 'camp-runs__cap' }, clip(post.caption || t('posts.noCaption'), RUN_CAP)),
              chip(post.status),
              h('a', { class: 'camp-btn camp-btn--ghost camp-btn--small', href: '#/posts/' + post.id, onclick: function (e) {
                if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; // a new tab or window: this window stays
                e.preventDefault(); closeDlg(null); go('#/posts/' + post.id);
              } }, t('ced.openPost'))
            ]),
            h('dt', {}, t('ced.prods')),
            h('dd', {}, pids.length ? h('ul', { class: 'camp-runs__prods' }, pids.map(function (pid) { return prodRow(byId[pid]); })) : t('ced.noProds'))
          ]);
        }
        append(dl, [h('dt', {}, t('ced.pics')), h('dd', {}, ids.length ? h('div', { class: 'camp-imgrow' }, ids.slice(0, RUN_PICS).map(function (x) { return imageEl(x, 'camp-thumb camp-runs__thumb'); })
          .concat(more > 0 ? h('span', { class: 'camp-runs__more' }, ['+' + more, h('span', { class: 'visually-hidden' }, ' ' + t('pp.img.more'))]) : [])) : t('ced.noPics'))]);
        runsBox.innerHTML = '';
        runsBox.appendChild(dl);
      }
      // First n characters and "…" (an emoji is not cut in half).
      function clip(s, n) {
        if (s.length <= n) return s;
        var cut = n - 1, code = s.charCodeAt(cut - 1);
        if (code >= 0xD800 && code <= 0xDBFF) cut--;
        return s.slice(0, cut).trim() + '…';
      }
      // One product of the post: photo if any, name (display name first), price in lari, stock.
      function prodRow(p) {
        if (!p) return h('li', { class: 'camp-runs__prod' }, [h('span', { class: 'camp-runs__img', 'aria-hidden': 'true' }), h('span', { class: 'camp-runs__name' }, t('pp.unknown'))]);
        var ph = photoOf(p), meta = [];
        if (p.price != null) meta.push(gel(p.price));
        if (p.quantity === 0) meta.push(pill(t('stock.out'), 'out'));
        else if (p.quantity != null) meta.push(t('pp.qty', { n: qty(p.quantity) }));
        return h('li', { class: 'camp-runs__prod' }, [
          ph ? h('img', { class: 'camp-runs__img', src: imageUri(ph), alt: '', loading: 'lazy' }) : h('span', { class: 'camp-runs__img', 'aria-hidden': 'true' }),
          h('span', { class: 'camp-runs__text' }, [h('span', { class: 'camp-runs__name' }, prodName(p)),
            meta.length ? h('span', { class: 'camp-runs__meta' }, meta.reduce(function (a, m, k) { return a.concat(k ? [' · ', m] : [m]); }, [])) : null])
        ]);
      }
    }
    function showResults(c) {
      var body = h('div', {}, skeleton(3));
      openDialog({ title: t('res.title', { name: c.name }), body: body, wide: true, noCancel: true, actions: [{ label: t('common.close'), value: 'x' }] });
      api.getResults(c.id).then(function (r) {
        body.innerHTML = '';
        body.appendChild(h('p', { class: 'camp-note' }, t('res.note')));
        body.appendChild(h('ul', { class: 'camp-kpis camp-kpis--small' }, [['col.spend', money(r.totals.spend)], ['dash.reach', num(r.totals.reach)], ['col.messages', num(r.totals.messages)], ['col.cpm', money(r.totals.costPerMessage)]].map(function (k) {
          return h('li', { class: 'camp-kpi' }, [h('span', { class: 'camp-kpi__label' }, t(k[0])), h('span', { class: 'camp-kpi__value' }, k[1])]);
        })));
        if (r.totals.spend === 0) body.appendChild(h('p', {}, t('res.none')));
        else body.appendChild(lineChart(r.series));
      }).catch(function () { body.innerHTML = ''; body.appendChild(h('p', { role: 'alert' }, t('common.errorText'))); });
    }
    load();
  }

  /* ---------------------------------------------------------------------
     7. Campaign wizard (5 steps)
     --------------------------------------------------------------------- */
  function newWizard(prefill) {
    var accs = accounts(ctx.business);
    var w = {
      step: 1, name: '', goal: 'messages', accountId: ctx.account !== 'all' ? ctx.account : (accs[0] ? accs[0].id : ''),
      location: 'tbilisi', ageMin: 25, ageMax: 55, gender: 'all', dailyBudget: 2, days: 5, startDate: dayKey(new Date()),
      postId: '', imageIds: [], caption: '', business: ctx.business, postObjectId: '', requestId: ''
    };
    if (liveMode() && settings.limits.maxDailyBudget < w.dailyBudget) w.dailyBudget = settings.limits.maxDailyBudget;
    Object.keys(prefill || {}).forEach(function (k) { w[k] = prefill[k]; });
    return w;
  }
  function viewWizard(tok) {
    // A company made in the tool has no ad account yet (connections per company come with ADS-39).
    if (!accounts(ctx.business).length) {
      return render(h('div', {}, [pageHead('wiz.title'), emptyState('co.noAccount.title', 'co.noAccount.text',
        h('a', { class: 'camp-btn camp-btn--primary', href: '#/settings' }, t('nav.settings')), { name: bizName(ctx.business) })]), 'wiz.title');
    }
    if (!wizard || wizard.business !== ctx.business) wizard = newWizard();
    var w = wizard, L = settings.limits, live = liveMode();
    var body = h('div', {}, skeleton(4));
    Promise.all([api.listPosts({ business: ctx.business }), api.listImages(ctx.business)]).then(function (res) {
      if (stale(tok)) return;
      draw(res[0], cacheImages(res[1]));
    }).catch(function () { if (!stale(tok)) { body.innerHTML = ''; body.appendChild(errorState(refresh)); } });
    render(h('div', {}, [pageHead('wiz.title', [h('a', { class: 'camp-btn camp-btn--ghost', href: '#/campaigns', onclick: function () { wizard = null; } }, t('common.cancel'))]), h('p', { class: 'camp-note' }, currencyNote()), body]), 'wiz.title');

    function draw(posts, images) {
      body.innerHTML = '';
      var steps = ['wiz.s1', 'wiz.s2', 'wiz.s3', 'wiz.s4', 'wiz.s5'];
      body.appendChild(h('ol', { class: 'camp-steps', 'aria-label': t('wiz.steps') }, steps.map(function (s, i) {
        return h('li', { class: 'camp-steps__item' + (i + 1 === w.step ? ' is-current' : i + 1 < w.step ? ' is-done' : ''), 'aria-current': i + 1 === w.step ? 'step' : null },
          [h('span', { class: 'camp-steps__n' }, String(i + 1)), h('span', { class: 'camp-steps__label' }, t(s))]);
      })));
      var errBox = h('div', { class: 'camp-errors', role: 'alert' });
      var panel = h('section', { class: 'camp-card', 'aria-labelledby': 'camp-w-h' }, h('h2', { class: 'camp-h2', id: 'camp-w-h', tabindex: '-1' }, t('wiz.s' + w.step)));
      var steppers = { 1: s1, 2: s2, 3: s3, 4: s4, 5: s5 };
      steppers[w.step](panel, errBox);
      body.appendChild(panel); body.appendChild(errBox);
      var nav = h('div', { class: 'camp-wiznav' }, [
        w.step > 1 ? h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { w.step--; draw(posts, images); focusHead(); } }, t('common.back')) : h('span'),
        w.step < 5 ? h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: next }, t('common.next'))
          : h('button', { type: 'button', class: 'camp-btn camp-btn--primary', id: 'camp-w-create', onclick: create }, t('wiz.create'))
      ]);
      body.appendChild(nav);

      function focusHead() { var e = $('#camp-w-h'); if (e) e.focus(); }
      function next() {
        var errs = validate(w.step);
        errBox.innerHTML = '';
        if (errs.length) {
          errBox.appendChild(h('ul', {}, errs.map(function (e) { return h('li', {}, t(e[1], e[2])); })));
          var f = document.getElementById(errs[0][0]); if (f) f.focus();
          return;
        }
        w.step++; draw(posts, images); focusHead();
      }
      function validate(step) {
        var e = [];
        if (step === 1) { if (!w.name.trim()) e.push(['camp-w-name', 'err.name']); if (!w.accountId) e.push(['camp-w-account', 'err.account']); }
        if (step === 2) { if (!(w.ageMin >= 18 && w.ageMax <= 65 && w.ageMin <= w.ageMax)) e.push(['camp-w-agemin', 'err.age']); }
        if (step === 3) {
          if (!(w.dailyBudget >= L.minDailyBudget && w.dailyBudget <= L.maxDailyBudget)) e.push(['camp-w-daily', 'err.budget']);
          if (!(w.days >= 1 && w.days <= L.maxDays && w.days % 1 === 0)) e.push(['camp-w-days', 'err.days']);
          if (live && w.dailyBudget * w.days > L.maxTotalBudget + 1e-9) e.push(['camp-w-daily', 'err.total', { total: money(L.maxTotalBudget) }]);
        }
        if (step === 4 && live) { if (!/^\d+_\d+$/.test(w.postObjectId.trim())) e.push(['camp-w-posts', 'err.postObj']); }
        else if (step === 4) { if (!w.postId && !w.imageIds.length) e.push(['camp-w-post', 'err.creative']); if (!w.caption.trim()) e.push(['camp-w-caption', 'err.caption']); }
        return e;
      }
      // LIVE: the server validates, applies the caps and (while ADS_LIVE is off) only answers with a DRY RUN.
      function createLive(btn) {
        if (!w.requestId) w.requestId = api.newRequestId(); // kept, so a retry of the same form is idempotent
        api.createCampaignLive({
          requestId: w.requestId, business: w.business, name: w.name.trim(), goal: w.goal, dailyBudget: w.dailyBudget, days: w.days,
          postObjectId: w.postObjectId.trim(), ageMin: w.ageMin, ageMax: w.ageMax
        }).then(function (res) {
          btn.disabled = false;
          if (res && res.ok) {
            var done = showCreateResult(res);
            if (res.dry_run === false) done.then(function () { wizard = null; go('#/campaigns'); });
            return done;
          }
          return showSrvError(res && res.error);
        }).catch(function () { btn.disabled = false; showSrvError({ code: 'network' }); });
      }
      function create() {
        var btn = $('#camp-w-create'); btn.disabled = true;
        if (live) return createLive(btn);
        api.createCampaign({
          business: ctx.business, accountId: w.accountId, name: w.name.trim(), goal: w.goal, dailyBudget: w.dailyBudget, days: w.days, startDate: w.startDate,
          audience: { location: w.location, ageMin: w.ageMin, ageMax: w.ageMax, gender: w.gender }, caption: w.caption, postId: w.postId || null, imageIds: w.imageIds
        }).then(function () {
          wizard = null; toast(t('toast.created')); go('#/campaigns');
        }).catch(function (e) { btn.disabled = false; toast(t('toast.failed') + ' ' + e.message, 'act'); });
      }

      function numInput(id, key, min, max, step) {
        var i = h('input', { type: 'number', id: id, class: 'camp-input', value: String(w[key]), min: min, max: max, step: step || 1, inputmode: 'decimal' });
        i.addEventListener('input', function () { w[key] = parseFloat(i.value); updateTotal(); });
        return i;
      }
      function updateTotal() { var n = $('#camp-w-total'); if (n) n.textContent = money((w.dailyBudget || 0) * (w.days || 0)); }

      function s1(p) {
        var name = h('input', { type: 'text', id: 'camp-w-name', class: 'camp-input', value: w.name, maxlength: '80', autocomplete: 'off' });
        name.addEventListener('input', function () { w.name = name.value; });
        p.appendChild(field('wiz.name', name, null, 'camp-w-name'));
        p.appendChild(field('wiz.account', select('camp-w-account', accounts(ctx.business).map(function (a) { return [a.id, a.name]; }), w.accountId, function (v) { w.accountId = v; }), null, 'camp-w-account'));
        var fs = h('fieldset', { class: 'camp-fieldset' }, h('legend', { class: 'camp-label' }, t('wiz.goal')));
        ['messages', 'traffic', 'engagement'].forEach(function (g) {
          var r = h('input', { type: 'radio', name: 'camp-goal', id: 'camp-goal-' + g, value: g, checked: w.goal === g });
          r.addEventListener('change', function () { w.goal = g; });
          fs.appendChild(h('label', { class: 'camp-option', for: 'camp-goal-' + g }, [r, h('span', {}, [h('strong', {}, t('goal.' + g)), h('span', { class: 'camp-sub' }, t('goal.' + g + '.d'))])]));
        });
        p.appendChild(fs);
      }
      function s2(p) {
        p.appendChild(field('wiz.location', select('camp-w-loc', settings.locations.map(function (l) { return [l.id, l[AdsI18n.lang()]]; }), w.location, function (v) { w.location = v; }), null, 'camp-w-loc'));
        p.appendChild(h('div', { class: 'camp-row' }, [field('wiz.ageMin', numInput('camp-w-agemin', 'ageMin', 18, 65), null, 'camp-w-agemin'), field('wiz.ageMax', numInput('camp-w-agemax', 'ageMax', 18, 65), null, 'camp-w-agemax')]));
        var fs = h('fieldset', { class: 'camp-fieldset' }, h('legend', { class: 'camp-label' }, t('wiz.gender')));
        ['all', 'women', 'men'].forEach(function (g) {
          var r = h('input', { type: 'radio', name: 'camp-gender', id: 'camp-gender-' + g, value: g, checked: w.gender === g });
          r.addEventListener('change', function () { w.gender = g; });
          fs.appendChild(h('label', { class: 'camp-option camp-option--inline', for: 'camp-gender-' + g }, [r, h('span', {}, t('gender.' + g))]));
        });
        p.appendChild(fs);
      }
      function s3(p) {
        p.appendChild(h('p', { class: 'camp-note' }, live
          ? t('wiz.limitsLive', { max: money(L.maxDailyBudget), total: money(L.maxTotalBudget), days: L.maxDays })
          : t('wiz.limits', { min: money(L.minDailyBudget), max: money(L.maxDailyBudget), days: L.maxDays })));
        p.appendChild(h('div', { class: 'camp-row' }, [
          field('wiz.daily', numInput('camp-w-daily', 'dailyBudget', L.minDailyBudget, L.maxDailyBudget, live ? 0.01 : 0.5), t('wiz.dailyHint'), 'camp-w-daily'),
          field('wiz.days', numInput('camp-w-days', 'days', 1, L.maxDays), null, 'camp-w-days')]));
        var date = h('input', { type: 'date', id: 'camp-w-start', class: 'camp-input', value: w.startDate, min: dayKey(new Date()) });
        date.addEventListener('input', function () { if (date.value) w.startDate = date.value; });
        if (!live) p.appendChild(field('wiz.start', date, null, 'camp-w-start')); // live: the server starts it an hour after creation
        p.appendChild(h('p', { class: 'camp-total' }, [t('wiz.total') + ': ', h('strong', { id: 'camp-w-total' }, money(w.dailyBudget * w.days))]));
      }
      function s4(p) {
        if (live) {
          // The server builds the ad from an EXISTING Page post, so the post id is the creative.
          // Choose from the Page's published posts; the pasted-id input below stays as a fallback.
          // Both write the same value, w.postObjectId, so ads-create-campaign gets it as before.
          var po = h('input', { type: 'text', id: 'camp-w-postobj', class: 'camp-input', value: w.postObjectId, autocomplete: 'off', inputmode: 'numeric', 'aria-describedby': 'camp-w-postobj-hint' });
          var group = h('div', { class: 'camp-postlist', id: 'camp-w-posts', role: 'radiogroup', 'aria-labelledby': 'camp-w-posts-label', tabindex: '-1' });
          var status = h('div', { class: 'camp-postlist__status', 'aria-live': 'polite' });
          var more = h('details', { class: 'camp-postlist__paste' }, [h('summary', {}, t('wiz.posts.paste')), field('wiz.postObj', po, t('wiz.postObjHint'), 'camp-w-postobj')]);
          if (w.postObjectId) more.open = true;
          po.addEventListener('input', function () {
            w.postObjectId = po.value;
            Array.prototype.forEach.call(group.querySelectorAll('input[type=radio]'), function (r) { r.checked = r.value === po.value.trim(); });
          });
          function load() {
            group.innerHTML = '';
            status.innerHTML = '';
            status.appendChild(h('span', { class: 'visually-hidden' }, t('wiz.posts.loading')));
            group.appendChild(skeleton(3));
            api.listPagePosts(w.business).then(function (list) {
              group.innerHTML = ''; status.innerHTML = '';
              if (!list.length) { status.appendChild(h('p', { class: 'camp-note' }, t('wiz.posts.empty'))); more.open = true; return; }
              list.forEach(function (x, i) {
                var first = String(x.message || '').split(/\r?\n/)[0].trim() || t('wiz.posts.noText');
                var rid = 'camp-w-post-' + i;
                var r = h('input', { type: 'radio', name: 'camp-w-post-pick', id: rid, value: x.id, checked: w.postObjectId.trim() === x.id, 'aria-labelledby': rid + '-msg', 'aria-describedby': rid + '-date' });
                r.addEventListener('change', function () { w.postObjectId = x.id; po.value = x.id; });
                group.appendChild(h('label', { class: 'camp-option camp-postpick', for: rid }, [
                  r,
                  x.picture ? h('img', { class: 'camp-postpick__img', src: x.picture, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('span', { class: 'camp-postpick__img', 'aria-hidden': 'true' }),
                  h('span', { class: 'camp-postpick__text' }, [
                    h('span', { class: 'camp-postpick__msg', id: rid + '-msg' }, first),
                    h('span', { class: 'camp-postpick__date', id: rid + '-date' }, x.created_time ? fmtDate(x.created_time, true) : '')
                  ])
                ]));
              });
            }).catch(function (err) {
              group.innerHTML = ''; status.innerHTML = '';
              more.open = true;
              status.appendChild(h('div', { class: 'camp-warn', role: 'alert' }, [
                h('p', {}, companyErrText(err && err.code) || (err && err.message) || t('wiz.posts.error')),
                h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: load }, t('wiz.posts.retry'))
              ]));
            });
          }
          p.appendChild(h('div', { class: 'camp-field' }, [h('span', { class: 'camp-label', id: 'camp-w-posts-label' }, t('wiz.posts.label')), group, status]));
          p.appendChild(more);
          load();
          return;
        }
        var risk = riskBox();
        var cap = h('textarea', { id: 'camp-w-caption', class: 'camp-input camp-textarea', rows: '4' }, w.caption);
        cap.addEventListener('input', function () { w.caption = cap.value; risk.update(cap.value); });
        var eligible = posts.filter(function (x) { return ['approved', 'scheduled', 'published'].indexOf(x.status) !== -1; });
        var postSel = select('camp-w-post', [['', t('wiz.noPost')]].concat(eligible.map(function (x) { return [x.id, x.caption.slice(0, 50) + ' (' + t('status.' + x.status) + ')']; })), w.postId, function (v) {
          w.postId = v;
          var chosen = eligible.filter(function (x) { return x.id === v; })[0];
          if (chosen) { w.caption = chosen.caption; cap.value = chosen.caption; risk.update(chosen.caption); if (chosen.imageIds && chosen.imageIds.length) { w.imageIds = chosen.imageIds.slice(); draw(posts, images); } }
        });
        p.appendChild(field('wiz.post', postSel, t('wiz.postHint'), 'camp-w-post'));
        var fs = h('fieldset', { class: 'camp-fieldset' }, [h('legend', { class: 'camp-label' }, t('wiz.images')), h('div', { class: 'camp-imggrid' }, images.map(function (im) {
          var cb = h('input', { type: 'checkbox', id: 'camp-wimg-' + im.id, checked: w.imageIds.indexOf(im.id) !== -1 });
          cb.addEventListener('change', function () { w.imageIds = cb.checked ? w.imageIds.concat(im.id) : w.imageIds.filter(function (x) { return x !== im.id; }); });
          return h('label', { class: 'camp-imgpick', for: 'camp-wimg-' + im.id }, [cb, imageEl(im.id, 'camp-imgpick__img'), h('span', { class: 'camp-imgpick__cap' }, lname(im, 'title'))]);
        }))]);
        p.appendChild(fs);
        p.appendChild(field('wiz.caption', cap, null, 'camp-w-caption'));
        p.appendChild(h('h3', { class: 'camp-h3' }, t('policy.title')));
        p.appendChild(risk); risk.update(w.caption);
      }
      function s5(p) {
        if (live) {
          p.appendChild(kv([
            [t('wiz.name'), w.name], [t('wiz.account'), accountName(w.accountId)], [t('wiz.goal'), t('goal.' + w.goal)],
            [t('wiz.location'), locName('georgia')], [t('wiz.age'), w.ageMin + ' - ' + w.ageMax],
            [t('wiz.daily'), money(w.dailyBudget)], [t('wiz.days'), String(w.days)], [t('wiz.postObj'), w.postObjectId.trim()]
          ]));
          p.appendChild(h('p', { class: 'camp-total' }, [t('wiz.totalCost') + ': ', h('strong', {}, money(w.dailyBudget * w.days))]));
          p.appendChild(h('p', { class: 'camp-note' }, t('wiz.liveNote')));
          p.appendChild(h('p', { class: 'camp-note' }, t('wiz.pausedNote')));
          return;
        }
        var acc = accountName(w.accountId), total = w.dailyBudget * w.days, risks = api.findRisks(w.caption);
        var imgs = h('div', { class: 'camp-imgrow' }, w.imageIds.map(function (i) { return imageEl(i, 'camp-thumb'); }));
        p.appendChild(kv([
          [t('wiz.name'), w.name], [t('wiz.account'), acc], [t('wiz.goal'), t('goal.' + w.goal)],
          [t('wiz.location'), locName(w.location)], [t('wiz.age'), w.ageMin + ' - ' + w.ageMax], [t('wiz.gender'), t('gender.' + w.gender)],
          [t('wiz.daily'), money(w.dailyBudget)], [t('wiz.days'), String(w.days)], [t('wiz.start'), fmtDate(w.startDate, true)],
          [t('wiz.post'), w.postId ? (posts.filter(function (x) { return x.id === w.postId; })[0] || { caption: w.postId }).caption : t('wiz.noPost')],
          [t('wiz.caption'), w.caption], [t('wiz.images'), w.imageIds.length ? imgs : t('common.noImage')]
        ]));
        p.appendChild(h('p', { class: 'camp-total' }, [t('wiz.totalCost') + ': ', h('strong', {}, money(total))]));
        p.appendChild(h('h3', { class: 'camp-h3' }, t('policy.title')));
        var rb = riskBox(); rb.update(w.caption); p.appendChild(rb);
        if (risks.length) p.appendChild(h('p', { class: 'camp-warn' }, t('wiz.riskWarn')));
        p.appendChild(h('p', { class: 'camp-note' }, t('wiz.pausedNote')));
      }
    }
  }

  /* ---------------------------------------------------------------------
     8. Posts: list, calendar, composer
     --------------------------------------------------------------------- */
  var POST_STATUSES = ['draft', 'needs_approval', 'approved', 'scheduled', 'published', 'failed'];   // + 'publishing' (a moment, no filter)
  function postDate(p) { return p.scheduledAt || p.publishedAt || null; }

  var postsGoalsOpen = false;   // the Post goals panel on the Posts page (open / closed while the page is open)

  // ---- Posting to Facebook / Instagram (owner, 1 Dec 2026; SQL 0052, Edge Function ads-publish) ----
  var PUB_CHANNELS = ['facebook', 'instagram'];
  // Instagram-ready copy of a library picture (owner: "add edges" — nothing is cut): JPEG, 1080 px wide, shape = ratio
  // (the post's first picture, kept between Instagram's 4:5 and 1.91:1), the picture fitted inside on plain edges in the
  // colour of its own border; under 8 MB. Resolves { blob, width, height, ratio }.
  var IG_MIN_RATIO = 0.8, IG_MAX_RATIO = 1.91, IG_WIDTH = 1080;
  function instagramCopy(im, ratio) {
    var bad = function () { var e = new Error('copy'); e.key = 'pub.err.copy'; return e; };
    if (!im || !im.url) return Promise.reject(bad());
    return fetch(im.url).then(function (r) { if (!r.ok) throw bad(); return r.blob(); }).then(decodePicture).then(function (pic) {
      var rr = ratio || Math.min(IG_MAX_RATIO, Math.max(IG_MIN_RATIO, pic.width / pic.height));
      var W = IG_WIDTH, H = Math.round(IG_WIDTH / rr);
      var c = document.createElement('canvas'); c.width = W; c.height = H;
      var g = c.getContext('2d');
      g.fillStyle = edgeColour(pic); g.fillRect(0, 0, W, H);
      var s = Math.min(W / pic.width, H / pic.height), dw = Math.round(pic.width * s), dh = Math.round(pic.height * s);
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.drawImage(pic.source, Math.round((W - dw) / 2), Math.round((H - dh) / 2), dw, dh);
      pic.done();
      return jpegUnder(c, 8 * 1024 * 1024).then(function (blob) { return { blob: blob, width: W, height: H, ratio: rr }; });
    });
  }
  // The average colour of a picture's outer edge (from a 24 × 24 sample), so the edges blend in; white for see-through edges.
  function edgeColour(pic) {
    var n = 24, c = document.createElement('canvas'); c.width = n; c.height = n;
    var g = c.getContext('2d'); g.drawImage(pic.source, 0, 0, n, n);
    var d = g.getImageData(0, 0, n, n).data, r = 0, gr = 0, b = 0, a = 0, k = 0;
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
      if (x > 0 && x < n - 1 && y > 0 && y < n - 1) continue;
      var i = (y * n + x) * 4; r += d[i]; gr += d[i + 1]; b += d[i + 2]; a += d[i + 3]; k++;
    }
    if (a / k < 128) return '#ffffff';
    return 'rgb(' + Math.round(r / k) + ',' + Math.round(gr / k) + ',' + Math.round(b / k) + ')';
  }
  function jpegUnder(c, max) {
    var qs = [0.9, 0.82, 0.72, 0.6];
    function at(i) {
      return new Promise(function (res, rej) { c.toBlob(function (b) { if (b) res(b); else rej(new Error('jpeg')); }, 'image/jpeg', qs[i]); })
        .then(function (b) { return b.size <= max || i === qs.length - 1 ? b : at(i + 1); });
    }
    return at(0);
  }
  // The prepared copies as small pictures (approval window, the post's result box).
  function copyStrip(urls) {
    return h('div', { class: 'camp-copies' }, [h('p', { class: 'camp-sub' }, t('pub.copies'))].concat(urls.map(function (u, i) {
      return u ? h('img', { class: 'camp-copies__img', src: u, alt: t('pub.copyAlt', { n: i + 1 }), loading: 'lazy' }) : null;
    })));
  }
  // A channel's failure in the screen's language (the server's English sentence when the code is new).
  var PUB_CODES = ['network', 'token', 'permission', 'ig_daily_limit', 'rate_limit', 'meta_busy', 'picture_shape', 'picture_file', 'fetch',
    'blocked', 'ig_restricted', 'no_facebook', 'no_instagram', 'ig_needs_picture', 'media_missing', 'no_channel', 'no_meta_connection', 'meta_page'];
  function pubCodeText(code, fallback) { return PUB_CODES.indexOf(code) !== -1 ? t('pub.code.' + code) : (fallback || t('pub.st.error')); }
  // ads-publish's refusals ("Post now", "Test posting").
  function pubErrText(e) {
    var c = e && e.code;
    if (['not_approved', 'already_published', 'publishing_now', 'no_channel', 'not_deployed'].indexOf(c) !== -1) return t('pub.err.' + c);
    if (c === 'network') return t('srv.network');
    if (companyErrText(c)) return companyErrText(c);
    if (PUB_CODES.indexOf(c) !== -1) return t('pub.code.' + c);
    return errText(e) || t('toast.failed');
  }
  // The safe permission test (owner OK, 1 Dec 2026): Facebook = an unpublished post, deleted at once; Instagram = a
  // draft that is never published. Nothing appears publicly.
  function testPosting(business, btn) {
    btn.disabled = true;
    api.checkPosting(business).then(function (r) {
      btn.disabled = false;
      var q = r.instagram && r.instagram.quota && r.instagram.quota.data && r.instagram.quota.data[0];
      var line = function (c, o) {
        if (!o) return null;
        var ok = !!o.ok;
        return h('li', { class: 'camp-pubres__row camp-pubres__row--' + (ok ? 'done' : 'error') }, [h('strong', {}, t('pub.ch.' + c) + ': '),
          ok ? t('pub.check.ok.' + c) : pubCodeText(o.code, o.reason),
          ok && c === 'facebook' && o.deleted === false ? h('span', { class: 'camp-pubres__why' }, t('pub.check.notDeleted')) : null,
          ok && c === 'instagram' && q ? h('span', { class: 'camp-sub' }, ' ' + t('pub.check.quota', { n: q.quota_usage || 0, max: (q.config && q.config.quota_total) || 50 })) : null]);
      };
      return openDialog({ title: t('pub.check.title') + ' - ' + bizName(business), noCancel: true, actions: [{ label: t('common.close'), value: true }],
        body: h('div', {}, [h('p', { class: 'camp-note' }, t('pub.check.intro')), h('ul', { class: 'camp-pubres__list' }, [line('facebook', r.facebook), line('instagram', r.instagram)]),
          r.token === 'server' ? h('p', { class: 'camp-sub' }, t('pub.check.serverKey')) : null]) });
    }, function (e) { btn.disabled = false; toast(pubErrText(e), 'act'); });
  }
  // "Write with Claude": the language of the post (Georgian unless the person chose English; kept in this browser).
  var postLang = (function () { try { return localStorage.getItem('ads_post_lang') === 'en' ? 'en' : 'ka'; } catch (e) { return 'ka'; } })();
  // ads-write-post's answers in plain words (Claude's key and credit: the same texts as in Messaging).
  function writeErrText(e) {
    var c = e && e.code;
    if (c === 'no_claude_key' || c === 'claude_key') return t('msg.err.claudeKey');
    if (c === 'claude_credit') return t('msg.err.claudeCredit');
    if (c === 'nothing_to_write') return t('comp.ai.nothing');
    if (c === 'no_text') return t('comp.ai.err.noText');
    if (c === 'daily_limit') return t('comp.ai.err.limit');
    if (c === 'not_deployed') return t('comp.ai.err.notDeployed');
    if (c === 'bad_goal') return t('post.err.goal');
    if (c === 'network') return t('srv.network');
    if (companyErrText(c)) return companyErrText(c);
    if (e && e.key) return t(e.key, e.vars);
    return t('comp.ai.err') + (c === 'claude_error' && e.message ? ' ' + e.message : '');
  }
  function viewPosts(tok) {
    var body = h('div', {}, skeleton(4));
    var chipsBox = h('div', { class: 'camp-filters__status' });
    function drawChips() {
      chipsBox.innerHTML = '';
      chipsBox.appendChild(chips(['all'].concat(POST_STATUSES), postsFilter, function (k) { return k === 'all' ? t('common.all') : t('status.' + k); }, function (k) { postsFilter = k; drawChips(); load(); }, t('camp.statusFilter')));
    }
    drawChips();
    var viewSw = h('div', { class: 'camp-chips', role: 'group', 'aria-label': t('posts.view') }, ['list', 'calendar', 'facebook'].map(function (v) {
      return h('button', { type: 'button', class: 'camp-filter', 'aria-pressed': String(postsView === v), onclick: function () { postsView = v; refresh(); } }, t('posts.' + v));
    }));
    // Post goals live here (owner, 1 Dec 2026: Settings was "a very unpractical place"): the button opens the goals
    // manager as a panel above the posts; editing a goal opens its own window.
    var goalsPanel = h('section', { id: 'camp-goals-panel', class: 'camp-card camp-goalspanel', 'aria-labelledby': 'camp-goals-h', hidden: !postsGoalsOpen },
      [h('h2', { class: 'camp-h2', id: 'camp-goals-h' }, t('goal.title'))].concat(goalsCard()));
    var goalsBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', 'aria-expanded': String(postsGoalsOpen), 'aria-controls': 'camp-goals-panel',
      onclick: function () { postsGoalsOpen = !postsGoalsOpen; goalsPanel.hidden = !postsGoalsOpen; goalsBtn.setAttribute('aria-expanded', String(postsGoalsOpen)); } }, t('goal.title'));
    // The view buttons and the status filters share one row (owner, 1 Dec 2026); the statuses wrap below on phones.
    render(h('div', {}, [pageHead('nav.posts', [goalsBtn, h('a', { class: 'camp-btn camp-btn--primary', href: '#/posts/new', onclick: function () { composerPrefill = null; } }, t('posts.new'))]),
      goalsPanel, h('div', { class: 'camp-filters camp-filters--line' }, [viewSw, chipsBox]), body]), 'nav.posts');

    chipsBox.hidden = postsView === 'facebook';
    function load() {
      if (postsView === 'facebook') return fbPosts();
      Promise.all([api.listPosts({ business: ctx.business }), api.listProducts(ctx.business)]).then(function (res) {
        if (stale(tok)) return;
        var posts = res[0].filter(function (p) { return postsFilter === 'all' || p.status === postsFilter; });
        body.innerHTML = '';
        if (!posts.length && postsView !== 'calendar') { body.appendChild(emptyState('posts.emptyTitle', 'posts.emptyText')); return; }   // the calendar shows even when empty (to plan)
        body.appendChild(postsView === 'calendar' ? calendar(posts, res[0]) : list(posts));
      }).catch(function () { if (!stale(tok)) { body.innerHTML = ''; body.appendChild(errorState(load)); } });
    }
    // The company's Facebook Page posts as Facebook shows them (live: Edge Function ads-list-posts). Numbers
    // and campaign results come with the history import (plan ADS-46), then the AI can review them.
    function fbPosts() {
      body.innerHTML = '';
      if (!liveMode()) { body.appendChild(emptyState('posts.fb.mockTitle', 'posts.fb.mockText')); return; }
      body.appendChild(skeleton(3));
      api.listPagePosts(ctx.business).then(function (list) {
        if (stale(tok)) return;
        body.innerHTML = '';
        body.appendChild(h('p', { class: 'camp-note' }, t('posts.fb.note')));
        if (!list.length) { body.appendChild(emptyState('posts.fb.emptyTitle', 'posts.fb.emptyText')); return; }
        body.appendChild(h('ul', { class: 'camp-fbposts' }, list.map(function (x) {
          return h('li', { class: 'camp-fbpost' }, [
            x.picture ? h('img', { class: 'camp-fbpost__img', src: x.picture, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('span', { class: 'camp-fbpost__img camp-img-empty' }, t('common.noImage')),
            h('div', { class: 'camp-fbpost__body' }, [
              h('p', { class: 'camp-fbpost__text' }, x.message || t('posts.fb.noText')),
              h('p', { class: 'camp-sub' }, x.created_time ? fmtDateTime(x.created_time) : ''),
              x.permalink_url ? h('a', { class: 'camp-btn camp-btn--ghost camp-btn--small', href: x.permalink_url, target: '_blank', rel: 'noopener' }, t('posts.fb.open')) : null
            ])
          ]);
        })));
      }, function (e) {
        if (stale(tok)) return;
        body.innerHTML = '';
        var why = companyErrText(e && e.code) || (e && e.message) || '';
        body.appendChild(h('p', { class: 'camp-warn', role: 'alert' }, t('posts.fb.failed') + (why ? ' ' + why : '')));
      });
    }
    // Posts as tiles (owner, 1 Dec 2026: "I want posts to be as thumbnails"): the first picture, the first ~30
    // characters (the whole text on hover), the status and the date.
    function list(posts) {
      return h('ul', { class: 'camp-postgrid' }, posts.map(function (p) {
        var d = postDate(p), full = p.caption || t('posts.noCaption');
        return h('li', { class: 'camp-posttile' }, [
          h('a', { class: 'camp-posttile__link', href: '#/posts/' + p.id, title: full, onclick: function () { composerPrefill = null; } }, [
            imageEl(p.imageIds[0], 'camp-posttile__img'),
            h('span', { class: 'camp-posttile__cap' }, shortText(full, 30))]),
          h('div', { class: 'camp-posttile__meta' }, [chip(p.status), d ? h('span', { class: 'camp-sub' }, fmtDateTime(d)) : null])
        ]);
      }));
    }
    // The calendar (owner, 1 Dec 2026): approved posts wait above the month as small tiles; drag one onto a day (or use
    // "+" on a day, or "Add calendar post") and choose the time, in Tbilisi time (GMT+4) for everyone. Planned posts
    // show in their day with the time; drag one to another day to move it. Plan only: nothing is posted yet.
    var TZ = 'Asia/Tbilisi';
    function tbDay(iso) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)); }
    function tbTime(iso) { return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)); }
    function tbToday() { return tbDay(new Date().toISOString()); }
    function planDialog(o) {
      var ready = o.ready || [], err = formError(), saved = null;
      var moving = !!(o.post && o.post.status === 'scheduled');   // a planned post gets a new day / time
      if (!o.post && !ready.length) return openDialog({ title: t('cal.plan.title'), body: h('p', {}, t('cal.plan.none')), cancelLabel: 'common.close', actions: [] });
      var postSel = o.post ? null : select('camp-plan-post', ready.map(function (p) { return [p.id, shortText(p.caption, 40)]; }), ready[0].id);
      var date = h('input', { type: 'date', id: 'camp-plan-date', class: 'camp-input', value: o.date || tbToday(), min: tbToday() });
      var time = h('input', { type: 'time', id: 'camp-plan-time', class: 'camp-input', value: o.time || '10:00', step: '300' });
      return openDialog({
        title: t(moving ? 'cal.edit.time' : 'cal.plan.title'),
        body: h('div', { class: 'camp-coform' }, [
          o.post ? h('div', { class: 'camp-plan__post' }, [imageEl(o.post.imageIds[0], 'camp-plan__img'), h('span', {}, shortText(o.post.caption, 80))]) : null,
          postSel ? field('cal.plan.post', postSel, null, 'camp-plan-post') : null,
          h('div', { class: 'camp-row' }, [field('cal.plan.date', date, null, 'camp-plan-date'), field('cal.plan.time', time, t('cal.plan.tz'), 'camp-plan-time')]),
          err]),
        actions: [{ value: 'plan', label: t(moving ? 'cal.edit.save' : 'cal.plan.save') }],
        onAction: function () {
          err.hidden = true;
          if (!date.value || !time.value) { showFormError(err, { key: 'post.err.time' }); return false; }
          return api.movePost(o.post ? o.post.id : postSel.value, 'scheduled', { scheduledAt: date.value + 'T' + time.value + ':00+04:00' })
            .then(function (p) { saved = p; toast(t(moving ? 'toast.post.moved' : 'toast.post.scheduled')); }, function (e) { showFormError(err, e); return false; });
        },
        onOpen: function () { (postSel || time).focus(); }
      }).then(function () { if (saved) load(); return saved; });
    }
    function calendar(posts, all) {
      var now = new Date(), today = tbToday();
      if (!calMonth) calMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      var first = new Date(calMonth.getFullYear(), calMonth.getMonth(), 1);
      var lead = (first.getDay() + 6) % 7; // Monday first
      var daysIn = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
      var canPlan = !access || access.role === 'admin';   // Admins plan (0051); the server says no to the others anyway
      var byId = {}, byDay = {};
      (all || posts).forEach(function (p) { byId[p.id] = p; });
      posts.forEach(function (p) { var d = postDate(p); if (d) { var k = tbDay(d); (byDay[k] = byDay[k] || []).push(p); } });
      var ready = (all || posts).filter(function (p) { return p.status === 'approved'; });
      var dragId = null;
      function draggable(el, p) {
        if (!canPlan) return el;
        el.setAttribute('draggable', 'true');
        el.addEventListener('dragstart', function (e) { dragId = p.id; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', p.id); } catch (x) { /* old browsers */ } el.classList.add('is-dragging'); });
        el.addEventListener('dragend', function () { dragId = null; el.classList.remove('is-dragging'); });
        return el;
      }
      function dropOn(cell, key) {
        cell.addEventListener('dragover', function (e) { if (!dragId) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; cell.classList.add('is-drop'); });
        cell.addEventListener('dragleave', function (e) { if (!cell.contains(e.relatedTarget)) cell.classList.remove('is-drop'); });
        cell.addEventListener('drop', function (e) {
          e.preventDefault(); cell.classList.remove('is-drop');
          var p = byId[dragId || e.dataTransfer.getData('text/plain')]; dragId = null;
          if (p) planDialog({ post: p, date: key, time: p.scheduledAt ? tbTime(p.scheduledAt) : '10:00' });
        });
      }
      // A post in its day. A planned one carries two small buttons at its right end (owner, 1 Dec 2026): the clock
      // changes its day and time, the bin takes it out of the calendar (the post stays, back among the posts without
      // a date). Admins only; dragging the tile to another day still works.
      function calPost(p) {
        var at = postDate(p);
        var link = h('a', { class: 'camp-cal__plink', href: '#/posts/' + p.id,
          title: t('status.' + p.status) + (at ? ' · ' + tbTime(at) + ' (GMT+4)' : '') + ': ' + p.caption }, [
          imageEl(p.imageIds[0], 'camp-cal__pimg'),
          h('span', { class: 'camp-cal__ptext' }, [at ? h('strong', {}, tbTime(at) + ' ') : null, shortText(p.caption, 20)])]);
        var box = h('div', { class: 'camp-cal__post camp-cal__post--' + p.status }, [link]);
        if (!canPlan || p.status !== 'scheduled' || !at) return box;
        link.setAttribute('draggable', 'false');   // the whole tile is dragged, not the link
        var about = ': ' + tbTime(at) + ' ' + shortText(p.caption, 30);
        box.appendChild(h('span', { class: 'camp-cal__ptools' }, [
          calBtn('time', t('cal.edit.time'), about, function () { planDialog({ post: p, date: tbDay(at), time: tbTime(at) }); }),
          calBtn('bin', t('cal.edit.remove'), about, function () { unplan(p); })]));
        return draggable(box, p);
      }
      function calBtn(icon, label, about, fn) {
        return h('button', { type: 'button', class: 'camp-cal__pbtn camp-cal__pbtn--' + icon, title: label, 'aria-label': label + about,
          onclick: function (e) { e.preventDefault(); e.stopPropagation(); fn(); } }, lineIcon(icon, 16));
      }
      // Bin: confirm, then the post goes back to Approved without a date (0051 'post.unscheduled'); nothing is deleted.
      function unplan(p) {
        var err = formError(), done = false;
        return openDialog({
          title: t('cal.unplan.title'),
          body: h('div', { class: 'camp-coform' }, [
            h('div', { class: 'camp-plan__post' }, [imageEl(p.imageIds[0], 'camp-plan__img'), h('span', {}, shortText(p.caption, 80))]),
            h('p', {}, t('cal.unplan.text')), err]),
          actions: [{ value: 'unplan', label: t('cal.unplan.ok') }],
          onAction: function () {
            err.hidden = true;
            return api.movePost(p.id, 'approved').then(function () { done = true; toast(t('toast.post.unplanned')); },
              function (e) { showFormError(err, e); return false; });
          }
        }).then(function () { if (done) load(); });
      }
      var grid = h('div', { class: 'camp-cal__grid', role: 'grid', 'aria-label': first.toLocaleDateString(locale(), { month: 'long', year: 'numeric' }) });
      var wk = h('div', { class: 'camp-cal__week', role: 'row' });
      for (var i = 0; i < 7; i++) wk.appendChild(h('div', { class: 'camp-cal__dow', role: 'columnheader' }, new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'short' })));
      grid.appendChild(wk);
      var cells = [];
      for (var b = 0; b < lead; b++) cells.push(h('div', { class: 'camp-cal__cell camp-cal__cell--blank', role: 'gridcell' }));
      for (var d = 1; d <= daysIn; d++) {
        (function (key, dayNum) {
          var past = key < today;
          var cell = h('div', { class: 'camp-cal__cell' + (key === today ? ' is-today' : '') + (past ? ' is-past' : ''), role: 'gridcell' }, [
            h('div', { class: 'camp-cal__top' }, [
              h('span', { class: 'camp-cal__num' }, String(dayNum)),
              canPlan && !past ? h('button', { type: 'button', class: 'camp-cal__add', title: t('cal.addDay', { date: fmtDate(key, true) }),
                'aria-label': t('cal.addDay', { date: fmtDate(key, true) }), onclick: function () { planDialog({ date: key, ready: ready }); } }, '+') : null])
          ].concat((byDay[key] || []).map(calPost)));   // one flat list: append() flattens one level only
          if (canPlan && !past) dropOn(cell, key);
          cells.push(cell);
        })(dayKey(new Date(first.getFullYear(), first.getMonth(), d)), d);
      }
      for (var r = 0; r < cells.length; r += 7) grid.appendChild(h('div', { class: 'camp-cal__week', role: 'row' }, cells.slice(r, r + 7)));
      function shift(n) { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + n, 1); load(); }
      // Every post without a date, as the status filter shows them; only approved ones can be dragged or planned
      // (owner, 1 Dec 2026: "I want to be able to see all posts but be able to post only approved posts").
      var undated = posts.filter(function (p) { return !postDate(p); });
      var strip = h('section', { class: 'camp-cal__ready', 'aria-labelledby': 'camp-cal-ready-h' }, [
        h('h2', { class: 'camp-cal__readyh', id: 'camp-cal-ready-h' }, t(canPlan ? 'cal.ready' : 'cal.readyView')),
        undated.length ? h('ul', { class: 'camp-cal__readylist' }, undated.map(function (p) {
          var ok = p.status === 'approved';
          var tile = h('a', { class: 'camp-cal__rtile camp-cal__rtile--' + p.status + (ok ? '' : ' is-waiting'), href: '#/posts/' + p.id,
            title: (ok ? '' : t('cal.approveFirst') + ' ') + p.caption }, [
            imageEl(p.imageIds[0], 'camp-cal__rimg'),
            h('span', { class: 'camp-cal__rtext' }, [h('span', { class: 'camp-cal__rcap' }, shortText(p.caption, 30)), h('span', { class: 'camp-cal__rst' }, t('status.' + p.status))])]);
          return h('li', {}, [ok ? draggable(tile, p) : tile]);
        })) : h('p', { class: 'camp-note' }, t('cal.readyEmpty'))]);
      return h('div', {}, [
        strip,
        h('div', { class: 'camp-cal__bar' }, [
          h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { shift(-1); } }, t('cal.prev')),
          h('strong', { 'aria-live': 'polite' }, first.toLocaleDateString(locale(), { month: 'long', year: 'numeric' })),
          h('div', { class: 'camp-btnrow camp-btnrow--tight' }, [
            canPlan ? h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function () { planDialog({ ready: ready }); } }, t('cal.add')) : null,
            h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { calMonth = null; load(); } }, t('cal.today')),
            h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { shift(1); } }, t('cal.next'))])]),
        h('div', { class: 'camp-cal', tabindex: '0', role: 'region', 'aria-label': t('posts.calendar') }, grid)
      ]);
    }
    load();
  }

  // Facebook-style preview: the first picture ("+N" when the post has more) and the first product. urls = the prepared
  // Instagram-ready copies (after sending for approval): then the first copy is shown, as it will be posted.
  function postPreview(p, prods, urls) {
    var biz = bizName(p.business), ids = p.imageIds || [], first = prods[0] || null;
    var pic = urls && urls[0] ? h('img', { class: 'camp-fb__img camp-fb__img--copy', src: urls[0], alt: '', loading: 'lazy' }) : imageEl(ids[0], 'camp-fb__img');
    return h('div', { class: 'camp-fb' }, [
      h('div', { class: 'camp-fb__head' }, [h('span', { class: 'camp-fb__avatar', 'aria-hidden': 'true' }, biz.charAt(0)), h('span', {}, [h('strong', {}, biz), h('span', { class: 'camp-sub' }, t('prev.meta'))])]),
      h('p', { class: 'camp-fb__text' }, p.caption || t('prev.empty')),
      h('div', { class: 'camp-fb__media' }, [pic,
        ids.length > 1 ? h('span', { class: 'camp-fb__more' }, ['+' + (ids.length - 1), h('span', { class: 'visually-hidden' }, ' ' + t('pp.img.more'))]) : null]),
      first ? h('div', { class: 'camp-fb__prod' }, [h('span', {}, prodName(first) + (prods.length > 1 ? ' +' + (prods.length - 1) : '')),
        prods.length === 1 && first.price != null ? h('strong', {}, gel(first.price)) : null]) : null,
      h('div', { class: 'camp-fb__actions', 'aria-hidden': 'true' }, ['\u{1F44D} ' + t('prev.like'), t('prev.comment'), t('prev.share')])
    ]);
  }

  // "Georgian template" with the chosen products. One product: {product} and {price} filled in.
  // Several: the sentence(s) holding {product} / {price} become a list, one line per product:
  // "• name — price ₾" ("___" when there is no price).
  function fillTemplate(tpl, prods) {
    if (prods.length === 1) return tpl.replace('{product}', kaName(prods[0])).replace('{price}', priceText(prods[0].price));
    var list = prods.map(function (p) { return '• ' + kaName(p) + ' — ' + priceText(p.price) + ' ₾'; }).join('\n');
    var a = -1, z = -1;
    ['{product}', '{price}'].forEach(function (k) {
      var i = tpl.indexOf(k), j = tpl.lastIndexOf(k);
      if (i !== -1 && (a === -1 || i < a)) a = i;
      if (j !== -1 && j + k.length > z) z = j + k.length;
    });
    if (a === -1) return tpl + '\n' + list;
    var ends = '.!?', start = a, end = z;
    while (start > 0 && ends.indexOf(tpl.charAt(start - 1)) === -1) start--;
    while (end < tpl.length && ends.indexOf(tpl.charAt(end)) === -1) end++;
    if (end < tpl.length) end++; // the sentence's own full stop goes with it
    return [tpl.slice(0, start).trim(), list, tpl.slice(end).trim()].filter(Boolean).join('\n');
  }

  /* Composer pickers (6 Nov 2026). Products: chips for the chosen ones, a search box and at most
     PICK_SHOW matching products as checkboxes. The stock can hold thousands of rows, so a key press
     only filters a prepared list of names and draws at most PICK_SHOW rows. */
  var PICK_SHOW = 50;
  function productPicker(post, products, byId, editable, onChange) {
    var max = api.postRules.maxProducts, boxes = [], timer = null, q = null, status = null, list = null, keys = null;
    var chipList = h('ul', { class: 'camp-pp__chips', 'aria-label': t('pp.chosen') });
    var none = h('p', { class: 'camp-note camp-pp__none' }, t('pp.none'));
    var hint = h('p', { class: 'camp-hint', id: 'camp-pp-hint' });
    var fs = h('fieldset', { class: 'camp-fieldset camp-pp' }, [h('legend', { class: 'camp-label' }, t('pp.label')), none, chipList]);
    if (editable) {
      // One search text per product: stock, Georgian, English and display names.
      keys = products.map(function (p) { return normName([p.name, p.name_ka, p.name_en, p.displayName, p.nameEn].join('\u0001')); });
      q = h('input', { type: 'search', id: 'camp-pp-q', class: 'camp-input', placeholder: t('pp.search'), autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'camp-pp-hint', 'aria-controls': 'camp-pp-list' });
      status = h('p', { class: 'camp-note camp-status', 'aria-live': 'polite' });
      list = h('ul', { class: 'camp-pp__list', id: 'camp-pp-list', 'aria-label': t('pp.results') });
      q.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(fill, 120); });
      append(fs, [hint, h('label', { class: 'visually-hidden', for: 'camp-pp-q' }, t('pp.search')), h('div', { class: 'camp-search' }, q), status, list]);
    }
    drawChips();
    if (editable) fill();
    return fs;

    function drawChips() {
      chipList.innerHTML = '';
      post.productIds.forEach(function (pid, i) {
        var p = byId[pid], name = p ? prodName(p) : t('pp.unknown');
        chipList.appendChild(h('li', { class: 'camp-pp__chip' }, [
          h('span', { class: 'camp-pp__chipname' }, name + (p && p.price != null ? ' — ' + gel(p.price) : '')),
          editable ? h('button', { type: 'button', class: 'camp-pp__x', 'aria-label': t('pp.remove', { name: name }), onclick: function () { toggle(pid, false); focusAfter(i); } }, '✕') : null
        ]));
      });
      none.hidden = !!post.productIds.length;
      chipList.hidden = !post.productIds.length;
      if (editable) hint.textContent = t('pp.count', { n: post.productIds.length, max: max }) + (post.productIds.length >= max ? ' ' + t('pp.full') : '');
    }
    // After a chip is removed: the next chip's button, else the search box.
    function focusAfter(i) {
      var b = chipList.querySelectorAll('.camp-pp__x');
      (b[Math.min(i, b.length - 1)] || q).focus();
    }
    function toggle(pid, on) {
      var i = post.productIds.indexOf(pid);
      if (on && i === -1) {
        if (post.productIds.length >= max) { toast(t('pp.max', { max: max }), 'act'); sync(); return; }
        post.productIds.push(pid);
      } else if (!on && i !== -1) post.productIds.splice(i, 1);
      drawChips(); sync(); onChange();
    }
    function sync() {
      var full = post.productIds.length >= max;
      boxes.forEach(function (cb) { cb.checked = post.productIds.indexOf(cb.value) !== -1; cb.disabled = full && !cb.checked; });
    }
    function fill() {
      var s = normName(q.value), hits = [];
      for (var i = 0; i < products.length; i++) if (!s || keys[i].indexOf(s) !== -1) hits.push(products[i]);
      list.innerHTML = ''; boxes = [];
      hits.slice(0, PICK_SHOW).forEach(function (p) { list.appendChild(option(p)); });
      list.hidden = !hits.length;
      status.textContent = !products.length ? t('comp.noProducts') : !hits.length ? t('pp.noMatch', { q: q.value.trim() })
        : hits.length > PICK_SHOW ? t('pp.showing', { shown: PICK_SHOW, n: num(hits.length) }) : '';
      sync();
    }
    function option(p) {
      var id = 'camp-pp-' + p.id, ph = photoOf(p), meta = [];
      var cb = h('input', { type: 'checkbox', id: id, value: p.id });
      cb.addEventListener('change', function () { toggle(p.id, cb.checked); });
      boxes.push(cb);
      if (p.price != null) meta.push(gel(p.price));
      if (p.quantity === 0) meta.push(pill(t('stock.out'), 'out'));
      else if (p.quantity != null) meta.push(t('pp.qty', { n: qty(p.quantity) }));
      return h('li', {}, h('label', { class: 'camp-pp__opt', for: id }, [
        cb,
        ph ? h('img', { class: 'camp-pp__img', src: imageUri(ph), alt: '', loading: 'lazy' }) : h('span', { class: 'camp-pp__img', 'aria-hidden': 'true' }),
        h('span', { class: 'camp-pp__text' }, [
          h('span', { class: 'camp-pp__name' }, prodName(p)),
          p.displayName && p.displayName !== p.name ? h('span', { class: 'camp-sub' }, p.name) : null,
          meta.length ? h('span', { class: 'camp-pp__meta' }, meta.reduce(function (a, m, k) { return a.concat(k ? [' · ', m] : [m]); }, [])) : null
        ])
      ]));
    }
  }
  // Pictures: checkboxes, at most maxImages; the order of ticking is the order in the post (shown as a number).
  function picturePicker(post, images, editable, onChange) {
    var max = api.postRules.maxImages, boxes = [];
    var hint = h('p', { class: 'camp-hint', id: 'camp-pi-hint' });
    var grid = h('div', { class: 'camp-imggrid' });
    var fs = h('fieldset', { class: 'camp-fieldset', disabled: !editable, 'aria-describedby': 'camp-pi-hint' }, [h('legend', { class: 'camp-label' }, t('wiz.images')), hint, grid]);
    function draw() {
      var known = {};
      grid.innerHTML = ''; boxes = [];
      images.forEach(function (im) { known[im.id] = true; add(im.id, lname(im, 'title')); });
      // Chosen pictures that are no longer in the library stay listed, so they can be unticked.
      post.imageIds.forEach(function (x) { if (!known[x]) add(x, t('pp.img.missing')); });
      sync();
    }
    function add(id, title) {
      var cb = h('input', { type: 'checkbox', id: 'camp-pimg-' + id, value: id });
      cb.addEventListener('change', function () { toggle(id, cb.checked); });
      var n = h('span', { class: 'camp-imgpick__n', 'aria-hidden': 'true' });
      boxes.push({ cb: cb, n: n });
      grid.appendChild(h('label', { class: 'camp-imgpick', for: 'camp-pimg-' + id }, [cb, n, imageEl(id, 'camp-imgpick__img'), h('span', { class: 'camp-imgpick__cap' }, title)]));
    }
    function toggle(id, on) {
      var i = post.imageIds.indexOf(id);
      if (on && i === -1) {
        if (post.imageIds.length >= max) { toast(t('pp.img.max', { max: max }), 'act'); sync(); return; }
        post.imageIds.push(id);
      } else if (!on && i !== -1) post.imageIds.splice(i, 1);
      sync(); onChange();
    }
    function sync() {
      var full = post.imageIds.length >= max;
      boxes.forEach(function (b) {
        var i = post.imageIds.indexOf(b.cb.value);
        b.cb.checked = i !== -1; b.cb.disabled = !editable || (full && i === -1);
        b.n.textContent = i === -1 ? '' : String(i + 1);
      });
      hint.textContent = t('pp.img.count', { n: post.imageIds.length, max: max });
    }
    draw();
    return { el: fs, redraw: draw };
  }

  function viewComposer(tok, id) {
    var isNew = id === 'new';
    var body = h('div', {}, skeleton(5));
    render(h('div', {}, [pageHead('comp.title', [h('a', { class: 'camp-btn camp-btn--ghost', href: '#/posts' }, t('comp.back'))]), body]), 'comp.title');
    Promise.all([isNew ? Promise.resolve(null) : api.getPost(id), api.listProducts(ctx.business), api.listImages(ctx.business)]).then(function (res) {
      if (stale(tok)) return;
      var post = res[0] || Object.assign({ id: null, business: ctx.business, status: 'draft', productIds: [], caption: '', imageIds: [] }, composerPrefill || {});
      post.productIds = (post.productIds || []).slice(); post.imageIds = (post.imageIds || []).slice();
      draw(post, res[1], cacheImages(res[2]));
      composerPrefill = null;
    }).catch(function () { if (!stale(tok)) { body.innerHTML = ''; body.appendChild(errorState(refresh)); } });

    function draw(post, products, images) {
      body.innerHTML = '';
      var editable = post.status === 'draft', soft = settings.limits.captionSoftLimit;
      var byId = {};
      products.forEach(function (x) { byId[x.id] = x; });
      var risk = riskBox(), prevBox = h('div', {}), count = h('p', { class: 'camp-hint', id: 'camp-p-count' });
      // Stock products may have no price; prices are lari. The generator lists the chosen products too.
      var prodPick = productPicker(post, products, byId, editable, function () { upd(); if (gen) gen.update(); });
      var imgPick = picturePicker(post, images, editable, upd);
      var gen = editable ? postPictureCard(tok, post, byId, addPictures) : null;
      var cap = h('textarea', { id: 'camp-p-caption', class: 'camp-input camp-textarea', rows: '6', 'aria-describedby': 'camp-p-count' }, post.caption);
      if (!editable) cap.disabled = true;
      cap.addEventListener('input', function () { post.caption = cap.value; upd(); });
      // Post goal (13 Nov 2026): Claude writes the text from the goal's description ("Write with Claude", 1 Dec 2026);
      // the goal's Georgian template fills a draft without AI. The goal stays with the post.
      var goalHint = h('p', { class: 'camp-hint', id: 'camp-p-goal-hint' });
      var goalSel = select('camp-p-goal', [['', t('comp.goal.none')]].concat(goalsCache.filter(function (g) { return !g.business || g.business === post.business; }).map(function (g) { return [g.id, goalName(g)]; })), post.goalId || '', function (v) {
        post.goalId = v || null; showGoal(); upd();
      });
      goalSel.disabled = !editable;
      goalSel.setAttribute('aria-describedby', 'camp-p-goal-hint');
      function showGoal() {
        var g = goalsCache.filter(function (x) { return x.id === post.goalId; })[0];
        goalHint.textContent = g ? g.description : t('comp.goal.hint');
      }
      var tplBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', disabled: !editable, onclick: function () {
        var chosen = curProducts(), list = chosen.length ? chosen : products.slice(0, 1);
        if (!list.length) { toast(t('comp.noProducts'), 'act'); return; }
        var goal = goalsCache.filter(function (x) { return x.id === post.goalId; })[0];
        var tpl = goal && goal.template_ka ? goal.template_ka : settings.georgianTemplates[Math.floor(Math.random() * settings.georgianTemplates.length)];
        var txt = fillTemplate(tpl, list);
        post.caption = (cap.value ? cap.value + '\n' : '') + txt; cap.value = post.caption; upd(); cap.focus();
      } }, t('comp.template'));
      showGoal();
      // Where the post goes (owner, 1 Dec 2026: real posting): only what the company has (its Facebook Page, an Instagram
      // account linked to the Page); a new post starts with all of them ticked. None = plan only (nothing is posted).
      var bizInfo = settings.businesses.filter(function (b) { return b.id === post.business; })[0] || {};
      var hasCh = { facebook: !!bizInfo.pageId, instagram: !!bizInfo.instagramId };
      if (!Array.isArray(post.channels)) post.channels = [];
      if (!post.id && !post.channels.length) post.channels = PUB_CHANNELS.filter(function (c) { return hasCh[c]; });
      var chk = {};
      var chanBox = h('fieldset', { class: 'camp-fieldset camp-chanpick' }, [h('legend', { class: 'camp-label' }, t('pub.where'))].concat(PUB_CHANNELS.map(function (c) {
        chk[c] = h('input', { type: 'checkbox', id: 'camp-p-ch-' + c, checked: post.channels.indexOf(c) !== -1, disabled: !editable || (!hasCh[c] && post.channels.indexOf(c) === -1) });
        chk[c].addEventListener('change', function () { post.channels = PUB_CHANNELS.filter(function (x) { return chk[x].checked; }); upd(); });
        return h('label', { class: 'camp-option camp-option--inline', for: 'camp-p-ch-' + c }, [chk[c], h('span', {}, t('pub.ch.' + c)),
          hasCh[c] ? null : h('span', { class: 'camp-sub' }, ' (' + t('pub.ch.missing.' + c) + ')')]);
      })));
      // Instagram's "AI-generated" label: ticked by itself when the post uses AI-made pictures (a new post), the person decides.
      var aiPics = function () { return post.imageIds.some(function (id) { var im = imageById(id); return !!im && (im.folder === 'ai' || im.source === 'ai'); }); };
      var aiTouched = !!post.id;
      if (!post.id) post.aiLabel = aiPics();
      var aiCb = h('input', { type: 'checkbox', id: 'camp-p-ailabel', checked: !!post.aiLabel, disabled: !editable });
      aiCb.addEventListener('change', function () { aiTouched = true; post.aiLabel = aiCb.checked; });
      chanBox.appendChild(h('label', { class: 'camp-option camp-option--inline camp-chanpick__ai', for: 'camp-p-ailabel', title: t('pub.ai.tip') }, [aiCb, h('span', {}, t('pub.ai'))]));
      var igHint = h('p', { class: 'camp-hint', id: 'camp-p-ighint' });
      // "Write with Claude" (owner, 1 Dec 2026): Claude drafts the text from the goal, the post's products and pictures,
      // the text already in the box (as notes) and the company's information (Edge Function ads-write-post). The draft
      // replaces the box; "Back to my text" brings the old text back. Nothing is saved until the person saves.
      var aiRow = null;
      if (editable) {
        var aiLang = select('camp-p-ailang', [['ka', t('comp.ai.lang.ka')], ['en', t('comp.ai.lang.en')]], postLang, function (v) {
          postLang = v; try { localStorage.setItem('ads_post_lang', v); } catch (e) { /* private mode */ }
        });
        aiLang.setAttribute('aria-label', t('comp.ai.lang'));
        aiLang.setAttribute('title', t('comp.ai.lang'));
        aiLang.classList.add('camp-aiwrite__lang');
        var aiMsg = h('p', { class: 'camp-hint', role: 'status', 'aria-live': 'polite' });
        var aiSay = function (text, warn) { aiMsg.className = 'camp-hint' + (warn ? ' camp-hint--warn' : ''); aiMsg.textContent = text; };
        var oldText = null;
        var undoBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', hidden: true, onclick: function () {
          if (oldText == null) return;
          post.caption = oldText; cap.value = oldText; oldText = null; undoBtn.hidden = true; aiMsg.textContent = ''; upd(); cap.focus();
        } }, t('comp.ai.undo'));
        var aiBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--primary camp-btn--small', 'aria-describedby': 'camp-p-aihint', onclick: function () {
          var before = cap.value;
          if (!post.goalId && !post.productIds.length && !post.imageIds.length && !before.trim()) { aiSay(t('comp.ai.nothing'), true); return; }
          aiBtn.disabled = true; aiBtn.textContent = t('comp.ai.writing'); aiSay(t('comp.ai.wait'));
          api.writePost({ business: post.business, goalId: post.goalId, productIds: post.productIds, imageIds: post.imageIds,
            notes: before, language: aiLang.value, postId: post.id }).then(function (text) {
            if (stale(tok)) return;
            post.caption = text; cap.value = text; upd();
            oldText = before.trim() ? before : null; undoBtn.hidden = oldText == null;
            aiSay(t('comp.ai.done'));
            cap.focus();
          }, function (e) {
            if (!stale(tok)) aiSay(writeErrText(e), true);
          }).then(function () {
            if (!stale(tok)) { aiBtn.disabled = false; aiBtn.textContent = t('comp.ai.write'); }
          });
        } }, t('comp.ai.write'));
        aiRow = h('div', { class: 'camp-aiwrite' }, [
          h('div', { class: 'camp-aiwrite__row' }, [aiBtn, aiLang, undoBtn, tplBtn]),
          h('p', { class: 'camp-hint', id: 'camp-p-aihint' }, t('comp.ai.hint')), aiMsg]);
      }
      function curProducts() { return post.productIds.map(function (x) { return byId[x]; }).filter(Boolean); }
      // Finished post pictures join the post in product order, up to the limit. Returns how many fit.
      function addPictures(list) {
        var room = api.postRules.maxImages - post.imageIds.length, added = 0;
        list.forEach(function (im) {
          if (!images.some(function (x) { return x.id === im.id; })) images.unshift(im);
          if (added < room && post.imageIds.indexOf(im.id) === -1) { post.imageIds.push(im.id); added++; }
        });
        imgPick.redraw(); upd();
        return added;
      }
      var mediaUrls = [];   // the prepared Instagram-ready copies (after sending for approval), shown instead of the originals
      function upd() {
        if (!aiTouched && editable) { post.aiLabel = aiPics(); aiCb.checked = post.aiLabel; }
        risk.update(post.caption);
        count.textContent = t('comp.count', { n: post.caption.length, max: soft });
        count.className = 'camp-hint' + (post.caption.length > soft ? ' camp-hint--warn' : '');
        // what Instagram allows (Meta: 2,200 characters, 30 hashtags, at least one picture)
        var ig = post.channels.indexOf('instagram') !== -1, tags = (post.caption.match(/#[^\s#]+/g) || []).length;
        var igBad = ig && (post.caption.length > 2200 || tags > 30 || !post.imageIds.length);
        igHint.hidden = !ig;
        igHint.className = 'camp-hint' + (igBad ? ' camp-hint--warn' : '');
        igHint.textContent = !ig ? '' : (!post.imageIds.length ? t('pub.ig.needPic') + ' ' : '') + t('pub.ig.count', { n: tags, chars: post.caption.length });
        prevBox.innerHTML = ''; prevBox.appendChild(postPreview(post, curProducts(), mediaUrls));
      }
      // Dialog with the EXACT content, for Approve / Publish / Schedule / Post now (the prepared copies when there are).
      function contentDialog(titleKey, confirmKey, withDate, vars) {
        return api.postMediaUrls(post).then(function (urls) { return contentDialogWith(titleKey, confirmKey, withDate, vars, urls); });
      }
      function contentDialogWith(titleKey, confirmKey, withDate, vars, urls) {
        var risks = api.findRisks(post.caption), dt = null, ack = null;
        var kids = [h('p', { class: 'camp-warn' }, t(titleKey + '.warn', vars)), postPreview(post, curProducts(), urls), h('p', { class: 'camp-total' }, t('comp.cost'))];
        if (urls && urls.length > 1) kids.push(copyStrip(urls));
        if (withDate) {
          var d = new Date(Date.now() + 86400000); d.setHours(10, 0, 0, 0);
          var pad = function (n) { return (n < 10 ? '0' : '') + n; };
          var local = function (x) { return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()) + 'T' + pad(x.getHours()) + ':' + pad(x.getMinutes()); };
          dt = h('input', { type: 'datetime-local', id: 'camp-p-when', class: 'camp-input', value: local(d), min: local(new Date()) });
          kids.push(h('label', { class: 'camp-label', for: 'camp-p-when' }, t('comp.when')), dt);
        }
        if (risks.length) {
          ack = h('input', { type: 'checkbox', id: 'camp-p-ack' });
          kids.push(h('p', { class: 'camp-warn' }, t('comp.riskWarn', { words: risks.map(function (r) { return r.word; }).join(', ') })), h('label', { class: 'camp-option camp-option--inline', for: 'camp-p-ack' }, [ack, h('span', {}, t('comp.ack'))]));
        }
        return openDialog({
          title: t(titleKey), body: h('div', {}, kids), wide: true, actions: [{ label: t(confirmKey), value: true, disabled: !!risks.length }],
          onOpen: function (dlg, btns) {
            if (ack) ack.addEventListener('change', function () { btns[true].disabled = !ack.checked; });
          }
        }).then(function (ok) { return ok ? (dt ? { scheduledAt: new Date(dt.value).toISOString() } : {}) : null; });
      }
      function saveCurrent() {
        return api.savePost({ id: post.id, business: post.business, productIds: post.productIds, caption: post.caption, imageIds: post.imageIds,
          goalId: post.goalId || null, channels: post.channels.slice(), aiLabel: !!post.aiLabel });
      }
      // Sending for approval (1 Dec 2026): save; when the post goes to Facebook / Instagram with pictures, make the
      // Instagram-ready copies (owner: plain edges, nothing cut) and store them with the post; then send it. The approver
      // sees exactly these copies, and they are what is posted.
      var prepMsg = h('p', { class: 'camp-hint', role: 'status', 'aria-live': 'polite' });
      function sendForApproval(b) {
        var say = function (k, v) { prepMsg.className = 'camp-hint'; prepMsg.textContent = t(k, v); };
        b.disabled = true; say('pub.prep.saving');
        saveCurrent().then(function (p) {
          post.id = p.id;
          var need = liveMode() && post.channels.length && post.imageIds.length;
          return (need ? makeCopies(p, say) : Promise.resolve()).then(function () { return api.movePost(p.id, 'needs_approval'); }).then(function () {
            toast(t('toast.post.needs_approval')); go('#/posts/' + p.id);
          });
        }).catch(function (e) {
          b.disabled = false; prepMsg.className = 'camp-warn'; prepMsg.textContent = errText(e) || t('toast.failed');
        });
      }
      function makeCopies(p, say) {
        var ids = post.imageIds.slice(), out = [], ratio = null;
        return ids.reduce(function (chain, id, i) {
          return chain.then(function () {
            say('pub.prep.picture', { n: i + 1, total: ids.length });
            return instagramCopy(imageById(id), ratio).then(function (c) {
              if (ratio == null) ratio = c.ratio;   // the first picture sets the post's shape (a carousel keeps one shape)
              return api.uploadPostCopy(p.business, p.id, i + 1, c.blob).then(function (path) {
                out.push({ image_id: id, path: path, width: c.width, height: c.height, bytes: c.blob.size });
              });
            });
          });
        }, Promise.resolve()).then(function () {
          return api.setPostMedia(p.id, out, (post.media || []).map(function (m) { return m.path; }));
        }).then(function (j) { post.media = j.media; });
      }
      // "Post now" / "Try again" (Approver or Admin): the exact content first, then ads-publish posts it.
      function postNow(b) {
        var where = post.channels.map(function (c) { return t('pub.ch.' + c); }).join(' + ');
        contentDialog('dlg.postNow', 'pub.now.ok', false, { where: where }).then(function (r) {
          if (!r) return;
          b.disabled = true; toast(t('pub.posting'), 'info');
          api.publishNow(post.id).then(function (res) {
            if (res.status === 'published') toast(t(res.live ? 'pub.done' : 'pub.doneTest'));
            else if (res.status === 'publishing') toast(t('pub.retrying'), 'info');
            else toast(t('pub.failed'), 'act');
            refresh();
          }, function (e) { b.disabled = false; toast(pubErrText(e), 'act'); });
        });
      }
      // Where it goes and what happened, per channel (links to the posts; the reason when it failed).
      function resultBox() {
        if (!post.channels.length) return h('p', { class: 'camp-note' }, t('pub.planOnly'));
        var rows = post.channels.map(function (c) {
          var s = (post.publish || {})[c] || null, st = s ? s.state : 'wait';
          var line = st === 'done' ? t(s.dry_run ? 'pub.st.test' : 'pub.st.done') : st === 'retry' ? t('pub.st.retry') : st === 'error' ? t('pub.st.error')
            : post.status === 'scheduled' && post.scheduledAt ? t('pub.st.planned', { when: fmtDateTime(post.scheduledAt) }) : t('pub.st.wait');
          return h('li', { class: 'camp-pubres__row camp-pubres__row--' + st }, [h('strong', {}, t('pub.ch.' + c) + ': '), line,
            s && s.url ? h('a', { class: 'camp-pubres__link', href: s.url, target: '_blank', rel: 'noopener' }, t('pub.open.' + c)) : null,
            s && st !== 'done' && (s.code || s.error) ? h('span', { class: 'camp-pubres__why' }, pubCodeText(s.code, s.error)) : null]);
        });
        return h('section', { class: 'camp-pubres', 'aria-labelledby': 'camp-pubres-h' }, [
          h('h3', { class: 'camp-h3', id: 'camp-pubres-h' }, t('pub.where')), h('ul', { class: 'camp-pubres__list' }, rows),
          post.aiLabel ? h('p', { class: 'camp-sub' }, t('pub.ai.on')) : null,
          post.status === 'published' && post.dryRun ? h('p', { class: 'camp-note' }, t('pub.testNote')) : null,
          post.status === 'publishing' ? h('p', { class: 'camp-note' }, t('pub.busyNote')) : null,
          mediaUrls.length ? copyStrip(mediaUrls) : null]);
      }
      function guard() { if (!post.caption.trim()) { toast(t('err.caption'), 'act'); cap.focus(); return false; } return true; }
      function fail(e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); }
      function moveTo(to, extra, msg) { return api.movePost(post.id, to, extra).then(function () { toast(t(msg)); go('#/posts/' + post.id); }).catch(fail); }

      var actions = [];
      function btn(label, fn, kind) { actions.push(h('button', { type: 'button', class: 'camp-btn ' + (kind || 'camp-btn--ghost'), onclick: fn }, t(label))); }
      if (post.status === 'draft') {
        btn('comp.save', function () { if (!guard()) return; saveCurrent().then(function (p) { toast(t('toast.saved')); if (!post.id) go('#/posts/' + p.id); else refresh(); }).catch(fail); });
        btn('comp.send', function (ev) { if (!guard()) return; sendForApproval(ev.currentTarget); }, 'camp-btn--primary');
      }
      var canPost = !access || access.role === 'admin' || access.role === 'approver';
      if (post.status === 'needs_approval') btn('comp.approve', function () { contentDialog('dlg.approve', 'comp.approve').then(function (r) { if (r) moveTo('approved', null, 'toast.post.approved'); }); }, 'camp-btn--primary');
      if (liveMode() && canPost && post.channels.length && ['approved', 'scheduled', 'failed'].indexOf(post.status) !== -1) {
        btn(post.status === 'failed' ? 'pub.retry' : 'pub.now', function (ev) { postNow(ev.currentTarget); }, 'camp-btn--primary');
      }
      if (post.status === 'approved' || post.status === 'failed') btn('comp.schedule', function () { contentDialog('dlg.schedule', 'comp.schedule', true).then(function (r) { if (r) moveTo('scheduled', r, 'toast.post.scheduled'); }); });
      if ((post.status === 'approved' || post.status === 'scheduled') && !liveMode()) btn('comp.publish', function () { contentDialog('dlg.publish', 'comp.publish').then(function (r) { if (r) moveTo('published', null, 'toast.post.published'); }); }, 'camp-btn--primary');
      if (post.status === 'needs_approval' || post.status === 'approved' || post.status === 'failed') btn('comp.toDraft', function () { moveTo('draft', null, 'toast.post.draft'); });
      if (post.status === 'scheduled') btn('comp.unschedule', function () { moveTo('approved', null, 'toast.post.approved'); });
      if (post.id && post.status !== 'published' && post.status !== 'publishing') btn('comp.delete', function () {
        confirmDialog({ title: t('del.title'), message: t('del.text'), confirmLabel: t('comp.delete'), danger: true }).then(function (ok) {
          if (ok) api.deletePost(post.id).then(function () { toast(t('toast.deleted')); go('#/posts'); }).catch(fail);
        });
      }, 'camp-btn--danger-ghost');

      var form = h('div', { class: 'camp-card' }, [
        h('p', {}, [t('col.status') + ': ', chip(post.status)]),
        editable ? null : h('p', { class: 'camp-note' }, t('comp.locked')),
        prodPick, imgPick.el, gen ? gen.el : null,
        h('div', { class: 'camp-field' }, [h('label', { class: 'camp-label', for: 'camp-p-goal' }, t('comp.goal')), goalSel, goalHint]),
        h('div', { class: 'camp-field' }, [h('label', { class: 'camp-label', for: 'camp-p-caption' }, t('wiz.caption')), cap, count, igHint, aiRow]),
        editable ? chanBox : resultBox(),
        h('h3', { class: 'camp-h3' }, t('policy.title')), risk,
        h('div', { class: 'camp-btnrow' }, actions), prepMsg
      ]);
      body.appendChild(h('div', { class: 'camp-compose' }, [form, h('div', { class: 'camp-card camp-compose__prev', 'aria-label': t('comp.preview') }, [h('h2', { class: 'camp-h2' }, t('comp.preview')), prevBox])]));
      upd();
      // after approval the copies are what is posted: show them instead of the originals
      if (!editable && (post.media || []).length) {
        api.postMediaUrls(post).then(function (urls) {
          if (stale(tok) || !urls.length) return;
          mediaUrls = urls; upd();
          var box = form.querySelector('.camp-pubres');
          if (box) box.replaceWith(resultBox());
        });
      }
    }
  }

  /* ---------------------------------------------------------------------
     8b. Post pictures with AI (live only, 6 Nov 2026). One picture per chosen product: its photo
         plus one option of every style group (Picture styles: e.g. a frame, a price tag, a
         background), made one after the other by ads-generate-image. In overlay mode the browser
         then writes the exact Georgian name on a copy, because Gemini misspells Georgian.
     --------------------------------------------------------------------- */
  var genLast = { picks: {}, mode: 'overlay', quality: 'standard' }; // picks: group id -> option id; the card opens with the last choices
  var genJob = null;  // a run in progress: { tok, n, total }. One at a time; it keeps going when the post is left.
  var genView = null; // the generator card on screen: { tok, status, refresh }
  var GEN_MAX_REFS = 6; // product photo + the chosen options' pictures (the Edge Function's limit)
  // After these errors the next products would fail the same way, so the run stops.
  var GEN_STOP = ['daily_limit', 'not_deployed', 'no_gemini_key', 'gemini_key', 'no_openai_key', 'openai_key', 'openai_verify', 'openai_quota',
    'not_member', 'not_allowed', 'no_token', 'bad_token', 'network'];
  var NAME_ZONE = 0.15, NAME_PAD = 0.06, NAME_COLOR = '#3E5C3A', NAME_FONT = '"Noto Sans Georgian", "Noto Sans", sans-serif';

  // The prompt for one product, exactly like the owner's Excel formula: the template, then every
  // group's {TOKEN} (group order) gets the chosen option's prompt, then {TEXT} and {RULES}, then
  // {NAME} {KA} {TYPE} {PRICE} (also inside those parts). Every occurrence, in this order.
  // ps: the prompt template; chosen: [{ group, option or null }] in group order.
  function assemblePrompt(ps, chosen, p, mode) {
    function all(s, token, value) { return s.split(token).join(value == null ? '' : String(value)); }
    var s = String(ps.template || '');
    chosen.forEach(function (c) { s = all(s, '{' + c.group.token + '}', c.option ? c.option.prompt : ''); });
    s = all(s, '{TEXT}', mode === 'ai' ? ps.textAi : ps.textOverlay);
    s = all(s, '{RULES}', ps.rules);
    s = all(s, '{NAME}', p.nameEn || p.displayName || p.name);
    s = all(s, '{KA}', kaName(p));
    s = all(s, '{TYPE}', p.aiNote || 'product package');
    s = all(s, '{PRICE}', priceText(p.price)); // whole number without decimals, else 2 decimals; ___ when none
    return s;
  }

  function genSync() {
    if (!genView || stale(genView.tok)) return;
    genView.status.textContent = genJob ? t('gen.progress', { n: genJob.n, total: genJob.total }) : '';
    genView.refresh();
  }

  // The card in the composer (drafts only). addPictures(list) puts finished pictures into the post.
  function postPictureCard(tok, post, byId, addPictures) {
    var card = h('section', { class: 'camp-gen', 'aria-labelledby': 'camp-gen-h' }, h('h3', { class: 'camp-h3 camp-gen__title', id: 'camp-gen-h' }, t('gen.title')));
    var out = { el: card, update: function () {} };
    if (!liveMode()) { card.appendChild(h('p', { class: 'camp-note' }, t('gen.mock'))); return out; }
    var inner = h('div', {}, h('p', { class: 'camp-note' }, t('gen.loading')));
    card.appendChild(inner);
    var ps = null, groups = [], styles = [], ready = false, noMaker = false;
    var prodList, makeBtn, status, promptBox, promptHint, promptLabel;
    Promise.all([api.getPictureSettings(post.business), api.listStyleGroups(post.business), api.listStyles(post.business)]).then(function (r) {
      if (stale(tok)) return;
      ps = r[0]; groups = r[1]; styles = r[2];
      cacheImages(styles.map(function (s) { return s.image; }).filter(Boolean));
      build();
    }).catch(function (e) {
      if (stale(tok)) return;
      inner.innerHTML = '';
      inner.appendChild(h('p', { class: 'camp-warn' }, errText(e) || t('common.errorText')));
    });
    out.update = function () { if (ready) refresh(); };
    return out;

    function build() {
      inner.innerHTML = '';
      if (!ps || !ps.template.trim()) {
        inner.appendChild(h('p', { class: 'camp-note' }, [t('gen.noTemplate') + ' ', h('a', { class: 'camp-link', href: '#/styles' }, t('gen.toStyles'))]));
        return;
      }
      // One select per group that has active options, in group order; the label is the group's name.
      var row = h('div', { class: 'camp-row camp-row--3' });
      groups.forEach(function (g, i) {
        var act = styles.filter(function (s) { return s.groupId === g.id && s.active; });
        if (!act.length) return;
        if (!act.some(function (s) { return s.id === genLast.picks[g.id]; })) genLast.picks[g.id] = act[0].id;
        var id = 'camp-gen-g' + i;
        row.appendChild(h('div', { class: 'camp-field' }, [h('label', { class: 'camp-label', for: id }, g.name),
          select(id, act.map(function (s) { return [s.id, s.code + ' — ' + s.name]; }), genLast.picks[g.id], function (v) { genLast.picks[g.id] = v; refresh(); })]));
      });
      // Name mode and quality as drop-downs beside the maker logos (owner, 1 Dec 2026: one line, details on hover).
      var mode = select('camp-gen-mode', [['overlay', t('gen.text.overlay')], ['ai', t('gen.text.ai')]], genLast.mode, function (v) { genLast.mode = v; refresh(); });
      mode.title = t('gen.text.overlay') + ': ' + t('gen.text.overlay.d') + ' ' + t('gen.text.ai') + ': ' + t('gen.text.ai.d');
      var quality = qualitySelect('camp-gen-q', genLast.quality, function (v) { genLast.quality = v; });
      // Picture maker (owner D-68): Gemini or ChatGPT; only makers with a working agency key can be chosen.
      genLast.maker = genLast.maker || lastMaker();
      var makers = makerField('camp-gen-mk', genLast.maker, function (m) { genLast.maker = m; });
      api.aiImageStatus(post.business).then(function (r) {
        if (stale(tok)) return;
        genLast.maker = makers.setReady(r.makers) || genLast.maker;
        noMaker = !makers.anyReady();
        if (noMaker) status.textContent = t('aimg.maker.none');
        refresh();
      }, function () { /* the server answers again when the pictures are made */ });
      prodList = h('ul', { class: 'camp-gen__prods', 'aria-labelledby': 'camp-gen-prods' });
      makeBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: run });
      status = h('p', { class: 'camp-note camp-status', 'aria-live': 'polite' });
      promptLabel = h('label', { class: 'camp-label', for: 'camp-gen-prompt' });
      promptBox = h('textarea', { id: 'camp-gen-prompt', class: 'camp-input camp-textarea camp-prompt', rows: '8', readonly: true, spellcheck: 'false', 'aria-describedby': 'camp-gen-prompt-n' });
      promptHint = h('p', { class: 'camp-hint', id: 'camp-gen-prompt-n' });
      append(inner, [
        h('p', { class: 'camp-note' }, t('gen.intro')), row,
        aiSettings(makers, [field('gen.text', mode, null, 'camp-gen-mode'), field('aimg.quality', quality, null, 'camp-gen-q')]),
        h('p', { class: 'camp-label', id: 'camp-gen-prods' }, t('gen.prods')), prodList,
        h('div', { class: 'camp-btnrow' }, makeBtn), status,
        h('details', { class: 'camp-details camp-gen__prompt' }, [h('summary', {}, t('gen.showPrompt')), promptLabel, promptBox, promptHint,
          h('div', { class: 'camp-btnrow' }, h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', onclick: function () { copyText(promptBox); } }, t('gen.copy')))])
      ]);
      ready = true;
      genView = { tok: tok, status: status, refresh: refresh };
      genSync(); // a run that is still going (the post was left and opened again) shows its progress
      refresh();
    }
    // [{ group, option }] in group order; option is null for a group without active options.
    function picks() {
      var by = {};
      styles.forEach(function (s) { by[s.id] = s; });
      return groups.map(function (g) {
        var o = by[genLast.picks[g.id]];
        return { group: g, option: o && o.groupId === g.id && o.active ? o : null };
      });
    }
    function chosen() { return post.productIds.map(function (x) { return byId[x]; }).filter(Boolean); }
    function refresh() {
      var list = chosen(), ok = list.filter(photoOf), first = list[0];
      prodList.innerHTML = '';
      if (!list.length) prodList.appendChild(h('li', { class: 'camp-note' }, t('gen.noProducts')));
      list.forEach(function (p) {
        var ph = photoOf(p);
        prodList.appendChild(h('li', { class: 'camp-gen__prod' }, [
          ph ? h('img', { class: 'camp-gen__img', src: imageUri(ph), alt: '', loading: 'lazy' }) : h('span', { class: 'camp-gen__img', 'aria-hidden': 'true' }),
          h('span', { class: 'camp-gen__text' }, [h('span', { class: 'camp-gen__name' }, prodName(p)), ph ? null : h('span', { class: 'camp-sub camp-sub--act' }, t('gen.noPhoto'))])
        ]));
      });
      makeBtn.textContent = ok.length === 1 ? t('gen.makeOne') : t('gen.make', { n: ok.length });
      makeBtn.disabled = !ok.length || !!genJob || noMaker;
      promptLabel.textContent = first ? t('gen.promptFor', { name: prodName(first) }) : t('gen.showPrompt');
      promptBox.value = first ? assemblePrompt(ps, picks(), first, genLast.mode) : '';
      promptHint.textContent = first ? t('gen.chars', { n: num(promptBox.value.length) }) : t('gen.noProducts');
    }
    function run() {
      if (genJob) { toast(t('gen.busy'), 'act'); return; }
      var list = chosen().filter(photoOf);
      if (!list.length) return;
      var set = ps, pk = picks(), o = { mode: genLast.mode, quality: genLast.quality, aspect: ps.aspect || '3:4', maker: genLast.maker || lastMaker() };
      var made = [], failed = [], plain = [], notTried = [];
      genJob = { tok: tok, n: 1, total: list.length };
      toast(t('gen.started'));
      genSync();
      function step(i) {
        if (i >= list.length) return finish();
        genJob.n = i + 1; genSync();
        var p = list[i];
        return makePostPicture(post.business, set, pk, p, o).then(function (r) {
          made.push(r.image);
          if (r.plain) plain.push(prodName(p));
          return step(i + 1);
        }, function (e) {
          failed.push([prodName(p), aiErrText(e)]);
          if (e && (e.key || GEN_STOP.indexOf(e.code) !== -1)) { notTried = list.slice(i + 1).map(prodName); return finish(); }
          return step(i + 1);
        });
      }
      function finish() {
        var job = genJob, added = 0;
        genJob = null;
        if (made.length && !stale(job.tok)) added = addPictures(made);
        genSync();
        if (made.length && stale(job.tok)) toast(t('gen.left', { n: made.length }));
        else if (made.length) {
          toast(added === 1 ? t('gen.addedOne') : t('gen.added', { n: added }));
          if (added < made.length) toast(t('gen.full', { n: made.length - added, max: api.postRules.maxImages }), 'act');
        }
        if (failed.length || plain.length) genProblems(failed, plain, notTried, made.length);
      }
      step(0);
    }
  }
  // What did not work, per product, at the end of a run.
  function genProblems(failed, plain, notTried, made) {
    var kids = [];
    if (!made) kids.push(h('p', {}, h('strong', {}, t('gen.res.none'))));
    if (failed.length) {
      kids.push(h('p', {}, t('gen.res.failed')), h('ul', { class: 'camp-issues' }, failed.map(function (f) { return h('li', {}, [h('strong', {}, f[0] + ':'), ' ', f[1]]); })));
    }
    if (notTried.length) kids.push(h('p', {}, t('gen.res.stopped')), h('ul', { class: 'camp-issues camp-issues--watch' }, notTried.map(function (n) { return h('li', {}, n); })));
    if (plain.length) kids.push(h('p', {}, t('gen.res.overlay')), h('ul', { class: 'camp-issues camp-issues--watch' }, plain.map(function (n) { return h('li', {}, n); })));
    openDialog({ title: t('gen.res.title'), body: h('div', {}, kids), noCancel: true, actions: [{ label: t('common.close'), value: true }] });
  }
  // One post picture. chosen: [{ group, option }] (see picks()). Resolves { image: the picture for the
  // post, plain: true when the name could not be written (the AI picture is used then; it always stays
  // in the library too) }.
  // Reference pictures for a picture made from the styles: the product photo (if any), then the chosen options'
  // pictures; a picture listed twice is refused by the server, so each goes in once; at most GEN_MAX_REFS (the
  // server keeps this order). said: what each picture is; line: "ATTACHED PICTURES …" for the end of the prompt,
  // only when there is more than the product photo (since 30 Nov 2026).
  function refsFor(photoId, opts) {
    var refs = [], said = [];
    function add(id, what) { if (id && refs.indexOf(id) === -1 && refs.length < GEN_MAX_REFS) { refs.push(id); said.push(refs.length + ' = ' + what); } }
    add(photoId, 'the product photo (redraw this exact product)');
    opts.forEach(function (c) {
      if (!c.option) return;
      add(c.option.imageId, groupKind(c.group) === 'logo' ? 'the brand logo to place, version "' + c.option.name + '" (keep it exactly)'
        : 'example of the ' + String(c.group.name).toLowerCase() + ' "' + c.option.name + '" (copy only its look, not its text)');
    });
    var line = said.length > (photoId ? 1 : 0) ? 'ATTACHED PICTURES, in this order: ' + said.join('; ') + '.' : '';
    return { refs: refs, said: said, line: line };
  }
  function makePostPicture(biz, ps, chosen, p, o) {
    var name = kaName(p), opts = chosen.filter(function (c) { return c.option; });
    var att = refsFor(p.imageId, opts), refs = att.refs, labels = att.line ? '\n\n' + att.line : '';
    var codes = opts.map(function (c) { return c.option.code; }).join('/') || '-';
    // The name is written in the colour of the chosen option of the name-colour group; without one
    // (the default) the colour follows the banner in the finished picture (see autoNameColor).
    var nc = opts.filter(function (c) { return c.group.nameColor; })[0];
    var color = nc && /^#[0-9a-f]{6}$/i.test(nc.option.textColor || '') ? nc.option.textColor : null;
    return roomForAi().then(function () {
      return api.generateImage(biz, { prompt: assemblePrompt(ps, chosen, p, o.mode) + labels, aspect: o.aspect, quality: o.quality, maker: o.maker, refs: refs, title: 'Post: ' + name + ' · ' + codes });
    }).then(function (r) {
      cacheImages([r.image]);
      if (o.mode !== 'overlay') return { image: r.image, plain: false };
      return nameOnPicture(r.image, name, color).then(function (file) {
        return api.uploadImage(biz, file, { folder: 'ai', source: 'ai' }, { title: 'Post picture: ' + name });
      }).then(function (im) { cacheImages([im]); return { image: im, plain: false }; },
        function () { return { image: r.image, plain: true }; });
    });
  }
  // The AI picture with the name written in the NAME ZONE (top 15 % of the height, full width, 6 %
  // side padding): fetched as a blob, drawn on a canvas of the same size, saved as JPEG (0.92).
  function nameOnPicture(im, text, color) {
    if (!im.url) return Promise.reject(new Error('no address'));
    var font = document.fonts && document.fonts.load
      ? document.fonts.load('600 48px "Noto Sans Georgian"', text).catch(function () { return null; }) : Promise.resolve(null);
    return fetch(im.url).then(function (r) {
      if (!r.ok) throw new Error('fetch ' + r.status);
      return r.blob();
    }).then(function (blob) { return Promise.all([decodePicture(blob), font]); }).then(function (res) {
      var pic = res[0], c = document.createElement('canvas');
      c.width = pic.width; c.height = pic.height;
      var g = c.getContext('2d');
      g.drawImage(pic.source, 0, 0, pic.width, pic.height);
      pic.done();
      drawName(g, text, pic.width, pic.height, color || autoNameColor(g, pic.width, pic.height));
      return new Promise(function (resolve, reject) {
        c.toBlob(function (b) { if (b) resolve(b); else reject(new Error('jpeg')); }, 'image/jpeg', 0.92);
      });
    }).then(function (blob) {
      return new File([blob], 'post-picture.jpg', { type: 'image/jpeg' });
    });
  }
  function decodePicture(blob) {
    if (window.createImageBitmap) {
      // a type the fast decoder refuses (for example SVG) goes through the normal image loader below
      return createImageBitmap(blob).then(function (b) { return { source: b, width: b.width, height: b.height, done: function () { if (b.close) b.close(); } }; },
        function () { return decodeWithImg(blob); });
    }
    return decodeWithImg(blob);
  }
  function decodeWithImg(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob), img = new Image();
      img.onload = function () { resolve({ source: img, width: img.naturalWidth, height: img.naturalHeight, done: function () { URL.revokeObjectURL(url); } }); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }
  // Automatic name colour: the average brightness of the NAME ZONE of the picture as made by the AI.
  // A dark banner (green or navy panel) gets white, a light one (off-white banner) the deep green.
  function autoNameColor(g, W, H) {
    try {
      var zoneH = Math.max(1, Math.round(H * NAME_ZONE)), d = g.getImageData(0, 0, W, zoneH).data, sum = 0, n = 0;
      for (var i = 0; i < d.length; i += 16) { sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; n++; } // every 4th pixel
      return n && sum / n / 255 < 0.5 ? '#FFFFFF' : NAME_COLOR;
    } catch (e) { return NAME_COLOR; }
  }
  // The largest Noto Sans Georgian 600 size that fits the zone in at most 2 lines, centred, in the
  // frame's colour with a soft outline + shadow in a contrasting colour.
  function drawName(g, text, W, H, color) {
    var zoneH = H * NAME_ZONE, maxW = W * (1 - 2 * NAME_PAD), LH = 1.2;
    var words = String(text).replace(/\s+/g, ' ').trim().split(' ');
    function setFont(px) { g.font = '600 ' + px + 'px ' + NAME_FONT; }
    function wrap(px) { // greedy lines; null when one word alone is too wide
      setFont(px);
      var lines = [], line = '';
      for (var i = 0; i < words.length; i++) {
        var next = line ? line + ' ' + words[i] : words[i];
        if (g.measureText(next).width <= maxW) { line = next; continue; }
        if (!line) return null;
        lines.push(line); line = words[i];
        if (g.measureText(line).width > maxW) return null;
      }
      lines.push(line);
      return lines;
    }
    var lo = 8, hi = Math.max(8, Math.floor(zoneH / LH)), best = null;
    while (lo <= hi) {
      var mid = Math.floor((lo + hi) / 2), ls = wrap(mid);
      if (ls && ls.length <= 2 && ls.length * mid * LH <= zoneH) { best = { px: mid, lines: ls }; lo = mid + 1; } else hi = mid - 1;
    }
    if (!best) { // a very long name: two lines, squeezed to the width (fillText's maxWidth)
      var half = Math.ceil(words.length / 2);
      var two = words.length > 1 ? [words.slice(0, half).join(' '), words.slice(half).join(' ')] : [words[0]];
      best = { px: Math.max(8, Math.floor(zoneH / (two.length * LH))), lines: two };
    }
    var m = /^#?([0-9a-f]{6})$/i.exec(color || ''), n = parseInt(m ? m[1] : '3E5C3A', 16);
    var lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
    var halo = lum < 0.55 ? 'rgba(255, 255, 255, 0.85)' : 'rgba(20, 33, 61, 0.7)';
    var lh = best.px * LH, top = (zoneH - best.lines.length * lh) / 2;
    setFont(best.px);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    best.lines.forEach(function (line, i) {
      var y = top + lh * (i + 0.5);
      g.save();
      g.shadowColor = halo; g.shadowBlur = best.px * 0.25;
      g.lineJoin = 'round'; g.lineWidth = Math.max(2, best.px * 0.12); g.strokeStyle = halo;
      g.strokeText(line, W / 2, y, maxW);
      g.restore();
      g.fillStyle = color; g.fillText(line, W / 2, y, maxW);
    });
  }
  // Copies a read-only text box: the clipboard API, else select + copy, else the user copies by hand.
  function copyText(ta) {
    function byHand() {
      var ok = false;
      ta.focus(); ta.select();
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      toast(t(ok ? 'gen.copied' : 'gen.copyFail'), ok ? 'ok' : 'act');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(function () { toast(t('gen.copied')); }, byHand);
    else byHand();
  }

  /* ---------------------------------------------------------------------
     9. Image Library (9 Nov 2026, owner request; supabase/0033). Pictures sit in folders, shown as
        tiles (the newest picture as the cover, name, number of pictures, size): Uploads, Elements,
        AI Generated, Products, Archive. A tile (or its shortcut button) opens the folder's pictures
        below the tiles; Elements first shows a line of small buttons for its sub-folders (Price Tag /
        Picture Frame / Picture Background). The tag filter sits right of the shortcuts. Edit ticks pictures to archive, restore or delete them (no Delete button on a card);
        a click on a picture opens its details (facts + tags). Each person may store up to 50 MB.
     --------------------------------------------------------------------- */
  var LIB_FOLDERS = ['uploads', 'elements', 'ai', 'products', 'archive']; // shortcut row + folder list, in order
  var LIB_AI_ROOM = 1.5 * 1048576; // free storage an AI picture needs (they are 0.3-0.7 MB, a post picture twice)
  var libCompany = 'auto'; // Company filter (11 Nov 2026, D-48): 'auto' = the top-bar company, a company id, 'shared' (no company) or 'all'
  var libFolder = 'all';  // shortcut: 'all' or one of LIB_FOLDERS
  var libSub = null;      // inside Elements: the element type on screen ('price_tag' ... 'none'), else null
  var libTags = [];       // tag filter: a picture shows when it has all of these
  var libEdit = false;    // Edit mode
  var libSel = {};        // ticked picture ids (Edit mode), kept across folders
  var libJob = null;  // upload in progress: { n, total }. It keeps going when the user leaves the page.
  var libView = null; // the Library view on screen: { tok, status, load }
  var aiJob = null;   // an AI picture being made: { business }. It also keeps going when the user leaves.

  // Shows the running upload or AI picture (if any) in the Library view that is on screen now.
  function libSync() {
    if (!libView || stale(libView.tok)) return;
    libView.status.textContent = libJob ? t('lib.progress', { n: libJob.n, total: libJob.total }) : aiJob ? t('aimg.working') : '';
  }
  function hasFiles(e) { var ty = e.dataTransfer && e.dataTransfer.types; return !!ty && [].indexOf.call(ty, 'Files') !== -1; }
  // The Company filter as list arguments: b for api.listImages (undefined = every company) and
  // shared = keep only pictures without a company. Without a company 'auto' means shared.
  function libScope() {
    var c = libCompany;
    if (c !== 'auto' && c !== 'shared' && c !== 'all' && !settings.businesses.some(function (b) { return b.id === c; })) c = libCompany = 'auto';
    if (c === 'auto') return hasCompany() ? { b: ctx.business, shared: false } : { b: undefined, shared: true };
    if (c === 'all') return { b: undefined, shared: false };
    if (c === 'shared') return { b: undefined, shared: true };
    return { b: c, shared: false };
  }
  // The company a new picture gets (upload, AI): the filtered company, else the top-bar company;
  // null = shared (sample mode only until ADS-37: the database needs a company today).
  function libTarget() {
    var sc = libScope();
    if (sc.b) return sc.b;
    if (sc.shared && !liveMode()) return null;
    return hasCompany() ? ctx.business : null;
  }
  function coName(id) { return id ? bizName(id) : t('lf.co.shared'); }
  // The folder a picture shows in: the Archive while archived, else its own.
  function libPlace(im) { return im.archivedAt ? 'archive' : im.folder || (im.kind === 'element' ? 'elements' : 'uploads'); }
  // "Elements › Price Tag", "AI Generated" ... (the picture's own folder, also while archived).
  function folderLabel(im) {
    var f = im.folder || 'uploads';
    return t('lf.f.' + f) + (f === 'elements' ? ' › ' + t('lf.el.' + (im.elementType || 'none')) : '');
  }
  // The day an archived picture is deleted for good.
  function purgeDay(im) { return new Date(Date.parse(im.archivedAt) + api.libraryRules.archiveDays * 86400000).toISOString(); }
  function countText(n) { return t(n === 1 ? 'lf.count1' : 'lf.count', { n: num(n) }); }
  // Folder / archive-box icon (inline SVG, hidden from screen readers); size in px, 20 by default.
  function folderIcon(archive, size) {
    var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    [['viewBox', '0 0 24 24'], ['width', String(size || 20)], ['height', String(size || 20)], ['aria-hidden', 'true'], ['focusable', 'false'], ['class', 'camp-ficon']]
      .forEach(function (a) { svg.setAttribute(a[0], a[1]); });
    p.setAttribute('d', archive ? 'M3 4.5h18v4H3zM5 8.5h14V20H5zM10 12h4'
      : 'M3 7a1.5 1.5 0 0 1 1.5-1.5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z');
    [['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.6'], ['stroke-linejoin', 'round'], ['stroke-linecap', 'round']]
      .forEach(function (a) { p.setAttribute(a[0], a[1]); });
    svg.appendChild(p);
    return svg;
  }
  // An AI picture needs free storage: the database refuses to save it when the storage is full, after
  // Gemini has already made (and charged for) it. Resolves when there is room; otherwise rejects with
  // the i18n key lf.err.fullAi. A failed usage read lets it through (the server checks anyway).
  function roomForAi() {
    return api.libraryUsage().then(function (u) {
      if (u.limit - u.used >= LIB_AI_ROOM) return;
      var e = new Error('storage full');
      e.key = 'lf.err.fullAi'; e.vars = { used: fmtBytes(u.used), limit: fmtBytes(u.limit) };
      throw e;
    }, function () { /* unknown: the server still checks */ });
  }
  // Library folder for a style group's pictures: frames, price tags and backgrounds are Elements of
  // that type; another group's pictures follow its "stored as" setting.
  var GROUP_ELEMENT = { FRAME: 'frame', TAG: 'price_tag', BG: 'background' };
  function groupPlace(g) {
    var ty = g && GROUP_ELEMENT[String(g.token || '').toUpperCase()];
    if (ty) return { folder: 'elements', elementType: ty };
    return { folder: g && g.pictureKind === 'element' ? 'elements' : 'uploads' };
  }

  function viewImages(tok) {
    var rules = api.imageRules, lr = api.libraryRules;
    var body = h('div', {}, skeleton(3));
    var status = h('p', { class: 'camp-note camp-status', 'aria-live': 'polite' });
    var storage = h('div', { class: 'camp-storage', hidden: true });
    var usage = null;   // { used, limit } of the signed-in person; null until known
    var all = [];       // the business's pictures (archived ones too), not the samples
    var samples = [];
    var ui = null;      // the parts built once (they keep focus while folders redraw)
    // The native file picker, opened by the Upload button (keyboard users) ...
    var picker = h('input', { type: 'file', multiple: true, accept: rules.accept, hidden: true });
    picker.addEventListener('change', function () { var f = [].slice.call(picker.files || []); picker.value = ''; if (f.length) choose(f); });
    var upBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function () { if (libJob) toast(t('lib.busy'), 'act'); else picker.click(); } }, t('lib.upload'));
    var editBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', 'aria-pressed': String(libEdit), onclick: function () { setEdit(!libEdit); } }, t(libEdit ? 'lf.editDone' : 'lf.edit'));
    // Google Drive (owner, 1 Dec 2026, gdrive.js): Google's own picker; the picked pictures go through the same
    // upload dialog as files from the computer. Until Drive is switched on the button stays "coming soon".
    var drive = window.AdsDrive && window.AdsDrive.available() ? window.AdsDrive : null;
    var driveBtn = drive ? h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: fromDrive }, t('lib.drive')) : soonBtn('lib.drive');
    if (drive) drive.preload().catch(function () { /* shown on click */ });
    function fromDrive() {
      if (libJob) return toast(t('lib.busy'), 'act');
      drive.pick({ lang: window.AdsI18n.lang(), mimes: 'image/png,image/jpeg,image/webp', maxFiles: rules.maxFiles, maxMb: rules.maxMb,
        title: t('drive.title'), onStart: function (n) { status.textContent = t('drive.copying', { n: n }); } })
        .then(function (r) {
          status.textContent = '';
          r.errors.forEach(function (e) { toast(t('drive.err.' + (e.code || 'download'), { name: e.name_ || '', mb: rules.maxMb }), 'act'); });
          if (r.files.length) choose(r.files);
        }, function (e) {
          status.textContent = '';
          toast(t('drive.err.' + ((e && e.code) || 'script'), { mb: rules.maxMb }), 'act');
        });
    }
    // ... and a drop zone for files dragged from the computer.
    var drop = h('div', { class: 'camp-drop' }, [h('p', { class: 'camp-drop__title' }, t('lib.drop')), h('p', { class: 'camp-hint' }, t('lib.rules', { mb: rules.maxMb, max: rules.maxFiles }))]);
    var depth = 0; // dragenter / dragleave also fire for the zone's children
    drop.addEventListener('dragenter', function (e) { if (!hasFiles(e)) return; e.preventDefault(); depth++; drop.classList.add('is-over'); });
    drop.addEventListener('dragover', function (e) { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    drop.addEventListener('dragleave', function () { depth = Math.max(0, depth - 1); if (!depth) drop.classList.remove('is-over'); });
    drop.addEventListener('drop', function (e) {
      e.preventDefault(); depth = 0; drop.classList.remove('is-over');
      var f = [].slice.call((e.dataTransfer && e.dataTransfer.files) || []);
      if (!f.length) return;
      if (libJob) toast(t('lib.busy'), 'act'); else choose(f);
    });
    render(h('div', {}, [
      pageHead('nav.images', [upBtn, h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { openAiDialog(); } }, t('lib.ai')), editBtn, driveBtn]),
      liveMode() ? null : h('p', { class: 'camp-warn' }, t('lib.mockNote')),
      libCompanyBar(),
      picker, drop, storage, status, body
    ]), 'nav.images');
    libView = { tok: tok, status: status, load: load };
    libSync();
    load();

    // focus: true = the page heading (the focused card is gone), 'bar' = the Edit bar (its button was
    // switched off while working), a picture id = that picture's card.
    function load(focus) {
      var sc = libScope();
      api.listImages(sc.b, { strict: true, archived: true }).then(function (list) {
        if (stale(tok)) return;
        cacheImages(list);
        if (sc.shared) list = list.filter(function (x) { return !x.sample && !x.business; });
        all = list.filter(function (x) { return !x.sample; });
        samples = list.filter(function (x) { return x.sample; });
        // Ticks of pictures that are gone, and tags nobody carries any more, are dropped.
        Object.keys(libSel).forEach(function (id) { if (!all.some(function (x) { return x.id === id; })) delete libSel[id]; });
        libTags = libTags.filter(function (tag) { return all.some(function (x) { return x.tags.indexOf(tag) !== -1; }); });
        draw();
        var el = focus === 'bar' ? $('.camp-editbar__count', main) : typeof focus === 'string' ? $('.camp-libitem__open[data-id="' + focus + '"]', main) : null;
        if (el) el.focus();
        else if (focus) { var hd = $('.camp-h1', main); if (hd) hd.focus(); }
      }).catch(function () { if (!stale(tok)) { ui = null; body.innerHTML = ''; body.appendChild(errorState(function () { load(); })); } });
      loadUsage();
    }
    function loadUsage() {
      api.libraryUsage().then(function (u) { if (!stale(tok)) { usage = u; drawUsage(); } },
        function () { usage = null; storage.hidden = true; });
    }
    function drawUsage() {
      var pct = Math.min(100, Math.round(usage.used * 100 / Math.max(1, usage.limit)));
      var fill = h('span', { class: 'camp-storage__fill' });
      fill.style.width = pct + '%';
      storage.innerHTML = '';
      storage.hidden = false;
      storage.className = 'camp-storage' + (pct >= 100 ? ' is-full' : pct >= 90 ? ' is-high' : '');
      append(storage, [
        h('span', { class: 'camp-storage__text' }, t('lf.storage', { used: fmtBytes(usage.used), limit: fmtBytes(usage.limit) })),
        h('span', { class: 'camp-storage__bar', 'aria-hidden': 'true' }, fill),
        pct >= 100 ? h('span', { class: 'camp-storage__warn' }, t('lf.storage.full')) : null
      ]);
    }

    // Company filter (D-48): on its own line, always visible (the folder row hides when nothing shows).
    function libCompanyBar() {
      var opts = [['auto', hasCompany() ? t('lf.co.auto', { name: bizName(ctx.business) }) : t('lf.co.autoNone')]];
      settings.businesses.forEach(function (b) { if (b.id !== ctx.business) opts.push([b.id, b.name]); });
      if (!liveMode()) opts.push(['shared', t('lf.co.shared')]);
      opts.push(['all', t('lf.co.all')]);
      var sel = select('camp-lib-co', opts, libCompany, function (v) { libCompany = v; libSel = {}; libFolder = 'all'; libSub = null; ui = null; load(); });
      return h('div', { class: 'camp-cofilter' }, [h('label', { class: 'camp-label', for: 'camp-lib-co' }, t('co.filter')), sel,
        h('p', { class: 'camp-hint' }, t(liveMode() ? 'lf.co.hintLive' : 'lf.co.hint'))]);
    }

    /* ---- the page: shortcut row + tag filter, active tags, Edit bar, folders, samples ---- */
    function draw() {
      if (!ui) build();
      ui.row.hidden = !all.length;
      ui.tags.redraw();
      ui.tags.label();
      syncChips(); // an upload may have opened another folder meanwhile
      fillFolders();
      ui.samples.innerHTML = '';
      if (samples.length) {
        ui.samples.appendChild(h('details', { class: 'camp-details camp-samples' }, [
          h('summary', {}, t('lib.samples', { n: samples.length })),
          h('p', { class: 'camp-note' }, t('lib.samplesNote')),
          h('ul', { class: 'camp-libgrid' }, samples.map(function (im) { return card(im, true); }))
        ]));
      }
    }
    function build() {
      // The shortcut buttons stay in place (and keep focus); only the box below them is redrawn.
      var chips = ['all'].concat(LIB_FOLDERS).map(function (k) {
        return h('button', { type: 'button', class: 'camp-filter', 'data-key': k, 'aria-pressed': String(k === libFolder), onclick: function () {
          libFolder = k; libSub = null; // All closes the open folder
          syncChips();
          fillFolders();
          reveal();
        } }, k === 'all' ? t('common.all') : t('lf.f.' + k));
      });
      var tags = tagFilter();
      ui = {
        row: h('div', { class: 'camp-libbar' }, [h('div', { class: 'camp-chips', role: 'group', 'aria-label': t('lf.show') }, chips), tags.el]),
        chips: chips,
        tags: tags,
        active: h('div', { class: 'camp-libtags', hidden: true }),
        bar: editBar(),
        box: h('div', { class: 'camp-folders' }),
        none: h('p', { class: 'camp-note', hidden: true }, t('lf.noMatch')),
        samples: h('div', {})
      };
      body.innerHTML = '';
      append(body, [ui.row, ui.active, ui.bar.el, ui.box, ui.none, ui.samples]);
    }
    // The pictures that carry every chosen tag.
    function matches(list) {
      if (!libTags.length) return list;
      return list.filter(function (im) { return libTags.every(function (tag) { return im.tags.indexOf(tag) !== -1; }); });
    }
    // The box: one tile per folder (the newest picture as the cover, name, count, size). The open
    // folder's pictures expand below the tiles; a folder with sub-folders shows a line of small
    // sub-folder buttons first, and a sub-folder's pictures expand below that line (owner, 9 Nov 2026).
    // focus: 'tile:<key>' or 'sub:<key>' = the control that was used, back in focus after the redraw.
    function fillFolders(focus) {
      var box = ui.box;
      box.innerHTML = '';
      ui.none.hidden = true;
      drawActive();
      if (!all.length) {
        box.appendChild(emptyState('lib.emptyTitle', 'lib.emptyText', null, { mb: rules.maxMb, max: rules.maxFiles }));
      } else {
        var shown = matches(all);
        // A tag filter keeps only the folders with a match (their counts are the matches).
        var list = LIB_FOLDERS.map(function (k) { return { key: k, items: inFolder(shown, k) }; })
          .filter(function (f) { return !libTags.length || f.items.length; });
        if (libFolder !== 'all' && !list.some(function (f) { return f.key === libFolder; })) { libFolder = 'all'; libSub = null; syncChips(); }
        if (!list.length) ui.none.hidden = false;
        else {
          box.appendChild(tiles(list));
          var open = list.filter(function (f) { return f.key === libFolder; })[0];
          if (open) box.appendChild(panel(open));
        }
      }
      ui.bar.update();
      var el = focus ? $('[data-focus="' + focus + '"]', box) : null;
      if (el) el.focus();
    }
    // A folder's pictures, newest first (the Archive: the last archived first).
    function inFolder(list, key) {
      var out = list.filter(function (im) { return libPlace(im) === key; });
      if (key === 'archive') out.sort(function (a, b) { return Date.parse(b.archivedAt) - Date.parse(a.archivedAt); });
      return out;
    }
    function metaText(items) {
      var bytes = items.reduce(function (s, im) { return s + (im.bytes || 0); }, 0);
      return countText(items.length) + (bytes ? ' · ' + fmtBytes(bytes) : '');
    }
    // Sub-folders of a folder (null: none). Today only Elements, one per element type; a folder that
    // gets sub-folders later is added here and works the same way.
    function subsOf(key, items) {
      if (key !== 'elements') return null;
      return lr.elementTypes.concat(items.some(function (im) { return !im.elementType; }) ? ['none'] : []);
    }
    function subItems(items, sub) { return items.filter(function (im) { return (im.elementType || 'none') === sub; }); }
    function subLabel(sub) { return t('lf.el.' + sub); }
    // A tile opens its folder below the tiles; a second click (or ✕) closes it again.
    function toggleFolder(key, focus) {
      libFolder = libFolder === key ? 'all' : key;
      libSub = null;
      syncChips();
      fillFolders(focus);
      reveal();
    }
    // The opened pictures come into view when they start below the screen (a phone shows the tiles in
    // several rows). Nothing moves when they are already in view.
    function reveal() {
      var p = $('.camp-fpanel', ui.box);
      if (!p || p.getBoundingClientRect().top < window.innerHeight - 160) return;
      var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      p.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });
    }
    function tiles(list) {
      var panelId = 'camp-fpanel-' + tok;
      return h('ul', { class: 'camp-ftiles' }, list.map(function (f) {
        var archive = f.key === 'archive', open = f.key === libFolder;
        var newest = f.items[0], cover = newest ? imageEl(newest.id, 'camp-ftile__img') : null;
        if (cover && cover.tagName === 'IMG') cover.alt = '';
        else cover = h('span', { class: 'camp-ftile__empty' }, [folderIcon(archive, 40), f.items.length ? null : h('span', {}, t('lf.emptyFolder'))]);
        return h('li', {}, h('button', { type: 'button', class: 'camp-ftile', 'data-focus': 'tile:' + f.key, 'aria-expanded': String(open), 'aria-controls': open ? panelId : null,
          onclick: function () { toggleFolder(f.key, 'tile:' + f.key); } }, [
          h('span', { class: 'camp-ftile__cover' }, cover),
          h('span', { class: 'camp-ftile__body' }, [
            h('span', { class: 'camp-ftile__name' }, [folderIcon(archive), t('lf.f.' + f.key)]),
            h('span', { class: 'camp-ftile__meta' }, metaText(f.items))
          ])
        ]));
      }));
    }
    // The open folder below the tiles: its name, count and size, a close button, then its pictures
    // (or the line of sub-folders, and the chosen sub-folder's pictures below it).
    function panel(f) {
      var archive = f.key === 'archive', name = t('lf.f.' + f.key), subs = subsOf(f.key, f.items);
      var kids = [h('div', { class: 'camp-fhead' }, [
        h('h2', { class: 'camp-fhead__title' }, [folderIcon(archive, 24), name]),
        h('span', { class: 'camp-fhead__meta' }, metaText(f.items)),
        h('button', { type: 'button', class: 'camp-iconbtn camp-fpanel__close', 'aria-label': t('lf.close', { name: name }), onclick: function () { toggleFolder(f.key, 'tile:' + f.key); } }, '✕')
      ])];
      if (subs) {
        if (libSub && subs.indexOf(libSub) === -1) libSub = null;
        kids.push(h('div', { class: 'camp-subs', role: 'group', 'aria-label': t('lf.subs', { name: name }) },
          subs.filter(function (s) { return !libTags.length || subItems(f.items, s).length; }).map(function (s) {
            return h('button', { type: 'button', class: 'camp-subbtn', 'data-focus': 'sub:' + s, 'aria-pressed': String(libSub === s), onclick: function () {
              libSub = libSub === s ? null : s;
              fillFolders('sub:' + s);
            } }, [subLabel(s), h('span', { class: 'camp-subbtn__n' }, num(subItems(f.items, s).length))]);
          })));
        kids.push(libSub ? grid(subItems(f.items, libSub), 'lf.empty.type', { type: subLabel(libSub) }) : h('p', { class: 'camp-hint camp-fnote' }, t('lf.subsHint')));
      } else {
        if (archive && f.items.length) kids.push(h('p', { class: 'camp-hint camp-fnote' }, t('lf.archiveNote', { days: lr.archiveDays })));
        kids.push(grid(f.items, 'lf.empty.' + f.key, { days: lr.archiveDays }));
      }
      return h('section', { class: 'camp-fpanel', id: 'camp-fpanel-' + tok, 'aria-label': name }, kids);
    }
    function syncChips() { ui.chips.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-key') === libFolder)); }); }
    function grid(items, emptyKey, vars) {
      if (!items.length) return h('p', { class: 'camp-note camp-fnote' }, t(emptyKey, vars));
      return h('ul', { class: 'camp-libgrid' }, items.map(function (im) { return card(im); }));
    }
    // A picture: name on two lines at most (the whole name on hover and in the details). Edit mode:
    // the card is a tick box. Otherwise a click opens the details. noPick: samples are never ticked.
    function card(im, noPick) {
      var title = lname(im, 'title'), facts = [];
      if (im.bytes) facts.push(fmtBytes(im.bytes));
      if (im.width && im.height) facts.push(t('lib.dims', { w: im.width, h: im.height }));
      var img = imageEl(im.id, 'camp-libitem__img');
      if (img.tagName === 'IMG') img.alt = ''; // the name is said once, by the card
      var info = h('div', { class: 'camp-libitem__body' }, [
        libCompany === 'all' && !im.sample ? h('span', { class: 'camp-cotag' }, coName(im.business)) : null,
        facts.length ? h('span', { class: 'camp-sub' }, facts.join(' · ')) : null,
        im.archivedAt ? h('span', { class: 'camp-sub camp-sub--act' }, t('lf.deletesOn', { date: fmtDate(purgeDay(im)) }))
          : im.createdAt ? h('span', { class: 'camp-sub' }, fmtDateTime(im.createdAt)) : null
      ]);
      if (libEdit && !noPick) {
        var id = 'camp-sel-' + im.id;
        var cb = h('input', { type: 'checkbox', id: id, class: 'camp-libitem__check', checked: !!libSel[im.id] });
        cb.addEventListener('change', function () { if (cb.checked) libSel[im.id] = true; else delete libSel[im.id]; ui.bar.update(); });
        return h('li', { class: 'camp-libitem camp-libitem--pick' }, [
          h('label', { class: 'camp-libitem__open', for: id, title: title }, [cb, img, h('span', { class: 'camp-libitem__title' }, title)]), info]);
      }
      return h('li', { class: 'camp-libitem' }, [
        h('button', { type: 'button', class: 'camp-libitem__open', 'data-id': im.id, title: title, 'aria-label': t('lf.open', { name: title }), onclick: function () { openDetails(im); } },
          [img, h('span', { class: 'camp-libitem__title' }, title)]), info]);
    }

    /* ---- tag filter (right of the shortcut row) and the row of chosen tags ---- */
    function allTags() {
      var seen = {};
      all.forEach(function (im) { im.tags.forEach(function (tag) { seen[tag] = (seen[tag] || 0) + 1; }); });
      return seen;
    }
    function tagFilter() {
      var panelId = 'camp-tagpanel-' + tok;
      var btn = h('button', { type: 'button', class: 'camp-filter camp-tagfilter__btn', 'aria-expanded': 'false', 'aria-controls': panelId, onclick: function () {
        show(btn.getAttribute('aria-expanded') !== 'true');
      } });
      var list = h('div', { class: 'camp-tagfilter__list' });
      var clear = h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--ghost', onclick: function () { libTags = []; redraw(); changed(); btn.focus(); } }, t('lf.tags.clear'));
      var panel = h('div', { class: 'camp-tagfilter__panel', id: panelId, role: 'group', 'aria-label': t('lf.tags.filter'), hidden: true },
        [h('p', { class: 'camp-hint' }, t('lf.tags.hint')), list, clear]);
      var wrap = h('div', { class: 'camp-tagfilter' }, [btn, panel]);
      function show(on) {
        panel.hidden = !on;
        btn.setAttribute('aria-expanded', String(on));
        if (on) { redraw(); var f = panel.querySelector('input'); if (f) f.focus(); }
      }
      function redraw() {
        var counts = allTags(), names = Object.keys(counts).sort(function (a, b) { return a.localeCompare(b); });
        list.innerHTML = '';
        clear.hidden = !libTags.length;
        if (!names.length) { list.appendChild(h('p', { class: 'camp-note' }, t('lf.tags.noneYet'))); return; }
        list.appendChild(h('ul', { class: 'camp-tagfilter__opts' }, names.map(function (tag, i) {
          var id = panelId + '-' + i;
          var cb = h('input', { type: 'checkbox', id: id, checked: libTags.indexOf(tag) !== -1 });
          cb.addEventListener('change', function () {
            libTags = cb.checked ? libTags.concat(tag) : libTags.filter(function (x) { return x !== tag; });
            clear.hidden = !libTags.length;
            changed();
          });
          return h('li', {}, h('label', { class: 'camp-tagfilter__opt', for: id }, [cb, h('span', { class: 'camp-tagfilter__name' }, tag), h('span', { class: 'camp-sub' }, num(counts[tag]))]));
        })));
      }
      function label() {
        btn.textContent = libTags.length ? t('lf.tagsN', { n: libTags.length }) : t('lf.tags');
      }
      function changed() { label(); fillFolders(); }
      // Esc closes it (focus back on the button); so does a click outside. The listener goes when the page does.
      wrap.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); e.stopPropagation(); show(false); btn.focus(); } });
      function outside(e) {
        if (!document.contains(wrap)) { document.removeEventListener('click', outside, true); return; }
        if (!panel.hidden && !wrap.contains(e.target)) show(false);
      }
      document.addEventListener('click', outside, true);
      return { el: wrap, redraw: redraw, label: label, changed: changed, btn: btn };
    }
    // "Filtered by tag: [sale ✕] [summer ✕]" under the row, while a tag filter is on.
    function drawActive() {
      var row = ui.active;
      row.innerHTML = '';
      row.hidden = !libTags.length;
      if (!libTags.length) return;
      append(row, [h('span', { class: 'camp-sub' }, t('lf.tags.active'))].concat(libTags.map(function (tag) {
        return h('button', { type: 'button', class: 'camp-tag', 'aria-label': t('lf.tags.removeF', { tag: tag }), onclick: function () {
          libTags = libTags.filter(function (x) { return x !== tag; });
          ui.tags.redraw(); ui.tags.changed();
          ui.tags.btn.focus();
        } }, [tag, h('span', { class: 'camp-tag__x', 'aria-hidden': 'true' }, '✕')]);
      })));
    }

    /* ---- Edit mode: tick pictures, then Archive / Restore / Delete ---- */
    function setEdit(on) {
      libEdit = !!on;
      if (!libEdit) libSel = {};
      editBtn.textContent = t(libEdit ? 'lf.editDone' : 'lf.edit');
      editBtn.setAttribute('aria-pressed', String(libEdit));
      if (ui) fillFolders();
    }
    function editBar() {
      var count = h('span', { class: 'camp-editbar__count', 'aria-live': 'polite', tabindex: '-1' });
      function small(key, kind, fn) {
        return h('button', { type: 'button', class: 'camp-btn camp-btn--small ' + (kind === 'danger' ? 'camp-btn--danger' : kind === 'ghost' ? 'camp-btn--ghost' : 'camp-btn--primary'), onclick: fn }, t(key));
      }
      var all1 = small('lf.selAll', 'ghost', function () {
        [].forEach.call(ui.box.querySelectorAll('.camp-libitem__check'), function (c) { c.checked = true; libSel[c.id.slice(8)] = true; });
        update();
      });
      var none1 = small('lf.selNone', 'ghost', function () {
        libSel = {};
        [].forEach.call(ui.box.querySelectorAll('.camp-libitem__check'), function (c) { c.checked = false; });
        update(); all1.focus();
      });
      var arch = small('lf.archive', 'primary', function () { act('archive'); });
      var rest = small('lf.restore', 'primary', function () { act('restore'); });
      var del = small('lf.delete', 'danger', function () { act('delete'); });
      var busy = false;
      var el = h('div', { class: 'camp-editbar', role: 'region', 'aria-label': t('lf.bar'), hidden: true },
        [count, h('div', { class: 'camp-editbar__tools' }, [all1, none1, arch, rest, del])]);
      function picked() { return all.filter(function (im) { return libSel[im.id]; }); }
      function update() {
        el.hidden = !libEdit;
        if (!libEdit) return;
        var sel = picked(), toArch = sel.filter(function (im) { return !im.archivedAt; }), toRest = sel.filter(function (im) { return im.archivedAt; });
        var boxes = ui.box.querySelectorAll('.camp-libitem__check').length; // none while folder tiles are shown
        count.textContent = sel.length ? t('lf.sel', { n: num(sel.length) }) : t(boxes ? 'lf.editHint' : 'lf.editTiles');
        none1.hidden = !sel.length;
        arch.textContent = t('lf.archive') + (toArch.length ? ' (' + num(toArch.length) + ')' : '');
        rest.textContent = t('lf.restore') + (toRest.length ? ' (' + num(toRest.length) + ')' : '');
        del.textContent = t('lf.delete') + (sel.length ? ' (' + num(sel.length) + ')' : '');
        arch.disabled = busy || !toArch.length;
        rest.disabled = busy || !toRest.length;
        del.disabled = busy || !sel.length;
        all1.disabled = busy || !boxes;
      }
      function act(what) {
        var sel = picked();
        if (what === 'delete') {
          var n = sel.length;
          confirmDialog({ title: t(n === 1 ? 'lf.del.title1' : 'lf.del.title', { n: num(n) }), message: t('lf.del.text'), confirmLabel: t('lf.del.confirm', { n: num(n) }), danger: true })
            .then(function (ok) {
              if (!ok) return;
              run(api.deleteImages(sel.map(function (im) { return im.id; })), function (r) {
                sel.forEach(function (im) { delete imageCache[im.id]; delete libSel[im.id]; });
                toast(t('lf.deletedN', { n: num(r.deleted) }));
                return true; // the ticked cards had focus: the heading takes it
              });
            });
          return;
        }
        var on = what === 'archive', list = sel.filter(function (im) { return !!im.archivedAt !== on; });
        run(api.archiveImages(list.map(function (im) { return im.id; }), on), function (r) {
          list.forEach(function (im) { delete libSel[im.id]; });
          if (on) toast(t('lf.archived', { n: num(r.changed), date: fmtDate(new Date(Date.now() + lr.archiveDays * 86400000).toISOString(), true) }));
          else toast(t('lf.restored', { n: num(r.changed) }));
          return false;
        });
      }
      function run(job, done) {
        busy = true; update();
        job.then(function (r) { busy = false; var head = done(r); if (!stale(tok)) load(head ? true : 'bar'); },
          function (e) { busy = false; update(); toast(t('toast.failed') + ' ' + errText(e), 'act'); });
      }
      return { el: el, update: update };
    }

    /* ---- details window: the picture, its facts and its tags ---- */
    function openDetails(im) {
      var title = lname(im, 'title'), tags = im.tags.slice(), changed = false, saving = false, src = imageUri(im);
      var big = src ? h('img', { class: 'camp-libdlg__img' + (im.kind === 'element' ? ' camp-img--element' : ''), src: src, alt: title })
        : h('div', { class: 'camp-libdlg__img camp-img-empty' }, t('common.noImage'));
      var size = [];
      if (im.bytes) size.push(fmtBytes(im.bytes));
      if (im.width && im.height) size.push(t('lib.dims', { w: im.width, h: im.height }));
      if (im.mime) size.push(String(im.mime).replace('image/', '').toUpperCase());
      var facts = [[t('lf.d.name'), title]];
      if (size.length) facts.push([t('lf.d.size'), size.join(' · ')]);
      facts.push([t('lf.d.source'), t('lf.src.' + (im.sample ? 'sample' : im.source === 'ai' ? 'ai' : 'upload'))]);
      facts.push([t('lf.d.company'), coName(im.business)]);
      if (!im.sample) facts.push([t('lf.d.folder'), im.archivedAt ? t('lf.d.from', { folder: folderLabel(im) }) : folderLabel(im)]);
      if (im.createdAt) facts.push([t('lf.d.added'), fmtDateTime(im.createdAt)]);
      if (im.archivedAt) facts.push([t('lf.d.archived'), t('lf.d.deletes', { date: fmtDate(purgeDay(im), true) })]);
      var list = h('ul', { class: 'camp-tags' }), note = h('p', { class: 'camp-hint', 'aria-live': 'polite' });
      var input = h('input', { type: 'text', id: 'camp-tag-new', class: 'camp-input', maxlength: '200', autocomplete: 'off', list: 'camp-tag-sugg', 'aria-describedby': 'camp-tag-new-hint' });
      var known = Object.keys(allTags()).sort(function (a, b) { return a.localeCompare(b); });
      var addBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: add }, t('lf.tags.add'));
      function drawTags() {
        list.innerHTML = '';
        if (!tags.length) { list.appendChild(h('li', { class: 'camp-hint' }, t('lf.tags.none'))); return; }
        tags.forEach(function (tag) {
          list.appendChild(h('li', {}, h('button', { type: 'button', class: 'camp-tag', 'aria-label': t('lf.tags.remove', { tag: tag }), onclick: function () {
            save(tags.filter(function (x) { return x !== tag; }));
          } }, [tag, h('span', { class: 'camp-tag__x', 'aria-hidden': 'true' }, '✕')])));
        });
      }
      function add() {
        var typed = input.value.split(',');
        var next = api.cleanTags(tags.concat(typed));
        if (next.length === tags.length) {
          var wanted = api.cleanTags(typed).filter(function (x) { return tags.indexOf(x) === -1; });
          note.textContent = wanted.length ? t('lf.tags.max', { max: lr.maxTags }) : '';
          input.value = ''; input.focus();
          return;
        }
        save(next);
      }
      function save(next) {
        if (saving) return;
        saving = true; addBtn.disabled = true; note.textContent = t('lf.tags.saving');
        api.setImageTags(im.id, next).then(function (saved) {
          tags = saved.slice(); im.tags = saved.slice(); changed = true; input.value = '';
          drawTags(); note.textContent = t('lf.tags.saved');
        }, function (e) { note.textContent = t('toast.failed') + ' ' + errText(e); }).then(function () {
          saving = false; addBtn.disabled = false; input.focus();
        });
      }
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); add(); } });
      drawTags();
      var tagBox = im.sample ? h('p', { class: 'camp-note' }, t('lf.d.sample')) : h('div', { class: 'camp-libdlg__tags' }, [
        h('h3', { class: 'camp-h3' }, t('lf.tags.title')), list,
        h('label', { class: 'camp-label', for: 'camp-tag-new' }, t('lf.tags.addLabel')),
        h('div', { class: 'camp-libdlg__add' }, [input, addBtn]),
        h('datalist', { id: 'camp-tag-sugg' }, known.map(function (tag) { return h('option', { value: tag }); })),
        h('p', { class: 'camp-hint', id: 'camp-tag-new-hint' }, t('lf.tags.hintDlg', { max: lr.maxTags })), note]);
      openDialog({
        title: t('lf.dlg.title'), wide: true, cancelLabel: 'common.close',
        body: h('div', { class: 'camp-libdlg' }, [h('div', { class: 'camp-libdlg__media' }, big),
          h('div', { class: 'camp-libdlg__info' }, [kv(facts), im.url ? h('p', {}, h('a', { class: 'camp-link', href: im.url, target: '_blank', rel: 'noopener' }, t('lf.d.open'))) : null, tagBox])])
      }).then(function () { if (changed && !stale(tok)) load(im.id); });
    }

    /* ---- upload: the chosen files with "ready" or the reason, where to save them, then upload ---- */
    function choose(files) {
      (usage ? Promise.resolve(usage) : api.libraryUsage().then(null, function () { return null; })).then(function (u) {
        if (u && !stale(tok)) { usage = u; drawUsage(); }
        var free = u ? Math.max(0, u.limit - u.used) : Infinity;
        var list = files.map(function (f, i) {
          var problem = i >= rules.maxFiles ? { key: 'lib.err.tooMany', vars: { max: rules.maxFiles } } : api.checkImageFile(f);
          if (!problem && f.size > free) problem = { key: 'lf.dlg.noRoom', vars: { free: fmtBytes(free) } };
          if (!problem) free -= f.size;
          return { file: f, problem: problem };
        });
        var ok = list.filter(function (x) { return !x.problem; }).map(function (x) { return x.file; });
        // Opened from Elements (or one of its types) the window starts on Elements (and that type).
        var where = libFolder === 'elements' ? 'elements' : 'uploads', sendBtn = null;
        var type = where === 'elements' && libSub && libSub !== 'none' ? libSub : '';
        var typeSel = select('camp-up-type', [['', t('lf.dlg.typeChoose')]].concat(lr.elementTypes.map(function (ty) { return [ty, t('lf.el.' + ty)]; })), type, function (v) { type = v; upd(); });
        var typeField = field('lf.dlg.type', typeSel, null, 'camp-up-type');
        function upd() { typeField.hidden = where !== 'elements'; if (sendBtn) sendBtn.disabled = !ok.length || (where === 'elements' && !type); }
        var places = h('fieldset', { class: 'camp-fieldset' }, [h('legend', { class: 'camp-label' }, t('lf.dlg.where'))].concat(['uploads', 'elements'].map(function (k) {
          var r = h('input', { type: 'radio', name: 'camp-up-where', id: 'camp-up-' + k, value: k, checked: k === where });
          r.addEventListener('change', function () { where = k; upd(); });
          return h('label', { class: 'camp-option', for: 'camp-up-' + k }, [r, h('span', {}, [h('strong', {}, t('lf.f.' + k)), h('span', { class: 'camp-sub' }, t('lf.dlg.' + k + '.d'))])]);
        })));
        var fileList = h('ul', { class: 'camp-filelist' }, list.map(function (x) {
          return h('li', { class: 'camp-filelist__item' }, [
            h('span', { class: 'camp-filelist__name' }, x.file.name),
            h('span', { class: 'camp-filelist__size' }, fmtBytes(x.file.size)),
            h('span', { class: 'camp-filelist__state camp-filelist__state--' + (x.problem ? 'bad' : 'ok') }, x.problem ? t(x.problem.key, x.problem.vars) : t('lib.dlg.ok'))
          ]);
        }));
        var skipped = list.length - ok.length;
        upd();
        openDialog({
          title: t('lib.dlg.title'), wide: true,
          body: h('div', {}, [fileList, skipped && ok.length ? h('p', { class: 'camp-note' }, t('lib.dlg.skip', { n: skipped })) : null,
            ok.length ? places : h('p', { class: 'camp-warn' }, t('lib.dlg.none')), ok.length ? typeField : null]),
          actions: [{ label: t(ok.length === 1 ? 'lib.uploadOne' : 'lib.uploadN', { n: ok.length }), value: 'go', disabled: !ok.length }],
          onOpen: function (dlg, btns) { sendBtn = btns.go || null; upd(); }
        }).then(function (v) {
          if (v === 'go') upload(ok, where === 'elements' ? { folder: 'elements', elementType: type } : { folder: 'uploads' });
        });
      });
    }
    // One file after the other. The progress shows in whichever Library view is on screen.
    function upload(files, place) {
      var biz = libTarget(), done = 0, failed = [], full = false;
      libJob = { n: 1, total: files.length };
      function step(i) {
        if (i >= files.length) return finish();
        libJob.n = i + 1; libSync();
        return api.uploadImage(biz, files[i], place).then(function (im) { cacheImages([im]); done++; },
          function (e) { failed.push(files[i].name); if (e && e.key === 'lf.err.full') full = true; })
          .then(function () { return step(i + 1); });
      }
      function finish() {
        libJob = null; libSync();
        if (!failed.length) toast(t('lib.done', { n: done }));
        else toast(t('lib.doneFailed', { n: done, f: failed.length, names: failed.slice(0, 3).join(', ') + (failed.length > 3 ? ', …' : '') }), 'act');
        if (full) toast(t('lf.err.full'), 'act');
        // The folder the pictures went to opens, so the new ones are in view.
        libFolder = place.folder;
        libSub = place.folder === 'elements' ? place.elementType || 'none' : null;
        if (libView && !stale(libView.tok)) libView.load();
      }
      step(0);
    }
  }

  /* AI pictures (Gemini "Nano Banana", live backend only). The Edge Function ads-generate-image
     keeps the key, counts the daily limit and saves each picture straight into the library. */
  var AI_MAX_REFS = 3;
  var aiLast = { prompt: '', aspect: '1:1', quality: 'standard', refs: [] }; // the form opens with the last choices

  // Picture makers (owner D-68, 14 Nov 2026): Claude is the brain; pictures come from Gemini or ChatGPT, chosen
  // per picture. The last choice is kept in this browser and used by both picture windows.
  var MAKERS = ['gemini', 'openai'];
  function lastMaker() { try { return localStorage.getItem('ads_ai_maker') === 'openai' ? 'openai' : 'gemini'; } catch (e) { return 'gemini'; } }
  function rememberMaker(m) { try { localStorage.setItem('ads_ai_maker', m); } catch (e) { /* ignore */ } }
  // A service's logo, small, for a label (logos.js).
  // Every drawing of a logo gets its own colour ids (logos.js names them lg-<service>-…): with two copies of one logo
  // on a page (channel strip + filter), a copy inside a hidden part would otherwise take the colours of both.
  var logoSeq = 0;
  function logoSvg(logo) {
    var n = ++logoSeq;
    return '<svg viewBox="0 0 ' + logo[0] + ' ' + logo[1] + '" aria-hidden="true" focusable="false">' + logo[2].replace(/lg-/g, 'lg' + n + '-') + '</svg>';
  }
  function logoMark(id) {
    var logo = (window.AdsLogos || {})[id], s = h('span', { class: 'camp-logo-sm', 'aria-hidden': 'true' });
    if (logo) s.innerHTML = logoSvg(logo);
    return s;
  }
  // "Picture maker" choice: the makers' logos only, the name and what it does on hover (owner, 1 Dec 2026: no long
  // lines). setReady(ready) switches off makers without a working agency key (ready = { gemini, openai } from the
  // server; a server from before 14 Nov sends none = Gemini only) and moves the choice to a ready maker; it returns
  // the maker in use, or null when none is ready.
  function makerField(name, value, onPick) {
    var radios = {}, labels = {}, ready = { gemini: true, openai: true };
    function tip(m) { return t('aimg.maker.' + m) + ' — ' + t(ready[m] ? 'aimg.maker.' + m + '.d' : 'aimg.maker.off'); }
    var box = h('fieldset', { class: 'camp-fieldset camp-makers' }, [h('legend', { class: 'camp-label' }, t('aimg.maker'))].concat(MAKERS.map(function (m) {
      var id = name + '-' + m;
      radios[m] = h('input', { type: 'radio', name: name, id: id, value: m, checked: m === value, class: 'camp-maker__radio' });
      radios[m].addEventListener('change', function () { rememberMaker(m); onPick(m); });
      labels[m] = h('label', { class: 'camp-maker', for: id, title: tip(m) }, [radios[m], logoMark(m), h('span', { class: 'visually-hidden' }, tip(m))]);
      return labels[m];
    })));
    box.setReady = function (r) {
      ready = r && typeof r === 'object' ? { gemini: !!r.gemini, openai: !!r.openai } : { gemini: true, openai: false };
      MAKERS.forEach(function (m) {
        radios[m].disabled = !ready[m];
        labels[m].title = tip(m);
        labels[m].lastChild.textContent = tip(m);
      });
      var cur = MAKERS.filter(function (m) { return radios[m].checked; })[0];
      if (cur && ready[cur]) return cur;
      var next = MAKERS.filter(function (m) { return ready[m]; })[0] || null;
      if (next) { radios[next].checked = true; onPick(next); }
      return next;
    };
    box.anyReady = function () { return ready.gemini || ready.openai; };
    box.isReady = function (m) { return !!ready[m]; };
    return box;
  }
  // Quality as a drop-down (owner, 1 Dec 2026); what each level means is in the hover text.
  function qualitySelect(id, value, onPick) {
    var s = select(id, [['standard', t('aimg.q.standard')], ['high', t('aimg.q.high')]], value === 'high' ? 'high' : 'standard', onPick);
    s.title = t('aimg.q.standard') + ': ' + t('aimg.q.standard.d') + ' ' + t('aimg.q.high') + ': ' + t('aimg.q.high.d');
    return s;
  }
  // The picture maker's logos and the drop-downs (format, quality, …) on one line.
  function aiSettings(makers, fields) { return h('div', { class: 'camp-aiset' }, [makers].concat(fields)); }

  // Plain words for a failed AI call: known codes translated, otherwise the server's own English sentence.
  function aiErrText(e) {
    var c = e && e.code;
    if (e && e.key) return t(e.key, e.vars);
    if (c === 'network') return t('srv.network');
    if (c === 'not_member' || c === 'no_token' || c === 'bad_token') return t('srv.access');
    if (companyErrText(c)) return companyErrText(c);
    if (c === 'not_deployed') return t('aimg.err.notDeployed');
    if (c === 'daily_limit') return t('aimg.err.limit');
    if (c === 'no_gemini_key' || c === 'gemini_key') return t('aimg.err.key');
    if (c === 'no_openai_key' || c === 'openai_key') return t('aimg.err.keyOpenai');
    if (c === 'openai_verify') return t('aimg.err.verify');
    if (c === 'openai_quota') return t('aimg.err.quotaOpenai');
    return (e && e.message) || t('common.errorText');
  }
  // The Generate window (owner, 1 Dec 2026) has two ways to make a picture:
  //  - "Describe it yourself": a description and up to 3 library pictures to start from (grouped by folder; a
  //    folder opens on a click, so the window stays short);
  //  - "Use picture styles": a product (optional), one option per style group, the values the texts need (the price
  //    when a price tag is chosen, the Georgian name when the picture shows it …; highlighted while empty), the
  //    person's own words → Claude writes the prompt from the recipe (api.composePrompt) → the person checks it.
  // Both: the maker logos, format and quality on one line. The window opens with the last choices.
  var aiMode = 'free';
  var aiSty = { product: '', picks: {}, mode: 'none', modeTouched: false, fields: {}, wish: '', prompt: '' };
  function openAiDialog() {
    if (!liveMode()) { toast(t('aimg.err.mock'), 'act'); return; }
    if (aiJob) { toast(t('aimg.busy'), 'act'); return; }
    var biz = libTarget(), remaining = null, go = null, aspectTouched = false;
    var o = { prompt: aiLast.prompt, aspect: aiLast.aspect, quality: aiLast.quality, refs: aiLast.refs.slice(), maker: lastMaker() };
    var makers = makerField('camp-ai-mk', o.maker, function (m) { o.maker = m; upd(); });
    var quota = h('p', { class: 'camp-note', 'aria-live': 'polite' }, t('aimg.quota.loading'));
    var aspect = select('camp-ai-aspect', api.pictureAspects.map(function (a) { return [a, styleLabelAspect(a)]; }), o.aspect, function (v) { o.aspect = v; aspectTouched = true; });
    var quality = qualitySelect('camp-ai-q', o.quality, function (v) { o.quality = v; });
    var modeBtns = {};
    var modeRow = h('div', { class: 'camp-chips camp-aimodes', role: 'group', 'aria-label': t('aimg.mode') }, ['free', 'styles'].map(function (m) {
      modeBtns[m] = h('button', { type: 'button', class: 'camp-filter', 'aria-pressed': 'false', onclick: function () { setMode(m); } }, t('aimg.mode.' + m));
      return modeBtns[m];
    }));
    var freeBox = h('div', {}), styBox = h('div', {}, h('p', { class: 'camp-note' }, t('aimg.st.loading')));

    // ---- Describe it yourself ----
    var ta = h('textarea', { id: 'camp-ai-prompt', class: 'camp-input camp-textarea camp-textarea--short', rows: '3', maxlength: '2000', placeholder: t('aimg.prompt.ph'), 'aria-describedby': 'camp-ai-prompt-hint' });
    ta.value = o.prompt;
    ta.addEventListener('input', function () { o.prompt = ta.value; upd(); });
    var refsBox = h('div', {}, h('p', { class: 'camp-note' }, t('aimg.loading')));
    append(freeBox, [field('aimg.prompt', ta, t('aimg.prompt.hint'), 'camp-ai-prompt'),
      h('fieldset', { class: 'camp-fieldset' }, [h('legend', { class: 'camp-label' }, t('aimg.refs', { max: AI_MAX_REFS })), refsBox])]);
    // The business's own pictures can be a starting point (a product photo, the logo). The folders are tabs on one
    // line (owner, 1 Dec 2026): a click shows that folder's pictures below, a second click hides them.
    api.listImages(biz).then(function (list) {
      var mine = list.filter(function (x) { return !x.sample && x.url; }), boxes = [];
      cacheImages(mine);
      o.refs = o.refs.filter(function (id) { return mine.some(function (x) { return x.id === id; }); });
      refsBox.innerHTML = '';
      if (!mine.length) { refsBox.appendChild(h('p', { class: 'camp-note' }, t('aimg.refs.none'))); return; }
      var chosenLine = h('p', { class: 'camp-hint', 'aria-live': 'polite' });
      function limit() {
        boxes.forEach(function (cb) { cb.disabled = !cb.checked && o.refs.length >= AI_MAX_REFS; });
        chosenLine.textContent = o.refs.length ? t('aimg.refs.chosen', { n: o.refs.length, max: AI_MAX_REFS,
          names: o.refs.map(function (id) { var im = imageById(id); return im ? im.title : ''; }).join(', ') }) : '';
      }
      function pick(im) {
        var id = 'camp-ai-ref-' + im.id;
        var cb = h('input', { type: 'checkbox', id: id, value: im.id, checked: o.refs.indexOf(im.id) !== -1 });
        cb.addEventListener('change', function () {
          o.refs = cb.checked ? o.refs.concat(im.id) : o.refs.filter(function (x) { return x !== im.id; });
          limit();
        });
        boxes.push(cb);
        return h('li', {}, h('label', { class: 'camp-aipick', for: id, title: im.title }, [cb, h('img', { src: im.url, alt: '', loading: 'lazy' }), h('span', { class: 'camp-aipick__name' }, im.title)]));
      }
      var folders = ['products', 'elements', 'uploads', 'ai'].map(function (f) {
        return { f: f, items: mine.filter(function (im) { return libPlace(im) === f; }) };
      }).filter(function (x) { return x.items.length; });
      var panel = h('div', { id: 'camp-ai-refs' }), tabs = {}, open = null;
      function show(f) {
        open = f;
        Object.keys(tabs).forEach(function (k) { tabs[k].setAttribute('aria-pressed', String(k === f)); });
        panel.innerHTML = ''; boxes = [];
        var fo = folders.filter(function (x) { return x.f === f; })[0];
        if (fo) panel.appendChild(h('ul', { class: 'camp-aipicks camp-aitabpanel' }, fo.items.map(pick)));
        limit();
      }
      refsBox.appendChild(h('p', { class: 'camp-hint' }, t('aimg.refs.hint')));
      refsBox.appendChild(h('div', { class: 'camp-chips camp-aitabs' }, folders.map(function (x) {
        tabs[x.f] = h('button', { type: 'button', class: 'camp-filter', 'aria-pressed': 'false', 'aria-controls': 'camp-ai-refs',
          onclick: function () { show(open === x.f ? null : x.f); } }, t('lf.f.' + x.f) + ' (' + x.items.length + ')');
        return tabs[x.f];
      })));
      refsBox.appendChild(panel);
      refsBox.appendChild(chosenLine);
      // Opens on the folder of a picture chosen last time, else all closed.
      var first = folders.filter(function (x) { return x.items.some(function (im) { return o.refs.indexOf(im.id) !== -1; }); })[0];
      show(first ? first.f : null);
    }).catch(function () { refsBox.innerHTML = ''; refsBox.appendChild(h('p', { class: 'camp-note' }, t('aimg.refs.none'))); });

    // ---- Use picture styles ----
    var sty = { ready: false, loading: false, ps: null, groups: [], styles: [], products: [] };
    var prodSel = null, nameSel = null, wish = null, finalBox = null, finalWrap = null, claudeBtn = null;
    var prodNote = h('div', { class: 'camp-aiprod' }), groupsBox = h('div', { class: 'camp-aigrid' }), fieldsBox = h('div', {});
    var styState = h('p', { class: 'camp-note', 'aria-live': 'polite' });
    function product() { return sty.products.filter(function (p) { return p.id === aiSty.product; })[0] || null; }
    function optionById(id) { return sty.styles.filter(function (s) { return s.id === id; })[0] || null; }
    // [{ group, option or null }] in group order, like the post composer.
    function chosen() {
      return sty.groups.map(function (g) {
        var s = optionById(aiSty.picks[g.id]);
        return { group: g, option: s && s.groupId === g.id ? s : null };
      });
    }
    function loadStyles() {
      if (sty.ready || sty.loading) return;
      sty.loading = true;
      Promise.all([api.getPictureSettings(biz), api.listStyleGroups(biz), api.listStyles(biz), api.listProducts(biz), api.listImages(biz)]).then(function (r) {
        sty.ps = r[0]; sty.groups = r[1];
        sty.styles = r[2].filter(function (s) { return s.active; });
        sty.products = r[3].filter(function (p) { return !p.sample; });
        cacheImages(r[2].map(function (s) { return s.image; }).filter(Boolean));
        cacheImages(r[4]);
        buildStyles();
      }, function (e) {
        styBox.innerHTML = '';
        styBox.appendChild(h('p', { class: 'camp-warn' }, errText(e) || t('common.errorText')));
      }).then(function () { sty.loading = false; });
    }
    function buildStyles() {
      styBox.innerHTML = '';
      if (!sty.ps || !String(sty.ps.template || '').trim() || !sty.groups.length) {
        styBox.appendChild(h('p', { class: 'camp-note' }, [t('aimg.st.none') + ' ', h('a', { class: 'camp-link', href: '#/styles' }, t('gen.toStyles'))]));
        upd();
        return;
      }
      if (aiSty.product && !product()) aiSty.product = '';
      prodSel = select('camp-ai-prod', [['', t('aimg.st.noProduct')]].concat(sty.products.map(function (p) {
        return [p.id, kaName(p) + (p.price != null ? ' · ' + priceText(p.price) + ' ₾' : '')];
      })), aiSty.product, function (v) { aiSty.product = v; fromProduct(false); changed(); });
      nameSel = select('camp-ai-name', [['none', t('aimg.st.noName')], ['overlay', t('gen.text.overlay')], ['ai', t('gen.text.ai')]], aiSty.mode, function (v) {
        aiSty.mode = v; aiSty.modeTouched = true; changed();
      });
      nameSel.title = t('gen.text.overlay') + ': ' + t('gen.text.overlay.d') + ' ' + t('gen.text.ai') + ': ' + t('gen.text.ai.d');
      wish = h('textarea', { id: 'camp-ai-wish', class: 'camp-input camp-textarea camp-textarea--short', rows: '3', maxlength: '2000', placeholder: t('aimg.st.wish.ph') });
      wish.value = aiSty.wish;
      wish.addEventListener('input', function () { aiSty.wish = wish.value; });
      claudeBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--primary camp-btn--small', onclick: writeWithClaude }, t('aimg.st.claude'));
      var asIsBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', onclick: useAsIs }, t('aimg.st.asIs'));
      finalBox = h('textarea', { id: 'camp-ai-final', class: 'camp-input camp-textarea camp-prompt', rows: '8', maxlength: '8000', spellcheck: 'false', 'aria-describedby': 'camp-ai-final-hint' });
      finalBox.value = aiSty.prompt;
      finalBox.addEventListener('input', function () { aiSty.prompt = finalBox.value; upd(); });
      finalWrap = field('aimg.st.final', finalBox, t('aimg.st.finalHint'), 'camp-ai-final');
      finalWrap.hidden = !aiSty.prompt;
      append(styBox, [
        h('div', { class: 'camp-aigrid' }, [field('aimg.st.product', prodSel, null, 'camp-ai-prod'), field('aimg.st.nameMode', nameSel, null, 'camp-ai-name')]),
        prodNote,
        h('p', { class: 'camp-label' }, t('aimg.st.groups')), groupsBox,
        fieldsBox,
        field('aimg.st.wish', wish, null, 'camp-ai-wish'),
        h('div', { class: 'camp-btnrow camp-aistbtns' }, [claudeBtn, asIsBtn]), styState,
        finalWrap
      ]);
      sty.ready = true;
      if (!aspectTouched && sty.ps.aspect && api.pictureAspects.indexOf(sty.ps.aspect) !== -1) { aspect.value = sty.ps.aspect; o.aspect = sty.ps.aspect; }
      fromProduct(true);
      drawGroups(); drawProduct(); drawFields(); upd();
    }
    // A product fills the values its texts need; the name on the picture follows the posts' choice until changed.
    // keep: only fill empty values (the window opened again with the last choices).
    function fromProduct(keep) {
      var p = product(), f = aiSty.fields;
      if (!p) {
        if (!keep) aiSty.fields = {};
        if (!aiSty.modeTouched) aiSty.mode = 'none';
      } else {
        var v = { price: p.price != null ? priceText(p.price) : '', nameKa: kaName(p) || '', nameEn: p.nameEn || '', type: p.aiNote || '' };
        Object.keys(v).forEach(function (k) { if (!keep || !String(f[k] || '').trim()) f[k] = v[k]; });
        if (!aiSty.modeTouched) aiSty.mode = genLast.mode;
      }
      if (nameSel) nameSel.value = aiSty.mode;
    }
    function drawProduct() {
      prodNote.innerHTML = '';
      var p = product();
      if (!p) return;
      if (p.imageId && imageById(p.imageId)) append(prodNote, [imageEl(p.imageId, 'camp-aithumb'), h('span', { class: 'camp-hint' }, t('aimg.st.photo'))]);
      else prodNote.appendChild(h('span', { class: 'camp-hint' }, t('aimg.st.noPhoto')));
    }
    function drawGroups() {
      groupsBox.innerHTML = '';
      sty.groups.forEach(function (g) {
        var opts = sty.styles.filter(function (s) { return s.groupId === g.id; });
        if (!opts.length) return;
        if (aiSty.picks[g.id] && !opts.some(function (s) { return s.id === aiSty.picks[g.id]; })) aiSty.picks[g.id] = '';
        var id = 'camp-ai-g-' + g.id, thumb = h('span', { class: 'camp-aipickrow__thumb' });
        function drawThumb() {
          thumb.innerHTML = '';
          var s = optionById(aiSty.picks[g.id]);
          if (s && s.imageId && imageById(s.imageId)) thumb.appendChild(imageEl(s.imageId, 'camp-aithumb'));
        }
        var sel = select(id, [['', t('aimg.st.noneOpt')]].concat(opts.map(function (s) { return [s.id, s.code + ' — ' + s.name]; })), aiSty.picks[g.id] || '', function (v) {
          aiSty.picks[g.id] = v; drawThumb(); changed();
        });
        drawThumb();
        groupsBox.appendChild(h('div', { class: 'camp-field' }, [h('label', { class: 'camp-label', for: id }, g.name), h('div', { class: 'camp-aipickrow' }, [sel, thumb])]));
      });
    }
    // The values the chosen texts need: the price when a price tag is chosen (or a product is), the Georgian name
    // when the picture shows the name; the English name and "what it is" help the picture maker. Needed ones are
    // marked, and highlighted while empty.
    function needs() {
      var p = product(), tag = chosen().some(function (c) { return c.option && groupKind(c.group) === 'price_tag'; });
      var list = [];
      if (tag || p) list.push({ k: 'price', label: 'aimg.st.price', need: tag, decimal: true });
      if (aiSty.mode !== 'none') list.push({ k: 'nameKa', label: 'aimg.st.nameKa', need: true });
      if (p || aiSty.mode !== 'none') list.push({ k: 'nameEn', label: 'aimg.st.nameEn', need: false });
      if (p) list.push({ k: 'type', label: 'aimg.st.type', need: false, ph: t('aimg.st.type.ph') });
      return list;
    }
    function missing() { return needs().filter(function (f) { return f.need && !String(aiSty.fields[f.k] || '').trim(); }); }
    function drawFields() {
      fieldsBox.innerHTML = '';
      var list = needs();
      fieldsBox.hidden = !list.length;
      if (!list.length) return;
      var grid = h('div', { class: 'camp-aigrid' });
      list.forEach(function (f) {
        var id = 'camp-ai-f-' + f.k;
        var inp = h('input', { type: 'text', id: id, class: 'camp-input', value: aiSty.fields[f.k] || '', maxlength: f.decimal ? '12' : '200', autocomplete: 'off',
          inputmode: f.decimal ? 'decimal' : null, placeholder: f.ph || null });
        var wrap = h('div', { class: 'camp-field' }, [h('label', { class: 'camp-label', for: id }, [t(f.label), f.need ? h('span', { class: 'camp-need__tag' }, t('aimg.st.needed')) : null]), inp]);
        function mark() { wrap.classList.toggle('camp-need', !!(f.need && !inp.value.trim())); }
        inp.addEventListener('input', function () { aiSty.fields[f.k] = inp.value; mark(); changed(true); });
        mark();
        grid.appendChild(wrap);
      });
      append(fieldsBox, [h('p', { class: 'camp-label' }, t('aimg.st.fields')), grid]);
    }
    // After any change of the choices: the fields again, and a note when a prompt was already written for older choices.
    function changed(typing) {
      if (!typing) { drawProduct(); drawFields(); }
      if (finalBox && finalBox.value.trim()) styState.textContent = t('aimg.st.changed');
      upd();
    }
    // The recipe filled with the chosen options and the values (assemblePrompt, as for posts).
    function draft() {
      var f = aiSty.fields, num = parseFloat(String(f.price || '').replace(',', '.'));
      var p = { nameEn: String(f.nameEn || '').trim(), displayName: String(f.nameKa || '').trim(), name: String(f.nameKa || f.nameEn || '').trim(),
        aiNote: String(f.type || '').trim(), price: isFinite(num) ? num : null };
      return assemblePrompt(sty.ps, chosen(), p, aiSty.mode === 'ai' ? 'ai' : 'overlay');
    }
    function attachments() { var p = product(); return refsFor(p ? p.imageId : null, chosen()); }
    // What Claude must leave out: values the person left empty.
    function emptyList() {
      var p = product(), f = aiSty.fields, out = [];
      if (!p || !p.imageId) out.push('product photo');
      if (!String(f.price || '').trim()) out.push('price');
      if (aiSty.mode === 'none') out.push('name on the picture');
      else if (!String(f.nameKa || '').trim()) out.push('Georgian name');
      return out;
    }
    function firstMissing() {
      var m = missing();
      if (!m.length) return false;
      styState.textContent = t('aimg.st.fillFirst');
      var el = document.getElementById('camp-ai-f-' + m[0].k);
      if (el) el.focus();
      return true;
    }
    function setFinal(text) {
      finalBox.value = text; aiSty.prompt = text;
      finalWrap.hidden = false;
      upd();
    }
    function writeWithClaude() {
      if (firstMissing()) return;
      var a = attachments();
      claudeBtn.disabled = true;
      styState.textContent = t('aimg.st.writing');
      api.composePrompt(biz, { draft: draft(), wish: (wish.value || '').trim(), attached: a.said, empty: emptyList() }).then(function (r) {
        setFinal(r.prompt);
        styState.textContent = t('aimg.st.done');
        finalBox.focus();
      }, function (e) { styState.textContent = styErrText(e); }).then(function () { claudeBtn.disabled = false; upd(); });
    }
    function useAsIs() {
      if (firstMissing()) return;
      var a = attachments();
      setFinal(draft() + (a.line ? '\n\n' + a.line : ''));
      styState.textContent = t('aimg.st.asIsDone');
    }

    function setMode(m) {
      aiMode = m;
      Object.keys(modeBtns).forEach(function (k) { modeBtns[k].setAttribute('aria-pressed', String(k === m)); });
      freeBox.hidden = m !== 'free';
      styBox.hidden = m !== 'styles';
      if (m === 'styles') loadStyles();
      upd();
    }
    function upd() {
      if (!go) return;
      var ok = remaining > 0 && makers.isReady(o.maker);
      if (aiMode === 'free') ok = ok && o.prompt.replace(/\s+/g, ' ').trim().length >= 3;
      else ok = ok && sty.ready && !!finalBox && finalBox.value.trim().length >= 3 && !missing().length;
      go.disabled = !ok;
    }

    api.aiImageStatus(biz).then(function (r) {
      remaining = r.remaining;
      o.maker = makers.setReady(r.makers) || o.maker;
      quota.textContent = !makers.anyReady() ? t('aimg.maker.none') : r.remaining > 0 ? t('aimg.quota', { n: r.remaining, limit: r.limit }) : t('aimg.err.limit');
      if (r.remaining <= 0 || !makers.anyReady()) quota.className = 'camp-warn';
      upd();
    }).catch(function (e) { quota.textContent = aiErrText(e); quota.className = 'camp-warn'; });

    openDialog({
      title: t('aimg.title'), wide: true,
      body: h('div', {}, [modeRow, aiSettings(makers, [field('aimg.aspect', aspect, null, 'camp-ai-aspect'), field('aimg.quality', quality, null, 'camp-ai-q')]), quota, freeBox, styBox]),
      actions: [{ label: t('aimg.go'), value: 'go', disabled: true }],
      onOpen: function (dlg, btns) { go = btns.go; setMode(aiMode); if (aiMode === 'free') ta.focus(); }
    }).then(function (v) {
      if (v !== 'go') return;
      if (aiMode === 'free') { runAi(biz, o); return; }
      // The attached-pictures line is made again for the choices of this moment (they may have changed after Claude wrote).
      var a = attachments(), p = product(), opts = chosen().filter(function (c) { return c.option; });
      var text = finalBox.value.replace(/\n*ATTACHED PICTURES, in this order:[^\n]*\s*$/, '').trim() + (a.line ? '\n\n' + a.line : '');
      var nc = opts.filter(function (c) { return c.group.nameColor; })[0];
      var codes = opts.map(function (c) { return c.option.code; }).join('/') || '-';
      runStyles(biz, o, {
        prompt: text, refs: a.refs,
        title: 'Styles: ' + codes + (p ? ' · ' + kaName(p) : ''),
        name: aiSty.mode === 'overlay' ? String(aiSty.fields.nameKa || '').trim() : '',
        color: nc && /^#[0-9a-f]{6}$/i.test(nc.option.textColor || '') ? nc.option.textColor : null
      });
    });
  }
  // A picture from the styles: made in the background like runAi; with "added afterwards" the exact Georgian name is
  // written on a copy (nameOnPicture, as for posts). s: { prompt, refs, title, name, color }.
  function runStyles(biz, o, s) {
    aiLast.aspect = o.aspect; aiLast.quality = o.quality;
    rememberMaker(o.maker);
    aiJob = { business: biz }; libSync();
    toast(t('aimg.started'));
    roomForAi().then(function () {
      return api.generateImage(biz, { prompt: s.prompt, aspect: o.aspect, quality: o.quality, maker: o.maker, refs: s.refs, title: s.title });
    }).then(function (r) {
      cacheImages([r.image]);
      if (!s.name) return r;
      return nameOnPicture(r.image, s.name, s.color).then(function (file) {
        return api.uploadImage(biz, file, { folder: 'ai', source: 'ai' }, { title: 'Picture: ' + s.name });
      }).then(function (im) { cacheImages([im]); return { image: im, remaining: r.remaining, limit: r.limit }; }, function () { return r; });
    }).then(function (r) {
      aiJob = null; libSync();
      if (libView && !stale(libView.tok)) libView.load();
      showAiResult(r);
    }, function (e) {
      aiJob = null; libSync();
      openDialog({ title: t('aimg.err.title'), body: h('p', {}, aiErrText(e)), cancelLabel: 'common.close', actions: [{ label: t('aimg.edit'), value: 'edit' }] })
        .then(function (v) { if (v === 'edit') openAiDialog(); });
    });
  }
  // Makes the picture in the background (10-30 s); the result opens wherever the user is by then.
  function runAi(biz, o) {
    aiLast = { prompt: o.prompt, aspect: o.aspect, quality: o.quality, refs: o.refs.slice() };
    rememberMaker(o.maker);
    aiJob = { business: biz }; libSync();
    toast(t('aimg.started'));
    roomForAi().then(function () { return api.generateImage(biz, o); }).then(function (r) {
      aiJob = null; libSync();
      cacheImages([r.image]);
      if (libView && !stale(libView.tok)) libView.load();
      showAiResult(r);
    }, function (e) {
      aiJob = null; libSync();
      openDialog({ title: t('aimg.err.title'), body: h('p', {}, aiErrText(e)), cancelLabel: 'common.close', actions: [{ label: t('aimg.edit'), value: 'edit' }] })
        .then(function (v) { if (v === 'edit') openAiDialog(); });
    });
  }
  // The picture is already saved; the user can keep it, delete it or make another.
  function showAiResult(r) {
    var im = r.image;
    openDialog({
      title: t('aimg.done.title'), wide: true,
      body: h('div', { class: 'camp-airesult' }, [
        h('img', { class: 'camp-airesult__img', src: im.url, alt: im.title, width: String(im.width || 1024), height: String(im.height || 1024) }),
        h('p', {}, t('aimg.done.saved')),
        h('p', { class: 'camp-note' }, t('aimg.quota', { n: r.remaining, limit: r.limit }))
      ]),
      cancelLabel: 'aimg.close',
      actions: [{ label: t('common.delete'), value: 'delete', kind: 'danger' }, { label: t('aimg.again'), value: 'again' }]
    }).then(function (v) {
      if (v === 'again') openAiDialog();
      if (v !== 'delete') return;
      api.deleteImage(im.id).then(function () {
        delete imageCache[im.id];
        toast(t('aimg.deleted'));
        if (libView && !stale(libView.tok)) libView.load();
      }).catch(function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); });
    });
  }
  // Settings: asks the server whether Gemini accepts the key (nothing is made, nothing is paid).
  function testGemini(btn) {
    btn.disabled = true;
    api.aiTest(ctx.business).then(function (r) { btn.disabled = false; toast(t('aimg.test.ok', { model: r.model })); },
      function (e) { btn.disabled = false; toast(aiErrText(e), 'act'); });
  }
  // "Choose from library": one of the business's own uploads (not the samples). Resolves with its id, or null.
  function chooseLibraryImage(biz, current) {
    return api.listImages(biz).then(function (list) {
      cacheImages(list);
      var mine = list.filter(function (x) { return !x.sample && x.url; }), useBtn = null;
      var pick = mine.some(function (x) { return x.id === current; }) ? current : '';
      var body = !mine.length ? h('p', { class: 'camp-note' }, t('pd.lib.none')) : h('ul', { class: 'camp-aipicks' }, mine.map(function (im) {
        var id = 'camp-lp-' + im.id;
        var r = h('input', { type: 'radio', name: 'camp-lp', id: id, value: im.id, checked: im.id === pick });
        r.addEventListener('change', function () { pick = im.id; if (useBtn) useBtn.disabled = false; });
        return h('li', {}, h('label', { class: 'camp-aipick', for: id, title: im.title }, [r, h('img', { src: im.url, alt: '', loading: 'lazy' }), h('span', { class: 'camp-aipick__name' }, im.title)]));
      }));
      return openDialog({
        title: t('pd.lib.title'), wide: true, body: body,
        actions: mine.length ? [{ label: t('pd.lib.use'), value: 'use', disabled: !pick }] : [],
        onOpen: function (dlg, btns) { useBtn = btns.use || null; }
      }).then(function (v) { return v === 'use' && pick ? pick : null; });
    });
  }

  /* ---------------------------------------------------------------------
     9b. Picture styles (live only, 6 Nov 2026; made simpler 30 Nov 2026, owner): groups of options
         (frames, price tags, backgrounds, logo versions ...) that the post-picture generator combines
         with each product, and under "Advanced" the recipe (prompt template) that puts them together.
         Each option is a description and an example picture. The owner writes the description in
         their own words; "Improve with Claude" makes it precise in the style of the group's other
         options and saves it (Undo brings the earlier text back); "Make picture" has Gemini or ChatGPT
         draw only that element, saved in Library → Elements, and the owner decides whether the option
         uses it. Upload and Choose from library stay. The groups are data too (ads_style_groups).
         The one-time Excel import and the bulk "Upload style pictures" were removed on 30 Nov 2026.
     --------------------------------------------------------------------- */
  function styleNo(code) { var m = /^[A-Za-z](\d{1,2})$/.exec(code || ''); return m ? parseInt(m[1], 10) : 0; }
  function styleLabelAspect(a) { return a === '3:4' ? t('sty.aspect.3x4') : a === '4:3' ? t('sty.aspect.4x3') : t('aimg.aspect.' + a.replace(':', 'x')); }
  // Style codes compare by letter and number: "f02" = "F2". '' when it is not a code.
  function styleKey(code) {
    var m = /^([A-Za-z])(\d{1,2})$/.exec(String(code || '').trim());
    return m ? m[1].toUpperCase() + parseInt(m[2], 10) : '';
  }
  // Token suggested from a group name: capitals, digits and _, starting with a letter, max 20.
  function tokenFrom(name) {
    return String(name || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^[^A-Z]+/, '').slice(0, 20).replace(/_+$/, '');
  }
  // Letter for a group: the wished one when free, else the first free letter A-Z ('' when all are used).
  function freePrefix(groups, wish, self) {
    var used = groups.filter(function (g) { return g !== self; }).map(function (g) { return g.prefix; });
    wish = String(wish || '').toUpperCase();
    if (/^[A-Z]$/.test(wish) && used.indexOf(wish) === -1) return wish;
    for (var c = 65; c <= 90; c++) if (used.indexOf(String.fromCharCode(c)) === -1) return String.fromCharCode(c);
    return '';
  }
  // A group's fields checked before saving: '' when fine, else the reason. self: the group being edited.
  function groupProblem(groups, v, self) {
    var token = String(v.token || '').trim().toUpperCase(), prefix = String(v.prefix || '').trim().toUpperCase();
    if (!String(v.name || '').trim()) return t('sty.grp.err.name');
    if (!/^[A-Z][A-Z0-9_]{0,19}$/.test(token)) return t('sty.grp.err.token');
    if (api.reservedTokens.indexOf(token) !== -1) return t('sty.grp.err.reserved', { token: token });
    if (groups.some(function (g) { return g !== self && g.token === token; })) return t('sty.grp.err.tokenTaken', { token: token });
    if (!/^[A-Z]$/.test(prefix)) return t('sty.grp.err.prefix');
    if (groups.some(function (g) { return g !== self && g.prefix === prefix; })) return t('sty.grp.err.prefixTaken', { prefix: prefix });
    return '';
  }

  // What a group is for, from its token: the owner's first groups FRAME / TAG / BG, and LOGO (30 Nov 2026).
  // The server reads the same tokens when Claude writes a text (ads-generate-image, GROUP_KINDS).
  var GROUP_KIND = { FRAME: 'frame', TAG: 'price_tag', BG: 'background', LOGO: 'logo' };
  function groupKind(g) { return GROUP_KIND[String((g && g.token) || '').toUpperCase()] || 'other'; }
  // The example picture of an option shows only that element, so the post-picture AI can copy its look.
  // English on purpose (picture makers follow English best). A price is written 00.00: an example never
  // shows a real-looking price that could be copied into an ad.
  var SAMPLE_TEXT = {
    frame: 'Show ONLY this frame design, at full size over the whole picture. Inside the frame: a plain light grey (#EDEDED) area - no product, no photo, no people. Every banner and price area stays empty: no letters, no numbers.',
    price_tag: 'Show ONLY this price tag, large and centred on a plain light grey (#EDEDED) background, nothing else. Write the price as 00.00 so the example never shows a real price.',
    background: 'Show ONLY this background as an empty scene: no product, no packaging, no people, no text, no frame, no price tag. Keep the middle calm and free where a product will stand later.',
    logo: 'Show ONLY this version of the logo in picture 1, centred on a plain background, about 60% of the picture width. Keep the shapes, letters and proportions of the logo in picture 1 exactly; change only what the element description asks. No other text or objects.',
    other: 'Show ONLY this element, centred on a plain light grey (#EDEDED) background, nothing else.'
  };
  function samplePrompt(kind, text, company, fromPicture) {
    var desc = String(text || '').split('{PRICE}').join('00.00').replace(/\{(NAME|KA|TYPE)\}/g, '').replace(/\s+/g, ' ').trim();
    return 'Make an example picture of one design element for the advertising pictures of "' + company + '". ' +
      'It will be given to an image AI as a style example, so it shows the element clearly and nothing else.\n\n' +
      SAMPLE_TEXT[kind] + '\n\nELEMENT: ' + desc +
      (fromPicture && kind !== 'logo' ? '\n\nStart from picture 1: keep what fits the element description and change what it asks.' : '') +
      '\n\nNo watermark, no signature, no extra text.';
  }
  // Shape of an example: frames and backgrounds like the post pictures, the other elements square.
  function sampleAspect(kind, ps) {
    var a = ps && api.pictureAspects.indexOf(ps.aspect) !== -1 ? ps.aspect : '3:4';
    return kind === 'frame' || kind === 'background' ? a : '1:1';
  }
  // The recipe gets "LOGO: {LOGO}" after its price-tag line (or at the end), so a chosen logo option reaches
  // the picture maker. Unchanged when {LOGO} is already in it or the recipe is empty.
  function withLogoLine(tpl) {
    tpl = String(tpl || '');
    if (/\{LOGO\}/.test(tpl) || !tpl.trim()) return tpl;
    var lines = tpl.split('\n'), at = -1;
    lines.forEach(function (l, i) { if (l.indexOf('{TAG}') !== -1) at = i; });
    if (at === -1) return tpl.replace(/\s+$/, '') + '\n\nLOGO: {LOGO}';
    lines.splice(at + 1, 0, '', 'LOGO: {LOGO}');
    return lines.join('\n');
  }
  // Claude's answers in plain words (the same texts as in Messaging), else the picture makers' ones.
  function styErrText(e) {
    var c = e && e.code;
    if (c === 'no_claude_key' || c === 'claude_key') return t('msg.err.claudeKey');
    if (c === 'claude_credit') return t('msg.err.claudeCredit');
    if (c === 'claude_busy' || c === 'claude_network' || c === 'no_text') return t('sty.ai.err.claude');
    if (c === 'claude_error') return t('sty.ai.err.claude') + ' ' + ((e && e.message) || '');
    return aiErrText(e);
  }

  // Picture styles belong to one company (ADS-36). The Company filter shows another company's styles; it
  // starts at the top-bar company and goes back to it when the top-bar company changes.
  var styCompany = null;
  function styBiz() { return styCompany && settings.businesses.some(function (b) { return b.id === styCompany; }) ? styCompany : ctx.business; }
  var styBusy = {}; // saved option id -> true while Claude or a picture maker works on it (one job per option)
  function viewStyles(tok) {
    var live = liveMode(), ps = null, groups = [], styles = [], loaded = false, seq = 0;
    var colorFields = []; // [{ groupId, el }]: an option's colour field shows only in the name-colour group
    var tokensHint = null, colourBox = null, groupsBox = null, noGroups = null, addGroupBtn = null, logoBtn = null, tplBox = null;
    var body = h('div', {}, live ? skeleton(4) : null);
    render(h('div', { class: 'camp-styles' }, [
      pageHead('sty.nav'),
      h('p', { class: 'camp-note' }, t('sty.intro')),
      settings.businesses.length > 1 ? h('div', { class: 'camp-cofilter' }, [
        h('label', { class: 'camp-label', for: 'camp-sty-co' }, t('co.filter')),
        select('camp-sty-co', settings.businesses.map(function (b) { return [b.id, b.name + (b.id === ctx.business ? ' ' + t('co.filter.this') : '')]; }), styBiz(), function (v) {
          styCompany = v === ctx.business ? null : v; route();
        })]) : null,
      live ? null : h('p', { class: 'camp-warn' }, t('sty.mock')),
      body
    ]), 'sty.nav');
    if (!live) return;
    load();

    function load() {
      Promise.all([api.getPictureSettings(styBiz()), api.listStyleGroups(styBiz()), api.listStyles(styBiz())]).then(function (r) {
        if (stale(tok)) return;
        ps = r[0]; groups = r[1]; styles = r[2]; loaded = true;
        cacheImages(styles.map(function (s) { return s.image; }).filter(Boolean));
        draw();
      }).catch(function (e) {
        if (stale(tok)) return;
        loaded = false;
        body.innerHTML = '';
        body.appendChild(h('div', { class: 'camp-warn', role: 'alert' }, [h('p', {}, errText(e) || t('common.errorText')),
          h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { body.innerHTML = ''; body.appendChild(skeleton(4)); load(); } }, t('common.retry'))]));
      });
    }
    function groupById(id) { return groups.filter(function (g) { return g.id === id; })[0] || null; }
    function companyName() { var b = settings.businesses.filter(function (x) { return x.id === styBiz(); })[0]; return (b && b.name) || ''; }
    // The groups first, then "Add a Logo group" / "Add a group", then the recipe folded under "Advanced".
    function draw() {
      body.innerHTML = ''; colorFields = [];
      tokensHint = h('p', { class: 'camp-hint camp-tokens' });
      colourBox = h('div', {});
      noGroups = h('p', { class: 'camp-note' }, t('sty.groups.none'));
      groupsBox = h('div', {}, noGroups);
      logoBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: addLogoGroup }, t('sty.logo.add'));
      addGroupBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { if (loaded) addGroup(); } }, t('sty.grp.add'));
      body.appendChild(groupsBox);
      body.appendChild(h('div', { class: 'camp-btnrow camp-addgroup' }, [logoBtn, addGroupBtn]));
      body.appendChild(h('details', { class: 'camp-card camp-sty-adv' }, [
        h('summary', { class: 'camp-sty-adv__sum' }, t('sty.adv')),
        h('p', { class: 'camp-hint' }, t('sty.adv.hint')),
        templateCard(), colourBox
      ]));
      groups.forEach(function (g) { groupsBox.appendChild(groupSection(g)); });
      syncMeta();
    }
    // After a group change: the group tokens line, the name-colour choice, the colour fields, the empty note.
    function syncMeta() {
      tokensHint.textContent = t('sty.tpl.groupTokens', { groups: groups.length
        ? groups.map(function (g) { return '{' + g.token + '} ' + g.name; }).join(' · ') : t('sty.tpl.noGroups') });
      drawColour();
      syncColourFields();
      noGroups.hidden = !!groups.length;
      logoBtn.hidden = groups.some(function (g) { return g.token === 'LOGO'; });
    }
    function syncColourFields() {
      colorFields.forEach(function (c) { var g = groupById(c.groupId); c.el.hidden = !(g && g.nameColor); });
    }
    function templateCard() {
      var s = ps || { template: '', rules: '', textAi: '', textOverlay: '', aspect: '3:4' };
      // maxlength = the database limits (0029: template 8000, rules 4000, the two texts 2000)
      function box(id, key, rows, max) { return h('textarea', { id: id, class: 'camp-input camp-textarea', rows: String(rows), maxlength: String(max), spellcheck: 'false', lang: 'en' }, s[key] || ''); }
      var tpl = box('camp-sty-tpl', 'template', 10, 8000), rulesBox = box('camp-sty-rules', 'rules', 4, 4000), tAi = box('camp-sty-tai', 'textAi', 3, 2000), tOv = box('camp-sty-tov', 'textOverlay', 3, 2000);
      tplBox = tpl;
      var aspects = api.pictureAspects;
      var aspect = select('camp-sty-aspect', aspects.map(function (a) { return [a, styleLabelAspect(a)]; }), aspects.indexOf(s.aspect) !== -1 ? s.aspect : '3:4', function () {});
      var save = h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function () {
        save.disabled = true;
        api.savePictureSettings(styBiz(), { template: tpl.value, rules: rulesBox.value, textAi: tAi.value, textOverlay: tOv.value, aspect: aspect.value })
          .then(function (r) { ps = r; toast(t('sty.tpl.saved')); }, function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); })
          .then(function () { save.disabled = false; });
      } }, t('sty.tpl.save'));
      return h('section', { class: 'camp-sty-tpl', 'aria-labelledby': 'camp-sty-tpl-h' }, [
        h('h2', { class: 'camp-h2', id: 'camp-sty-tpl-h' }, t('sty.tpl')),
        h('p', { class: 'camp-hint camp-tokens' }, t('sty.tpl.tokens')), tokensHint,
        field('sty.tpl.master', tpl, null, 'camp-sty-tpl'), field('sty.tpl.rules', rulesBox, null, 'camp-sty-rules'),
        field('sty.tpl.textAi', tAi, null, 'camp-sty-tai'), field('sty.tpl.textOverlay', tOv, null, 'camp-sty-tov'),
        field('sty.tpl.aspect', aspect, null, 'camp-sty-aspect'),
        h('div', { class: 'camp-btnrow' }, save)
      ]);
    }
    // "Name colour on the picture comes from: <group>", one group at most.
    function drawColour() {
      colourBox.innerHTML = '';
      if (!groups.length) return;
      var cur = groups.filter(function (g) { return g.nameColor; })[0];
      var sel = select('camp-sty-nc', [['', t('sty.color.none')]].concat(groups.map(function (g) { return [g.id, g.name + ' {' + g.token + '}']; })), cur ? cur.id : '', function () {});
      sel.setAttribute('aria-describedby', 'camp-sty-nc-hint');
      var save = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { setNameColour(sel.value, save); } }, t('sty.color.save'));
      colourBox.appendChild(h('section', { class: 'camp-sty-tpl', 'aria-labelledby': 'camp-sty-nc-h' }, [
        h('h2', { class: 'camp-h2', id: 'camp-sty-nc-h' }, t('sty.color.title')),
        field('sty.color.from', sel, t('sty.color.hint'), 'camp-sty-nc'),
        h('div', { class: 'camp-btnrow' }, save)
      ]));
    }
    // The old group is switched off first, then the new one on, so two are never on together.
    function setNameColour(id, btn) {
      btn.disabled = true;
      var steps = groups.filter(function (g) { return g.nameColor && g.id !== id; }).map(function (g) {
        return function () { return api.saveStyleGroup({ id: g.id, nameColor: false }).then(function () { g.nameColor = false; }); };
      });
      var on = id ? groupById(id) : null;
      if (on && !on.nameColor) steps.push(function () { return api.saveStyleGroup({ id: on.id, nameColor: true }).then(function () { on.nameColor = true; }); });
      steps.reduce(function (p, fn) { return p.then(fn); }, Promise.resolve())
        .then(function () { toast(t('sty.color.saved')); }, function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); })
        .then(function () { btn.disabled = false; if (!stale(tok)) syncColourFields(); });
    }
    // A group: heading + its token, letter and picture kind; "Edit group" (Save, Delete); its option cards;
    // "Add <group>": a description in the person's own words, written precisely by Claude (or kept as typed).
    function groupSection(g) {
      var pre = 'camp-sty-g' + (++seq);
      var heading = h('h2', { class: 'camp-h2 camp-grouphead', id: pre + '-h', tabindex: '-1' }), meta = h('p', { class: 'camp-hint camp-grouphead__meta' });
      var grid = h('div', { class: 'camp-stylegrid' }), empty = h('p', { class: 'camp-note' }, t('sty.none'));
      var name = h('input', { type: 'text', id: pre + '-name', class: 'camp-input', value: g.name, maxlength: '60', autocomplete: 'off' });
      var token = h('input', { type: 'text', id: pre + '-token', class: 'camp-input camp-input--caps', value: g.token, maxlength: '20', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': pre + '-token-hint' });
      var prefix = h('input', { type: 'text', id: pre + '-prefix', class: 'camp-input camp-input--caps', value: g.prefix, maxlength: '1', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': pre + '-prefix-hint' });
      var kind = select(pre + '-kind', [['element', t('sty.grp.kind.element')], ['picture', t('sty.grp.kind.picture')]], g.pictureKind, function () {});
      var err = h('p', { class: 'camp-hint camp-hint--warn', role: 'alert' });
      var saveBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: save }, t('sty.grp.save'));
      var delBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--danger-ghost', onclick: del }, t('sty.grp.delete'));
      var addBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { addOption(); } });
      var section = h('section', { class: 'camp-card', 'aria-labelledby': pre + '-h' }, [
        heading, meta,
        h('details', { class: 'camp-details camp-grouphead__edit' }, [h('summary', {}, t('sty.grp.edit')), h('div', { class: 'camp-grouphead__form' }, [
          h('div', { class: 'camp-row' }, [field('sty.grp.name', name, null, pre + '-name'), field('sty.grp.kind', kind, null, pre + '-kind')]),
          h('div', { class: 'camp-row' }, [field('sty.grp.token', token, t('sty.grp.token.hint'), pre + '-token'), field('sty.grp.prefix', prefix, t('sty.grp.prefix.hint'), pre + '-prefix')]),
          err, h('div', { class: 'camp-btnrow' }, [saveBtn, delBtn])
        ])]),
        empty, grid, h('div', { class: 'camp-btnrow' }, addBtn)
      ]);
      var mine = styles.filter(function (s) { return s.groupId === g.id; });
      mine.forEach(function (s) { grid.appendChild(styleCard(s, g, addBtn).el); });
      empty.hidden = !!mine.length;
      head();
      return section;

      function head() {
        heading.textContent = g.name;
        meta.textContent = t('sty.grp.meta', { token: '{' + g.token + '}', prefix: g.prefix, kind: t('sty.grp.kindShort.' + g.pictureKind) });
        addBtn.textContent = t('sty.opt.add', { name: g.name });
      }
      function addCard(s) {
        var card = styleCard(s, g, addBtn);
        grid.appendChild(card.el); empty.hidden = true;
        return card;
      }
      // "Add <group>": the person's own words -> Claude writes the name and the text -> saved -> "Make picture"
      // opens for it. "Add without Claude" makes an unsaved card with the words as its text, as before.
      function addOption() {
        var words = h('textarea', { id: pre + '-new', class: 'camp-input camp-textarea', rows: '5', maxlength: '3000', 'aria-describedby': pre + '-new-hint' });
        var state = h('p', { class: 'camp-note', 'aria-live': 'polite' });
        var created = null;
        openDialog({
          title: t('sty.add.title', { name: g.name }), wide: true,
          body: h('div', {}, [field('sty.add.words', words, t('sty.add.hint'), pre + '-new'), state]),
          actions: [{ label: t('sty.add.own'), value: 'own', kind: 'ghost' }, { label: t('sty.add.claude'), value: 'claude' }],
          onOpen: function () { words.focus(); },
          onAction: function (v) {
            if (v === 'own') return true;
            var text = words.value.trim();
            if (text.length < 3) { state.textContent = t('sty.ai.needWords'); words.focus(); return false; }
            state.textContent = t('sty.add.writing');
            return api.improveStyle(styBiz(), { groupId: g.id, styleId: null, words: text }).then(function (r) {
              var sort = styles.reduce(function (a, s) { return s.groupId === g.id ? Math.max(a, s.sort) : a; }, 0) + 1;
              return api.saveStyle({ business: styBiz(), groupId: g.id, code: nextCode(g.prefix), name: r.name || t('sty.add.noName'), prompt: r.prompt, active: true, sort: sort });
            }).then(function (s) { created = s; return true; }, function (e) { state.textContent = styErrText(e); return false; });
          }
        }).then(function (v) {
          if (stale(tok)) return;
          if (v === 'own') {
            var sort = styles.reduce(function (a, s) { return s.groupId === g.id ? Math.max(a, s.sort) : a; }, 0) + 1;
            var s = { id: null, business: styBiz(), groupId: g.id, code: nextCode(g.prefix), name: '', prompt: words.value.trim(), imageId: null, textColor: null, active: true, sort: sort };
            styles.push(s);
            addCard(s).focusName();
            return;
          }
          if (v === 'claude' && created) {
            styles.push(created);
            var card = addCard(created);
            toast(t('sty.add.done', { code: created.code }));
            pictureDialog(g, created, card);
          }
        });
      }
      function save() {
        var v = { name: name.value, token: token.value, prefix: prefix.value }, bad = groupProblem(groups, v, g);
        err.textContent = bad;
        if (bad) return;
        saveBtn.disabled = true;
        api.saveStyleGroup({ id: g.id, name: v.name, token: v.token, prefix: v.prefix, pictureKind: kind.value }).then(function (r) {
          Object.keys(r).forEach(function (k) { g[k] = r[k]; });
          name.value = g.name; token.value = g.token; prefix.value = g.prefix;
          head(); syncMeta();
          toast(t('sty.grp.saved', { name: g.name }));
        }, function (e) { err.textContent = errText(e); }).then(function () { saveBtn.disabled = false; });
      }
      function del() {
        var n = styles.filter(function (s) { return s.groupId === g.id && s.id; }).length;
        confirmDialog({ title: t('sty.grp.del.title'), message: t('sty.grp.del.text', { name: g.name, n: n }), confirmLabel: t('sty.grp.delete'), danger: true }).then(function (ok) {
          if (!ok) return;
          api.deleteStyleGroup(g.id).then(function () {
            groups.splice(groups.indexOf(g), 1);
            styles = styles.filter(function (s) { return s.groupId !== g.id; });
            section.remove(); syncMeta(); addGroupBtn.focus();
            toast(t('sty.grp.deleted', { name: g.name }));
          }, function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); });
        });
      }
    }
    // Next free code of a group: its letter + the highest number in use + 1 (F6 after F1-F5).
    function nextCode(letter) {
      var n = 0;
      styles.forEach(function (s) { if (String(s.code || '').charAt(0).toUpperCase() === letter) n = Math.max(n, styleNo(s.code)); });
      return letter + (n + 1);
    }
    // One option: example picture (Make picture, Upload, Choose from library, Remove), code, name, description
    // (Improve with Claude, Undo), (name-colour group) colour, active; Save, Delete. Picture changes of a saved
    // option are saved at once; a new option keeps them until Save. Returns { el, setPicture, busy, focusName }.
    function styleCard(s, g, addBtn) {
      var pre = 'camp-sty-o' + (++seq), imageId = s.imageId, undoText = null;
      var head = h('h3', { class: 'camp-style__title', id: pre + '-h' });
      var code = h('input', { type: 'text', id: pre + '-code', class: 'camp-input camp-input--caps', value: s.code, maxlength: '3', autocomplete: 'off', spellcheck: 'false' });
      var name = h('input', { type: 'text', id: pre + '-name', class: 'camp-input', value: s.name, maxlength: '80', autocomplete: 'off' });
      var prompt = h('textarea', { id: pre + '-prompt', class: 'camp-input camp-textarea', rows: '5', maxlength: '3000', spellcheck: 'false' }, s.prompt);
      var color = h('input', { type: 'color', id: pre + '-color', class: 'camp-color', value: /^#[0-9a-f]{6}$/i.test(s.textColor || '') ? s.textColor.toLowerCase() : NAME_COLOR.toLowerCase() });
      var colorHex = h('span', { class: 'camp-color__hex', 'aria-hidden': 'true' }, color.value.toUpperCase());
      color.addEventListener('input', function () { colorHex.textContent = color.value.toUpperCase(); });
      // Ticked (the default): the colour follows the banner of each finished picture (white on dark, green on light).
      var auto = h('input', { type: 'checkbox', id: pre + '-auto', checked: !/^#[0-9a-f]{6}$/i.test(s.textColor || '') });
      function autoSync() { color.disabled = auto.checked; colorHex.hidden = auto.checked; }
      auto.addEventListener('change', autoSync); autoSync();
      var colorField = h('div', { class: 'camp-field' }, [h('label', { class: 'camp-label', for: pre + '-color' }, t('sty.color')),
        h('span', { class: 'camp-color__row' }, [h('label', { class: 'camp-option camp-option--inline', for: pre + '-auto' }, [auto, h('span', {}, t('sty.colorAuto'))]), color, colorHex])]);
      colorFields.push({ groupId: g.id, el: colorField });
      colorField.hidden = !g.nameColor;
      var active = h('input', { type: 'checkbox', id: pre + '-active', checked: s.active !== false });
      var pic = h('div', { class: 'camp-style__pic' });
      var file = h('input', { type: 'file', accept: api.imageRules.accept, hidden: true });
      var makeBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--primary', onclick: makePicture }, t('sty.pic.make'));
      var upBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--ghost', onclick: function () { file.click(); } }, t('sty.upload'));
      var chooseBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--ghost', onclick: function () {
        chooseLibraryImage(styBiz(), imageId).then(function (id) { if (id) setPicture(id); }, function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); });
      } }, t('sty.choose'));
      var removeBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--danger-ghost', onclick: function () { setPicture(null); upBtn.focus(); } }, t('sty.removePic'));
      var improveBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--ghost', onclick: improve }, t('sty.ai.improve'));
      var undoBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--ghost', hidden: true, onclick: undo }, t('sty.ai.undo'));
      var state = h('p', { class: 'camp-hint camp-style__state', 'aria-live': 'polite' });
      var saveBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function () { saveCard(); } }, t('sty.save'));
      var delBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--danger-ghost', onclick: del }, t('sty.delete'));
      file.addEventListener('change', function () {
        var f = file.files && file.files[0]; file.value = '';
        if (!f) return;
        var bad = api.checkImageFile(f);
        if (bad) { toast(f.name + ': ' + t(bad.key, bad.vars), 'act'); return; }
        upBtn.disabled = true;
        api.uploadImage(styBiz(), f, groupPlace(g)).then(function (im) { cacheImages([im]); setPicture(im.id); },
          function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); }).then(function () { upBtn.disabled = false; });
      });
      function title() { head.textContent = s.id ? s.code + ' — ' + s.name : t('sty.new'); }
      function drawPic() {
        pic.innerHTML = '';
        pic.appendChild(imageId && imageById(imageId) ? imageEl(imageId, 'camp-style__img') : h('div', { class: 'camp-style__img camp-img-empty' }, t(imageId ? 'common.noImage' : 'sty.noPic')));
        removeBtn.hidden = !imageId;
      }
      function setPicture(id) {
        imageId = id; drawPic();
        if (!s.id) return; // a new option: saved together with the rest
        api.saveStyle({ id: s.id, imageId: id }).then(function (r) { s.imageId = r.imageId; toast(t('sty.picSaved', { code: s.code })); },
          function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); });
      }
      // Claude or a picture maker at work on this option: the AI buttons wait, the line says what happens.
      function busy(text) {
        state.textContent = text || '';
        makeBtn.disabled = improveBtn.disabled = undoBtn.disabled = !!text;
      }
      // Resolves true when saved, false when a field is missing or the save failed (a toast says why).
      // quiet: no "Saved" toast (the caller says what happened).
      function saveCard(quiet) {
        var c = code.value.trim().toUpperCase();
        if (!/^[A-Z]\d{1,2}$/.test(c)) { toast(t('sty.err.code'), 'act'); code.focus(); return Promise.resolve(false); }
        if (styles.some(function (x) { return x !== s && x.id && styleKey(x.code) === styleKey(c); })) { toast(t('sty.err.codeTaken', { code: c }), 'act'); code.focus(); return Promise.resolve(false); }
        if (!name.value.trim()) { toast(t('sty.err.name'), 'act'); name.focus(); return Promise.resolve(false); }
        if (!prompt.value.trim()) { toast(t('sty.err.prompt'), 'act'); prompt.focus(); return Promise.resolve(false); } // the database needs a text
        saveBtn.disabled = true;
        return api.saveStyle({ id: s.id, business: styBiz(), groupId: g.id, code: c, name: name.value, prompt: prompt.value, imageId: imageId,
          textColor: g.nameColor ? (auto.checked ? null : color.value) : undefined, active: active.checked, sort: s.sort }).then(function (r) {
          Object.keys(r).forEach(function (k) { s[k] = r[k]; });
          code.value = s.code; title();
          if (!quiet) toast(t('sty.saved', { code: s.code }));
          return true;
        }, function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); return false; }).then(function (ok) { saveBtn.disabled = false; return ok; });
      }
      // "Improve with Claude": the description (the person's own words or the current text) is rewritten in the
      // style of the group's other options and the option is saved at once; Undo brings the earlier text back.
      function improve() {
        var words = prompt.value.trim();
        if (words.length < 3) { toast(t('sty.ai.needWords'), 'act'); prompt.focus(); return; }
        if (s.id && styBusy[s.id]) { toast(t('sty.ai.busy'), 'act'); return; }
        var before = prompt.value, id = s.id;
        if (id) styBusy[id] = true;
        busy(t('sty.ai.writing'));
        api.improveStyle(styBiz(), { groupId: g.id, styleId: id, words: words }).then(function (r) {
          prompt.value = r.prompt;
          if (!name.value.trim() && r.name) name.value = r.name;
          return saveCard(true).then(function (ok) {
            if (!ok) return;
            undoText = before; undoBtn.hidden = false;
            toast(t('sty.ai.done', { code: s.code }));
          });
        }, function (e) { toast(styErrText(e), 'act'); }).then(function () { if (id) delete styBusy[id]; busy(''); });
      }
      function undo() {
        if (undoText == null) return;
        prompt.value = undoText;
        saveCard(true).then(function (ok) { if (ok) { undoText = null; undoBtn.hidden = true; toast(t('sty.ai.undone', { code: s.code })); } });
      }
      // "Make picture": a new or changed option is saved first, so the picture follows the saved text.
      function makePicture() {
        if (s.id && styBusy[s.id]) { toast(t('sty.ai.busy'), 'act'); return; }
        if (prompt.value.trim().length < 3) { toast(t('sty.ai.needWords'), 'act'); prompt.focus(); return; }
        var changed = !s.id || prompt.value.trim() !== String(s.prompt || '').trim() || name.value.trim() !== String(s.name || '').trim();
        (changed ? saveCard(true) : Promise.resolve(true)).then(function (ok) { if (ok) pictureDialog(g, s, link); });
      }
      function del() {
        if (!s.id) { styles.splice(styles.indexOf(s), 1); card.remove(); addBtn.focus(); return; }
        confirmDialog({ title: t('sty.del.title'), message: t('sty.del.text', { code: s.code, name: s.name }), confirmLabel: t('sty.delete'), danger: true }).then(function (ok) {
          if (!ok) return;
          api.deleteStyle(s.id).then(function () {
            styles.splice(styles.indexOf(s), 1);
            card.remove(); addBtn.focus();
            toast(t('sty.deleted', { code: s.code }));
          }, function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); });
        });
      }
      var card = h('article', { class: 'camp-style', 'aria-labelledby': pre + '-h' }, [
        head,
        h('div', { class: 'camp-style__picrow' }, [pic, h('div', { class: 'camp-style__picbtns' }, [makeBtn, upBtn, chooseBtn, removeBtn]), file]),
        h('div', { class: 'camp-row camp-row--code' }, [field('sty.code', code, null, pre + '-code'), field('sty.name', name, null, pre + '-name')]),
        h('div', { class: 'camp-field camp-style__desc' }, [h('label', { class: 'camp-label', for: pre + '-prompt' }, t('sty.prompt')), prompt,
          h('div', { class: 'camp-style__ai' }, [improveBtn, undoBtn]), state]),
        colorField,
        h('label', { class: 'camp-style__active', for: pre + '-active' }, [active, h('span', {}, t('sty.active'))]),
        h('div', { class: 'camp-btnrow' }, [saveBtn, delBtn])
      ]);
      var link = { el: card, setPicture: setPicture, busy: busy, focusName: function () { name.focus(); } };
      title(); drawPic();
      if (s.id && styBusy[s.id]) busy(t('sty.ai.working'));
      return link;
    }
    // "Make picture" for one option: an optional start picture (a logo version always starts from the real
    // logo), the picture maker and the quality; the picture is made in the background (10-30 s).
    function pictureDialog(g, s, card) {
      var kind = groupKind(g), remaining = null, go = null;
      var o = { maker: lastMaker(), quality: 'standard', start: null };
      if (kind === 'logo') {
        // The real logo: this option's picture, else the first picture of another option of the group.
        var mates = styles.filter(function (x) { return x.groupId === g.id && x.imageId; });
        o.start = s.imageId || (mates[0] && mates[0].imageId) || null;
      }
      var makers = makerField('camp-sty-mk', o.maker, function (m) { o.maker = m; upd(); });
      var quota = h('p', { class: 'camp-note', 'aria-live': 'polite' }, t('aimg.quota.loading'));
      var quality = qualitySelect('camp-sty-q', o.quality, function (v) { o.quality = v; });
      var startPic = h('span', { class: 'camp-sty-start__pic' }), startNote = h('p', { class: 'camp-hint' });
      var chooseBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--ghost', onclick: function () {
        chooseLibraryImage(styBiz(), o.start).then(function (id) { if (id) { o.start = id; drawStart(); } }, function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); });
      } }, t('sty.pic.choose'));
      var clearBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--ghost', onclick: function () { o.start = null; drawStart(); } }, t('sty.pic.startNone'));
      function drawStart() {
        startPic.innerHTML = '';
        startPic.appendChild(o.start && imageById(o.start) ? imageEl(o.start, 'camp-sty-start__img') : h('span', { class: 'camp-sty-start__none' }, t('sty.pic.noStart')));
        clearBtn.hidden = !o.start || kind === 'logo';
        startNote.textContent = kind === 'logo' && !o.start ? t('sty.pic.logoNeeded') : '';
        upd();
      }
      function upd() { if (go) go.disabled = !(remaining > 0 && makers.isReady(o.maker) && (kind !== 'logo' || o.start)); }
      api.aiImageStatus(styBiz()).then(function (r) {
        remaining = r.remaining;
        o.maker = makers.setReady(r.makers) || o.maker;
        quota.textContent = !makers.anyReady() ? t('aimg.maker.none') : r.remaining > 0 ? t('aimg.quota', { n: r.remaining, limit: r.limit }) : t('aimg.err.limit');
        if (r.remaining <= 0 || !makers.anyReady()) quota.className = 'camp-warn';
        upd();
      }).catch(function (e) { quota.textContent = aiErrText(e); quota.className = 'camp-warn'; });
      drawStart();
      openDialog({
        title: t('sty.pic.title', { code: s.code, name: s.name }), wide: true,
        body: h('div', {}, [
          h('p', { class: 'camp-note' }, t('sty.pic.intro')),
          h('p', { class: 'camp-style__said' }, s.prompt),
          quota,
          h('fieldset', { class: 'camp-fieldset' }, [h('legend', { class: 'camp-label' }, t(kind === 'logo' ? 'sty.pic.startLogo' : 'sty.pic.start')),
            h('div', { class: 'camp-sty-start' }, [startPic, chooseBtn, clearBtn]), startNote]),
          aiSettings(makers, [field('aimg.quality', quality, null, 'camp-sty-q')])
        ]),
        actions: [{ label: t('sty.pic.go'), value: 'go', disabled: true }],
        onOpen: function (dlg, btns) { go = btns.go; upd(); }
      }).then(function (v) { if (v === 'go') runPicture(g, s, card, o); });
    }
    function runPicture(g, s, card, o) {
      var id = s.id, kind = groupKind(g), biz = styBiz();
      if (styBusy[id]) { toast(t('sty.ai.busy'), 'act'); return; }
      styBusy[id] = true; card.busy(t('sty.pic.making'));
      rememberMaker(o.maker);
      roomForAi().then(function () {
        return api.generateImage(biz, { prompt: samplePrompt(kind, s.prompt, companyName(), !!o.start), aspect: sampleAspect(kind, ps), quality: o.quality, maker: o.maker,
          refs: o.start ? [o.start] : [], title: (s.code + ' ' + s.name).slice(0, 200), place: groupPlace(g) });
      }).then(function (r) {
        delete styBusy[id]; card.busy('');
        cacheImages([r.image]);
        pictureResult(g, s, card, o, r);
      }, function (e) {
        delete styBusy[id]; card.busy('');
        openDialog({ title: t('aimg.err.title'), body: h('p', {}, aiErrText(e)), cancelLabel: 'common.close', actions: [{ label: t('sty.pic.again'), value: 'again' }] })
          .then(function (v) { if (v === 'again') pictureDialog(g, s, card); });
      });
    }
    // The picture is already saved in the library: use it for the option, try again (this one is deleted),
    // delete it, or close (it stays in the library).
    function pictureResult(g, s, card, o, r) {
      var im = r.image;
      openDialog({
        title: t('sty.pic.doneTitle', { code: s.code }), wide: true,
        body: h('div', { class: 'camp-airesult' }, [
          h('img', { class: 'camp-airesult__img', src: im.url, alt: im.title, width: String(im.width || 1024), height: String(im.height || 1024) }),
          h('p', {}, t(im.folder === 'elements' ? 'sty.pic.savedEl' : 'sty.pic.saved')),
          h('p', { class: 'camp-note' }, t('aimg.quota', { n: r.remaining, limit: r.limit }))
        ]),
        cancelLabel: 'sty.pic.keep',
        actions: [{ label: t('common.delete'), value: 'delete', kind: 'danger' }, { label: t('sty.pic.again'), value: 'again', kind: 'ghost' }, { label: t('sty.pic.use', { code: s.code }), value: 'use' }]
      }).then(function (v) {
        if (v === 'use') { card.setPicture(im.id); return; }
        if (v !== 'delete' && v !== 'again') return;
        api.deleteImage(im.id).then(function () { delete imageCache[im.id]; if (v === 'delete') toast(t('aimg.deleted')); },
          function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); });
        if (v === 'again') runPicture(g, s, card, o);
      });
    }
    // "Add a Logo group" (owner, 30 Nov 2026): the group LOGO (letter L when free, saved as elements), and the
    // recipe gets "LOGO: {LOGO}" so a chosen logo option reaches the picture maker.
    function addLogoGroup() {
      if (!loaded || groups.some(function (g) { return g.token === 'LOGO'; })) return;
      var prefix = freePrefix(groups, 'L');
      if (!prefix) { toast(t('sty.grp.err.prefix'), 'act'); return; }
      logoBtn.disabled = true;
      var sort = groups.reduce(function (a, g) { return Math.max(a, g.sort); }, 0) + 1;
      api.saveStyleGroup({ business: styBiz(), name: t('sty.logo.name'), token: 'LOGO', prefix: prefix, pictureKind: 'element', nameColor: false, sort: sort }).then(function (g) {
        if (stale(tok)) return;
        groups.push(g);
        var sec = groupSection(g);
        groupsBox.appendChild(sec);
        syncMeta();
        var next = ps ? withLogoLine(ps.template) : '';
        var step = ps && next !== ps.template
          ? api.savePictureSettings(styBiz(), { template: next, rules: ps.rules, textAi: ps.textAi, textOverlay: ps.textOverlay, aspect: ps.aspect })
            .then(function (r) { ps = r; if (tplBox) tplBox.value = withLogoLine(tplBox.value); return true; }, function () { return false; })
          : Promise.resolve(false);
        return step.then(function (added) { toast(t(added ? 'sty.logo.addedTpl' : 'sty.logo.added')); $('.camp-grouphead', sec).focus(); });
      }, function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); }).then(function () { logoBtn.disabled = false; });
    }
    // "Add a group": name; token suggested from the name in capitals; letter = the token's first letter
    // when free, else the first free letter; picture kind.
    function addGroup() {
      var name = h('input', { type: 'text', id: 'camp-sty-ng-name', class: 'camp-input', maxlength: '60', autocomplete: 'off', 'aria-describedby': 'camp-sty-ng-name-hint' });
      var token = h('input', { type: 'text', id: 'camp-sty-ng-token', class: 'camp-input camp-input--caps', maxlength: '20', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'camp-sty-ng-token-hint' });
      var prefix = h('input', { type: 'text', id: 'camp-sty-ng-prefix', class: 'camp-input camp-input--caps', maxlength: '1', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'camp-sty-ng-prefix-hint', value: freePrefix(groups, '') });
      var kind = select('camp-sty-ng-kind', [['element', t('sty.grp.kind.element')], ['picture', t('sty.grp.kind.picture')]], 'element', function () {});
      var err = h('p', { class: 'camp-hint camp-hint--warn', role: 'alert' });
      var tokenTyped = false, prefixTyped = false, created = null;
      name.addEventListener('input', function () {
        if (!tokenTyped) token.value = tokenFrom(name.value);
        if (!prefixTyped) prefix.value = freePrefix(groups, token.value.charAt(0));
      });
      token.addEventListener('input', function () { tokenTyped = true; if (!prefixTyped) prefix.value = freePrefix(groups, token.value.charAt(0)); });
      prefix.addEventListener('input', function () { prefixTyped = true; });
      openDialog({
        title: t('sty.grp.addTitle'),
        body: h('div', {}, [field('sty.grp.name', name, t('sty.grp.name.hint'), 'camp-sty-ng-name'), field('sty.grp.token', token, t('sty.grp.token.hint'), 'camp-sty-ng-token'),
          field('sty.grp.prefix', prefix, t('sty.grp.prefix.hint'), 'camp-sty-ng-prefix'), field('sty.grp.kind', kind, null, 'camp-sty-ng-kind'), err]),
        actions: [{ label: t('sty.grp.create'), value: 'add' }],
        onOpen: function () { name.focus(); },
        onAction: function () {
          var v = { name: name.value, token: token.value, prefix: prefix.value }, bad = groupProblem(groups, v, null);
          err.textContent = bad;
          if (bad) return false;
          var sort = groups.reduce(function (a, g) { return Math.max(a, g.sort); }, 0) + 1;
          return api.saveStyleGroup({ business: styBiz(), name: v.name, token: v.token, prefix: v.prefix, pictureKind: kind.value, nameColor: false, sort: sort })
            .then(function (g) { created = g; return true; }, function (e) { err.textContent = errText(e); return false; });
        }
      }).then(function () {
        if (!created || stale(tok)) return;
        groups.push(created);
        var sec = groupSection(created);
        groupsBox.appendChild(sec);
        syncMeta();
        toast(t('sty.grp.saved', { name: created.name }));
        $('.camp-grouphead', sec).focus();
      });
    }
  }

  /* ---------------------------------------------------------------------
     10. Products and stock: upload a stock file, check it, then save
     --------------------------------------------------------------------- */
  var stockQuery = '';
  var STOCK_SHOW = 200; // rows in the table; the search finds the others

  function viewProducts(tok) {
    var SI = window.AdsStockImport, busy = false, tplBusy = false;
    var shopTip = h('span', { class: 'camp-tip', id: 'camp-shop-tip', role: 'tooltip' });
    var shopBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', hidden: true, 'aria-describedby': 'camp-shop-tip' }, t('shop.sync'));
    var current = []; // this business's stock products (no samples): "new" and "updated" are counted against it
    var body = h('div', {}, skeleton(4));
    var status = h('p', { class: 'camp-note camp-status', 'aria-live': 'polite' });
    var picker = h('input', { type: 'file', hidden: true,
      accept: '.xlsx,.xls,.ods,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.oasis.opendocument.spreadsheet,text/csv' });
    picker.addEventListener('change', function () { var f = picker.files && picker.files[0]; picker.value = ''; if (f) readFile(f); });
    render(h('div', {}, [
      // The file format shows when the pointer rests on (or the keyboard reaches) Upload stock file (owner, 15 Nov 2026).
      pageHead('nav.products', [
        h('span', { class: 'camp-tipwrap' }, [
          h('button', { type: 'button', class: 'camp-btn camp-btn--primary', 'aria-describedby': 'camp-s-fmt', onclick: function () { if (busy) toast(t('lib.busy'), 'act'); else picker.click(); } }, t('stock.upload')),
          h('span', { class: 'camp-tip camp-tip--start', id: 'camp-s-fmt', role: 'tooltip' }, [h('strong', { class: 'camp-tip__title' }, t('stock.fmt.title')), h('span', {}, rich(t('stock.fmt')))])]),
        h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: getTemplate }, t('stock.template')),
        liveMode() ? h('span', { class: 'camp-tipwrap' }, [shopBtn, shopTip]) : soonBtn('stock.connect')
      ]),
      picker, status, body
    ]), 'nav.products');
    load(); loadShop();

    // Shopify (owner, 17 Nov 2026): connected → "Sync from Shopify" (store and last sync on hover; older than an hour:
    // synced at once for Admins); not connected → "Connect Shopify" opens Settings at the Shopify tile.
    function loadShop() {
      if (!liveMode()) return;
      api.shopifyConnection(ctx.business).then(function (c) {
        if (stale(tok)) return;
        shopBtn.hidden = false;
        if (!c) { shopBtn.textContent = t('shop.connect'); shopTip.textContent = t('shop.connectTip'); shopBtn.onclick = function () { openKey = 'shopify'; location.hash = '#/settings'; }; return; }
        var info = c.info || {}, sh = info.shop || {};
        shopBtn.textContent = t('shop.sync');
        shopBtn.onclick = function () { syncShop(false); };
        shopTip.textContent = info.last_sync_at ? t('shop.line', { name: sh.name || sh.domain || 'Shopify', when: fmtDateTime(info.last_sync_at), n: info.last_sync_products || 0 })
          : t('shop.lineNever', { name: sh.name || sh.domain || 'Shopify' });
        var old = !info.last_sync_at || Date.now() - Date.parse(info.last_sync_at) > 3600e3;
        if (old && c.status === 'ok' && msgRole() === 'admin') syncShop(true);
      }, function () { /* no Shopify button then */ });
    }
    function syncShop(quiet) {
      shopBtn.disabled = true; shopBtn.textContent = t('shop.syncing');
      api.syncShopify(ctx.business).then(function (r) {
        if (stale(tok)) return;
        shopBtn.disabled = false; shopBtn.textContent = t('shop.sync');
        shopTip.textContent = t('shop.line', { name: r.shop || 'Shopify', when: fmtDateTime(r.at), n: r.products });
        if (!quiet || r.added) toast(t('shop.synced', { n: r.products, a: r.added, u: r.updated }), 'info');
        load();
      }, function (e) {
        if (stale(tok)) return;
        shopBtn.disabled = false; shopBtn.textContent = t('shop.sync');
        if (!quiet) toast(t('shop.failed') + (e && e.message ? ' ' + e.message : ''), 'act');
        else shopTip.textContent = t('shop.autoFailed') + (e && e.message ? ' ' + e.message : '');
      });
    }

    function load() {
      // The library comes along for the product photos (a failed library read only hides them).
      Promise.all([api.listProducts(ctx.business, { strict: true }), api.listImages(ctx.business)]).then(function (r) {
        if (stale(tok)) return;
        cacheImages(r[1]);
        current = r[0].filter(function (p) { return !p.sample; });
        draw(r[0].filter(function (p) { return p.sample; }));
      }).catch(function () { if (!stale(tok)) { body.innerHTML = ''; body.appendChild(errorState(load)); } });
    }
    function draw(samples) {
      body.innerHTML = '';
      if (current.length) {
        var last = current.reduce(function (a, p) { return p.updatedAt && p.updatedAt > a ? p.updatedAt : a; }, '');
        var search = h('input', { type: 'search', id: 'camp-s-q', class: 'camp-input', value: stockQuery, placeholder: t('stock.search'), 'aria-label': t('stock.search'), autocomplete: 'off' });
        var count = h('p', { class: 'camp-note camp-status', 'aria-live': 'polite' }), table = h('div', {});
        var fill = function () {
          var q = normName(stockQuery);
          var hits = current.filter(function (p) { return !q || normName(p.name).indexOf(q) !== -1; });
          count.textContent = !hits.length ? t('stock.noMatch', { q: stockQuery.trim() })
            : hits.length > STOCK_SHOW ? t('stock.showing', { shown: num(STOCK_SHOW), n: num(hits.length) }) : '';
          table.innerHTML = '';
          if (hits.length) table.appendChild(stockTable(hits.slice(0, STOCK_SHOW)));
        };
        search.addEventListener('input', function () { stockQuery = search.value; fill(); });
        body.appendChild(h('p', { class: 'camp-note' }, t('stock.last', { date: last ? fmtDateTime(last) : '-', n: num(current.length) })));
        body.appendChild(h('div', { class: 'camp-search' }, search));
        body.appendChild(count); body.appendChild(table);
        fill();
      } else {
        body.appendChild(emptyState('stock.emptyTitle', 'stock.emptyText'));
      }
      if (samples.length) {
        body.appendChild(h('details', { class: 'camp-details camp-samples' }, [
          h('summary', {}, t('stock.samples', { n: samples.length })),
          h('div', { class: 'camp-tablewrap', tabindex: '0', role: 'region', 'aria-label': t('stock.samples', { n: samples.length }) }, h('table', { class: 'camp-table camp-table--stack' }, [
            h('thead', {}, h('tr', {}, [h('th', { scope: 'col' }, t('stock.col.name')), h('th', { scope: 'col' }, t('stock.col.price'))])),
            h('tbody', {}, samples.map(function (p) {
              return h('tr', {}, [h('td', { 'data-label': t('stock.col.name'), class: 'camp-wrap' }, lname(p, 'name')), h('td', { 'data-label': t('stock.col.price'), class: 'camp-num' }, gel(p.price))]);
            }))
          ]))
        ]));
      }
    }
    var COLS = ['pd.col.photo', 'stock.col.name', 'stock.col.qty', 'stock.col.price', 'stock.col.updated', 'col.actions'];
    function stockTable(rows) {
      return h('div', { class: 'camp-tablewrap', tabindex: '0', role: 'region', 'aria-label': t('nav.products') }, h('table', { class: 'camp-table camp-table--stack' }, [
        h('thead', {}, h('tr', {}, COLS.map(function (c) { return h('th', { scope: 'col' }, t(c)); }))),
        h('tbody', {}, rows.map(function (p) { return row(p); }))
      ]));
    }
    // One stock row: photo (or "Add photo"), names and details, quantity, price, updated, Details.
    function row(p) {
      var ph = photoOf(p), tr = null;
      tr = h('tr', {}, [
        h('td', { 'data-label': t(COLS[0]) }, ph
          ? h('img', { class: 'camp-pthumb', src: imageUri(ph), alt: t('pd.photoAlt', { name: p.name }), loading: 'lazy', width: '48', height: '48' })
          : h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--ghost', 'aria-label': t('pd.addPhotoAria', { name: p.name }), onclick: function () { details(p, tr, true); } }, t('pd.addPhoto'))),
        h('td', { 'data-label': t(COLS[1]), class: 'camp-wrap' }, h('span', { class: 'camp-pname' }, [
          h('span', {}, p.name),
          p.displayName ? h('span', { class: 'camp-sub' }, t('pd.on', { name: p.displayName })) : null,
          p.nameEn ? h('span', { class: 'camp-sub' }, t('pd.en', { name: p.nameEn })) : null,
          p.aiNote ? h('span', { class: 'camp-sub' }, t('pd.note', { note: p.aiNote })) : null
        ])),
        h('td', { 'data-label': t(COLS[2]), class: 'camp-num' }, h('span', {}, p.quantity === 0 ? [qty(0), ' ', pill(t('stock.out'), 'out')] : qty(p.quantity))),
        h('td', { 'data-label': t(COLS[3]), class: 'camp-num' }, gel(p.price)),
        h('td', { 'data-label': t(COLS[4]) }, p.updatedAt ? fmtDateTime(p.updatedAt) : '-'),
        h('td', { 'data-label': t(COLS[5]), class: 'camp-actions' }, h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--ghost',
          'aria-label': t('pd.detailsAria', { name: p.name }), onclick: function () { details(p, tr, false); } }, t('pd.details')))
      ]);
      return tr;
    }
    // Product details: photo (upload, choose from the library, remove), display name, English name,
    // description for the picture AI. Nothing is saved before Save; an uploaded photo is already in the library.
    function details(p, tr, photoFirst) {
      var biz = ctx.business, imageId = p.imageId || null, uploading = false, saveBtn = null;
      var photo = h('div', { class: 'camp-pd__photo' });
      var pstatus = h('p', { class: 'camp-note camp-status', 'aria-live': 'polite' });
      var saveStatus = h('p', { class: 'camp-hint camp-hint--warn', role: 'alert' });
      var file = h('input', { type: 'file', accept: api.imageRules.accept, hidden: true });
      var upBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--ghost', onclick: function () { if (!uploading) file.click(); } }, t('pd.upload'));
      var chooseBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--ghost', onclick: function () {
        chooseLibraryImage(biz, imageId).then(function (id) { if (id) { imageId = id; drawPhoto(); } }, function (e) { pstatus.textContent = t('toast.failed') + ' ' + errText(e); });
      } }, t('pd.choose'));
      var removeBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--danger-ghost', onclick: function () { imageId = null; drawPhoto(); upBtn.focus(); } }, t('pd.remove'));
      var dn = h('input', { type: 'text', id: 'camp-pd-dn', class: 'camp-input', value: p.displayName || '', maxlength: '200', autocomplete: 'off', placeholder: p.name, 'aria-describedby': 'camp-pd-dn-hint' });
      var en = h('input', { type: 'text', id: 'camp-pd-en', class: 'camp-input', value: p.nameEn || '', maxlength: '200', autocomplete: 'off', lang: 'en', 'aria-describedby': 'camp-pd-en-hint' });
      var note = h('textarea', { id: 'camp-pd-note', class: 'camp-input camp-textarea camp-textarea--short', rows: '3', maxlength: '500', lang: 'en', 'aria-describedby': 'camp-pd-note-hint' }, p.aiNote || '');
      file.addEventListener('change', function () {
        var f = file.files && file.files[0]; file.value = '';
        if (!f) return;
        var bad = api.checkImageFile(f);
        if (bad) { pstatus.textContent = f.name + ': ' + t(bad.key, bad.vars); return; }
        uploading = true; upBtn.disabled = true; if (saveBtn) saveBtn.disabled = true;
        pstatus.textContent = t('pd.uploading');
        api.uploadImage(biz, f, { folder: 'products' }, { title: p.name }).then(function (im) {
          cacheImages([im]); imageId = im.id; drawPhoto(); pstatus.textContent = t('pd.uploaded');
        }, function (e) { pstatus.textContent = t('toast.failed') + ' ' + errText(e); }).then(function () {
          uploading = false; upBtn.disabled = false; if (saveBtn) saveBtn.disabled = false;
        });
      });
      function drawPhoto() {
        var im = imageId ? imageById(imageId) : null;
        photo.innerHTML = '';
        photo.appendChild(im && imageUri(im) ? h('img', { class: 'camp-pd__img', src: imageUri(im), alt: t('pd.photoAlt', { name: p.name }) })
          : h('div', { class: 'camp-pd__img camp-img-empty' }, t(imageId ? 'common.noImage' : 'pd.noPhoto')));
        removeBtn.hidden = !imageId;
      }
      drawPhoto();
      openDialog({
        title: t('pd.title', { name: p.name }), wide: true,
        body: h('div', {}, [
          liveMode() ? null : h('p', { class: 'camp-warn' }, t('lib.mockNote')),
          h('h3', { class: 'camp-h3 camp-pd__h' }, t('pd.photo')),
          h('div', { class: 'camp-pd__row' }, [photo, h('div', { class: 'camp-pd__btns' }, [upBtn, chooseBtn, removeBtn])]), file,
          h('p', { class: 'camp-hint' }, t('pd.photoHint', { mb: api.imageRules.maxMb })), pstatus,
          field('pd.displayName', dn, t('pd.displayName.hint', { name: p.name }), 'camp-pd-dn'),
          field('pd.nameEn', en, t('pd.nameEn.hint'), 'camp-pd-en'),
          field('pd.aiNote', note, t('pd.aiNote.hint'), 'camp-pd-note'),
          saveStatus
        ]),
        actions: [{ label: t('pd.save'), value: 'save' }],
        onOpen: function (dlg, btns) { saveBtn = btns.save; (photoFirst ? upBtn : dn).focus(); },
        onAction: function () {
          if (uploading) return false;
          saveStatus.textContent = '';
          return api.setProductDetails(p.id, { imageId: imageId, displayName: dn.value, nameEn: en.value, aiNote: note.value }).then(function (r) {
            p.imageId = r.imageId; p.displayName = r.displayName; p.nameEn = r.nameEn; p.aiNote = r.aiNote;
            return true;
          }, function (e) { saveStatus.textContent = t('toast.failed') + ' ' + errText(e); return false; });
        }
      }).then(function (v) {
        if (v !== 'save') return;
        toast(t('pd.saved', { name: p.name }));
        if (stale(tok) || !tr.parentNode) return;
        var nr = row(p);
        tr.parentNode.replaceChild(nr, tr);
        nr.querySelector('.camp-actions button').focus();
      });
    }
    function getTemplate() {
      if (!SI) { toast(t('stock.err.load'), 'act'); return; }
      if (tplBusy) return;
      tplBusy = true;
      SI.template().then(function () { toast(t('stock.tplDone')); }, function (e) { toast(t(e && e.key ? e.key : 'stock.err.load'), 'act'); })
        .then(function () { tplBusy = false; });
    }
    function readFile(file) {
      if (!SI) { toast(t('stock.err.load'), 'act'); return; }
      busy = true; status.textContent = t('stock.reading');
      SI.read(file).then(function (res) {
        busy = false; status.textContent = '';
        if (stale(tok)) return;
        if (res.error) showFileError(file, res.error); else preview(file, res);
      }).catch(function (e) {
        busy = false; status.textContent = '';
        toast(e && e.key ? t(e.key, e.vars) : t('stock.err.read'), 'act');
      });
    }
    function showFileError(file, err) {
      openDialog({
        title: t('stock.err.title'), noCancel: true, actions: [{ label: t('common.close'), value: true }],
        body: h('div', {}, [h('p', {}, h('strong', {}, file.name)), h('p', {}, t(err.key, err.vars)), h('p', { class: 'camp-note' }, rich(t('stock.fmt')))])
      });
    }
    // What will happen, before anything is saved: the counts, every skipped row, the notes, the first rows.
    function preview(file, res) {
      var have = {}, inFile = {}, added = 0, changed = 0, ready = res.rows.length;
      current.forEach(function (p) { have[normName(p.name)] = true; });
      res.rows.forEach(function (r) { var k = normName(r.name); inFile[k] = true; if (have[k]) changed++; else added++; });
      var untouched = current.filter(function (p) { return !inFile[normName(p.name)]; }).length;
      function colName(c) { return c ? t('stock.pv.col', { title: c.title, letter: c.letter }) : t('stock.pv.noPriceCol'); }
      var box = h('div', {}, [
        kv([[t('stock.pv.file'), file.name], [t('stock.pv.sheet'), res.sheet], [t('stock.pv.header'), String(res.headerRow)],
          [t('stock.pv.columns'), [res.columns.name, res.columns.quantity, res.columns.price].map(colName).join(' · ')]]),
        h('p', { class: 'camp-total' }, t('stock.pv.summary', { n: num(res.totalRows), r: num(ready), a: num(added), b: num(changed), s: num(res.problems.length) })),
        untouched ? h('p', { class: 'camp-note' }, t('stock.pv.untouched', { m: num(untouched) })) : null,
        issues('stock.pv.problems', res.problems, 'act'),
        issues('stock.pv.notes', res.notes, 'watch'),
        ready ? firstRows(res.rows.slice(0, 10)) : h('p', { class: 'camp-warn' }, t('stock.pv.nothing'))
      ]);
      openDialog({
        title: t('stock.pv.title'), body: box, wide: true,
        actions: [{ label: t(ready === 1 ? 'stock.pv.importOne' : 'stock.pv.import', { n: num(ready) }), value: true, disabled: !ready }]
      }).then(function (yes) { if (yes) save(res.rows); });
    }
    // Row-numbered reasons (first 50, then "and N more").
    function issues(titleKey, list, mod) {
      if (!list.length) return null;
      var MAX = 50;
      var ul = h('ul', { class: 'camp-issues camp-issues--' + mod }, list.slice(0, MAX).map(function (p) {
        return h('li', {}, [h('strong', {}, t('stock.pv.row', { n: p.row })), ' ', t(p.key, p.vars)]);
      }));
      if (list.length > MAX) ul.appendChild(h('li', { class: 'camp-issues__more' }, t('stock.pv.more', { n: num(list.length - MAX) })));
      return h('div', {}, [h('h3', { class: 'camp-h3' }, t(titleKey, { n: num(list.length) })), ul]);
    }
    function firstRows(rows) {
      var cols = ['stock.pv.rowCol', 'stock.col.name', 'stock.col.qty', 'stock.col.price'];
      return h('div', {}, [
        h('h3', { class: 'camp-h3' }, t('stock.pv.first', { n: rows.length })),
        h('div', { class: 'camp-tablewrap', tabindex: '0', role: 'region', 'aria-label': t('stock.pv.first', { n: rows.length }) }, h('table', { class: 'camp-table camp-table--compact' }, [
          h('thead', {}, h('tr', {}, cols.map(function (c) { return h('th', { scope: 'col' }, t(c)); }))),
          h('tbody', {}, rows.map(function (r) {
            return h('tr', {}, [h('td', {}, String(r.row)), h('td', { class: 'camp-wrap' }, r.name), h('td', { class: 'camp-num' }, qty(r.quantity)), h('td', { class: 'camp-num' }, gel(r.sell_price))]);
          }))
        ]))
      ]);
    }
    function save(rows) {
      busy = true; status.textContent = t('stock.savingStart');
      api.importStock(ctx.business, rows.map(function (r) { return { name: r.name, quantity: r.quantity, sell_price: r.sell_price }; }), function (done, total) {
        status.textContent = t('stock.saving', { n: num(done), total: num(total) });
      }).then(function (r) {
        toast(t('stock.done', { a: num(r['new']), b: num(r.updated) }));
      }, function (e) {
        toast(e && e.saved ? t('stock.partial', { n: num(e.saved), total: num(e.total) }) : t('toast.failed') + ' ' + errText(e), 'act');
      }).then(function () {
        busy = false; status.textContent = '';
        if (!stale(tok)) load();
      });
    }
  }

  /* ---------------------------------------------------------------------
     11. Settings: what is real today, plus placeholders for later rounds
     --------------------------------------------------------------------- */
  // Connections and API keys, grouped (owner's list V-19), per company (D-46, 11 Nov 2026): every
  // company has its own; they will be kept in the advertising platform's own encrypted store, separate
  // from the other Phantasma services (owner, 11 Nov 2026: also Shopify / Amazon, if ads ever needs them).
  // Nothing is saved yet: every key field is disabled, so nobody pastes a real key into a box that does
  // not keep it. fields: [label key, input type]. connect: joined by signing in later, not by a key.
  // ch / tool: the first-visit ticks that mark a service "Chosen for this company" (listed first).
  var SERVICES = [
    ['social', [
      { id: 'meta', ch: ['facebook', 'instagram', 'messenger', 'threads'], fields: [['set.f.metaToken', 'password'], ['set.f.appId', 'text'], ['set.f.appSecret', 'password']] },
      { id: 'whatsapp', ch: ['whatsapp'], fields: [['set.f.phoneId', 'text'], ['set.f.wabaId', 'text'], ['set.f.accessToken', 'password']] },
      { id: 'tiktok', ch: ['tiktok'], fields: [['set.f.advertiserId', 'text'], ['set.f.accessToken', 'password']] },
      { id: 'youtube', ch: ['youtube'], connect: 'set.connectYoutube' },
      { id: 'linkedin', ch: ['linkedin'], fields: [['set.f.orgId', 'text'], ['set.f.accessToken', 'password']] },
      { id: 'x', ch: ['x'], connect: 'set.connectAccount' },
      { id: 'pinterest', ch: ['pinterest'], connect: 'set.connectAccount' },
      { id: 'telegram', ch: ['telegram'], fields: [['set.f.botToken', 'password']] },
      { id: 'gbp', ch: ['gbp'], connect: 'set.connectAccount' }
    ]],
    ['stores', [
      { id: 'shopify', fields: [['set.f.shopDomain', 'text'], ['set.f.accessToken', 'password']] },
      { id: 'amazon', fields: [['set.f.lwaClientId', 'text'], ['set.f.lwaSecret', 'password'], ['set.f.refreshToken', 'password']] },
      { id: 'woo', fields: [['set.f.siteUrl', 'url'], ['set.f.consumerKey', 'text'], ['set.f.consumerSecret', 'password']] }
    ]],
    ['tools', ['monday', 'clickup', 'notion', 'trello', 'asana', 'slack'].map(function (k) { return { id: k, tool: k, connect: 'set.connectAccount' }; })],
    ['analytics', [{ id: 'ga', fields: [['set.f.measurementId', 'text'], ['set.f.apiSecret', 'password']] }]],
    ['files', [
      { id: 'drive', tool: 'drive', connect: 'set.connectDrive' },
      { id: 'pos', fields: [['set.f.apiUrl', 'url'], ['set.f.apiKey', 'password']] }
    ]]
  ];

  // Settings icons (owner, 14 Nov 2026: "everything should have an icon" — ChatGPT was mistaken for Claude; then
  // "use official logos of each integration company"). The logos are in logos.js (window.AdsLogos, sources and
  // licences there); a service without a brand (the stock system) gets this plain box. Constant markup only.
  var SVC_PLAIN = '<path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8" fill="none" stroke="#5B6B7A" stroke-width="2" stroke-linejoin="round"/>';
  var SVC_BADGE = {
    ok: '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 8.5l2.5 2.5L12 5.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    warn: '<svg viewBox="0 0 20 18" aria-hidden="true" focusable="false"><path class="camp-svcicon__tri" d="M10 1.5L19 16.5H1z" stroke-width="1.5" stroke-linejoin="round"/><path d="M10 6.3v4.6" stroke="#fff" stroke-width="2" stroke-linecap="round"/><circle cx="10" cy="13.7" r="1.15" fill="#fff"/></svg>'
  };
  // The icon of one service: its logo on a white square; a green tick (works) or a red warning sign (its key
  // failed the last test) at the corner.
  function svcIcon(id, state) {
    var logo = (window.AdsLogos || {})[id] || null;
    var img = h('span', { class: 'camp-svcicon__img' + (logo && logo[0] > 2 * logo[1] ? ' camp-svcicon__img--wide' : ''), 'aria-hidden': 'true' });
    img.innerHTML = logo ? logoSvg(logo)
      : '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + SVC_PLAIN + '</svg>';
    if (SVC_BADGE[state]) {
      var badge = h('span', { class: 'camp-svcicon__badge camp-svcicon__badge--' + state });
      badge.innerHTML = SVC_BADGE[state];
      img.appendChild(badge);
    }
    return img;
  }

  // AI tools: one key each for the whole agency, used for every company (owner D-64, 13 Nov 2026).
  var AI_SERVICES = [{ id: 'claude', fields: [['set.f.apiKey', 'password']] }, { id: 'gemini', fields: [['set.f.apiKey', 'password']] },
    { id: 'openai', fields: [['set.f.apiKey', 'password']] }];
  var KEY_LIVE = ['meta', 'claude', 'gemini', 'openai']; // keys that can be saved and tested today (0043 + ads-connections)
  // Which service a pasted key belongs to, from how it starts (same rule in the server function ads-connections):
  // Claude sk-ant-… (Admin keys sk-ant-admin…), ChatGPT sk-…, Gemini AIza…, Meta EAA…; null = unknown (the test decides).
  function keyKind(v) {
    if (/^sk-ant-admin/.test(v)) return 'claudeAdmin';
    if (/^sk-ant-/.test(v)) return 'claude';
    if (/^AIza/.test(v)) return 'gemini';
    if (/^sk-/.test(v)) return 'openai';
    if (/^EAA/.test(v)) return 'meta';
    return null;
  }
  var openKey = null; // the key row to open again after the page is drawn anew
  function viewSettings(tok) {
    // Live: the stored keys first (only their status, last 4 characters and what the test found).
    if (liveMode() && tok !== undefined && !viewSettings.loaded) {
      render(h('div', {}, [pageHead('nav.settings'), skeleton(4)]), 'nav.settings');
      api.listConnections().then(function (list) {
        if (stale(tok)) return;
        viewSettings.loaded = { list: list, err: null }; viewSettings(tok); viewSettings.loaded = null;
      }, function (e) {
        if (stale(tok)) return;
        viewSettings.loaded = { list: [], err: e }; viewSettings(tok); viewSettings.loaded = null;
      });
      return;
    }
    var keys = viewSettings.loaded || { list: [], err: null };
    var live = liveMode(), L = settings.limits;
    var biz = settings.businesses.filter(function (b) { return b.id === ctx.business; })[0] || settings.businesses[0] || null;
    function card(id, titleKey, kids, mod) {
      return h('section', { class: 'camp-card' + (mod ? ' camp-card--' + mod : ''), 'aria-labelledby': 'camp-set-' + id },
        [h('h2', { class: 'camp-h2', id: 'camp-set-' + id }, t(titleKey))].concat(kids));
    }
    function btns(list) { return h('div', { class: 'camp-btnrow' }, list); }
    function connOf(provider, business) {
      return keys.list.filter(function (c) { return c.provider === provider && (business ? c.business_id === business : !c.business_id); })[0] || null;
    }
    // A key that works today (live): Meta per company, AI tools for the agency. Opened, it shows the status,
    // what the test found, a field to paste a (new) key, Test again and Remove.
    function keyRow(s, business) {
      var c = connOf(s.id, business);
      var canEdit = !!access && access.role === 'admin' && (business ? true : access.allCompanies);
      // The old server key still works: Gemini for the agency; Meta only for Edelweiss with its Page (the server
      // functions' rule since go-live step 3, 14 Nov 2026 — every other company needs its own token).
      var legacy = !c && ((s.id === 'meta' && biz && biz.id === 'edelweiss' && biz.pageId) || s.id === 'gemini');
      var st = c ? (c.status === 'ok' ? pill(t('key.st.ok', { hint: c.secret_hint || '' }), 'on') : pill(t('key.st.error'), 'out'))
        : legacy ? pill(t('set.st.server'), 'on') : pill(t('set.st.none'), 'off');
      var kids = [h('p', { class: 'camp-note' }, t('set.use.' + s.id))];
      if (c) {
        kids.push(h('p', { class: 'camp-sub' }, t('key.checked', { when: c.checked_at ? fmtDateTime(c.checked_at) : '—' })));
        if (c.status !== 'ok' && c.status_message) kids.push(h('p', { class: 'camp-warn' }, c.status_message));
        if (s.id === 'meta' && c.status === 'ok') kids.push(metaFound(c, business));
        else if (c.info && c.info.models != null) kids.push(h('p', { class: 'camp-sub' }, t('key.models', { n: c.info.models })));
      } else if (legacy) kids.push(h('p', { class: 'camp-hint' }, t(s.id === 'meta' ? 'key.legacyMeta' : 'key.legacyGemini')));
      if (canEdit) {
        var inId = 'camp-key-' + s.id + (business ? '-' + business : '');
        var input = h('input', { type: 'password', id: inId, class: 'camp-input', autocomplete: 'off', spellcheck: 'false', placeholder: t(c ? 'key.replacePh' : 'key.pastePh') });
        var msg = h('p', { class: 'camp-hint', 'aria-live': 'polite' });
        // A key that was not saved: a clearly visible warning, a toast, and an empty field (14 Nov 2026: a grey
        // line under a still-filled field looked like "saved").
        var notSaved = function (text) {
          input.value = ''; msg.className = 'camp-warn'; msg.textContent = text; toast(t('key.notSaved'), 'act');
        };
        var saveB = h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function () {
          var v = input.value.trim();
          msg.className = 'camp-hint';
          if (!v) { msg.textContent = t('key.empty'); input.focus(); return; }
          // A key of another service (e.g. a Claude key in the ChatGPT row) is refused here, before it goes anywhere.
          var kind = keyKind(v);
          if (kind === 'claudeAdmin') { notSaved(t('key.claudeAdmin')); return; }
          if (kind && kind !== s.id) { notSaved(t('key.wrongKind', { kind: t('set.svc.' + kind), row: t('set.svc.' + s.id) })); return; }
          saveB.disabled = true; msg.textContent = t('key.testing');
          api.saveConnection(s.id, business, v).then(function () {
            input.value = ''; toast(t('key.saved', { name: t('set.svc.' + s.id) }), 'info'); openKey = s.id; refresh();
          }, function (e) {
            saveB.disabled = false;
            notSaved(e && e.code === 'claude_workspace' ? t('key.claudeWorkspace') : t('key.failed') + (e && e.message ? ' ' + e.message : ''));
          });
        } }, t(c ? 'key.replace' : 'key.saveTest'));
        kids.push(field(c ? 'key.newKey' : 'key.key', input, null, inId), msg);
        var bl = [saveB];
        if (c) {
          bl.push(h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function (ev) {
            var b = ev.currentTarget; b.disabled = true;
            api.testConnection(c.id).then(function () { toast(t('key.testOk'), 'info'); openKey = s.id; refresh(); },
              function (e) { toast(t('key.failed') + (e && e.message ? ' ' + e.message : ''), 'act'); openKey = s.id; refresh(); });
          } }, t('key.test')));
          bl.push(h('button', { type: 'button', class: 'camp-btn camp-btn--danger-ghost', onclick: function () {
            confirmDialog({ title: t('key.remove'), message: t('key.removeQ', { name: t('set.svc.' + s.id) }), confirmLabel: t('key.removeYes'), danger: true }).then(function (yes) {
              if (!yes) return;
              api.removeConnection(c.id).then(function () { toast(t('key.removed'), 'info'); refresh(); },
                function (e) { toast(t('toast.failed') + (e && e.message ? ' ' + e.message : ''), 'act'); });
            });
          } }, t('key.remove')));
        }
        if (legacy && s.id === 'meta') bl.push(h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function (e) { testMetaConnection(e.currentTarget); } }, t('health.btn')));
        // the safe posting test (1 Dec 2026): may this company's key post on its Page and Instagram? Nothing appears publicly.
        if (s.id === 'meta' && business && (c || legacy)) bl.push(h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', title: t('pub.check.tip'),
          onclick: function (e) { testPosting(business, e.currentTarget); } }, t('pub.check.btn')));
        if (legacy && s.id === 'gemini') bl.push(h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function (e) { testGemini(e.currentTarget); } }, t('aimg.test.btn')));
        kids.push(btns(bl));
      } else kids.push(h('p', { class: 'camp-hint' }, t(business ? 'key.onlyAdmins' : 'key.onlyAgencyAdmins')));
      // For its icon tile (svcTiles): works / problem / not connected, the status chip and what opens below.
      return { id: s.id, state: c ? (c.status === 'ok' ? 'ok' : 'warn') : legacy ? 'ok' : 'none', pill: st,
        chosen: !!business && chosen(s), body: kids };
    }
    // What a Meta token reaches, and "Use for <company>": the Page (with its Instagram) and the ad account.
    function metaFound(c, business) {
      var info = c.info || {}, pages = info.pages || [], accts = info.ad_accounts || [];
      var box = h('div', { class: 'camp-keyfound' }, [h('p', { class: 'camp-sub' }, t('key.meta.owner', { name: (info.owner && info.owner.name) || '—' }))]);
      if (!pages.length && !accts.length) { box.appendChild(h('p', { class: 'camp-warn' }, t('key.meta.nothing'))); return box; }
      var cur = settings.businesses.filter(function (b) { return b.id === business; })[0] || {};
      var curAcct = cur.accounts && cur.accounts[0] ? cur.accounts[0].id : '';
      // Preselect what the company uses now when the token reaches it, else the first thing the token reaches
      // (never an empty choice by accident: that would clear the company's Page or ad account).
      var has = function (list, id) { return !!id && list.some(function (x) { return x.id === id; }); };
      var pageSel = select('camp-meta-page-' + business, [['', t('key.meta.noPage')]].concat(pages.map(function (x) {
        return [x.id, x.name + (x.instagram ? ' · Instagram @' + x.instagram : '')];
      })), has(pages, cur.pageId) ? cur.pageId : (pages[0] ? pages[0].id : ''), function () {});
      var acctSel = select('camp-meta-acct-' + business, [['', t('key.meta.noAcct')]].concat(accts.map(function (x) {
        return [x.id, x.name + ' (' + x.id + (x.currency ? ', ' + x.currency : '') + ')'];
      })), has(accts, curAcct) ? curAcct : (accts[0] ? accts[0].id : ''), function () {});
      var canUse = !!access && access.role === 'admin';
      var use = h('button', { type: 'button', class: 'camp-btn camp-btn--primary', disabled: !canUse, onclick: function () {
        var pg = pages.filter(function (x) { return x.id === pageSel.value; })[0] || null;
        var ac = accts.filter(function (x) { return x.id === acctSel.value; })[0] || null;
        // Replacing a Page or ad account the company already uses needs a yes first.
        var replaces = (cur.pageId && cur.pageId !== (pg ? pg.id : null)) || (curAcct && curAcct !== (ac ? ac.id : null));
        (replaces ? confirmDialog({ title: t('key.meta.replaceTitle'), message: t('key.meta.replaceQ', { name: bizName(business) }), confirmLabel: t('key.meta.replaceYes') }) : Promise.resolve(true)).then(function (yes) {
          if (!yes) return;
          use.disabled = true;
          api.setCompanyMeta(business, { pageId: pg ? pg.id : null, instagramId: pg ? pg.instagram_id : null, adAccountId: ac ? ac.id : null,
            currency: ac ? ac.currency : null, timezone: ac ? ac.timezone : null }).then(function () {
            toast(t('key.meta.used', { name: bizName(business) }), 'info'); openKey = 'meta'; return companiesChanged(null);
          }, function (e) { use.disabled = false; toast(t('toast.failed') + ' ' + errText(e), 'act'); });
        });
      } }, t('key.meta.use', { name: bizName(business) }));
      append(box, [field('key.meta.page', pageSel, null, pageSel.id), field('key.meta.acct', acctSel, null, acctSel.id), btns([use])]);
      if (info.pages_error) box.appendChild(h('p', { class: 'camp-hint' }, t('key.meta.pagesErr') + ' ' + info.pages_error));
      if (info.ad_accounts_error) box.appendChild(h('p', { class: 'camp-hint' }, t('key.meta.acctErr') + ' ' + info.ad_accounts_error));
      return box;
    }
    // One service: a closed row (name + status chip); opened, it shows what it is for, the key fields and the buttons.
    // Shopify (owner, 17 Nov 2026): the store address and the Client ID + Client secret of the company's Shopify app
    // (Dev Dashboard), tested and kept like the other keys; Products then brings names, stock and prices over.
    function shopifyRow(s, business) {
      var c = connOf('shopify', business), info = (c && c.info) || {}, sh = info.shop || {};
      var canEdit = !!access && access.role === 'admin';
      var st = c ? (c.status === 'ok' ? pill(t('shop.st.ok', { name: sh.name || sh.domain || 'Shopify' }), 'on') : pill(t('key.st.error'), 'out')) : pill(t('set.st.none'), 'off');
      var kids = [h('p', { class: 'camp-note' }, t('set.use.shopify'))];
      if (c) {
        kids.push(h('p', { class: 'camp-sub' }, t('shop.found', { name: sh.name || '—', domain: sh.domain || '—', cur: sh.currency || '—' })));
        kids.push(h('p', { class: 'camp-sub' }, info.last_sync_at ? t('shop.lastSync', { when: fmtDateTime(info.last_sync_at), n: info.last_sync_products || 0 }) : t('shop.neverSynced')));
        if (c.status !== 'ok' && c.status_message) kids.push(h('p', { class: 'camp-warn' }, c.status_message));
      }
      if (canEdit) {
        var pre = 'camp-shop-' + business;
        var shopIn = h('input', { type: 'text', id: pre + '-shop', class: 'camp-input', autocomplete: 'off', spellcheck: 'false', placeholder: 'my-store.myshopify.com' });
        shopIn.value = sh.domain || '';
        var idIn = h('input', { type: 'text', id: pre + '-id', class: 'camp-input', autocomplete: 'off', spellcheck: 'false', placeholder: t('shop.idPh') });
        var secIn = h('input', { type: 'password', id: pre + '-secret', class: 'camp-input', autocomplete: 'off', spellcheck: 'false', placeholder: 'shpss_…' });
        var msg = h('p', { class: 'camp-hint', 'aria-live': 'polite' });
        var saveB = h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function () {
          var v = { shop: shopIn.value.trim(), client_id: idIn.value.trim(), client_secret: secIn.value.trim() };
          msg.className = 'camp-hint';
          if (!v.shop || !v.client_id || !v.client_secret) { msg.textContent = t('shop.fill'); (!v.shop ? shopIn : !v.client_id ? idIn : secIn).focus(); return; }
          saveB.disabled = true; msg.textContent = t('key.testing');
          api.saveConnection('shopify', business, JSON.stringify(v)).then(function () {
            secIn.value = ''; toast(t('key.saved', { name: 'Shopify' }), 'info'); openKey = 'shopify'; refresh();
          }, function (e) {
            saveB.disabled = false; secIn.value = ''; msg.className = 'camp-warn';
            msg.textContent = t('key.failed') + (e && e.message ? ' ' + e.message : ''); toast(t('key.notSaved'), 'act');
          });
        } }, t(c ? 'key.replace' : 'key.saveTest'));
        kids.push(field('set.f.shopDomain', shopIn, null, shopIn.id), field('shop.f.clientId', idIn, null, idIn.id),
          field('shop.f.secret', secIn, t('shop.where'), secIn.id), msg);
        var bl = [saveB];
        if (c) {
          bl.push(h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function (ev) {
            var b = ev.currentTarget; b.disabled = true;
            api.testConnection(c.id).then(function () { toast(t('key.testOk'), 'info'); openKey = 'shopify'; refresh(); },
              function (e) { toast(t('key.failed') + (e && e.message ? ' ' + e.message : ''), 'act'); openKey = 'shopify'; refresh(); });
          } }, t('key.test')));
          bl.push(h('button', { type: 'button', class: 'camp-btn camp-btn--danger-ghost', onclick: function () {
            confirmDialog({ title: t('key.remove'), message: t('key.removeQ', { name: 'Shopify' }), confirmLabel: t('key.removeYes'), danger: true }).then(function (yes) {
              if (!yes) return;
              api.removeConnection(c.id).then(function () { toast(t('key.removed'), 'info'); refresh(); },
                function (e) { toast(t('toast.failed') + (e && e.message ? ' ' + e.message : ''), 'act'); });
            });
          } }, t('key.remove')));
        }
        kids.push(btns(bl));
      } else kids.push(h('p', { class: 'camp-hint' }, t('key.onlyAdmins')));
      return { id: 'shopify', state: c ? (c.status === 'ok' ? 'ok' : 'warn') : 'none', pill: st, chosen: !!business && chosen(s), body: kids };
    }
    function service(s, business) {
      if (live && s.id === 'shopify' && business) return shopifyRow(s, business);
      if (live && KEY_LIVE.indexOf(s.id) !== -1) return keyRow(s, business);
      var onServer = live && (s.id === 'meta' || s.id === 'gemini'); // live mode: these keys already sit in the server's secrets
      var kids = [h('p', { class: 'camp-note' }, t('set.use.' + s.id))];
      (s.fields || []).forEach(function (f, i) {
        var id = 'camp-key-' + s.id + '-' + i;
        kids.push(field(f[0], h('input', { type: f[1], id: id, class: 'camp-input', disabled: true, autocomplete: 'off', spellcheck: 'false',
          placeholder: t(onServer ? 'set.keyServer' : 'set.keyPh') }), null, id));
      });
      var b = s.connect ? [soonBtn(s.connect)] : [soonBtn('set.save'), soonBtn('set.remove', { danger: true })];
      if (s.id === 'meta') {
        b.push(live ? h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function (e) { testMetaConnection(e.currentTarget); } }, t('health.btn')) : soonBtn('health.btn'));
      }
      if (s.id === 'gemini') {
        b.push(live ? h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function (e) { testGemini(e.currentTarget); } }, t('aimg.test.btn')) : soonBtn('aimg.test.btn'));
      }
      kids.push(btns(b));
      return { id: s.id, state: onServer ? 'ok' : 'soon', pill: pill(t(onServer ? 'set.st.server' : 'set.st.none'), onServer ? 'on' : 'off'),
        chosen: chosen(s), body: kids };
    }
    // Services as a row of icon tiles; a click opens that service in the panel below the row (one at a time),
    // a second click, Close or Esc closes it. gid: the row's id; list: what keyRow() / service() return.
    function svcTiles(gid, list) {
      var panel = h('div', { class: 'camp-svcpanel', id: 'camp-svcpanel-' + gid, role: 'region', hidden: true });
      var tiles = [];
      function close(back) {
        tiles.forEach(function (x) { x.setAttribute('aria-expanded', 'false'); });
        panel.hidden = true; panel.innerHTML = '';
        if (back) back.focus();
      }
      function open(it, tile) {
        close(null);
        tile.setAttribute('aria-expanded', 'true');
        panel.setAttribute('aria-labelledby', tile.id);
        append(panel, [h('div', { class: 'camp-svcpanel__head' }, [
          h('h3', { class: 'camp-h3' }, t('set.svc.' + it.id)), it.chosen ? pill(t('set.chosen'), 'picture') : null, it.pill,
          h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small camp-svcpanel__close', onclick: function () { close(tile); } }, t('common.close'))
        ])].concat(it.body));
        panel.hidden = false;
      }
      panel.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        var tile = tiles.filter(function (x) { return x.getAttribute('aria-expanded') === 'true'; })[0];
        e.stopPropagation(); close(tile || null);
      });
      list.forEach(function (it) {
        var tile = h('button', { type: 'button', class: 'camp-svcicon camp-svcicon--' + it.state, id: 'camp-svctile-' + gid + '-' + it.id,
          'aria-expanded': 'false', 'aria-controls': panel.id }, [
          svcIcon(it.id, it.state),
          h('span', { class: 'camp-svcicon__name' }, t('set.svc.' + it.id)),
          it.state === 'soon' ? h('span', { class: 'camp-svcicon__soon', 'aria-hidden': 'true' }, t('set.tile.soon')) : null,
          h('span', { class: 'visually-hidden' }, ', ' + t(it.state === 'soon' ? 'set.tile.soonLong' : 'set.tile.' + it.state))
        ]);
        tile.addEventListener('click', function () { if (tile.getAttribute('aria-expanded') === 'true') close(null); else open(it, tile); });
        tiles.push(tile);
        if (openKey === it.id) open(it, tile);
      });
      return [h('div', { class: 'camp-svcgrid' }, tiles), panel];
    }
    // The services ticked for this company (channels and work tools) come first in their group.
    function chosen(s) {
      return !!biz && ((s.ch || []).some(function (c) { return biz.channels.indexOf(c) !== -1; }) || (!!s.tool && biz.tools.indexOf(s.tool) !== -1));
    }
    var conn = [h('p', {}, t('set.conn.intro')), h('p', { class: 'camp-warn' }, t('set.conn.security'))];
    SERVICES.forEach(function (g) {
      var list = g[1].filter(chosen).concat(g[1].filter(function (s) { return !chosen(s); }));
      conn.push(h('h3', { class: 'camp-h3 camp-svcgroup' }, t('set.grp.' + g[0])));
      conn = conn.concat(svcTiles(g[0], list.map(function (s) { return service(s, biz ? biz.id : null); })));
    });
    var ai = [h('p', {}, t('key.ai.intro')), h('p', { class: 'camp-warn' }, t('set.conn.security')),
      keys.err ? h('p', { class: 'camp-warn' }, t('key.err.db')) : null].concat(
      svcTiles('ai', AI_SERVICES.map(function (s) { return service(s, null); })));
    if (keys.err) conn.splice(2, 0, h('p', { class: 'camp-warn' }, t('key.err.db')));
    var notify = h('fieldset', { class: 'camp-fieldset', disabled: true }, [h('legend', { class: 'visually-hidden' }, t('set.notify'))].concat(['rejected', 'daily', 'lowStock', 'weekly'].map(function (k) {
      var id = 'camp-set-n-' + k;
      return h('label', { class: 'camp-option camp-option--off', for: id }, [h('input', { type: 'checkbox', id: id, disabled: true }), h('span', {}, t('set.n.' + k))]);
    })));
    var danger = [['export', false], ['delHistory', true], ['delLibrary', true], ['delProducts', true], ['delAccount', true]].map(function (d) {
      var id = 'camp-set-d-' + d[0];
      return h('div', { class: 'camp-dz' }, [h('p', { class: 'camp-dz__text', id: id }, t('set.' + d[0] + '.d')), soonBtn('set.' + d[0], { danger: d[1], describedBy: id })]);
    });
    render(h('div', { class: 'camp-settings' }, [
      pageHead('nav.settings'),
      h('p', { class: 'camp-note' }, t('set.intro')),
      card('account', 'set.account', [h('p', {}, t('set.signedIn', { email: user ? user.email : '' })), btns([soonBtn('set.changePassword'), soonBtn('set.signOutAll')])]),
      card('companies', 'co.title', companiesCard()),
      card('ai', 'key.ai.title', ai),
      biz ? h('section', { class: 'camp-card', 'aria-labelledby': 'camp-set-conn' },
        [h('h2', { class: 'camp-h2', id: 'camp-set-conn' }, t('set.connFor', { name: biz.name })), h('p', { class: 'camp-note' }, t('set.conn.perCompany'))].concat(conn)) : null,
      card('limits', 'set.limits', [
        h('p', { class: 'camp-note' }, t(live ? 'set.lim.live' : 'set.lim.mock')),
        kv([[t('set.lim.daily'), money(L.maxDailyBudget)],
          [t('set.lim.total'), L.maxTotalBudget != null ? money(L.maxTotalBudget) : t('set.lim.derived', { total: money(L.maxDailyBudget * L.maxDays) })],
          [t('set.lim.days'), t('set.lim.daysN', { n: L.maxDays })]]),
        btns([soonBtn('set.lim.change')])
      ]),
      card('team', 'set.team', teamCard()),
      card('notify', 'set.notify', [h('p', { class: 'camp-note' }, t('set.notify.note')), notify]),
      card('data', 'set.data', [h('p', { class: 'camp-note' }, t('set.data.note'))].concat(danger), 'danger')
    ]), 'nav.settings');
    openKey = null;
  }

  /* ---------------------------------------------------------------------
     12. AI Assistant (mock replies; never acts by itself)
     --------------------------------------------------------------------- */
  function chatLog() { return $('#camp-chat-log'); }
  function addMsg(m) { chat.push(m); drawChat(); }
  function drawChat() {
    var log = chatLog(); if (!log) return;
    log.innerHTML = '';
    if (!chat.length) log.appendChild(h('p', { class: 'camp-note' }, t('ai.hello')));
    chat.forEach(function (m) {
      var el = h('div', { class: 'camp-msg camp-msg--' + m.role }, [h('p', {}, m.text)]);
      if (m.tool) el.appendChild(toolCard(m));
      log.appendChild(el);
    });
    log.scrollTop = log.scrollHeight;
  }
  function toolCard(m) {
    var tl = m.tool, p = tl.params, card = h('div', { class: 'camp-tool' });
    var rows;
    if (tl.kind === 'create_campaign') {
      card.appendChild(h('strong', {}, t('tool.createCampaign', { daily: money(p.dailyBudget), days: p.days })));
      rows = [[t('wiz.name'), p.name], [t('wiz.goal'), t('goal.' + p.goal)], [t('wiz.location'), locName(p.audience.location)], [t('wiz.total'), h('strong', {}, money(p.dailyBudget * p.days))]];
    } else if (tl.kind === 'create_post') {
      card.appendChild(h('strong', {}, t('tool.createPost')));
      rows = [[t('wiz.caption'), p.caption], [t('comp.cost'), t('tool.free')]];
    } else {
      card.appendChild(h('strong', {}, t('tool.pause', { name: p.name })));
      rows = [[t('col.status'), t('status.active') + ' > ' + t('status.paused')]];
    }
    card.appendChild(kv(rows));
    if (tl.kind === 'create_campaign') card.appendChild(h('p', { class: 'camp-note' }, t('tool.pausedNote')));
    if (tl.state) { card.appendChild(h('p', { class: 'camp-tool__state' }, t('tool.state.' + tl.state))); return card; }
    function done(state, toastKey) { tl.state = state; if (toastKey) toast(t(toastKey)); drawChat(); }
    var bar = h('div', { class: 'camp-btnrow' }, [
      h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--primary', onclick: function () {
        var job = tl.kind === 'create_campaign' ? api.createCampaign(p, 'assistant')
          : tl.kind === 'create_post' ? api.savePost(p, 'assistant') : api.moveCampaign(p.id, 'paused', 'assistant');
        job.then(function () { done('approved', 'tool.done'); }).catch(function (e) { toast(t('toast.failed') + ' ' + e.message, 'act'); });
      } }, t('tool.approve')),
      h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--ghost', onclick: function () { done('rejected'); } }, t('tool.reject')),
      tl.kind !== 'pause_campaign' ? h('button', { type: 'button', class: 'camp-btn camp-btn--small camp-btn--ghost', onclick: function () {
        tl.state = 'edited'; drawChat(); closeDrawer(true);
        if (tl.kind === 'create_campaign') { wizard = newWizard({ name: p.name, goal: p.goal, accountId: p.accountId, dailyBudget: p.dailyBudget, days: p.days, location: p.audience.location, caption: p.caption, imageIds: p.imageIds }); go('#/campaigns/new'); }
        else { composerPrefill = { caption: p.caption, productIds: (p.productIds || []).slice(), imageIds: (p.imageIds || []).slice() }; go('#/posts/new'); }
      } }, t('tool.edit')) : null
    ]);
    card.appendChild(bar);
    return card;
  }
  function reply(q) {
    var s = q.toLowerCase();
    var has = function (re) { return re.test(s); };
    var biz = ctx.business;
    if (!hasCompany()) return Promise.resolve({ role: 'bot', text: t('co.first.text') }); // nothing to act on yet (D-49)
    if (has(/pause|stop|შეაჩერ|გააჩერ/)) {
      return api.listCampaigns({ business: biz, status: 'active' }).then(function (rows) {
        if (!rows.length) return { role: 'bot', text: t('ai.noActive') };
        return { role: 'bot', text: t('ai.pause'), tool: { kind: 'pause_campaign', params: { id: rows[0].id, name: rows[0].name } } };
      });
    }
    if (has(/post|caption|write|draft|პოსტ|ტექსტ/)) {
      return Promise.all([api.listProducts(biz), api.listImages(biz)]).then(function (r) {
        cacheImages(r[1]);
        // Prefer a product with a price (stock rows may have none); no product at all -> a plain caption.
        var prod = r[0].filter(function (x) { return x.price != null; })[0] || r[0][0] || null;
        var caption = !prod ? t('ai.campaignCaption') : AdsI18n.lang() === 'ka'
          ? fillTemplate(settings.georgianTemplates[0], [prod]) : t('ai.postCaption', { product: prod.displayName || prod.name_en });
        return { role: 'bot', text: t('ai.post'), tool: { kind: 'create_post', params: { business: biz, productIds: prod ? [prod.id] : [], caption: caption, imageIds: r[1][0] ? [r[1][0].id] : [] } } };
      });
    }
    if (has(/campaign|ad\b|ads\b|advert|კამპან|რეკლამ/)) {
      if (!biz || !accounts(biz).length) return Promise.resolve({ role: 'bot', text: t('co.noAccountAi') }); // a new company has no ad account yet
      return api.listImages(biz).then(function (imgs) {
        cacheImages(imgs);
        var accs = accounts(biz);
        return { role: 'bot', text: t('ai.campaign'), tool: { kind: 'create_campaign', params: {
          business: biz, accountId: ctx.account !== 'all' ? ctx.account : accs[0].id, name: t('ai.campaignName', { biz: bizName(biz) }), goal: 'messages', dailyBudget: 2, days: 5,
          audience: { location: 'tbilisi', ageMin: 25, ageMax: 55, gender: 'all' }, caption: t('ai.campaignCaption'), imageIds: imgs[0] ? [imgs[0].id] : [] } } };
      });
    }
    if (has(/how|week|perform|result|spend|როგორ|კვირ|შედეგ/)) {
      return api.getDashboard({ range: 7, business: biz, account: 'all' }).then(function (d) {
        return { role: 'bot', text: t('ai.stats', { spend: money(d.kpis.spend), msgs: num(d.kpis.messages), cpm: money(d.kpis.costPerMessage), active: d.kpis.activeCampaigns }) };
      });
    }
    return Promise.resolve({ role: 'bot', text: t('ai.fallback') });
  }
  function ask(q) {
    q = q.trim(); if (!q) return;
    addMsg({ role: 'user', text: q });
    setTimeout(function () {
      reply(q).then(addMsg).catch(function () { addMsg({ role: 'bot', text: t('common.errorText') }); });
    }, 450);
  }
  function buildAssistant() {
    assistant.innerHTML = '';
    var input = h('input', { type: 'text', id: 'camp-chat-in', class: 'camp-input', autocomplete: 'off', 'aria-label': t('ai.input'), placeholder: t('ai.input') });
    assistant.appendChild(h('div', { class: 'camp-drawer__head' }, [
      h('h2', { class: 'camp-h2', id: 'camp-ai-title' }, t('ai.title')),
      h('button', { type: 'button', class: 'camp-iconbtn', 'aria-label': t('common.close'), onclick: function () { closeDrawer(); } }, '✕')]));
    assistant.appendChild(h('p', { class: 'camp-note camp-ai__note' }, t('ai.note')));
    assistant.appendChild(h('div', { id: 'camp-chat-log', class: 'camp-chat', role: 'log', 'aria-live': 'polite', tabindex: '0', 'aria-label': t('ai.title') }));
    assistant.appendChild(h('div', { class: 'camp-chips camp-chips--wrap' }, ['ai.chip1', 'ai.chip2', 'ai.chip3', 'ai.chip4'].map(function (k) {
      return h('button', { type: 'button', class: 'camp-filter', onclick: function () { ask(t(k)); } }, t(k));
    })));
    assistant.appendChild(h('form', { class: 'camp-chatform', onsubmit: function (e) { e.preventDefault(); ask(input.value); input.value = ''; } }, [input, h('button', { type: 'submit', class: 'camp-btn camp-btn--primary' }, t('ai.send'))]));
    drawChat();
  }

  /* ---------------------------------------------------------------------
     12b. Companies, team, approvals board, brands (11 Nov 2026, the owner's voice notes; plan
          D:\Web Development\Phantasma Library\workstreams\ads-companies-plan-2026-11-11.md, ADS-32...36).
          An agency's workspace holds several unrelated companies, each with its own settings.
          SAMPLE MODE until the database update (ADS-37): live mode reads the companies from the
          database but cannot add or change them, nor the team, here yet; brands and the board use
          the demo state in both modes (the pages say so).
     --------------------------------------------------------------------- */
  // Ticks in a fieldset. options: [[value, label]]. The fieldset gets .values() = the ticked values.
  function checkGroup(name, legendKey, options, values, hintKey) {
    var boxes = [];
    var fs = h('fieldset', { class: 'camp-fieldset' }, [h('legend', { class: 'camp-label' }, t(legendKey)),
      hintKey ? h('p', { class: 'camp-hint' }, t(hintKey)) : null,
      h('div', { class: 'camp-checks' }, options.map(function (o) {
        var id = name + '-' + o[0];
        var cb = h('input', { type: 'checkbox', id: id, value: o[0], checked: (values || []).indexOf(o[0]) !== -1 });
        boxes.push(cb);
        return h('label', { class: 'camp-option', for: id }, [cb, h('span', {}, o[1])]);
      }))]);
    fs.values = function () { return boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; }); };
    return fs;
  }
  function formError() { return h('p', { class: 'camp-warn', role: 'alert', hidden: true }); }
  function showFormError(el, e) { el.textContent = errText(e) || t('toast.failed'); el.hidden = false; }
  function textArea(id, value, max, rows) {
    var a = h('textarea', { id: id, class: 'camp-input camp-textarea', maxlength: String(max), rows: String(rows || 3) });
    a.value = value || '';
    return a;
  }
  function hasCompany() { return !!(ctx.business && settings.businesses.some(function (b) { return b.id === ctx.business; })); }

  // The company form in three parts: the first-visit window shows one part per step, Settings all of
  // them. c: the company or null. Returns { parts, name (input), read() }.
  function companyForm(c) {
    var R = api.workspaceRules;
    c = c || { name: '', about: '', goal: '', channels: [], tools: [], workType: '', inbox: false };
    var name = h('input', { type: 'text', id: 'camp-co-name', class: 'camp-input', maxlength: '80', autocomplete: 'organization', value: c.name || '' });
    var about = textArea('camp-co-about', c.about, R.textMax), goal = textArea('camp-co-goal', c.goal, R.textMax);
    var channels = checkGroup('camp-co-ch', 'co.channels', R.channels.map(function (k) { return [k, t('ch.' + k)]; }), c.channels, 'co.channels.hint');
    var tools = checkGroup('camp-co-tl', 'co.tools', R.tools.map(function (k) { return [k, t('tool.' + k)]; }), c.tools, 'co.tools.hint');
    var work = c.workType || 'both';
    var inbox = h('input', { type: 'checkbox', id: 'camp-co-inbox', checked: !!c.inbox });
    return {
      name: name,
      parts: [
        h('div', { class: 'camp-coform__part' }, [
          field('co.name', name, null, 'camp-co-name'),
          field('co.about', about, t('co.about.hint'), 'camp-co-about'),
          field('co.goal', goal, t('co.goal.hint'), 'camp-co-goal')
        ]),
        h('div', { class: 'camp-coform__part' }, [channels]),
        h('div', { class: 'camp-coform__part' }, [
          radioGroup('camp-co-wt', 'co.work', R.workTypes.map(function (k) { return [k, 'co.wt.' + k, 'co.wt.' + k + '.d']; }), work, function (v) { work = v; }),
          tools,
          h('fieldset', { class: 'camp-fieldset' }, [h('legend', { class: 'camp-label' }, t('co.inboxLegend')),
            h('label', { class: 'camp-option', for: 'camp-co-inbox' }, [inbox, h('span', {}, [h('strong', {}, t('co.inbox')), h('span', { class: 'camp-sub' }, t('co.inbox.d'))])])])
        ])
      ],
      read: function () {
        return { name: name.value, about: about.value, goal: goal.value, channels: channels.values(), tools: tools.values(), workType: work, inbox: inbox.checked };
      }
    };
  }
  // After a company was added or changed: settings again, then the top bar and the view.
  // switchTo: a new company becomes the one selected in the top bar.
  function companiesChanged(switchTo) {
    return api.getSettings().then(function (s) {
      settings = s;
      if (switchTo) { ctx.business = switchTo; ctx.account = 'all'; campAccount = 'all'; wizard = null; saveCtx(); }
      buildTopbar(); firstRender = 'focus'; refresh();
    });
  }
  function switchCompany(id) {
    ctx.business = id; ctx.account = 'all'; campAccount = 'all'; wizard = null; styCompany = null;
    saveCtx(); buildTopbar(); firstRender = 'focus'; refresh();
    toast(t('co.switched', { name: bizName(id) }), 'info');
  }
  // Settings → Add / Edit company, and "+ Add company" in the top bar. Resolves with the saved company or null.
  function companyDialog(c) {
    var f = companyForm(c), saved = null, err = formError();
    return openDialog({
      title: c ? t('co.editTitle', { name: c.name }) : t('co.addTitle'), wide: true,
      body: h('div', { class: 'camp-coform' }, [f.parts[0], h('h3', { class: 'camp-h3' }, t('co.step.channels')), f.parts[1],
        h('h3', { class: 'camp-h3' }, t('co.step.work')), f.parts[2], err]),
      actions: [{ value: 'save', label: t(c ? 'co.save' : 'co.create') }],
      onAction: function () {
        err.hidden = true;
        var d = f.read(); if (c) d.id = c.id;
        return api.saveCompany(d).then(function (co) {
          saved = co;
          toast(t(c ? 'co.saved' : 'co.created', { name: co.name }), 'info');
          return companiesChanged(c ? null : co.id);
        }, function (e) { showFormError(err, e); if (e.key === 'co.err.name' || e.key === 'co.err.taken') f.name.focus(); return false; });
      },
      onOpen: function () { f.name.focus(); }
    }).then(function () { return saved; });
  }
  // First visit without a company (owner, 11 Nov 2026): three short steps. "Skip for now" (or closing
  // the window) opens the empty tool and is remembered; Settings → Companies shows the same form.
  function openOnboarding() {
    var f = companyForm(null), step = 0, done = false, closeIt = null, busy = false;
    var keys = ['co.step.about', 'co.step.channels', 'co.step.work'];
    var count = h('p', { class: 'camp-onb__count', 'aria-live': 'polite' });
    var panel = h('div', { class: 'camp-onb__panel' }), err = formError();
    var back = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { show(step - 1); } }, t('common.back'));
    var next = h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: forward }, t('common.next'));
    var skip = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { if (closeIt) closeIt(null); } }, t('onb.skip'));
    function show(i) {
      step = i; err.hidden = true;
      panel.innerHTML = ''; panel.appendChild(f.parts[i]);
      count.textContent = t('onb.stepOf', { n: i + 1, total: keys.length, name: t(keys[i]) });
      back.hidden = i === 0;
      next.textContent = t(i === keys.length - 1 ? 'onb.create' : 'common.next');
      var first = $('input, textarea', panel); if (first) first.focus();
    }
    function forward() {
      if (busy) return;
      if (step === 0 && !f.name.value.trim()) { showFormError(err, { key: 'co.err.name' }); f.name.focus(); return; }
      if (step < keys.length - 1) { show(step + 1); return; }
      busy = true; next.disabled = true;
      api.saveCompany(f.read()).then(function (co) {
        done = true;
        if (closeIt) closeIt('done');
        toast(t('onb.created', { name: co.name }), 'info');
        return companiesChanged(co.id);
      }, function (e) {
        busy = false; next.disabled = false;
        showFormError(err, e);
        if (e.key === 'co.err.name' || e.key === 'co.err.taken') { show(0); showFormError(err, e); f.name.focus(); }
      });
    }
    return openDialog({
      title: t('onb.title'), wide: true, noCancel: true,
      body: h('div', { class: 'camp-onb' }, [h('p', {}, t('onb.intro')), count, panel, err,
        h('div', { class: 'camp-onb__nav' }, [skip, h('span', { class: 'camp-onb__gap' }), back, next])]),
      onOpen: function (dlg, btns, close) { closeIt = close; show(0); }
    }).then(function () {
      if (done) return;
      return api.skipOnboarding().then(function () {
        settings.onboarding = { skipped: true };
        toast(t('onb.skipped'), 'info');
      });
    });
  }
  // Pages that need a company, while there is none (D-49): one way out, "Create a company".
  function viewNoCompany(titleKey) {
    render(h('div', {}, [pageHead(titleKey), emptyState('co.first.title', 'co.first.text',
      h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function () { companyDialog(null); } }, t('co.add')))]), titleKey);
  }

  /* ---- Settings: the Companies card and the Team card ---- */
  function companiesCard() {
    var live = liveMode(), list = settings.businesses;
    var items = list.length ? h('ul', { class: 'camp-colist' }, list.map(function (c) {
      var cur = c.id === ctx.business;
      return h('li', { class: 'camp-colist__item' + (cur ? ' is-current' : '') }, [
        h('div', { class: 'camp-colist__head' }, [h('strong', { class: 'camp-colist__name' }, c.name), cur ? pill(t('co.current'), 'on') : null]),
        c.about ? h('p', { class: 'camp-colist__about' }, c.about) : null,
        kv([[t('co.k.channels'), c.channels.length ? c.channels.map(function (k) { return t('ch.' + k); }).join(', ') : t('co.none.dash')],
          [t('co.k.work'), c.workType ? t('co.wt.' + c.workType) : t('co.none.dash')],
          [t('set.biz.accounts'), c.accounts.length ? c.accounts.map(function (a) { return a.name; }).join(', ') : t('co.noAccounts')]]),
        h('div', { class: 'camp-btnrow' }, [
          h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', onclick: function () { companyDialog(c); } }, t('co.edit')),
          cur ? null : h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', onclick: function () { switchCompany(c.id); } }, t('co.switch'))
        ])
      ]);
    })) : h('p', {}, t('co.none.text'));
    return [h('p', { class: 'camp-note' }, t(live ? 'co.live' : 'co.note')), items,
      h('div', { class: 'camp-btnrow' }, [h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function () { companyDialog(null); } }, t('co.add'))])];
  }
  function roleOptions() { return api.workspaceRules.roles.map(function (r) { return [r, 'role.' + r, 'role.' + r + '.d']; }); }
  // Invite (m = null) or change a member's role and companies. Resolves true when saved.
  function memberDialog(m) {
    var ok = false, role = m ? m.role : 'viewer', err = formError();
    var email = h('input', { type: 'email', id: 'camp-tm-email', class: 'camp-input', maxlength: '200', autocomplete: 'off', spellcheck: 'false', value: m ? m.email : '', disabled: !!m });
    var cos = settings.businesses.length
      ? checkGroup('camp-tm-co', 'team.companies', settings.businesses.map(function (b) { return [b.id, b.name]; }), m ? m.companies : [], 'team.companies.hint')
      : h('p', { class: 'camp-note' }, t('team.noCos'));
    return openDialog({
      title: m ? t('team.changeTitle', { email: m.email }) : t('team.inviteTitle'), wide: true,
      body: h('div', { class: 'camp-coform' }, [field('team.email', email, m ? null : t('team.email.hint'), 'camp-tm-email'),
        radioGroup('camp-tm-role', 'team.role', roleOptions(), role, function (v) { role = v; }), cos, err]),
      actions: [{ value: 'save', label: t(m ? 'team.save' : 'team.send') }],
      onAction: function () {
        err.hidden = true;
        var d = { email: email.value, role: role, companies: cos.values ? cos.values() : [] };
        return (m ? api.updateMember(m.id, d) : api.inviteMember(d)).then(function (x) {
          ok = true;
          toast(t(m ? 'team.saved' : liveMode() ? 'team.sentLive' : 'team.sentSample', { email: x.email || email.value }), 'info');
        }, function (e) { showFormError(err, e); if (!m) email.focus(); return false; });
      },
      onOpen: function () { if (!m) email.focus(); }
    }).then(function () { return ok; });
  }
  function teamCard() {
    var live = liveMode(), box = h('div', {}, skeleton(2));
    var invite = h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function () { memberDialog(null).then(function (ok) { if (ok) load(); }); } }, t('team.invite'));
    function scope(m) { return m.companies.length ? m.companies.map(bizName).join(', ') : t('team.allCos'); }
    function load() {
      api.listMembers().then(draw, function (e) {
        box.innerHTML = '';
        // Only Admins for all companies manage the team (0039); others see a plain note.
        if (e && e.key === 'team.err.notAllowed') { invite.hidden = true; box.appendChild(h('p', { class: 'camp-note' }, t('team.onlyAdmins'))); return; }
        box.appendChild(errorState(load));
      });
    }
    function draw(list) {
      box.innerHTML = '';
      box.appendChild(h('ul', { class: 'camp-team' }, list.map(function (m) {
        return h('li', { class: 'camp-team__row' }, [
          h('div', { class: 'camp-team__who' }, [h('strong', { class: 'camp-team__mail' }, m.email + (m.me ? ' ' + t('team.you') : '')),
            h('span', { class: 'camp-sub' }, t(m.companies.length ? 'team.scopeSome' : 'team.scopeAll', { list: scope(m) }))]),
          h('div', { class: 'camp-team__tags' }, [pill(t('role.' + m.role), 'role-' + m.role), m.status === 'invited' ? pill(t('team.invited'), 'off') : null]),
          m.me ? null : h('div', { class: 'camp-team__acts' }, [
            h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', onclick: function () { memberDialog(m).then(function (ok) { if (ok) load(); }); } }, t('team.change')),
            h('button', { type: 'button', class: 'camp-btn camp-btn--danger-ghost camp-btn--small', onclick: function () {
              confirmDialog({ title: t(m.status === 'invited' ? 'team.cancelInvite' : 'team.remove'), message: t('team.removeQ', { email: m.email }), confirmLabel: t('team.removeYes'), danger: true }).then(function (yes) {
                if (!yes) return;
                api.removeMember(m.id).then(function () { toast(t('team.removed', { email: m.email }), 'info'); load(); }, function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); });
              });
            } }, t(m.status === 'invited' ? 'team.cancelInvite' : 'team.remove'))
          ])
        ]);
      })));
    }
    load();
    return [h('p', { class: 'camp-note' }, t(live ? 'team.live' : 'team.note')), box,
      h('details', { class: 'camp-details' }, [h('summary', {}, t('team.rolesTitle')),
        kv(roleOptions().map(function (r) { return [t(r[1]), t(r[2])]; }))]),
      h('div', { class: 'camp-btnrow' }, [invite])];
  }

  /* ---- Approvals board (D-52): Waiting for approval / Approved / Running, posts and campaigns ---- */
  var apKind = 'all';
  var access = null;     // { role, allCompanies, companies } of the signed-in person (live: ads_my_access, 0039)
  var goalsCache = [];   // post goals, loaded at start and after edits in Settings
  function viewApprovals(tok) {
    var body = h('div', {}, skeleton(3));
    var kinds = ['all', 'post', 'campaign'].map(function (k) {
      return h('button', { type: 'button', class: 'camp-filter', 'aria-pressed': String(k === apKind), onclick: function () {
        apKind = k;
        kinds.forEach(function (b, i) { b.setAttribute('aria-pressed', String(['all', 'post', 'campaign'][i] === apKind)); });
        load();
      } }, t('ap.kind.' + k));
    });
    render(h('div', {}, [
      pageHead('ap.nav'),
      h('p', { class: 'camp-note' }, t('ap.intro', { name: bizName(ctx.business) })),
      liveMode() ? h('p', { class: 'camp-warn' }, t('ap.sample')) : null,
      h('div', { class: 'camp-chips', role: 'group', 'aria-label': t('ap.show') }, kinds),
      body
    ]), 'ap.nav');
    load();
    function load(focusCol) {
      api.listApprovals({ business: ctx.business, kind: apKind === 'all' ? null : apKind }).then(function (r) {
        if (stale(tok)) return;
        body.innerHTML = '';
        body.appendChild(h('div', { class: 'camp-board' }, ['waiting', 'approved', 'running'].map(function (col) {
          var items = r[col];
          return h('section', { class: 'camp-board__col camp-board__col--' + col, 'aria-labelledby': 'camp-ap-' + col }, [
            h('h2', { class: 'camp-board__title', id: 'camp-ap-' + col, tabindex: '-1' }, [t('ap.col.' + col), h('span', { class: 'camp-board__n' }, num(items.length))]),
            items.length ? h('ul', { class: 'camp-board__list' }, items.map(function (it) { return card(it, col); })) : h('p', { class: 'camp-note' }, t('ap.empty.' + col))
          ]);
        })));
        if (focusCol) { var hd = $('#camp-ap-' + focusCol, main); if (hd) hd.focus(); }
      }, function () { if (!stale(tok)) { body.innerHTML = ''; body.appendChild(errorState(function () { load(); })); } });
    }
    function card(it, col) {
      var title = it.kind === 'campaign' ? it.name : it.caption ? (it.caption.length > 110 ? it.caption.slice(0, 110) + '…' : it.caption) : t('ap.noCaption');
      var meta = it.kind === 'campaign' ? t('ap.budget', { daily: money(it.dailyBudget), days: it.days, total: money(api.total(it)) })
        : it.when ? t(it.status === 'published' ? 'ap.publishedAt' : 'ap.scheduledAt', { when: fmtDateTime(it.when) }) : '';
      var acts = [h('a', { class: 'camp-btn camp-btn--ghost camp-btn--small', href: it.kind === 'post' ? '#/posts/' + it.id : '#/campaigns' }, t('ap.open'))];
      if (col === 'waiting') {
        acts.unshift(h('button', { type: 'button', class: 'camp-btn camp-btn--primary camp-btn--small', onclick: function () {
          api.approveItem(it.kind, it.id).then(function () { toast(t('ap.approvedToast', { name: title }), 'info'); load('approved'); },
            function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); });
        } }, t('ap.approve')),
        h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', onclick: function () { sendBackDialog(it, title).then(function (ok) { if (ok) load('waiting'); }); } }, t('ap.sendBack')));
      }
      var img = it.imageIds && it.imageIds[0] ? imageEl(it.imageIds[0], 'camp-board__img') : null;
      if (img && img.tagName === 'IMG') img.alt = '';
      return h('li', { class: 'camp-board__card' }, [
        img,
        h('div', { class: 'camp-board__body' }, [
          h('div', { class: 'camp-board__top' }, [pill(t('ap.one.' + it.kind), it.kind === 'post' ? 'picture' : 'element'), chip(it.status)]),
          h('p', { class: 'camp-board__name' }, title),
          meta ? h('p', { class: 'camp-sub' }, meta) : null,
          it.approval && it.approval.state === 'approved' ? h('p', { class: 'camp-sub' }, t('ap.by', { who: it.approval.by, when: fmtDateTime(it.approval.at) })) : null,
          h('div', { class: 'camp-btnrow camp-btnrow--tight' }, acts)
        ])
      ]);
    }
  }
  function sendBackDialog(it, title) {
    var note = textArea('camp-ap-note', '', api.workspaceRules.feedbackMax, 3), ok = false;
    return openDialog({
      title: t('ap.sendBackTitle'),
      body: h('div', {}, [h('p', {}, rich(t('ap.sendBackText', { name: title }))), field('ap.note', note, t('ap.note.hint'), 'camp-ap-note')]),
      actions: [{ value: 'send', label: t('ap.sendBack') }],
      onAction: function () {
        return api.sendBack(it.kind, it.id, note.value).then(function () { ok = true; toast(t('ap.sentBackToast'), 'info'); },
          function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); return false; });
      },
      onOpen: function () { note.focus(); }
    }).then(function () { return ok; });
  }

  /* ---- Brands (D-53): a company can have several; sample picture + feedback ---- */
  function viewBrands(tok) {
    var body = h('div', {}, skeleton(2));
    // The list behind the dialog is refreshed after every save, so a new brand shows at once (owner, 14 Dec 2026).
    var add = h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function () { brandDialog(null, function () { load(); }).then(function (b) { if (b) load(b.id); }); } }, t('br.new'));
    render(h('div', {}, [
      pageHead('br.nav', [add]),
      knowledgeCard(tok),
      h('p', { class: 'camp-note' }, t('br.intro', { name: bizName(ctx.business) })),
      body
    ]), 'br.nav');
    load();
    function load(focusId) {
      api.listBrands(ctx.business).then(function (list) {
        if (stale(tok)) return;
        body.innerHTML = '';
        if (!list.length) { body.appendChild(emptyState('br.none.title', 'br.none.text', null, { name: bizName(ctx.business) })); return; }
        body.appendChild(h('ul', { class: 'camp-brands' }, list.map(card)));
        var el = focusId ? $('.camp-brand__open[data-id="' + focusId + '"]', main) : null;
        if (el) el.focus();
      }, function () { if (!stale(tok)) { body.innerHTML = ''; body.appendChild(errorState(function () { load(); })); } });
    }
    function card(b) {
      return h('li', { class: 'camp-brand' }, [
        swatches(b.colors),
        h('h2', { class: 'camp-h2 camp-brand__name' }, b.name),
        b.about ? h('p', { class: 'camp-brand__about' }, b.about) : null,
        kv([[t('br.k.feel'), b.feel || t('co.none.dash')], [t('br.k.voice'), b.voice || t('co.none.dash')]]),
        h('p', { class: 'camp-sub' }, t(b.feedback.length === 1 ? 'br.fb1' : 'br.fbN', { n: b.feedback.length }) + ' · ' + t('br.updated', { when: fmtDate(b.updatedAt) })),
        h('div', { class: 'camp-btnrow camp-btnrow--tight' }, [
          h('button', { type: 'button', class: 'camp-btn camp-btn--primary camp-btn--small camp-brand__open', 'data-id': b.id, onclick: function () { brandDialog(b, function () { load(); }).then(function (x) { load(x ? x.id : b.id); }); } }, t('br.open')),
          h('button', { type: 'button', class: 'camp-btn camp-btn--danger-ghost camp-btn--small', onclick: function () {
            confirmDialog({ title: t('br.delete'), message: t('br.deleteQ', { name: b.name }), confirmLabel: t('br.deleteYes'), danger: true }).then(function (yes) {
              if (!yes) return;
              api.deleteBrand(b.id).then(function () { toast(t('br.deleted', { name: b.name }), 'info'); load(); }, function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); });
            });
          } }, t('br.delete'))
        ])
      ]);
    }
  }
  // "Information for Claude" (owner, 15 Nov 2026; SQL 0046): what Claude reads before it suggests a reply in
  // Messaging — the company's fields (contacts and branches, how it works, prices, …), the text of uploaded files
  // and the Products list with stock and price. Admins of the company change it; everyone else reads it.
  function knowledgeCard(tok) {
    var R = api.knowledgeRules, live = liveMode(), canEdit = !live || msgRole() === 'admin';
    var box = h('details', { class: 'camp-card camp-kn' });
    var sum = h('summary', { class: 'camp-kn__sum' }, [h('span', { class: 'camp-h2' }, t('kn.title')), h('span', { class: 'camp-sub camp-kn__count' }, '…')]);
    var inner = h('div', { class: 'camp-kn__body' }, skeleton(3));
    append(box, [sum, inner]);
    var data = null, areas = {};
    Promise.all([api.getKnowledge(ctx.business), api.listProducts(ctx.business).catch(function () { return []; })]).then(function (r) {
      if (stale(tok)) return;
      data = r[0];
      draw(r[1] || []);
      box.open = !Object.keys(data.sections || {}).length && !data.files.length; // empty: open at once
    }, function () { if (!stale(tok)) { inner.innerHTML = ''; inner.appendChild(errorState(function () { box.replaceWith(knowledgeCard(tok)); })); } });
    function count() {
      var filled = R.fields.filter(function (k) { return areas[k] ? areas[k].value.trim() : (data.sections || {})[k]; }).length;
      sum.lastChild.textContent = t('kn.count', { n: filled, of: R.fields.length, files: data.files.length });
    }
    function draw(products) {
      inner.innerHTML = '';
      var grid = h('div', { class: 'camp-kn__grid' }, R.fields.map(function (k) {
        var a = textArea('camp-kn-' + k, (data.sections || {})[k] || '', R.max, k === 'contacts' || k === 'faq' ? 6 : 4);
        a.setAttribute('aria-describedby', 'camp-kn-' + k + '-hint');
        a.disabled = !canEdit;
        a.addEventListener('input', count);
        areas[k] = a;
        return field('kn.f.' + k, a, t('kn.h.' + k), 'camp-kn-' + k);
      }));
      var saveBtn = h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function () {
        var s = {}; R.fields.forEach(function (k) { s[k] = areas[k].value; });
        saveBtn.disabled = true;
        api.saveKnowledge(ctx.business, s).then(function (res) {
          saveBtn.disabled = false; data.sections = res.sections; data.updatedAt = res.updatedAt; count();
          savedLine.textContent = t('kn.saved', { when: fmtDateTime(res.updatedAt) });
          toast(t('kn.savedToast'), 'info');
        }, function (e) { saveBtn.disabled = false; toast(t('toast.failed') + ' ' + errText(e), 'act'); });
      } }, t('kn.save'));
      var savedLine = h('p', { class: 'camp-hint' }, data.updatedAt ? t('kn.saved', { when: fmtDateTime(data.updatedAt) }) : '');
      var inStock = products.filter(function (p) { return Number(p.quantity) > 0; }).length;
      append(inner, [
        h('p', { class: 'camp-note' }, t('kn.intro', { name: bizName(ctx.business) })),
        canEdit ? null : h('p', { class: 'camp-hint' }, t('kn.viewOnly')),
        grid,
        canEdit ? h('div', { class: 'camp-btnrow camp-btnrow--tight' }, [saveBtn, savedLine]) : savedLine,
        filesPart(),
        h('p', { class: 'camp-note camp-kn__products' }, [t('kn.products', { n: products.length, k: inStock }) + ' ',
          h('a', { class: 'camp-link', href: '#/products' }, t('kn.productsLink'))])
      ]);
      count();
    }
    function filesPart() {
      var list = h('ul', { class: 'camp-kn__files' });
      function drawFiles() {
        list.innerHTML = '';
        if (!data.files.length) { list.appendChild(h('li', { class: 'camp-hint' }, t('kn.files.none'))); return; }
        data.files.forEach(function (f) {
          list.appendChild(h('li', { class: 'camp-kn__file' }, [
            h('span', { class: 'camp-kn__fname' }, f.name),
            h('span', { class: 'camp-sub' }, t('kn.files.meta', { kind: f.kind.toUpperCase(), chars: f.chars.toLocaleString(), when: fmtDate(f.createdAt) })),
            h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', onclick: function () {
              openDialog({ title: f.name, wide: true, noCancel: true, body: h('pre', { class: 'camp-kn__text' }, f.text) });
            } }, t('kn.files.show')),
            canEdit ? h('button', { type: 'button', class: 'camp-btn camp-btn--danger-ghost camp-btn--small', onclick: function (e) {
              var btn = e.currentTarget;
              confirmDialog({ title: t('kn.files.delete'), message: t('kn.files.deleteQ', { name: f.name }), confirmLabel: t('kn.files.delete'), danger: true }).then(function (yes) {
                if (!yes) return;
                btn.disabled = true;
                api.deleteKnowledgeFile(ctx.business, f.id).then(function () {
                  data.files = data.files.filter(function (x) { return x.id !== f.id; }); drawFiles(); count();
                }, function (er) { btn.disabled = false; toast(t('toast.failed') + ' ' + errText(er), 'act'); });
              });
            } }, t('kn.files.delete')) : null]));
        });
      }
      drawFiles();
      var kids = [h('h3', { class: 'camp-h3' }, t('kn.files.title')), h('p', { class: 'camp-hint' }, t('kn.files.hint', { n: R.files })), list];
      if (canEdit && window.AdsKnowledgeImport) {
        var input = h('input', { type: 'file', accept: window.AdsKnowledgeImport.accept, class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
        var up = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { input.click(); } }, t('kn.files.upload'));
        input.addEventListener('change', function () {
          var f = input.files && input.files[0]; input.value = '';
          if (!f) return;
          up.disabled = true; up.textContent = t('kn.files.reading');
          window.AdsKnowledgeImport.read(f).then(function (res) {
            return api.addKnowledgeFile(ctx.business, res).then(function (x) {
              data.files.push(x); drawFiles(); count();
              toast(t(res.cut ? 'kn.files.addedCut' : 'kn.files.added', { name: res.name, chars: res.text.length.toLocaleString() }), res.cut ? 'act' : 'info');
            });
          }).catch(function (e) { toast(f.name + ': ' + (e && e.key && e.key.indexOf('kn.') === 0 ? t(e.key, e.vars) : t('toast.failed') + ' ' + errText(e)), 'act'); })
            .then(function () { up.disabled = false; up.textContent = t('kn.files.upload'); });
        });
        kids.push(h('div', { class: 'camp-btnrow camp-btnrow--tight' }, [up, input]));
      }
      return h('div', { class: 'camp-kn__filesbox' }, kids);
    }
    return box;
  }
  function swatches(colors) {
    return h('div', { class: 'camp-swatches', 'aria-hidden': 'true' }, (colors || []).map(function (c) {
      var s = h('span', { class: 'camp-swatch' }); s.style.background = c; return s;
    }));
  }
  // Placeholder for the AI sample picture (owner: "placeholders for now"): a mood card drawn from the
  // brand's colours and name. Returns an <img> (data URL) with a plain description.
  function brandMoodCard(b) {
    var cv = document.createElement('canvas'), W = 640, H = 400;
    cv.width = W; cv.height = H;
    var x = cv.getContext('2d'), cols = (b.colors && b.colors.length) ? b.colors : ['#EFECE6', '#14213D'];
    x.fillStyle = cols[0]; x.fillRect(0, 0, W, H);
    cols.slice(1).forEach(function (c, i) { x.fillStyle = c; x.fillRect(W - (i + 1) * 70, 0, 56, H); });
    var rgb = parseInt(cols[0].slice(1), 16), lum = ((rgb >> 16) * 299 + ((rgb >> 8) & 255) * 587 + (rgb & 255) * 114) / 1000;
    x.fillStyle = lum > 150 ? '#14213D' : '#FFFFFF';
    x.font = '600 40px Georgia, serif'; x.fillText(String(b.name || '').slice(0, 24), 40, 190);
    x.font = '400 22px sans-serif'; x.fillText(String(b.feel || '').slice(0, 44), 40, 236);
    x.font = '500 16px sans-serif'; x.fillText(t('br.pic.stamp'), 40, H - 32);
    return h('img', { class: 'camp-brand__pic', src: cv.toDataURL('image/png'), alt: t('br.pic.alt', { name: b.name }) });
  }
  // A brand: the texts, colours, files (placeholders), and the sample picture with feedback.
  // Resolves with the saved brand (or the brand as it was) or null.
  // onSaved(brand): called after each save while the dialog stays open (the page refreshes its list).
  function brandDialog(b, onSaved) {
    var R = api.workspaceRules, saved = null, err = formError();
    // The company is the one chosen at the top of the page (owner, 14 Dec 2026): a brand for another company
    // is added after switching the company there. An existing brand stays with its company.
    var biz = b ? b.business : ctx.business;
    var company = h('input', { type: 'text', id: 'camp-br-co', class: 'camp-input', readonly: 'readonly', value: bizName(biz) });
    var name = h('input', { type: 'text', id: 'camp-br-name', class: 'camp-input', maxlength: '80', autocomplete: 'off', value: b ? b.name : '' });
    var texts = {};
    ['about', 'look', 'elements', 'feel', 'voice'].forEach(function (k) { texts[k] = textArea('camp-br-' + k, b ? b[k] : '', R.brandTextMax, k === 'about' ? 3 : 2); });
    // Colours: a colour picker + its hex code per row; up to R.brandColorsMax.
    var colors = (b ? b.colors : []).slice(), colBox = h('div', { class: 'camp-colors' });
    var addCol = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', onclick: function () { colors.push('#F26B1D'); drawColors(colors.length - 1); } }, t('br.color.add'));
    function drawColors(focusIdx) {
      colBox.innerHTML = '';
      colors.forEach(function (c, i) {
        var pick = h('input', { type: 'color', class: 'camp-color__pick', value: c.toLowerCase(), 'aria-label': t('br.color.pick', { n: i + 1 }) });
        var hex = h('input', { type: 'text', class: 'camp-input camp-color__hex', maxlength: '7', value: c, spellcheck: 'false', 'aria-label': t('br.color.hex', { n: i + 1 }) });
        pick.addEventListener('input', function () { colors[i] = pick.value.toUpperCase(); hex.value = colors[i]; });
        hex.addEventListener('change', function () {
          var v = hex.value.trim().toUpperCase(); if (v && v[0] !== '#') v = '#' + v;
          if (/^#[0-9A-F]{6}$/.test(v)) { colors[i] = v; pick.value = v.toLowerCase(); hex.value = v; } else hex.value = colors[i];
        });
        colBox.appendChild(h('div', { class: 'camp-color' }, [pick, hex,
          h('button', { type: 'button', class: 'camp-iconbtn', 'aria-label': t('br.color.remove', { n: i + 1 }), onclick: function () { colors.splice(i, 1); drawColors(); addCol.focus(); } }, '✕')]));
        if (focusIdx === i) hex.focus();
      });
      addCol.hidden = colors.length >= R.brandColorsMax;
    }
    drawColors();
    // Sample picture + feedback (needs a saved brand).
    var sample = h('div', { class: 'camp-brand__sample' });
    function drawSample(cur) {
      sample.innerHTML = '';
      if (!cur) { sample.appendChild(h('p', { class: 'camp-note' }, t('br.pic.saveFirst'))); return; }
      var picBox = h('div', { class: 'camp-brand__picbox' }, h('p', { class: 'camp-note' }, t('br.pic.none')));
      var right = textArea('camp-br-right', '', R.feedbackMax, 2), wrong = textArea('camp-br-wrong', '', R.feedbackMax, 2), fbErr = formError();
      var list = h('ul', { class: 'camp-fblist' });
      function drawList() {
        list.innerHTML = '';
        if (!cur.feedback.length) { list.appendChild(h('li', { class: 'camp-hint' }, t('br.fb.none'))); return; }
        cur.feedback.forEach(function (f) {
          list.appendChild(h('li', { class: 'camp-fblist__item' }, [
            h('p', { class: 'camp-sub' }, f.user ? t('br.fb.meta', { who: f.user, when: fmtDateTime(f.ts) }) : fmtDateTime(f.ts)),
            f.right ? h('p', {}, [h('strong', {}, t('br.fb.right') + ': '), f.right]) : null,
            f.wrong ? h('p', {}, [h('strong', {}, t('br.fb.wrong') + ': '), f.wrong]) : null
          ]));
        });
      }
      drawList();
      append(sample, [
        h('p', { class: 'camp-note' }, t('br.pic.note')),
        h('div', { class: 'camp-btnrow camp-btnrow--tight' }, [
          h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { picBox.innerHTML = ''; picBox.appendChild(brandMoodCard(readBrand(cur))); } }, t('br.pic.make'))
        ]),
        picBox,
        field('br.fb.right', right, null, 'camp-br-right'),
        field('br.fb.wrong', wrong, null, 'camp-br-wrong'),
        fbErr,
        h('div', { class: 'camp-btnrow camp-btnrow--tight' }, [h('button', { type: 'button', class: 'camp-btn camp-btn--primary camp-btn--small', onclick: function () {
          fbErr.hidden = true;
          api.addBrandFeedback(cur.id, { right: right.value, wrong: wrong.value }).then(function (item) {
            cur.feedback.unshift(item); right.value = ''; wrong.value = ''; drawList();
            toast(t('br.fb.saved'), 'info');
          }, function (e) { showFormError(fbErr, e); right.focus(); });
        } }, t('br.fb.save'))]),
        h('h4', { class: 'camp-label' }, t('br.fb.list')),
        list
      ]);
    }
    function readBrand(cur) {
      var d = { id: cur ? cur.id : undefined, business: biz, name: name.value, colors: colors.slice() };
      Object.keys(texts).forEach(function (k) { d[k] = texts[k].value; });
      return d;
    }
    drawSample(b);
    return openDialog({
      title: b ? t('br.editTitle', { name: b.name }) : t('br.newTitle'), wide: true, cancelLabel: 'common.close',
      body: h('div', { class: 'camp-coform' }, [
        h('div', { class: 'camp-row' }, [field('br.f.name', name, null, 'camp-br-name'), field('br.f.company', company, b ? null : t('br.f.company.hint'), 'camp-br-co')]),
        field('br.f.about', texts.about, t('br.f.about.hint'), 'camp-br-about'),
        field('br.f.look', texts.look, t('br.f.look.hint'), 'camp-br-look'),
        field('br.f.elements', texts.elements, null, 'camp-br-elements'),
        field('br.f.feel', texts.feel, t('br.f.feel.hint'), 'camp-br-feel'),
        field('br.f.voice', texts.voice, t('br.f.voice.hint'), 'camp-br-voice'),
        h('fieldset', { class: 'camp-fieldset' }, [h('legend', { class: 'camp-label' }, t('br.f.colors')), h('p', { class: 'camp-hint' }, t('br.f.colors.hint')), colBox, addCol]),
        h('fieldset', { class: 'camp-fieldset' }, [h('legend', { class: 'camp-label' }, t('br.f.files')), h('p', { class: 'camp-hint' }, t('br.f.files.hint')),
          h('div', { class: 'camp-btnrow camp-btnrow--tight' }, [soonBtn('br.f.files.add', { small: true }), soonBtn('br.f.art.add', { small: true })])]),
        err,
        h('h3', { class: 'camp-h3' }, t('br.pic.title')),
        sample
      ]),
      actions: [{ value: 'save', label: t('br.save') }],
      onAction: function () {
        err.hidden = true;
        return api.saveBrand(readBrand(saved || b)).then(function (x) {
          var first = !saved && !b;
          saved = x;
          toast(t('br.saved', { name: x.name }), 'info');
          if (onSaved) onSaved(x);
          if (first) { drawSample(x); return false; } // a new brand stays open for its sample picture
        }, function (e) { showFormError(err, e); if (e.key === 'br.err.name') name.focus(); return false; });
      },
      onOpen: function () { name.focus(); }
    }).then(function () { return saved || b || null; });
  }

  /* ---- Post goals (13 Nov 2026, owner): what a post is for; the AI writes the text from it later ---- */
  function goalName(g) { return AdsI18n.lang() === 'ka' && g.name_ka ? g.name_ka : g.name; }
  function goalsCard() {
    var box = h('div', {});
    function draw() {
      box.innerHTML = '';
      if (!goalsCache.length) box.appendChild(h('p', { class: 'camp-note' }, t('goal.none')));
      else {
        box.appendChild(h('ul', { class: 'camp-goals' }, goalsCache.map(function (g) {
          return h('li', { class: 'camp-goal' }, [
            h('div', { class: 'camp-goal__head' }, [h('span', { class: 'camp-goal__code' }, g.business ? bizName(g.business) : t('goal.allCompanies')), h('strong', {}, goalName(g))]),
            h('p', { class: 'camp-goal__text' }, g.description),
            h('div', { class: 'camp-btnrow camp-btnrow--tight' }, [
              h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', onclick: function () { goalDialog(g).then(function (x) { if (x) reload(); }); } }, t('goal.edit')),
              h('button', { type: 'button', class: 'camp-btn camp-btn--danger-ghost camp-btn--small', onclick: function () {
                confirmDialog({ title: t('goal.delete'), message: t('goal.deleteQ', { name: goalName(g) }), confirmLabel: t('goal.deleteYes'), danger: true }).then(function (yes) {
                  if (!yes) return;
                  api.deleteGoal(g.id).then(reload, function (e) { toast(t('toast.failed') + ' ' + errText(e), 'act'); });
                });
              } }, t('goal.delete'))
            ])
          ]);
        })));
      }
    }
    function reload() { return api.listGoals().then(function (list) { goalsCache = list; draw(); }); }
    draw();
    reload().catch(function () { /* keep the list loaded at the start */ });   // other people's changes (goals on the server, 0051)
    return [h('p', { class: 'camp-note' }, t('goal.intro')), box,
      h('div', { class: 'camp-btnrow' }, [h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function () { goalDialog(null).then(function (x) { if (x) reload(); }); } }, t('goal.add'))])];
  }
  function goalDialog(g) {
    var R = api.goalRules, saved = null, err = formError();
    var name = h('input', { type: 'text', id: 'camp-goal-name', class: 'camp-input', maxlength: '60', value: g ? g.name : '' });
    var nameKa = h('input', { type: 'text', id: 'camp-goal-ka', class: 'camp-input', maxlength: '60', value: g ? g.name_ka || '' : '' });
    var desc = textArea('camp-goal-desc', g ? g.description : '', R.textMax, 3), tpl = textArea('camp-goal-tpl', g ? g.template_ka || '' : '', R.textMax, 3);
    // who the new goal is for: the chosen company, or every company (internal members only; 0051)
    var internal = !access || access.allCompanies !== false;
    var forSel = !g && internal && ctx.business ? select('camp-goal-for', [[ctx.business, bizName(ctx.business)], ['', t('goal.allCompanies')]], ctx.business) : null;
    return openDialog({
      title: g ? t('goal.editTitle', { code: goalName(g) }) : t('goal.addTitle'), wide: true,
      body: h('div', { class: 'camp-coform' }, [
        h('div', { class: 'camp-row' }, [field('goal.f.name', name, null, 'camp-goal-name'), field('goal.f.nameKa', nameKa, null, 'camp-goal-ka')]),
        forSel ? field('goal.f.for', forSel, null, 'camp-goal-for') : null,
        field('goal.f.desc', desc, t('goal.f.desc.hint'), 'camp-goal-desc'),
        field('goal.f.tpl', tpl, t('goal.f.tpl.hint'), 'camp-goal-tpl'),
        err]),
      actions: [{ value: 'save', label: t('goal.save') }],
      onAction: function () {
        err.hidden = true;
        // a new goal: for every company when made by an internal member, else for the chosen company (0051)
        return api.saveGoal({ id: g ? g.id : null, business: g ? g.business : (forSel ? forSel.value || null : (internal ? null : ctx.business)), name: name.value, name_ka: nameKa.value, description: desc.value, template_ka: tpl.value })
          .then(function (x) { saved = x; toast(t('goal.saved', { code: x.name }), 'info'); }, function (e) { showFormError(err, e); return false; });
      },
      onOpen: function () { name.focus(); }
    }).then(function () { return saved; });
  }

  /* ---- Messaging (13 Nov 2026, owner): Facebook Messenger, Instagram and WhatsApp in one place.
         Live since 15 Nov 2026 (ADS-43; owner D-69 a, D-70 a): Messenger + Instagram for real. A company Admin
         switches a channel on (its Page is subscribed to our Meta app); Meta then sends every new message to the
         server function ads-meta-webhook. Claude suggests a reply, a person reads, edits and sends it; Admins and
         Approvers of the company reply, Viewers read. WhatsApp later (ADS-44). Sample conversations only on the
         local test page. Plan: Phantasma Library\workstreams\ads-messaging-plan-2026-11-13.md. ---- */
  var MSG_CHANNELS = ['messenger', 'instagram', 'whatsapp'];
  var MSG_LOGO = { messenger: 'messenger', instagram: 'instagram', whatsapp: 'whatsapp', telegram: 'telegram' }; // logos.js ids
  // Gear of the channel connections — "settings" icon of Feather Icons (feathericons.com), MIT License, (c) Cole Bemis.
  var GEAR_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
  var MSG_LIVE = ['messenger', 'instagram'];          // the channels that can be switched on today
  var MSG_MAX_LIVE = { messenger: 2000, instagram: 1000 }; // Meta's limits per message
  var MSG_POLL_MS = 15000;                            // new messages show up without a reload
  var msgChannel = 'all', msgStatus = 'open', msgOpen = null;
  function msgRole() { return access ? access.role : 'admin'; }
  // Plain words for a failed messaging call (server codes of ads-messages), else the server's own sentence.
  function msgErrText(e) {
    var c = e && e.code;
    if (c === 'window_closed') return t('msg.err.window');
    if (c === 'meta_permission') return t('msg.err.permission');
    if (c === 'no_claude_key' || c === 'claude_key') return t('msg.err.claudeKey');
    if (c === 'claude_credit') return t('msg.err.claudeCredit');
    if (c === 'claude_error') return t('msg.err.claude') + ' ' + ((e && e.message) || ''); // Claude's own reason, from the server
    if (c === 'no_suggestion' || c === 'claude_busy' || c === 'claude_network') return t('msg.err.claude');
    if (companyErrText(c)) return companyErrText(c);
    if (c === 'network') return t('srv.network');
    return (e && e.message) || t('toast.failed');
  }
  function viewMessaging(tok) {
    var live = liveMode(), cache = [], chans = {}, thread = null;
    var canReply = !live || msgRole() === 'admin' || msgRole() === 'approver'; // D-70 a
    var canAdmin = !live || msgRole() === 'admin';
    var biz = settings.businesses.filter(function (b) { return b.id === ctx.business; })[0] || null;
    var listBox = h('div', { class: 'camp-inbox__list', 'aria-label': t('msg.list') });
    var threadBox = h('div', { class: 'camp-inbox__thread', 'aria-live': 'polite' });
    // Layout (owner, 15 Nov 2026, second round): the channel filter (with unread badges) under the title; the
    // connections behind a gear on the right of the title — the explanation shows on hover, a click shows the channel
    // logos (each opens its details below the title); Open / Done above the list. A new channel (Telegram, …) = one
    // more entry in MSG_CHANNELS + MSG_LOGO + texts.
    var stripe = h('div', { class: 'camp-chstripe', id: 'camp-chstripe', role: 'group', 'aria-label': t('msg.channels'), hidden: true });
    var chPanel = h('div', { class: 'camp-chpanel', id: 'camp-chpanel', hidden: true });
    var openCh = null, stripeTouched = false, chanBadges = {};
    var gear = h('button', { type: 'button', class: 'camp-iconbtn camp-gear', 'aria-expanded': 'false', 'aria-controls': 'camp-chstripe',
      'aria-label': t('msg.channels'), 'aria-describedby': 'camp-msg-tip', onclick: function () { stripeTouched = true; showStripe(stripe.hidden); } });
    gear.innerHTML = GEAR_SVG;
    function showStripe(on) {
      stripe.hidden = !on; gear.setAttribute('aria-expanded', String(on));
      if (!on && openCh) { openCh = null; drawCards(); }
    }
    function chipRow(keys, cur, label, onPick) {
      var btns = keys.map(function (k) {
        return h('button', { type: 'button', class: 'camp-filter', 'aria-pressed': String(k === cur()), onclick: function () {
          onPick(k); btns.forEach(function (b, i) { b.setAttribute('aria-pressed', String(keys[i] === cur())); }); drawList();
        } }, label(k));
      });
      return btns;
    }
    function chipLabel(k) {   // logo + name + unread badge (the number is read out by screen readers as "N unread")
      var x = { b: h('span', { class: 'camp-count', 'aria-hidden': 'true', hidden: true }), sr: h('span', { class: 'visually-hidden' }) };
      chanBadges[k] = x;
      return [k === 'all' ? null : logoMark(MSG_LOGO[k]), h('span', {}, k === 'all' ? t('common.all') : t('msg.ch.' + k)), x.b, x.sr];
    }
    function drawBadges() {
      var n = { all: 0 };
      cache.forEach(function (c) { if (c.unread > 0) { n.all++; n[c.channel] = (n[c.channel] || 0) + 1; } });
      Object.keys(chanBadges).forEach(function (k) {
        var x = chanBadges[k], v = n[k] || 0;
        x.b.hidden = !v; x.b.textContent = v > 99 ? '99+' : String(v);
        x.sr.textContent = v ? ', ' + t('msg.unreadConv', { n: v }) : '';
      });
      if (live) setMsgBadge(n.all);
    }
    var chanBtns = chipRow(['all'].concat(MSG_CHANNELS), function () { return msgChannel; }, chipLabel, function (k) { msgChannel = k; });
    var statBtns = chipRow(['open', 'done', 'all'], function () { return msgStatus; },
      function (k) { return t('msg.st.' + k); }, function (k) { msgStatus = k; });
    render(h('div', {}, [
      pageHead('msg.nav', [h('div', { class: 'camp-gearbar' }, [stripe, h('span', { class: 'camp-tipwrap' }, [gear,
        h('span', { class: 'camp-tip', id: 'camp-msg-tip', role: 'tooltip' }, t('msg.intro', { name: bizName(ctx.business) }) + ' ' + t(live ? 'msg.liveNote' : 'msg.sampleNote'))])])]),
      chPanel,
      h('div', { class: 'camp-chips camp-chips--tight camp-msg__filters', role: 'group', 'aria-label': t('msg.channel') }, chanBtns),
      h('div', { class: 'camp-inbox' }, [
        h('div', { class: 'camp-inbox__col' }, [h('div', { class: 'camp-chips camp-chips--tight', role: 'group', 'aria-label': t('msg.status') }, statBtns), listBox]),
        threadBox])
    ]), 'msg.nav');
    drawCards(); loadChannels(); load(false);
    if (live) {
      var timer = setInterval(function () {
        if (stale(tok)) { clearInterval(timer); return; }
        if (!document.hidden) load(true);
      }, MSG_POLL_MS);
    }

    // ---- channel stripe: logo, name and state per channel; the arrow opens the details (Admins of the company switch
    //      Messenger / Instagram on or off there) ----
    function drawCards() {
      stripe.innerHTML = '';
      MSG_CHANNELS.forEach(function (k) {
        var on = !!chans[k], soon = !live || MSG_LIVE.indexOf(k) === -1;
        var state = on ? 'on' : soon ? 'soon' : 'off';
        stripe.appendChild(h('button', { type: 'button', class: 'camp-chstripe__item', 'aria-expanded': String(openCh === k), 'aria-controls': 'camp-chpanel',
          onclick: function () { openCh = openCh === k ? null : k; drawCards(); } }, [
          logoMark(MSG_LOGO[k]), h('span', { class: 'camp-chstripe__name' }, t('msg.ch.' + k)),
          h('span', { class: 'camp-chstripe__state camp-chstripe__state--' + state }, t(on ? 'msg.connected' : soon ? 'soon.chip' : 'msg.notConnected')),
          h('span', { class: 'camp-chstripe__chev', 'aria-hidden': 'true' }, '▾')]));
      });
      chPanel.innerHTML = '';
      chPanel.hidden = !openCh;
      if (!openCh) return;
      var k = openCh, on = !!chans[k];
      var kids = [h('p', { class: 'camp-sub' }, t('msg.how.' + k))];
      if (!live || MSG_LIVE.indexOf(k) === -1) kids.push(soonBtn('msg.connect', { small: true }));
      else if (canAdmin) {
        var need = !biz || !biz.pageId ? 'msg.needPage' : (k === 'instagram' && !biz.instagramId ? 'msg.needIg' : null);
        if (on) kids.push(h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', onclick: function (e) { switchOff(k, e.currentTarget); } }, t('msg.switchOff')));
        else if (need) kids.push(h('p', { class: 'camp-hint' }, t(need)));
        else kids.push(h('button', { type: 'button', class: 'camp-btn camp-btn--primary camp-btn--small', onclick: function (e) { connect(k, e.currentTarget); } }, t('msg.connect')));
      } else kids.push(h('p', { class: 'camp-hint' }, t('msg.adminOnly')));
      append(chPanel, kids);
    }
    function loadChannels() {
      if (!live) return;
      api.inboxChannels(ctx.business).then(function (rows) {
        if (stale(tok)) return;
        chans = {};
        (rows || []).forEach(function (r) { if (r.status === 'on') chans[r.channel] = r; });
        if (!stripeTouched) showStripe(!Object.keys(chans).length); // nothing switched on yet: show the channels at once
        drawCards();
        if (!cache.length) { drawList(); if (!thread) drawEmptyThread(); }
      }, function () { /* the cards stay "Not connected" */ });
    }
    function connect(k, btn) {
      btn.disabled = true;
      api.connectInbox(ctx.business, k).then(function () {
        toast(t('msg.connectedOk', { ch: t('msg.ch.' + k) }), 'info'); loadChannels();
      }, function (e) { btn.disabled = false; showSrvError({ code: e.code, message: e.message }); });
    }
    function switchOff(k, btn) {
      confirmDialog({ title: t('msg.switchOff.title'), message: t('msg.switchOff.q', { ch: t('msg.ch.' + k), name: bizName(ctx.business) }), confirmLabel: t('msg.switchOff') }).then(function (yes) {
        if (!yes) return;
        btn.disabled = true;
        api.disconnectInbox(ctx.business, k).then(function () { toast(t('msg.switchedOff'), 'info'); loadChannels(); },
          function (e) { btn.disabled = false; showSrvError({ code: e.code, message: e.message }); });
      });
    }

    // ---- conversation list (quiet = the 15-second refresh: no loading states, the open thread keeps its reply box) ----
    function load(quiet) {
      api.listConversations(ctx.business).then(function (list) {
        if (stale(tok)) return;
        cache = list;
        drawList(); drawBadges();
        var stillThere = msgOpen && cache.some(function (c) { return c.id === msgOpen; });
        if (quiet) { if (stillThere && thread) refreshThread(); return; }
        if (stillThere) openThread(msgOpen); else drawEmptyThread();
      }, function () { if (!stale(tok) && !quiet) { listBox.innerHTML = ''; listBox.appendChild(errorState(function () { load(false); })); } });
    }
    function shown() {
      return cache.filter(function (c) {
        return (msgChannel === 'all' || c.channel === msgChannel) && (msgStatus === 'all' || c.status === msgStatus);
      });
    }
    // Empty page: no channel yet, or connected and waiting for the first message (sample page: no conversations).
    function emptyKey() { return !live ? 'msg.none' : Object.keys(chans).length ? 'msg.none.waiting' : 'msg.none.live'; }
    function personName(c) { return c.name || t('msg.customer', { id: String(c.participant || '').slice(-4) }); }
    function lastLine(c) {
      if (c.messages && c.messages.length) {
        var l = c.messages[c.messages.length - 1];
        return (l.from === 'us' ? t('msg.you') + ': ' : '') + l.text;
      }
      return (c.lastFrom === 'us' ? t('msg.you') + ': ' : '') + (c.lastText === '[attachment]' ? t('msg.attachment') : c.lastText);
    }
    function drawList() {
      var list = shown();
      listBox.innerHTML = '';
      if (!list.length) { listBox.appendChild(h('p', { class: 'camp-note' }, t(emptyKey()))); return; }
      listBox.appendChild(h('ul', { class: 'camp-inbox__items' }, list.map(function (c) {
        return h('li', {}, h('button', { type: 'button', class: 'camp-inbox__item' + (c.id === msgOpen ? ' is-open' : ''), 'aria-current': c.id === msgOpen ? 'true' : null,
          onclick: function () { msgOpen = c.id; drawList(); openThread(c.id); } }, [
          h('span', { class: 'camp-inbox__top' }, [h('strong', { class: 'camp-inbox__name' }, personName(c)),
            c.unread ? h('span', { class: 'camp-inbox__unread', title: t('msg.unread', { n: c.unread }) }, String(c.unread)) : null]),
          h('span', { class: 'camp-inbox__meta' }, [pill(t('msg.ch.' + c.channel), 'ch-' + c.channel), h('span', { class: 'camp-sub' }, fmtDateTime(c.at))]),
          h('span', { class: 'camp-inbox__last' }, lastLine(c))
        ]));
      })));
    }
    function drawEmptyThread() {
      thread = null;
      threadBox.innerHTML = '';
      threadBox.appendChild(h('p', { class: 'camp-note camp-inbox__pick' }, t(cache.length ? 'msg.pick' : emptyKey())));
    }
    // Meta's reply window: 24 hours after the customer's last message (7 days after a message ad — Meta decides).
    function windowLine(c, el) {
      if (!live || !el) return;
      var last = c.lastCustomerAt ? Date.parse(c.lastCustomerAt) : NaN;
      if (!isFinite(last)) { el.textContent = ''; return; }
      var until = last + 24 * 3600 * 1000, open = Date.now() < until;
      el.className = open ? 'camp-hint' : 'camp-warn';
      el.textContent = t(open ? 'msg.window.open' : 'msg.window.closed', { time: fmtDateTime(new Date(until).toISOString()) });
    }

    // ---- one conversation: messages, Claude's suggestion, reply (Admins + Approvers), done / open again ----
    function openThread(id) {
      api.openConversation(id).then(function (c) {
        if (stale(tok)) return;
        cache.forEach(function (x) { if (x.id === id) x.unread = 0; });
        drawList(); drawBadges();
        threadBox.innerHTML = '';
        var msgs = h('ol', { class: 'camp-thread' }, c.messages.map(bubble));
        var winEl = h('p', { class: 'camp-hint', 'aria-live': 'polite' });
        thread = { id: c.id, msgs: msgs, count: c.messages.length, win: winEl };
        var head = [h('h2', { class: 'camp-h2' }, personName(c)), pill(t('msg.ch.' + c.channel), 'ch-' + c.channel)];
        if (canReply) {
          head.push(h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', onclick: function (e) {
            e.currentTarget.disabled = true;
            api.setConversationStatus(c.id, c.status === 'done' ? 'open' : 'done').then(function () { load(false); },
              function (er) { toast(msgErrText(er), 'act'); load(false); });
          } }, t(c.status === 'done' ? 'msg.reopen' : 'msg.done')));
        }
        var kids = [h('div', { class: 'camp-thread__head' }, head), msgs];
        if (canReply) kids.push(replyBox(c, msgs, winEl));
        else kids.push(h('p', { class: 'camp-note' }, t('msg.viewOnly')));
        append(threadBox, kids);
        fillPictures(msgs);
        windowLine(c, winEl);
      }, function () { drawEmptyThread(); });
    }
    function replyBox(c, msgs, winEl) {
      var max = live ? (MSG_MAX_LIVE[c.channel] || 1000) : api.msgRules.textMax;
      var box = textArea('camp-msg-reply', '', max, 3);
      var pic = picturePick();
      var send = h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function () {
        var chosen = pic.chosen();
        if (!box.value.trim() && !chosen) { toast(t('msg.err.empty'), 'act'); box.focus(); return; }
        send.disabled = true;
        api.replyConversation(c.id, box.value, chosen ? chosen.id : null).then(function (list) {
          send.disabled = false;
          if (stale(tok)) return;
          list.forEach(function (m) { msgs.appendChild(bubble(m)); });
          fillPictures(msgs);
          box.value = ''; pic.clear(); box.focus();
          if (thread) thread.count += list.length;
          var last = list[list.length - 1];
          cache.forEach(function (x) { if (x.id === c.id) { x.lastText = last.text || '[attachment]'; x.lastFrom = 'us'; x.at = last.at; if (x.messages) Array.prototype.push.apply(x.messages, list); } });
          drawList();
          toast(t(live ? 'msg.sent' : 'msg.sentSample'), 'info');
        }, function (e) {
          send.disabled = false; toast(msgErrText(e), 'act');
          if (thread) refreshThread(); // a picture may have gone out before the text failed
        });
      } }, t('msg.send'));
      var btns = [pic.button, send];
      if (live) {
        // Claude only drafts (D-69 a): the text lands in the box, nothing is sent.
        var sug = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () {
          sug.disabled = true; sug.textContent = t('msg.suggesting');
          api.suggestReply(c.id).then(function (text) {
            sug.disabled = false; sug.textContent = t('msg.suggest');
            if (stale(tok)) return;
            box.value = text; box.focus();
            toast(t('msg.suggested'), 'info');
          }, function (e) { sug.disabled = false; sug.textContent = t('msg.suggest'); toast(msgErrText(e), 'act'); });
        } }, t('msg.suggest'));
        btns.unshift(sug);
      }
      return h('div', { class: 'camp-thread__reply' }, [h('label', { class: 'camp-label', for: 'camp-msg-reply' }, t('msg.reply')), box, pic.chip, pic.panel,
        live ? winEl : h('p', { class: 'camp-hint' }, t('msg.window')), h('div', { class: 'camp-btnrow camp-btnrow--tight' }, btns)]);
    }
    // The Picture button of the reply box (D-72): one picture of this company's Image Library, or an upload from
    // the computer that lands in the library (Uploads) first. JPG or PNG up to 8 MB (what Messenger and
    // Instagram take; the library keeps no GIF). Returns { button, chip, panel, chosen(), clear() }.
    function picturePick() {
      var chosen = null, open = false;
      var chip = h('div', { class: 'camp-msgpic__chosen', hidden: true });
      var panel = h('div', { class: 'camp-msgpic', id: 'camp-msgpic', role: 'group', 'aria-label': t('msg.pic.choose'), hidden: true });
      var button = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', 'aria-expanded': 'false', 'aria-controls': 'camp-msgpic', onclick: function () { show(!open); } }, t('msg.pic.btn'));
      function sendable(im) {
        return im && im.business === ctx.business && !im.archivedAt && im.folder !== 'elements' && (!live || !im.sample)
          && (!im.mime || /^image\/(jpeg|png)$/.test(im.mime)) && !(im.bytes > 8 * 1048576);
      }
      function setChosen(im) {
        chosen = im || null;
        chip.innerHTML = ''; chip.hidden = !chosen;
        if (!chosen) return;
        append(chip, [imageEl(chosen.id, 'camp-msgpic__thumb'), h('span', { class: 'camp-msgpic__name' }, t('msg.pic.chosen', { title: lname(chosen, 'title') })),
          h('button', { type: 'button', class: 'camp-iconbtn', 'aria-label': t('msg.pic.remove'), onclick: function () { setChosen(null); syncRadios(); button.focus(); } }, '✕')]);
      }
      function syncRadios() {
        Array.prototype.forEach.call(panel.querySelectorAll('input[type=radio]'), function (rb) { rb.checked = !!chosen && rb.value === chosen.id; });
      }
      function show(on) {
        open = on; panel.hidden = !on; button.setAttribute('aria-expanded', on ? 'true' : 'false');
        if (!on) return;
        panel.innerHTML = ''; panel.appendChild(skeleton(1));
        api.listImages(ctx.business).then(function (list) { if (open) draw(cacheImages(list).filter(sendable)); },
          function () { if (open) { panel.innerHTML = ''; panel.appendChild(h('p', { class: 'camp-warn' }, t('msg.pic.loadFail'))); } });
      }
      function draw(list) {
        panel.innerHTML = '';
        var file = h('input', { type: 'file', accept: 'image/jpeg,image/png', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
        var up = h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', onclick: function () { file.click(); } }, t('msg.pic.upload'));
        file.addEventListener('change', function () {
          var f = file.files && file.files[0]; file.value = '';
          if (!f) return;
          if (!/^image\/(jpeg|png)$/.test(f.type)) { toast(t('msg.pic.types'), 'act'); return; }
          if (f.size > 8 * 1048576) { toast(t('msg.pic.big'), 'act'); return; }
          var bad = api.checkImageFile(f);
          if (bad) { toast(f.name + ': ' + t(bad.key, bad.vars), 'act'); return; }
          up.disabled = true; up.textContent = t('msg.pic.uploading');
          api.uploadImage(ctx.business, f, { folder: 'uploads', source: 'upload' }).then(function (im) {
            cacheImages([im]); setChosen(im); show(false); button.focus();
            toast(t('msg.pic.uploaded'), 'info');
          }, function (e) { up.disabled = false; up.textContent = t('msg.pic.upload'); toast(t('toast.failed') + ' ' + errText(e), 'act'); });
        });
        var head = h('div', { class: 'camp-msgpic__head' }, [h('p', { class: 'camp-hint' }, t('msg.pic.choose')), up, file,
          h('button', { type: 'button', class: 'camp-btn camp-btn--ghost camp-btn--small', onclick: function () { show(false); button.focus(); } }, t('common.close'))]);
        var grid = list.length ? h('div', { class: 'camp-imggrid camp-msgpic__grid' }, list.map(function (im) {
          var rb = h('input', { type: 'radio', name: 'camp-msgpic-choice', id: 'camp-msgpic-' + im.id, value: im.id });
          rb.addEventListener('change', function () { if (rb.checked) setChosen(im); });
          return h('label', { class: 'camp-imgpick', for: 'camp-msgpic-' + im.id }, [rb, imageEl(im.id, 'camp-imgpick__img'), h('span', { class: 'camp-imgpick__cap' }, lname(im, 'title'))]);
        })) : h('p', { class: 'camp-note' }, t('msg.pic.none'));
        append(panel, [head, grid]);
        syncRadios();
      }
      return { button: button, chip: chip, panel: panel, chosen: function () { return chosen; }, clear: function () { setChosen(null); show(false); } };
    }
    // The 15-second refresh of the open conversation: new messages are added below, the reply box stays as it is.
    function refreshThread() {
      var cur = thread;
      api.openConversation(cur.id).then(function (c) {
        if (stale(tok) || thread !== cur) return;
        if (c.messages.length > cur.count) {
          c.messages.slice(cur.count).forEach(function (m) { cur.msgs.appendChild(bubble(m)); });
          cur.count = c.messages.length;
          fillPictures(cur.msgs);
        }
        windowLine(c, cur.win);
      }, function () { /* the next refresh tries again */ });
    }
    // Pictures (D-72): our copies (ads-inbox) and Image Library pictures show inside the conversation (click =
    // larger); a Meta link without a copy opens on Meta; after 90 days only "picture deleted" is left.
    function bubble(m) {
      var pics = [], links = [], notes = [];
      (m.attachments || []).forEach(function (a) {
        if (!a) return;
        if (a.gone) notes.push(t('msg.pic.gone'));
        else if (a.previewUrl || (a.path && (a.bucket === 'ads-inbox' || a.bucket === 'ads-library'))) pics.push(a);
        else if (a.url) links.push(a);
        else notes.push(t('msg.attachment'));
      });
      return h('li', { class: 'camp-bubble camp-bubble--' + (m.from === 'us' ? 'us' : 'them') }, [
        pics.length ? h('div', { class: 'camp-bubble__pics' }, pics.map(picEl)) : null,
        m.text ? h('p', { class: 'camp-bubble__text' }, m.text) : null,
        links.length ? h('p', { class: 'camp-bubble__text' }, links.map(function (a, i) {
          var pic = a.type === 'image' || a.type === 'sticker';
          return h('a', { class: 'camp-link', href: a.url, target: '_blank', rel: 'noopener noreferrer' }, t(pic ? 'msg.pic.meta' : 'msg.attachment') + (links.length > 1 ? ' ' + (i + 1) : ''));
        })) : null,
        notes.length ? h('p', { class: 'camp-bubble__note' }, notes.join(' · ')) : null,
        h('span', { class: 'camp-bubble__at' }, fmtDateTime(m.at) + (m.sample ? ' · ' + t('msg.notSent') : ''))
      ]);
    }
    function picEl(a) {
      var sticker = a.type === 'sticker';
      var img = h('img', { class: 'camp-bubble__img', alt: t(sticker ? 'msg.pic.sticker' : 'msg.pic.alt'), decoding: 'async' });
      if (a.previewUrl) img.src = a.previewUrl;
      else img.setAttribute('data-pic', a.bucket + '|' + a.path);
      return h('button', { type: 'button', class: 'camp-bubble__pic' + (sticker ? ' camp-bubble__pic--sticker' : ''), 'aria-label': t('msg.pic.open'), onclick: function () {
        if (!img.getAttribute('src')) return;
        openDialog({ title: t('msg.pic.title'), wide: true, noCancel: true, body: h('img', { class: 'camp-zoom__img', src: img.src, alt: img.alt }) });
      } }, img);
    }
    // Signs the pictures of the bubbles in root that have no address yet (one call per bucket).
    function fillPictures(root) {
      var imgs = Array.prototype.slice.call(root.querySelectorAll('img[data-pic]:not([src])'));
      if (!imgs.length) return;
      var list = imgs.map(function (im) { var k = im.getAttribute('data-pic'), i = k.indexOf('|'); return { bucket: k.slice(0, i), path: k.slice(i + 1) }; });
      api.pictureUrls(list).then(function (urls) {
        imgs.forEach(function (im) {
          var u = urls[im.getAttribute('data-pic')];
          if (u) { im.src = u; return; }
          var btn = im.parentNode;
          if (btn && btn.parentNode) btn.parentNode.replaceChild(h('span', { class: 'camp-bubble__note' }, t('msg.pic.missing')), btn);
        });
      }, function () { /* they stay empty; opening the conversation again tries again */ });
    }
  }

  /* ---- Audit log (13 Nov 2026): who did what, when. The database records every change since 6 Nov
         (ads_audit); internal Admins see their agency's entries, everyone else their own. ---- */
  var AUDIT_GROUPS = [['all', null], ['pictures', /^(image|picture_settings|style|style_group|aimg)\./], ['products', /^(stock|product)\./],
    ['campaigns', /^campaign\./], ['posts', /^(post|goal|brand)\./], ['team', /^(member|company|connection|workspace)\./]];
  var auditGroup = 'all';
  function auditLabel(a) {
    var k = 'audit.a.' + a.replace(/[^a-z_.]/gi, '');
    var v = t(k);
    return v === k ? a : v;
  }
  // A short, readable line from the details (never more than ~140 characters).
  function auditDetails(r) {
    var p = r.payload || {}, parts = [];
    if (p.detail) parts.push(String(p.detail));
    ['name', 'email', 'role', 'provider', 'title', 'rows', 'new', 'updated', 'changed', 'count', 'note', 'error'].forEach(function (k) {
      if (p[k] != null && p[k] !== '' && typeof p[k] !== 'object') parts.push(k + ': ' + p[k]);
    });
    if (Array.isArray(p.companies) && p.companies.length) parts.push(t('audit.companies', { list: p.companies.map(bizName).join(', ') }));
    var line = parts.join(' · ');
    return line.length > 140 ? line.slice(0, 139) + '…' : line;
  }
  function viewAudit(tok) {
    var body = h('div', {}, skeleton(4)), rows = [], q = '';
    var search = h('input', { type: 'search', id: 'camp-audit-q', class: 'camp-input', placeholder: t('audit.search'), oninput: function () { q = search.value.trim().toLowerCase(); draw(); } });
    var groupBtns = AUDIT_GROUPS.map(function (g) {
      return h('button', { type: 'button', class: 'camp-filter', 'aria-pressed': String(g[0] === auditGroup), onclick: function () {
        auditGroup = g[0];
        groupBtns.forEach(function (b, i) { b.setAttribute('aria-pressed', String(AUDIT_GROUPS[i][0] === auditGroup)); });
        draw();
      } }, t('audit.g.' + g[0]));
    });
    render(h('div', {}, [
      pageHead('nav.audit', [h('button', { type: 'button', class: 'camp-btn camp-btn--ghost', onclick: function () { load(); } }, t('common.refresh'))]),
      h('p', { class: 'camp-note' }, t(liveMode() ? 'audit.intro' : 'audit.introSample')),
      h('div', { class: 'camp-filters' }, [h('div', { class: 'camp-chips', role: 'group', 'aria-label': t('audit.show') }, groupBtns),
        h('div', { class: 'camp-field camp-audit__search' }, [h('label', { class: 'visually-hidden', for: 'camp-audit-q' }, t('audit.search')), search])]),
      body
    ]), 'nav.audit');
    load();
    function load() {
      api.listAuditLog().then(function (list) { if (stale(tok)) return; rows = list; draw(); },
        function () { if (!stale(tok)) { body.innerHTML = ''; body.appendChild(errorState(function () { load(); })); } });
    }
    function draw() {
      var re = AUDIT_GROUPS.filter(function (g) { return g[0] === auditGroup; })[0][1];
      var list = rows.filter(function (r) {
        if (re && !re.test(r.action)) return false;
        if (!q) return true;
        return (r.who + ' ' + r.action + ' ' + auditLabel(r.action) + ' ' + auditDetails(r)).toLowerCase().indexOf(q) !== -1;
      });
      body.innerHTML = '';
      if (!list.length) { body.appendChild(h('p', { class: 'camp-note' }, t(rows.length ? 'audit.noMatch' : 'audit.none'))); return; }
      body.appendChild(h('p', { class: 'camp-sub' }, t('audit.count', { n: list.length, total: rows.length })));
      body.appendChild(h('div', { class: 'camp-tablewrap' }, h('table', { class: 'camp-table camp-audit' }, [
        h('thead', {}, h('tr', {}, ['audit.when', 'audit.who', 'audit.what', 'audit.company', 'audit.details'].map(function (k) { return h('th', { scope: 'col' }, t(k)); }))),
        h('tbody', {}, list.map(function (r) {
          var p = r.payload || {}, biz = p.business_id || (r.entity === 'business' || r.entity === 'company' ? r.entityId : '');
          return h('tr', { class: r.ok ? null : 'is-failed' }, [
            h('td', { class: 'camp-audit__when' }, fmtDateTime(r.at)),
            h('td', {}, r.who || '—'),
            h('td', {}, [auditLabel(r.action), r.dryRun ? ' ' : null, r.dryRun ? pill(t('audit.dry'), 'off') : null, r.ok ? null : ' ', r.ok ? null : pill(t('audit.failed'), 'out')]),
            h('td', {}, biz ? bizName(biz) : '—'),
            h('td', { class: 'camp-audit__details' }, auditDetails(r) || '—')
          ]);
        }))
      ])));
    }
  }

  /* ---------------------------------------------------------------------
     13. Top bar, language, user menu
     --------------------------------------------------------------------- */
  function syncSideToggle() {
    var b = $('#camp-side-toggle'); if (!b) return;
    var open = !document.documentElement.classList.contains('camp-side-collapsed');
    b.setAttribute('aria-expanded', String(open));
    b.setAttribute('aria-label', t(open ? 'top.sideCollapse' : 'top.sideExpand'));
  }
  function bootModeTip() {
    var wrap = $('#camp-modewrap'), btn = $('#camp-badge');
    if (!wrap || !btn || btn.dataset.tipBound) return;
    btn.dataset.tipBound = '1';
    var set = function (on) { wrap.classList.toggle('is-open', on); wrap.classList.remove('is-hushed'); btn.setAttribute('aria-expanded', String(on)); };
    btn.addEventListener('click', function (e) { e.stopPropagation(); set(!wrap.classList.contains('is-open')); });
    // Esc hides the text without moving the mouse or the focus (also while hover or focus would show it)
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && (document.activeElement === btn || wrap.matches(':hover'))) { set(false); wrap.classList.add('is-hushed'); }
    });
    btn.addEventListener('blur', function () { set(false); });
    wrap.addEventListener('mouseleave', function () { wrap.classList.remove('is-hushed'); });
    document.addEventListener('click', function () { set(false); });
  }
  function buildTopbar() {
    bootModeTip();
    syncSideToggle();
    var biz = $('#camp-biz'), acc = $('#camp-account'), live = liveMode();
    // Viewers and Approvers see their role next to the mode badge (the database refuses what they may not do).
    var rp = $('#camp-role');
    if (!rp) { rp = h('span', { id: 'camp-role', class: 'camp-badge camp-badge--role' }); $('#camp-modewrap').insertAdjacentElement('afterend', rp); }
    rp.hidden = !access || access.role === 'admin';
    rp.textContent = access && access.role !== 'admin' ? t('role.badge.' + access.role) : '';
    biz.innerHTML = '';
    if (!settings.businesses.length) biz.appendChild(h('option', { value: '' }, t('co.noneYet')));
    settings.businesses.forEach(function (b) { biz.appendChild(h('option', { value: b.id }, b.name)); });
    if (!access || (access.role === 'admin' && access.allCompanies)) biz.appendChild(h('option', { value: '__add' }, t('co.addOption')));
    biz.value = ctx.business || '';
    fillAccounts();
    $('#camp-user-email').textContent = user ? user.email : '';
    $('#camp-user-btn').title = user ? user.email : ''; // the e-mail itself shows only on wide screens
    var bd = $('#camp-badge');
    $('#camp-newuser').hidden = live; // demo of the first visit: sample mode only
    // The mode is a small icon (owner, 18 Nov 2026: the text badge pushed the header onto two rows); its meaning
    // shows on hover, keyboard focus and tap.
    bd.setAttribute('aria-label', t(live ? 'top.badge.live' : 'top.badge.mock'));
    $('#camp-badge-tip').textContent = t(live ? 'top.badge.liveTip' : 'top.badge.mockTip');
    bd.classList.toggle('camp-modeicon--live', live);
    $('#camp-mode').textContent = t(live ? 'menu.modeMock' : 'menu.modeLive');
    // One mode since 14 Nov 2026 (owner D-63 a): the sample switch and "Reset demo data" exist only on
    // Claude's local test page.
    $('#camp-mode').hidden = !api.testPage;
    $('#camp-reset').hidden = !api.testPage;
    $('#camp-lang').textContent = AdsI18n.lang() === 'en' ? 'ქართული' : 'English';
    function fillAccounts() {
      acc.innerHTML = '';
      acc.appendChild(h('option', { value: 'all' }, t('common.allAccounts')));
      accounts(ctx.business).forEach(function (a) { acc.appendChild(h('option', { value: a.id }, a.name)); });
      acc.value = ctx.account;
    }
    buildTopbar.fillAccounts = fillAccounts;
  }
  // "Send feedback" (top bar) opens the website's chat window on its Feedback view; without the window
  // (../career.js missing or signed out) the e-mail link works. Career admins also get "Admin: messages":
  // messages and feedback of every service arrive there, this tool's tagged "Ads".
  function wireFeedback() {
    var a = $('#camp-feedback');
    if (!a) return;
    a.addEventListener('click', function (e) {
      if (!document.querySelector('.chat-dock:not([hidden])')) return;
      e.preventDefault();
      document.dispatchEvent(new CustomEvent('phantasma:chat-open', { detail: { view: 'feedback' } }));
    });
    client.rpc('is_career_admin').then(function (r) {
      if (!r || r.error || r.data !== true || $('#camp-admin-msgs')) return;
      a.parentNode.insertBefore(h('a', { id: 'camp-admin-msgs', class: 'camp-btn camp-btn--ghost camp-btn--small', href: '../admin.html#messages', 'data-i18n': 'top.adminMsgs' }, t('top.adminMsgs')), a);
    }, function () { /* not an admin, or offline: no link */ });
  }
  function saveCtx() { try { localStorage.setItem('ads_ctx', JSON.stringify(ctx)); } catch (e) { /* ignore */ } }
  function loadCtx() {
    try { var c = JSON.parse(localStorage.getItem('ads_ctx')); if (c && c.business) { ctx.business = c.business; ctx.account = c.account || 'all'; } } catch (e) { /* ignore */ }
    if (!settings.businesses.some(function (b) { return b.id === ctx.business; })) ctx = { business: settings.businesses.length ? settings.businesses[0].id : null, account: 'all' };
    if (ctx.account !== 'all' && !accounts(ctx.business).some(function (a) { return a.id === ctx.account; })) ctx.account = 'all';
  }
  function wireShell() {
    $('#camp-biz').addEventListener('change', function (e) {
      if (e.target.value === '__add') { e.target.value = ctx.business || ''; companyDialog(null); return; }
      if (!e.target.value) return;
      ctx.business = e.target.value; ctx.account = 'all'; campAccount = 'all'; wizard = null; styCompany = null; saveCtx(); buildTopbar.fillAccounts(); firstRender = 'focus'; refresh();
    });
    $('#camp-newuser').addEventListener('click', function () {
      $('#camp-user-menu').hidden = true; $('#camp-user-btn').setAttribute('aria-expanded', 'false');
      confirmDialog({ title: t('menu.newUser'), message: t('menu.newUser.text'), confirmLabel: t('menu.newUser.yes') }).then(function (ok) {
        if (!ok) return;
        api.startEmptyWorkspace().then(function () { location.reload(); });
      });
    });
    $('#camp-account').addEventListener('change', function (e) { ctx.account = e.target.value; campAccount = 'all'; saveCtx(); refresh(); });
    $('#camp-lang').addEventListener('click', function () {
      AdsI18n.setLang(AdsI18n.lang() === 'en' ? 'ka' : 'en');
      AdsI18n.apply(document); buildNav(); buildTopbar(); buildAssistant(); route();
      $('#camp-lang').focus();
    });
    $('#camp-menu-btn').addEventListener('click', function () { openDrawer(sidebar, this); });
    $('#camp-side-toggle').addEventListener('click', function () {
      var collapse = !document.documentElement.classList.contains('camp-side-collapsed');
      document.documentElement.classList.toggle('camp-side-collapsed', collapse);
      try { localStorage.setItem('ads_side', collapse ? 'collapsed' : 'open'); } catch (e) { /* ignore */ }
      syncSideToggle();
    });
    syncSideToggle();
    $('#camp-ai-btn').addEventListener('click', function () { openDrawer(assistant, this, $('#camp-chat-in')); });
    scrim.addEventListener('click', function () { closeDrawer(); });
    window.matchMedia('(min-width: 1024px)').addEventListener('change', function (e) { if (e.matches && activeDrawer && activeDrawer.el === sidebar) closeDrawer(true); });
    // User menu
    var ub = $('#camp-user-btn'), um = $('#camp-user-menu');
    function menu(open) { um.hidden = !open; ub.setAttribute('aria-expanded', String(open)); }
    ub.addEventListener('click', function () { menu(um.hidden); });
    document.addEventListener('click', function (e) { if (!um.hidden && !um.contains(e.target) && !ub.contains(e.target)) menu(false); });
    um.addEventListener('keydown', function (e) { if (e.key === 'Escape') { menu(false); ub.focus(); } });
    $('#camp-signout').addEventListener('click', function () {
      client.auth.signOut().then(function () { location.reload(); }).catch(function () { location.reload(); });
    });
    $('#camp-mode').addEventListener('click', function () {
      menu(false);
      var toLive = !liveMode(), k = toLive ? 'mode.toLive' : 'mode.toMock';
      confirmDialog({ title: t(k + '.title'), message: t(k + '.text'), confirmLabel: t(k + '.confirm') }).then(function (ok) {
        if (!ok) return;
        api.setMode(toLive ? 'live' : 'mock');
        location.reload(); // businesses, limits and currency are loaded once at start
      });
    });
    $('#camp-reset').addEventListener('click', function () {
      menu(false);
      confirmDialog({ title: t('reset.title'), message: t('reset.text'), confirmLabel: t('reset.confirm'), danger: true }).then(function (ok) {
        if (!ok) return;
        // The demo uploads are gone too: rebuild the image cache from scratch.
        api.resetDemo().then(function () { return api.listImages(undefined, { archived: true }); }).then(function (list) {
          imageCache = {}; cacheImages(list); toast(t('reset.done')); refresh();
        });
      });
    });
    // A file dropped outside a drop zone must not open in this tab (the tool would be left).
    ['dragover', 'drop'].forEach(function (type) {
      document.addEventListener(type, function (e) {
        var dt = e.dataTransfer;
        if (!dt || [].indexOf.call(dt.types || [], 'Files') === -1 || (e.target.closest && e.target.closest('.camp-drop'))) return;
        e.preventDefault();
        if (type === 'dragover') dt.dropEffect = 'none';
      });
    });
    window.addEventListener('hashchange', function () { firstRender = 'focus'; route(); });
  }

  /* ---------------------------------------------------------------------
     14. Gate and boot
     --------------------------------------------------------------------- */
  function showGate(kind) {
    $('#camp-app').hidden = true;
    var g = $('#camp-gate'); g.hidden = false;
    g.innerHTML = '';
    var card = h('div', { class: 'camp-gatecard' }, [h('h1', { class: 'camp-h1' }, t('gate.' + kind + '.title')), h('p', {}, t('gate.' + kind + '.text'))]);
    if (kind === 'login') card.appendChild(h('a', { class: 'camp-btn camp-btn--primary', href: '../account.html' }, t('gate.login')));
    else if (kind === 'error') card.appendChild(h('button', { type: 'button', class: 'camp-btn camp-btn--primary', onclick: function () { location.reload(); } }, t('common.retry')));
    else card.appendChild(h('a', { class: 'camp-btn camp-btn--ghost', href: '../index.html' }, t('menu.back')));
    g.appendChild(card);
  }
  function start(session) {
    if (started) return;
    started = true;
    user = session.user;
    bootSiteNote();
    api.setActor(user.email, user.id);
    // One mode since 14 Nov 2026 (owner D-63 a): when the real data cannot be read (offline, server asleep) the
    // tool says so and offers Retry (gate "error" below). It no longer falls back to sample data: that switched
    // a browser to invented companies and people for good ("Breeze", "nino.sample@example.com").
    var settingsP = api.getSettings();
    // Archived pictures too, so posts that use one still show it until it is deleted.
    Promise.all([settingsP, api.listImages(undefined, { archived: true }), api.myAccess().catch(function () { return null; }), api.listGoals()]).then(function (r) {
      settings = r[0];
      cacheImages(r[1]);
      access = r[2] || { role: 'admin', allCompanies: true, companies: [] };
      goalsCache = r[3] || [];
      main = $('#camp-main'); shell = $('#camp-shell'); scrim = $('#camp-scrim'); toastBox = $('#camp-toasts'); sidebar = $('#camp-sidebar'); assistant = $('#camp-assistant');
      loadCtx(); buildNav(); buildTopbar(); buildAssistant(); wireShell(); wireFeedback();
      $('#camp-gate').hidden = true; $('#camp-app').hidden = false;
      route();
      if (!liveMode() && !settings.businesses.length && !(settings.onboarding && settings.onboarding.skipped)) openOnboarding();
    }).catch(function () { started = false; showGate('error'); });
  }
  function boot() {
    AdsI18n.apply(document);
    $('#camp-app').hidden = true;
    if (!window.supabase || !window.supabase.createClient) return showGate('error'); // fail closed
    try { client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY); } catch (e) { return showGate('error'); }
    api.setClient(client); // same session as the gate; api.js sends its access token to the Edge Functions
    // The website's Messages + Feedback window (../career.js, loaded after this file; 11 Nov 2026) reaches
    // Supabase through this client, as on the job-search, tender and e-commerce pages. Set before career.js
    // starts (its DOMContentLoaded listener runs after this one). <body data-chat="ads"> names the service.
    window.PhantasmaAuth = { db: function () { return client; }, session: function () { return chatSession; } };
    client.auth.getSession().then(function (res) {
      var s = res && res.data && res.data.session;
      if (res.error) return showGate('error');
      if (!s) return showGate('login');
      // Members only (fail closed). Invitations for this e-mail become memberships first (0039); then the gate
      // (0050, MKT-11, owner 30 Nov 2026): 'active' = in (every role); 'waiting' = signed in without access,
      // recorded for the admin panel ("your request reached us"); 'revoked' = access ended by the admin.
      // Until 0050 is run (the function is missing): the old member check with "No access".
      return api.acceptInvites().then(function () { return client.rpc('ads_request_access'); }).then(function (m) {
        if (m.error && /PGRST202|Could not find the function|does not exist/.test((m.error.code || '') + ' ' + (m.error.message || ''))) {
          return client.rpc('ads_has_access').then(function (x) {
            if (x.error) return showGate('error');
            if (x.data !== true) return showGate('denied');
            start(s);
          });
        }
        if (m.error) return showGate('error');
        if (m.data === 'active') return start(s);
        if (m.data === 'waiting' || m.data === 'revoked' || m.data === 'login') return showGate(m.data);
        showGate('denied');
      });
    }).catch(function () { showGate('error'); });
    client.auth.onAuthStateChange(function (ev, s) {
      chatSession = s || null;
      document.dispatchEvent(new CustomEvent('phantasma:auth', { detail: { event: ev, session: chatSession } }));
      if (ev === 'SIGNED_OUT' && started) location.reload();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
