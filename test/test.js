/* Enhetstester for core.js – kjøres med: node test/test.js */
'use strict';
const assert = require('assert');
const path = require('path');
const C = require(path.join(__dirname, '..', 'core.js'));
const data = require(path.join(__dirname, '..', 'data', 'vestfold.json'));
const venues = data.venues;
let n = 0;
function ok(name, fn){ fn(); n++; console.log('  ✓', name); }

console.log('Kjører tester mot', venues.length, 'Vestfold-steder\n');

ok('typeLabel oversetter kjente typer', () => {
  assert.equal(C.typeLabel('cricket'), 'Cricketbane');
  assert.equal(C.typeLabel('free_flying'), 'Paragliding-takeoff');
  assert.equal(C.typeLabel('ukjent_type_xyz'), 'ukjent type xyz');
  assert.equal(C.typeLabel(null), 'Aktivitet');
});

ok('søk finner cricketbanen', () => {
  const hits = C.searchVenues(venues, 'cricket', 8);
  assert.ok(hits.length >= 1);
  assert.ok(hits.some(v => (v.name||'').includes('cricket') || v.type === 'cricket'));
});

ok('søk er robust for store bokstaver og whitespace', () => {
  const a = C.searchVenues(venues, '  BOWLING ', 8);
  assert.ok(a.length >= 2);  // minst Mester'n og Kilden/Vallø
});

ok('søk på norsk typeord treffer (klatrepark)', () => {
  const hits = C.searchVenues(venues, 'klatrepark', 8);
  assert.ok(hits.some(v => v.type === 'climbing_adventure'));
});

ok('søk med under 2 tegn gir tomt resultat', () => {
  assert.equal(C.searchVenues(venues, 'k', 8).length, 0);
});

ok('haversine: Tønsberg–Sandefjord ca 17–22 km', () => {
  const d = C.haversineM(59.2671, 10.4076, 59.1313, 10.2166);
  assert.ok(d > 17000 && d < 22000, 'fikk ' + d);
});

ok('nearest sorterer stigende og respekterer filter', () => {
  const pos = {lat:59.2671, lon:10.4076}; // Tønsberg sentrum
  const res = C.nearest(venues, pos.lat, pos.lon, v => v.quality !== 'svak', 10);
  assert.equal(res.length, 10);
  for (let i = 1; i < res.length; i++) assert.ok(res[i].dist >= res[i-1].dist);
  assert.ok(res.every(r => r.venue.quality !== 'svak'));
  assert.ok(res[0].dist < 3000, 'nærmeste bør være under 3 km fra sentrum');
});

ok('fmtDist formaterer meter og km', () => {
  assert.equal(C.fmtDist(340), '340 m');
  assert.ok(C.fmtDist(5300).includes('km'));
});

ok('bboxIntersects: overlapp og ikke-overlapp', () => {
  assert.ok(C.bboxIntersects([0,0,2,2],[1,1,3,3]));
  assert.ok(!C.bboxIntersects([0,0,1,1],[2,2,3,3]));
  assert.ok(C.bboxIntersects([0,0,1,1],[1,1,2,2])); // kant teller som treff
});

ok('regionsForView finner Vestfold for et Tønsberg-utsnitt', () => {
  const idx = require(path.join(__dirname, '..', 'data', 'index.json'));
  const view = [10.3, 59.2, 10.5, 59.35];
  const r = C.regionsForView(idx.regions, view);
  assert.equal(r.length, 1);
  assert.equal(r[0].id, 'vestfold');
});

ok('regionsForView gir tomt for utsnitt i Nord-Norge', () => {
  const idx = require(path.join(__dirname, '..', 'data', 'index.json'));
  assert.equal(C.regionsForView(idx.regions, [18, 69, 19, 70]).length, 0);
});

ok('ytelse: søk over hele datasettet under 5 ms', () => {
  for (const v of venues) C.searchKey(v) && (v._key = C.searchKey(v));
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 50; i++) C.searchVenues(venues, 'tennis', 8);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 50;
  assert.ok(ms < 5, 'snitt ' + ms.toFixed(2) + ' ms');
});

ok('datakvalitet: ingen venues mangler koordinat eller kategori', () => {
  for (const v of venues){
    assert.ok(typeof v.lat === 'number' && typeof v.lon === 'number');
    assert.ok(v.category in C.CATS);
  }
});

ok('feed: perler er sjeldne typer, ikke tennis/fotball', () => {
  const f = C.buildFeed(venues, 59.2671, 10.4076); // Tønsberg
  assert.ok(f.gems.length >= 5, 'fikk ' + f.gems.length + ' perler');
  for (const g of f.gems) assert.ok(!C.COMMON_TYPES.has(g.venue.type),
    'vanlig type lekket inn i perler: ' + g.venue.type);
});

ok('feed: paragliding/kite/cricket havner blant topp-perlene', () => {
  const f = C.buildFeed(venues, 59.2671, 10.4076);
  const topTypes = new Set(f.gems.slice(0, 15).map(g => g.venue.type));
  const special = ['free_flying','kitesurfing','cricket','disc_golf','climbing_adventure'];
  assert.ok(special.some(t => topTypes.has(t)),
    'ingen kjente perler i topp 15: ' + [...topTypes].join(', '));
});

ok('feed: vanlige typer grupperes med antall', () => {
  const f = C.buildFeed(venues, 59.2671, 10.4076);
  assert.ok(f.groups.length >= 3);
  const tennis = f.groups.find(g => g.type === 'tennis');
  assert.ok(tennis && tennis.count > 1, 'tennis bør være et samlekort med flere');
  for (let i = 1; i < f.groups.length; i++)
    assert.ok(f.groups[i].nearest >= f.groups[i-1].nearest, 'grupper sortert på nærhet');
});

ok('feed: perler sortert på score (synkende)', () => {
  const f = C.buildFeed(venues, 59.2671, 10.4076);
  for (let i = 1; i < f.gems.length; i++)
    assert.ok(f.gems[i].score <= f.gems[i-1].score);
});

ok('feed: radius begrenser utvalget', () => {
  const wide = C.buildFeed(venues, 59.2671, 10.4076, { radiusM: 60000 });
  const tight = C.buildFeed(venues, 59.2671, 10.4076, { radiusM: 3000 });
  const wideN = wide.gems.length + wide.groups.reduce((s,g)=>s+g.count,0);
  const tightN = tight.gems.length + tight.groups.reduce((s,g)=>s+g.count,0);
  assert.ok(tightN < wideN, `3km (${tightN}) bør gi færre enn 60km (${wideN})`);
});

ok('inNorway: avviser Yerevan, godtar norske byer', () => {
  assert.ok(!C.inNorway(40.1792, 44.4991), 'Yerevan skal avvises');
  assert.ok(!C.inNorway(51.5074, -0.1278), 'London skal avvises');
  assert.ok(C.inNorway(63.4305, 10.3951), 'Trondheim skal godtas');
  assert.ok(C.inNorway(59.9139, 10.7522), 'Oslo skal godtas');
  assert.ok(C.inNorway(69.9689, 23.2716), 'Alta (nord) skal godtas');
});

ok('CITIES: alle har gyldig fylkes-id og norske koordinater', () => {
  const validRegions = new Set(['oslo','akershus','ostfold','buskerud','innlandet','vestfold',
    'telemark','agder','rogaland','vestland','more-og-romsdal','trondelag','nordland','troms','finnmark']);
  assert.ok(C.CITIES.length >= 12);
  for (const c of C.CITIES){
    assert.ok(validRegions.has(c.region), 'ugyldig region: ' + c.region);
    assert.ok(C.inNorway(c.lat, c.lon), c.name + ' ligger ikke i Norge-bbox');
  }
});

console.log('\nAlle ' + n + ' tester besto.');
