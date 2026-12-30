export interface VehicleHistoryDay {
  date: string;
  today: string;
  earliest: string;
  available: boolean;
  vehicles: {
    zetId: string;
    type: 'bus' | 'tram' | 'trolleybus';
    firstSeenAt: number;
    lines: { line: string; firstSeenAt: number }[];
  }[];
}

export interface Vehicle {
  id: string;
  type: 'bus' | 'tram' | 'trolleybus' | 'unknown';
  line: string;
  direction: string;
  lat: number;
  lon: number;
  lastUpdate: number;
  zetId?: string | null;
  garageNumber?: string | null;
  registrationNumber?: string | null;
  model?: string;
  rare?: boolean;
  /** Vozilo je potvrđeno daleko od trase svoje vožnje: vjerojatno vozi obilaznim putem */
  offRoute?: boolean;
  /** Smjer kretanja u stupnjevima (0 = sjever, 90 = istok), ako ga feed šalje */
  bearing?: number | null;
  /** Kašnjenje vožnje u sekundama (pozitivno = kasni), ako ga feed objavljuje */
  delaySeconds?: number | null;
  /** GTFS shape_id trase kojom vozilo vozi; služi za određivanje smjera */
  shapeId?: string | null;
  modelSource?: string;
  /** Pogon Autotrolejevog busa */
  drive?: 'diesel' | 'CNG' | 'electric';
  lowFloor?: boolean;
  currentStopSequence?: number | null;
  currentStatus?: number | null;
  tripId?: string | null;
  routeId?: string | null;
  /** Položaj je pomaknut od zadnjeg GPS-a po trasi, brzinom iz voznog reda; `ahead` su metri do idućeg osvježavanja */
  estimated?: boolean;
  ahead?: number;
  source: 'demo' | 'gtfs' | 'realtime';
}

export interface Stop {
  id: string;
  name: string;
  lat: number;
  lon: number;
  code?: string | null;
  wheelchairAccessible?: boolean;
  cityId?: string;
}

export interface Route {
  id: string;
  shortName: string;
  longName: string;
  type: 'bus' | 'tram' | 'trolleybus';
  color?: string | null;
  textColor?: string | null;
  /** Noćna linija (većina vožnji između 22:30 i 4:30) */
  night?: boolean;
}

/** Bajs (javni bicikli Zagreb) stanica sa slobodnim biciklima i mjestima */
export interface BikeStation {
  id: string;
  name: string;
  lat: number;
  lon: number;
  bikes: number;
  docks: number;
}

/** Tramvaji koji u istom smjeru minutama stoje jedan iza drugoga; `path` je dionica pruge */
export interface TramJam {
  id: string;
  path: [number, number][];
  lines: string[];
  trams: number;
  minutes: number;
}

export interface TransitShape {
  id: string;
  routeId: string;
  /** Vožnja iz spremišta ili u njega: ne crta se kao trasa linije */
  depot?: boolean;
  color?: string | null;
  coordinates: [number, number][];
}

export interface Departure {
  timestamp: number;
  source: 'scheduled' | 'live' | 'estimated';
  type: 'bus' | 'tram' | 'trolleybus' | 'unknown';
  time: string;
  /** Vrijeme po voznom redu (kad se razlikuje od `time` zbog kašnjenja) */
  scheduledTime?: string;
  /** Kašnjenje u sekundama kad postoji podatak uživo ili procjena; inače null */
  delaySeconds?: number | null;
  route: string;
  direction: string;
  tripId: string;
  /** ZET je otkazao vožnju: vozilo neće doći */
  cancelled?: boolean;
}

export interface City {
  id: string;
  name: string;
  operator: string;
  center: [number, number];
  zoom: number;
  status: 'active' | 'coming_soon' | 'unavailable';
  hasRealtime: boolean;
  supportedTypes: ('bus' | 'tram')[];
}

export interface VehicleResponse {
  jams?: TramJam[];
  status: 'demo' | 'live' | 'unavailable';
  message?: string;
  maintenance?: boolean;
  lastUpdate: number;
  staleVehiclesDropped?: number;
  vehicles: Vehicle[];
  /** Položaji po voznom redu; server ih šalje samo dok nema podataka uživo */
  predicted?: Vehicle[];
  source: string;
}

export interface StopsResponse {
  stops: Stop[];
  status: 'loaded' | 'unavailable';
  count?: number;
}

export interface RoutesResponse {
  routes: Route[];
  status: 'loaded' | 'unavailable';
  count?: number;
}

export interface StopDeparturesResponse {
  stop: {
    id: string;
    name: string;
    lat: number;
    lon: number;
  };
  departures: Departure[];
  realtime?: string;
  message?: string;
}

export interface VehicleProfile extends Vehicle {
  progressSource: 'live' | 'estimated' | 'scheduled' | 'unavailable';
  timetableDiagnostic?: { tripId: string | null; tripInTimetable: boolean; indexedTrips: number; timetableLoadedAt: string | null; timetableError: string | null };
  stops: {
    id: string;
    name: string;
    sequence: number;
    status: 'passed' | 'current' | 'upcoming' | 'unknown';
    /** Procijenjeni dolazak (epoch ms) za stanice koje vozilo još nije prošlo */
    eta?: number | null;
    /** live: ZET-ovo predviđanje ili kašnjenje uživo; estimated: kašnjenje procijenjeno iz voznog reda; scheduled: vozni red */
    etaSource?: 'live' | 'estimated' | 'scheduled' | 'skipped' | null;
  }[];
}

export interface SystemStatus {
  gtfsLoaded: boolean;
  lastGtfsUpdate: string | null;
  stats: {
    routes: number;
    stops: number;
    trips: number;
    stopTimes: number;
  };
}
