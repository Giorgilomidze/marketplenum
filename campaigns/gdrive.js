/* =========================================================================
   Ads Management - gdrive.js
   Pictures from Google Drive into the Image Library (owner, 1 Dec 2026: "connect gdrive to advertising
   platform to be able to retrieve images from gdrive"; he chose "pick files").
   Google's own file picker: each person signs in with their own Google account, chooses pictures, and they
   are downloaded here as ordinary files that go through the same upload dialog as pictures from the computer.
   Scope drive.file: the tool can open only the files picked, nothing else in the Drive. Nothing is stored:
   the access token lives in this page's memory for up to an hour. Google's scripts load only on the Library.
   Google Cloud project phantasma-508619 (the site's Google sign-in client): Google Drive API + Google Picker
   API switched on, a browser key limited to our sites and to the Picker API, scope drive.file on the consent
   screen, solvephantasma.com + marketplenum.com (+ localhost:8000) as JavaScript origins of the client.
   The test site test.marketplenum.com (MKT-13, 13 Dec 2026) needs the same two entries: JavaScript origin of
   the client and a website allowed for the browser key (owner, Google Cloud console).
   ========================================================================= */
(function () {
  'use strict';

  var CLIENT_ID = '396544181713-ecijt1nf7u1qs4tej5n51vh7p4uu7m66.apps.googleusercontent.com';  // the website's Google sign-in client (public by design; also in ../script.js)
  var APP_ID = '396544181713';      // the Cloud project number: the picked files are opened for this app
  var API_KEY = 'AIzaSyAM6ucxtUUqlFEh863J-ZrPxy4p6qg3hNQ';                 // browser key for the Picker (public, limited to our sites); empty = not switched on
  var SCOPE = 'https://www.googleapis.com/auth/drive.file';
  var token = null, tokenUntil = 0, loading = null;

  function fail(code, name) { var e = new Error(code); e.code = code; e.name_ = name || ''; return e; }
  function loadScript(src) {
    return new Promise(function (ok, bad) {
      var s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = function () { ok(); };
      s.onerror = function () { bad(fail('script')); };
      document.head.appendChild(s);
    });
  }
  // Google's two scripts, loaded once when the Library opens, so a click can open the sign-in window at once
  // (a window opened later than right after the click is stopped by pop-up blockers).
  function preload() {
    if (!API_KEY) return Promise.reject(fail('notSetUp'));
    if (loading) return loading;
    loading = Promise.all([
      window.google && window.google.accounts && window.google.accounts.oauth2 ? null : loadScript('https://accounts.google.com/gsi/client'),
      window.gapi ? null : loadScript('https://apis.google.com/js/api.js')
    ]).then(function () {
      return new Promise(function (ok, bad) {
        window.gapi.load('picker', { callback: ok, onerror: function () { bad(fail('script')); },
          timeout: 15000, ontimeout: function () { bad(fail('script')); } });
      });
    });
    loading.catch(function () { loading = null; });   // a later click tries again
    return loading;
  }
  // An access token for drive.file: Google's sign-in window the first time, then reused for up to an hour.
  function getToken() {
    if (token && Date.now() < tokenUntil) return Promise.resolve(token);
    return new Promise(function (ok, bad) {
      var oauth = window.google.accounts.oauth2;
      var client = oauth.initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPE,
        callback: function (r) {
          if (!r || r.error || !r.access_token) return bad(fail(r && r.error === 'access_denied' ? 'denied' : 'signin'));
          if (oauth.hasGrantedAllScopes && !oauth.hasGrantedAllScopes(r, SCOPE)) return bad(fail('denied'));
          token = r.access_token;
          tokenUntil = Date.now() + Math.max(60, (Number(r.expires_in) || 3600) - 120) * 1000;
          ok(token);
        },
        error_callback: function (e) { bad(fail(e && e.type === 'popup_closed' ? 'closed' : 'popup')); }
      });
      client.requestAccessToken({ prompt: '' });
    });
  }
  // Google's picker: pictures of the accepted types from My Drive, Shared with me and shared drives.
  function openPicker(opts) {
    return new Promise(function (ok) {
      var P = window.google.picker;
      var mine = new P.DocsView(P.ViewId.DOCS_IMAGES).setIncludeFolders(true).setMimeTypes(opts.mimes);
      var drives = new P.DocsView(P.ViewId.DOCS_IMAGES).setIncludeFolders(true).setEnableDrives(true).setMimeTypes(opts.mimes);
      var b = new P.PickerBuilder()
        .addView(mine).addView(drives)
        .enableFeature(P.Feature.MULTISELECT_ENABLED)
        .setMaxItems(opts.maxFiles)
        .setOAuthToken(token).setDeveloperKey(API_KEY).setAppId(APP_ID)
        .setLocale(opts.lang === 'ka' ? 'ka' : 'en')
        .setTitle(opts.title || '')
        .setCallback(function (d) {
          if (d.action === P.Action.PICKED) ok(d.docs || []);
          else if (d.action === P.Action.CANCEL) ok([]);
        });
      if (P.Feature.SUPPORT_DRIVES) b.enableFeature(P.Feature.SUPPORT_DRIVES);
      b.build().setVisible(true);
    });
  }
  // One picked file as an ordinary File (too big ones are skipped before and after the download).
  function download(doc, maxBytes) {
    var name = doc.name || 'Google Drive picture';
    if (doc.sizeBytes && Number(doc.sizeBytes) > maxBytes) return Promise.reject(fail('tooBig', name));
    return fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(doc.id) + '?alt=media&supportsAllDrives=true',
      { headers: { Authorization: 'Bearer ' + token } })
      .then(function (r) { if (!r.ok) throw fail('download', name); return r.blob(); })
      .then(function (blob) {
        if (blob.size > maxBytes) throw fail('tooBig', name);
        return new File([blob], name, { type: blob.type || doc.mimeType || '' });
      }, function (e) { throw e && e.code ? e : fail('download', name); });
  }
  // opts: { lang, mimes, maxFiles, maxMb, title, onStart(n) } -> { files: [File], errors: [Error{code, name_}] }
  function pick(opts) {
    if (!API_KEY) return Promise.reject(fail('notSetUp'));
    return preload().then(getToken).then(function () { return openPicker(opts); }).then(function (docs) {
      var out = { files: [], errors: [] };
      if (!docs.length) return out;
      if (opts.onStart) opts.onStart(docs.length);
      return docs.reduce(function (p, d) {   // one after the other: big pictures, small connections
        return p.then(function () {
          return download(d, opts.maxMb * 1048576).then(function (f) { out.files.push(f); }, function (e) { out.errors.push(e); });
        });
      }, Promise.resolve()).then(function () { return out; });
    });
  }

  window.AdsDrive = { available: function () { return !!API_KEY; }, preload: preload, pick: pick };
})();
