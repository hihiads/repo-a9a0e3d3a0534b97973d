import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { baseTiles } from '../services/baseTiles';
import { isPrague, isRijeka } from '../services/network';

/** Zadnji sloj podloge; zgrade i vozila idu iznad njega, a nazivi mjesta iznad svega */
export const LABELS_ABOVE = 'place';

const BUILDINGS_ATTRIBUTION = isPrague
  ? '<a href="https://geoportalpraha.cz/data-a-sluzby/7e6316e95cfe4f36ae06bbfb687bf34b">Budovy 3D © IPR Praha (CC BY 4.0)</a>'
  : isRijeka ? '© <a href="https://docs.overturemaps.org/attribution/">Overture Maps</a>, Microsoft (ODbL)'
  : '<a href="https://data.zagreb.hr/dataset/zg3d-2022-3d-model-gz">ZG3D 2022 © Grad Zagreb</a>';
const CITY_ATTRIBUTION = BUILDINGS_ATTRIBUTION + ' © <a href="https://registry.opendata.aws/dataforgood-fb-forestsv2/">Meta/WRI CHMv2</a>';

const width = (at12: number, at16: number, at20: number) => ['interpolate', ['exponential', 1.5], ['zoom'], 12, at12, 16, at16, 20, at20] as never;

type Look = 'day' | 'night' | 'minimal';
const COLORS = {
  day: { ground: '#eceae3', green: '#cfe3bd', wood: '#bcd7a9', water: '#a5cfe6', minor: '#ffffff', major: '#fff3d6', rail: '#b4b1ab', tram: '#8f98a8', text: '#364152', halo: '#ffffff', horizon: '#e3edf5', sky: '#7db7e6' },
  night: { ground: '#1b2438', green: '#1d3a2c', wood: '#193326', water: '#0f3352', minor: '#33415f', major: '#5a5a58', rail: '#46506a', tram: '#6b7ba3', text: '#c9d5ee', halo: '#0d1322', horizon: '#1d2740', sky: '#070b16' },
  minimal: { ground: '#f2f1ec', green: '#e3e8da', wood: '#dbe2d2', water: '#c9d6dc', minor: '#ffffff', major: '#ffffff', rail: '#c9c6bd', tram: '#a9a69d', text: '#5d5c56', halo: '#f2f1ec', horizon: '#ffffff', sky: '#ffffff' }
};
// Slova crta uređaj svojim fontom, pa se ne preuzimaju datoteke fontova
export const FONT = ['Arial'], FONT_BOLD = ['Arial Bold'];

/** Podloga iz OpenMapTiles pločica. `solid`: zgrade crta 3D sloj; `plain`: bez zgrada i zanimljivih mjesta, za slabe uređaje */
export function baseStyle(look: Look, { solid = false, plain = false } = {}): StyleSpecification {
  const c = COLORS[look];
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
    sources: {
      omt: {
        type: 'vector', tiles: [baseTiles.url], maxzoom: 14,
        attribution: solid ? `${CITY_ATTRIBUTION} ${baseTiles.attribution}` : baseTiles.attribution
      }
    },
    ...(solid && { sky: { 'sky-color': c.sky, 'horizon-color': c.horizon, 'fog-color': c.horizon, 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.8, 'fog-ground-blend': 0.75, 'atmosphere-blend': 0 } }),
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': c.ground } },
      fill('grass', 'landcover', c.green, ['grass', 'farmland']),
      fill('wood', 'landcover', c.wood, ['wood']),
      fill('green', 'landuse', c.green, ['cemetery', 'pitch', 'stadium', 'playground', 'zoo']),
      fill('park', 'park', c.green),
      fill('water', 'water', c.water),
      { id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway', paint: { 'line-color': c.water, 'line-width': width(1, 3, 10) } },
      ...(solid || plain ? [] : [{ ...fill('building', 'building', look === 'minimal' ? '#e6e4dc' : '#ddd8cc'), minzoom: 14 } as LayerSpecification]),
      { ...road('path', ['path', 'pedestrian'], c.minor, width(0, 1.2, 8)), minzoom: 15 } as LayerSpecification,
      { ...road('minor', ['minor', 'service', 'track'], c.minor, width(0.5, 6, 60)), minzoom: 13 } as LayerSpecification,
      road('major', ['secondary', 'tertiary'], c.major, width(1.2, 10, 110)),
      road('main', ['motorway', 'trunk', 'primary'], c.major, width(2, 14, 150)),
      road('rail', ['rail'], c.rail, width(0.6, 1.6, 6)),
      road('tram', ['transit'], c.tram, width(0.5, 1.6, 8)),
      {
        id: 'street', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 14.5,
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12, 'text-pitch-alignment': 'map' },
        paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.4 }
      },
      ...(solid || plain ? [] : [{
        id: 'poi', type: 'symbol', source: 'omt', 'source-layer': 'poi', minzoom: 15.5, filter: ['all', ['has', 'name'], ['<=', ['get', 'rank'], 14], ['!=', ['get', 'class'], 'bus']],
        layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11, 'text-max-width': 8 }, paint: { 'text-color': c.text, 'text-opacity': 0.8, 'text-halo-color': c.halo, 'text-halo-width': 1.4 }
      } as LayerSpecification]),
      {
        id: LABELS_ABOVE, type: 'symbol', source: 'omt', 'source-layer': 'place', maxzoom: 15,
        filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village', 'suburb', 'quarter', 'neighbourhood']]],
        layout: { 'text-field': ['get', 'name'], 'text-font': FONT_BOLD, 'text-size': ['match', ['get', 'class'], 'city', 17, 'town', 14, 12], 'text-max-width': 8 },
        paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.6 }
      }
    ]
  };
}
