// Interface. Tout ce qui est affiché vient de CORE.derive(journal) ; rien n'est stocké en double.
(function(){
'use strict';
const C = window.CORE, P = window.PROGRAM, esc = C.esc;
const $ = id => document.getElementById(id);
const VERSION = '2026.12.13-3';
const LS = 'fdd-v2', LS_SESSION = 'fdd-session';
const LS_LEGACY = 'roadmap-state-v1';   // sauvegarde de l'ancienne version (avant décembre 2026), jamais effacée
const MONTHS = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
const store = { entries: [], prefs: {}, local: {} };
const ui = { tab: 'home', open: null, journalN: 30, weekOff: 0, sync: 'wait', seed: null, seedChecked: false, resume: null, editIntent: false, sample: null, chat: null };
let D = null, S = null, ticker = null, actx = null, wakeLock = null;

const today = () => C.dkey(new Date());
const fmtDate = k => { const d = C.parseKey(k); return d.getDate() + (d.getDate() === 1 ? 'er' : '') + ' ' + MONTHS[d.getMonth()]; };
const plural = (n, w) => n + ' ' + w + (n > 1 ? 's' : '');
function lsGet(k){ try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch(e){ return null; } }
function lsSet(k, v){ try { if(v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch(e){} }
function saveLocal(){ lsSet(LS, { entries: store.entries, prefs: store.prefs, local: store.local }); }
function recompute(){ D = C.derive(store.entries, store.prefs, today()); }
function commit(){ recompute(); saveLocal(); render(); push(); }
function setPrefs(patch){ Object.assign(store.prefs, patch, { u: Date.now() }); }
function newEntry(o){ const e = { id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), u: Date.now() }; Object.keys(o).forEach(k => { if(o[k] != null && o[k] !== '') e[k] = o[k]; }); return e; }
function toast(msg){ const t = $('toast'); t.textContent = msg; t.classList.remove('hide'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hide'), 2600); }

// ---------- synchronisation (compte Claude) ----------
const sync = { col: null, db: null, remote: {}, ready: false, busy: {}, lastWritten: {} };
function canon(x){
  if(Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
  if(x && typeof x === 'object') return '{' + Object.keys(x).sort().filter(k => x[k] != null).map(k => JSON.stringify(k) + ':' + canon(x[k])).join(',') + '}';
  return JSON.stringify(x);
}
const sortById = l => l.slice().sort((a,b) => a.id < b.id ? -1 : 1);
function setSync(s){ if(ui.sync !== s){ ui.sync = s; const el = document.querySelector('[data-sync]'); if(el) el.outerHTML = syncBadge(); } }
function syncBadge(){
  const m = { ok: ['ok', 'Synchronisé avec ton compte'], saving: ['ok', 'Enregistrement…'], wait: ['', 'Connexion…'], local: ['', 'Sur cet appareil seulement'], err: ['err', 'Synchronisation indisponible : gardé sur cet appareil'] }[ui.sync];
  return '<span class="sync ' + m[0] + '" data-sync><i></i>' + m[1] + '</span>';
}
async function initSync(){
  if(!window.claude || typeof window.claude.use !== 'function'){ setSync('local'); return; }
  try {
    const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
    const uid = db && user ? await user.id() : null;
    if(!uid){ setSync('local'); return; }
    sync.db = db; sync.col = db.collection('data/users/' + uid);
    const timer = setTimeout(() => { if(!sync.ready) setSync('err'); }, 10000);
    sync.col.onSnapshot(snap => {
      clearTimeout(timer); sync.ready = true;
      const r = {}; snap.docs.forEach(d => { r[d.id] = d.data() || {}; }); sync.remote = r; pull();
    }, () => { clearTimeout(timer); setSync('err'); });
  } catch(e){ setSync('local'); }
}
function pull(){
  let remoteEntries = [];
  Object.keys(sync.remote).forEach(id => { if(id.indexOf('log-') === 0 && Array.isArray(sync.remote[id].list)) remoteEntries = remoteEntries.concat(sync.remote[id].list); });
  const merged = C.mergeEntries(store.entries, remoteEntries);
  const rp = sync.remote.prefs && sync.remote.prefs.v;
  const mp = rp ? C.mergePrefs(store.prefs, rp) : store.prefs;
  const changed = canon(sortById(merged)) !== canon(sortById(store.entries)) || canon(mp) !== canon(store.prefs);
  if(changed){ store.entries = merged; store.prefs = mp; recompute(); saveLocal(); if(!S || S.stage === 'done') render(); }
  if(!store.entries.length && !ui.seedChecked){
    ui.seedChecked = true;
    sync.db.doc('import/legacy').get().then(s => { const d = s.exists && s.data(); if(d && d.text && !store.entries.length){ ui.seed = d; render(); } }).catch(() => {});
  }
  push();
}
function push(){
  if(!sync.ready || !sync.col) return;
  const months = {};
  store.entries.forEach(e => { const m = 'log-' + C.monthOf(e); (months[m] = months[m] || []).push(e); });
  const want = {};
  Object.keys(months).forEach(m => { want[m] = { list: sortById(months[m]) }; });
  if(Object.keys(store.prefs).length) want.prefs = { v: store.prefs };
  let pending = 0;
  Object.keys(want).forEach(id => {
    const mine = canon(want[id]);
    const theirs = sync.remote[id] ? canon(id === 'prefs' ? { v: sync.remote[id].v } : { list: sortById(sync.remote[id].list || []) }) : '';
    if(mine === theirs || sync.lastWritten[id] === mine) return;
    pending++;
    if(sync.busy[id]) return;                       // une écriture à la fois par document
    sync.busy[id] = true; sync.lastWritten[id] = mine;
    sync.col.doc(id).set(JSON.parse(JSON.stringify(want[id])))
      .then(() => { sync.busy[id] = false; push(); })
      .catch(() => { sync.busy[id] = false; delete sync.lastWritten[id]; setSync('err'); });
  });
  if(ui.sync !== 'err' || !pending) setSync(Object.keys(sync.busy).some(k => sync.busy[k]) ? 'saving' : 'ok');
}

// ---------- rendu ----------
function render(){
  if(!D) recompute();
  const cur = C.currentBlock(D);
  $('topEyebrow').textContent = 'Monde ' + cur.id + ' · ' + cur.title;
  const chip = $('elanChip');
  chip.className = 'lc-streak' + (D.elan > 0 ? ' active' : '');
  chip.dataset.act = 'elan';
  chip.innerHTML = '<span class="lcs-flame">' + flameSvg(22, D.elan === 0) + '</span>' + (D.returning ? '<span class="lcs-l">reprise</span>' : '<span class="lcs-n">' + D.elan + '</span>');
  chip.setAttribute('aria-label', 'Élan : ' + D.elan);
  $('nav').innerHTML = [['home','sun',"Aujourd'hui"],['map','map','Carte'],['theory','theory','Théorie'],['stats','chart','Suivi']]
    .map(t => '<button data-act="tab" data-tab="' + t[0] + '"' + (ui.tab === t[0] ? ' aria-current="page"' : '') + '>' + svgIcon(t[1], 21) + t[2] + '</button>').join('');
  $('view').innerHTML = ({ home: viewHome, map: viewMap, theory: viewTheory, stats: viewStats })[ui.tab]();
}

function getPick(){
  let p = store.local.pick;
  const ok = p && p.date === today() && (p.kind === 'boss' ? (C.BOSSES[p.id] && !D.bossDone(C.BOSSES[p.id])) : (C.BY_ID[p.id] && D.itemUnlocked(C.BY_ID[p.id]) && (p.review ? D.status(p.id) === 2 : D.status(p.id) < 2)));
  if(!ok) p = makePick(p && p.date === today() ? (p.salt || 0) + 1 : 0, null);
  return p;
}
function makePick(salt, avoid){
  const r = C.pick(D, today(), salt, avoid);
  store.local.pick = r ? Object.assign({ date: today(), salt }, r) : null; saveLocal();
  return store.local.pick;
}
const blockOf = it => P.BLOCKS.find(b => b.id === it.blockId);

function viewHome(){
  let h = '';
  if(ui.resume){
    const r = ui.resume, lab = r.kind === 'prog' ? C.BY_ID[r.itemId].label : r.kind === 'boss' ? C.BOSSES[r.itemId].label : r.kind === 'micro' ? 'Micro-séance' : 'Pratique libre';
    h += '<section class="card blue"><div class="eyebrow">Séance interrompue</div><h3>' + esc(lab) + '</h3><div class="row"><button class="btn blue small grow" data-act="resume">Reprendre</button><button class="btn ghost small" data-act="drop-resume">Abandonner</button></div></section>';
  }
  if(ui.seed && !store.entries.length){
    h += '<section class="card blue"><div class="eyebrow">Ta progression</div><h3>Reprendre là où tu en étais</h3><p class="muted">' + esc(ui.seed.resume || "Ta sauvegarde de l'ancienne version est prête.") + '</p><div style="margin-top:12px"><button class="btn blue" data-act="seed">Récupérer ma progression</button></div></section>';
  } else if(!store.entries.length){
    h += '<section class="card"><div class="eyebrow">Première ouverture</div><p class="muted" style="margin:6px 0 10px">Tu viens de l\'ancienne version ? Importe ta sauvegarde pour retrouver tes séances.</p><button class="chip" data-act="import-open">' + svgIcon('down', 15) + 'Importer une sauvegarde</button></section>';
  }
  // Après deux jours manqués, l'accueil se résume à la reprise (C) jusqu'à la prochaine séance.
  if(D.returning) return h + viewBack();
  return h + weekStrip() + heroCard() + moreRow() + homeRows();
}
const NB = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six'];
function viewBack(){
  const missed = D.gap - 1, p = getPick();
  const full = p ? (p.kind === 'boss' ? C.BOSSES[p.id] : C.BY_ID[p.id]) : null;
  let h = '<section class="back">';
  if(D.longBreak){
    h += '<div class="eyebrow red">Te revoilà · dernier dessin le ' + fmtDate(D.lastDay) + '</div><h2>Rien de ce que tu as construit n\'a bougé.</h2>'
      + '<div class="kept"><div><strong>' + C.fmtDuration(D.totals.minutes) + '</strong><span>dessinées</span></div><div><strong>' + D.totals.sessions + '</strong><span>séances</span></div><div><strong>' + D.totals.acquired + '</strong><span>acquises</span></div></div>'
      + '<p>Dix minutes suffisent pour reprendre. L\'élan repart dès aujourd\'hui.</p>';
  } else {
    const n = NB[missed] || String(missed);
    h += '<div class="eyebrow red">' + n.charAt(0).toUpperCase() + n.slice(1) + ' jours sans dessin</div><h2>Dix minutes suffisent pour ne pas laisser filer.</h2>'
      + '<p class="muted">' + (D.elan > 0 ? 'Ton élan est à ' + D.elan + ' : il remonte dès aujourd\'hui.' : 'L\'élan repart dès aujourd\'hui.') + '</p>';
  }
  h += '<button class="btn" data-act="micro">' + svgIcon('bolt', 18) + 'Reprendre · 10 min</button>';
  if(full) h += '<button class="linkbtn" data-act="start-pick">ou la séance complète : ' + esc(full.label.replace(/^Épreuve( finale)? — /, '')) + ', ' + full.min + ' min</button>';
  return h + '</section>';
}
function weekStrip(){
  const mon = C.mondayOf(today()); let n = 0, wk = '';
  ['L','M','M','J','V','S','D'].forEach((l, i) => { const k = C.addDays(mon, i), on = !!D.days[k]; if(on) n++; wk += '<div><span class="d">' + l + '</span><span class="dot' + (on ? ' on' : '') + (k === today() ? ' today' : '') + '"></span></div>'; });
  return '<div class="weekstrip" role="img" aria-label="Cette semaine : ' + plural(n, 'jour') + ' de dessin sur 7">' + wk + '</div>';
}
function heroCard(){
  const p = getPick(), again = D.doneToday ? 'Encore une ? · ' : '';
  const change = '<button class="linkbtn" data-act="choose">Changer d\'exercice</button>';
  if(!p) return '<section class="card main hero"><div class="eyebrow">Parcours terminé</div><h2>Les huit mondes sont acquis.</h2><p class="line muted">Il reste la pratique libre, et les duels différés quand ils s\'ouvrent.</p></section>';
  if(p.kind === 'boss'){
    const b = C.BOSSES[p.id];
    return '<section class="card main hero"><div class="eyebrow red">' + again + 'Épreuve du monde ' + b.blockId + ' · ' + b.min + ' min</div><h2>' + esc(b.label.replace(/^Épreuve( finale)? — /, '')) + '</h2>'
      + '<p class="line muted">' + esc(b.medium) + (b.phases ? ' · en ' + b.phases.length + ' étapes' : '') + '</p>'
      + '<button class="btn" data-act="boss" data-id="' + b.id + '">' + svgIcon('swords', 18) + 'Voir l\'épreuve</button>' + change + '</section>';
  }
  const it = C.BY_ID[p.id], done = D.done[it.id] || 0, note = D.pendingNote[it.id], cur = C.currentBlock(D);
  const intent = (store.prefs.intention || {}).after;
  const badges = (p.review ? ' <span class="badge rev">Révision</span>' : '') + (D.hardLast[it.id] ? ' <span class="badge hard">Coriace</span>' : '');
  return '<section class="card main hero"><div class="eyebrow red">' + again + (p.review ? 'Révision du jour' : 'Séance du jour') + ' · ' + it.min + ' min' + (it.blockId !== cur.id ? ' · Monde ' + it.blockId : '') + '</div>'
    + '<h2>' + esc(it.label) + '</h2>'
    + '<p class="meta">' + (p.review ? 'Acquis · ' + plural(done, 'séance') : 'Séance ' + (done + 1) + ' sur ' + D.target(it.id)) + (intent ? ' · après ' + esc(intent) : '') + badges + '</p>'
    + (it.fini ? '<p class="line"><strong>Fini quand :</strong> ' + esc(it.fini) + '</p>' : '')
    + (note ? '<p class="line"><strong class="blue">La dernière fois :</strong> ' + esc(note.note) + '</p>' : '')
    + '<button class="btn" data-act="start-pick">' + svgIcon('play', 18) + 'Démarrer</button>' + change + '</section>';
}
function moreRow(){
  return '<div class="more"><div class="eyebrow">Moins de temps ?</div><div class="two"><button class="btn ghost" data-act="micro">' + svgIcon('bolt', 18) + '10 min</button><button class="btn ghost" data-act="free">' + svgIcon('pen', 18) + 'Libre</button></div></div>';
}
function homeRows(){
  const rows = [], boss = C.pendingBoss(D), duel = C.duelsAvailable(D, store.prefs)[0];
  if(boss && !(store.local.pick && store.local.pick.kind === 'boss'))
    rows.push('<button class="lrow" data-act="node-open" data-id="' + boss.id + '">' + svgIcon('swords', 22) + '<span class="grow"><b>Épreuve du monde ' + boss.blockId + ' ouverte</b><small>' + esc(boss.label.replace(/^Épreuve( finale)? — /, '')) + ' · ' + boss.min + ' min</small></span>' + svgIcon('down', 16) + '</button>');
  if(duel) rows.push('<button class="lrow" data-act="duel-open" data-id="' + duel + '">' + svgIcon('hourglass', 22) + '<span class="grow"><b>Duel différé</b><small>' + esc(C.BY_ID[duel].label) + ' · première fois le ' + fmtDate(D.first[duel]) + '</small></span>' + svgIcon('down', 16) + '</button>');
  if(!(store.prefs.intention || {}).after) rows.push('<button class="lrow" data-act="edit-intent">' + svgIcon('cal', 22) + '<span class="grow"><b>Choisir mon moment pour dessiner</b><small>« Après… » : c\'est ce qui tient le mieux</small></span>' + svgIcon('down', 16) + '</button>');
  return rows.length ? '<div class="rows">' + rows.join('') + '</div>' : '';
}

// ----- carte -----
const XS = [20, 50, 80, 50];
function viewMap(){
  let h = '', idx = 0;
  P.BLOCKS.forEach(b => {
    const unlocked = D.blockUnlocked(b), acq = D.blockAcquired(b);
    const rows = b.items.map(it => ({ it })).concat(b.boss ? [{ boss: b.boss }] : []);
    h += '<section class="world' + (unlocked ? '' : ' locked') + '"><div class="world-head"><div><div class="eyebrow">Monde ' + b.id + '</div><h2>' + esc(b.title) + '</h2></div><div class="meta">' + (unlocked ? acq + '/' + b.items.length + ' acquises' : svgIcon('lock', 13) + ' encore ' + D.neededToUnlock(b) + ' au monde ' + (b.id - 1)) + '</div></div>';
    let seg = [];
    const flush = () => { if(seg.length){ h += pathHtml(seg); seg = []; } };
    rows.forEach(r => {
      const id = r.it ? r.it.id : r.boss.id;
      seg.push({ r, x: XS[idx % 4] }); idx++;
      if(ui.open === id){ flush(); h += r.it ? itemDetail(r.it) : bossDetail(r.boss, b); }
    });
    flush();
    h += '</section>';
  });
  return h;
}
function pathHtml(seg){
  const H = 78; let d = '';
  seg.forEach((s, i) => { const y = i * H + 39; d += i === 0 ? 'M' + s.x + ' ' + y : ' C' + seg[i-1].x + ' ' + (y - 39) + ',' + s.x + ' ' + (y - 39) + ',' + s.x + ' ' + y; });
  let h = '<div class="path"><svg class="trail" viewBox="0 0 100 ' + (seg.length * H) + '" preserveAspectRatio="none" aria-hidden="true"><path d="' + d + '"/></svg>';
  seg.forEach(s => {
    const side = s.x > 50 ? 'l' : 'r';
    if(s.r.it){
      const it = s.r.it, st = D.status(it.id), un = D.itemUnlocked(it), done = D.done[it.id] || 0;
      const b = blockOf(it), num = b.items.indexOf(it) + 1;
      const cls = !un ? 'lock' : st === 2 ? 's2' : st === 1 ? 's1' : 'next';
      const inner = !un ? svgIcon('lock', 18) : st === 2 ? svgIcon('check', 22) : st === 1 ? done + '/' + D.target(it.id) : num;
      const sub = !un ? '' : st === 2 ? 'acquis' + (D.duelDone[it.id] ? ' · duel relevé' : '') : (D.hardLast[it.id] ? 'coriace · ' : '') + it.min + ' min';
      h += '<div class="step' + (un ? '' : ' dim') + '" style="--x:' + s.x + '%"><button class="node ' + cls + (ui.open === it.id ? ' open' : '') + '" data-act="node" data-id="' + it.id + '" aria-label="' + esc(it.label) + '">' + inner + '</button><div class="lab ' + side + '">' + esc(it.label) + (sub ? '<small>' + sub + '</small>' : '') + '</div></div>';
    } else {
      const bo = s.r.boss, b = P.BLOCKS.find(x => x.id === bo.blockId), done = D.bossDone(bo), un = D.bossUnlocked(b);
      h += '<div class="step' + (un ? '' : ' dim') + '" style="--x:' + s.x + '%"><button class="node boss ' + (done ? 's2' : un ? 'next' : 'lock') + (ui.open === bo.id ? ' open' : '') + '" data-act="node" data-id="' + bo.id + '" aria-label="' + esc(bo.label) + '">' + svgIcon(done ? 'medal' : 'swords', 24) + '</button><div class="lab ' + side + '">' + esc(bo.label.replace(/^Épreuve( finale)? — /, '')) + '<small>' + (done ? 'épreuve réussie' : 'épreuve · ' + bo.min + ' min') + '</small></div></div>';
    }
  });
  return h + '</div>';
}
function notesList(id){
  const es = D.live.filter(e => e.itemId === id && e.note && e.note.trim());
  if(!es.length) return '';
  return '<ul class="notes">' + es.slice(-6).reverse().map(e => '<li><time>' + fmtDate(e.date) + '</time>' + (e.duel ? '<span class="badge duel">Duel</span> ' : '') + esc(e.note) + '</li>').join('') + '</ul>';
}
function itemDetail(it){
  const st = D.status(it.id), un = D.itemUnlocked(it), done = D.done[it.id] || 0, tg = D.target(it.id);
  let dots = ''; for(let i = 0; i < Math.max(tg, done); i++) dots += '<i class="' + (i < done ? 'on' : '') + '"></i>';
  const brief = C.briefFor(D, it, st === 2);
  let h = '<div class="card main detail" id="detail"><div class="row"><div class="dots grow">' + dots + '</div>' + (un ? '<button class="chip plain" style="min-height:32px;padding:2px 11px" data-act="target" data-id="' + it.id + '" data-d="-1" aria-label="Une séance de moins">−</button><span class="meta">cible ' + tg + '</span><button class="chip plain" style="min-height:32px;padding:2px 11px" data-act="target" data-id="' + it.id + '" data-d="1" aria-label="Une séance de plus">+</button>' : '<span class="meta">' + it.min + ' min</span>') + '</div><h3 style="margin-top:8px">' + esc(it.label) + '</h3>';
  if(!un){
    const b = blockOf(it), i = b.items.indexOf(it);
    h += '<p class="muted">' + svgIcon('lock', 14) + ' ' + (D.blockUnlocked(b) ? 'S\'ouvre quand « ' + esc(b.items[i-1].label) + ' » est commencé.' : 'S\'ouvre avec le monde ' + b.id + ' : encore ' + plural(D.neededToUnlock(b), 'compétence') + ' à acquérir au monde ' + (b.id - 1) + '.') + '</p>';
  } else {
    h += '<p class="muted"><b>' + (st === 2 ? 'Révision' : brief.extra ? 'Approfondissement' : 'Séance ' + (done + 1)) + ' :</b> ' + esc(brief.text) + '</p>'
      + (it.fini ? '<div class="fini"><b>C\'est fini quand</b>' + esc(it.fini) + '</div>' : '')
      + '<div class="row wrap"><button class="btn small" data-act="start-item" data-id="' + it.id + '">' + svgIcon('play', 16) + (st === 2 ? 'Réviser' : 'Lancer') + '</button><button class="chip plain" data-act="theory-of" data-id="' + it.id + '">' + svgIcon('theory', 14) + 'Théorie</button>' + askChip(it.id)
      + '<span class="meta" style="margin-left:auto">' + it.min + ' min</span></div>';
  }
  return h + notesList(it.id) + qaList(it.id) + '</div>';
}
function bossDetail(bo, b){
  const un = D.bossUnlocked(b), done = D.bossDone(bo), ph = D.bossPhases[bo.id] || 0;
  let h = '<div class="card main detail" id="detail"><div class="eyebrow">Épreuve du monde ' + b.id + '</div><h3>' + esc(bo.label) + '</h3><p class="muted">' + esc(bo.brief) + '</p>';
  if(bo.phases) h += '<div class="meta" style="margin-top:8px">' + bo.phases.map((p, i) => (i < ph ? '✓ ' : '') + esc(p.label) + ' (' + p.min + ' min)').join(' · ') + '</div>';
  if(bo.criteria) h += '<ul class="notes">' + bo.criteria.map(c => '<li>' + esc(c) + '</li>').join('') + '</ul>';
  h += '<div style="margin-top:12px">' + (done ? '<span class="badge duel">' + svgIcon('medal', 12) + ' Réussie</span>' : un ? '<div class="row wrap"><button class="btn small" data-act="boss" data-id="' + bo.id + '">' + svgIcon('swords', 16) + 'Passer l\'épreuve</button>' + askChip(bo.id) + '</div>' : '<p class="muted">' + svgIcon('lock', 14) + ' S\'ouvre quand toutes les compétences du monde sont acquises (' + D.blockAcquired(b) + '/' + b.items.length + ').</p>') + '</div>';
  return h + notesList(bo.id) + qaList(bo.id) + '</div>';
}

// ----- théorie -----
function viewTheory(){
  const cur = C.currentBlock(D).id, focus = ui.theoryFocus;
  const fb = focus ? C.BY_ID[focus].blockId : cur;
  return P.BLOCKS.map(b => '<section class="card theo"><details' + (b.id === fb ? ' open' : '') + '><summary style="border:0"><span><span class="eyebrow">Monde ' + b.id + '</span><br><b style="font-family:var(--serif);font-size:19px">' + esc(b.title) + '</b></span></summary>'
    + b.items.map(it => '<div id="th-' + it.id + '" style="border-top:1.5px solid var(--ink);padding-top:12px;margin-top:6px"><h3>' + esc(it.label) + '</h3><div class="meta" style="margin-bottom:4px">' + esc(it.medium) + (it.mediumWhy ? ' : ' + esc(it.mediumWhy) : '') + '</div>'
      + '<ul>' + it.rules.map(r => '<li>' + esc(r) + '</li>').join('') + '</ul>'
      + (it.fini ? '<div class="fini"><b>C\'est fini quand</b>' + esc(it.fini) + '</div>' : '')
      + '<details' + (focus === it.id ? ' open' : '') + '><summary>Comprendre</summary><p class="txt">' + esc(it.theory) + '</p>' + (it.book ? '<p class="book">' + it.book + '</p>' : '') + '</details></div>').join('')
    + '</details></section>').join('');
}

// ----- suivi -----
function viewStats(){
  const T = D.totals; let h = '';
  h += '<section class="card"><div class="eyebrow">Depuis le début</div><div class="stats" style="margin-top:10px">'
    + '<div><strong>' + C.fmtDuration(T.minutes) + '</strong><span>dessinées</span></div><div><strong>' + T.sessions + '</strong><span>séances</span></div>'
    + '<div><strong>' + T.acquired + '<small style="font-size:15px">/' + T.items + '</small></strong><span>compétences acquises</span></div><div><strong>' + T.activeDays + '</strong><span>jours dessinés</span></div>'
    + '<div><strong>' + D.bestStreak + '</strong><span>meilleure série (jours)</span></div><div><strong>' + D.elan + '</strong><span>élan</span></div></div>';
  if(T.minutes){ const pp = Math.round(T.progMin / T.minutes * 100); h += '<div class="split" role="img" aria-label="Programme ' + pp + ' %, pratique libre ' + (100 - pp) + ' %"><i style="width:' + pp + '%"></i><i style="width:' + (100 - pp) + '%"></i></div><div class="meta">Programme ' + C.fmtDuration(T.progMin) + ' · Libre et micro ' + C.fmtDuration(T.freeMin) + '</div>'; }
  h += '</section>';
  const pr = C.projection(D);
  if(pr) h += '<section class="card"><div class="eyebrow">Ton rythme</div><p style="margin-top:6px">Tu fais environ <b>' + (Math.round(pr.perWeek * 10) / 10).toString().replace('.', ',') + ' séances de programme par semaine</b> quand tu dessines. Il en reste ' + pr.sessions + ' (' + C.fmtDuration(pr.minutes) + ') : à ce rythme, fin vers <b>' + MONTHS[pr.end.getMonth()] + ' ' + pr.end.getFullYear() + '</b>.</p></section>';
  // 30 jours + 12 semaines
  let bars = '', max = 1; const mins = [];
  for(let i = 29; i >= 0; i--){ const k = C.addDays(today(), -i); const m = D.live.filter(e => e.date === k).reduce((s, e) => s + (e.minutes || 0), 0); mins.push(m); if(m > max) max = m; }
  mins.forEach(m => { bars += '<i class="' + (m ? '' : 'zero') + '" style="height:' + (m ? Math.max(6, Math.round(m / max * 100)) : 3) + '%"></i>'; });
  const start = C.addDays(C.mondayOf(today()), -77); let cal = '';
  for(let i = 0; i < 84; i++){ const k = C.addDays(start, i), n = D.days[k] || 0; cal += '<i class="' + (n > 1 ? 'a2' : n ? 'a1' : '') + (k > today() ? ' fut' : '') + (k === today() ? ' tod' : '') + '" title="' + fmtDate(k) + '"></i>'; }
  h += '<section class="card"><div class="row"><div class="eyebrow grow">30 derniers jours</div><div class="meta">' + C.fmtDuration(mins.reduce((a, b) => a + b, 0)) + '</div></div><div class="bars" role="img" aria-label="Minutes dessinées par jour">' + bars + '</div>'
    + '<div class="eyebrow" style="margin-top:16px">12 semaines</div><div class="cal">' + cal + '</div></section>';
  // semaine
  const mon = C.addDays(C.mondayOf(today()), -7 * ui.weekOff);
  h += '<section class="card"><div class="row"><div class="eyebrow grow">Résumé de la semaine</div><div class="chips"><button class="chip plain' + (ui.weekOff ? '' : ' on') + '" data-act="week" data-o="0">Celle-ci</button><button class="chip plain' + (ui.weekOff ? ' on' : '') + '" data-act="week" data-o="1">Dernière</button></div></div><pre class="sum" id="weekText">' + esc(C.weekSummaryText(D, mon)) + '</pre><button class="chip" data-act="copy-week">' + svgIcon('note', 14) + 'Copier</button></section>';
  // consignes floues
  const blur = {}; D.live.forEach(e => { if(e.q === 'clear' && e.a !== 'yes' && C.BY_ID[e.itemId]) blur[e.itemId] = 1; });
  if(Object.keys(blur).length) h += '<section class="card"><div class="eyebrow">Consignes à clarifier</div><p class="muted" style="margin-top:6px">Tu as signalé une consigne pas assez claire pour : ' + Object.keys(blur).map(id => esc(C.BY_ID[id].label)).join(', ') + '. Dis-le-moi dans la conversation, je les réécris.</p></section>';
  // succès
  const ach = C.achievements(D), got = ach.reduce((s, g) => s + g.list.filter(a => a.got).length, 0), tot = ach.reduce((s, g) => s + g.list.length, 0);
  h += '<section class="card"><details><summary style="border:0;padding:0"><span><span class="eyebrow">Succès</span><br><b>' + got + ' sur ' + tot + '</b></span></summary>' + ach.map(g => '<div class="eyebrow" style="margin:14px 0 8px">' + g.label + '</div><div class="ach">' + g.list.map(a => '<div class="' + (a.got ? 'got' : '') + '"><b>' + svgIcon(a.got ? a.icon : 'lock', 15) + esc(a.title) + '</b>' + esc(a.desc) + '</div>').join('') + '</div>').join('') + '</details></section>';
  // journal
  const all = D.live.slice().reverse();
  h += '<section class="card"><div class="row"><div class="eyebrow grow">Journal</div><div class="meta">' + plural(all.length, 'séance') + '</div></div><ul class="journal" style="margin-top:8px">'
    + (all.length ? all.slice(0, ui.journalN).map(journalRow).join('') : '<li class="muted">Aucune séance pour l\'instant.</li>') + '</ul>'
    + (all.length > ui.journalN ? '<button class="chip plain" style="margin-top:10px" data-act="journal-more">Voir les ' + Math.min(30, all.length - ui.journalN) + ' suivantes</button>' : '') + '</section>';
  // données
  const mo = store.prefs.intention || {};
  h += '<section class="card"><div class="row"><div class="grow"><div class="eyebrow">Mon moment pour dessiner</div><p class="intent" style="margin-top:6px">' + (mo.after ? 'Après <u>' + esc(mo.after) + '</u>' + (mo.place ? ', <u>' + esc(mo.place) + '</u>' : '') + '.' : '<span class="muted">Pas encore choisi.</span>') + '</p></div><button class="chip plain" data-act="edit-intent">' + svgIcon('pencil', 14) + (mo.after ? 'Modifier' : 'Choisir') + '</button></div></section>';
  h += '<section class="card"><div class="eyebrow">Mes données</div><p style="margin:8px 0 12px">' + syncBadge() + ' <span class="meta">· version ' + VERSION + '</span></p><div class="chips"><button class="chip" data-act="export">' + svgIcon('up', 14) + 'Exporter une sauvegarde</button><button class="chip" data-act="import-open">' + svgIcon('down', 14) + 'Importer</button></div></section>';
  h += '<section class="card"><details><summary style="border:0;padding:0"><span class="eyebrow">Comment ça marche</span></summary><div class="stack muted" style="margin-top:10px">'
    + '<p><b>Élan.</b> Chaque jour dessiné ajoute 1. Un jour manqué en retire ' + C.ELAN_LOSS + ', jamais en dessous de zéro. Une pause ne remet donc plus tout à plat.</p>'
    + '<p><b>Séance du jour.</b> Tirée parmi les exercices ouverts, surtout dans ton monde en cours ; un exercice laborieux revient plus souvent, et de temps en temps un acquis repasse en révision.</p>'
    + '<p><b>Acquis.</b> Un exercice est acquis quand tu as fait le nombre de séances visé. Un monde s\'ouvre quand 60 % du précédent est acquis ; l\'épreuve, quand tout l\'est.</p>'
    + '<p><b>Temps.</b> C\'est le temps réellement dessiné qui est noté, pas la durée prévue.</p>'
    + '<p><b>10 min et pratique libre.</b> Comptent pour l\'élan et le temps total, pas pour les compétences.</p>'
    + '<p><b>Reprise.</b> Après deux jours sans dessin, l\'accueil se résume à une reprise de dix minutes. Il revient à la normale dès ta prochaine séance, quelle qu\'elle soit.</p>'
    + '<p><b>Duel différé.</b> 90 jours après la première séance de certains exercices, tu la refais et tu compares.</p>'
    + '<p><b>Poses.</b> Pour les exercices à poses courtes, un bip et une vibration marquent chaque changement de pose ; « Pose suivante » passe à la suite plus tôt. Le réglage est retenu par exercice.</p>'
    + (!ui.sample ? '' : '<p><b>Question.</b> Le bouton « Question » envoie à Claude l\'exercice, sa consigne du jour, le critère de fin et tes notes ; la réponse reste rangée sous l\'exercice, dans la Carte.</p>') + '</div></details></section>';
  return h;
}
function entryLabel(e){ return e.kind === 'prog' ? (C.BY_ID[e.itemId] ? C.BY_ID[e.itemId].label : 'Exercice') : e.kind === 'boss' ? (C.BOSSES[e.itemId] ? C.BOSSES[e.itemId].label : 'Épreuve') : e.kind === 'micro' ? 'Micro-séance' : ((P.FREE_CATEGORIES.find(c => c.id === e.category) || {}).label || 'Pratique libre'); }
function journalRow(e){
  const A = { easy: 'fluide', ok: 'correct', hard: 'laborieux' }, F = { yes: 'critère atteint', almost: 'critère presque atteint', no: 'critère pas encore atteint' };
  const bits = [fmtDate(e.date) + (e.time ? ' ' + e.time : ''), e.minutes ? e.minutes + ' min' : null, e.poses ? plural(e.poses, 'pose') + ' de ' + poseLabel(e.poseSec) : null, e.duel ? 'duel' : null, e.feel ? A[e.feel] : null, e.q === 'fini' ? F[e.a] : null, e.kind === 'boss' ? (e.pass ? 'réussie' : 'à retenter') : null, (e.tags || []).join(', ') || null].filter(Boolean);
  return '<li><div class="grow"><b>' + esc(entryLabel(e)) + '</b><div class="meta">' + esc(bits.join(' · ')) + '</div>' + (e.note ? '<div>' + esc(e.note) + '</div>' : '') + '</div><button class="del" data-act="del" data-id="' + esc(e.id) + '" aria-label="Supprimer cette séance">' + svgIcon('close', 16) + '</button></li>';
}

// ---------- feuilles ----------
function sheet(html){ $('sheet').innerHTML = html ? '<div class="sheet-bg" data-act="sheet-bg"><div class="sheet" role="dialog" aria-modal="true">' + html + '</div></div>' : ''; }
function chooseSheet(){
  let h = '<h3>Changer d\'exercice</h3><button class="btn ghost small" style="margin:6px 0 4px" data-act="reroll-close">' + svgIcon('shuffle', 16) + 'Tirer un autre exercice au hasard</button>';
  P.BLOCKS.forEach(b => {
    h += '<div class="eyebrow" style="margin:14px 0 4px">Monde ' + b.id + ' · ' + esc(b.title) + (D.blockUnlocked(b) ? '' : ' · verrouillé') + '</div>';
    b.items.forEach(it => { const un = D.itemUnlocked(it), st = D.status(it.id); h += '<button class="pick" ' + (un ? 'data-act="start-item" data-id="' + it.id + '"' : 'disabled') + '><span class="st">' + svgIcon(!un ? 'lock' : st === 2 ? 'check' : 'play', 16) + '</span><span class="grow">' + esc(it.label) + '</span><small>' + (D.done[it.id] || 0) + '/' + D.target(it.id) + '</small></button>'; });
  });
  sheet(h);
}
function importSheet(msg){
  sheet('<h3>Importer une sauvegarde</h3><p class="muted">Fichier exporté depuis cette version ou depuis l\'ancienne. Les séances déjà présentes ne sont pas dupliquées.</p>' + (msg ? '<p style="color:var(--sanguine);margin-top:8px">' + esc(msg) + '</p>' : '')
    + '<label class="f" for="impFile">Fichier</label><input type="file" id="impFile" accept=".json,.txt,application/json,text/plain"><label class="f" for="impText">ou colle son contenu</label><textarea id="impText" spellcheck="false"></textarea><div class="row" style="margin-top:12px"><button class="btn small" data-act="import-do">Importer</button><button class="btn ghost small" data-act="close-sheet">Annuler</button></div>');
}
function applyImport(text){
  const r = C.parseImport(text), before = D.totals.sessions;
  store.entries = C.mergeEntries(store.entries, r.entries);
  const mine = store.prefs.u ? store.prefs : {};
  store.prefs = C.mergePrefs(Object.assign({}, r.prefs, { u: 1 }), mine); store.prefs.u = Date.now();
  ui.seed = null; store.local.pick = null; commit();
  return D.totals.sessions - before;
}

// ---------- question à Claude ----------
const ASK_SUGGEST = {
  prog: ["À quoi doit ressembler un dessin « fini » ici ?", "Je m'arrête à quel niveau de détail ?", "Quelle erreur de débutant guetter ?"],
  boss: ["Comment répartir mon temps sur l'épreuve ?", "Quel critère est le plus exigeant ?", "Par quoi commencer ?"],
};
const ASK_RULES = "Tu es le professeur de dessin intégré à l'application « Fondamentaux de dessin ». L'élève, adulte débutant, suit seul un parcours en huit mondes : la figure humaine d'abord, puis la bande dessinée. Il te pose une question pendant ou autour d'une séance. Ses livres de référence sont ceux d'Andrew Loomis (Figure Drawing for All It's Worth, Drawing the Head and Hands).\n"
  + "Réponds en français, en le tutoyant, en 60 à 180 mots : d'abord la réponse directe, puis si utile une ou deux indications à appliquer tout de suite dans la séance. Texte simple, sans titres ni gras ; des tirets si tu fais une liste.\n"
  + "Reste cohérent avec la consigne et le critère « c'est fini quand » ci-dessous ; s'ils sont ambigus, propose une lecture claire et dis-le. Ne cite pas de page ni de chapitre de Loomis dont tu n'es pas sûr. Si la question sort du dessin, réponds en une phrase.";
function askChip(id, label){ return ui.sample ? '<button class="chip" data-act="ask" data-id="' + esc(id) + '">' + svgIcon('note', 15) + esc(label || 'Question') + '</button>' : ''; }
function qaList(id){
  const l = (D.qa && D.qa[id]) || [];
  if(!l.length) return '';
  return '<details style="margin-top:8px"><summary>' + l.length + (l.length > 1 ? ' questions posées' : ' question posée') + '</summary><ul class="qa">' + l.slice().reverse().map(e => '<li><time>' + fmtDate(e.date) + '</time><b>' + esc(e.q) + '</b><p>' + esc(e.a) + '</p></li>').join('') + '</ul></details>';
}
// Ce que Claude reçoit : l'exercice tel que l'élève le voit aujourd'hui, ses notes et ses questions passées.
function askContext(id){
  const it = C.BY_ID[id], bo = C.BOSSES[id], L = [];
  if(it){
    const b = blockOf(it), inS = !!(S && S.itemId === id && S.kind === 'prog');
    const done = D.done[id] || 0, review = inS ? S.review : D.status(id) === 2;
    L.push('Monde ' + b.id + ' — ' + b.title, 'Exercice : ' + it.label,
      'Où il en est : ' + (review ? 'exercice acquis, séance de révision' : 'séance ' + (inS ? S.n : done + 1) + ' sur ' + D.target(id)) + (inS && S.duel ? ' (duel différé : il refait sa toute première séance)' : ''),
      'Consigne de cette séance : ' + (inS ? S.brief : C.briefFor(D, it, review).text));
    if(it.fini) L.push("C'est fini quand : " + it.fini);
    L.push('Médium : ' + it.medium + (it.mediumWhy ? ' (' + it.mediumWhy + ')' : ''), "Règles de l'exercice :\n- " + it.rules.join('\n- '), 'Théorie : ' + it.theory);
    if(it.book) L.push('Lecture conseillée : ' + it.book.replace(/<[^>]+>/g, ''));
    if(inS && S.poseSec) L.push('Minuteur de poses : ' + poseLabel(S.poseSec) + ' par pose.');
  } else if(bo){
    const ph = S && S.itemId === id ? S.phase : (D.bossPhases[id] || 0);
    L.push('Épreuve de fin du monde ' + bo.blockId + ' : ' + bo.label, 'Durée prévue : ' + bo.min + ' min', 'Consigne : ' + bo.brief);
    if(bo.phases) L.push('Étapes : ' + bo.phases.map((p, i) => p.label + ' (' + p.min + ' min' + (i < ph ? ', faite' : '') + ') : ' + p.brief).join(' | '));
    L.push('Médium : ' + bo.medium);
    if(bo.criteria) L.push('Critères de réussite :\n- ' + bo.criteria.join('\n- '));
  }
  const notes = D.live.filter(e => e.itemId === id && e.note && e.note.trim()).slice(-5);
  if(notes.length) L.push('Ses notes des séances précédentes :\n- ' + notes.map(e => e.date + ' : ' + e.note.trim()).join('\n- '));
  const prev = ((D.qa && D.qa[id]) || []).slice(-3);
  if(prev.length) L.push('Questions déjà posées sur cet exercice (ne te répète pas) :\n- ' + prev.map(e => e.q).join('\n- '));
  return L.join('\n\n');
}
function openAsk(id){
  if(!ui.sample) return;
  const kind = C.BOSSES[id] ? 'boss' : 'prog';
  if(!ui.chat || ui.chat.id !== id) ui.chat = { id, kind, msgs: [] };
  renderAsk();
  const t = $('askText'); if(t && !ui.chat.msgs.length) t.focus();
}
function renderAsk(){
  const c = ui.chat, it = C.BY_ID[c.id] || C.BOSSES[c.id], busy = !!c.busy;
  let h = '<h3>Question sur l\'exercice</h3><p class="meta">' + esc(it.label) + '</p>';
  c.msgs.forEach((m, i) => { h += '<div class="ask-q">' + esc(m.q) + '</div><div class="ask-a' + (m.err ? ' err' : m.a ? '' : ' wait') + '" id="askA' + i + '">' + esc(m.err || m.a || 'Claude réfléchit…') + '</div>'; });
  if(!c.msgs.length) h += '<p class="muted" style="margin-top:8px">Claude reçoit la consigne du jour, le critère de fin et tes notes sur cet exercice.</p><div class="chips" style="margin-top:10px">' + ASK_SUGGEST[c.kind].map(q => '<button class="chip plain" data-act="ask-suggest" data-q="' + esc(q) + '">' + esc(q) + '</button>').join('') + '</div>';
  h += '<label class="f" for="askText">' + (c.msgs.length ? 'Autre question' : 'Ta question') + '</label><textarea id="askText" maxlength="600"' + (busy ? ' disabled' : '') + '></textarea>'
    + '<div class="row" style="margin-top:12px"><button class="btn small" data-act="ask-send"' + (busy ? ' disabled' : '') + '>Envoyer</button><button class="btn ghost small" data-act="ask-close">Fermer</button></div>';
  sheet(h);
  const last = $('askA' + (c.msgs.length - 1)); if(last && last.scrollIntoView) last.scrollIntoView({ block: 'nearest' });
}
function closeAsk(){ if(ui.chat && ui.chat.ctrl){ try { ui.chat.ctrl.abort(); } catch(e){} } if(ui.chat) ui.chat.busy = false; sheet(''); }
async function sendAsk(){
  const c = ui.chat, t = $('askText'); if(!c || c.busy || !t) return;
  const q = t.value.trim(); if(!q){ t.focus(); return; }
  // Claude n'a pas de mémoire : on renvoie tout l'échange, consignes et contexte dans le premier message.
  const head = ASK_RULES + '\n\n--- Exercice ---\n' + askContext(c.id) + '\n\n--- Question ---\n';
  c.msgs = c.msgs.filter(m => m.a);
  const msgs = [];
  c.msgs.forEach((m, i) => { msgs.push({ role: 'user', content: (i === 0 ? head : '') + m.q }, { role: 'assistant', content: m.a }); });
  msgs.push({ role: 'user', content: (msgs.length ? '' : head) + q });
  const m = { q, a: '' }; c.msgs.push(m); c.busy = true; c.ctrl = new AbortController();
  renderAsk();
  const idx = c.msgs.length - 1;
  try {
    const r = await ui.sample(msgs, { signal: c.ctrl.signal, cache: false, onText: ({ text }) => { m.a = text; const el = $('askA' + idx); if(el){ el.textContent = text; el.className = 'ask-a'; } } });
    m.a = ((r && r.text) || m.a || '').trim();
    if(!m.a) throw { code: 'empty' };
    const now = new Date();
    store.entries.push(newEntry({ kind: 'qa', itemId: c.id, date: today(), time: String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0'), q, a: m.a }));
    recompute(); saveLocal(); push(); if(!S) render();
  } catch(e){
    const code = e && e.code;
    if(code === 'aborted' || (e && e.name === 'AbortError') || (c.ctrl && c.ctrl.signal.aborted)){ c.busy = false; c.msgs = c.msgs.filter(x => x.a); return; }
    m.a = '';
    if(code === 'not_granted'){ ui.sample = null; m.err = 'Les questions à Claude ne sont pas autorisées ici. Tu peux les réactiver depuis le menu Permissions de la page.'; }
    else if(code === 'rate_limited') m.err = 'Trop de questions en peu de temps : réessaie dans une minute.';
    else m.err = (e && e.text ? e.text + '\n\n' : '') + 'Pas de réponse complète pour l\'instant. Réessaie dans un moment.';
  }
  c.busy = false;
  if($('sheet').innerHTML) renderAsk();
  if(!ui.sample){ if(S) renderS(); else render(); }
}

// ---------- séance ----------
function armAudio(){ try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if(actx.state === 'suspended') actx.resume(); } catch(e){} }
function beep(n){ try { if(navigator.vibrate) navigator.vibrate([200, 120, 200]); } catch(e){} if(!actx) return; try { for(let i = 0; i < n; i++){ const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + i * 0.32; o.frequency.value = 880; o.connect(g); g.connect(actx.destination); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24); o.start(t); o.stop(t + 0.26); } } catch(e){} }
function beepPose(){ try { if(navigator.vibrate) navigator.vibrate(140); } catch(e){} if(!actx) return; try { const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime; o.frequency.value = 660; o.connect(g); g.connect(actx.destination); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2); o.start(t); o.stop(t + 0.22); } catch(e){} }
async function lockScreen(){ try { if(navigator.wakeLock && !wakeLock){ wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch(e){ wakeLock = null; } }
function unlockScreen(){ try { if(wakeLock) wakeLock.release(); } catch(e){} wakeLock = null; }
function persistS(){ if(S && ['warm','count','run','feedback'].includes(S.stage)){ S.savedAt = Date.now(); lsSet(LS_SESSION, S); } else lsSet(LS_SESSION, null); }
const elapsedMs = () => S.elapsed + (S.runStart ? Date.now() - S.runStart : 0);
const minutesDone = () => Math.max(1, Math.round((S.elapsed + (S.warmMs || 0)) / 60000));
function fmtClock(ms, up){ const s = up ? Math.floor(ms / 1000) : Math.ceil(Math.max(0, ms) / 1000); const m = Math.floor(s / 60); return (m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); }

function begin(o){
  sheet('');
  S = Object.assign({ stage: 'brief', elapsed: 0, warmMs: 0, runStart: null, warm: false }, o);
  if(S.kind !== 'boss'){ const k = poseKey(); const mem = (store.local.poses || {})[k]; S.poseSec = mem != null ? mem : (S.kind === 'prog' ? (POSE_DEFAULT[S.itemId] || 0) : S.kind === 'micro' && /\b30 ?s\b/.test(S.brief || '') ? 30 : 0); }
  S.before = { elan: D.elan, doneToday: D.doneToday, returning: D.returning, status: S.itemId && C.BY_ID[S.itemId] ? D.status(S.itemId) : null, unlocked: P.BLOCKS.filter(b => D.blockUnlocked(b)).length };
  renderS();
}
function startProg(id, opt){
  const it = C.BY_ID[id]; opt = opt || {};
  const review = opt.review != null ? opt.review : D.status(id) === 2;
  const brief = opt.duel ? { text: it.tips[0], extra: false } : C.briefFor(D, it, review);
  const q = C.questionFor(D, 'prog', id);
  begin({ kind: 'prog', itemId: id, review: !!review, duel: !!opt.duel, planned: it.min, warm: !D.doneToday, brief: brief.text, extra: brief.extra, n: (D.done[id] || 0) + 1, q: q.q, qNote: q.note || null, drill: P.WARMUP.drills[C.hash(today()) % P.WARMUP.drills.length] });
}
// Exercices où le minuteur de poses est proposé d'emblée (secondes par pose). Ailleurs : désactivé, mais réglable.
const POSE_DEFAULT = { '1-1': 60, '1-2': 120, '4-1': 60 };
const POSE_CHOICES = [0, 30, 60, 120, 300];
function poseKey(){ return S.kind === 'prog' ? S.itemId : S.kind; }
function poseLabel(sec){ return sec < 60 ? sec + ' s' : (sec / 60) + ' min'; }
function startMicro(){ begin({ kind: 'micro', planned: 10, brief: P.MICRO_DRILLS[C.hash(today() + D.totals.micro) % P.MICRO_DRILLS.length] }); }
function startFree(){ begin({ kind: 'free', planned: 0, category: 'croquis', tags: [] }); }
function startBoss(id){
  const bo = C.BOSSES[id], ph = D.bossPhases[id] || 0, p = bo.phases ? bo.phases[Math.min(ph, bo.phases.length - 1)] : null;
  begin({ kind: 'boss', itemId: id, phase: ph, planned: p ? p.min : bo.min, brief: p ? p.brief : bo.brief, checks: [] });
}
function go(stage){
  const now = Date.now();
  if(stage === 'warm'){ S.warmStart = now; S.warmEnd = now + P.WARMUP.min * 60000; }
  if(stage === 'count'){ if(S.stage === 'warm') S.warmMs = Math.min(now, S.warmEnd) - S.warmStart; S.countEnd = now + 3000; }
  if(stage === 'run'){ S.runStart = now; if(S.planned) { if(S.left == null) S.left = S.planned * 60000; S.endAt = now + S.left; } if(S.poseSec && S.poseN == null){ S.poseN = 1; S.poseStart = S.elapsed; } }
  if(stage === 'feedback' && S.stage === 'warm') S.warmMs = Math.min(now, S.warmEnd) - S.warmStart;
  if(stage === 'feedback' && S.runStart){ S.elapsed += Math.min(now, S.planned ? S.endAt : now) - S.runStart; S.runStart = null; S.left = 0; }
  S.stage = stage; persistS(); renderS();
}
function pauseS(){ const now = Date.now(); S.elapsed += now - S.runStart; S.runStart = null; if(S.planned) S.left = Math.max(0, S.endAt - now); persistS(); renderS(); }
function resumeS(){ const now = Date.now(); S.runStart = now; if(S.planned) S.endAt = now + S.left; persistS(); renderS(); }
function closeS(){ S = null; lsSet(LS_SESSION, null); clearInterval(ticker); ticker = null; unlockScreen(); $('overlay').innerHTML = ''; render(); }

function tick(){
  if(!S) return;
  const now = Date.now(), c = $('clock');
  if(S.stage === 'warm'){ if(now >= S.warmEnd){ beep(1); go('count'); return; } if(c) c.textContent = fmtClock(S.warmEnd - now); }
  else if(S.stage === 'count'){ if(now >= S.countEnd){ go('run'); return; } if(c) c.textContent = Math.max(1, Math.ceil((S.countEnd - now) / 1000)); }
  else if(S.stage === 'run'){
    if(S.planned && S.runStart && now >= S.endAt){ beep(3); go('feedback'); return; }
    if(c) c.textContent = S.planned ? fmtClock(S.runStart ? S.endAt - now : S.left) : fmtClock(elapsedMs(), true);
    if(S.poseSec && S.poseN){
      const pm = S.poseSec * 1000, e = elapsedMs();
      if(e - S.poseStart >= pm){ const k = Math.floor((e - S.poseStart) / pm); S.poseN += k; S.poseStart += k * pm; beepPose(); persistS(); const n = $('poseN'); if(n) n.textContent = 'Pose ' + S.poseN; const box = document.querySelector('.over'); if(box){ box.classList.remove('flash'); void box.offsetWidth; box.classList.add('flash'); } }
      const pc = $('poseClock'); if(pc) pc.textContent = fmtClock(pm - (e - S.poseStart));
    }
    if(S.runStart && now - (S.savedAt || 0) > 10000) persistS();
  }
}
function sTitle(){ return S.kind === 'prog' ? C.BY_ID[S.itemId].label : S.kind === 'boss' ? C.BOSSES[S.itemId].label + (C.BOSSES[S.itemId].phases ? ' · ' + C.BOSSES[S.itemId].phases[Math.min(S.phase, C.BOSSES[S.itemId].phases.length - 1)].label : '') : S.kind === 'micro' ? 'Dix minutes' : 'Pratique libre'; }
function sEyebrow(){
  if(S.kind === 'prog'){ const it = C.BY_ID[S.itemId]; return 'Monde ' + it.blockId + ' · ' + (S.duel ? 'Duel différé' : S.review ? 'Révision' : 'Séance ' + S.n + ' sur ' + Math.max(S.n, D.target(S.itemId))); }
  return S.kind === 'boss' ? 'Épreuve du monde ' + C.BOSSES[S.itemId].blockId : S.kind === 'micro' ? 'Micro-séance' : 'Hors programme';
}
function renderS(){
  if(!S){ $('overlay').innerHTML = ''; return; }
  const timed = ['warm','count','run'].includes(S.stage);
  if(timed){ lockScreen(); if(!ticker) ticker = setInterval(tick, 250); } else { clearInterval(ticker); ticker = null; unlockScreen(); }
  const bar = '<div class="bar"><div class="eyebrow red">' + esc(S.stage === 'warm' ? 'Échauffement · ' + P.WARMUP.label : sEyebrow()) + '</div>' + (S.stage === 'done' ? '' : '<button class="x" data-act="s-close" aria-label="Fermer la séance">' + svgIcon('close', 22) + '</button>') + '</div>';
  let h = '';
  const it = S.kind === 'prog' ? C.BY_ID[S.itemId] : null, bo = S.kind === 'boss' ? C.BOSSES[S.itemId] : null;
  const fini = it && it.fini ? '<div class="fini"><b>C\'est fini quand</b>' + esc(it.fini) + '</div>' : '';
  if(S.stage === 'brief'){
    h = bar + '<h2>' + esc(sTitle()) + '</h2>';
    if(S.kind === 'free'){
      h += '<p class="brief">Dessine ce que tu veux. Ce temps compte pour ton élan et ton total, pas pour le programme.</p><label class="f">Durée</label><div class="chips">' + [[0,'Chrono libre'],[15,'15 min'],[30,'30 min'],[45,'45 min']].map(d => '<button class="chip' + (S.planned === d[0] ? ' on' : '') + '" data-act="s-dur" data-m="' + d[0] + '">' + d[1] + '</button>').join('') + '</div>';
    } else {
      if(S.duel) h += '<p class="brief" style="margin-bottom:8px"><b>Refais ta toute première séance, sans regarder l\'ancien dessin.</b> À la fin, sors celui du ' + fmtDate(D.first[S.itemId]) + ' et compare.</p>';
      else if(S.extra) h += '<div class="eyebrow" style="margin-bottom:4px">' + (S.review ? 'Révision' : 'Approfondissement') + '</div>';
      h += '<p class="brief">' + esc(S.brief) + '</p>' + fini;
      if(S.qNote) h += '<div class="lastnote"><b>La dernière fois, tu notais</b>' + esc(S.qNote) + '</div>';
      const med = it ? it.medium + (it.mediumWhy ? ' : ' + it.mediumWhy : '') : bo ? (bo.phases ? bo.phases[Math.min(S.phase, bo.phases.length - 1)].medium : bo.medium) : '';
      if(med) h += '<p class="meta" style="margin:10px 0">' + svgIcon('pencil', 13) + ' ' + esc(med) + '</p>';
      if(it) h += '<details><summary>Règles de l\'exercice</summary><ul style="margin:0 0 10px;padding-left:18px;font-size:14.5px">' + it.rules.map(r => '<li>' + esc(r) + '</li>').join('') + '</ul></details>';
      if(bo && bo.criteria) h += '<details><summary>Critères de réussite</summary><ul style="margin:0 0 10px;padding-left:18px;font-size:14.5px">' + bo.criteria.map(r => '<li>' + esc(r) + '</li>').join('') + '</ul></details>';
      if(it){
        const durs = [it.min].concat(it.ext ? [it.ext] : []);
        h += '<label class="f">Réglages</label><div class="chips">' + durs.map(m => '<button class="chip' + (S.planned === m ? ' on' : '') + '" data-act="s-dur" data-m="' + m + '">' + m + ' min</button>').join('')
          + '<button class="chip' + (S.warm ? ' on' : '') + '" data-act="s-warm" aria-pressed="' + S.warm + '">' + (S.warm ? svgIcon('check', 14) : '') + 'Échauffement 5 min</button></div>';
      }
    }
    if(S.kind !== 'boss') h += '<label class="f">Minuteur de poses</label><div class="chips">' + POSE_CHOICES.map(v => '<button class="chip' + (S.poseSec === v ? ' on' : '') + '" data-act="s-pose" data-v="' + v + '">' + (v ? poseLabel(v) : 'Sans') + '</button>').join('') + '</div>' + (S.poseSec ? '<p class="meta" style="margin-top:6px">Bip et vibration à chaque changement de pose, ' + poseLabel(S.poseSec) + ' par pose.</p>' : '');
    if(S.kind === 'prog' || S.kind === 'boss') h += '<div style="margin-top:14px">' + askChip(S.itemId, 'Une question sur la consigne ?') + '</div>';
    h += '<div class="foot"><button class="btn" data-act="s-go">' + svgIcon('play', 18) + 'Commencer' + (S.planned ? ' · ' + S.planned + ' min' : '') + '</button></div>';
  } else if(S.stage === 'warm'){
    h = bar + '<div class="clock" id="clock">' + fmtClock(S.warmEnd - Date.now()) + '</div><p class="brief" style="margin-top:14px">' + esc(S.drill || P.WARMUP.drills[0]) + '</p><ul style="padding-left:18px;font-size:14.5px;color:var(--graphite-soft)">' + P.WARMUP.rules.map(r => '<li>' + esc(r) + '</li>').join('') + '</ul><div class="foot"><button class="btn ghost" data-act="s-skip">Passer l\'échauffement</button></div>';
  } else if(S.stage === 'count'){
    h = bar + '<div class="center" style="margin:auto 0"><div class="eyebrow">Crayon en main</div><div class="clock count" id="clock">3</div></div>';
  } else if(S.stage === 'run'){
    const paused = !S.runStart;
    if(S.poseSec && S.poseN){
      const pm = S.poseSec * 1000, total = S.planned ? fmtClock(paused ? S.left : S.endAt - Date.now()) : fmtClock(elapsedMs(), true);
      h = bar + '<div class="center"><div class="pose-n" id="poseN">Pose ' + S.poseN + '</div><div class="clock pose' + (paused ? ' paused' : '') + '" id="poseClock">' + fmtClock(pm - (elapsedMs() - S.poseStart)) + '</div><div class="total">' + (paused ? 'en pause · ' : '') + (S.planned ? 'séance ' : 'chrono ') + '<span id="clock">' + total + '</span></div></div>'
        + (S.brief ? '<p class="brief" style="margin-top:18px;font-size:15.5px">' + esc(S.brief) + '</p>' : '') + fini
        + '<div class="foot stack"><div class="row"><button class="btn blue grow" data-act="' + (paused ? 's-resume' : 's-pause') + '">' + (paused ? 'Reprendre' : 'Pause') + '</button><button class="btn ghost" style="width:auto" data-act="s-nextpose"' + (paused ? ' disabled' : '') + '>Pose suivante</button></div>'
        + '<div class="row"><button class="btn ghost grow" data-act="s-finish">J\'ai fini</button>' + (S.kind === 'prog' || S.kind === 'boss' ? askChip(S.itemId, 'Question') : '') + '</div></div>';
    } else
    h = bar + '<div class="center"><div class="clock' + (paused ? ' paused' : '') + '" id="clock">' + (S.planned ? fmtClock(paused ? S.left : S.endAt - Date.now()) : fmtClock(elapsedMs(), true)) + '</div><div class="meta">' + (paused ? 'en pause' : S.planned ? esc(sTitle()) : 'chrono libre') + '</div></div>'
      + (S.brief ? '<p class="brief" style="margin-top:18px;font-size:15.5px">' + esc(S.brief) + '</p>' : '') + fini
      + '<div class="foot stack"><div class="row"><button class="btn blue grow" data-act="' + (paused ? 's-resume' : 's-pause') + '">' + (paused ? 'Reprendre' : 'Pause') + '</button>' + (S.planned ? '<button class="btn ghost" style="width:auto" data-act="s-plus">+5 min</button>' : '') + '</div><div class="row"><button class="btn ghost grow" data-act="s-finish">J\'ai fini</button>' + (S.kind === 'prog' || S.kind === 'boss' ? askChip(S.itemId, 'Question') : '') + '</div></div>';
  } else if(S.stage === 'feedback'){
    const min = minutesDone();
    h = bar + '<h2>' + plural(min, 'minute') + ' dessinée' + (min > 1 ? 's' : '') + '.</h2><p class="muted">' + esc(sTitle()) + (S.poseN ? ' · ' + plural(S.poseN, 'pose') + ' de ' + poseLabel(S.poseSec) : '') + (S.warmMs > 30000 ? ' · échauffement compris' : '') + '</p>';
    if(S.kind === 'prog'){
      const Q = C.QUESTIONS[S.q];
      if(S.q === 'follow') h += '<div class="lastnote" style="margin-top:16px"><b>La dernière fois, tu voulais</b>' + esc(S.qNote) + '</div>';
      h += '<label class="f">' + esc(Q.text) + '</label><div class="opts three">' + Q.opts.map(o => '<button class="opt' + (S.a === o[0] ? ' on' : '') + '" data-act="s-ans" data-a="' + o[0] + '">' + o[1] + '</button>').join('') + '</div>';
    } else if(S.kind === 'boss'){
      h += '<label class="f">Coche ce qui tient</label>' + (bo.criteria || []).map((c, i) => '<button class="check' + (S.checks.includes(i) ? ' on' : '') + '" data-act="s-check" data-i="' + i + '"><span class="box">' + (S.checks.includes(i) ? svgIcon('check', 14) : '') + '</span><span>' + esc(c) + '</span></button>').join('');
    } else if(S.kind === 'free'){
      h += '<label class="f">Type</label><div class="chips">' + P.FREE_CATEGORIES.map(c => '<button class="chip' + (S.category === c.id ? ' on' : '') + '" data-act="s-cat" data-c="' + c.id + '">' + esc(c.label) + '</button>').join('') + '</div>'
        + '<label class="f">Sur quoi as-tu travaillé ?</label><div class="chips">' + P.FREE_TAGS.map(t => '<button class="chip plain' + (S.tags.includes(t) ? ' on' : '') + '" data-act="s-tag" data-t="' + esc(t) + '">' + esc(t) + '</button>').join('') + '</div>';
    }
    if(S.kind === 'prog' || S.kind === 'boss') h += '<div style="margin-top:12px">' + askChip(S.itemId, 'Un doute ? Pose la question') + '</div>';
    if(S.kind !== 'micro') h += '<label class="f" for="sNote">' + (S.kind === 'prog' ? 'Pour la prochaine fois (facultatif)' : 'Note (facultatif)') + '</label><textarea id="sNote" maxlength="400" placeholder="' + (S.kind === 'prog' ? 'Une chose à travailler, une question…' : '') + '">' + esc(S.note || '') + '</textarea>';
    h += '<div class="foot stack">' + (S.kind === 'boss' ? '<button class="btn" data-act="s-save" data-pass="1">' + svgIcon('medal', 18) + 'Épreuve réussie</button><button class="btn ghost" data-act="s-save" data-pass="0">À retenter plus tard</button>' : '<button class="btn" data-act="s-save">Enregistrer</button>')
      + (S.planned ? '<button class="chip plain" style="align-self:center" data-act="s-more">Encore 5 minutes</button>' : '') + '</div>';
  } else if(S.stage === 'done'){
    const r = S.result;
    h = bar + '<div class="center" style="margin:auto 0"><div class="lc-streak active" style="display:inline-flex;margin-bottom:14px"><span class="lcs-flame">' + flameSvg(30, false) + '</span><span class="lcs-n" style="font-size:24px">' + D.elan + '</span></div>'
      + '<h2>' + (r.gain ? 'Élan : ' + D.elan + '.' : 'C\'est noté.') + '</h2><p class="muted">' + (r.back ? 'La reprise est faite, c\'était le plus dur.' : r.gain ? '+1 pour aujourd\'hui.' : 'L\'élan du jour était déjà compté.') + '</p>'
      + (r.acquired ? '<div class="fini" style="text-align:left;border-color:var(--acquis)"><b style="color:var(--acquis)">Compétence acquise</b>' + esc(sTitle()) + '</div>' : '')
      + (r.bossPass ? '<div class="fini" style="text-align:left;border-color:var(--acquis)"><b style="color:var(--acquis)">Épreuve réussie</b>' + esc(sTitle()) + '</div>' : '')
      + (r.world ? '<div class="fini" style="text-align:left"><b>Nouveau monde ouvert</b>Monde ' + r.world.id + ' · ' + esc(r.world.title) + '</div>' : '')
      + (r.milestone ? '<div class="lastnote" style="text-align:left"><b>' + r.milestone.n + (r.milestone.n > 1 ? ' séances' : 're séance') + ' · ' + esc(r.milestone.title) + '</b>' + esc(r.milestone.text) + '</div>' : '')
      + '</div><div class="foot"><button class="btn" data-act="s-end">Terminer</button></div>';
  }
  $('overlay').innerHTML = '<div class="over" role="dialog" aria-modal="true" aria-label="Séance"><div class="in">' + h + '</div></div>';
}
function saveSession(pass){
  const ta = $('sNote'); const note = ta ? ta.value.trim() : '';
  const now = new Date();
  const e = { date: today(), time: String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0'), kind: S.kind, minutes: minutesDone(), planned: S.planned || null, note };
  if(S.kind === 'prog'){ e.itemId = S.itemId; e.q = S.q; e.a = S.a || null; if(S.q === 'feel') e.feel = S.a || null; if(S.duel) e.duel = 1; if(S.review) e.review = 1; }
  if(S.kind === 'boss'){ e.itemId = S.itemId; e.phase = S.phase; e.pass = pass ? 1 : 0; e.checks = S.checks.length; }
  if(S.kind === 'free'){ e.category = S.category; e.tags = S.tags; }
  if(S.poseSec && S.poseN){ e.poses = S.poseN; e.poseSec = S.poseSec; }
  const b = S.before;
  store.entries.push(newEntry(e)); recompute();
  const ms = C.milestoneDue(D, store.prefs);
  if(ms) setPrefs({ milestonesSeen: (store.prefs.milestonesSeen || []).concat(P.MILESTONES.filter(m => m.n <= D.totals.sessions).map(m => m.n)).filter((v, i, a) => a.indexOf(v) === i) });
  const unlocked = P.BLOCKS.filter(x => D.blockUnlocked(x));
  S.result = { gain: !b.doneToday, back: !!b.returning, acquired: S.kind === 'prog' && b.status < 2 && D.status(S.itemId) === 2,
    bossPass: S.kind === 'boss' && pass && D.bossDone(C.BOSSES[S.itemId]), world: unlocked.length > b.unlocked ? unlocked[unlocked.length - 1] : null, milestone: ms };
  S.stage = 'done'; lsSet(LS_SESSION, null);
  saveLocal(); push(); renderS();
}

// ---------- actions ----------
const A = {
  tab(d){ ui.tab = d.tab; ui.open = null; if(d.tab !== 'theory') ui.theoryFocus = null; render(); window.scrollTo(0, 0); },
  elan(){ sheet('<h3>Élan : ' + D.elan + '</h3><div class="stack"><p>Chaque jour où tu dessines ajoute 1, même dix minutes. Un jour sans dessin en retire ' + C.ELAN_LOSS + ', sans jamais descendre sous zéro.</p><p class="muted">Ta meilleure série reste ' + plural(D.bestStreak, 'jour') + ' de suite' + (D.streak > 1 ? ' ; série en cours : ' + D.streak + '.' : '.') + '</p><button class="btn ghost small" data-act="close-sheet">Fermer</button></div>'); },
  'start-pick'(){ const p = getPick(); if(!p) return; armAudio(); if(p.kind === 'boss') startBoss(p.id); else startProg(p.id, { review: p.review }); },
  reroll(){ const p = store.local.pick; makePick(((p && p.salt) || 0) + 1, p && p.id); render(); },
  choose(){ chooseSheet(); },
  micro(){ armAudio(); startMicro(); },
  free(){ armAudio(); startFree(); },
  'start-item'(d){ armAudio(); startProg(d.id); },
  boss(d){ armAudio(); startBoss(d.id); },
  duel(d){ armAudio(); startProg(d.id, { duel: true, review: true }); },
  'duel-later'(d){ sheet(''); const du = store.prefs.duel || {}; setPrefs({ duel: { declined: du.declined || [], snoozed: Object.assign({}, du.snoozed, { [d.id]: C.addDays(today(), 14) }) } }); commit(); toast('Reproposé dans deux semaines'); },
  'duel-no'(d){ sheet(''); const du = store.prefs.duel || {}; setPrefs({ duel: { snoozed: du.snoozed || {}, declined: (du.declined || []).concat([d.id]) } }); commit(); },
  'edit-intent'(){ const it = store.prefs.intention || {};
    sheet('<h3>Mon moment pour dessiner</h3><p class="muted">Un moment fixe, accroché à une habitude : c\'est ce qui tient le mieux.</p><label class="f" for="iAfter">Après…</label><input type="text" id="iAfter" maxlength="60" placeholder="mon café du matin" value="' + esc(it.after || '') + '"><label class="f" for="iPlace">Où</label><input type="text" id="iPlace" maxlength="60" placeholder="à mon bureau" value="' + esc(it.place || '') + '"><div class="row" style="margin-top:14px"><button class="btn small" data-act="save-intent">Enregistrer</button><button class="btn ghost small" data-act="close-sheet">Annuler</button></div>');
    const el = $('iAfter'); if(el) el.focus(); },
  'duel-open'(d){ const it = C.BY_ID[d.id];
    sheet('<h3>Duel différé</h3><p><b>' + esc(it.label) + '</b></p><p class="muted" style="margin-top:6px">Ta première séance date du ' + fmtDate(D.first[d.id]) + '. Refais-la aujourd\'hui sans regarder l\'ancien dessin, puis pose les deux côte à côte.</p><div class="stack" style="margin-top:14px"><button class="btn" data-act="duel" data-id="' + d.id + '">' + svgIcon('hourglass', 18) + 'Relever le duel</button><button class="btn ghost" data-act="duel-later" data-id="' + d.id + '">Plus tard (dans deux semaines)</button><button class="btn ghost" data-act="duel-no" data-id="' + d.id + '">Non merci</button></div>'); },
  'node-open'(d){ ui.tab = 'map'; ui.open = d.id; render(); const el = $('detail'); if(el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); },
  'reroll-close'(){ sheet(''); A.reroll(); },
  'save-intent'(){ setPrefs({ intention: { after: $('iAfter').value.trim(), place: $('iPlace').value.trim() } }); sheet(''); commit(); },
  resume(){
    S = ui.resume; ui.resume = null; armAudio(); const now = Date.now();
    if(S.stage === 'run' && S.runStart){
      if(S.planned){ if(now >= S.endAt){ S.elapsed += S.endAt - S.runStart; S.runStart = null; S.left = 0; S.stage = 'feedback'; } }   // sinon le minuteur a simplement continué
      else if(now - S.savedAt > 600000){ S.elapsed += Math.max(0, S.savedAt - S.runStart); S.runStart = null; }                       // chrono libre : arrêté à la dernière trace
    }
    if(S.stage === 'warm' && now >= S.warmEnd){ S.warmMs = S.warmEnd - S.warmStart; S.stage = 'count'; }
    if(S.stage === 'count') S.countEnd = now + 3000;
    renderS();
  },
  'drop-resume'(){ ui.resume = null; lsSet(LS_SESSION, null); render(); },
  node(d){ ui.open = ui.open === d.id ? null : d.id; render(); const el = $('detail'); if(el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); },
  target(d){ const t = Object.assign({}, store.prefs.targets); t[d.id] = Math.max(1, Math.min(10, D.target(d.id) + Number(d.d))); setPrefs({ targets: t }); commit(); },
  'theory-of'(d){ ui.tab = 'theory'; ui.theoryFocus = d.id; ui.open = null; render(); const el = $('th-' + d.id); if(el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); },
  week(d){ ui.weekOff = Number(d.o); render(); },
  'copy-week'(){ const t = $('weekText').textContent; (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Résumé copié'), () => toast('Copie impossible ici : sélectionne le texte')); },
  'journal-more'(){ ui.journalN += 30; render(); },
  del(d){ const e = store.entries.find(x => x.id === d.id); if(!e) return; sheet('<h3>Supprimer cette séance ?</h3><p class="muted">' + esc(entryLabel(e)) + ' · ' + fmtDate(e.date) + '. Elle ne comptera plus dans ta progression.</p><div class="row" style="margin-top:14px"><button class="btn small" data-act="del-yes" data-id="' + esc(e.id) + '">Supprimer</button><button class="btn ghost small" data-act="close-sheet">Garder</button></div>'); },
  'del-yes'(d){ const i = store.entries.findIndex(x => x.id === d.id); if(i >= 0){ const e = store.entries[i]; store.entries[i] = { id: e.id, date: e.date, kind: e.kind, del: 1, u: Date.now() }; } sheet(''); store.local.pick = null; commit(); toast('Séance supprimée'); },
  async export(){
    const text = JSON.stringify(C.exportData(store.entries, store.prefs, D), null, 1), name = 'fondamentaux-dessin-' + today() + '.json';
    try { const dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null;
      if(dl){ await dl.save({ filename: name, data: text }); toast('Sauvegarde enregistrée'); return; }
    } catch(e){ toast('Export annulé'); return; }
    try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); toast('Sauvegarde téléchargée'); }
    catch(e){ sheet('<h3>Ta sauvegarde</h3><p class="muted">Copie ce texte et garde-le dans une note.</p><textarea readonly style="min-height:200px;font-family:var(--mono);font-size:12px">' + esc(text) + '</textarea><div style="margin-top:12px"><button class="btn ghost small" data-act="close-sheet">Fermer</button></div>'); }
  },
  'import-open'(){ importSheet(); },
  async 'import-do'(){
    const f = $('impFile').files && $('impFile').files[0]; let text = $('impText').value.trim();
    try { if(f) text = await f.text(); if(!text) return importSheet('Choisis un fichier ou colle le contenu de la sauvegarde.');
      const n = applyImport(text); sheet(''); toast(n > 0 ? plural(n, 'séance') + ' importée' + (n > 1 ? 's' : '') : 'Tout y était déjà'); }
    catch(e){ importSheet(e.message || 'Import impossible.'); }
  },
  seed(){ try { const n = applyImport(ui.seed.text); toast(plural(n, 'séance') + ' récupérée' + (n > 1 ? 's' : '')); } catch(e){ toast('Récupération impossible : passe par Suivi › Importer'); } },
  'close-sheet'(){ closeAsk(); },
  'sheet-bg'(d, el, ev){ if(ev.target === el) closeAsk(); },
  // séance
  's-dur'(d){ S.planned = Number(d.m); renderS(); },
  's-warm'(){ S.warm = !S.warm; renderS(); },
  's-go'(){ armAudio(); go(S.warm ? 'warm' : 'count'); },
  's-skip'(){ go('count'); },
  's-pause'(){ pauseS(); }, 's-resume'(){ resumeS(); },
  's-plus'(){ if(S.runStart) S.endAt += 300000; else S.left += 300000; persistS(); renderS(); },
  's-finish'(){ go('feedback'); },
  's-pose'(d){ S.poseSec = Number(d.v); store.local.poses = Object.assign({}, store.local.poses, { [poseKey()]: S.poseSec }); saveLocal(); renderS(); },
  's-nextpose'(){ if(!S.runStart) return; S.poseN++; S.poseStart = elapsedMs(); beepPose(); persistS(); renderS(); },
  ask(d){ armAudio(); openAsk(d.id); },
  'ask-suggest'(d){ const t = $('askText'); if(t){ t.value = d.q; t.focus(); } },
  'ask-send'(){ sendAsk(); },
  'ask-close'(){ closeAsk(); },
  's-more'(){ keepNote(); S.left = 300000; go('run'); },
  's-ans'(d){ keepNote(); S.a = S.a === d.a ? null : d.a; renderS(); },
  's-check'(d){ keepNote(); const i = Number(d.i); S.checks = S.checks.includes(i) ? S.checks.filter(x => x !== i) : S.checks.concat([i]); renderS(); },
  's-cat'(d){ keepNote(); S.category = d.c; renderS(); },
  's-tag'(d){ keepNote(); S.tags = S.tags.includes(d.t) ? S.tags.filter(x => x !== d.t) : S.tags.concat([d.t]); renderS(); },
  's-save'(d){ saveSession(d.pass === '1'); },
  's-end'(){ closeS(); },
  's-close'(){
    if(S.stage === 'brief'){ closeS(); return; }
    const drawn = S.elapsed + (S.runStart ? Date.now() - S.runStart : 0) + (S.warmMs || 0) >= 60000;
    sheet('<h3>Arrêter la séance ?</h3><div class="stack">' + (drawn && S.stage !== 'feedback' ? '<button class="btn" data-act="s-keep">Enregistrer ce que j\'ai dessiné</button>' : '') + '<button class="btn ghost" data-act="s-drop">Quitter sans enregistrer</button><button class="btn ghost" data-act="close-sheet">Continuer la séance</button></div>');
  },
  's-keep'(){ sheet(''); go('feedback'); },
  's-drop'(){ sheet(''); closeS(); },
};
function keepNote(){ const ta = $('sNote'); if(ta) S.note = ta.value; }
document.addEventListener('click', ev => {
  const el = ev.target.closest && ev.target.closest('[data-act]');
  if(!el || el.disabled) return;
  const fn = A[el.dataset.act]; if(fn) fn(el.dataset, el, ev);
});
document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible'){ if(S && ['warm','count','run'].includes(S.stage)){ lockScreen(); tick(); } else if(!S && D && D.today !== today()){ recompute(); render(); } } });

// ---------- démarrage ----------
(function init(){
  const saved = lsGet(LS);
  if(saved){ store.entries = Array.isArray(saved.entries) ? saved.entries : []; store.prefs = saved.prefs || {}; store.local = saved.local || {}; }
  // Première ouverture après la mise à jour : on reprend la progression de l'ancienne version, une seule fois.
  if(!store.local.migrated){
    let raw = null; try { raw = localStorage.getItem(LS_LEGACY); } catch(e){}
    if(raw){
      try { const r = C.parseImport(raw), before = store.entries.length;
        store.entries = C.mergeEntries(store.entries, r.entries);
        store.prefs = C.mergePrefs(Object.assign({}, r.prefs, { u: 1 }), store.prefs.u ? store.prefs : {});
        ui.migrated = store.entries.length - before; } catch(e){ ui.migrated = -1; }
      store.local.migrated = today(); saveLocal();
    }
  }
  const s = lsGet(LS_SESSION);
  if(s && s.savedAt && Date.now() - s.savedAt < 6 * 3600000 && (s.kind !== 'prog' || C.BY_ID[s.itemId]) && (s.kind !== 'boss' || C.BOSSES[s.itemId])) ui.resume = s; else lsSet(LS_SESSION, null);
  recompute(); render(); initSync();
  if(ui.migrated > 0) toast('Ta progression est reprise : ' + plural(ui.migrated, 'séance'));
  else if(ui.migrated === -1) toast('Ancienne sauvegarde illisible : importe ton export dans Suivi');
  if(window.claude && typeof window.claude.use === 'function') window.claude.use('sample').then(sm => { if(sm){ ui.sample = sm; if(!S || S.stage === 'done') render(); else renderS(); } }).catch(() => {});
})();
window.__fdd = { store, ui, get D(){ return D; }, get S(){ return S; }, A };
})();
