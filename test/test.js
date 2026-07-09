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

ok('regionsForView: Narvik-utsnitt treffer Troms/Nordland, hav gir tomt', () => {
  const idx = require(path.join(__dirname, '..', 'data', 'index.json'));
  const nord = C.regionsForView(idx.regions, [18, 69, 19, 70]).map(r => r.id);
  assert.ok(nord.includes('troms'), 'Troms bør dekke Narvik-området');
  assert.ok(!nord.includes('vestfold') && !nord.includes('rogaland'),
    'Sør-Norge skal ikke lastes for et Nord-Norge-utsnitt (korrupt bbox?)');
  assert.equal(C.regionsForView(idx.regions, [0, 65, 2, 66]).length, 0,
    'åpent hav i Norskehavet skal ikke treffe noen fylker');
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


ok('esc nøytraliserer HTML fra OSM-navn', () => {
  assert.equal(C.esc('<img src=x onerror=alert(1)>'),
    '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(C.esc(`Bane "A" & 'B'`), 'Bane &quot;A&quot; &amp; &#39;B&#39;');
  assert.equal(C.esc(null), '');
  assert.equal(C.esc('Vanlig navn ÆØÅ'), 'Vanlig navn ÆØÅ');
});

ok('safeUrl godtar kun http/https', () => {
  assert.equal(C.safeUrl('javascript:alert(1)'), null);
  assert.equal(C.safeUrl('data:text/html,<script>x</script>'), null);
  assert.equal(C.safeUrl('vbscript:x'), null);
  assert.equal(C.safeUrl('https://klubb.no'), 'https://klubb.no');
  assert.equal(C.safeUrl('http://klubb.no/side'), 'http://klubb.no/side');
  assert.equal(C.safeUrl('klubb.no/side'), 'https://klubb.no/side');
  assert.equal(C.safeUrl(''), null);
  assert.equal(C.safeUrl(null), null);
});

ok('inNorway avviser nabolandsbyer som gammel bbox slapp gjennom', () => {
  assert.ok(!C.inNorway(59.3293, 18.0686), 'Stockholm');
  assert.ok(!C.inNorway(57.7089, 11.9746), 'Göteborg');
  assert.ok(!C.inNorway(63.1792, 14.6357), 'Östersund');
  assert.ok(!C.inNorway(67.8558, 20.2253), 'Kiruna');
  assert.ok(!C.inNorway(66.5039, 25.7294), 'Rovaniemi');
  assert.ok(!C.inNorway(55.6761, 12.5683), 'København');
});

ok('inNorway godtar norske grense- og kystbyer', () => {
  for (const [name, lat, lon] of [
    ['Halden', 59.13, 11.39], ['Kongsvinger', 60.19, 12.0], ['Røros', 62.57, 11.38],
    ['Narvik', 68.44, 17.43], ['Kirkenes', 69.73, 30.05], ['Vardø', 70.37, 31.11],
    ['Nordkapp', 71.17, 25.78], ['Kristiansand sør', 58.08, 8.0], ['Røst', 67.52, 12.1],
  ]) assert.ok(C.inNorway(lat, lon), name + ' skal godtas');
});

ok('nearest gir samme topp-10 som brute force med haversine', () => {
  const pos = { lat: 59.2671, lon: 10.4076 };
  const fast = C.nearest(venues, pos.lat, pos.lon, null, 10);
  const brute = venues
    .map(v => ({ dist: C.haversineM(pos.lat, pos.lon, v.lat, v.lon), venue: v }))
    .sort((a, b) => a.dist - b.dist).slice(0, 10);
  const ids = arr => arr.map(x => x.venue.osm_id).sort().join('|');
  assert.equal(ids(fast), ids(brute), 'ekvirektangulær sortering avviker fra fasit');
  for (let i = 0; i < 10; i++)
    assert.ok(Math.abs(fast[i].dist - brute[i].dist) < 0.01, 'avstand skal være eksakt haversine');
});

ok('ytelse: nearest over hele Norge (16k+ steder) under 15 ms', () => {
  const all = [];
  const idx = require(path.join(__dirname, '..', 'data', 'index.json'));
  for (const r of idx.regions)
    all.push(...require(path.join(__dirname, '..', 'data', r.file)).venues);
  assert.ok(all.length > 15000, 'forventet 15k+ steder, fikk ' + all.length);
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 20; i++) C.nearest(all, 63.4305, 10.3951, null, 15);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 20;
  assert.ok(ms < 15, 'snitt ' + ms.toFixed(2) + ' ms');
});

ok('datakvalitet: ingen venues i noe fylke ligger utenfor Norge', () => {
  const idx = require(path.join(__dirname, '..', 'data', 'index.json'));
  for (const r of idx.regions){
    const d = require(path.join(__dirname, '..', 'data', r.file));
    assert.equal(d.venues.length, r.count, r.id + ': count i index stemmer ikke');
    for (const v of d.venues)
      assert.ok(C.inNorway(v.lat, v.lon),
        r.id + ' har venue utenfor Norge: ' + (v.name || v.osm_id) + ' ' + v.lat + ',' + v.lon);
    const [w, s2, e, n2] = r.bbox;
    assert.ok(e - w < 12 && n2 - s2 < 8, r.id + ' har mistenkelig stor bbox');
  }
});

console.log('\nAlle ' + n + ' tester besto.');
