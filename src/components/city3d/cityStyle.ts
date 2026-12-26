import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';

/** Zadnji sloj podloge; zgrade i vozila idu iznad njega, a nazivi mjesta iznad svega */
export const LABELS_ABOVE = 'place';

const width = (at12: number, at16: number, at20: number) => ['interpolate', ['exponential', 1.5], ['zoom'], 12, at12, 16, at16, 20, at20] as never;

/** Podloga iz Stadijinih vektorskih pločica (OpenMapTiles), bojama usklađena sa zgradama */
export function cityStyle(night: boolean, key?: string): StyleSpecification {
  const query = key ? `?api_key=${encodeURIComponent(key)}` : '';
  const c = night
    ? { ground: '#1b2438', green: '#1d3a2c', wood: '#193326', water: '#0f3352', minor: '#33415f', major: '#5a5a58', rail: '#46506a', tram: '#6b7ba3', text: '#c9d5ee', halo: '#0d1322', horizon: '#1d2740', sky: '#070b16' }
    : { ground: '#eceae3', green: '#cfe3bd', wood: '#bcd7a9', water: '#a5cfe6', minor: '#ffffff', major: '#fff3d6', rail: '#b4b1ab', tram: '#8f98a8', text: '#364152', halo: '#ffffff', horizon: '#e3edf5', sky: '#7db7e6' };
  const road = (id: string, classes: string[], color: string, size: never): LayerSpecification => ({
    id, type: 'line', source: 'omt', 'source-layer': 'transportation',
    filter: ['all', ['in', ['get', 'class'], ['literal', classes]], ['!=', ['get', 'brunnel'], 'tunnel']],
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': size }
  });
  const fill = (id: string, layer: string, color: string, classes?: string[]): LayerSpecification => ({
    id, type: 'fill', source: 'omt', 'source-layer': layer,
    ...(classes && { filter: ['in', ['get', 'class'], ['literal', classes]] as never }), paint: { 'fill-color': color }
  });
  return {
    version: 8,
    glyphs: `https://tiles.stadiamaps.com/fonts/{fontstack}/{range}.pbf${query}`,
    sources: {
      omt: {
        type: 'vector', tiles: [`https://tiles.stadiamaps.com/data/openmaptiles/{z}/{x}/{y}.pbf${query}`], maxzoom: 14,
        attribution: '<a href="https://data.zagreb.hr/dataset/zg3d-2022-3d-model-gz">ZG3D 2022 © Grad Zagreb</a> © <a href="https://registry.opendata.aws/dataforgood-fb-forestsv2/">Meta/WRI CHMv2</a> © <a href="https://stadiamaps.com/">Stadia Maps</a> © <a href="https://openmaptiles.org/">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }
    },
    sky: { 'sky-color': c.sky, 'horizon-color': c.horizon, 'fog-color': c.horizon, 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.8, 'fog-ground-blend': 0.75, 'atmosphere-blend': 0 },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': c.ground } },
      fill('grass', 'landcover', c.green, ['grass', 'farmland']),
      fill('wood', 'landcover', c.wood, ['wood']),
      fill('green', 'landuse', c.green, ['cemetery', 'pitch', 'stadium', 'playground', 'zoo']),
      fill('park', 'park', c.green),
      fill('water', 'water', c.water),
      { id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway', paint: { 'line-color': c.water, 'line-width': width(1, 3, 10) } },
      { ...road('path', ['path', 'pedestrian'], c.minor, width(0, 1.2, 8)), minzoom: 15 } as LayerSpecification,
      { ...road('minor', ['minor', 'service', 'track'], c.minor, width(0.5, 6, 60)), minzoom: 13 } as LayerSpecification,
      road('major', ['secondary', 'tertiary'], c.major, width(1.2, 10, 110)),
      road('main', ['motorway', 'trunk', 'primary'], c.major, width(2, 14, 150)),
      road('rail', ['rail'], c.rail, width(0.6, 1.6, 6)),
      road('tram', ['transit'], c.tram, width(0.5, 1.6, 8)),
      {
        id: 'street', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 14.5,
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': ['Stadia Regular'], 'text-size': 12, 'text-pitch-alignment': 'map' },
        paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.4 }
      },
      {
        id: LABELS_ABOVE, type: 'symbol', source: 'omt', 'source-layer': 'place', maxzoom: 15,
        filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village', 'suburb', 'quarter', 'neighbourhood']]],
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Stadia Semibold'], 'text-size': ['match', ['get', 'class'], 'city', 17, 'town', 14, 12], 'text-max-width': 8 },
        paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.6 }
      }
    ]
  };
}
