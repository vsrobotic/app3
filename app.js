/* Aktivo app – kart og UI. All ren logikk bor i core.js. */
'use strict';
const C = AktivoCore;
const esc = C.esc;   // all OSM-tekst escapes før innerHTML

const state = {
  cats: new Set(Object.keys(C.CATS).filter(c => c !== 'båtliv' && c !== 'annet')),
  showWeak: false,
  venues: [],                 // alle lastede venues (på tvers av regioner)
  loaded: new Set(),          // region-id-er som er lastet
  regions: [],                // fra data/index.json
  userPos: null
};

/* ---------- hjelpere ---------- */
const $ = id => document.getElementById(id);
function toast(msg){ const t=$('toast'); t.textContent=msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t=setTimeout(()=>t.classList.remove('show'), 2600); }
function visible(v){ return state.cats.has(v.category) && (state.showWeak || v.quality !== 'svak'); }

function toGeoJSON(){
  return { type:'FeatureCollection', features: state.venues.filter(visible).map(v => ({
    type:'Feature', geometry:{type:'Point', coordinates:[v.lon, v.lat]},
    properties:{ idx:v._i, name:v.name || C.typeLabel(v.type),
                 color:(C.CATS[v.category]||C.CATS.annet).color } })) };
}

function refresh(){
  const gj = toGeoJSON();
  const src = map.getSource('venues'); if (src) src.setData(gj);
  $('n').textContent = gj.features.length;
}

/* ---------- datalasting ---------- */
async function loadIndex(){
  try{
    const r = await fetch('data/index.json'); state.regions = (await r.json()).regions;
  }catch(e){ toast('Klarte ikke å laste regionoversikten.'); state.regions=[]; }
  const sel = $('region');
  sel.innerHTML = '<option value="">Hopp til fylke…</option>' +
    state.regions.map(r => `<option value="${esc(r.id)}">${esc(r.name)} (${r.count})</option>`).join('');
}

async function loadRegion(id, fly){
  const r = state.regions.find(x => x.id === id);
  if (!r || state.loaded.has(id)) { if (r && fly) fitRegion(r); return; }
  state.loaded.add(id);
  try{
    const resp = await fetch('data/' + r.file);
    const d = await resp.json();
    for (const v of d.venues){
      if (!C.inNorway(v.lat, v.lon)) continue;   // forsvar i dybden mot skitne data
      v._i = state.venues.length; v._key = C.searchKey(v); state.venues.push(v);
    }
    refresh();
    if (fly) fitRegion(r);
  }catch(e){ state.loaded.delete(id); toast('Klarte ikke å laste ' + r.name + '.'); }
}

function fitRegion(r){
  map.fitBounds([[r.bbox[0], r.bbox[1]],[r.bbox[2], r.bbox[3]]], {padding:48, duration:700});
}

/* Last automatisk regioner som overlapper kartutsnittet. */
function loadVisibleRegions(){
  const b = map.getBounds();
  const view = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  for (const r of C.regionsForView(state.regions, view)) loadRegion(r.id, false);
}

/* ---------- kart ---------- */
const map = new maplibregl.Map({
  container:'map',
  style:{ version:8, sources:{ carto:{ type:'raster',
      tiles:['https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
             'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png'],
      tileSize:256, attribution:'© OpenStreetMap © CARTO' } },
    layers:[{ id:'carto', type:'raster', source:'carto' }] },
  center:[10.3, 59.27], zoom:9, attributionControl:{compact:true}
});
map.addControl(new maplibregl.NavigationControl({showCompass:false}), 'top-right');
const geo = new maplibregl.GeolocateControl({positionOptions:{enableHighAccuracy:true}, trackUserLocation:true});
map.addControl(geo, 'top-right');
geo.on('geolocate', e => {
  const { latitude:lat, longitude:lon } = e.coords;
  if (!C.inNorway(lat, lon)){ toast('Posisjonen ser ut til å være utenfor Norge.'); return; }
  state.userPos = { lat, lon, label: null };
  const txt = $('disc-loc-txt'); if (txt) txt.textContent = posLabel();
});

map.on('load', async () => {
  map.addSource('venues', { type:'geojson', data:{type:'FeatureCollection',features:[]},
    cluster:true, clusterRadius:46, clusterMaxZoom:13 });
  map.addLayer({ id:'clusters', type:'circle', source:'venues', filter:['has','point_count'],
    paint:{ 'circle-color':'#262a31', 'circle-stroke-color':'#ff6b1a', 'circle-stroke-width':1.6,
      'circle-radius':['step',['get','point_count'], 15, 10, 19, 40, 24, 100, 30] } });
  map.addLayer({ id:'cluster-count', type:'symbol', source:'venues', filter:['has','point_count'],
    layout:{ 'text-field':'{point_count_abbreviated}', 'text-size':12 }, paint:{ 'text-color':'#ecedef' } });
  map.addLayer({ id:'points', type:'circle', source:'venues', filter:['!',['has','point_count']],
    paint:{ 'circle-color':['get','color'], 'circle-radius':7,
            'circle-stroke-color':'#14161a', 'circle-stroke-width':1.6 } });
  map.addLayer({ id:'labels', type:'symbol', source:'venues', filter:['!',['has','point_count']], minzoom:12.5,
    layout:{ 'text-field':'{name}', 'text-size':11, 'text-offset':[0,1.1], 'text-anchor':'top', 'text-optional':true },
    paint:{ 'text-color':'#c9cdd4', 'text-halo-color':'#14161a', 'text-halo-width':1.2 } });

  map.on('click','clusters', e => {
    const f = map.queryRenderedFeatures(e.point, {layers:['clusters']})[0];
    map.getSource('venues').getClusterExpansionZoom(f.properties.cluster_id)
      .then(z => map.easeTo({center:f.geometry.coordinates, zoom:z+0.4}));
  });
  map.on('click','points', e => openSheet(state.venues[e.features[0].properties.idx]));
  for (const l of ['clusters','points']){
    map.on('mouseenter', l, () => map.getCanvas().style.cursor='pointer');
    map.on('mouseleave', l, () => map.getCanvas().style.cursor='');
  }
  map.on('click', e => {
    if (!map.queryRenderedFeatures(e.point, {layers:['points','clusters']}).length) closeSheets();
  });
  map.on('moveend', loadVisibleRegions);

  await loadIndex();
  if (state.regions.length){
    const u = state.regions.reduce((a, r) => [
      Math.min(a[0], r.bbox[0]), Math.min(a[1], r.bbox[1]),
      Math.max(a[2], r.bbox[2]), Math.max(a[3], r.bbox[3])
    ], [180, 90, -180, -90]);
    map.fitBounds([[u[0], u[1]], [u[2], u[3]]], {padding: 40, duration: 0});
  }
  loadVisibleRegions();
});

/* ---------- chips ---------- */
const chips = $('chips');
const nearBtn = document.createElement('button');
nearBtn.className = 'chip near'; nearBtn.textContent = 'Nær meg';
nearBtn.onclick = openNear;
chips.appendChild(nearBtn);
for (const [key, c] of Object.entries(C.CATS)){
  if (key === 'annet') continue;
  const b = document.createElement('button');
  b.className = 'chip' + (state.cats.has(key) ? '' : ' off');
  b.style.setProperty('--dot', c.color);
  b.innerHTML = `<span class="dot"></span>${c.label}`;
  b.onclick = () => { state.cats.has(key) ? state.cats.delete(key) : state.cats.add(key);
    b.classList.toggle('off'); refresh(); };
  chips.appendChild(b);
}
const weakBtn = document.createElement('button');
weakBtn.className = 'chip util'; weakBtn.textContent = '+ anonyme anlegg';
weakBtn.onclick = () => { state.showWeak = !state.showWeak; weakBtn.classList.toggle('on'); refresh(); };
chips.appendChild(weakBtn);

/* ---------- søk ---------- */
const searchEl = $('search'), resEl = $('results');
let debounce;
searchEl.addEventListener('input', () => {
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    const hits = C.searchVenues(state.venues, searchEl.value, 8);
    resEl.innerHTML = '';
    if (!hits.length){ resEl.classList.remove('open'); return; }
    for (const v of hits){
      const c = C.CATS[v.category] || C.CATS.annet;
      const b = document.createElement('button');
      b.setAttribute('role','option');
      b.innerHTML = `<span class="dot" style="background:${c.color}"></span>
        <span><div class="nm">${esc(v.name || C.typeLabel(v.type))}</div>
        <div class="ty">${esc(C.typeLabel(v.type))}</div></span>`;
      b.onclick = () => { resEl.classList.remove('open'); searchEl.value = '';
        map.easeTo({center:[v.lon, v.lat], zoom:14, offset:[0,-90]}); openSheet(v); };
      resEl.appendChild(b);
    }
    resEl.classList.add('open');
  }, 120);
});
searchEl.addEventListener('keydown', e => { if (e.key === 'Escape'){ resEl.classList.remove('open'); searchEl.blur(); } });
document.addEventListener('click', e => { if (!e.target.closest('#searchwrap')) resEl.classList.remove('open'); });

/* ---------- regionvelger ---------- */
$('region').addEventListener('change', e => { if (e.target.value) loadRegion(e.target.value, true); e.target.blur(); });

/* ---------- detaljpanel ---------- */
function closeSheets(){ $('sheet').classList.remove('open'); $('near').classList.remove('open'); }
document.querySelectorAll('.sheet .close').forEach(b => b.onclick = closeSheets);

function openSheet(v){
  $('near').classList.remove('open');
  const c = C.CATS[v.category] || C.CATS.annet;
  $('s-dot').style.background = c.color;
  $('s-cat').textContent = c.label;
  $('s-name').textContent = v.name || C.typeLabel(v.type);
  $('s-type').textContent = C.typeLabel(v.type) + (v.private ? ' · privat' : '');
  const rows = $('s-rows'); rows.innerHTML = '';
  if (v.operator) rows.insertAdjacentHTML('beforeend', `<div>Drives av <span>${esc(v.operator)}</span></div>`);
  if (v.opening_hours) rows.insertAdjacentHTML('beforeend', `<div>Åpningstider: <span>${esc(v.opening_hours)}</span></div>`);
  if (state.userPos) rows.insertAdjacentHTML('beforeend',
    `<div>Avstand: <span>${C.fmtDist(C.haversineM(state.userPos.lat, state.userPos.lon, v.lat, v.lon))}</span></div>`);
  if (!v.operator && !v.opening_hours) rows.insertAdjacentHTML('beforeend',
    `<div>Lite informasjon registrert ennå – kjenner du stedet? Det kan oppdateres på OpenStreetMap.</div>`);
  const acts = $('s-actions'); acts.innerHTML = '';
  acts.insertAdjacentHTML('beforeend',
    `<a class="primary" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${v.lat},${v.lon}">Veibeskrivelse</a>`);
  const url = C.safeUrl(v.website);   // kun http/https – aldri javascript:-lenker fra OSM
  if (url) acts.insertAdjacentHTML('beforeend', `<a target="_blank" rel="noopener" href="${esc(url)}">Nettside</a>`);
  if (v.phone){
    const tel = String(v.phone).replace(/[^\d+]/g, '');
    if (tel) acts.insertAdjacentHTML('beforeend', `<a href="tel:${esc(tel)}">Ring</a>`);
  }
  if (v.email && /^[^\s@<>"']+@[^\s@<>"']+$/.test(v.email))
    acts.insertAdjacentHTML('beforeend', `<a href="mailto:${esc(v.email)}">E-post</a>`);
  $('sheet').classList.add('open');
  map.easeTo({center:[v.lon, v.lat], offset:[0,-110]});
}

/* ---------- nær meg ---------- */
function renderNear(){
  const list = $('nearlist'); list.innerHTML = '';
  const hits = C.nearest(state.venues, state.userPos.lat, state.userPos.lon, visible, 15);
  if (!hits.length){ list.innerHTML = '<div class="sub" style="padding:8px 0">Ingen steder i de valgte kategoriene ennå – prøv å slå på flere filtre.</div>'; }
  for (const {dist, venue:v} of hits){
    const c = C.CATS[v.category] || C.CATS.annet;
    const b = document.createElement('button');
    b.innerHTML = `<span class="dot" style="background:${c.color}"></span>
      <span><div class="nm">${esc(v.name || C.typeLabel(v.type))}</div>
      <div class="ty">${esc(C.typeLabel(v.type))}</div></span>
      <span class="di">${C.fmtDist(dist)}</span>`;
    b.onclick = () => openSheet(v);
    list.appendChild(b);
  }
  $('sheet').classList.remove('open');
  $('near').classList.add('open');
}

function openNear(){
  if (state.userPos) return renderNear();
  setUserLocationFromGPS(renderNear, () => openCityPicker('Velg sted for «Nær meg»:'));
}

/* ---------- Oppdag-fane ---------- */
const ICON = {
  free_flying:'🪂', parachuting:'🪂', kitesurfing:'🪁', cricket:'🏏', baseball:'⚾',
  climbing_adventure:'🧗', climbing:'🧗', escape_game:'🗝️', motocross:'🏍️', motor:'🏁',
  archery:'🎯', water_park:'🌊', trampoline_park:'🤸', disc_golf:'🥏', disc_golf_course:'🥏',
  ski_jumping:'⛷️', biathlon:'🎿', parkour:'🤸', rowing:'🚣', model_aerodrome:'🛩️',
  bowling:'🎳', '10pin':'🎳', ice_rink:'⛸️', horse_riding:'🐴', equestrian:'🐴',
  skateboard:'🛹', golf:'⛳', golf_course:'⛳', cliff_diving:'🤿', shooting:'🎯',
  tennis:'🎾', padel:'🎾', basketball:'🏀', volleyball:'🏐', beachvolleyball:'🏐',
  handball:'🤾', team_handball:'🤾', football:'⚽', soccer:'⚽', swimming:'🏊',
  fitness:'💪', fitness_centre:'💪', fitness_station:'💪', table_tennis:'🏓',
  marina:'⛵', boules:'🎯', sports_centre:'🏟️', multi:'🏟️', pitch:'🏟️', track:'🏃',
  athletics:'🏃', running:'🏃', gymnastics:'🤸', martial_arts:'🥋', yoga:'🧘',
  dance:'💃', miniature_golf:'⛳', chess:'♟️', scout:'⚜️', sport:'🏅'
};
const icon = t => ICON[t] || '📍';

const disc = { built:false };

function buildDiscover(){
  const body = $('disc-body');
  if (!state.userPos){
    body.innerHTML = `<div id="disc-empty">Slå på posisjon eller velg en by for å se hva som finnes rundt deg.<br>
      <button id="disc-empty-btn">📍 Bruk min posisjon</button>
      <button id="disc-city-btn" style="margin-left:8px;background:var(--panel);border-color:var(--line);color:var(--text)">Velg by</button></div>`;
    $('disc-empty-btn').onclick = requestDiscoverLocation;
    $('disc-city-btn').onclick = () => openCityPicker('Velg by:');
    return;
  }
  if (!state.venues.length){
    body.innerHTML = `<div id="disc-empty">Laster steder i området …</div>`;
    return;
  }
  const feed = C.buildFeed(state.venues, state.userPos.lat, state.userPos.lon, {radiusM:70000});
  let html = '';
  if (feed.gems.length){
    html += `<div class="sec-title">Skjulte perler i nærheten</div><div class="gem-grid">`;
    for (const g of feed.gems.slice(0, 12)){
      const v = g.venue, c = C.CATS[v.category] || C.CATS.annet;
      html += `<button class="gem" data-i="${v._i}" style="--gemc:${c.color}">
        <span class="glow"></span>
        <span class="ico">${icon(v.type)}</span>
        <span class="ty">${esc(C.typeLabel(v.type))}</span>
        <span class="nm">${esc(v.name || C.typeLabel(v.type))}</span>
        <span class="di">${C.fmtDist(g.dist)} unna</span>
      </button>`;
    }
    html += `</div>`;
  }
  if (feed.groups.length){
    html += `<div class="sec-title">Mer i området</div><div class="grp-row">`;
    for (const g of feed.groups.slice(0, 12)){
      const c = C.CATS[g.category] || C.CATS.annet;
      html += `<button class="grp" data-type="${esc(g.type)}" style="--grpc:${c.color}">
        <div class="ico">${icon(g.type)}</div>
        <div class="nm">${esc(C.typeLabel(g.type))}</div>
        <div class="mt"><b>${g.count}</b> i nærheten · fra ${C.fmtDist(g.nearest)}</div>
      </button>`;
    }
    html += `</div>`;
  }
  if (!html){
    const here = C.regionsForView(state.regions,
      [state.userPos.lon-0.3, state.userPos.lat-0.3, state.userPos.lon+0.3, state.userPos.lat+0.3]);
    html = here.length
      ? `<div id="disc-empty">Fant ingen registrerte steder akkurat her ennå.</div>`
      : `<div id="disc-empty">Dette området er ikke lastet inn ennå.<br>
         Kjør datainnsamlingen for fylket, eller velg en by der det finnes data.<br>
         <button id="disc-city-btn2">Velg en annen by</button></div>`;
  }
  body.innerHTML = html;
  const cityBtn2 = $('disc-city-btn2');
  if (cityBtn2) cityBtn2.onclick = () => openCityPicker('Velg by:');

  body.querySelectorAll('.gem').forEach(b => b.onclick = () => {
    const v = state.venues[+b.dataset.i];
    showTab('map');
    map.easeTo({center:[v.lon, v.lat], zoom:14, offset:[0,-90], duration:600});
    setTimeout(() => openSheet(v), 500);
  });
  body.querySelectorAll('.grp').forEach(b => b.onclick = () => {
    const type = b.dataset.type;
    // vis bare denne typen på kartet ved å snevre kategorier? enklere: zoom til nærmeste + åpne
    const near = C.nearest(state.venues, state.userPos.lat, state.userPos.lon, v => v.type === type && visible(v), 1);
    showTab('map');
    if (near.length){
      const v = near[0].venue;
      map.easeTo({center:[v.lon, v.lat], zoom:12.5, duration:600});
    }
  });
}

function requestDiscoverLocation(){
  const txt = $('disc-loc-txt'); txt.textContent = 'Henter posisjon …';
  setUserLocationFromGPS(
    () => { txt.textContent = posLabel(); buildDiscover(); },
    (reason) => { txt.textContent = 'Velg sted';
      if (reason === 'outside') openCityPicker('Fant deg utenfor Norge – velg by:');
      else openCityPicker('Fikk ikke posisjon – velg by:'); }
  );
}

/* Felles GPS-henting med Norge-validering. */
function setUserLocationFromGPS(onOk, onFail){
  if (!navigator.geolocation) return onFail('unsupported');
  toast('Henter posisjonen din …');
  navigator.geolocation.getCurrentPosition(
    p => {
      const { latitude:lat, longitude:lon } = p.coords;
      if (!C.inNorway(lat, lon)){
        toast('Posisjonen ser ut til å være utenfor Norge.');
        return onFail('outside');
      }
      state.userPos = { lat, lon, label: null };
      ensureRegionAt(lat, lon).then(() => onOk && onOk());
    },
    () => { toast('Fikk ikke posisjon – sjekk stedstjenester.'); onFail && onFail('denied'); },
    { enableHighAccuracy:true, timeout:9000, maximumAge:60000 }
  );
}

function setCity(city){
  state.userPos = { lat: city.lat, lon: city.lon, label: city.name };
  ensureRegionAt(city.lat, city.lon).then(() => {
    const txt = $('disc-loc-txt'); if (txt) txt.textContent = posLabel();
    buildDiscover();
    closeCityPicker();
    if ($('map-view').classList.contains('active'))
      map.easeTo({ center:[city.lon, city.lat], zoom:11, duration:600 });
  });
}

function posLabel(){
  if (!state.userPos) return 'Velg sted';
  return state.userPos.label || 'Min posisjon';
}

/* ---------- byvelger ---------- */
function openCityPicker(prompt){
  let el = $('citypicker');
  if (!el){
    el = document.createElement('div');
    el.id = 'citypicker'; el.className = 'sheet'; el.setAttribute('role','dialog');
    el.innerHTML = `<div class="grab"></div><button class="close" aria-label="Lukk">×</button>
      <h3 id="cp-title">Velg sted</h3>
      <button class="cp-gps" id="cp-gps">📍 Bruk min posisjon</button>
      <div class="cp-list" id="cp-list"></div>`;
    document.body.appendChild(el);
    el.querySelector('.close').onclick = closeCityPicker;
    $('cp-gps').onclick = () => { closeCityPicker(); requestDiscoverLocation(); };
    const list = $('cp-list');
    for (const c of C.CITIES){
      const b = document.createElement('button');
      b.className = 'cp-item'; b.textContent = c.name;
      b.onclick = () => setCity(c);
      list.appendChild(b);
    }
  }
  $('cp-title').textContent = prompt || 'Velg sted';
  closeSheets();
  el.classList.add('open');
}
function closeCityPicker(){ const el = $('citypicker'); if (el) el.classList.remove('open'); }

/* Last regionen som dekker et punkt (for Oppdag uten å flytte kartet). */
async function ensureRegionAt(lat, lon){
  const hits = state.regions.filter(r =>
    r.bbox[0] <= lon && lon <= r.bbox[2] && r.bbox[1] <= lat && lat <= r.bbox[3]);
  await Promise.all(hits.map(r => loadRegion(r.id, false)));
}

/* ---------- faner ---------- */
function showTab(tab){
  const onMap = tab === 'map';
  document.body.classList.toggle('tab-discover', !onMap);
  $('discover').classList.toggle('active', !onMap);
  $('map-view').classList.toggle('active', onMap);
  $('tab-discover').classList.toggle('active', !onMap);
  $('tab-map').classList.toggle('active', onMap);
  if (onMap){ closeSheets(); setTimeout(() => map.resize(), 60); }
  else { buildDiscover(); }
}
$('tab-discover').onclick = () => showTab('discover');
$('tab-map').onclick = () => showTab('map');
$('disc-loc').onclick = requestDiscoverLocation;
