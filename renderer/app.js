'use strict';
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var api = window.api;
  var PRODUCT = ['AfreeBot', 'TurboBot'];
  var DAY = 86400000;
  var S = { pub: false, prod: 0, mode: 'duration', until: 0, units: 144, state: null, last: null, openAdmins: {}, ownFp: '' };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function call(name, arg) { return api.call(name, arg || {}); }
  var toastTimer = null;
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.classList.remove('hide'); clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.add('hide'); }, 3200); }
  function copy(text, what) { return call('copy', { text: text }).then(function () { toast((what || 'Texte') + ' copié'); }); }

  // ---- dates ----
  function todayDay() { var d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY); }
  function dayToStr(day) { return new Date(day * DAY).toISOString().slice(0, 10); }
  function strToDay(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY) : NaN; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDay(day) { var d = new Date(day * DAY); return pad2(d.getUTCDate()) + '/' + pad2(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear(); }
  function fmtUnits(u) { var m = u * 10; return pad2(Math.floor(m / 60) % 24) + ':' + pad2(m % 60); }
  function fmtEnd(day, units) { return units >= 144 ? fmtDay(day) : fmtDay(day) + ' à ' + fmtUnits(units); }
  function durText(d, h) { return d + ' j' + (h > 0 ? ' ' + h + ' h' : ''); }
  function soldText(d, h) { return h > 0 ? d + ' j + ' + h + ' h' : d + ' jours'; }
  function endOfMonth(ahead) { var n = new Date(); var l = new Date(n.getFullYear(), n.getMonth() + ahead + 1, 0); return Math.floor(Date.UTC(l.getFullYear(), l.getMonth(), l.getDate()) / DAY); }
  function endOfYear() { return Math.floor(Date.UTC(new Date().getFullYear(), 11, 31) / DAY); }

  // ---- onglets ----
  function showTab(name) {
    var bs = document.querySelectorAll('#tabs button');
    for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('on', bs[i].getAttribute('data-tab') === name);
    var ts = document.querySelectorAll('.tab');
    for (var j = 0; j < ts.length; j++) ts[j].classList.toggle('on', ts[j].id === 'tab-' + name);
    if (name === 'history') refreshHistory();
    if (name === 'team') syncCloud();
    if (name === 'key') refreshKey();
  }
  $('tabs').addEventListener('click', function (e) { var t = e.target.closest('button'); if (t) showTab(t.getAttribute('data-tab')); });

  // ---- formulaire ----
  function setChips(container, attr, val) {
    var cs = container.querySelectorAll('[' + attr + ']');
    for (var i = 0; i < cs.length; i++) cs[i].classList.toggle('on', cs[i].getAttribute(attr) === String(val));
  }
  function updateForm() {
    setChips($('typeRow'), 'data-type', S.pub ? 'pub' : 'perso');
    setChips($('prodRow'), 'data-prod', S.prod);
    setChips($('modeRow'), 'data-mode', S.pub ? 'until' : S.mode);
    $('persoBox').classList.toggle('hide', S.pub);
    $('pubInfo').classList.toggle('hide', !S.pub);
    $('modeRow').classList.toggle('hide', S.pub);
    var untilMode = S.pub || S.mode === 'until';
    $('durBox').classList.toggle('hide', untilMode);
    $('dateBox').classList.toggle('hide', !untilMode);
    var h = parseInt($('hours').value, 10);
    $('hourBox').classList.toggle('hide', !(untilMode || !(h > 0)));
    $('device').placeholder = S.prod === 1 ? 'ex. TB-A1B2-C3D4 (TurboBot > Licence)' : 'ex. A1B2-C3D4 (AfreeBot > Licence)';
    $('btnGen').textContent = S.pub ? 'Générer le jeton PUBLIC ' + PRODUCT[S.prod] : 'Générer le jeton ' + PRODUCT[S.prod];
    $('pubInfo').textContent = "JETON PUBLIC : il marche sur n'importe quel téléphone, sans code appareil, jusqu'à la date choisie (30 jours au maximum). Choisissez le produit : AfreeBot 1.10.17+ ou TurboBot 1.6.0+. Pour les essais clients ; pour une vente, utilisez un jeton personnel.";
    $('untilDate').value = dayToStr(S.until);
    var cs = $('hourChips').children, us = [144, 138, 120, 108];
    for (var i = 0; i < cs.length; i++) cs[i].classList.toggle('on', us[i] === S.units);
    $('hourHint').textContent = "Sans heure : le jeton marche jusqu'à minuit (AfreeBot 1.9.19+, TurboBot 1.6.0+). Avec une heure limite : AfreeBot 1.9.22+ ou TurboBot 1.6.0+.";
  }
  function buildChips() {
    var pr = $('presetRow'); var ds = [4, 7, 30, 90];
    ds.forEach(function (d) { var b = el('button', 'chip', d + ' jours'); b.addEventListener('click', function () { $('days').value = d; $('hours').value = 0; updateForm(); }); pr.appendChild(b); });
    var ph = $('presetHours');
    [2, 4, 12].forEach(function (h) { var b = el('button', 'chip', '0 j ' + h + ' h'); b.addEventListener('click', function () { $('days').value = 0; $('hours').value = h; updateForm(); }); ph.appendChild(b); });
    var qd = $('quickDates');
    [['Demain', 1], ['+3 j', 3], ['+7 j', 7], ['+15 j', 15], ['+30 j', 30]].forEach(function (x) { var b = el('button', 'chip', x[0]); b.addEventListener('click', function () { S.until = todayDay() + x[1]; updateForm(); }); qd.appendChild(b); });
    var extra = [['Fin du mois', endOfMonth(0)], ['Fin de l\'année', endOfYear()]];
    extra.forEach(function (x) { var b = el('button', 'chip', x[0]); b.setAttribute('data-private', '1'); b.addEventListener('click', function () { S.until = x[1]; updateForm(); }); qd.appendChild(b); });
    var hc = $('hourChips');
    [['Fin de journée', 144], ['23:00', 138], ['20:00', 120], ['18:00', 108]].forEach(function (x) { var b = el('button', 'chip', x[0]); b.addEventListener('click', function () { S.units = x[1]; $('hourTime').value = ''; updateForm(); }); hc.appendChild(b); });
  }
  $('typeRow').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var pub = b.getAttribute('data-type') === 'pub';
    if (pub !== S.pub) { S.pub = pub; if (pub) S.until = Math.min(S.until || 0, todayDay() + 30) || todayDay() + 7; if (pub && S.until < todayDay()) S.until = todayDay() + 7; }
    togglePrivateDates(); $('genErr').classList.add('hide'); updateForm();
  });
  function togglePrivateDates() { var xs = $('quickDates').querySelectorAll('[data-private]'); for (var i = 0; i < xs.length; i++) xs[i].classList.toggle('hide', S.pub); }
  $('prodRow').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { S.prod = +b.getAttribute('data-prod'); updateForm(); } });
  $('modeRow').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { S.mode = b.getAttribute('data-mode'); if (S.mode === 'until' && !S.until) S.until = todayDay() + 7; updateForm(); } });
  $('untilDate').addEventListener('change', function () { var d = strToDay($('untilDate').value); if (!isNaN(d)) { S.until = d; updateForm(); } });
  $('hours').addEventListener('input', updateForm);
  $('hourTime').addEventListener('change', function () {
    var m = /^(\d{1,2}):(\d{2})$/.exec($('hourTime').value || ''); if (!m) return;
    var mins = (+m[1]) * 60 + (+m[2]); var u = Math.ceil(mins / 10);
    S.units = u <= 0 ? 144 : Math.min(144, u); updateForm();
  });
  $('device').addEventListener('input', function () {
    var t = $('device').value.trim().toUpperCase().replace(/[\s-]/g, '');
    if (t.indexOf('TB') === 0 && S.prod !== 1) { S.prod = 1; updateForm(); }
  });

  function intVal(id) { var v = $(id).value.trim(); return /^\d+$/.test(v) ? parseInt(v, 10) : -1; }
  $('btnGen').addEventListener('click', function () {
    var err = $('genErr'); err.classList.add('hide');
    var untilMode = S.pub || S.mode === 'until';
    var a = { product: S.prod, pub: S.pub, mode: untilMode ? 'until' : 'duration', until: S.until, units: S.units, note: $('note').value, device: $('device').value };
    if (!untilMode) {
      a.days = intVal('days'); a.hours = intVal('hours');
      if (a.hours > 0) a.units = 144;      // avec des heures, la fin est calculee par la duree
    }
    if (S.pub && !window.confirm("Créer un jeton PUBLIC " + PRODUCT[S.prod] + " ?\n\nIl marche sur N'IMPORTE QUEL téléphone, sans code appareil, jusqu'au " + fmtEnd(S.until, S.units) + (S.units >= 144 ? ' inclus' : '') + ".\n\n• Quiconque le reçoit peut l'utiliser et le transmettre.\n• Il n'est pas compté dans les jetons vendus.\n\nPour un client qui paie, créez plutôt un jeton personnel.")) return;
    $('btnGen').disabled = true;
    call('generate', a).then(function (r) {
      $('btnGen').disabled = false;
      if (!r || !r.ok) {
        if (r && r.switchProduct != null) { S.prod = r.switchProduct; updateForm(); }
        err.textContent = (r && r.error) || 'Échec'; err.classList.remove('hide'); return;
      }
      S.last = r;
      $('resEmpty').classList.add('hide'); $('resBox').classList.remove('hide');
      $('resSummary').textContent = r.summary; $('resToken').value = r.token; $('resShare').value = r.share;
      copy(r.token, 'Jeton ' + PRODUCT[r.product]);
      refreshState();
      if (!r.pub) syncCloud(true);
    });
  });
  $('btnCopyTok').addEventListener('click', function () { if (S.last) copy(S.last.token, 'Jeton'); });
  $('btnCopyShare').addEventListener('click', function () { if (S.last) copy(S.last.share, 'Message'); });

  // ---- etat general ----
  function refreshState() {
    return call('state').then(function (st) {
      S.state = st;
      $('statTotal').textContent = st.stats.total + ' vendus · ' + st.stats.month + ' ce mois · ' + st.stats.today + " aujourd'hui";
      var b = $('cloudBadge');
      b.className = 'badge ' + (st.cloud.configured ? (st.cloud.pending > 0 ? 'bad' : 'ok') : 'off');
      b.textContent = st.cloud.configured ? 'Cloud : ' + (st.cloud.name || 'connecté') + (st.cloud.pending > 0 ? ' · ' + st.cloud.pending + ' en attente' : '') : 'Cloud : non configuré';
      var w = $('keyWarn'); w.textContent = st.keyMismatch ? '⚠ ' + st.keyMismatchText : ''; w.classList.toggle('hide', !st.keyMismatch);
    });
  }

  // ---- historique ----
  var histSeq = 0;
  function refreshHistory() {
    var seq = ++histSeq;
    call('historyList', { q: $('histSearch').value }).then(function (r) {
      if (seq !== histSeq) return;                       // reponse perimee (frappe rapide)
      var box = $('histList'); clear(box);
      $('histStats').textContent = r.stats.total + ' jetons vendus · ' + r.stats.month + ' ce mois · ' + r.stats.today + " aujourd'hui · " + r.items.length + ' affichés (300 gardés)';
      r.items.forEach(function (o) {
        var row = el('div', 'hrow');
        var l1 = el('div', 'l1');
        var prod = o.p === 1 ? 1 : 0;
        l1.appendChild(el('span', 'tag ' + (prod ? 'turbo' : 'afree'), PRODUCT[prod]));
        if (o.v === 'PUBLIC') l1.appendChild(el('span', 'tag pub', 'public · tout téléphone'));
        else l1.appendChild(el('span', 'tag dev', 'lié ' + (prod ? 'TB-' : '') + o.v));
        var d = new Date(o.ts);
        l1.appendChild(el('span', 'muted', pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())));
        var g = el('div', 'grow'); l1.appendChild(g);
        var bc = el('button', 'btn small', 'Jeton'); bc.addEventListener('click', function () { copy(o.t, 'Jeton'); }); l1.appendChild(bc);
        var bm = el('button', 'btn small accent', 'Message client'); bm.addEventListener('click', function () { shareFor(o); }); l1.appendChild(bm);
        var bd = el('button', 'btn small danger', 'Supprimer'); bd.addEventListener('click', function () {
          if (window.confirm("Supprimer ce jeton de l'historique ? (le jeton reste valable chez le client)")) call('historyRemove', { token: o.t }).then(function () { refreshHistory(); refreshState(); });
        }); l1.appendChild(bd);
        row.appendChild(l1);
        row.appendChild(el('div', 'l2', durText(o.d || 0, o.hr || 0) + ' → ' + (o.u > 0 ? fmtEnd(o.u, o.h || 144) : '') + (o.n ? ' · ' + o.n : '')));
        row.appendChild(el('div', 'tok', o.t));
        box.appendChild(row);
      });
      if (!r.items.length) box.appendChild(el('div', 'muted', 'Aucun jeton.'));
    });
  }
  function shareFor(o) { call('shareText', { item: o }).then(function (r) { if (r && r.text) copy(r.text, 'Message'); }); }
  $('histSearch').addEventListener('input', refreshHistory);
  $('btnHistExport').addEventListener('click', function () {
    call('historyExport').then(function (r) { return call('saveText', { name: 'historique-jetons.txt', text: r.text }); }).then(function (x) { if (x && x.ok) toast('Fichier enregistré'); });
  });

  // ---- cloud ----
  function accentFor(i) { return ['#22d3ee', '#8b5cf6', '#fbbf24', '#34d399', '#f472b6'][i % 5]; }
  function miniStat(v, l) { var m = el('div', 'mini'); m.appendChild(el('b', null, v)); m.appendChild(el('span', null, l)); return m; }
  function syncCloud(quiet) {
    $('cloudStatus').textContent = 'Synchronisation…';
    return call('cloudSync').then(function (r) {
      refreshState();
      var body = $('cloudBody'); clear(body);
      if (!r.configured) { $('cloudStatus').textContent = 'Non configuré : renseignez le serveur ci-dessous.'; return; }
      if (!r.ok) { $('cloudStatus').textContent = '● ' + r.error + (r.pending ? ' · ' + r.pending + ' envoi(s) en attente' : ''); return; }
      S.ownFp = r.ownFp;
      if (!r.owner) { $('cloudStatus').textContent = '● Connecté : ' + r.name + ' · vos jetons sont enregistrés' + (r.pending ? ' · ' + r.pending + ' en attente' : ''); return; }
      $('cloudStatus').textContent = '● Connecté : ' + r.name + ' (principal : voit tous les admins)' + (r.pending ? ' · ' + r.pending + ' en attente' : '');
      renderOwner(r, body);
    });
  }
  function renderOwner(r, body) {
    var s = r.summary, t = s.totals || {};
    var prodLine = '';
    if (s.products) prodLine = ['afree', 'turbo'].map(function (k, i) { return PRODUCT[i] + ' ' + ((s.products[k] || {}).total || 0); }).join('  ·  ');
    var tot = el('div', 'panel');
    tot.appendChild(el('h3', null, 'TOTAL ' + (t.total || 0) + ' jetons · ' + soldText(t.days || 0, t.hours || 0) + ' vendus'));
    if (prodLine) tot.appendChild(el('div', 'muted', prodLine));
    tot.appendChild(el('div', null, "Aujourd'hui " + (t.today || 0) + ' · Ce mois ' + (t.month || 0) + ' (' + soldText(t.month_days || 0, t.month_hours || 0) + ')'));
    body.appendChild(tot);
    var order = (s.names || []).slice(); var stat = {};
    (s.admins || []).forEach(function (a) { stat[a.admin] = a; if (order.indexOf(a.admin) < 0) order.push(a.admin); });
    var byAdmin = {}, bad = {};
    (r.tokens || []).forEach(function (x) {
      (byAdmin[x.admin] = byAdmin[x.admin] || []).push(x);
      if (x.fp && String(x.fp).toLowerCase() !== String(r.ownFp).toLowerCase()) bad[x.admin] = (bad[x.admin] || 0) + 1;
      if (order.indexOf(x.admin) < 0) order.push(x.admin);
    });
    var prodBy = {};
    (s.byProduct || []).forEach(function (x) { var a = prodBy[x.admin] = prodBy[x.admin] || [0, 0]; a[x.product === 'turbo' ? 1 : 0] += x.total; });
    order.forEach(function (name, i) {
      var a = stat[name] || {}; var total = a.total || 0; var col = accentFor(i);
      var box = el('div', 'panel'); box.style.borderLeftColor = col;
      var h = el('h3', null, name + (total > 0 ? (S.openAdmins[name] ? '  ▾' : '  ▸') : '')); h.style.color = col; h.style.cursor = 'pointer';
      box.appendChild(h);
      var tiles = el('div', 'tiles');
      tiles.appendChild(miniStat(String(total), 'jetons'));
      tiles.appendChild(miniStat(soldText(a.days || 0, a.hours || 0).replace(' jours', ' j'), (a.hours || 0) > 0 ? 'durée vendue' : 'jours vendus'));
      tiles.appendChild(miniStat(String(a.today || 0), "aujourd'hui"));
      tiles.appendChild(miniStat(String(a.month || 0), 'ce mois'));
      box.appendChild(tiles);
      var pb = prodBy[name];
      if (pb && total > 0) { var pr = el('div', 'row'); pb.forEach(function (n, k) { if (n > 0) pr.appendChild(el('span', 'tag ' + (k ? 'turbo' : 'afree'), PRODUCT[k] + ' × ' + n)); }); box.appendChild(pr); }
      if (!total) box.appendChild(el('div', 'muted', "Aucun jeton pour l'instant."));
      if (bad[name]) box.appendChild(el('div', 'err', '⚠ ' + bad[name] + ' jeton(s) signé(s) avec une AUTRE clé : le bot les refusera.'));
      var list = el('div', S.openAdmins[name] ? '' : 'hide');
      (byAdmin[name] || []).slice(0, 30).forEach(function (x) {
        var rp = x.product === 'turbo' ? 1 : 0; var wrong = x.fp && String(x.fp).toLowerCase() !== String(r.ownFp).toLowerCase();
        var d = new Date(x.created_at); var row = el('div', 'hrow');
        row.appendChild(el('div', 'l1', pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ' · ' + PRODUCT[rp] + ' · ' + (rp ? 'TB-' : '') + x.device + ((x.device_count || 1) > 1 ? ' (×' + x.device_count + ')' : '')));
        row.appendChild(el('div', 'l2', durText(x.days || 0, x.hours || 0) + ' → ' + fmtEnd(x.until_day, x.units || 144) + (x.note ? ' · ' + x.note : '') + (wrong ? '\n⚠ clé différente (' + x.fp + ') : refusé par le bot' : '')));
        list.appendChild(row);
      });
      box.appendChild(list);
      h.addEventListener('click', function () { if (!total) return; S.openAdmins[name] = !S.openAdmins[name]; renderOwnerAgain(); });
      body.appendChild(box);
    });
    var bd = {}, ord = [];
    (s.byDay || []).forEach(function (x) { if (!bd[x.day]) { bd[x.day] = { n: 0, d: 0, h: 0, who: [] }; ord.push(x.day); } var o = bd[x.day]; o.n += x.n; o.d += x.days; o.h += x.hours; o.who.push(x.admin + ' ' + x.n); });
    if (ord.length) {
      body.appendChild(el('div', 'lbl', 'Par jour (création)'));
      ord.slice(0, 10).forEach(function (day) { var o = bd[day]; body.appendChild(el('div', 'muted', day.slice(8, 10) + '/' + day.slice(5, 7) + '  ·  ' + o.n + ' jetons · ' + (o.h > 0 ? o.d + ' j + ' + o.h + ' h' : o.d + ' j') + '  (' + o.who.join(', ') + ')')); });
    }
    var rb = el('button', 'btn danger', 'Réinitialiser (remettre à 0)'); rb.style.marginTop = '14px';
    rb.addEventListener('click', function () {
      var w = window.prompt('Supprime les ' + (t.total || 0) + ' jetons vendus enregistrés sur le serveur, pour TOUS les admins. Action DÉFINITIVE.\nLes jetons déjà envoyés aux clients restent valides.\n\nTapez RESET pour confirmer.');
      if (w !== 'RESET') { if (w != null) toast('Annulé'); return; }
      call('cloudReset').then(function (x) { toast(x.ok ? 'Compteurs remis à 0 (' + x.deleted + ' supprimés)' : (x.error || 'Échec')); syncCloud(); });
    });
    body.appendChild(rb);
    S.lastOwner = r;
  }
  function renderOwnerAgain() { var b = $('cloudBody'); clear(b); if (S.lastOwner) renderOwner(S.lastOwner, b); }
  $('btnSync').addEventListener('click', function () { syncCloud(); });
  $('btnCloudSave').addEventListener('click', function () {
    var url = $('cloudUrl').value.trim(), key = $('cloudKey').value.trim();
    if (!/^https:\/\//i.test(url) || !key) { toast("Adresse https:// et clé d'accès obligatoires"); return; }
    call('cloudSave', { url: url, key: key }).then(function (r) {
      toast(r.ok ? 'Connecté : ' + (r.name || '') + (r.role === 'owner' ? ' (principal)' : '') : 'Connexion refusée (' + (r.status || 'réseau') + ')');
      $('cloudKey').value = ''; syncCloud();
    });
  });
  $('btnCloudClear').addEventListener('click', function () {
    if (window.confirm('Déconnecter du serveur ? Les envois en attente seront perdus.')) call('cloudClear').then(function () { $('cloudUrl').value = ''; syncCloud(); });
  });

  // ---- verifier ----
  $('btnVerify').addEventListener('click', function () {
    call('verify', { text: $('verText').value }).then(function (r) {
      var o = $('verOut'); o.textContent = r.message || r.error || ''; o.className = 'out ' + (r.ok ? 'good' : 'bad');
    });
  });

  // ---- cle & reglages ----
  var RULES = [
    "Un jeton = une date limite + le code appareil d'un seul téléphone. Il ne s'active que sur ce téléphone.",
    "Après la date, le jeton est refusé, même si le client réinstalle l'application ou efface ses données.",
    "Réinstaller ne redonne aucun jour : la date de fin est écrite dans le jeton, pas dans le téléphone.",
    "Renouvellement : créez un nouveau jeton (même code appareil, date plus lointaine). Ressaisir un ancien jeton ne rallonge rien.",
    "Jeton public (essai) : sans code appareil, tout téléphone, 30 jours au plus, AfreeBot 1.10.17+ ou TurboBot 1.6.0+. Non compté dans les jetons vendus.",
    "L'ancienne « durée après activation » n'existe plus : AfreeBot 1.9.19 et plus refuse ce format.",
    "Une licence déjà activée sur un téléphone continue jusqu'à sa date de fin.",
    "Si le client change de téléphone (ou le réinitialise), son code appareil change : créez un nouveau jeton.",
    "Deux produits, un seul admin : un jeton AfreeBot ne marche pas dans TurboBot et inversement (le code appareil TurboBot commence par TB-).",
    "Essais : « 0 jour 2 heures » ou « 0 jour 4 heures » comptent 0 jour dans le compteur ; les heures se comptent à partir de la création du jeton."
  ];
  function refreshKey() {
    refreshState().then(function () {
      $('keyFp').textContent = S.state.fp; $('keyPub').value = S.state.pubB64;
      if (S.state.cloud.url && !$('cloudUrl').value) $('cloudUrl').value = S.state.cloud.url;
    });
    call('info').then(function (i) {
      $('keyProt').textContent = i.protectedKey ? 'La clé privée est chiffrée sur cet ordinateur (protection Windows).' : "La clé privée est enregistrée sans chiffrement (protection Windows indisponible) : gardez ce compte Windows privé.";
      $('about').textContent = 'AfreeBot Admin PC ' + i.version;
    });
  }
  $('btnPubCopy').addEventListener('click', function () { copy($('keyPub').value, 'Clé publique'); });
  $('btnTermux').addEventListener('click', function () { call('termux', { dir: $('termuxDir').value }).then(function (r) { copy(r.text, 'Commande Termux'); }); });
  $('btnBackup').addEventListener('click', function () {
    if (!window.confirm("Le texte copié permet de signer des jetons. Collez-le dans un endroit PRIVÉ (gestionnaire de mots de passe…), jamais dans un groupe.\n\nCopier la sauvegarde ?")) return;
    call('keyBackup').then(function (r) { copy(r.text, 'Sauvegarde de la clé'); });
  });
  $('btnRestore').addEventListener('click', function () {
    var t = $('restoreText').value.trim(); if (!t) { toast('Collez une sauvegarde AFB1:…'); return; }
    if (!window.confirm("Remplacer la clé de cet ordinateur par celle de la sauvegarde ?\nLes anciens jetons restent valides seulement si le bot a l'ancienne clé publique.")) return;
    call('keyRestore', { text: t }).then(function (r) {
      $('keyMsg').textContent = r.ok ? 'Clé restaurée. Nouvelle empreinte : ' + r.fp : r.error;
      if (r.ok) { $('restoreText').value = ''; refreshKey(); }
    });
  });
  var ul = $('rules'); RULES.forEach(function (r) { ul.appendChild(el('li', null, r)); });

  // ---- demarrage ----
  S.until = todayDay() + 7;
  buildChips(); togglePrivateDates(); updateForm();
  refreshState().then(function () { if (S.state.cloud.configured) syncCloud(); });
})();
