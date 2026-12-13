// Logique pure : aucune dépendance au DOM. Tout l'état affiché est dérivé du journal.
(function(root){
'use strict';
const P = root.PROGRAM;
const ITEMS = P.BLOCKS.flatMap(b => b.items);
const BY_ID = {}; ITEMS.forEach(i => { BY_ID[i.id] = i; });
const BOSSES = {};
P.BLOCKS.forEach(b => { if(b.boss){ b.boss.blockId = b.id; BOSSES[b.boss.id] = b.boss; } });
const UNLOCK_RATIO = 0.6;
const RETURN_GAP = 3;      // jours depuis la dernière séance avant l'écran de reprise (= deux jours manqués)
const LONG_BREAK = 7;      // au-delà : reprise « longue », avec le bilan de ce qui est acquis
const ELAN_LOSS = 2;       // points perdus par jour manqué

// ---------- dates ----------
function dkey(d){ return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); }
function parseKey(k){ const a = String(k).split('-').map(Number); return new Date(a[0], (a[1]||1)-1, a[2]||1); }
function addDays(k, n){ const d = parseKey(k); d.setDate(d.getDate()+n); return dkey(d); }
function daysBetween(a, b){ return Math.round((parseKey(b) - parseKey(a)) / 86400000); }
function mondayOf(k){ const d = parseKey(k); return addDays(k, -((d.getDay()+6)%7)); }
function fmtDuration(min){
  min = Math.round(min||0);
  if(min < 60) return min + ' min';
  const h = Math.floor(min/60), m = min % 60;
  return h + ' h' + (m ? ' ' + String(m).padStart(2,'0') : '');
}
function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function hash(str){ let h = 2166136261; for(let i=0;i<str.length;i++){ h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed){ let a = seed >>> 0; return function(){ a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- état dérivé ----------
function isHard(e){ return e.feel === 'hard' || (e.q === 'fini' && e.a === 'no') || (e.q === 'follow' && e.a === 'no'); }

function derive(entries, prefs, today){
  prefs = prefs || {};
  // les questions posées à Claude (kind 'qa') vivent dans le journal mais ne sont pas des séances
  const qa = {};
  entries.forEach(e => { if(e && !e.del && e.kind === 'qa' && e.itemId) (qa[e.itemId] = qa[e.itemId] || []).push(e); });
  Object.keys(qa).forEach(k => qa[k].sort((a,b) => (a.date + (a.time||'')) < (b.date + (b.time||'')) ? -1 : 1));
  const live = entries.filter(e => e && !e.del && e.date && e.kind !== 'qa').slice().sort((a,b) => (a.date + (a.time||'')) < (b.date + (b.time||'')) ? -1 : 1);
  const D = { today, live, qa, done:{}, first:{}, last:{}, pendingNote:{}, duelDone:{}, bossPhases:{}, days:{}, hardLast:{} };
  let minutes = 0, freeMin = 0, progMin = 0, micro = 0, free = 0, prog = 0, duels = 0;
  for(const e of live){
    D.days[e.date] = (D.days[e.date]||0) + 1;
    minutes += e.minutes || 0;
    if(e.kind === 'prog' && BY_ID[e.itemId]){
      prog++; progMin += e.minutes||0;
      D.done[e.itemId] = (D.done[e.itemId]||0) + 1;
      if(!D.first[e.itemId]) D.first[e.itemId] = e.date;
      D.last[e.itemId] = e;
      D.hardLast[e.itemId] = isHard(e);
      if(e.duel){ D.duelDone[e.itemId] = true; duels++; }
      if(e.q === 'follow' && e.a === 'yes') delete D.pendingNote[e.itemId];
      if(e.note && e.note.trim()) D.pendingNote[e.itemId] = e;
    } else if(e.kind === 'boss' && BOSSES[e.itemId]){
      prog++; progMin += e.minutes||0;
      if(e.pass) D.bossPhases[e.itemId] = (D.bossPhases[e.itemId]||0) + 1;
    } else if(e.kind === 'micro'){ micro++; freeMin += e.minutes||0; }
    else { free++; freeMin += e.minutes||0; }
  }
  const targets = prefs.targets || {};
  D.target = id => { const it = BY_ID[id]; const t = targets[id] != null ? targets[id] : (it ? it.reps : 1); return Math.max(1, Math.min(10, t)); };
  D.status = id => { const n = D.done[id]||0; return n >= D.target(id) ? 2 : (n > 0 ? 1 : 0); };
  D.bossNeeded = boss => (boss.phases && boss.phases.length) || 1;
  D.bossDone = boss => (D.bossPhases[boss.id]||0) >= D.bossNeeded(boss);
  D.blockAcquired = b => b.items.filter(it => D.status(it.id) === 2).length;
  D.blockComplete = b => D.blockAcquired(b) === b.items.length;
  D.blockUnlocked = b => { const prev = P.BLOCKS.find(x => x.id === b.id - 1); return !prev || D.blockAcquired(prev) >= Math.ceil(prev.items.length * UNLOCK_RATIO); };
  D.neededToUnlock = b => { const prev = P.BLOCKS.find(x => x.id === b.id - 1); return prev ? Math.max(0, Math.ceil(prev.items.length * UNLOCK_RATIO) - D.blockAcquired(prev)) : 0; };
  D.itemUnlocked = it => { const b = P.BLOCKS.find(x => x.id === it.blockId); if(!D.blockUnlocked(b)) return false; const i = b.items.indexOf(it); return i === 0 || D.status(b.items[i-1].id) > 0; };
  D.bossUnlocked = b => !!b.boss && D.blockComplete(b);

  // jours, élan, séries
  const keys = Object.keys(D.days).sort();
  D.dayKeys = keys;
  D.firstDay = keys[0] || null; D.lastDay = keys[keys.length-1] || null;
  D.gap = D.lastDay ? daysBetween(D.lastDay, today) : null;      // 0 = séance aujourd'hui
  D.doneToday = !!D.days[today];
  let elan = 0, best = 0, run = 0, comeback = false, prevKey = null;
  for(const k of keys){
    if(prevKey){
      const miss = daysBetween(prevKey, k) - 1;
      if(miss > 0){ elan = Math.max(0, elan - ELAN_LOSS * miss); run = 0; if(miss >= 5) comeback = true; }
    }
    elan++; run++; if(run > best) best = run; prevKey = k;
  }
  if(D.lastDay && D.gap > 1) elan = Math.max(0, elan - ELAN_LOSS * (D.gap - 1));
  D.elan = elan; D.bestStreak = best; D.hadComeback = comeback;
  D.streak = (D.gap != null && D.gap <= 1) ? run : 0;
  D.atRisk = D.gap === 1 && elan > 0;                 // hier fait, pas encore aujourd'hui
  D.willLose = D.gap != null && D.gap >= 1 ? Math.min(elan, ELAN_LOSS) : 0;
  D.returning = D.gap != null && D.gap >= RETURN_GAP;
  D.longBreak = D.gap != null && D.gap >= LONG_BREAK;

  D.totals = { sessions: live.length, minutes, progMin, freeMin, prog, free, micro, duels,
    acquired: ITEMS.filter(i => D.status(i.id) === 2).length, items: ITEMS.length,
    bosses: P.BLOCKS.filter(b => b.boss && D.bossDone(b.boss)).length, activeDays: keys.length };
  return D;
}

// ---------- contenu d'une séance ----------
function briefFor(D, item, review){
  const n = D.done[item.id] || 0;
  if(!review && n < item.tips.length) return { text: item.tips[n], extra: false, index: n };
  const L = P.EXTRA_SESSIONS.length;
  const k = review ? n : n - item.tips.length;
  return { text: P.EXTRA_SESSIONS[((k % L) + L) % L], extra: true, index: n };
}
function currentBlock(D){
  let cur = P.BLOCKS[0];
  for(const b of P.BLOCKS){ if(D.blockUnlocked(b) && b.items.some(it => D.status(it.id) > 0)) cur = b; }
  // si le monde courant est entièrement acquis, on avance au suivant débloqué
  if(D.blockComplete(cur)){ const nx = P.BLOCKS.find(b => b.id > cur.id && D.blockUnlocked(b) && !D.blockComplete(b)); if(nx) cur = nx; }
  return cur;
}
function candidates(D){ return ITEMS.filter(it => D.itemUnlocked(it) && D.status(it.id) < 2); }
function pendingBoss(D){ const b = P.BLOCKS.find(b => D.bossUnlocked(b) && !D.bossDone(b.boss)); return b ? b.boss : null; }

// Tirage du jour : stable pour (date, salt). L'épreuve n'est tirée que s'il ne reste rien d'autre ; sinon elle a sa propre carte.
function pick(D, dateKey, salt, avoid){
  const r = rng(hash(dateKey + '#' + salt));
  const boss = pendingBoss(D);
  let cands = candidates(D);
  const acquired = ITEMS.filter(it => D.status(it.id) === 2);
  const wantReview = acquired.length > 0 && (cands.length === 0 || r() < 0.10);
  if(wantReview){
    let pool = acquired.filter(it => it.id !== avoid); if(!pool.length) pool = acquired;
    const w = pool.map(it => 1 + Math.min(120, daysBetween(D.last[it.id] ? D.last[it.id].date : dateKey, dateKey)) / 30 + (D.hardLast[it.id] ? 1 : 0));
    return { kind: 'prog', id: weighted(pool, w, r).id, review: true };
  }
  if(!cands.length) return boss ? { kind: 'boss', id: boss.id } : null;
  if(cands.length > 1 && avoid) cands = cands.filter(it => it.id !== avoid);
  const cur = currentBlock(D);
  const inCur = cands.filter(it => it.blockId === cur.id), other = cands.filter(it => it.blockId !== cur.id);
  const w = cands.map(it => {
    let base = it.blockId === cur.id ? (other.length ? 0.75 : 1) / Math.max(1, inCur.length) : (inCur.length ? 0.25 : 1) / Math.max(1, other.length);
    if(D.hardLast[it.id]) base *= 2;
    return base;
  });
  return { kind: 'prog', id: weighted(cands, w, r).id, review: false };
}
function weighted(list, w, r){ const sum = w.reduce((a,b) => a+b, 0); let x = r() * sum; for(let i=0;i<list.length;i++){ x -= w[i]; if(x <= 0) return list[i]; } return list[list.length-1]; }

function duelsAvailable(D, prefs){
  const dp = (prefs && prefs.duel) || {}; const declined = dp.declined || [], snoozed = dp.snoozed || {};
  return P.DUEL_ELIGIBLE.filter(id => D.first[id] && daysBetween(D.first[id], D.today) >= P.DUEL_DELAY_DAYS && !D.duelDone[id] && !declined.includes(id) && !(snoozed[id] && snoozed[id] > D.today));
}

// ---------- retour de séance : une seule question, qui tourne ----------
const QUESTIONS = {
  feel:  { text: "C'était comment ?", opts: [['easy','Fluide'],['ok','Correct'],['hard','Laborieux']] },
  fini:  { text: "Tu as atteint le « c'est fini quand » ?", opts: [['yes','Oui'],['almost','Presque'],['no','Pas encore']] },
  clear: { text: "La consigne était claire ?", opts: [['yes','Oui'],['almost','À peu près'],['no','Non']] },
  follow:{ text: "Fait ?", opts: [['yes','Oui'],['part','En partie'],['no','Pas encore']] },
};
function questionFor(D, kind, itemId){
  if(kind === 'prog'){
    const p = D.pendingNote[itemId];
    if(p) return { q: 'follow', note: p.note, noteDate: p.date };
    const order = ['feel','fini'];
    const it = BY_ID[itemId];
    let q = order[D.totals.prog % order.length];
    if(q === 'fini' && !(it && it.fini)) q = 'feel';
    return { q };
  }
  return { q: 'feel' };
}

// ---------- rythme et projection ----------
function pace(D){
  // séances de programme par semaine, sur les semaines réellement pratiquées
  const weeks = {};
  for(const e of D.live){ if(e.kind === 'prog' || e.kind === 'boss'){ const w = mondayOf(e.date); weeks[w] = (weeks[w]||0) + 1; } }
  const ks = Object.keys(weeks).sort().slice(-6);
  if(!ks.length) return null;
  return ks.reduce((s,k) => s + weeks[k], 0) / ks.length;
}
function remaining(D){
  let sessions = 0, minutes = 0;
  for(const it of ITEMS){ const r = Math.max(0, D.target(it.id) - (D.done[it.id]||0)); sessions += r; minutes += r * it.min; }
  for(const b of P.BLOCKS){ if(b.boss && !D.bossDone(b.boss)){ const r = D.bossNeeded(b.boss) - (D.bossPhases[b.boss.id]||0); sessions += r; minutes += b.boss.min * r / D.bossNeeded(b.boss); } }
  return { sessions, minutes };
}
function projection(D){
  const p = pace(D), rem = remaining(D);
  if(!p || !rem.sessions) return null;
  const weeks = rem.sessions / p;
  const end = parseKey(D.today); end.setDate(end.getDate() + Math.round(weeks * 7));
  return { perWeek: p, weeks, end, sessions: rem.sessions, minutes: rem.minutes };
}

// ---------- résumé hebdomadaire ----------
function weekSummary(D, mondayKey){
  const end = addDays(mondayKey, 6);
  const es = D.live.filter(e => e.date >= mondayKey && e.date <= end);
  const days = new Set(es.map(e => e.date)).size;
  const min = es.reduce((s,e) => s + (e.minutes||0), 0);
  const per = {};
  es.forEach(e => { const k = e.kind === 'prog' ? (BY_ID[e.itemId] ? BY_ID[e.itemId].label : e.itemId) : e.kind === 'boss' ? (BOSSES[e.itemId] ? BOSSES[e.itemId].label : 'Épreuve') : e.kind === 'micro' ? 'Micro-séance' : 'Pratique libre'; per[k] = (per[k]||0) + 1; });
  const notes = es.filter(e => e.note && e.note.trim()).map(e => e.note.trim());
  return { monday: mondayKey, end, sessions: es.length, days, minutes: min, per, notes };
}
function weekSummaryText(D, mondayKey){
  const s = weekSummary(D, mondayKey);
  const f = k => { const d = parseKey(k); return d.getDate() + '/' + (d.getMonth()+1); };
  const lines = ['Semaine du ' + f(s.monday) + ' au ' + f(s.end),
    s.sessions + ' séance' + (s.sessions>1?'s':'') + ' sur ' + s.days + ' jour' + (s.days>1?'s':'') + ' · ' + fmtDuration(s.minutes)];
  Object.keys(s.per).forEach(k => lines.push('– ' + k + (s.per[k] > 1 ? ' ×' + s.per[k] : '')));
  if(s.notes.length){ lines.push('Notes :'); s.notes.forEach(n => lines.push('· ' + n)); }
  lines.push('Élan : ' + D.elan + ' · ' + D.totals.acquired + '/' + D.totals.items + ' compétences acquises');
  return lines.join('\n');
}

// ---------- succès ----------
const ACH_GROUPS = [
  { label: 'Régularité', list: [
    ['streak3','flame','Sur la lancée','3 jours de suite avec au moins une séance.', s => s.best >= 3],
    ['streak7','flame','Une semaine pleine','7 jours de suite.', s => s.best >= 7],
    ['streak14','flame','Deux semaines de rang','14 jours de suite.', s => s.best >= 14],
    ['streak30','flame','Un mois sans rompre','30 jours de suite.', s => s.best >= 30],
    ['streak60','flame','Deux mois de rang','60 jours de suite.', s => s.best >= 60],
    ['comeback','sprout','La reprise','Revenir pratiquer après une pause de 5 jours ou plus : ça compte tout autant.', s => s.comeback],
    ['micro5','bolt','Les jours difficiles','5 micro-séances : tu as tenu les jours où tu avais peu de temps.', s => s.micro >= 5] ] },
  { label: 'Mondes', list: [
    ['world1','pencil','Gestes acquis','Monde 1 entièrement acquis.', s => s.block[1]],
    ['world2','bone','Charpente maîtrisée','Monde 2 entièrement acquis.', s => s.block[2]],
    ['world3','body','Membres & extrémités','Monde 3 entièrement acquis.', s => s.block[3]],
    ['mains','hand','Mains dignes de confiance','Les 3 compétences « Mains » acquises.', s => s.mains],
    ['world4','muscle','Corps en mouvement','Monde 4 entièrement acquis.', s => s.block[4]],
    ['world5','face_easy','Visage & tissu','Monde 5 entièrement acquis.', s => s.block[5]],
    ['world6','scene','Décor en place','Monde 6 entièrement acquis.', s => s.block[6]],
    ['world7','note','Conception de planche','Monde 7 entièrement acquis.', s => s.block[7]],
    ['world8','theory','Fabrication de planche','Monde 8 entièrement acquis.', s => s.block[8]] ] },
  { label: 'Épreuves', list: [
    ['boss1','swords','Première épreuve','Réussir ta première épreuve de fin de monde.', s => s.bosses >= 1],
    ['boss4','swords','Mi-parcours','Réussir 4 épreuves.', s => s.bosses >= 4],
    ['bossall','medal','Toutes les épreuves','Réussir les 8 épreuves.', s => s.bosses >= 8] ] },
  { label: 'Recul & pratique large', list: [
    ['duel1','hourglass','Face à toi-même','Relever un duel différé : refaire un exercice des mois plus tard et comparer.', s => s.duels >= 1],
    ['duel5','hourglass','Le recul du temps','Relever 5 duels différés.', s => s.duels >= 5],
    ['free10','pen','Au-delà du programme','10 séances libres : tu dessines aussi pour toi.', s => s.free >= 10],
    ['all','crown','Parcours complet','Les 8 mondes entièrement acquis.', s => s.all] ] },
];
function achievements(D){
  const block = {}; P.BLOCKS.forEach(b => { block[b.id] = D.blockComplete(b); });
  const s = { best: D.bestStreak, comeback: D.hadComeback || (D.returning === false && false), micro: D.totals.micro, block,
    mains: ['4-4','4-5','4-6'].every(id => D.status(id) === 2), bosses: D.totals.bosses, duels: D.totals.duels, free: D.totals.free,
    all: P.BLOCKS.every(b => block[b.id]) };
  return ACH_GROUPS.map(g => ({ label: g.label, list: g.list.map(a => ({ id: a[0], icon: a[1], title: a[2], desc: a[3], got: !!a[4](s) })) }));
}
function milestoneDue(D, prefs){
  const seen = (prefs && prefs.milestonesSeen) || [];
  const due = P.MILESTONES.filter(m => D.totals.sessions >= m.n && !seen.includes(m.n));
  return due.length ? due[due.length-1] : null;
}

// ---------- journal : fusion, import, export ----------
function mergeEntries(a, b){
  const m = new Map();
  for(const e of a) if(e && e.id) m.set(e.id, e);
  for(const e of b){ if(!e || !e.id) continue; const o = m.get(e.id); if(!o || (e.u||0) > (o.u||0) || (e.del && !o.del && (e.u||0) >= (o.u||0))) m.set(e.id, e); }
  return Array.from(m.values());
}
function mergePrefs(a, b){
  a = a || {}; b = b || {};
  const newer = (b.u||0) > (a.u||0) ? b : a, older = newer === a ? b : a;
  const out = Object.assign({}, older, newer);
  out.milestonesSeen = Array.from(new Set([].concat(a.milestonesSeen||[], b.milestonesSeen||[]))).sort((x,y) => x-y);
  return out;
}
function monthOf(e){ return String(e.date).slice(0,7); }

function convertLegacy(j){
  const entries = [], now = Date.now();
  const log = Array.isArray(j.sessionLog) ? j.sessionLog : [];
  const counts = {}, lastDate = {};
  for(const e of log){
    if(!e || !e.date) continue;
    const kind = e.micro ? 'micro' : e.free ? 'free' : BOSSES[e.itemId] ? 'boss' : 'prog';
    const n = { id: String(e.id || ('l' + entries.length)), date: e.date, time: e.time || '', kind, minutes: e.minutes||0, feel: e.feel || null, note: e.note || '', u: 1, legacy: 1 };
    if(kind === 'prog'){ if(!BY_ID[e.itemId]) continue; n.itemId = e.itemId; if(e.isDuel) n.duel = 1; if(e.feel){ n.q = 'feel'; n.a = e.feel; } counts[e.itemId] = (counts[e.itemId]||0) + 1; lastDate[e.itemId] = e.date; }
    if(kind === 'boss'){ n.itemId = e.itemId; n.pass = 1; counts[e.itemId] = (counts[e.itemId]||0) + 1; lastDate[e.itemId] = e.date; }
    if(kind === 'free'){ n.category = e.category || 'croquis'; n.tags = e.tags || []; }
    entries.push(n);
  }
  const dates = Object.keys(j.sessionDates || {}).sort();
  const fallback = dates[dates.length-1] || (j._exporte ? String(j._exporte).slice(0,10) : dkey(new Date(now)));
  const targets = {};
  for(const id of Object.keys(j.items || {})){
    const st = j.items[id] || {};
    if(BY_ID[id]){
      if(st.reps != null && st.reps !== BY_ID[id].reps) targets[id] = st.reps;
      for(let k = counts[id]||0; k < (st.d||0); k++) entries.push({ id: 's-' + id + '-' + k, date: lastDate[id] || fallback, time: '', kind: 'prog', itemId: id, minutes: BY_ID[id].min, feel: null, note: '', u: 1, legacy: 1, synth: 1 });
    } else if(BOSSES[id]){
      const need = (BOSSES[id].phases && BOSSES[id].phases.length) || 1;
      const have = st.s === 2 ? need : Math.min(need, st.phase || 0);
      for(let k = counts[id]||0; k < have; k++) entries.push({ id: 's-' + id + '-' + k, date: lastDate[id] || fallback, time: '', kind: 'boss', itemId: id, phase: k, pass: 1, minutes: Math.round(BOSSES[id].min / need), feel: null, note: st.n || '', u: 1, legacy: 1, synth: 1 });
    }
  }
  const have = new Set(entries.map(e => e.date));
  for(const d of dates){ if(!have.has(d)) entries.push({ id: 's-day-' + d, date: d, time: '', kind: 'free', category: 'croquis', tags: [], minutes: 0, feel: null, note: '', u: 1, legacy: 1, synth: 1 }); }
  const total = entries.length;
  const seen = new Set(Array.isArray(j.milestonesSeen) ? j.milestonesSeen : []);
  P.MILESTONES.forEach(m => { if(m.n <= total && m.n < Math.max(0, ...seen)) seen.add(m.n); });
  const prefs = { u: 1, targets, intention: j.intention || null, milestonesSeen: Array.from(seen).sort((x,y) => x-y),
    duel: { snoozed: (j.duelPrefs && j.duelPrefs.snoozed) || {}, declined: (j.duelPrefs && j.duelPrefs.declined) || [] } };
  return { entries, prefs };
}
// Accepte un export de la nouvelle version ou de l'ancienne.
function parseImport(text){
  let j; try { j = JSON.parse(text); } catch(e){ throw new Error("Ce texte n'est pas un fichier de sauvegarde lisible."); }
  if(j && j._format === 'fdd-v2' && Array.isArray(j.entries)) return { entries: j.entries.filter(e => e && e.id && e.date), prefs: j.prefs || {}, legacy: false };
  if(j && (j.items || j.sessionLog || j.sessionDates)){ const c = convertLegacy(j); return { entries: c.entries, prefs: c.prefs, legacy: true }; }
  throw new Error("Sauvegarde non reconnue : il manque le journal des séances.");
}
function exportData(entries, prefs, D){
  return { _format: 'fdd-v2', _exporte: new Date().toISOString(),
    _resume: D.totals.sessions + ' séances · ' + fmtDuration(D.totals.minutes) + ' · ' + D.totals.acquired + '/' + D.totals.items + ' acquises',
    prefs, entries };
}

root.CORE = { ITEMS, BY_ID, BOSSES, QUESTIONS, ACH_GROUPS, RETURN_GAP, LONG_BREAK, ELAN_LOSS,
  dkey, parseKey, addDays, daysBetween, mondayOf, fmtDuration, esc, hash, rng,
  derive, briefFor, currentBlock, candidates, pendingBoss, pick, duelsAvailable, questionFor, isHard,
  pace, remaining, projection, weekSummary, weekSummaryText, achievements, milestoneDue,
  mergeEntries, mergePrefs, monthOf, convertLegacy, parseImport, exportData };
})(typeof window !== 'undefined' ? window : globalThis);
