# Aktivo

Kart over alt du kan gjøre i nærheten – aktiviteter, idrett og hobbyer i hele Norge,
bygget på åpne data fra OpenStreetMap.

## Kjøre lokalt

Appen henter data med `fetch`, så den må serveres (ikke åpnes som fil):

```bash
cd aktivo
python3 -m http.server 8000
# åpne http://localhost:8000
```

## Struktur

```
index.html            UI-skall og styling
app.js                Kart (MapLibre), filtre, søk, nær meg, detaljpanel
core.js               Ren logikk (søk, avstand, regionvalg) – delt med testene
data/index.json       Liste over fylker med bbox -> styrer lazy-lasting
data/<fylke>.json     Stedsdata per fylke
tools/build_dataset.py  Pipeline: Overpass-eksport -> renset datasett
test/test.js          Enhetstester (node test/test.js)
exports/              Råeksporter fra Overpass (input til pipelinen)
```

## Hele Norge med én kommando

På din egen maskin (krever bare Python 3, ingen pakker):

```bash
cd aktivo
python3 tools/fetch_norway.py        # alle 15 fylker (20–60 min)
node test/test.js                    # verifiser
```

Scriptet henter hvert fylke fra Overpass API (identifisert med offisielt
fylkesnummer), venter høflig mellom spørringer, prøver på nytt ved
overbelastning, og er gjenopptakbart – fylker som allerede ligger i
`exports/` hoppes over, så avbrudd er ufarlig. Til slutt kjøres
`build_dataset.py` automatisk og `data/` er komplett for hele landet.
Enkeltfylker: `python3 tools/fetch_norway.py trondelag oslo`

## Legge til / oppdatere et fylke manuelt (alternativ)

1. Gå til https://overpass-turbo.eu og kjør denne spørringen – bytt fylkesnavn:

```
[out:json][timeout:120];
{{geocodeArea:Trøndelag}}->.searchArea;
(
  nwr["leisure"~"^(bowling_alley|disc_golf_course|sports_centre|sports_hall|climbing|ice_rink|miniature_golf|escape_game|horse_riding|water_park|trampoline_park|golf_course|stadium|track|pitch|marina|fitness_centre|dance|amusement_arcade)$"](area.searchArea);
  nwr["sport"](area.searchArea);
  nwr["club"~"^(sport|scout|chess|model|astronomy|automobile|motorcycle)$"](area.searchArea);
)->.all;
(.all; - nwr.all["sport"="soccer"];);
out center;
```

2. Eksporter -> GeoJSON, lagre som `exports/trondelag.geojson`
   (filnavnet blir fylkes-id – bruk små bokstaver uten æøå:
   `oslo, akershus, ostfold, buskerud, innlandet, vestfold, telemark,
   agder, rogaland, vestland, more-og-romsdal, trondelag, nordland, troms, finnmark`)

3. Kjør pipelinen og testene:

```bash
python3 tools/build_dataset.py
node test/test.js
```

`data/index.json` oppdateres automatisk, og appen plukker opp det nye fylket
uten kodeendringer – det lastes når kartet flyttes dit, eller via fylkesvelgeren.

Merk: store fylker (Vestland, Innlandet) kan trenge to kjøringer i Overpass
hvis spørringen timer ut – øk `timeout` til 300, eller del i nord/sør og slå
sammen GeoJSON-filene før pipelinen.

## Deploy (Netlify)

Hele `aktivo/`-mappen er statisk – dra den inn i Netlify (eller koble repoet),
ingen byggesteg nødvendig. Samme oppsett som cortextest.

## Kjente begrensninger / neste steg

- Kartfliser fra Cartos gratistjeneste: greit for testing, bytt til
  OpenFreeMap/Protomaps (også gratis, mer rauset) før reell trafikk.
- Datakvalitet varierer med OSM-dekning per kommune; `quality`-feltet
  (god/middels/svak) styrer hva som vises som standard.
- Søket dekker bare fylker som er lastet inn. For nasjonalt søk: bygg en
  liten samlet søkeindeks (navn + fylke + koordinat) i pipelinen.
- Berikelse: Anleggsregisteret (ref:anlegg finnes allerede i dataene) og
  Google Places kan fylle åpningstider/telefon der OSM mangler det.
- Attribusjon: data © OpenStreetMap-bidragsyterne (ODbL) – behold kreditering.
