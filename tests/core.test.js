// Tests de la logique pure. Lancer : node tests/core.test.js [export.json]
const fs = require('fs'), path = require('path'), assert = require('assert');
require(path.join(__dirname, '..', 'program.js')); require(path.join(__dirname, '..', 'core.js'));
const C = globalThis.CORE, P = globalThis.PROGRAM;
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const E = (id, date, kind, x) => Object.assign({ id, date, time: '10:00', kind, minutes: 20, u: 1 }, x||{});

t('programme : 50 exercices, 8 épreuves, critère de fin partout', () => {
  assert.equal(C.ITEMS.length, 50); assert.equal(Object.keys(C.BOSSES).length, 8); assert.ok(C.ITEMS.every(i => i.fini));
});
t('élan : +1 par jour, −2 par jour manqué, plancher 0', () => {
  const es = ['2026-01-01','2026-01-02','2026-01-03','2026-01-04','2026-01-05'].map((d,i) => E('a'+i, d, 'prog', { itemId: '1-1' }));
  assert.equal(C.derive(es, {}, '2026-01-06').elan, 5); assert.equal(C.derive(es, {}, '2026-01-07').elan, 3); assert.equal(C.derive(es, {}, '2026-01-20').elan, 0);
});
t('reprise : dès deux jours manqués, version longue à partir de sept', () => {
  const es = [E('a', '2026-01-01', 'prog', { itemId: '1-1' })];
  const at = d => { const D = C.derive(es, {}, d); return [D.returning, D.longBreak]; };
  assert.deepEqual(at('2026-01-02'), [false, false], 'hier fait');
  assert.deepEqual(at('2026-01-03'), [false, false], 'un jour manqué');
  assert.deepEqual(at('2026-01-04'), [true, false], 'deux jours manqués');
  assert.deepEqual(at('2026-01-07'), [true, false]);
  assert.deepEqual(at('2026-01-08'), [true, true], 'une semaine');
  const back = es.concat([E('b', '2026-01-08', 'micro')]);
  assert.deepEqual([C.derive(back, {}, '2026-01-08').returning, C.derive(back, {}, '2026-01-08').longBreak], [false, false], 'une séance suffit à revenir à l\'accueil');
});
t('questions à Claude : rangées par exercice, jamais comptées comme séances', () => {
  const es = [E('a', '2026-01-01', 'prog', { itemId: '1-1' }), E('q1', '2026-01-02', 'qa', { itemId: '1-1', q: 'Jusqu\'où ?', a: 'Une courbe.' }), E('q2', '2026-01-02', 'qa', { itemId: '1-1', q: 'Et la tête ?', a: 'Non.', time: '11:00' }), E('q3', '2026-01-03', 'qa', { itemId: '1-2', q: 'x', a: 'y', del: 1 })];
  const D = C.derive(es, {}, '2026-01-03');
  assert.equal(D.totals.sessions, 1); assert.equal(D.totals.activeDays, 1); assert.equal(D.done['1-1'], 1); assert.equal(D.elan, 0, 'une question ne nourrit pas l\'élan');
  assert.deepEqual(D.qa['1-1'].map(e => e.id), ['q1','q2']); assert.equal(D.qa['1-2'], undefined, 'supprimée');
  assert.equal(C.mergeEntries(es, [E('q1', '2026-01-02', 'qa', { itemId: '1-1', q: 'Jusqu\'où ?', a: 'Une courbe.' })]).length, 4);
});
t('retour de séance : note précédente, puis rotation ressenti / critère (plus de « consigne claire »)', () => {
  const D0 = C.derive([E('a', '2026-01-01', 'prog', { itemId: '1-1', note: 'profil' })], {}, '2026-01-02');
  assert.equal(C.questionFor(D0, 'prog', '1-1').q, 'follow');
  const seen = new Set();
  for(let k = 0; k < 4; k++){ const es = Array.from({ length: k }, (_, i) => E('z'+i, '2026-01-01', 'prog', { itemId: '1-3' })); seen.add(C.questionFor(C.derive(es, {}, '2026-01-02'), 'prog', '1-2').q); }
  assert.deepEqual([...seen].sort(), ['feel','fini']);
});
t('séance avec poses : champs gardés à l\'export/import', () => {
  const es = [E('p', '2026-01-01', 'prog', { itemId: '1-1', poses: 14, poseSec: 60 })];
  const D = C.derive(es, {}, '2026-01-01');
  const back = C.parseImport(JSON.stringify(C.exportData(es, {}, D)));
  assert.equal(back.entries[0].poses, 14); assert.equal(back.entries[0].poseSec, 60);
});
const file = process.argv[2];
if(file) t('import de la sauvegarde d\'août : inchangé', () => {
  const raw = fs.readFileSync(file, 'utf8'), j = JSON.parse(raw), r = C.parseImport(raw), D = C.derive(r.entries, r.prefs, '2026-12-13');
  for(const id of Object.keys(j.items)) if(C.BY_ID[id]){ assert.equal(D.done[id]||0, j.items[id].d, id); }
  assert.equal(D.totals.sessions, j.sessionLog.length);
});
console.log(n + ' tests passés');
