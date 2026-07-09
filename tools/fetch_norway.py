#!/usr/bin/env python3
"""Henter aktivitetsdata for hele Norge fra Overpass API – ett fylke om gangen.

Bruk (på din egen maskin, krever bare Python 3 – ingen pakker):
    python3 tools/fetch_norway.py            # alle 15 fylker
    python3 tools/fetch_norway.py vestfold trondelag   # bare utvalgte

Scriptet er gjenopptakbart: fylker som allerede ligger i exports/ hoppes over.
Etterpå kjøres tools/build_dataset.py automatisk.

Vær tålmodig: Overpass er en gratis delt tjeneste. Scriptet venter mellom
spørringer og prøver på nytt ved overbelastning. Hele Norge tar typisk
20–60 minutter.
"""
import json, os, sys, time, urllib.request, urllib.parse, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
EXPORTS = os.path.join(ROOT, 'exports')

# Fylker identifisert med offisielt fylkesnummer (ref i OSM) – mer robust
# enn navn, som kan ha samiske/kvenske tilleggsnavn.
FYLKER = [
    ('oslo', '03'), ('rogaland', '11'), ('more-og-romsdal', '15'),
    ('nordland', '18'), ('ostfold', '31'), ('akershus', '32'),
    ('buskerud', '33'), ('innlandet', '34'), ('vestfold', '39'),
    ('telemark', '40'), ('agder', '42'), ('vestland', '46'),
    ('trondelag', '50'), ('troms', '55'), ('finnmark', '56'),
]

ENDPOINTS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
]

QUERY = r'''
[out:json][timeout:600][maxsize:1073741824];
// NB: bruk ISO3166-2 (NO-11 osv.), IKKE bare ref="11" – en naken ref
// matcher admin_level=4-områder i hele verden (algeriske wilayaer,
// paraguayanske departementer m.m.) og forurenser datasettet.
area["boundary"="administrative"]["admin_level"="4"]["ISO3166-2"="NO-{ref}"]->.a;
(
  nwr["leisure"~"^(bowling_alley|disc_golf_course|sports_centre|sports_hall|climbing|ice_rink|miniature_golf|escape_game|horse_riding|water_park|trampoline_park|golf_course|stadium|track|pitch|marina|fitness_centre|dance|amusement_arcade)$"](area.a);
  nwr["sport"](area.a);
  nwr["club"~"^(sport|scout|chess|model|astronomy|automobile|motorcycle)$"](area.a);
)->.all;
(.all; - nwr.all["sport"="soccer"];);
out center;
'''

def overpass_to_geojson(data):
    """Konverterer Overpass-JSON (out center) til GeoJSON FeatureCollection."""
    feats = []
    for el in data.get('elements', []):
        if 'lat' in el:
            lon, lat = el['lon'], el['lat']
        elif 'center' in el:
            lon, lat = el['center']['lon'], el['center']['lat']
        else:
            continue
        props = dict(el.get('tags', {}))
        props['@id'] = f"{el['type']}/{el['id']}"
        feats.append({'type': 'Feature', 'properties': props,
                      'geometry': {'type': 'Point', 'coordinates': [lon, lat]}})
    return {'type': 'FeatureCollection', 'features': feats}

def fetch(fid, ref):
    q = QUERY.format(ref=ref)
    body = urllib.parse.urlencode({'data': q}).encode()
    for attempt in range(1, 6):
        ep = ENDPOINTS[(attempt - 1) % len(ENDPOINTS)]
        try:
            req = urllib.request.Request(ep, data=body,
                headers={'User-Agent': 'Aktivo-dataset-builder/1.0'})
            with urllib.request.urlopen(req, timeout=660) as r:
                data = json.load(r)
            n = len(data.get('elements', []))
            if n == 0:
                print(f'    Advarsel: 0 treff for {fid} – sjekk fylkesref {ref}')
            return overpass_to_geojson(data)
        except Exception as e:
            wait = 30 * attempt
            print(f'    Forsøk {attempt} feilet ({type(e).__name__}: {e}) – venter {wait}s …')
            time.sleep(wait)
    raise SystemExit(f'Ga opp på {fid} etter 5 forsøk. Kjør scriptet igjen senere – '
                     f'det fortsetter der det slapp.')

def main():
    os.makedirs(EXPORTS, exist_ok=True)
    wanted = [a.lower() for a in sys.argv[1:]] or [f for f, _ in FYLKER]
    todo = [(f, r) for f, r in FYLKER if f in wanted]
    if not todo:
        raise SystemExit('Ukjent fylke. Gyldige: ' + ', '.join(f for f, _ in FYLKER))
    print(f'Henter {len(todo)} fylker fra Overpass …\n')
    for fid, ref in todo:
        out = os.path.join(EXPORTS, fid + '.geojson')
        if os.path.exists(out):
            print(f'  {fid:18s} finnes allerede – hopper over')
            continue
        print(f'  {fid:18s} henter …', flush=True)
        gj = fetch(fid, ref)
        json.dump(gj, open(out, 'w', encoding='utf-8'), ensure_ascii=False)
        print(f'  {fid:18s} OK – {len(gj["features"])} features')
        time.sleep(15)   # høflig pause mellom spørringer
    print('\nBygger datasettet …\n')
    subprocess.run([sys.executable, os.path.join(HERE, 'build_dataset.py')], check=True)
    print('\nFerdig. Kjør gjerne testene: node test/test.js')

if __name__ == '__main__':
    main()
