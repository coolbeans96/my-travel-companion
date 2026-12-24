import { describe, expect, it } from 'vitest';
import {
  coordsFromText,
  fromCsv,
  fromGeoJson,
  fromKml,
  guessCategory,
  km,
  matchArea,
  matchPlaces,
  parsePlacesText,
  PlacesFileError,
  rematchAreas,
  toPlaces,
} from '../src/logic/places';
import { normalizeTrip } from '../src/model/validate';
import demo from '../src/model/demo-trip.json';
import type { Area } from '../src/model/schema';

describe('finding a saved place by typing', () => {
  const list = ['Old Café', 'Jerónimos Monastery', 'Café Central', 'Cafeteria', 'MAAT museum'].map((name) => ({ name }));
  const names = (q: string, max?: number) => matchPlaces(list, q, max).map((p) => p.name);
  it('ignores accents and capitals, and puts names that start with it first', () => {
    expect(names('jeronimos')).toEqual(['Jerónimos Monastery']);
    expect(names('CAFE')).toEqual(['Café Central', 'Cafeteria', 'Old Café']);
    expect(names('café', 2)).toEqual(['Café Central', 'Cafeteria']);
    expect(names('monast')).toEqual(['Jerónimos Monastery']);
  });
  it('waits for two letters', () => {
    expect(names('c')).toEqual([]);
    expect(names('  ')).toEqual([]);
    expect(names('zzz')).toEqual([]);
  });
});

describe('coordinates from links', () => {
  it('reads full Google Maps links and plain "lat, lng"', () => {
    expect(coordsFromText('https://www.google.com/maps/place/Castelo/@38.7139,-9.1335,17z')).toEqual({ lat: 38.7139, lng: -9.1335 });
    // The place's own pin wins over the map view centre.
    expect(
      coordsFromText('https://www.google.com/maps/place/X/@38.70,-9.10,15z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d38.7139!4d-9.1335'),
    ).toEqual({ lat: 38.7139, lng: -9.1335 });
    expect(coordsFromText('https://maps.google.com/?q=38.7139,-9.1394')).toEqual({ lat: 38.7139, lng: -9.1394 });
    expect(coordsFromText('https://www.google.com/maps/search/38.7139,+-9.1394')).toEqual({ lat: 38.7139, lng: -9.1394 });
    expect(coordsFromText(' 38.7139, -9.1394 ')).toEqual({ lat: 38.7139, lng: -9.1394 });
  });

  it('returns null for short links and nonsense', () => {
    expect(coordsFromText('https://maps.app.goo.gl/AbC123xyz')).toBeNull();
    expect(coordsFromText('Porto Campanhã Station')).toBeNull();
    expect(coordsFromText('https://x.test/@0,0')).toBeNull();
    expect(coordsFromText('%E0%A4%A')).toBeNull();
  });

  it('measures distance', () => {
    expect(km(38.7223, -9.1393, 41.1579, -8.6291)).toBeGreaterThan(270);
    expect(km(38.7223, -9.1393, 41.1579, -8.6291)).toBeLessThan(280);
  });
});

describe('file formats', () => {
  it('reads a Google Takeout saved list CSV', () => {
    const csv =
      '\ufeffTitle,Note,URL,Tags,Comment\r\n' +
      ',,,,\r\n' +
      'Manteigaria,"Custard tarts, warm","https://www.google.com/maps/place/Manteigaria/@38.7107,-9.1434,17z",,\r\n' +
      '"Time Out Market",,https://www.google.com/maps/search/Time+Out+Market,Food & drink,"go early"\r\n';
    const rows = fromCsv(csv, 'Lisbon food');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ name: 'Manteigaria', note: 'Custard tarts, warm', lat: 38.7107, lng: -9.1434, list: 'Lisbon food' });
    expect(rows[1]).toMatchObject({ name: 'Time Out Market', lat: null, tags: 'Food & drink', note: 'go early' });
  });

  it('reads KML folders, CDATA descriptions and points', () => {
    const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Trip map</name>
<Folder><name>Eat &amp; drink</name>
  <Placemark><name>Cervejaria Ramiro</name><description><![CDATA[Queue <b>early</b><br>cash only]]></description>
    <Point><coordinates>-9.1354,38.7206,0</coordinates></Point></Placemark>
</Folder>
<Folder><name>Sights</name>
  <Placemark><name>Belém Tower</name><Point><coordinates>
    -9.2160,38.6916,0
  </coordinates></Point></Placemark>
  <Placemark><name>Route line</name><LineString><coordinates>1,2,0 3,4,0</coordinates></LineString></Placemark>
</Folder>
<Placemark><name>No folder</name></Placemark>
</Document></kml>`;
    const rows = fromKml(kml, 'fallback');
    expect(rows.map((r) => [r.name, r.list, r.lat, r.lng])).toEqual([
      ['Cervejaria Ramiro', 'Eat & drink', 38.7206, -9.1354],
      ['Belém Tower', 'Sights', 38.6916, -9.216],
      ['Route line', 'Sights', null, null],
      ['No folder', 'fallback', null, null],
    ]);
    expect(rows[0].note).toBe('Queue early cash only');
  });

  it('reads Takeout Saved Places.json and plain GeoJSON', () => {
    const takeout = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          geometry: { coordinates: [0, 0], type: 'Point' },
          properties: { google_maps_url: 'http://maps.google.com/?cid=1&q=41.15,-8.61', location: { name: 'Bolhão Market', address: 'Porto' }, Comment: 'Seafood' },
        },
        { geometry: { coordinates: [-9.1335, 38.7139] }, properties: { name: 'Castelo' } },
        { properties: {} },
      ],
    });
    const rows = fromGeoJson(takeout, 'Saved');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ name: 'Bolhão Market', address: 'Porto', lat: 41.15, lng: -8.61, note: 'Seafood' });
    expect(rows[1]).toMatchObject({ name: 'Castelo', lat: 38.7139, lng: -9.1335 });
  });

  it('chooses the parser and explains bad files', () => {
    expect(parsePlacesText('x.json', '{"features":[{"properties":{"name":"A"}}]}')).toHaveLength(1);
    expect(parsePlacesText('doc.kml', '<kml><Placemark><name>B</name></Placemark></kml>')).toHaveLength(1);
    expect(() => parsePlacesText('a.json', '{oops')).toThrow(PlacesFileError);
    expect(() => parsePlacesText('notes.txt', 'just some words')).toThrow(PlacesFileError);
  });
});

describe('stop and booking locations in trip files', () => {
  it('keeps good pins and drops bad ones', () => {
    const raw = JSON.parse(JSON.stringify(demo));
    expect(normalizeTrip(raw).days[0].stops[0].geo).toMatchObject({ manual: false });
    raw.days[0].stops[0].geo = { lat: 95, lng: 10 };
    raw.days[0].stops[1].geo = { lat: 'north', lng: 2 };
    raw.days[0].stops[2].geo = { lat: 38.7, lng: -9.1, manual: true, query: 'x' };
    delete raw.bookings[0].geo;
    const t = normalizeTrip(raw);
    expect(t.days[0].stops[0].geo).toBeNull();
    expect(t.days[0].stops[1].geo).toBeNull();
    expect(t.days[0].stops[2].geo).toEqual({ lat: 38.7, lng: -9.1, manual: true, query: 'x' });
    expect(t.bookings[0].geo).toBeNull();
  });
});

describe('fitting places into the trip', () => {
  const areas: Area[] = [
    { id: 'baixa', name: 'Lisbon: Baixa', lat: 38.711, lng: -9.137, radiusKm: 1.5, keywords: ['chiado'] },
    { id: 'lisbon', name: 'Lisbon', lat: 38.72, lng: -9.14, radiusKm: 8, keywords: [] },
    { id: 'porto', name: 'Porto', keywords: ['ribeira'] },
  ];

  it('prefers the tightest area that covers the point', () => {
    expect(matchArea(areas, { name: 'x', address: '', lat: 38.7107, lng: -9.1434 })).toEqual({ areaId: 'baixa', guessed: false });
    expect(matchArea(areas, { name: 'x', address: '', lat: 38.75, lng: -9.15 })).toEqual({ areaId: 'lisbon', guessed: false });
  });

  it('falls back to names and keywords, marked as a guess', () => {
    expect(matchArea(areas, { name: 'Café in Ribeira', address: '', lat: null, lng: null })).toEqual({ areaId: 'porto', guessed: true });
    expect(matchArea(areas, { name: 'Shop', address: 'Rua Garrett, Chiado', lat: null, lng: null })).toEqual({ areaId: 'baixa', guessed: true });
    expect(matchArea(areas, { name: 'Somewhere', address: '', lat: 10, lng: 10 })).toEqual({ areaId: '', guessed: false });
  });

  it('guesses categories from tags, list names and place names', () => {
    const g = (name: string, list = '', tags = '') => guessCategory({ name, list, tags, note: '' });
    expect(g('Tasca do Chico')).toBe('food');
    expect(g('Ramen Bar Lisboa')).toBe('food');
    expect(g('Mercado do Bolhão market')).toBe('shop');
    expect(g('Porto Airport')).toBe('stay');
    expect(g('Miradouro da Graça')).toBe('sight');
    expect(g('Anything', 'Want to eat')).toBe('food');
    expect(g('Anything', '', 'Shopping; gifts')).toBe('shop');
  });

  it('skips places already in the trip and reports what happened', () => {
    const t = normalizeTrip(demo);
    const before = t.places.length;
    const res = toPlaces(t, [
      { name: t.places[0].name.toUpperCase(), list: 'L', lat: null, lng: null, address: '', note: '', url: '', tags: '' },
      { name: 'Brand new café', list: 'L', lat: null, lng: null, address: '', note: '', url: 'javascript:alert(1)', tags: '' },
      { name: 'Brand new café', list: 'L', lat: null, lng: null, address: '', note: '', url: '', tags: '' },
    ]);
    expect(res.skipped).toBe(2);
    expect(res.places).toHaveLength(1);
    expect(res.places[0]).toMatchObject({ category: 'food', url: '', visited: false });
    expect(res.noCoords).toBe(1);
    expect(t.places).toHaveLength(before);
  });

  it('re-matches when areas gain coordinates', () => {
    const t = normalizeTrip(demo);
    t.areas = [{ id: 'z', name: 'Zed', keywords: [] }];
    t.places = [{ id: 'p', name: 'P', category: 'sight', areaId: '', url: '', lat: 1, lng: 1, note: '', tags: '', list: '', visited: false, areaGuessed: false }];
    expect(rematchAreas(t)).toBe(0);
    t.areas[0] = { ...t.areas[0], lat: 1.01, lng: 1.01, radiusKm: 5 };
    expect(rematchAreas(t)).toBe(1);
    expect(t.places[0].areaId).toBe('z');
  });
});
