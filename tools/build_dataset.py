#!/usr/bin/env python3
"""Bygger Aktivo-datasettet for hele Norge, ett fylke om gangen.

Bruk:
  1. Kjør Overpass-spørringen (se README) for et fylke i overpass-turbo.eu
  2. Eksporter som GeoJSON og lagre som  exports/<fylke-id>.geojson
     (f.eks. exports/vestfold.geojson, exports/trondelag.geojson)
  3. python3 tools/build_dataset.py
  -> skriver data/<fylke>.json for hvert fylke + oppdatert data/index.json

Navn på fylker hentes fra FYLKER-tabellen under; ukjente filnavn får
filnavnet som visningsnavn.
"""
import json, math, os, sys, glob
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
EXPORTS = os.path.join(ROOT, 'exports')
DATA = os.path.join(ROOT, 'data')

FYLKER = {
  'oslo':'Oslo', 'akershus':'Akershus', 'ostfold':'Østfold', 'buskerud':'Buskerud',
  'innlandet':'Innlandet', 'vestfold':'Vestfold', 'telemark':'Telemark', 'agder':'Agder',
  'rogaland':'Rogaland', 'vestland':'Vestland', 'more-og-romsdal':'Møre og Romsdal',
  'trondelag':'Trøndelag', 'nordland':'Nordland', 'troms':'Troms', 'finnmark':'Finnmark',
}

RACKET = {'tennis','padel','squash','badminton','table_tennis','basketball','volleyball',
          'beachvolleyball','handball','team_handball','cricket','baseball','boules',
          'american_football','rugby_union','dodgeball','chess'}
OUTDOOR = {'disc_golf','skateboard','kitesurfing','free_flying','equestrian','horse_riding',
           'archery','shooting','shooting_range','motor','motocross','bmx',
           'athletics','parkour','cliff_diving','golf','ski_jumping','toboggan','biathlon',
           'horse_racing','harness_racing','model_aerodrome','parachuting','swimming',
           'fitness','running','climbing','ski','skiing'}
INDOOR_LEISURE = {'bowling_alley','escape_game','trampoline_park','ice_rink','water_park',
                  'fitness_centre','dance','miniature_golf','amusement_arcade'}

def coord(f):
    g = f['geometry']
    if g['type'] == 'Point': return g['coordinates']
    cs = g['coordinates']
    if isinstance(cs[0][0], (int, float)):
        return [sum(c[0] for c in cs)/len(cs), sum(c[1] for c in cs)/len(cs)]
    flat = [c for ring in cs for c in ring]
    return [sum(c[0] for c in flat)/len(flat), sum(c[1] for c in flat)/len(flat)]

def is_fragment(p):
    if 'bridge' in p or 'aerialway' in p: return True
    if p.get('highway') in ('footway','via_ferrata','raceway','track','service','unclassified'): return True
    if p.get('golf') in ('green','rough','out_of_bounds','fairway','tee','bunker'): return True
    if 'piste:type' in p or 'piste:grooming' in p: return True
    if p.get('leisure') == 'track' and p.get('sport') in ('cycling','running','skiing',None) and 'name' not in p: return True
    if p.get('abandoned') == 'yes' or 'abandoned:leisure' in p or 'closed' in p: return True
    if p.get('leisure') == 'slipway': return True
    if p.get('shop'): return True
    if p.get('leisure') == 'swimming_pool' and 'name' not in p: return True
    if p.get('building') == 'yes' and len([k for k in p if not k.startswith('@')]) <= 3 and 'name' not in p: return True
    return False

def categorize(p):
    l, s = p.get('leisure',''), (p.get('sport','') or '').split(';')[0]
    if l == 'marina': return 'båtliv'
    if l in INDOOR_LEISURE: return 'innendørs og opplevelser'
    if l == 'disc_golf_course' or s == 'disc_golf': return 'utendørs'
    if s in ('climbing','climbing_adventure'):
        return 'innendørs og opplevelser' if p.get('building') or 'opening_hours' in p else 'utendørs'
    if s == 'swimming' and l in ('sports_centre',''): return 'innendørs og opplevelser'
    if l in ('sports_centre','sports_hall','stadium') or s == 'multi': return 'haller og organisert idrett'
    if p.get('club') in ('sport','scout','chess'): return 'haller og organisert idrett'
    if s in RACKET: return 'ball og racket'
    if s in OUTDOOR or l in ('horse_riding','swimming_area','fitness_station','golf_course'): return 'utendørs'
    if l == 'pitch': return 'ball og racket'
    if l == 'track': return 'utendørs'
    return 'annet'

def dist_m(a, b):
    dx = (a['lon']-b['lon']) * 111320 * math.cos(math.radians(a['lat']))
    dy = (a['lat']-b['lat']) * 110540
    return math.hypot(dx, dy)

def richness(v):
    return sum(bool(v[k]) for k in ('name','website','phone','email','opening_hours','operator','anleggsnr'))

GENERIC_NAMES = {'småbåtshavn','slip','ballbinge','grusbane','svømmehall','minigolf','sandvolleyball'}

def build_region(path, rid):
    feats = json.load(open(path, encoding='utf-8'))['features']
    cands = []
    for f in feats:
        p = f.get('properties', {})
        if is_fragment(p): continue
        lon, lat = coord(f)
        name = p.get('name')
        cands.append({
            'name': name, 'category': categorize(p),
            'type': (p.get('sport') or p.get('leisure') or p.get('club') or 'ukjent').split(';')[0],
            'lat': round(lat,6), 'lon': round(lon,6),
            'website': p.get('website') or p.get('contact:website') or p.get('contact:facebook'),
            'phone': p.get('phone') or p.get('mobile'),
            'email': p.get('email'),
            'opening_hours': p.get('opening_hours'),
            'operator': p.get('operator') or p.get('owner'),
            'anleggsnr': p.get('ref:anlegg'),
            'osm_id': p.get('@id'),
            'private': p.get('access') == 'private',
        })
    cands.sort(key=richness, reverse=True)
    venues = []
    for c in cands:
        dup = False
        generic = c['name'] and c['name'].lower() in GENERIC_NAMES
        for v in venues:
            same_name = (c['name'] and v['name'] and not generic
                         and c['name'].lower() == v['name'].lower())
            if same_name:                       # unike navn: ingen avstandsgrense innen fylket
                dup = True; break
            if dist_m(c, v) < 120 and c['type'] == v['type']:
                dup = True; break
        if not dup: venues.append(c)
    for v in venues:
        generic = v['name'] and v['name'].lower() in GENERIC_NAMES
        v['quality'] = ('god' if v['name'] and not generic and (v['website'] or v['phone'] or v['opening_hours'])
                        else 'middels' if v['name'] and not generic else 'svak')
    lons=[v['lon'] for v in venues]; lats=[v['lat'] for v in venues]
    region = {'id': rid, 'name': FYLKER.get(rid, rid.capitalize()),
              'bbox': [round(min(lons),4), round(min(lats),4), round(max(lons),4), round(max(lats),4)],
              'count': len(venues), 'file': rid + '.json'}
    json.dump({'region': region, 'venues': venues},
              open(os.path.join(DATA, region['file']), 'w', encoding='utf-8'), ensure_ascii=False)
    print(f"  {region['name']:20s} {len(feats):5d} rå -> {len(venues):4d} steder "
          f"(god {sum(v['quality']=='god' for v in venues)}, "
          f"middels {sum(v['quality']=='middels' for v in venues)}, "
          f"svak {sum(v['quality']=='svak' for v in venues)})")
    return region

def main():
    os.makedirs(DATA, exist_ok=True)
    files = sorted(glob.glob(os.path.join(EXPORTS, '*.geojson')))
    if not files:
        sys.exit(f"Ingen filer i {EXPORTS}/ – legg fylkeseksporter der som <fylke>.geojson")
    regions = []
    print("Bygger datasett:")
    for path in files:
        rid = os.path.splitext(os.path.basename(path))[0].lower()
        regions.append(build_region(path, rid))
    json.dump({'regions': sorted(regions, key=lambda r: r['name'])},
              open(os.path.join(DATA, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f"\nFerdig: {len(regions)} fylker, {sum(r['count'] for r in regions)} steder totalt -> data/")

if __name__ == '__main__':
    main()
