/* Aktivo core – ren logikk uten DOM/kart, slik at den kan enhetstestes i Node. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.AktivoCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  const TYPE_NO = {
    tennis:'Tennisbane', padel:'Padelbane', basketball:'Basketballbane', volleyball:'Volleyballbane',
    beachvolleyball:'Sandvolleyballbane', handball:'Håndballbane', team_handball:'Håndballbane',
    cricket:'Cricketbane', baseball:'Baseballbane', table_tennis:'Bordtennisbord', boules:'Boulebane',
    chess:'Utendørs sjakk', disc_golf:'Discgolfbane', disc_golf_course:'Discgolfbane',
    skateboard:'Skatepark', kitesurfing:'Kitespot', free_flying:'Paragliding-takeoff',
    equestrian:'Rideanlegg', horse_riding:'Rideanlegg', archery:'Bueskytterbane',
    shooting:'Skytebane', shooting_range:'Skytebane', motor:'Motorbane', motocross:'Motocrossbane',
    bmx:'BMX-bane', athletics:'Friidrettsanlegg', parkour:'Parkourpark', cliff_diving:'Stupeklippe',
    golf:'Golfbane', golf_course:'Golfbane', ski_jumping:'Hoppbakke', toboggan:'Akebakke',
    biathlon:'Skiskytteranlegg', swimming:'Svømming', swimming_area:'Badeplass',
    fitness:'Treningspark', fitness_station:'Treningspark', fitness_centre:'Treningssenter',
    climbing:'Klatring', climbing_adventure:'Klatrepark', '10pin':'Bowlinghall',
    bowling:'Bowlinghall', bowling_alley:'Bowlinghall', escape_game:'Escape room',
    trampoline_park:'Trampolinepark', ice_rink:'Ishall/skøytebane', water_park:'Vannpark',
    miniature_golf:'Minigolf', dance:'Dansesal', gymnastics:'Turnhall', martial_arts:'Kampsport',
    multi:'Flerbrukshall', sports_centre:'Idrettsanlegg', stadium:'Stadion', pitch:'Bane',
    marina:'Båthavn', track:'Bane', rowing:'Roklubb', yoga:'Yogastudio', sport:'Idrettsklubb',
    scout:'Speidergruppe', model_aerodrome:'Modellflyplass', parachuting:'Fallskjermfelt',
    horse_racing:'Travbane', harness_racing:'Travbane', ice_hockey:'Ishall', running:'Løpebane',
    american_football:'Amerikansk fotball', rugby_union:'Rugbybane', dodgeball:'Kanonballbane',
    ice_skating:'Skøytebane', soccer:'Fotballbane', bandy:'Bandybane', ski:'Skianlegg'
  };

  const CATS = {
    'ball og racket':              { label: 'Ball og racket',  color: '#ffb020' },
    'utendørs':                    { label: 'Utendørs',        color: '#34c98b' },
    'haller og organisert idrett': { label: 'Haller og idrett',color: '#6e8bff' },
    'innendørs og opplevelser':    { label: 'Innendørs',       color: '#e660a8' },
    'båtliv':                      { label: 'Båtliv',          color: '#41c7e0' },
    'annet':                       { label: 'Annet',           color: '#9aa0aa' }
  };

  function typeLabel(t) {
    if (!t) return 'Aktivitet';
    return TYPE_NO[t] || t.replace(/_/g, ' ');
  }

  function norm(s) {
    return (s || '').toLowerCase().trim();
  }

  /* Forhåndsberegnet søkenøkkel per venue – kalles én gang ved lasting. */
  function searchKey(v) {
    return norm([v.name, typeLabel(v.type), v.type, v.operator].filter(Boolean).join(' '));
  }

  function searchVenues(venues, query, limit) {
    const q = norm(query);
    if (q.length < 2) return [];
    const starts = [], contains = [];
    for (const v of venues) {
      const k = v._key || (v._key = searchKey(v));
      const i = k.indexOf(q);
      if (i === 0) starts.push(v);
      else if (i > 0) contains.push(v);
      if (starts.length >= limit) break;
    }
    return starts.concat(contains).slice(0, limit || 8);
  }

  function haversineM(lat1, lon1, lat2, lon2) {
    const R = 6371000, r = Math.PI / 180;
    const dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
    const a = Math.sin(dLat / 2) ** 2 +
              Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  function nearest(venues, lat, lon, filterFn, n) {
    const out = [];
    for (const v of venues) {
      if (filterFn && !filterFn(v)) continue;
      out.push([haversineM(lat, lon, v.lat, v.lon), v]);
    }
    out.sort((a, b) => a[0] - b[0]);
    return out.slice(0, n || 15).map(([d, v]) => ({ dist: d, venue: v }));
  }

  function fmtDist(m) {
    return m < 950 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km';
  }

  /* bbox = [minLon, minLat, maxLon, maxLat] */
  function bboxIntersects(a, b) {
    return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
  }

  function regionsForView(regions, viewBbox) {
    return regions.filter(r => bboxIntersects(r.bbox, viewBbox));
  }

  /* ---------- Oppdag-feed ----------
     Filosofi: en "perle" er en aktivitet det finnes få av. Vanlige typer
     (tennis, fotball, treningssenter) grupperes til samlekort. Sjeldne typer
     (paragliding, cricket, kite) løftes fram som enkeltkort. */

  // Hvor "spesiell" en type er, uavhengig av antall – håndplukket smaksprofil.
  const RARITY_BOOST = {
    free_flying: 3, parachuting: 3, kitesurfing: 3, cliff_diving: 3, cricket: 3,
    baseball: 2.5, climbing_adventure: 2.5, escape_game: 2.5, motocross: 2,
    archery: 2, water_park: 2, trampoline_park: 2, disc_golf: 2, motor: 2,
    ski_jumping: 2, biathlon: 2, parkour: 2, rowing: 1.8, model_aerodrome: 1.8,
    bowling: 1.5, '10pin': 1.5, ice_rink: 1.5, climbing: 1.5, horse_riding: 1.2,
    equestrian: 1.2, skateboard: 1.2, golf: 1.1
  };
  // Hverdagslige typer som grupperes i stedet for å fylle feeden.
  const COMMON_TYPES = new Set([
    'tennis','pitch','multi','sports_centre','fitness','fitness_centre','fitness_station',
    'basketball','volleyball','beachvolleyball','handball','team_handball','track',
    'athletics','running','swimming','table_tennis','marina','boules','soccer'
  ]);

  /* Bygg feed-kort fra en posisjon. Returnerer en blandet liste:
     {kind:'gem', venue, dist, score}  og  {kind:'group', type, category, items, nearest} */
  function buildFeed(venues, lat, lon, opts) {
    opts = opts || {};
    const maxM = opts.radiusM || 60000;       // standard 60 km rekkevidde
    const counts = {};
    for (const v of venues) counts[v.type] = (counts[v.type] || 0) + 1;

    // alt innen rekkevidde, med avstand
    const near = [];
    for (const v of venues) {
      if (v.quality === 'svak') continue;     // perler trenger navn
      const d = haversineM(lat, lon, v.lat, v.lon);
      if (d <= maxM) near.push({ v, d });
    }
    near.sort((a, b) => a.d - b.d);

    const BAD_NAME = /ikke bruk|do not use|fixme|gammel|nedlagt/i;
    const gems = [], groupsByType = {};
    const seenGemTypes = {};
    for (const { v, d } of near) {
      if (v.name && BAD_NAME.test(v.name)) continue;
      const common = COMMON_TYPES.has(v.type);
      if (common) {
        (groupsByType[v.type] || (groupsByType[v.type] = [])).push({ v, d });
        continue;
      }
      // sjeldenhet: få av typen + nærhet + smaksboost; maks 2 per type i toppen
      const rarity = 1 / Math.log2((counts[v.type] || 1) + 2);
      const prox = 1 - Math.min(d, maxM) / maxM;
      const boost = RARITY_BOOST[v.type] || 1;
      const cap = (seenGemTypes[v.type] = (seenGemTypes[v.type] || 0) + 1);
      const score = (rarity * 2 + prox) * boost / (cap > 1 ? cap : 1);
      gems.push({ kind: 'gem', venue: v, dist: d, score });
    }
    gems.sort((a, b) => b.score - a.score);

    const groups = Object.entries(groupsByType)
      .map(([type, items]) => ({
        kind: 'group', type, category: items[0].v.category,
        count: items.length, nearest: items[0].d,
        items: items.slice(0, 12).map(x => x.v)
      }))
      .sort((a, b) => a.nearest - b.nearest);

    return { gems, groups };
  }

  /* ---------- posisjon ---------- */
  // Grov avgrensning av Fastlands-Norge (inkl. litt slingringsmonn).
  const NORWAY_BBOX = [4.0, 57.6, 31.5, 71.5];

  function inNorway(lat, lon) {
    return lon >= NORWAY_BBOX[0] && lon <= NORWAY_BBOX[2] &&
           lat >= NORWAY_BBOX[1] && lat <= NORWAY_BBOX[3];
  }

  // Større byer for manuelt valg (navn, lat, lon, fylkes-id for datalasting).
  const CITIES = [
    { name: 'Oslo',        lat: 59.9139, lon: 10.7522, region: 'oslo' },
    { name: 'Bergen',      lat: 60.3913, lon: 5.3221,  region: 'vestland' },
    { name: 'Trondheim',   lat: 63.4305, lon: 10.3951, region: 'trondelag' },
    { name: 'Stavanger',   lat: 58.9700, lon: 5.7331,  region: 'rogaland' },
    { name: 'Drammen',     lat: 59.7440, lon: 10.2045, region: 'buskerud' },
    { name: 'Fredrikstad', lat: 59.2181, lon: 10.9298, region: 'ostfold' },
    { name: 'Kristiansand',lat: 58.1467, lon: 7.9956,  region: 'agder' },
    { name: 'Tromsø',      lat: 69.6492, lon: 18.9553, region: 'troms' },
    { name: 'Sandnes',     lat: 58.8524, lon: 5.7352,  region: 'rogaland' },
    { name: 'Tønsberg',    lat: 59.2674, lon: 10.4076, region: 'vestfold' },
    { name: 'Ålesund',     lat: 62.4722, lon: 6.1495,  region: 'more-og-romsdal' },
    { name: 'Bodø',        lat: 67.2804, lon: 14.4049, region: 'nordland' },
    { name: 'Hamar',       lat: 60.7945, lon: 11.0680, region: 'innlandet' },
    { name: 'Skien',       lat: 59.2097, lon: 9.6090,  region: 'telemark' },
    { name: 'Sandefjord',  lat: 59.1313, lon: 10.2166, region: 'vestfold' },
    { name: 'Bærum',       lat: 59.8939, lon: 10.5450, region: 'akershus' },
    { name: 'Lillehammer', lat: 61.1153, lon: 10.4662, region: 'innlandet' },
    { name: 'Alta',        lat: 69.9689, lon: 23.2716, region: 'finnmark' },
  ];

  return { TYPE_NO, CATS, typeLabel, norm, searchKey, searchVenues,
           haversineM, nearest, fmtDist, bboxIntersects, regionsForView,
           RARITY_BOOST, COMMON_TYPES, buildFeed,
           NORWAY_BBOX, inNorway, CITIES };
});
