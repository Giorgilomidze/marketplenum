/* =========================================================================
   Marketplenum — mp-admin.js (MKT-14, 18 Dec 2026)

   Marketplenum's own admin panel (admin.html) for the Advertising tool
   (campaigns/) and the E-commerce tool (ecommerce/). Four tabs:
     Messages — the conversations people start from the tools' chat window
                (newest first, unread counts) + one chat pane to answer.
     Feedback — the requests from the tools' Feedback view, as a board
                New / Processing / Finished; the reply is what they see.
     Access   — who may use the Advertising tool: Give access / Revoke.
     Admins   — Marketplenum's own admin list; only the owner adds or
                removes admins.
   Database: supabase/0054-mp-admin.sql in the website folder (mp_admin_*,
   mp_chat_*; its own admin list mp_admins) and 0050 (ads_admin_*). A
   Marketplenum admin only ever sees the 'ads' / 'ecommerce' part of the
   chats and the feedback; Job search and the Tender Portal stay on
   solvephantasma.com. The database checks every call itself (RLS + the
   functions), so what this file shows or hides is convenience, not
   security. User text only ever goes in through textContent.

   The chat and feedback parts are adapted copies of solvephantasma.com's
   career.js (createChat, the admin Messages and Feedback tabs) and keep its
   class names, so styles.css section 28 draws them; the few admin-only
   styles sit in admin.html.

   1. Settings + helpers   2. Files   3. Chat (one conversation)
   4. Page: views, header, tabs   5. Messages   6. Feedback
   7. Access   8. Admins   9. Who is looking + start
   ========================================================================= */
(function () {
  'use strict';

  /* ---------------------------------------------------------------------
     1. Settings + helpers
     --------------------------------------------------------------------- */
  // Same project and publishable key as core.js (public by design: the
  // database rules decide what anyone may read or change).
  const SUPABASE_URL = 'https://muumpjtpjnoxxdkhqtik.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_R6Ruxp1ehYAGVcFRqrM_Lg_n1ahoV8e';
  const PENDING_KEY = 'mp_pending';                // core.js: the page to open after the login
  const SERVICES = ['ads', 'ecommerce'];           // the only chat / feedback services shown here
  const SERVICE_NAMES = { ads: 'Advertising', ecommerce: 'E-commerce' };

  const sb = (window.supabase && window.supabase.createClient)
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)
    : null;

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // A phone keyboard has no Shift key: on touch-only devices Enter makes a
  // new line and the round send button sends. With a real keyboard Enter sends.
  const touchOnly = window.matchMedia('(hover: none) and (pointer: coarse)').matches;

  // Await a Supabase call; a thrown network error comes back as { error } too.
  async function call(query) {
    try { return await query; } catch (error) { return { data: null, error }; }
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  // Small stroke icons on a 24px grid, built as SVG nodes (no markup strings).
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICONS = {
    send: ['M22 2 11 13', 'M22 2 15 22 11 13 2 9z'],
    smile: ['M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z', 'M8 14s1.5 2 4 2 4-2 4-2', 'M9 9h.01', 'M15 9h.01'],
    close: ['M18 6 6 18', 'M6 6l12 12'],
    clip: ['M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48'],
  };
  function icon(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    [['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '2'],
     ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true'], ['focusable', 'false']]
      .forEach(([k, v]) => svg.setAttribute(k, v));
    ICONS[name].forEach((d) => {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    });
    return svg;
  }

  // Dates. A bare 'YYYY-MM-DD' (date column) is a local day, not UTC midnight.
  function toDate(v) {
    if (!v) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(v);
    return isNaN(d) ? null : d;
  }
  const fmtDate = (v) => { const d = toDate(v); return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'; };
  const fmtTime = (v) => { const d = toDate(v); return d ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''; };
  const fmtDateTime = (v) => (toDate(v) ? fmtDate(v) + ', ' + fmtTime(v) : '—');
  const stamp = (v) => { const d = toDate(v); return d ? d.getTime() : null; };
  const dayKey = (v) => { const d = toDate(v); return d ? d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate() : ''; };
  function dayLabel(v) {
    const now = new Date();
    if (dayKey(v) === dayKey(now)) return 'Today';
    if (dayKey(v) === dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'Yesterday';
    return toDate(v).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }
  // Today: the time; earlier: the day.
  const whenShort = (v) => (dayKey(v) === dayKey(new Date())
    ? fmtTime(v)
    : toDate(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }));

  // A count in a red pill, plus " unread" (or `word`) for screen readers.
  function paintBadge(badge, n, word) {
    if (!badge) return;
    badge.replaceChildren();
    badge.hidden = !(n > 0);
    if (!(n > 0)) return;
    badge.appendChild(document.createTextNode(n > 99 ? '99+' : String(n)));
    badge.appendChild(el('span', 'visually-hidden', ' ' + (word || 'unread')));
  }

  // PostgREST's answer for a function / table that is not there yet (SQL not run).
  const isMissing = (err) => !!err && (['42P01', '42883', 'PGRST202', 'PGRST205'].indexOf(err.code) !== -1
    || /does not exist|schema cache|could not find/i.test(err.message || ''));
  // The database said no: not (or no longer) a Marketplenum admin.
  const notAllowed = (err) => !!err && (err.code === '42501' || /not allowed/i.test(err.message || ''));

  const inScope = (svc) => SERVICES.indexOf(svc) !== -1;
  const serviceName = (k) => SERVICE_NAMES[k] || (k ? k.charAt(0).toUpperCase() + k.slice(1) : '');
  function serviceTag(k) {
    const t = el('span', 'chat-svc', serviceName(k));
    t.dataset.service = k || '';
    return t;
  }

  // A small status line: text, kind (busy / ok / error), hidden while empty.
  function note(p, kind, text) {
    p.textContent = text || '';
    p.dataset.kind = kind || '';
    p.hidden = !text;
  }

  /* ---------------------------------------------------------------------
     2. Files (as career.js section 1b): pictures and documents in the chat
     and on the feedback cards. Private bucket chat-files, path
     <person's user id>/<time>-<random>-<name> (a reply from the team goes
     into the person's folder). At most 5 files of 10 MB at once. Pictures
     show as thumbnails (signed links, an hour), other files as a chip; a
     click asks for a fresh signed link: pictures and PDFs open in a new tab,
     the rest downloads under its own name.
     --------------------------------------------------------------------- */
  const FILES_BUCKET = 'chat-files';
  const FILES_MAX = 5;
  const FILE_MB = 10;
  const FILE_TYPES = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    txt: 'text/plain', csv: 'text/csv',
  };
  const FILE_ACCEPT = Object.keys(FILE_TYPES).map((x) => '.' + x).join(',');
  const extOf = (name) => { const m = /\.([a-z0-9]{1,5})$/i.exec(name || ''); return m ? m[1].toLowerCase() : ''; };
  const isPicture = (f) => /^image\//.test((f && f.type) || '');
  // The files of a message / request row ([] once deleted).
  const filesOf = (r) => (r && !r.deleted_at && Array.isArray(r.attachments) ? r.attachments : []);
  function fmtSize(n) {
    if (!(n >= 0)) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return Math.max(1, Math.round(n / 1024)) + ' KB';
    return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
  }
  // The type the bucket allows, from the file name (browsers report CSV and
  // some Office files differently); '' = not allowed.
  function typeOf(file) {
    const byExt = FILE_TYPES[extOf(file.name)];
    if (byExt) return byExt;
    const k = Object.keys(FILE_TYPES).find((x) => FILE_TYPES[x] === file.type);
    return k ? FILE_TYPES[k] : '';
  }

  // Storage key: <folder>/<time>-<random>-<name in plain letters>. The real
  // name (Georgian too) is kept in the message row.
  function storageKey(folder, name) {
    const ext = extOf(name);
    const base = String(name || '').replace(/\.[^.]*$/, '').normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '_')
      .replace(/_+/g, '_').replace(/^[_.-]+|[_.-]+$/g, '').slice(0, 60) || 'file';
    const t = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    return folder + '/' + t + '-' + Math.random().toString(36).slice(2, 8) + '-' + base + (ext ? '.' + ext : '');
  }
  // Uploads the chosen files into `folder`; on a failure removes what went up and throws.
  async function uploadFiles(folder, picked) {
    const done = [];
    for (let i = 0; i < picked.length; i += 1) {
      const f = picked[i];
      const path = storageKey(folder, f.name);
      const { error } = await call(sb.storage.from(FILES_BUCKET).upload(path, f.file, { contentType: f.type, upsert: false }));
      if (error) { removeFiles(done.map((d) => d.path)); throw error; }
      done.push({ path, name: f.name.slice(0, 200), type: f.type, size: f.file.size });
    }
    return done;
  }
  function removeFiles(paths) {
    if (paths && paths.length) call(sb.storage.from(FILES_BUCKET).remove(paths));
  }
  function uploadError(err) {
    const m = String((err && (err.message || err.error)) || '');
    if (/size|large|exceed/i.test(m)) return 'A file is larger than ' + FILE_MB + ' MB.';
    if (/mime|type/i.test(m)) return 'This kind of file cannot be sent.';
    return 'The file could not be uploaded. Please try again.';
  }

  // Thumbnails: signed links for an hour, kept per path.
  const signedThumbs = new Map();                  // path -> { url, until }
  async function thumbUrls(paths) {
    const now = Date.now();
    const need = paths.filter((p) => !(signedThumbs.has(p) && signedThumbs.get(p).until > now + 60000));
    if (need.length) {
      const { data } = await call(sb.storage.from(FILES_BUCKET).createSignedUrls(need, 3600));
      (data || []).forEach((d) => { if (d && d.path && d.signedUrl) signedThumbs.set(d.path, { url: d.signedUrl, until: now + 3500000 }); });
    }
    return paths.map((p) => (signedThumbs.get(p) || {}).url || null);
  }
  // Gives the pictures under `root` that wait for an address their signed link.
  function fillThumbs(root) {
    const imgs = Array.from(root.querySelectorAll('img.chat-file__img[data-pending]'));
    if (!imgs.length) return;
    imgs.forEach((img) => img.removeAttribute('data-pending'));
    thumbUrls(imgs.map((img) => img.dataset.path)).then((urls) => {
      imgs.forEach((img, i) => {
        if (urls[i]) img.src = urls[i];
        else img.closest('.chat-file').classList.add('is-broken');
      });
    });
  }

  // The files of one message or request: thumbnails for pictures, a chip for the rest.
  function filesBlock(list) {
    const box = el('ul', 'chat-files');
    box.setAttribute('aria-label', list.length === 1 ? 'Attached file' : 'Attached files');
    list.forEach((f) => {
      const li = el('li');
      const pic = isPicture(f);
      const a = el('a', 'chat-file' + (pic ? ' chat-file--pic' : ''));
      a.href = '#';
      a.dataset.path = f.path;
      a.dataset.name = f.name || '';
      if (pic || f.type === 'application/pdf') a.dataset.inline = '1';
      if (pic) {
        const img = el('img', 'chat-file__img');
        img.alt = f.name || 'Picture';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.dataset.path = f.path;
        img.dataset.pending = '1';
        a.appendChild(img);
        a.title = 'Open ' + (f.name || 'the picture');
      } else {
        a.appendChild(el('span', 'chat-file__ext', (extOf(f.name) || 'file').toUpperCase()));
        const txt = el('span', 'chat-file__txt');
        txt.appendChild(el('span', 'chat-file__name', f.name || 'File'));
        if (f.size) txt.appendChild(el('span', 'chat-file__size', fmtSize(f.size)));
        a.appendChild(txt);
        a.title = (a.dataset.inline ? 'Open ' : 'Download ') + (f.name || 'the file');
      }
      li.appendChild(a);
      box.appendChild(li);
    });
    return box;
  }

  // A click on a file: a fresh signed link (10 minutes). The new tab opens
  // inside the click (so no pop-up blocker) and goes to the file once the link is there.
  async function openFile(a) {
    const inline = a.dataset.inline === '1';
    const w = inline ? window.open('', '_blank') : null;
    if (w) { try { w.opener = null; } catch (_e) { /* not allowed: fine */ } }
    const { data, error } = await call(sb.storage.from(FILES_BUCKET)
      .createSignedUrl(a.dataset.path, 600, inline ? undefined : { download: a.dataset.name || true }));
    if (error || !data || !data.signedUrl) {
      if (w) w.close();
      a.classList.add('is-broken');
      a.title = 'This file could not be opened. It may have been removed.';
      return;
    }
    if (w) { w.location.href = data.signedUrl; return; }
    const t = document.createElement('a');
    t.href = data.signedUrl;
    t.rel = 'noopener';
    document.body.appendChild(t);
    t.click();
    t.remove();
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest ? e.target.closest('a.chat-file[data-path]') : null;
    if (!a || !sb) return;
    e.preventDefault();
    openFile(a);
  });

  // A pasted picture (a screenshot) becomes a file; text with a picture (from
  // Word, a web page) pastes as text.
  function pastedFiles(e) {
    const dt = e.clipboardData;
    if (!dt || !dt.files || !dt.files.length || dt.getData('text/plain')) return [];
    return Array.from(dt.files);
  }

  // The paper-clip button, a hidden file input and the tray of chosen files
  // (with ✕); pasted and dropped files go in too.
  let pickerCount = 0;
  function createPicker(say) {
    const n = ++pickerCount;
    let picked = [];                               // [{ file, name, type, url }]
    const btn = el('button', 'chat__icon-btn chat__attach');
    btn.type = 'button';
    btn.title = 'Attach pictures or files (up to ' + FILES_MAX + ', ' + FILE_MB + ' MB each)';
    btn.setAttribute('aria-label', 'Attach pictures or files');
    btn.appendChild(icon('clip'));
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = FILE_ACCEPT;
    input.hidden = true;
    input.tabIndex = -1;
    input.id = 'chat-file-' + n;
    const tray = el('ul', 'chat-tray');
    tray.setAttribute('aria-label', 'Files to send');
    tray.hidden = true;

    function paint() {
      tray.replaceChildren();
      picked.forEach((p, i) => {
        const li = el('li', 'chat-tray__item');
        if (p.url) {
          const img = el('img', 'chat-tray__thumb');
          img.src = p.url;
          img.alt = '';
          li.appendChild(img);
        } else {
          li.appendChild(el('span', 'chat-file__ext', (extOf(p.name) || 'file').toUpperCase()));
        }
        li.appendChild(el('span', 'chat-tray__name', p.name));
        li.appendChild(el('span', 'chat-tray__size', fmtSize(p.file.size)));
        const x = el('button', 'chat-tray__x');
        x.type = 'button';
        x.dataset.i = String(i);
        x.title = 'Remove';
        x.setAttribute('aria-label', 'Remove ' + p.name);
        x.appendChild(icon('close'));
        li.appendChild(x);
        tray.appendChild(li);
      });
      tray.hidden = !picked.length;
    }
    function add(list, pasted) {
      const refused = [];
      Array.from(list || []).forEach((file) => {
        const type = typeOf(file);
        let name = file.name || 'file';
        if (pasted && /^image\.[a-z]+$/i.test(name)) {
          name = 'Picture ' + new Date().toTimeString().slice(0, 8).replace(/:/g, '.') + '.' + (extOf(name) || 'png');
        }
        if (!type) refused.push(name + ': this kind of file cannot be sent');
        else if (!file.size) refused.push(name + ': the file is empty');
        else if (file.size > FILE_MB * 1048576) refused.push(name + ': larger than ' + FILE_MB + ' MB');
        else if (picked.length >= FILES_MAX) refused.push(name + ': at most ' + FILES_MAX + ' files at once');
        else picked.push({ file, name, type, url: /^image\//.test(type) && window.URL ? URL.createObjectURL(file) : '' });
      });
      say(refused.join(' · '));
      paint();
    }
    function clear() {
      picked.forEach((p) => { if (p.url) URL.revokeObjectURL(p.url); });
      picked = [];
      input.value = '';
      paint();
    }
    btn.addEventListener('click', () => input.click());
    input.addEventListener('change', () => { add(input.files); input.value = ''; });
    tray.addEventListener('click', (e) => {
      const x = e.target.closest('.chat-tray__x');
      if (!x || x.disabled) return;
      const i = Number(x.dataset.i);
      const p = picked[i];
      if (p && p.url) URL.revokeObjectURL(p.url);
      picked.splice(i, 1);
      paint();
      const next = tray.querySelector('.chat-tray__x[data-i="' + Math.min(i, picked.length - 1) + '"]');
      (next || btn).focus();
    });

    // Files dropped anywhere on `zone`.
    function dropZone(zone) {
      let depth = 0;
      const withFiles = (e) => !!e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') !== -1;
      zone.addEventListener('dragenter', (e) => {
        if (!withFiles(e)) return;
        e.preventDefault();
        depth += 1;
        zone.classList.add('is-dropping');
      });
      zone.addEventListener('dragover', (e) => { if (withFiles(e)) e.preventDefault(); });
      zone.addEventListener('dragleave', () => {
        depth = Math.max(0, depth - 1);
        if (!depth) zone.classList.remove('is-dropping');
      });
      zone.addEventListener('drop', (e) => {
        if (!withFiles(e)) return;
        e.preventDefault();
        depth = 0;
        zone.classList.remove('is-dropping');
        add(e.dataTransfer.files);
      });
    }

    return {
      btn,
      input,
      tray,
      add,
      clear,
      dropZone,
      files: () => picked.slice(),
      setBusy(on) {
        btn.disabled = on;
        tray.querySelectorAll('button').forEach((b) => { b.disabled = on; });
      },
    };
  }

  /* ---------------------------------------------------------------------
     3. Chat — one conversation, the admin side (adapted from career.js
     createChat). The rows of one person (client_id), only their 'ads' /
     'ecommerce' part, oldest at the top. The team is on the right; my own
     messages can be edited and deleted (chat_edit / chat_delete check the
     sender); a deleted row keeps its place and says "Message deleted".
     createChat(host, opts):
       opts.me()          signed-in user id
       opts.otherName()   the person's name
       opts.serviceFor()  service of a reply ('ads' / 'ecommerce'): the
                          conversation's latest (mp_admin_clients.last_service)
       opts.isActive()    true while the conversation is on screen → mark read
       opts.onRead()      after messages were marked read (refresh badges)
       opts.emptyText / opts.pickText
     Returns { open(clientId|null), apply(row), sync(), markReadSoon(),
               reveal(), focus() }.
     --------------------------------------------------------------------- */
  const MSG_COLS = 'id, client_id, sender_id, from_admin, body, created_at, edited_at, deleted_at, read_at, service, attachments';
  const HISTORY = 300;                             // newest N messages per conversation
  const MAX_LEN = 4000;                            // chat_messages.body limit
  const EMOJIS = [
    ['😀', 'Grinning face'], ['😂', 'Tears of joy'], ['😊', 'Smiling face'], ['🙂', 'Slight smile'],
    ['😉', 'Wink'], ['😍', 'Heart eyes'], ['😎', 'Cool'], ['🤔', 'Thinking'],
    ['😅', 'Relieved laugh'], ['😮', 'Surprised'], ['😢', 'Sad'], ['🙏', 'Thank you'],
    ['👍', 'Thumbs up'], ['👎', 'Thumbs down'], ['👏', 'Applause'], ['🙌', 'Hooray'],
    ['💪', 'Strong'], ['👋', 'Wave'], ['🎉', 'Celebration'], ['❤️', 'Heart'],
    ['🔥', 'Fire'], ['⭐', 'Star'], ['✅', 'Done'], ['❌', 'No'],
  ];
  const EMOJI_COLS = 6;                            // grid width, for the arrow keys
  const enterSends = (e) => e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && !touchOnly;

  function createChat(host, opts) {
    const rows = new Map();                        // id -> row of the open conversation
    let clientId = null;
    let loaded = false;                            // history has arrived for clientId
    let loadToken = 0;
    let editing = null;                            // { id, ta, saving } while editing a message
    let sending = false;
    let readTimer = null;

    const mine = (r) => r.sender_id === opts.me();
    function whoOf(r) {
      if (mine(r)) return 'You';
      return r.from_admin ? 'Another admin' : opts.otherName();
    }
    const order = (a, b) => (stamp(a.created_at) - stamp(b.created_at)) || (a.id - b.id);
    const sorted = () => Array.from(rows.values()).sort(order);

    // ---- DOM
    const root = el('div', 'chat');
    const empty = el('p', 'chat__empty');
    const log = el('ol', 'chat__log');
    log.tabIndex = 0;                              // scrollable with the keyboard
    log.setAttribute('aria-label', 'Messages');
    log.hidden = true;
    const live = el('p', 'visually-hidden');       // announces new incoming messages
    live.setAttribute('aria-live', 'polite');

    const form = el('form', 'chat__composer');
    form.noValidate = true;
    form.hidden = true;
    const emojiBtn = el('button', 'chat__icon-btn');
    emojiBtn.type = 'button';
    emojiBtn.title = 'Emoji';
    emojiBtn.setAttribute('aria-label', 'Insert emoji');
    emojiBtn.setAttribute('aria-expanded', 'false');
    emojiBtn.setAttribute('aria-controls', 'chat-emoji');
    emojiBtn.appendChild(icon('smile'));
    const grid = el('div', 'chat-emoji');
    grid.id = 'chat-emoji';
    grid.hidden = true;
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', 'Emoji');
    EMOJIS.forEach(([ch, name]) => {
      const b = el('button', 'chat-emoji__btn', ch);
      b.type = 'button';
      b.title = name;
      b.setAttribute('aria-label', name);
      grid.appendChild(b);
    });
    const label = el('label', 'visually-hidden', 'Your reply');
    label.htmlFor = 'chat-input';
    const input = el('textarea', 'chat__input');
    input.id = 'chat-input';
    input.rows = 1;
    input.maxLength = MAX_LEN;
    input.placeholder = 'Write a reply…';
    const sendBtn = el('button', 'chat__send');
    sendBtn.type = 'submit';
    sendBtn.title = 'Send';
    sendBtn.setAttribute('aria-label', 'Send');
    sendBtn.appendChild(icon('send'));
    const status = el('p', 'chat__status');
    status.setAttribute('role', 'status');
    status.hidden = true;
    const picker = createPicker(say);
    form.append(emojiBtn, picker.btn, grid, picker.tray, label, input, sendBtn, picker.input, status);
    if (!touchOnly) form.appendChild(el('p', 'chat__hint', 'Enter sends · Shift+Enter adds a new line · paste or drop pictures and files'));
    root.append(empty, log, live, form);
    host.appendChild(root);
    picker.dropZone(root);
    input.addEventListener('paste', (e) => {
      const files = pastedFiles(e);
      if (!files.length) return;
      e.preventDefault();
      picker.add(files, true);
    });

    function say(text) {
      status.textContent = text || '';
      status.hidden = !text;
    }
    function announce(text) {
      live.textContent = text.length > 160 ? text.slice(0, 160) + '…' : text;
    }
    function autosize(ta) {
      ta.style.height = 'auto';
      ta.style.height = Math.min(ta.scrollHeight + 2, 160) + 'px';   // +2: the 1px borders
    }
    const nearBottom = () => log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    const toEnd = () => { log.scrollTop = log.scrollHeight; };
    function showList() {
      log.hidden = !rows.size;
      empty.hidden = rows.size > 0;
    }

    // ---- drawing
    function dayItem(v) {
      const li = el('li', 'chat__day');
      li.appendChild(el('span', null, dayLabel(v)));
      return li;
    }
    // A visible name starts every run of messages from someone other than me.
    const startsRun = (r, prev) => !mine(r) &&
      (!prev || prev.sender_id !== r.sender_id || dayKey(prev.created_at) !== dayKey(r.created_at));

    // (Re)fill one message <li>. showWho: visible name above the bubble.
    function fillItem(li, r, showWho) {
      li.className = 'chat-msg' + (r.from_admin ? ' chat-msg--right' : '') + (r.deleted_at ? ' is-deleted' : '');
      li.dataset.who = showWho ? '1' : '';
      li.replaceChildren();
      if (showWho) {
        const who = el('p', 'chat-msg__who', whoOf(r));
        who.setAttribute('aria-hidden', 'true');   // the bubble says it for screen readers
        li.appendChild(who);
      }
      const bubble = el('div', 'chat-msg__bubble');
      bubble.appendChild(el('span', 'visually-hidden', whoOf(r) + ': '));
      const files = filesOf(r);
      if (r.deleted_at || r.body || !files.length) {
        bubble.appendChild(el('p', 'chat-msg__text', r.deleted_at ? 'Message deleted' : r.body));
      }
      if (files.length) bubble.appendChild(filesBlock(files));
      const meta = el('p', 'chat-msg__meta');
      const time = el('time', null, fmtTime(r.created_at));
      time.dateTime = r.created_at;
      time.title = fmtDateTime(r.created_at);
      meta.appendChild(time);
      if (r.edited_at && !r.deleted_at) {
        const ed = el('span', 'chat-msg__edited', 'edited');
        ed.title = 'Edited ' + fmtDateTime(r.edited_at);
        meta.appendChild(ed);
      }
      // Where the person wrote from (Advertising / E-commerce).
      if (!r.from_admin && r.service) meta.appendChild(serviceTag(r.service));
      bubble.appendChild(meta);
      li.appendChild(bubble);
      if (files.length) fillThumbs(li);
      if (mine(r) && !r.deleted_at) {
        const at = fmtTime(r.created_at);
        const acts = el('div', 'chat-msg__actions');
        const edit = el('button', 'chat-msg__act', 'Edit');
        edit.type = 'button';
        edit.dataset.act = 'edit';
        edit.setAttribute('aria-label', 'Edit your message from ' + at);
        const del = el('button', 'chat-msg__act', 'Delete');
        del.type = 'button';
        del.dataset.act = 'delete';
        del.setAttribute('aria-label', 'Delete your message from ' + at);
        acts.append(edit, del);
        li.appendChild(acts);
      }
    }

    function appendRow(r, prev) {
      if (!prev || dayKey(prev.created_at) !== dayKey(r.created_at)) log.appendChild(dayItem(r.created_at));
      const li = el('li');
      li.dataset.id = String(r.id);
      fillItem(li, r, startsRun(r, prev));
      log.appendChild(li);
    }

    // Whole list (history load, or a message that arrived out of order).
    // An open editor survives with its draft.
    function renderAll() {
      const draft = editing ? { id: editing.id, text: editing.ta.value } : null;
      editing = null;
      log.replaceChildren();
      let prev = null;
      sorted().forEach((r) => { appendRow(r, prev); prev = r; });
      showList();
      if (draft) startEdit(draft.id, draft.text);
    }

    const itemOf = (id) => log.querySelector('li[data-id="' + id + '"]');

    // Redraw one message in place; focus stays on its button when it still exists.
    function refill(r) {
      const li = itemOf(r.id);
      if (!li) return;
      const act = li.contains(document.activeElement) && document.activeElement.dataset.act;
      fillItem(li, r, li.dataset.who === '1');
      if (act) (li.querySelector('[data-act="' + act + '"]') || input).focus();
    }

    // ---- data in: a row from realtime, a send, or sync(). Rows of other
    // conversations and of other services are ignored.
    function apply(r) {
      if (!r || r.id == null || !clientId || r.client_id !== clientId || !inScope(r.service)) return;
      const old = rows.get(r.id);
      const row = Object.assign({}, old, r);
      rows.set(r.id, row);
      if (!loaded) return;                         // drawn when the history arrives
      if (old) {
        const changed = old.body !== row.body || old.edited_at !== row.edited_at || old.deleted_at !== row.deleted_at
          || filesOf(old).length !== filesOf(row).length;
        if (!changed) return;                      // e.g. only read_at moved
        if (editing && editing.id === row.id) {
          if (!row.deleted_at) return;             // keep the open editor; Save writes over it
          editing = null;                          // deleted elsewhere: drop the editor
        }
        refill(row);
        return;
      }
      const stick = nearBottom() || mine(row);
      const list = sorted();
      const i = list.indexOf(row);
      if (i === list.length - 1) appendRow(row, list[i - 1] || null);
      else renderAll();
      showList();
      if (stick) toEnd();
      if (!row.from_admin && !row.deleted_at) {
        const n = filesOf(row).length;
        announce('New message from ' + whoOf(row) + ': ' + (row.body || (n === 1 ? 'a file' : n + ' files')));
        markReadSoon();
      }
    }

    // The newest HISTORY messages (then drawn oldest first).
    function fetchHistory(id) {
      return call(sb.from('chat_messages').select(MSG_COLS)
        .eq('client_id', id).in('service', SERVICES)
        .order('created_at', { ascending: false }).limit(HISTORY));
    }

    // Open a conversation (null = none). Clears the composer so a draft
    // never goes to the wrong person.
    async function open(id) {
      const token = ++loadToken;
      editing = null;
      clientId = id || null;
      loaded = false;
      rows.clear();
      log.replaceChildren();
      setEmoji(false);
      say('');
      input.value = '';
      autosize(input);
      picker.clear();
      form.hidden = !clientId;
      log.hidden = true;
      empty.hidden = false;
      if (!clientId) { empty.textContent = opts.pickText || ''; return; }
      empty.textContent = 'Loading messages…';
      const { data, error } = await fetchHistory(clientId);
      if (token !== loadToken) return;             // another conversation was opened meanwhile
      if (error) { empty.textContent = 'Could not load the messages. Please try again later.'; return; }
      (data || []).forEach((r) => { if (!rows.has(r.id) && inScope(r.service)) rows.set(r.id, r); });
      loaded = true;
      empty.textContent = opts.emptyText;
      renderAll();
      toEnd();
      markReadSoon();
    }

    // Catch up after the browser tab was in the background (realtime can miss events).
    async function sync() {
      if (!clientId || !loaded) return;
      const id = clientId;
      const { data, error } = await fetchHistory(id);
      if (error || id !== clientId || !loaded) return;
      (data || []).slice().reverse().forEach(apply);
    }

    // ---- read receipts: only while the conversation is on screen
    function markReadSoon() {
      clearTimeout(readTimer);
      readTimer = setTimeout(markRead, 400);
    }
    async function markRead() {
      if (!clientId || !loaded || document.visibilityState !== 'visible' || !opts.isActive()) return;
      const pending = sorted().filter((r) => !r.from_admin && !r.read_at && !r.deleted_at);
      if (!pending.length) return;
      const id = clientId;
      const { error } = await call(sb.rpc('mp_chat_mark_read', { p_client: id }));
      if (error) return;
      const now = new Date().toISOString();
      pending.forEach((r) => { if (!r.read_at) r.read_at = now; });
      if (opts.onRead) opts.onRead(id);
    }

    // ---- send: files go up first (into the person's folder), then the message
    // that lists them; if the message fails, the uploaded files are removed again.
    async function send() {
      const body = input.value.trim();
      const picked = picker.files();
      if (sending || !clientId) return;
      if (!body && !picked.length) { input.focus(); return; }
      const id = clientId;
      sending = true;
      sendBtn.setAttribute('aria-disabled', 'true');
      picker.setBusy(true);
      say(picked.length ? (picked.length === 1 ? 'Sending the file…' : 'Sending ' + picked.length + ' files…') : '');
      const done = (text) => {
        sending = false;
        sendBtn.removeAttribute('aria-disabled');
        picker.setBusy(false);
        say(text);
      };
      let files = [];
      if (picked.length) {
        try {
          files = await uploadFiles(id, picked);
        } catch (err) {
          done(uploadError(err));
          return;
        }
      }
      const { data, error } = await call(sb.rpc('mp_chat_send', {
        p_client: id, p_body: body, p_service: opts.serviceFor() || null, p_attachments: files,
      }));
      if (error) {
        removeFiles(files.map((f) => f.path));
        const m = String(error.message || '');
        done(/too many messages/i.test(m) ? 'That is a lot of messages in one minute. Please wait a moment.'
          : /bad_file|too_many_files/.test(m) ? 'The files could not be attached. Please try again.'
          : /empty message/i.test(m) ? 'Write a message or add a file first.'
          : /not allowed/i.test(m) ? 'Not allowed: this account cannot answer here. Please reload the page.'
          : 'Could not send. Please try again.');
        return;
      }
      done('');
      if (id !== clientId) return;                 // another conversation was opened meanwhile
      input.value = '';
      autosize(input);
      picker.clear();
      apply(Array.isArray(data) ? data[0] : data);
      input.focus();
    }
    form.addEventListener('submit', (e) => { e.preventDefault(); send(); });
    input.addEventListener('keydown', (e) => { if (enterSends(e)) { e.preventDefault(); send(); } });
    input.addEventListener('input', () => autosize(input));

    // ---- edit (inline, Save / Cancel) and delete (after a confirm) — own messages only
    function startEdit(id, draft) {
      const r = rows.get(id);
      const li = itemOf(id);
      if (!r || !li || r.deleted_at || !mine(r)) return;
      if (editing) stopEdit(false);
      say('');
      const f = el('form', 'chat-edit');
      f.noValidate = true;
      const ta = el('textarea', 'chat__input chat-edit__input');
      ta.value = draft != null ? draft : r.body;
      ta.maxLength = MAX_LEN;
      ta.rows = 2;
      ta.setAttribute('aria-label', 'Edit your message');
      const btns = el('div', 'chat-edit__actions');
      const save = el('button', 'chat-edit__btn chat-edit__btn--save', 'Save');
      save.type = 'submit';
      const cancel = el('button', 'chat-edit__btn', 'Cancel');
      cancel.type = 'button';
      btns.append(save, cancel);
      f.append(ta, btns);
      li.querySelector('.chat-msg__bubble').hidden = true;
      const acts = li.querySelector('.chat-msg__actions');
      if (acts) acts.hidden = true;
      li.classList.add('is-editing');
      li.appendChild(f);
      editing = { id, ta, saving: false };
      cancel.addEventListener('click', () => stopEdit(true));
      f.addEventListener('submit', (e) => { e.preventDefault(); saveEdit(); });
      ta.addEventListener('input', () => autosize(ta));
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stopEdit(true); }
        else if (enterSends(e)) { e.preventDefault(); saveEdit(); }
      });
      autosize(ta);
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }

    function stopEdit(refocus) {
      if (!editing) return;
      const id = editing.id;
      editing = null;
      const r = rows.get(id);
      const li = itemOf(id);
      if (!r || !li) return;
      fillItem(li, r, li.dataset.who === '1');     // also removes the editor
      if (refocus) (li.querySelector('[data-act="edit"]') || input).focus();
    }

    async function saveEdit() {
      if (!editing || editing.saving) return;
      const cur = editing;
      const body = cur.ta.value.trim();
      const r = rows.get(cur.id);
      if (!body && !filesOf(r).length) { say('A message cannot be empty. Use Delete to remove it.'); cur.ta.focus(); return; }
      if (r && body === r.body) { stopEdit(true); return; }
      cur.saving = true;
      const { error } = await call(sb.rpc('chat_edit', { p_id: cur.id, p_body: body }));
      cur.saving = false;
      if (error) { say('Could not save the change. Please try again.'); return; }
      say('');
      const row = Object.assign({}, rows.get(cur.id), { body: body.slice(0, MAX_LEN), edited_at: new Date().toISOString() });
      rows.set(cur.id, row);
      if (editing === cur) stopEdit(true);
      else refill(row);
    }

    async function remove(id) {
      if (!window.confirm('Delete this message? This cannot be undone.')) return;
      const { error } = await call(sb.rpc('chat_delete', { p_id: id }));
      if (error) { say('Could not delete the message. Please try again.'); return; }
      removeFiles(filesOf(rows.get(id)).map((f) => f.path));   // own uploads: the bucket lets the sender remove them
      const row = Object.assign({}, rows.get(id), { body: '', attachments: [], deleted_at: new Date().toISOString() });
      rows.set(id, row);
      refill(row);                                 // its buttons are gone → focus moves to the composer
    }

    log.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b || !log.contains(b)) return;
      const id = Number(b.closest('li[data-id]').dataset.id);
      if (b.dataset.act === 'edit') startEdit(id);
      else remove(id);
    });

    // ---- emoji grid: inserts at the caret; arrows move, Esc closes
    function setEmoji(open, refocus) {
      grid.hidden = !open;
      emojiBtn.setAttribute('aria-expanded', String(open));
      if (open) grid.firstChild.focus();
      else if (refocus) emojiBtn.focus();
    }
    // The textarea keeps its caret position while it is not focused.
    function insertEmoji(ch) {
      const end = input.value.length;
      const s = typeof input.selectionStart === 'number' ? input.selectionStart : end;
      const t = typeof input.selectionEnd === 'number' ? input.selectionEnd : end;
      if (input.value.length - (t - s) + ch.length <= MAX_LEN) input.setRangeText(ch, s, t, 'end');
      autosize(input);
      input.focus();
    }
    emojiBtn.addEventListener('click', () => setEmoji(grid.hidden));
    grid.addEventListener('mousedown', (e) => e.preventDefault());   // a click must not steal focus first
    grid.addEventListener('click', (e) => {
      const b = e.target.closest('.chat-emoji__btn');
      if (!b) return;
      setEmoji(false);
      insertEmoji(b.textContent);
    });
    grid.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEmoji(false, true); return; }
      const items = Array.from(grid.children);
      const i = items.indexOf(document.activeElement);
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + EMOJI_COLS, ArrowUp: i - EMOJI_COLS, Home: 0, End: items.length - 1 }[e.key];
      if (to == null) return;
      e.preventDefault();
      if (to >= 0 && to < items.length) items[to].focus();
    });
    // Close when focus moves on (Tab) or on a click anywhere else.
    form.addEventListener('focusout', (e) => {
      const to = e.relatedTarget;
      if (!grid.hidden && to && !grid.contains(to) && to !== emojiBtn) setEmoji(false);
    });
    document.addEventListener('click', (e) => {
      if (!grid.hidden && !grid.contains(e.target) && !emojiBtn.contains(e.target)) setEmoji(false);
    });

    return {
      open,
      apply,
      sync,
      markReadSoon,
      // Back on screen (tab selected): newest at the bottom, then mark read.
      reveal() { if (loaded) toEnd(); markReadSoon(); },
      focus() { if (!form.hidden) input.focus(); },
    };
  }

  /* ---------------------------------------------------------------------
     4. Page: views (loading / out / denied / panel), header, status line,
        tabs with hash routing (#messages default, #feedback, #access,
        #admins; the tools link to ../admin.html#messages)
     --------------------------------------------------------------------- */
  const root = document.getElementById('admin');
  if (!root) return;
  const $ = (sel) => document.querySelector(sel);
  const views = Array.from(root.querySelectorAll('[data-view]'));
  const panel = $('#admin-panel');
  const loadingText = $('#mpa-loading');
  const headEmail = $('#mpa-email');
  const signOutBtn = $('#mpa-signout');
  const liveNote = $('#mpa-note');

  function show(name) {
    views.forEach((v) => { v.hidden = v.dataset.view !== name; });
  }
  function showLoading(kind, text) {
    loadingText.textContent = text;
    loadingText.dataset.kind = kind || '';
    show('loading');
  }
  // The page's status line (role="status"): what the last action did.
  function tell(kind, text) {
    liveNote.textContent = text || '';
    liveNote.dataset.kind = kind || '';
  }

  const TABS = ['messages', 'feedback', 'access', 'admins'];
  const tabs = Array.from(root.querySelectorAll('[role="tab"]'));
  const tab = (name) => tabs.find((t) => t.dataset.tab === name) || null;
  const tabFromHash = () => tab(TABS.indexOf(location.hash.slice(1)) !== -1 ? location.hash.slice(1) : 'messages');
  const tabOn = (name) => tab(name).getAttribute('aria-selected') === 'true';

  // ARIA tabs: arrows / Home / End move; the selected tab is the Tab stop.
  function selectTab(t, focus) {
    const was = tabs.find((x) => x.getAttribute('aria-selected') === 'true');
    tabs.forEach((x) => {
      const on = x === t;
      x.setAttribute('aria-selected', String(on));
      x.tabIndex = on ? 0 : -1;
      document.getElementById(x.getAttribute('aria-controls')).hidden = !on;
    });
    if (focus) t.focus();
    if (was !== t) tell('', '');
    if (history.replaceState) history.replaceState(null, '', '#' + t.dataset.tab);
    if (t.dataset.tab === 'messages') chat.reveal();
    if (t.dataset.tab === 'feedback') loadFeedback();
    if (t.dataset.tab === 'access') loadPeople();
    if (t.dataset.tab === 'admins') loadAdmins();
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => selectTab(t, false));
    t.addEventListener('keydown', (e) => {
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1 + tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
      if (to == null) return;
      e.preventDefault();
      selectTab(tabs[to % tabs.length], true);
    });
  });
  // A typed or followed #tab address while the panel is open.
  window.addEventListener('hashchange', () => {
    if (panel.hidden) return;
    const t = tabFromHash();
    if (t.getAttribute('aria-selected') !== 'true') selectTab(t, false);
  });

  let session = null;
  let gen = 0;                                     // bumps on every sign-in / sign-out
  let me = null;                                   // { id, email (lower case), owner }

  /* ---------------------------------------------------------------------
     5. Messages: conversation list (mp_admin_clients rows with a message,
        newest first; an opened one stays on top of its filter) + the pane.
        One realtime channel keeps it live; RLS sends an admin only the
        'ads' / 'ecommerce' rows, and rows of other services are ignored.
     --------------------------------------------------------------------- */
  const convList   = $('#conv-list');
  const convEmpty  = $('#conv-empty');
  const convFilter = $('#conv-filter');
  const convCount  = $('#conv-count');
  const pane       = $('#admin-chat-pane');
  const paneTitle  = $('#admin-chat-title');
  const paneSub    = $('#admin-chat-sub');
  const tabBadge   = $('#admin-unread');
  let clients = [];                                // mp_admin_clients() rows
  let clientsReady = false;                        // the first list has arrived (names for Feedback)
  let openId = null;                               // conversation in the pane
  let channel = null;
  let refreshTimer = null;
  const clientOf = (id) => clients.find((c) => c.user_id === id) || null;
  const nameOf = (c) => (c && (c.full_name || c.email)) || 'Unknown account';

  const chat = createChat($('#admin-chat-body'), {
    me: () => (me ? me.id : null),
    otherName: () => nameOf(clientOf(openId)),
    serviceFor: () => { const c = clientOf(openId); return c ? c.last_service : null; },
    isActive: () => !panel.hidden && tabOn('messages'),
    onRead: () => refreshSoon(),
    emptyText: 'No Advertising or E-commerce messages in this conversation.',
    pickText: 'Choose a conversation to read and reply.',
  });

  function paintConversations() {
    const last = (c) => (c.last_message_at ? stamp(c.last_message_at) : Number.MAX_SAFE_INTEGER);
    const pick = convFilter.value;
    const fits = (c) => pick === 'all' || c.user_id === openId || (c.services || []).indexOf(pick) !== -1;
    const withChat = clients.filter((c) => c.last_message_at);
    const list = clients.filter((c) => (c.last_message_at || c.user_id === openId) && fits(c))
      .sort((a, b) => last(b) - last(a));
    const keep = convList.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
    convList.replaceChildren();
    list.forEach((c) => {
      const li = el('li');
      const b = el('button', 'conv');
      b.type = 'button';
      b.dataset.chat = c.user_id;
      b.dataset.focusKey = 'conv:' + c.user_id;
      if (c.user_id === openId) b.setAttribute('aria-current', 'true');
      // Two lines: name, unread, time / e-mail and the services they wrote from.
      const top = el('span', 'conv__top');
      top.appendChild(el('span', 'conv__name', nameOf(c)));
      const unread = Number(c.unread) || 0;
      if (unread) {
        const badge = el('span', 'chat-badge');
        paintBadge(badge, unread);
        top.appendChild(badge);
      }
      top.appendChild(el('span', 'conv__time', c.last_message_at ? whenShort(c.last_message_at) : ''));
      b.appendChild(top);
      const meta = el('span', 'conv__meta');
      if (c.full_name && c.email) meta.appendChild(el('span', 'conv__email', c.email));
      (c.services || []).forEach((s) => meta.appendChild(serviceTag(s)));
      if (meta.childNodes.length) b.appendChild(meta);
      li.appendChild(b);
      convList.appendChild(li);
    });
    convEmpty.hidden = list.length > 0;
    convEmpty.textContent = pick !== 'all' && withChat.length
      ? 'No conversation from ' + serviceName(pick) + ' yet.'
      : 'No messages from Advertising or E-commerce yet.';
    const unreadAll = withChat.reduce((acc, c) => acc + (Number(c.unread) || 0), 0);
    convCount.textContent = withChat.length
      ? (pick === 'all' ? withChat.length + (withChat.length === 1 ? ' conversation' : ' conversations') : 'Showing ' + list.length + ' of ' + withChat.length)
        + (unreadAll ? ' · ' + unreadAll + ' unread' : '')
      : '';
    if (keep) {
      const f = convList.querySelector('[data-focus-key="' + keep + '"]');
      if (f) f.focus();
    }
  }
  convFilter.addEventListener('change', paintConversations);

  function paintPane() {
    const c = clientOf(openId);
    paneTitle.textContent = openId ? nameOf(c) : 'Choose a conversation';
    paneSub.replaceChildren();
    if (c && c.full_name && c.email) paneSub.appendChild(document.createTextNode(c.email + ' '));
    if (c && c.last_service) {
      paneSub.appendChild(document.createTextNode('Replies go to '));
      paneSub.appendChild(serviceTag(c.last_service));
    }
    paneSub.hidden = !paneSub.childNodes.length;
  }

  function openConversation(id) {
    if (id !== openId) {
      openId = id;
      chat.open(id);
    }
    paintPane();
    paintConversations();
    if (window.matchMedia('(max-width: 767px)').matches) {
      // Stacked on phones: bring the chat into view under the list.
      pane.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' });
    }
  }
  convList.addEventListener('click', (e) => {
    const b = e.target.closest('[data-chat]');
    if (b) openConversation(b.dataset.chat);
  });

  // ---- data: people + unread total (also after every realtime event)
  async function loadClients() {
    const g = gen;
    const [list, total] = await Promise.all([
      call(sb.rpc('mp_admin_clients')),
      call(sb.rpc('mp_admin_unread')),
    ]);
    if (g !== gen) return;                         // signed out / switched meanwhile
    if (list.error) {
      if (notAllowed(list.error)) { showDenied(); return; }   // no longer an admin
      if (!clientsReady) {
        convEmpty.hidden = false;
        convEmpty.textContent = 'Could not load the conversations. Please reload the page.';
      }
      return;
    }
    clients = Array.isArray(list.data) ? list.data : [];
    paintConversations();
    paintPane();
    const sum = clients.reduce((acc, c) => acc + (Number(c.unread) || 0), 0);
    paintBadge(tabBadge, total.error ? sum : Number(total.data) || 0);
    // The feedback list may have arrived first: give it the names once.
    if (!clientsReady) { clientsReady = true; if (fbRows) paintFeedback(); }
  }
  function refreshSoon() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(loadClients, 500);
  }

  // ---- live: one channel for new and changed messages
  function onRow(p) {
    const r = p && p.new;
    if (!r || !inScope(r.service)) return;
    chat.apply(r);
    refreshSoon();
  }
  function listen() {
    stopListening();
    channel = sb.channel('mp-admin-chat')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, onRow)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_messages' }, onRow)
      .subscribe();
  }
  function stopListening() {
    if (channel) { sb.removeChannel(channel); channel = null; }
  }

  /* ---------------------------------------------------------------------
     6. Feedback (as career.js, the 'ads' / 'ecommerce' requests only): a
        board New / Processing / Finished. A card is dragged to another
        column, or its status chosen and saved; ✓ = Done; the bin deletes
        (after a confirm). Reply opens the box for the answer the person sees
        under their request (admin_note). Names come from mp_admin_clients.
        Edits not saved yet are kept in fbDraft, so a reload never eats a
        reply. Not live: it reloads when its tab opens and when the page is
        back on screen.
     --------------------------------------------------------------------- */
  const FB_KINDS = [['feedback', 'Feedback'], ['feature', 'Feature request'], ['problem', 'Problem with the platform']];
  const FB_STATUS = [['new', 'New'], ['reviewed', 'Reviewed'], ['planned', 'Planned'], ['done', 'Done'], ['wont_do', "Won't do"]];
  const FB_KIND_TEXT = FB_KINDS.reduce((o, [k, v]) => { o[k] = v; return o; }, {});
  const fbKinds = (list) => (list || []).map((k) => FB_KIND_TEXT[k] || k).join(', ');
  const FB_COLS = [
    { key: 'new',        title: 'New',        statuses: ['new'],                 drop: 'new' },
    { key: 'processing', title: 'Processing', statuses: ['reviewed', 'planned'], drop: 'reviewed' },
    { key: 'finished',   title: 'Finished',   statuses: ['done', 'wont_do'],     drop: 'done' },
  ];
  const colOf = (status) => (FB_COLS.find((c) => c.statuses.includes(status)) || FB_COLS[0]).key;
  const fbBox   = $('#fb-list');
  const fbSvc   = $('#fb-service');
  const fbCount = $('#fb-count');
  const fbBadge = $('#admin-fb-new');
  let fbRows = null;                               // null = not loaded
  let fbSig = '';                                  // what is painted, to skip needless repaints
  const fbDraft = new Map();                       // id -> { status, note } edited, not saved
  const fbOpen = new Set();                        // ids whose reply box is open (survives repaints)
  const fbSigOf = (list) => list.map((f) => f.id + ':' + f.status + ':' + (f.updated_at || '')).join(',');
  const paintFbBadge = () => paintBadge(fbBadge, fbRows ? fbRows.filter((f) => f.status === 'new').length : 0, 'new');
  // Constant icon markup (no user text in it).
  const FB_ICON = {
    bin: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };
  function fbIconBtn(cls, title, label, svg) {
    const b = el('button', 'fb-icon-btn ' + cls);
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', label);
    b.innerHTML = svg;
    return b;
  }

  async function loadFeedback() {
    const g = gen;
    if (!me) return;
    const { data, error } = await call(sb.from('feedback')
      .select('id, ticket_no, user_id, kinds, message, status, admin_note, created_at, updated_at, service, attachments')
      .in('service', SERVICES)
      .order('created_at', { ascending: false }).limit(500));
    if (g !== gen) return;
    if (error) {
      if (fbRows) return;                          // keep what is on screen
      fbBox.replaceChildren(el('p', 'account__hint', isMissing(error)
        ? 'Feedback is not set up on the server yet.'
        : 'Could not load the feedback. Please reload the page.'));
      fbCount.textContent = '';
      return;
    }
    fbRows = (data || []).filter((f) => inScope(f.service));
    const sig = fbSigOf(fbRows);
    if (sig !== fbSig) { fbSig = sig; paintFeedback(); }
    paintFbBadge();
  }

  function fbItem(f) {
    const c = clientOf(f.user_id);
    const d = fbDraft.get(f.id);
    const li = el('li', 'fb-admin__item');
    li.dataset.status = f.status;
    li.dataset.id = String(f.id);
    li.draggable = true;                           // see the drag handlers below
    const info = el('div', 'fb-admin__info');
    const whoP = el('p', 'fb-admin__who');
    if (f.ticket_no) whoP.appendChild(el('span', 'fb-admin__ticket', '#' + f.ticket_no));
    whoP.appendChild(el('span', 'admin-client', c ? nameOf(c) : clientsReady ? 'Unknown account' : '…'));
    if (c && c.full_name && c.email) whoP.appendChild(el('span', 'fb-admin__email', c.email));
    info.appendChild(whoP);
    const meta = el('p', 'fb-admin__meta');
    const time = el('time', null, fmtDateTime(f.created_at));
    time.dateTime = f.created_at;
    meta.append(time, document.createTextNode(' · ' + fbKinds(f.kinds)));
    if (f.service) meta.append(document.createTextNode(' '), serviceTag(f.service));
    info.appendChild(meta);
    info.appendChild(el('p', 'fb-admin__text', f.message));
    const files = filesOf(f);
    if (files.length) info.appendChild(filesBlock(files));

    const form = el('form', 'fb-admin__edit');
    form.noValidate = true;
    form.dataset.fb = String(f.id);
    const sl = el('label', 'fb-admin__label', 'Status');
    sl.htmlFor = 'fb-st-' + f.id;
    const sel = el('select', 't-filter__select fb-admin__select');
    sel.id = sl.htmlFor;
    sel.dataset.focusKey = 'st:' + f.id;
    FB_STATUS.forEach(([v, t]) => { const o = el('option', null, t); o.value = v; sel.appendChild(o); });
    sel.value = d ? d.status : f.status;
    const nl = el('label', 'fb-admin__label', 'Reply ');
    nl.htmlFor = 'fb-note-' + f.id;
    nl.appendChild(el('small', null, '(shown under their request)'));
    const ta = el('textarea', 'auth-modal__input fb-admin__note');
    ta.id = nl.htmlFor;
    ta.rows = 2;
    ta.maxLength = 1000;                           // feedback.admin_note limit
    ta.dataset.focusKey = 'note:' + f.id;
    ta.value = d ? d.note : (f.admin_note || '');
    // Status, Save and Reply on one row with Done (✓) and Delete (bin) at its end;
    // the reply box opens under it.
    const who = c ? nameOf(c) : 'this account';
    const tk = f.ticket_no ? '#' + f.ticket_no + ' ' : '';
    const row = el('div', 'fb-admin__row');
    const save = el('button', 'btn btn-primary btn-sm', 'Save');
    save.type = 'submit';
    save.dataset.focusKey = 'save:' + f.id;
    save.setAttribute('aria-label', 'Save status and reply for the request ' + tk + 'from ' + who);
    const reply = el('button', 'btn btn-sm fb-admin__reply-btn', 'Reply');
    reply.type = 'button';
    reply.dataset.fbReply = String(f.id);
    reply.dataset.focusKey = 'reply:' + f.id;
    const box = el('div', 'fb-admin__reply');
    box.id = 'fb-reply-' + f.id;
    const open = fbOpen.has(f.id) || !!(d && d.note !== (f.admin_note || ''));
    box.hidden = !open;
    reply.setAttribute('aria-expanded', String(open));
    reply.setAttribute('aria-controls', box.id);
    const icons = el('span', 'fb-admin__icons');
    const done = fbIconBtn('fb-icon-btn--done', 'Done', 'Mark the request ' + tk + 'from ' + who + ' as done', FB_ICON.check);
    done.dataset.fbDone = String(f.id);
    done.dataset.focusKey = 'done:' + f.id;
    if (f.status === 'done') done.hidden = true;   // already in Finished as Done
    const del = fbIconBtn('fb-icon-btn--delete', 'Delete', 'Delete the request ' + tk + 'from ' + who, FB_ICON.bin);
    del.dataset.fbDelete = String(f.id);
    del.dataset.focusKey = 'del:' + f.id;
    icons.append(done, del);
    row.append(sel, save, reply, icons);
    box.append(nl, ta);
    const st = el('p', 'account-form__status');
    st.setAttribute('role', 'status');
    st.hidden = true;
    form.append(sl, row, box, st);
    li.append(info, form);
    return li;
  }

  // Rebuilt on load (when something changed), on the filter, and once when
  // the names arrive; keyboard focus survives the rebuild.
  function paintFeedback() {
    if (!fbRows) return;
    const svc = fbSvc.value;
    const shown = fbRows.filter((f) => svc === 'all' || f.service === svc);
    const keep = fbBox.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
    if (fbRows.length) {
      // Three columns, newest first in each; an empty column still takes drops.
      const board = el('div', 'fb-board');
      FB_COLS.forEach((col) => {
        const cards = shown.filter((f) => colOf(f.status) === col.key);
        const sec = el('section', 'fb-col');
        sec.dataset.col = col.key;
        const h = el('h3', 'fb-col__h', col.title + ' ');
        h.appendChild(el('span', 'fb-col__count', String(cards.length)));
        const list = el('ol', 'fb-admin fb-col__list');
        list.setAttribute('aria-label', col.title + ' requests');
        cards.forEach((f) => list.appendChild(fbItem(f)));
        if (!cards.length) list.appendChild(el('li', 'fb-col__empty', 'No requests here.'));
        sec.append(h, list);
        board.appendChild(sec);
      });
      fbBox.replaceChildren(board);
      fillThumbs(board);
    } else {
      fbBox.replaceChildren(el('p', 'account__hint', 'No feedback from Advertising or E-commerce yet.'));
    }
    fbCount.textContent = svc === 'all'
      ? fbRows.length + (fbRows.length === 1 ? ' request' : ' requests')
      : 'Showing ' + shown.length + ' of ' + fbRows.length;
    if (keep) {
      const f = fbBox.querySelector('[data-focus-key="' + keep + '"]');
      if (f) f.focus();
    }
  }
  fbSvc.addEventListener('change', paintFeedback);

  const keepDraft = (e) => {
    const f = e.target.closest('form[data-fb]');
    if (f) fbDraft.set(Number(f.dataset.fb), { status: f.querySelector('select').value, note: f.querySelector('textarea').value });
  };
  fbBox.addEventListener('input', keepDraft);
  fbBox.addEventListener('change', keepDraft);

  // Save: status + reply of one request. .select() returns the changed row:
  // an empty answer means nothing was saved.
  fbBox.addEventListener('submit', async (e) => {
    const f = e.target.closest('form[data-fb]');
    if (!f) return;
    e.preventDefault();
    const id = Number(f.dataset.fb);
    const btn = f.querySelector('button[type="submit"]');
    const st = f.querySelector('.account-form__status');
    if (btn.getAttribute('aria-disabled') === 'true') return;
    const status = f.querySelector('select').value;
    const text = f.querySelector('textarea').value.trim();
    btn.setAttribute('aria-disabled', 'true');
    note(st, 'busy', 'Saving…');
    const { data, error } = await call(sb.from('feedback')
      .update({ status, admin_note: text || null }).eq('id', id)
      .select('id, status, admin_note, updated_at'));
    btn.removeAttribute('aria-disabled');
    if (error || !data || !data.length) { note(st, 'error', 'Could not save. Please try again.'); return; }
    // Same column: the card stays (with "Saved."). Another column: the board
    // is repainted at once, so the card moves there.
    const row = fbRows && fbRows.find((x) => x.id === id);
    const before = row ? colOf(row.status) : null;
    if (row) Object.assign(row, data[0]);
    fbDraft.delete(id);
    f.closest('.fb-admin__item').dataset.status = status;
    note(st, 'ok', 'Saved.');
    if (before && before !== colOf(status)) {
      fbSig = fbSigOf(fbRows);
      paintFeedback();
      tell('ok', 'Request ' + (row && row.ticket_no ? '#' + row.ticket_no + ' ' : '') + 'saved and moved to ' + FB_COLS.find((c) => c.key === colOf(status)).title + '.');
    }
    paintFbBadge();
  });

  // Shared by a drop and the Done button: saves the given fields of one
  // request and repaints the board so the card lands in its column.
  async function fbMove(id, fields, st) {
    if (st) note(st, 'busy', 'Saving…');
    const { data, error } = await call(sb.from('feedback')
      .update(fields).eq('id', id)
      .select('id, status, admin_note, updated_at'));
    if (error || !data || !data.length) {
      if (st) note(st, 'error', 'Could not save. Please try again.');
      else tell('error', 'Could not move the request. Please try again.');
      return;
    }
    const row = fbRows && fbRows.find((x) => x.id === id);
    if (row) Object.assign(row, data[0]);
    const d = fbDraft.get(id);
    if (d && 'admin_note' in fields) fbDraft.delete(id);
    else if (d) d.status = data[0].status;
    fbSig = fbSigOf(fbRows);
    paintFeedback();
    paintFbBadge();
    tell('ok', 'Request ' + (row && row.ticket_no ? '#' + row.ticket_no + ' ' : '') + 'moved to '
      + FB_COLS.find((c) => c.key === colOf(data[0].status)).title + '.');
  }

  // Reply: opens / closes the reply box. Done (✓): status Done plus whatever
  // is in the reply box, in one save. Delete (bin): after a confirm.
  fbBox.addEventListener('click', async (e) => {
    const rb = e.target.closest('button[data-fb-reply]');
    if (rb) {
      const id = Number(rb.dataset.fbReply);
      const box = document.getElementById(rb.getAttribute('aria-controls'));
      const open = box.hidden;
      box.hidden = !open;
      rb.setAttribute('aria-expanded', String(open));
      if (open) { fbOpen.add(id); box.querySelector('textarea').focus(); } else fbOpen.delete(id);
      return;
    }
    const doneBtn = e.target.closest('button[data-fb-done]');
    if (doneBtn) {
      if (doneBtn.getAttribute('aria-disabled') === 'true') return;
      const form = doneBtn.closest('form');
      doneBtn.setAttribute('aria-disabled', 'true');
      fbMove(Number(doneBtn.dataset.fbDone),
        { status: 'done', admin_note: form.querySelector('textarea').value.trim() || null },
        form.querySelector('.account-form__status'))
        .finally(() => doneBtn.removeAttribute('aria-disabled'));
      return;
    }
    const delBtn = e.target.closest('button[data-fb-delete]');
    if (!delBtn || delBtn.getAttribute('aria-disabled') === 'true') return;
    const id = Number(delBtn.dataset.fbDelete);
    const row = fbRows && fbRows.find((x) => x.id === id);
    const tk = row && row.ticket_no ? '#' + row.ticket_no + ' ' : '';
    if (!window.confirm('Delete request ' + tk + 'for everyone, including the person who sent it? This cannot be undone.')) return;
    const st = delBtn.closest('form').querySelector('.account-form__status');
    delBtn.setAttribute('aria-disabled', 'true');
    note(st, 'busy', 'Deleting…');
    const { data, error } = await call(sb.from('feedback').delete().eq('id', id).select('id'));
    delBtn.removeAttribute('aria-disabled');
    if (error || !data || !data.length) { note(st, 'error', 'Could not delete. Please try again.'); return; }
    fbRows = fbRows.filter((x) => x.id !== id);
    fbDraft.delete(id);
    fbOpen.delete(id);
    fbSig = fbSigOf(fbRows);
    paintFeedback();
    paintFbBadge();
    tell('ok', 'Request ' + tk + 'deleted.');
  });

  // Drag and drop between the columns. A drag never starts from a field or
  // a button, so typing, selecting text and clicking keep working.
  let dragId = null;
  const clearOver = () => fbBox.querySelectorAll('.fb-col.is-over').forEach((c) => c.classList.remove('is-over'));
  fbBox.addEventListener('pointerdown', (e) => {
    const li = e.target.closest('.fb-admin__item');
    if (li) li.draggable = !e.target.closest('textarea, select, input, button, a');
  });
  fbBox.addEventListener('dragstart', (e) => {
    const li = e.target.closest && e.target.closest('.fb-admin__item');
    if (!li) return;
    dragId = Number(li.dataset.id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(dragId));
    li.classList.add('is-dragging');
  });
  fbBox.addEventListener('dragend', (e) => {
    const li = e.target.closest && e.target.closest('.fb-admin__item');
    if (li) li.classList.remove('is-dragging');
    clearOver();
    dragId = null;
  });
  fbBox.addEventListener('dragover', (e) => {
    const col = e.target.closest('.fb-col');
    if (!col || dragId === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (!col.classList.contains('is-over')) { clearOver(); col.classList.add('is-over'); }
  });
  fbBox.addEventListener('dragleave', (e) => {
    const col = e.target.closest('.fb-col');
    if (col && !col.contains(e.relatedTarget)) col.classList.remove('is-over');
  });
  fbBox.addEventListener('drop', (e) => {
    const col = e.target.closest('.fb-col');
    if (!col || dragId === null) return;
    e.preventDefault();
    clearOver();
    const id = dragId;
    dragId = null;
    const row = fbRows && fbRows.find((x) => x.id === id);
    const def = FB_COLS.find((c) => c.key === col.dataset.col);
    if (!row || !def || def.statuses.includes(row.status)) return;   // same column: nothing to save
    fbMove(id, { status: def.drop }, null);
  });

  /* ---------------------------------------------------------------------
     7. Access — who may use the Advertising tool (0050: ads_admin_people,
        ads_admin_give_access, ads_admin_revoke_access). Grouped Waiting /
        Active / Revoked; "Show everyone with an account" adds the accounts
        that never opened the tool. Give access: waiting, revoked and those;
        Revoke: active (after a confirm; their workspace and data stay).
     --------------------------------------------------------------------- */
  const accBox    = $('#acc-list');
  const accSearch = $('#acc-search');
  const accAll    = $('#acc-all');
  const accCount  = $('#acc-count');
  const accBadge  = $('#admin-acc-wait');
  let people = null;                               // null = not loaded
  const ACC_GROUPS = [
    { key: 'waiting', title: 'Waiting', none: 'Nobody is waiting.' },
    { key: 'active',  title: 'Active',  none: 'Nobody has access yet.' },
    { key: 'revoked', title: 'Revoked', none: 'Nobody.' },
    { key: 'none',    title: 'Accounts that never opened Advertising', none: 'Nobody.' },
  ];
  // How they came to the tool (ads_access.via).
  const VIA = { request: 'asked for access', invite: 'invited', team: 'team member', admin: 'added by an admin' };
  const PLAN_NAMES = { free: 'Free', tier1: 'Tier 1', tier2: 'Tier 2', tier3: 'Tier 3' };

  async function loadPeople() {
    const g = gen;
    if (!me) return;
    const all = accAll.checked;
    const { data, error } = await call(sb.rpc('ads_admin_people', { p_all: all }));
    if (g !== gen || all !== accAll.checked) return;   // switched meanwhile: the newer answer paints
    if (error) {
      if (people) return;                          // keep what is on screen
      accBox.replaceChildren(el('p', 'account__hint', isMissing(error)
        ? 'Advertising access is not set up on the server yet.'
        : notAllowed(error) ? 'This account may not change Advertising access.'
        : 'Could not load the list. Please reload the page.'));
      accCount.textContent = '';
      return;
    }
    people = Array.isArray(data) ? data : [];
    paintPeople();
  }

  function personRow(p) {
    const li = el('li', 'mpa-person');
    const info = el('div', 'mpa-person__info');
    const top = el('p', 'mpa-person__email', p.email || 'No email');
    if (me && p.user_id === me.id) top.appendChild(el('span', 'mpa-role', 'You'));
    info.appendChild(top);
    const bits = [];
    if (p.workspace) {
      bits.push('workspace ' + p.workspace + (p.plan ? ' (' + (PLAN_NAMES[p.plan] || p.plan) + ')' : ''));
      if (p.companies != null) bits.push(p.companies + (Number(p.companies) === 1 ? ' company' : ' companies'));
    }
    if (p.status === 'waiting' && p.first_seen) bits.push('waiting since ' + fmtDate(p.first_seen));
    if (p.status === 'revoked' && p.decided_at) bits.push('revoked ' + fmtDate(p.decided_at));
    if (p.last_seen) bits.push('last seen ' + fmtDateTime(p.last_seen));
    else if (p.last_sign_in) bits.push('last login ' + fmtDateTime(p.last_sign_in));
    if (p.status === 'none' && p.signed_up) bits.push('signed up ' + fmtDate(p.signed_up));
    if (p.via) bits.push(VIA[p.via] || p.via);
    const line = bits.join(' · ');
    if (line) info.appendChild(el('p', 'mpa-person__meta', line.charAt(0).toUpperCase() + line.slice(1)));
    li.appendChild(info);
    if (p.status === 'active' && me && p.user_id === me.id) return li;   // nobody revokes themself (not_yourself)
    const email = p.email || 'this person';
    const b = el('button');
    b.type = 'button';
    b.dataset.focusKey = 'acc:' + p.user_id;
    if (p.status === 'active') {
      b.className = 'btn btn-sm account__quiet account__delete';
      b.textContent = 'Revoke';
      b.dataset.revoke = p.user_id;
      b.setAttribute('aria-label', 'Revoke Advertising access for ' + email);
    } else {
      b.className = 'btn btn-primary btn-sm';
      b.textContent = 'Give access';
      b.dataset.give = p.user_id;
      b.setAttribute('aria-label', 'Give Advertising access to ' + email);
    }
    li.appendChild(b);
    return li;
  }

  function paintPeople() {
    if (!people) return;
    const q = accSearch.value.trim().toLowerCase();
    const hit = (p) => !q || [p.email, p.workspace].some((v) => v && String(v).toLowerCase().indexOf(q) !== -1);
    const shown = people.filter(hit);
    const keep = accBox.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
    const frag = document.createDocumentFragment();
    ACC_GROUPS.forEach((gr) => {
      if (gr.key === 'none' && !accAll.checked) return;
      const list = shown.filter((p) => (p.status || 'none') === gr.key);
      const sec = el('section', 'mpa-group');
      const h = el('h3', 'fb-col__h', gr.title + ' ');
      h.appendChild(el('span', 'fb-col__count', String(list.length)));
      sec.appendChild(h);
      if (list.length) {
        const ul = el('ul', 'mpa-people');
        list.forEach((p) => ul.appendChild(personRow(p)));
        sec.appendChild(ul);
      } else {
        sec.appendChild(el('p', 'account__hint', q ? 'Nobody here matches the search.' : gr.none));
      }
      frag.appendChild(sec);
    });
    accBox.replaceChildren(frag);
    accCount.textContent = q
      ? 'Showing ' + shown.length + ' of ' + people.length
      : people.length + (people.length === 1 ? ' person' : ' people');
    paintBadge(accBadge, people.filter((p) => p.status === 'waiting').length, 'waiting');
    if (keep) {
      const f = accBox.querySelector('[data-focus-key="' + keep + '"]');
      if (f) f.focus();
    }
  }
  accSearch.addEventListener('input', paintPeople);
  accAll.addEventListener('change', () => { tell('', ''); loadPeople(); });

  function accessError(error, email) {
    const m = String((error && error.message) || '');
    if (/not_yourself/.test(m)) return 'You cannot revoke your own access.';
    if (/owner_protected/.test(m)) return 'The owner\'s access cannot be revoked.';
    if (/unknown_person/.test(m)) return email + ' has no confirmed account (or it was deleted).';
    if (notAllowed(error)) return 'Not allowed: this account may not change Advertising access.';
    return 'That did not work for ' + email + '. Please try again.';
  }

  accBox.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-give], button[data-revoke]');
    if (!b || b.getAttribute('aria-disabled') === 'true') return;
    const give = !!b.dataset.give;
    const id = give ? b.dataset.give : b.dataset.revoke;
    const p = people && people.find((x) => x.user_id === id);
    const email = (p && p.email) || 'this person';
    if (!give && !window.confirm('Revoke Advertising access for ' + email + '? Their workspace and data stay; Give access brings them back.')) return;
    const g = gen;
    b.setAttribute('aria-disabled', 'true');
    tell('busy', give ? 'Giving access to ' + email + '…' : 'Revoking access for ' + email + '…');
    const { data, error } = await call(sb.rpc(give ? 'ads_admin_give_access' : 'ads_admin_revoke_access', { p_user: id }));
    if (g !== gen) return;
    b.removeAttribute('aria-disabled');
    if (error) { tell('error', accessError(error, email)); return; }
    if (data && data.user_id && people) {
      const i = people.findIndex((x) => x.user_id === data.user_id);
      if (i !== -1) people[i] = data;
      else people.push(data);
    }
    paintPeople();                                 // the person's new button keeps the focus
    tell('ok', give ? 'Access given to ' + email + '.' : 'Access revoked for ' + email + '.');
  });

  /* ---------------------------------------------------------------------
     8. Admins — Marketplenum's own list (mp_admin_list). Only the owner
        adds (mp_admin_add) or removes (mp_admin_remove, after a confirm;
        never the owner row); everyone else sees the list only.
     --------------------------------------------------------------------- */
  const adminsBox  = $('#admins-list');
  const adminsH    = $('#admins-h');
  const ownerOnly  = $('#admins-owner-only');
  const addForm    = $('#admin-add');
  const addInput   = $('#admin-add-email');
  const addBtn     = $('#admin-add-btn');
  const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;   // same check as mp_admin_add
  let admins = null;

  async function loadAdmins() {
    const g = gen;
    if (!me) return;
    const { data, error } = await call(sb.rpc('mp_admin_list'));
    if (g !== gen) return;
    if (error) {
      if (notAllowed(error)) { showDenied(); return; }
      if (!admins) adminsBox.replaceChildren(el('p', 'account__hint', 'Could not load the admin list. Please reload the page.'));
      return;
    }
    admins = Array.isArray(data) ? data : [];
    paintAdmins();
  }

  function paintAdmins() {
    const keep = adminsBox.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
    const ul = el('ul', 'mpa-people');
    ul.setAttribute('aria-labelledby', 'admins-h');
    admins.forEach((a) => {
      const li = el('li', 'mpa-person');
      const info = el('div', 'mpa-person__info');
      const top = el('p', 'mpa-person__email', a.email);
      const role = el('span', 'mpa-role', a.role === 'owner' ? 'Owner' : 'Admin');
      role.dataset.role = a.role;
      top.appendChild(role);
      if (me && a.email === me.email) top.appendChild(el('span', 'mpa-role', 'You'));
      info.appendChild(top);
      const bits = ['Added ' + fmtDate(a.added_at) + (a.added_by ? ' by ' + a.added_by : '')];
      if (!a.has_account) bits.push('no account with this email yet');
      info.appendChild(el('p', 'mpa-person__meta', bits.join(' · ')));
      li.appendChild(info);
      if (me && me.owner && a.role !== 'owner') {
        const b = el('button', 'btn btn-sm account__quiet account__delete', 'Remove');
        b.type = 'button';
        b.dataset.remove = a.email;
        b.dataset.focusKey = 'rm:' + a.email;
        b.setAttribute('aria-label', 'Remove ' + a.email + ' as an admin');
        li.appendChild(b);
      }
      ul.appendChild(li);
    });
    if (!admins.length) adminsBox.replaceChildren(el('p', 'account__hint', 'No admins yet.'));
    else adminsBox.replaceChildren(ul);
    const owner = !!(me && me.owner);
    ownerOnly.hidden = owner;
    addForm.hidden = !owner;
    if (keep) {
      const f = adminsBox.querySelector('[data-focus-key="' + keep + '"]');
      if (f) f.focus();
    }
  }

  function adminError(error, email) {
    const m = String((error && error.message) || '');
    if (/owner_only/.test(m)) return 'Only the owner adds or removes admins.';
    if (/owner_protected/.test(m)) return 'The owner cannot be removed.';
    if (/unknown_admin/.test(m)) return email + ' is not on the admin list.';
    if (/bad_email/.test(m)) return 'Enter a valid email address.';
    return 'That did not work. Please try again.';
  }

  adminsBox.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-remove]');
    if (!b || !me || b.getAttribute('aria-disabled') === 'true') return;
    const email = b.dataset.remove;
    if (!window.confirm('Remove ' + email + ' as a Marketplenum admin? They lose this page at once.')) return;
    const g = gen;
    b.setAttribute('aria-disabled', 'true');
    tell('busy', 'Removing ' + email + '…');
    const { error } = await call(sb.rpc('mp_admin_remove', { p_email: email }));
    if (g !== gen) return;
    b.removeAttribute('aria-disabled');
    if (error) { tell('error', adminError(error, email)); return; }
    tell('ok', email + ' is no longer an admin.');
    await loadAdmins();
    adminsH.focus();
  });

  addForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (addBtn.getAttribute('aria-disabled') === 'true') return;
    const email = addInput.value.trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 200) {
      tell('error', 'Enter a valid email address.');
      addInput.focus();
      return;
    }
    if (admins && admins.some((a) => a.email === email)) {
      tell('ok', email + ' is already an admin.');
      return;
    }
    const g = gen;
    addBtn.setAttribute('aria-disabled', 'true');
    tell('busy', 'Adding ' + email + '…');
    const { error } = await call(sb.rpc('mp_admin_add', { p_email: email }));
    if (g !== gen) return;
    addBtn.removeAttribute('aria-disabled');
    if (error) { tell('error', adminError(error, email)); addInput.focus(); return; }
    addInput.value = '';
    // No e-mail goes out: the owner sends the link.
    tell('ok', email + ' is now an admin. Send them the link ' + location.origin + '/admin.html — they log in with that email address.');
    loadAdmins();
  });

  /* ---------------------------------------------------------------------
     9. Who is looking: signed out / not a Marketplenum admin / admin;
        then the start (session from supabase-js, shared with the other
        pages of this site)
     --------------------------------------------------------------------- */
  function paintHeader(s) {
    headEmail.textContent = s ? s.user.email || '' : '';
    headEmail.hidden = !s;
    signOutBtn.hidden = !s;
  }

  function showDenied() {
    gen += 1;                                      // answers still on the way are dropped
    stopListening();
    clearTimeout(refreshTimer);
    me = null;
    show('denied');
  }

  async function enter(s) {
    session = s;
    const g = ++gen;
    stopListening();
    clearTimeout(refreshTimer);
    me = null;
    clients = [];
    clientsReady = false;
    openId = null;
    fbRows = null;
    fbSig = '';
    fbDraft.clear();
    fbOpen.clear();
    people = null;
    admins = null;
    paintBadge(tabBadge, 0);
    paintBadge(fbBadge, 0);
    paintBadge(accBadge, 0);
    chat.open(null);
    tell('', '');
    paintHeader(s);
    if (!s) { show('out'); return; }
    showLoading('', 'Checking your access…');
    const { data, error } = await call(sb.rpc('mp_admin_me'));
    if (g !== gen) return;
    if (error || !data) {
      showLoading('error', isMissing(error)
        ? 'The admin panel is not set up on the server yet. Please try again later.'
        : 'Could not check your access. Please reload the page.');
      return;
    }
    if (!data.admin) { show('denied'); return; }
    me = { id: s.user.id, email: String(data.email || s.user.email || '').toLowerCase(), owner: !!data.owner };
    convList.replaceChildren();
    convEmpty.hidden = false;
    convEmpty.textContent = 'Loading conversations…';
    convCount.textContent = '';
    paintPane();
    fbBox.replaceChildren(el('p', 'account__hint', 'Loading…'));
    fbCount.textContent = '';
    accBox.replaceChildren(el('p', 'account__hint', 'Loading…'));
    accCount.textContent = '';
    adminsBox.replaceChildren(el('p', 'account__hint', 'Loading…'));
    ownerOnly.hidden = true;
    addForm.hidden = true;
    show('panel');
    const start = tabFromHash();
    selectTab(start, false);                       // the selected tab loads its own list
    loadClients();
    if (start.dataset.tab !== 'feedback') loadFeedback();   // for the "new" count on its tab
    if (start.dataset.tab !== 'access') loadPeople();       // for the "waiting" count on its tab
    listen();
  }

  // Log in: the Services page opens the login and, after it, brings the
  // visitor back here, to the same tab (core.js reads PENDING_KEY).
  $('#mpa-login').addEventListener('click', () => {
    try { sessionStorage.setItem(PENDING_KEY, '/admin.html' + location.hash); } catch (_e) { /* storage off: they land on Services */ }
  });

  signOutBtn.addEventListener('click', async () => {
    signOutBtn.disabled = true;
    await call(sb.auth.signOut());
    location.assign('./');
  });

  document.addEventListener('visibilitychange', () => {
    if (!me || panel.hidden || document.visibilityState !== 'visible') return;
    refreshSoon();
    chat.sync();
    chat.markReadSoon();
    loadFeedback();
    if (tabOn('access')) loadPeople();
  });

  function boot() {
    if (!sb) {
      showLoading('error', 'Sign-in could not load. Please reload the page.');
      return;
    }
    // Called once per signed-in user, and with null on sign-out (token
    // refreshes fire too, hence the user-id check). The auth callback only
    // queues the work: supabase-js must not be called from inside it.
    let current;                                   // undefined until the first answer
    const take = (s) => {
      const id = s && s.user ? s.user.id : null;
      if (id === current) { if (s) session = s; return; }
      current = id;
      enter(s || null);
    };
    sb.auth.onAuthStateChange((_event, s) => { setTimeout(() => take(s), 0); });
    sb.auth.getSession().then(({ data }) => take(data && data.session), () => take(null));
  }
  boot();
})();
