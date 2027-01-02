import { t } from './services/i18n';
import { useBackCloses } from './services/backButton';
import { isPrague, isRijeka, isZagreb, followLocation, networkCityId, networkHome, timetableCity } from './services/network';
import { lazy, Suspense, useState, useEffect, useMemo, useRef } from 'react';
import MapView, { type MapPosition, type MapViewProps } from './components/MapView';
import { loadBaseTiles } from './services/baseTiles';
import { devicePrefers3d } from './services/mapPower';
import MapFallback from './components/city3d/MapFallback';
import SiteAnnouncement from './components/SiteAnnouncement';
import Header from './components/Header';
import MinimalHeader from './components/MinimalHeader';
import SettingsDialog, { SettingsEntry } from './components/SettingsDialog';
import MenuHelp from './components/MenuHelp';
import { useSiteDesign } from './services/siteDesign';
import FilterPanel from './components/FilterPanel';
import VehicleSearch from './components/VehicleSearch';
import VehicleCard from './components/VehicleCard';
// Prozori koji se otvaraju tek na zahtjev korisnika ne ulaze u početnu skriptu
const VehicleProfileModal = lazy(() => import('./components/VehicleProfileModal'));
const SchedulePanel = lazy(() => import('./components/SchedulePanel'));
const AuthModal = lazy(() => import('./components/Auth/AuthModal'));
const PlusPanel = lazy(() => import('./components/PlusPanel'));
const DelayCertificatePanel = lazy(() => import('./components/DelayCertificatePanel'));
const MyRidesPanel = lazy(() => import('./components/MyRidesPanel'));
const CityMap = lazy(async () => { const [module] = await Promise.all([import('./components/city3d/CityMap'), loadBaseTiles()]); return module; });
const PlannerPanel = lazy(() => import('./components/PlannerPanel'));
import { api, AuthStatus } from './api';
import { useAuth } from './contexts/AuthContext';
import { Vehicle, City, Route, Stop, TransitShape, BikeStation, TramJam } from './types';
import CookieNotice from './components/CookieNotice';
import Presence from './components/Presence';
import { readPreference, readStoredStringList, writePreference } from './services/localPreferences';
import { pollVisible } from './services/pollVisible';
import { LoadError } from './components/ErrorBoundary';
import { applyTheme, readTheme } from './services/theme';
import { getDevicePosition, quietLocation } from './services/deviceLocation';
import { API_ROOT, isNativeApp } from './services/platform';
import NativeTabBar, { type NativeTab } from './components/NativeTabBar';
import DeleteAccountDialog from './components/DeleteAccountDialog';
import { Bell, CalendarDays, ChevronRight, FileCheck, Navigation, Gem, History, LocateFixed, LogIn, LogOut, MapPin, Search as SearchIcon, Moon, Ticket } from 'lucide-react';
import { alertsAllowed, showAlert } from './services/alerts';
import InstallAppPrompt from './components/InstallAppPrompt';
import ZetDownPopup from './components/ZetDownPopup';
import TransitLoadingAnimation from './components/TransitLoadingAnimation';
import { reportActivity, startPresenceReports } from './services/activity';
import { useLineStatus } from './services/lineStatus';
import { useFavorites } from './services/favorites';
import { useVehicleIconStyle } from './services/vehicleIconStyle';
import VehicleIconPicker from './components/VehicleIconPicker';
import StopNextDepartures from './components/StopNextDepartures';
import NotificationsPanel from './components/NotificationsPanel';
import { distanceMeters, walkingMinutes } from './services/geo';
import { isStepFree } from './services/lowFloor';
import { emptyDraft, type PlanDraft } from './services/planner';

// Na mobitelu kartica vozila prekriva donju polovicu karte: centar se spušta da vozilo ostane vidljivo iznad nje
// (~0,85 m po pikselu na zoomu 17 u Zagrebu; 3D karta ima vlastiti pomak)
function vehicleFocus(vehicle: { lat: number; lon: number }): [number, number] {
  const shift = window.innerWidth < 768 ? window.innerHeight * 0.22 * 0.85 / 111_320 : 0;
  return [vehicle.lat - shift, vehicle.lon];
}
// Odabrano vozilo gledamo izbliza: u 3D-u se vidi model, a na 2D karti bi izbliza izašlo sa zaslona prije nove lokacije
const VEHICLE_ZOOM = 20, FLAT_MAX_ZOOM = 17;

// Noć u Zagrebu: od 23:00 do 4:30, kad većinom voze noćne linije
function isZagrebNight(now = new Date()) {
  const [hour, minute] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(now).split(':').map(Number);
  return hour >= 23 || hour * 60 + minute < 4 * 60 + 30;
}

function App() {
  const { user, logout, refreshUser } = useAuth();
  const [selectedCity, setSelectedCity] = useState<City | null>(null);
  // Android/iOS: vlastiti izgled aplikacije (donja traka, karta preko cijelog ekrana); web ostaje kakav jest
  const native = isNativeApp();
  const [tab, setTab] = useState<NativeTab>('map');
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  // PID se nudi u izborniku samo kad ga server poslužuje (PRAHA_ENABLED)
  const [pragueAvailable, setPragueAvailable] = useState(isPrague);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [stops, setStops] = useState<Stop[]>([]);
  const [shapes, setShapes] = useState<TransitShape[]>([]);
  const [selectedVehicle, setSelectedVehicle] = useState<Vehicle | null>(null);
  const [profileVehicle, setProfileVehicle] = useState<Vehicle | null>(null);
  const [selectedStop, setSelectedStop] = useState<Stop | null>(null);
  // 'stop' opens the selected stop's departures, 'menu' starts from the line list
  const [showSchedule, setShowSchedule] = useState<false | 'stop' | 'menu'>(false);
  const [showVehicleSearch, setShowVehicleSearch] = useState(false);
  const [showMapMenu, setShowMapMenu] = useState(false);
  const [showSettings, setShowSettings] = useState(() => new URLSearchParams(location.search).has('design-purchase'));
  const appearance = useSiteDesign();
  const [showNotifications, setShowNotifications] = useState(false);
  const [certificate, setCertificate] = useState<{ tripId?: string; line?: string } | null>(null);
  const [showRides, setShowRides] = useState(false);
  // Transitly Plus panel; zetId otvara reprodukciju tog vozila
  const [plus, setPlus] = useState<{ zetId: string } | null>(null);
  // Planer puta: unos ostaje zapamćen dok se odredište bira na karti i nakon zatvaranja
  const [showPlanner, setShowPlanner] = useState(false);
  const [planDraft, setPlanDraft] = useState<PlanDraft>(emptyDraft);
  const [pickingPlace, setPickingPlace] = useState<'from' | 'to' | null>(null);
  const [darkMode, setDarkMode] = useState(() => readTheme() === 'dark');
  const [loading, setLoading] = useState(true);
  const [transitDataLoading, setTransitDataLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [maintenance, setMaintenance] = useState(false);
  const [dataStatus, setDataStatus] = useState<'demo' | 'live' | 'unavailable'>('demo');
  // Poslužitelj ne odgovara 15–20 s: vozila na karti su stara i to mora pisati
  const [offline, setOffline] = useState(false);
  const [showStops, setShowStops] = useState(false);
  // Bajs (javni bicikli): sloj na karti, osvježava se svake minute dok je uključen
  const [showBikes, setShowBikes] = useState(() => { try { return localStorage.getItem('transit-show-bikes') === '1'; } catch { return false; } });
  const [jams, setJams] = useState<TramJam[]>([]);
  const [bikeStations, setBikeStations] = useState<BikeStation[]>([]);
  const [showSelectedRoute, setShowSelectedRoute] = useState(() => readPreference('transit-show-selected-route') !== '0');
  const [tripStops, setTripStops] = useState<Stop[]>([]);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [mapCenter, setMapCenter] = useState<[number, number]>([45.815, 15.9819]);
  const [mapZoom, setMapZoom] = useState(12);
  const [userLocation, setUserLocation] = useState<[number, number] | undefined>();
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const [nearestDistance, setNearestDistance] = useState<number | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>({ loginEnabled: true, registrationEnabled: true, authenticationActive: true });
  // Status prijave ne blokira prikaz karte; gumb za prijavu pojavi se kad je poznat (inače bi treptao)
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    if (['/verify-email', '/reset-password'].includes(window.location.pathname)) setShowAuthModal(true);
  }, []);

  useBackCloses(Boolean(selectedVehicle || profileVehicle || selectedStop || showSchedule || showVehicleSearch || showMapMenu || showSettings || showNotifications
    || certificate || showRides || plus || showPlanner || showAuthModal), () => {
    setSelectedVehicle(null); setProfileVehicle(null); setSelectedStop(null); setCertificate(null); setPlus(null);
    for (const hide of [setShowSchedule, setShowVehicleSearch, setShowMapMenu, setShowSettings, setShowNotifications, setShowRides, setShowPlanner, setShowAuthModal]) hide(false);
  });

  useEffect(() => { applyTheme(darkMode ? 'dark' : 'light'); }, [darkMode]);

  // Kad admin zatvori stranicu, otvoreni tab se osvježi i server prikaže ekran radova (native app ima lokalni bundle)
  useEffect(() => {
    if (!/^https?:$/.test(window.location.protocol)) return;
    return pollVisible(async () => {
      try {
        const response = await fetch(`${API_ROOT}/transit-status`, { cache: 'no-store' });
        if (response.ok && (await response.json()).siteClosed === true) window.location.reload();
      } catch {
        // Bez mreže ostajemo na trenutnoj stranici
      }
    }, 60000);
  }, []);

  const [selectedType, setSelectedType] = useState<'all' | 'bus' | 'tram' | 'trolleybus'>('all');
  const [selectedLine, setSelectedLine] = useState<string>('');
  // 3D karta grada: jači uređaji je dobivaju odmah, slabiji običnu; izbor gumbom ima prednost i pamti se
  const [show3d, setShow3d] = useState(() => { try { const chosen = localStorage.getItem('transit-map-3d'); return chosen ? chosen === '1' : devicePrefers3d(); } catch { return false; } });
  const [automatic3d, setAutomatic3d] = useState(() => { try { return !localStorage.getItem('transit-map-3d'); } catch { return true; } });
  const [notice3d, setNotice3d] = useState(false);
  const mapPosition = useRef<MapPosition | null>(null);
  const change3d = (next: boolean) => {
    setShow3d(next);
    setAutomatic3d(false);
    setNotice3d(false);
    try { localStorage.setItem('transit-map-3d', next ? '1' : '0'); } catch { /* preference applies this visit */ }
  };
  const [vehicleIconStyle, setVehicleIconStyle] = useVehicleIconStyle();
  const { favorites, toggleLine: toggleFavoriteLine, toggleStop: toggleFavoriteStop } = useFavorites();
  const [onlyFavorites, setOnlyFavorites] = useState(() => readPreference('transit-only-favorites') === '1');
  const [onlyLowFloor, setOnlyLowFloor] = useState(() => readPreference('transit-only-low-floor') === '1');

  useEffect(() => startPresenceReports(), []);

  useEffect(() => {
    const checkTrackedDepartures = () => {
      if (isNativeApp()) return;
      if (!alertsAllowed()) return;
      if (!user) return;
      const tracked = readStoredStringList(`transit-atlas-tracked:${user.id}`);
      const now = new Date();
      for (const item of tracked) {
        // Keys end with HH:MM and the departure epoch in ms (cityId:stopId:tripId:HH:MM:timestamp); older keys may carry seconds.
        const match = item.match(/:(\d{2}):(\d{2})(?::\d{2})?(?::(\d{10,13}))?$/);
        if (!match) continue;
        const time = `${match[1]}:${match[2]}`;
        const scheduledTimestamp = Number(match[3]);
        const departure = Number.isFinite(scheduledTimestamp) && scheduledTimestamp > 0
          ? new Date(scheduledTimestamp)
          : new Date(now);
        if (!scheduledTimestamp) {
          departure.setHours(Number(match[1]), Number(match[2]), 0, 0);
        }
        const mins = Math.round((departure.getTime() - now.getTime()) / 60000);
        const moment = mins <= 10 && mins >= 0 ? 'soon' : mins < 0 && mins >= -1 ? 'now' : '';
        const key = `transit-notified:${now.toDateString()}:${item}:${moment}`;
        if (moment && !sessionStorage.getItem(key)) {
          showAlert(moment === 'soon' ? t("Polazak za 10 minuta") : t("Vrijeme polaska"), t("Praćeni polazak je u {0}. Otvorite Transitly za stanje.", time.slice(0, 5)), item);
          sessionStorage.setItem(key, '1');
        }
      }
    };
    checkTrackedDepartures();
    const interval = setInterval(checkTrackedDepartures, 30000);
    return () => clearInterval(interval);
  }, [user]);

  useEffect(() => {
    api.getAuthStatus().then(setAuthStatus).catch(() => {}).finally(() => setAuthReady(true));
    const refreshAuthStatus = () => api.getAuthStatus().then(setAuthStatus).catch(() => {});
    const stopRefresh = pollVisible(refreshAuthStatus, 5 * 60_000);
    let citiesRetry: number | undefined;
    const loadCities = () => api.getCities()
      .then(cities => {
        setError(null);
        // Dok poslužitelj nije odgovarao, ni prijava se nije mogla provjeriti
        if (citiesRetry !== undefined) { void refreshUser(); void refreshAuthStatus(); }
        const activeCity = cities.find(c => c.id === networkCityId && c.status === 'active');
        setPragueAvailable(cities.some(c => c.id === 'praha'));
        setTransitDataLoading(Boolean(activeCity));
        if (activeCity) setSelectedCity(activeCity);
      })
      .catch(() => {
        setError(t("Transitly trenutačno ne odgovara. Pokušavamo ponovno…"));
        setTransitDataLoading(false);
        citiesRetry = window.setTimeout(loadCities, 5000);
      })
      .finally(() => setLoading(false));
    void loadCities();
    return () => { stopRefresh(); window.clearTimeout(citiesRetry); };
  }, []);

  useEffect(() => {
    if (!authStatus.loginEnabled && !authStatus.registrationEnabled) setShowAuthModal(false);
  }, [authStatus]);

  useEffect(() => {
    if (!selectedCity) return;
    setMapCenter(selectedCity.center);
    setMapZoom(selectedCity.zoom);
    setUserLocation(undefined);
    setSelectedStop(null);
    setLocationMessage('');
    setNearestDistance(null);
    setOffline(false);
    let cancelled = false;

    if (selectedCity.status !== 'active') {
      setVehicles([]);
      setJams([]);
      setRoutes([]);
      setStops([]);
      setShapes([]);
      setDataStatus('unavailable');
      setTransitDataLoading(false);
      return;
    }

    // Gradovi imaju tisuće stanica: prikazuju se tek na zahtjev
    try { setShowStops(localStorage.getItem('transit-show-stops:' + selectedCity.id) === '1'); } catch { setShowStops(false); }

    // Učitaj vozila
    setTransitDataLoading(true);
    api.getVehicles(selectedCity.id)
      .then(response => {
        if (cancelled) return;
        setVehicles(response.vehicles);
        setJams(response.jams ?? []);
        setDataStatus(response.status);
        setMaintenance(Boolean(response.maintenance));
      })
      .catch(() => {
        if (cancelled) return;
        // Karta se svejedno otvara, a vozila stižu čim poslužitelj odgovori
        setOffline(true);
        setVehicles([]);
        setJams([]);
      })
      .finally(() => {
        if (cancelled) return;
        setTransitDataLoading(false);
        startSecondaryLoads();
      });

    let routeRetry: number | undefined;
    const scheduleRoutesRetry = () => {
      routeRetry = window.setTimeout(() => {
        routeRetry = undefined;
        void loadRoutes();
      }, 5000);
    };
    const loadRoutes = async () => {
      try {
        const response = await api.getRoutes(selectedCity.id);
        if (cancelled) return;
        setRoutes(response.routes);
        if (response.routes.length && routeRetry !== undefined) {
          window.clearTimeout(routeRetry);
          routeRetry = undefined;
        } else if (!response.routes.length && routeRetry === undefined) scheduleRoutesRetry();
      } catch {
        if (!cancelled && routeRetry === undefined) scheduleRoutesRetry();
      }
    };

    let stopsRetry: number | undefined;
    const scheduleStopsRetry = () => {
      stopsRetry = window.setTimeout(() => {
        stopsRetry = undefined;
        void loadStops();
      }, 5000);
    };
    const loadStops = async () => {
      try {
        const response = await api.getStops(selectedCity.id);
        if (cancelled) return;
        if (response.stops.length) {
          setStops(response.stops.map(stop => ({ ...stop, cityId: selectedCity.id })));
          if (stopsRetry !== undefined) {
            window.clearTimeout(stopsRetry);
            stopsRetry = undefined;
          }
        } else if (stopsRetry === undefined) scheduleStopsRetry();
      } catch {
        if (!cancelled && stopsRetry === undefined) scheduleStopsRetry();
      }
    };

    setStops([]);

    // Linije su mali odgovor pa idu odmah nakon vozila; stajališta i trase (najveći odgovor) tek kad je karta nacrtana,
    // da ne preuzimaju propusnost vozilima i ne blokiraju prvi prikaz.
    const whenIdle = (task: () => void) => {
      const idle = window.requestIdleCallback as typeof window.requestIdleCallback | undefined;
      if (idle) idle.call(window, task, { timeout: 1500 });
      else window.setTimeout(task, 300);
    };
    // Bez trasa vozila se kreću ravno kroz zgrade: dok ih server učitava (npr. nakon restarta), pokušaj ponovno
    let shapesRetry: number | undefined;
    const loadShapes = () => {
      api.getShapes(selectedCity.id)
        .then(response => {
          if (cancelled) return;
          setShapes(response.shapes);
          if (response.status !== 'loaded') shapesRetry = window.setTimeout(loadShapes, 10_000);
        })
        .catch(() => { if (!cancelled) shapesRetry = window.setTimeout(loadShapes, 10_000); });
    };
    const startSecondaryLoads = () => {
      if (cancelled) return;
      void loadRoutes();
      whenIdle(() => {
        if (cancelled) return;
        void loadStops();
        whenIdle(loadShapes);
      });
    };

    // Osvježi podatke svakih 10 sekundi; dok je tab skriven preskačemo, a pri povratku odmah osvježimo
    let waitingSince = 0;
    const refreshVehicles = () => {
      if (selectedCity.status !== 'active') return;
      waitingSince ||= Date.now();
      if (Date.now() - waitingSince > 14_000) setOffline(true);
      api.getVehicles(selectedCity.id)
        .then(response => {
          if (cancelled) return;
          waitingSince = 0;
          setOffline(false);
          setVehicles(response.vehicles);
          setJams(response.jams ?? []);
          setDataStatus(response.status);
          setMaintenance(Boolean(response.maintenance));
          if (response.maintenance) { setSelectedVehicle(null); setProfileVehicle(null); }
        })
        .catch(() => {});
    };
    const interval = setInterval(() => { if (!document.hidden) refreshVehicles(); }, 5000);
    const onVisibilityChange = () => { if (!document.hidden) { waitingSince = 0; refreshVehicles(); } };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (routeRetry !== undefined) window.clearTimeout(routeRetry);
      if (stopsRetry !== undefined) window.clearTimeout(stopsRetry);
      window.clearTimeout(shapesRetry);
    };
  }, [selectedCity]);

  // Tko je lokaciju već dopustio, a u Rijeci je, odmah dobiva Autotrolej; dozvola se zbog toga ne traži
  useEffect(() => {
    if (isZagreb) void quietLocation().then(place => { if (place) followLocation(...place); });
  }, []);

  // Aplikacija se otvara na karti centriranoj na korisnika (dozvola za lokaciju traži se tek tada)
  const autoLocated = useRef(false);
  useEffect(() => {
    if (!native || autoLocated.current || selectedCity?.status !== 'active') return;
    autoLocated.current = true;
    findMyLocation();
  }, [native, selectedCity]);

  // Samo u aplikaciji sadržaj ide do rubova ekrana (notch, gesture traka); rubove pokrivaju env(safe-area-inset-*)
  useEffect(() => {
    if (!native) return;
    document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=device-width, initial-scale=1.0, viewport-fit=cover');
  }, [native]);

  function findMyLocation() {
    setLocationMessage('');
    setLocating(true);
    getDevicePosition(({ coords }) => {
      if (followLocation(coords.latitude, coords.longitude)) return;
      const location: [number, number] = [coords.latitude, coords.longitude];
      setUserLocation(location);
      setSelectedStop(null);
      setNearestDistance(null);
      setMapCenter(location);
      setMapZoom(17);
      setLocating(false);
    }, error => {
      setLocating(false);
      setLocationMessage(error.code === error.PERMISSION_DENIED ? t("Lokacija nije dopuštena. Možete je uključiti u postavkama uređaja.") : t("Lokacija trenutačno nije dostupna. Pokušajte ponovno."));
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }

  function findNearestStop() {
    setLocationMessage('');
    setLocating(true);
    getDevicePosition(({ coords }) => {
      if (followLocation(coords.latitude, coords.longitude)) return;
      const validStops = stops.filter(stop => Number.isFinite(stop.lat) && Number.isFinite(stop.lon) && Math.abs(stop.lat) <= 90 && Math.abs(stop.lon) <= 180);
      if (!validStops.length) {
        setLocationMessage(t("Stanice trenutačno nisu dostupne."));
        setLocating(false);
        return;
      }
      const radians = (degrees: number) => degrees * Math.PI / 180;
      const distance = (stop: Stop) => {
        const dLat = radians(stop.lat - coords.latitude);
        const dLon = radians(stop.lon - coords.longitude);
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(coords.latitude)) * Math.cos(radians(stop.lat)) * Math.sin(dLon / 2) ** 2;
        return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      };
      const nearest = validStops.reduce((best, stop) => distance(stop) < distance(best) ? stop : best);
      const meters = Math.round(distance(nearest));
      setUserLocation([coords.latitude, coords.longitude]);
      setNearestDistance(meters);
      setSelectedStop(nearest);
      setShowStops(true);
      setMapCenter([nearest.lat, nearest.lon]);
      setMapZoom(15);
      setLocationMessage(t("Najbliža stanica je {0} od vas.", meters < 1000 ? `${meters} m` : `${(meters / 1000).toFixed(1)} km`));
      setLocating(false);
    }, error => {
      setLocating(false);
      setLocationMessage(error.code === error.PERMISSION_DENIED ? t("Lokacija nije dopuštena. Možete je uključiti u postavkama uređaja.") : t("Lokacija trenutačno nije dostupna. Pokušajte ponovno."));
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }

  // Izračun u renderu (useMemo) umjesto u efektu: svako osvježavanje vozila radi jedan render, ne dva
  const nightLines = useMemo(() => routes.filter(route => route.night).map(route => route.shortName), [routes]);
  const night = isZagrebNight() && nightLines.length > 0;
  // Noću se nudi prikaz samo noćnih linija; uključuje ga korisnik
  const [nightOnly, setNightOnly] = useState(false);
  const selectedLineStatus = useLineStatus(selectedLine || undefined, selectedCity?.id === 'zagreb');
  const filteredVehicles = useMemo(() => {
    let filtered = vehicles;
    if (night && nightOnly && !selectedLine) filtered = filtered.filter(v => nightLines.includes(v.line));

    if (selectedType !== 'all') {
      filtered = filtered.filter(v => v.type === selectedType);
    }

    if (selectedLine) {
      filtered = filtered.filter(v => v.line === selectedLine);
    }

    // "Samo omiljene" djeluje tek kad postoji bar jedna omiljena linija
    if (onlyFavorites && favorites.lines.length > 0) {
      filtered = filtered.filter(v => favorites.lines.includes(v.line));
    }

    // Samo vozila u koja se ulazi bez stepenica (niskopodna ili djelomično niskopodna)
    if (onlyLowFloor) {
      filtered = filtered.filter(isStepFree);
    }

    return filtered;
  }, [vehicles, selectedType, selectedLine, onlyFavorites, favorites.lines, onlyLowFloor, night, nightOnly, nightLines]);

  const selectedTripId = selectedVehicle?.tripId ?? null;
  useEffect(() => {
    if (!selectedCity || !selectedTripId || !showSelectedRoute) { setTripStops([]); return; }
    const controller = new AbortController();
    api.getTripStops(selectedCity.id, selectedTripId, controller.signal)
      .then(response => setTripStops(response.stops.map(stop => ({ ...stop, cityId: selectedCity.id }))))
      .catch(() => { if (!controller.signal.aborted) setTripStops([]); });
    return () => controller.abort();
  }, [selectedCity, selectedTripId, showSelectedRoute]);

  useEffect(() => {
    if (!showBikes) return;
    let active = true;
    const load = () => fetch(`${API_ROOT}/bikes/zagreb`).then(response => response.ok ? response.json() : null)
      .then(result => { if (active && result?.stations) setBikeStations(result.stations); }).catch(() => {});
    void load();
    const stop = pollVisible(load, 60_000);
    return () => { active = false; stop(); };
  }, [showBikes]);

  // Podijeljena vožnja /?vozilo=ZET ID: kad stignu vozila uživo, odabire to vozilo i centrira kartu na njega
  const sharedVehicle = useRef(new URLSearchParams(window.location.search).get('vozilo'));
  const [shareNotice, setShareNotice] = useState('');
  // Odabrano vozilo: karta ga prati dok korisnik sam ne pomakne kartu ili zatvori karticu
  const [followVehicleId, setFollowVehicleId] = useState<string | null>(null);
  const showVehicle = (vehicle: Vehicle) => {
    setMapCenter(vehicleFocus(vehicle));
    setMapZoom(VEHICLE_ZOOM);
    setSelectedVehicle(vehicle);
    setFollowVehicleId(vehicle.id);
  };
  useEffect(() => {
    if (!followVehicleId) return;
    const vehicle = selectedVehicle?.id === followVehicleId ? vehicles.find(item => item.id === followVehicleId) : undefined;
    if (!vehicle) { setFollowVehicleId(null); return; }
    setMapCenter(current => {
      const next = vehicleFocus(vehicle);
      return current[0] === next[0] && current[1] === next[1] ? current : next;
    });
  }, [vehicles, selectedVehicle, followVehicleId]);
  useEffect(() => {
    const zetId = sharedVehicle.current;
    if (!zetId || !vehicles.length) return;
    sharedVehicle.current = null;
    const params = new URLSearchParams(window.location.search);
    params.delete('vozilo');
    window.history.replaceState(null, '', `${window.location.pathname}${params.toString() ? `?${params}` : ''}${window.location.hash}`);
    const vehicle = /^\d{1,8}$/.test(zetId) ? vehicles.find(item => item.zetId === zetId) : undefined;
    if (!vehicle) {
      setShareNotice(t("Podijeljeno vozilo trenutačno nije na liniji."));
      window.setTimeout(() => setShareNotice(''), 8000);
      return;
    }
    setSelectedType('all');
    setSelectedLine('');
    setSelectedStop(null);
    showVehicle(vehicle);
  }, [vehicles]);

  // Poveznica /?stop=ID (npr. iz obavijesti "vozilo stiže") otvara stanicu čim se stanice učitaju
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // /?linija=6 (sa stranica linija za pretraživače) odmah filtrira tu liniju
    const line = params.get('linija');
    if (line && /^[A-Za-z0-9-]{1,16}$/.test(line)) {
      setSelectedLine(line);
      params.delete('linija');
      window.history.replaceState(null, '', `${window.location.pathname}${params.toString() ? `?${params}` : ''}${window.location.hash}`);
    }
    // Prečaci s ikone aplikacije (manifest): Moja ploča i Moja stanica (prva omiljena stanica)
    if (params.has('ploca')) {
      setPlus({ zetId: '' });
      params.delete('ploca');
      window.history.replaceState(null, '', `${window.location.pathname}${params.toString() ? `?${params}` : ''}${window.location.hash}`);
    }
    if (params.has('put')) {
      if (isZagreb) setShowPlanner(true);
      params.delete('put');
      window.history.replaceState(null, '', `${window.location.pathname}${params.toString() ? `?${params}` : ''}${window.location.hash}`);
    }
    if (params.has('moja-stanica') && stops.length) {
      params.delete('moja-stanica');
      window.history.replaceState(null, '', `${window.location.pathname}${params.toString() ? `?${params}` : ''}${window.location.hash}`);
      const mine = favorites.stops[0];
      if (mine) openFavoriteStop(mine);
      else {
        setShareNotice(t("Označi stanicu zvjezdicom pa će je prečac „Moja stanica” otvarati."));
        window.setTimeout(() => setShareNotice(''), 8000);
      }
      return;
    }
    const stopId = params.get('stop');
    if (!stopId || !stops.length) return;
    const stop = stops.find(item => item.id === stopId);
    params.delete('stop');
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    if (stop) openFavoriteStop(stop);
  }, [stops]);

  if (loading || transitDataLoading) {
    return (
      <div className="transit-loader-page"><TransitLoadingAnimation mode="tram" label={isPrague ? t("Učitavam PID i Transitly podatke…") : isRijeka ? t("Učitavam Autotrolej i Transitly podatke…") : timetableCity ? t("Učitavam vozni red…") : t("Učitavam ZET i Transitly podatke…")} /></div>
    );
  }

  if (error) return <LoadError text={error} />;

  const selectedRouteIds = selectedVehicle
    ? [
        ...(selectedVehicle.routeId ? [selectedVehicle.routeId] : []),
        ...routes
          .filter(route => route.shortName === selectedVehicle.line && route.type === selectedVehicle.type)
          .map(route => route.id)
      ]
    : [];

  function openFavoriteStop(stop: Stop) {
    setSelectedVehicle(null);
    setNearestDistance(null);
    setSelectedStop(stop);
    setMapCenter([stop.lat, stop.lon]);
    setMapZoom(16);
  }

  const filterPanelProps = {
    vehicles, routes, selectedType, selectedLine,
    onTypeChange: (type: 'all' | 'bus' | 'tram' | 'trolleybus') => { setSelectedType(type); setSelectedLine(''); },
    onLineChange: setSelectedLine,
    favoriteLines: favorites.lines,
    favoriteStops: favorites.stops,
    onlyFavorites,
    onOnlyFavoritesChange: (value: boolean) => { setOnlyFavorites(value); writePreference('transit-only-favorites', value ? '1' : '0'); },
    onlyLowFloor,
    onOnlyLowFloorChange: (value: boolean) => { setOnlyLowFloor(value); writePreference('transit-only-low-floor', value ? '1' : '0'); },
    onToggleFavoriteLine: toggleFavoriteLine,
    onFavoriteStopSelect: openFavoriteStop,
  };

  // Udaljenost do odabranog stajališta: od korisnikove lokacije kad je poznata, inače iz "najbliža stanica"
  const stopDistance = selectedStop
    ? userLocation ? Math.round(distanceMeters(userLocation[0], userLocation[1], selectedStop.lat, selectedStop.lon)) : nearestDistance
    : null;

  if (!selectedCity) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#f3f7f6]">
        <div className="rounded-2xl bg-white px-6 py-5 text-sm font-medium text-slate-600 shadow">{t("Trenutno nema dostupnih gradova.")}</div>
      </div>
    );
  }

  const searchContent = (<VehicleSearch vehicles={vehicles} stops={stops} origin={userLocation ?? mapCenter} onStopSelect={stop => {
          setShowVehicleSearch(false);
          setProfileVehicle(null);
          openFavoriteStop(stop);
        }} onClose={() => setShowVehicleSearch(false)} onSelect={vehicle => {
          setShowVehicleSearch(false);
          setSelectedType('all');
          setSelectedLine('');
          setSelectedStop(null);
          setProfileVehicle(null);
          showVehicle(vehicle);
        }} />);
  const openSettings = () => { setShowMapMenu(false); setShowSettings(true); };
  const lineChip = selectedLine && selectedLineStatus && selectedLineStatus.scheduled > 0 && <p role="status"
    className={`ui-float absolute bottom-8 left-3 z-[999] rounded-full px-3 py-2 text-sm font-semibold shadow-md ${selectedLineStatus.live < selectedLineStatus.scheduled ? 'bg-amber-100 text-amber-950' : 'bg-white text-slate-800'}`}>
    {t("Linija {0}: {1} od {2} vozila", selectedLine, selectedLineStatus.live, selectedLineStatus.scheduled)}
  </p>;
  const nightChip = night && !selectedLine && <button type="button" aria-pressed={nightOnly} onClick={() => setNightOnly(value => !value)}
    className={`ui-float absolute bottom-8 left-3 z-[999] flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold shadow-md ${nightOnly ? 'bg-slate-900 text-white' : 'bg-white text-slate-800'}`}>
    <Moon size={16} aria-hidden="true" />{t("Noćne linije")}
  </button>;
  const menuContent = (
    <nav aria-label={t("Izbornik")} className="grid gap-1">
      <SettingsEntry onClick={openSettings} />
      <button type="button" className="transit-menu-row" onClick={() => { setShowMapMenu(false); setPlus({ zetId: '' }); }}>
        <Gem size={19} aria-hidden="true" /><span>Transitly Plus</span><ChevronRight size={17} aria-hidden="true" />
      </button>
      <button type="button" className="transit-menu-row" onClick={() => { setShowMapMenu(false); setShowNotifications(true); }}>
        <Bell size={19} aria-hidden="true" /><span>{t("Obavijesti")}</span><ChevronRight size={17} aria-hidden="true" />
      </button>
      {isZagreb && <button type="button" className="transit-menu-row" onClick={() => { setShowMapMenu(false); setShowRides(true); }}>
        <Ticket size={19} aria-hidden="true" /><span>{t("Moje vožnje")}</span><ChevronRight size={17} aria-hidden="true" />
      </button>}
      {isZagreb && <button type="button" className="transit-menu-row" onClick={() => { setShowMapMenu(false); setCertificate({}); }}>
        <FileCheck size={19} aria-hidden="true" /><span>{t("Potvrda o kašnjenju")}</span><ChevronRight size={17} aria-hidden="true" />
      </button>}
      <MenuHelp />
    </nav>
  );
  const mapSettings = (
    <section aria-label={t("Postavke karte")} className="grid gap-3">
      <VehicleIconPicker value={vehicleIconStyle} onChange={setVehicleIconStyle} />
      <button type="button" aria-pressed={showStops} onClick={() => {
        const next = !showStops;
        setShowStops(next);
        try { localStorage.setItem('transit-show-stops:' + selectedCity.id, next ? '1' : '0'); } catch { /* preference applies this visit */ }
      }} className="transit-setting-row">
        <MapPin size={18} aria-hidden="true" /><span>{t("Prikaži stanice")}</span><span className="transit-switch" aria-hidden="true" />
      </button>
      <button type="button" aria-pressed={showSelectedRoute} onClick={() => {
        const next = !showSelectedRoute;
        setShowSelectedRoute(next);
        try { localStorage.setItem('transit-show-selected-route', next ? '1' : '0'); } catch { /* preference applies this visit */ }
      }} className="transit-setting-row">
        <span>{t("Prikaži trasu odabrane linije")}</span><span className="transit-switch" aria-hidden="true" />
      </button>
      {selectedCity.id === 'zagreb' && <button type="button" aria-pressed={showBikes} onClick={() => {
        const next = !showBikes;
        setShowBikes(next);
        try { localStorage.setItem('transit-show-bikes', next ? '1' : '0'); } catch { /* preference applies this visit */ }
      }} className="transit-setting-row">
        <span>{t("Prikaži Bajs stanice (javni bicikli)")}</span><span className="transit-switch" aria-hidden="true" />
      </button>}
    </section>
  );
  const planning = selectedCity.id === 'zagreb';
  const scheduleAction = (
    <>
      {planning && <button type="button" onClick={() => setShowPlanner(true)} className="transit-map-action-primary">
        <Navigation size={18} aria-hidden="true" />{t("Kamo ideš?")}
      </button>}
      <button type="button" onClick={() => setShowSchedule('menu')} className={planning ? undefined : 'transit-map-action-primary'}>
        <CalendarDays size={18} aria-hidden="true" />{t("Vozni red")}
      </button>
    </>
  );
  // Na mobitelu je u zaglavlju samo glavna radnja, a ostalo (i račun) u izborniku; na širem zaslonu to stoji uz kartu
  const mobileAction = <button type="button" onClick={() => { setShowMapMenu(false); if (planning) setShowPlanner(true); else setShowSchedule('menu'); }} className="transit-header-action">
    {planning ? <Navigation size={16} aria-hidden="true" /> : <CalendarDays size={16} aria-hidden="true" />}{planning ? t("Kamo ideš?") : t("Vozni red")}
  </button>;
  const webMenu = <>
    <div className="mb-1 grid gap-1 border-b border-slate-300/60 pb-1 md:hidden">
      {planning && <button type="button" className="transit-menu-row" onClick={() => { setShowMapMenu(false); setShowSchedule('menu'); }}>
        <CalendarDays size={19} aria-hidden="true" /><span>{t("Vozni red")}</span><ChevronRight size={17} aria-hidden="true" />
      </button>}
      {!timetableCity && <a href={`${networkHome}vehicle-history`} className="transit-menu-row"><History size={19} aria-hidden="true" /><span>{t("Povijest vozila")}</span><ChevronRight size={17} aria-hidden="true" /></a>}
      {user ? appearance.design === 'classic' && <button type="button" className="transit-menu-row" onClick={() => { setShowMapMenu(false); void logout(); }}>
        <LogOut size={19} aria-hidden="true" /><span>{t("Odjava")}</span>
      </button> : authReady && (authStatus.loginEnabled || authStatus.registrationEnabled) && <button type="button" className="transit-menu-row" onClick={() => { setShowMapMenu(false); setShowAuthModal(true); }}>
        <LogIn size={19} aria-hidden="true" /><span>{authStatus.loginEnabled ? t("Prijava") : t("Registracija")}</span><ChevronRight size={17} aria-hidden="true" />
      </button>}
    </div>
    {menuContent}
  </>;
  // Točka odabrana na karti: dugim pritiskom postaje odredište, a iz planera polje koje se upravo bira
  const pickPoint = (lat: number, lon: number) => {
    setPlanDraft(draft => ({ ...draft, [pickingPlace ?? 'to']: { name: t("Točka na karti"), kind: 'point', lat, lon } }));
    setPickingPlace(null);
    setShowPlanner(true);
  };
  const historyAction = !timetableCity && (
    <a href={`${networkHome}vehicle-history`}><History size={18} aria-hidden="true" />{t("Povijest vozila")}</a>
  );
  const can3d = selectedCity.id === networkCityId;
  const locateActions = (
    <>
      {can3d && <button type="button" aria-pressed={show3d} onClick={() => change3d(!show3d)} aria-label={t("3D karta")} title={t("3D karta")} className="font-extrabold">{show3d ? '2D' : '3D'}</button>}
      <button type="button" onClick={findMyLocation} disabled={locating} aria-label={t("Moja lokacija")} title={t("Moja lokacija")}><LocateFixed size={21} aria-hidden="true" /></button>
      <button type="button" onClick={findNearestStop} disabled={locating} aria-label={t("Moja najbliža stanica")} title={t("Moja najbliža stanica")}><MapPin size={21} aria-hidden="true" /></button>
    </>
  );
  const SiteHeader = appearance.design === 'minimal' ? MinimalHeader : Header;
  const hideJam = (jam: TramJam, always: boolean) => {
    if (always && !window.confirm(t("Kolona na ovom mjestu više se nikad neće prikazati kao zastoj. Nastaviti?"))) return;
    api.hideJam(jam.id, always).then(() => setJams(current => current.filter(item => item.id !== jam.id))).catch(error => window.alert(error.message));
  };
  const mapProps: MapViewProps = {
    vehicles: filteredVehicles,
    stops: showStops ? stops : [],
    shapes,
    center: mapCenter,
    zoom: mapZoom,
    userLocation,
    showStops,
    selectedRouteIds: showSelectedRoute ? selectedRouteIds : [],
    routeStops: showSelectedRoute ? tripStops : [],
    darkMode,
    minimalDesign: appearance.design === 'minimal',
    vehicleIconStyle,
    selectedStop,
    selectedVehicleId: selectedVehicle?.id ?? null,
    selectedShapeId: selectedVehicle?.shapeId,
    followVehicleId,
    onVehicleClick: showVehicle,
    onStopClick: (stop) => { setNearestDistance(null); setSelectedStop(stop); },
    onUserMove: () => setFollowVehicleId(null),
    bikeStations: showBikes && selectedCity.id === 'zagreb' ? bikeStations : [],
    jams,
    onHideJam: user?.jamModerator ? hideJam : undefined,
    onPickPoint: planning ? pickPoint : undefined,
    picking: pickingPlace !== null,
    position: mapPosition,
  };
  const map3d = show3d && can3d;
  const fail3d = () => { change3d(false); setNotice3d(!automatic3d); };
  const mapArea = (selectedCity.status === 'active' ? map3d ? <MapFallback onFail={fail3d}><Suspense fallback={<div className="grid h-full place-items-center bg-[#eceae3]"><TransitLoadingAnimation mode="tram" label={t("Učitavam…")} /></div>}><CityMap {...mapProps} automatic={automatic3d} onFail={fail3d} /></Suspense></MapFallback> : <MapView {...mapProps} zoom={Math.min(mapZoom, FLAT_MAX_ZOOM)} /> : <div className="flex h-full w-full items-center justify-center bg-gray-100"><div className="max-w-md p-8 text-center"><div className="mb-2 text-2xl font-bold text-gray-800">{selectedCity.name}</div><div className="mb-4 text-gray-600">{t("Podaci uživo trenutno nisu dostupni za ovaj grad.")}</div><div className="text-sm text-gray-500">{t("Uskoro ćemo dodati podršku za više gradova.")}</div></div></div>);
  const overlays = (<>
      <Presence>{selectedVehicle && (
        <VehicleCard
          key={`${selectedVehicle.id}:${selectedVehicle.tripId ?? ''}`}
          vehicle={vehicles.find(vehicle => vehicle.id === selectedVehicle.id && vehicle.tripId === selectedVehicle.tripId) ?? selectedVehicle}
          onRequireLogin={authStatus.loginEnabled ? () => setShowAuthModal(true) : undefined}
          userLocation={userLocation}
          isFavoriteLine={favorites.lines.includes(selectedVehicle.line)}
          onToggleFavoriteLine={() => toggleFavoriteLine(selectedVehicle.line)}
          onClose={() => setSelectedVehicle(null)}
          onCertificate={isZagreb ? () => { setCertificate({ tripId: selectedVehicle.tripId ?? undefined, line: selectedVehicle.line }); setSelectedVehicle(null); } : undefined}
          onReplay={appearance.unlocked && selectedCity.id === 'zagreb' ? () => { setPlus({ zetId: selectedVehicle.zetId ?? '' }); setSelectedVehicle(null); } : undefined}
          onViewProfile={() => {
            setProfileVehicle(selectedVehicle);
            setSelectedVehicle(null);
          }}
        />
      )}</Presence>
      <Presence>{profileVehicle && (
        <Suspense fallback={null}><VehicleProfileModal key={profileVehicle.id} vehicle={profileVehicle} onClose={() => setProfileVehicle(null)} /></Suspense>
      )}</Presence>

      <Presence>{selectedStop && (
        <div className="native-sheet-offset fixed bottom-0 left-0 right-0 z-[1000] max-h-[50vh] overflow-y-auto rounded-t-3xl border border-slate-200 bg-white shadow-[0_-12px_40px_rgba(15,35,50,0.18)] md:bottom-4 md:left-auto md:right-4 md:w-96 md:rounded-3xl">
          <div className="p-4">
            <div className="flex justify-between items-start mb-3">
              <div>
                <div className="text-xl font-bold text-primary">{selectedStop.name}</div>
                <div className="mt-1 text-sm text-gray-500">{t("Stanica autobusa ili tramvaja")}{stopDistance !== null ? ` · ${t("{0} od vas", stopDistance < 1000 ? `${stopDistance} m` : `${(stopDistance / 1000).toFixed(1)} km`)} · ${t("≈ {0} min pješice", walkingMinutes(stopDistance))}` : ''}</div>
                {selectedStop.code && (
                  <div className="text-sm text-gray-500">{t("Kod:") + " "}{selectedStop.code}</div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => toggleFavoriteStop(selectedStop)}
                aria-pressed={favorites.stops.some(stop => stop.id === selectedStop.id)}
                aria-label={favorites.stops.some(stop => stop.id === selectedStop.id) ? t("Ukloni iz omiljenih") : t("Dodaj u omiljene")}
                className={`grid size-10 place-items-center rounded-lg ${favorites.stops.some(stop => stop.id === selectedStop.id) ? 'bg-amber-400 text-black' : 'text-gray-600 hover:bg-slate-100'}`}
              >
                <svg className="size-6" viewBox="0 0 24 24" fill={favorites.stops.some(stop => stop.id === selectedStop.id) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8L3.5 9.7l5.9-.8L12 3.5z" /></svg>
              </button>
              <button
                onClick={() => setSelectedStop(null)}
                aria-label={t("Zatvori")}
                className="grid size-10 place-items-center rounded-lg text-gray-600 transition-colors hover:bg-slate-100"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
              </div>
            </div>
            <StopNextDepartures key={`${selectedCity.id}:${selectedStop.id}`} cityId={selectedCity.id} stopId={selectedStop.id} stopName={selectedStop.name} />
            <button
              onClick={event => {
                reportActivity(event.nativeEvent);
                setShowSchedule('stop');
              }}
              className="w-full bg-primary text-white py-2 rounded-lg hover:bg-blue-700"
            >{t("Pogledaj polaske")}</button>
          </div>
        </div>
      )}</Presence>

      <Presence>{showSchedule && (
        <div className="anim-panel fixed inset-0 z-[1500] bg-white"><Suspense fallback={<div className="fixed inset-0 flex items-center justify-center bg-white"><TransitLoadingAnimation mode="bus" label={t("Učitavam linije i stanice…")} /></div>}><SchedulePanel
          cityId={selectedCity.id}
          initialStopId={showSchedule === 'stop' ? selectedStop?.id : undefined}
          onClose={() => setShowSchedule(false)}
          onRequireLogin={() => setShowAuthModal(true)}
        /></Suspense></div>
      )}</Presence>

      <Presence>{showPlanner && <Suspense fallback={null}><PlannerPanel draft={planDraft} onDraft={setPlanDraft} onClose={() => setShowPlanner(false)}
        onPickOnMap={field => { setPickingPlace(field); setShowPlanner(false); setSelectedVehicle(null); setSelectedStop(null); if (native) setTab('map'); }}
        onShowVehicle={tripId => {
          const vehicle = vehicles.find(item => item.tripId === tripId);
          if (!vehicle) return false;
          setShowPlanner(false);
          setSelectedStop(null);
          showVehicle(vehicle);
          return true;
        }} /></Suspense>}</Presence>
      {pickingPlace && <div role="status" className="anim-panel fixed inset-x-0 bottom-24 z-[1600] mx-auto flex w-[min(92vw,24rem)] items-center justify-between gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-lg">
        {pickingPlace === 'to' ? t("Dodirni kartu na mjestu odredišta") : t("Dodirni kartu na mjestu polazišta")}
        <button type="button" onClick={() => { setPickingPlace(null); setShowPlanner(true); }} className="min-h-10 shrink-0 px-2 underline underline-offset-2">{t("Odustani")}</button>
      </div>}
      <Presence>{showSettings && <SettingsDialog onClose={() => setShowSettings(false)} darkMode={darkMode}
        onThemeToggle={() => setDarkMode(enabled => !enabled)} appearance={appearance} mapSettings={mapSettings}
        onRequireLogin={authReady && (authStatus.loginEnabled || authStatus.registrationEnabled) ? () => { setShowSettings(false); setShowAuthModal(true); } : undefined} />}</Presence>
      <Presence>{showNotifications && <NotificationsPanel onClose={() => setShowNotifications(false)} />}</Presence>
      <Presence>{certificate && <Suspense fallback={null}><DelayCertificatePanel {...certificate} onClose={() => setCertificate(null)} /></Suspense>}</Presence>
      <Presence>{showRides && <Suspense fallback={null}><MyRidesPanel onClose={() => setShowRides(false)} /></Suspense>}</Presence>
      <Presence>{plus && <Suspense fallback={null}><PlusPanel key={plus.zetId} onClose={() => setPlus(null)} unlocked={appearance.unlocked} free={appearance.free} cityId={selectedCity.id}
        favoriteStops={favorites.stops} initialZetId={plus.zetId} minimal={appearance.design === 'minimal'}
        onUnlock={() => { setPlus(null); setShowSettings(true); }} /></Suspense>}</Presence>

      <Presence>{showAuthModal && (
        <Suspense fallback={null}><AuthModal onClose={() => setShowAuthModal(false)} loginEnabled={authStatus.loginEnabled} registrationEnabled={authStatus.registrationEnabled} /></Suspense>
      )}</Presence>
      {shareNotice && <p role="status" className="anim-panel fixed inset-x-0 bottom-6 z-[1600] mx-auto w-[min(90vw,24rem)] rounded-xl bg-slate-900 px-4 py-3 text-center text-sm text-white shadow-lg">{shareNotice}</p>}
      {!(selectedVehicle || selectedStop || profileVehicle || showSchedule || showPlanner || showSettings || showNotifications || showRides || plus || showAuthModal) && <CookieNotice />}
    </>);

  // Status "unavailable" za Zagreb šalje samo naš server kad ne dobije ZET-ov feed
  const zetDown = <>
    {offline && <p role="status" className="relative z-[1001] shrink-0 bg-amber-100 px-3 py-2 text-sm text-amber-950">{t("Nema veze s Transitlyjem. Položaji vozila nisu svježi.")}</p>}
    <ZetDownPopup down={networkCityId === 'zagreb' && !maintenance && dataStatus === 'unavailable'} live={dataStatus === 'live'} predicted={vehicles[0]?.source === 'gtfs'} />
  </>;

  if (native) {
    const statusDot = offline ? 'bg-rose-500' : dataStatus === 'live' ? 'bg-emerald-500' : dataStatus === 'demo' ? 'bg-amber-400' : timetableCity ? 'bg-sky-500' : 'bg-rose-500';
    return (
      <div className="native-app relative h-full w-full overflow-hidden bg-[#f3f7f6]">
        <SiteAnnouncement line={selectedVehicle?.line || selectedLine} />
        {maintenance && <p className="relative z-[1001] bg-amber-100 px-3 py-2 text-sm text-amber-950">{t("Lokacije vozila privremeno su skrivene.")}</p>}
        {zetDown}
        <div className="native-tab-page absolute inset-x-0 top-0" onPointerDownCapture={event => reportActivity(event.nativeEvent)}>
          {mapArea}
          {nightChip}
          {lineChip}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-[999] space-y-2 px-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
            <div className="pointer-events-auto flex items-center gap-2">
              <button type="button" onClick={() => setShowVehicleSearch(true)}
                className="flex min-h-12 flex-1 items-center gap-3 rounded-2xl bg-white px-4 text-left text-sm text-slate-500 shadow-[0_8px_30px_rgba(22,45,58,0.18)]">
                <SearchIcon size={18} aria-hidden="true" />{timetableCity ? t("Linija ili stajalište") : !isZagreb ? t("Linija, garažni broj ili stajalište") : t("Linija, ZET ID ili stajalište")}
              </button>
              {planning && <button type="button" onClick={() => setShowPlanner(true)} aria-label={t("Kamo ideš?")} title={t("Kamo ideš?")}
                className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary text-white shadow-[0_8px_30px_rgba(22,45,58,0.18)]"><Navigation size={20} aria-hidden="true" /></button>}
              <span className="flex min-h-12 items-center gap-1.5 rounded-2xl bg-white px-3 text-xs font-bold tabular-nums text-slate-800 shadow-[0_8px_30px_rgba(22,45,58,0.18)]">
                <span className={`size-2 rounded-full ${statusDot}`} aria-hidden="true" />{filteredVehicles.length}
              </span>
            </div>
            <div className="pointer-events-auto"><FilterPanel compact {...filterPanelProps} /></div>
          </div>
          <div className="transit-web-locate">{locateActions}</div>
          {notice3d && <p role="status" className="absolute bottom-20 left-3 right-3 z-[999] mx-auto max-w-md rounded-xl bg-white p-3 text-sm text-slate-700 shadow-lg">{t("3D karta se na ovom uređaju ne može prikazati. Vraćena je obična karta.")}</p>}
          {locationMessage && tab === 'map' && <p role="status" className="absolute bottom-20 left-3 right-3 z-[999] rounded-xl bg-white p-3 text-sm text-slate-700 shadow-lg">{locationMessage}</p>}
        </div>

        {(tab === 'lines' || tab === 'stops') && (
          <Suspense fallback={<div className="native-tab-page fixed inset-x-0 top-0 z-[1100] flex items-center justify-center bg-white"><TransitLoadingAnimation mode="bus" label={t("Učitavam linije i stanice…")} /></div>}>
            <SchedulePanel key={tab} embedded initialTab={tab === 'lines' ? 'route' : 'stop'} cityId={selectedCity.id}
              onClose={() => setTab('map')} onRequireLogin={() => setShowAuthModal(true)} />
          </Suspense>
        )}

        {tab === 'me' && (
          <div className="native-tab-page fixed inset-x-0 top-0 z-[1100] overflow-y-auto bg-[#f3f7f6] px-4 pb-6 pt-[calc(env(safe-area-inset-top)+1rem)] text-slate-800">
            <h1 className="mb-4 text-2xl font-bold">Transitly</h1>
            <div className="mb-3 rounded-xl border border-slate-200 bg-white p-3">
              {user ? <>
                <p className="truncate text-sm font-semibold">{user.email}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => void logout()} className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold">{t("Odjava")}</button>
                  <button type="button" onClick={() => setShowDeleteAccount(true)} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-red-800 underline">{t("Obriši račun")}</button>
                </div>
              </> : authReady && (authStatus.loginEnabled || authStatus.registrationEnabled) ? (
                <button type="button" onClick={() => setShowAuthModal(true)} className="min-h-11 w-full rounded-xl bg-[#102638] px-4 text-sm font-bold text-white">
                  {authStatus.loginEnabled ? t("Prijava") : t("Registracija")}
                </button>
              ) : <p className="text-sm text-slate-600">{t("Prijava trenutačno nije dostupna.")}</p>}
            </div>
            <div className="mb-3 rounded-xl border border-slate-200 bg-white p-2">{menuContent}</div>
            <div className="transit-map-actions">{historyAction}</div>
          </div>
        )}

        {showVehicleSearch && (
          <div className="anim-fade fixed inset-0 z-[1400] bg-white pt-[env(safe-area-inset-top)]">{searchContent}</div>
        )}
        {overlays}
        {showDeleteAccount && <DeleteAccountDialog onClose={() => setShowDeleteAccount(false)} />}
        <NativeTabBar tab={tab} onChange={next => { setTab(next); setShowVehicleSearch(false); if (next !== 'map') { setSelectedVehicle(null); setSelectedStop(null); } }} />
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col">
      <SiteAnnouncement line={selectedVehicle?.line || selectedLine} />
      {maintenance && <p className="shrink-0 bg-amber-100 px-3 py-2 text-sm text-amber-950">{t("Lokacije vozila privremeno su skrivene.")}</p>}
      {zetDown}
      <SiteHeader
        vehicleCount={filteredVehicles.length}
        totalVehicles={vehicles.length}
        dataStatus={offline ? 'offline' : timetableCity && dataStatus === 'unavailable' && !maintenance ? 'timetable' : dataStatus}
        onAuthClick={() => setShowAuthModal(true)}
        loginEnabled={authStatus.loginEnabled}
        registrationEnabled={authStatus.registrationEnabled}
        authReady={authReady}
        pragueAvailable={pragueAvailable}
        menuOpen={showMapMenu}
        onMenuToggle={() => { setShowMapMenu(!showMapMenu); setShowVehicleSearch(false); }}
        searchOpen={showVehicleSearch}
        onSearchToggle={() => { setShowVehicleSearch(!showVehicleSearch); setShowMapMenu(false); }}
        searchContent={searchContent}
        menuContent={webMenu}
        mobileAction={mobileAction}
      />

      {selectedCity.status === 'unavailable' && <p className="bg-amber-50 px-3 py-2 text-sm text-amber-900">{t("Podaci za") + " "}{selectedCity.name}{" " + t("još nisu dostupni.")}</p>}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row"
        onPointerDownCapture={event => reportActivity(event.nativeEvent)}
        onWheelCapture={event => reportActivity(event.nativeEvent)}
        onKeyDownCapture={event => {
          if (['Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '+', '-', '=', 'Escape'].includes(event.key)) reportActivity(event.nativeEvent);
        }}>
        <aside className={`hidden w-80 shrink-0 overflow-y-auto p-4 lg:w-[352px] lg:p-5 md:block ${appearance.design === 'minimal' ? 'border-r-2 border-[color:var(--ink)] bg-[color:var(--paper)]' : 'border-r border-slate-200/80 bg-[#f3f7f6]'}`}>
          <div className="transit-map-actions">{scheduleAction}{historyAction}</div>
          <FilterPanel {...filterPanelProps} />
        </aside>
        {appearance.design === 'minimal' && <div className="relative z-[1000] shrink-0 border-b-2 border-[color:var(--ink)] bg-[color:var(--paper)] md:hidden">
          <FilterPanel compact {...filterPanelProps} />
        </div>}
        <div className="relative min-h-0 flex-1">
          {appearance.design === 'classic' && <div className="absolute left-14 right-3 top-2 z-[999] md:hidden"><FilterPanel compact {...filterPanelProps} /></div>}
          {mapArea}
          {nightChip}
          {lineChip}
          <div className="transit-web-locate">{locateActions}</div>
          {notice3d && <p role="status" className="absolute bottom-20 left-3 right-3 z-[999] mx-auto max-w-md rounded-xl bg-white p-3 text-sm text-slate-700 shadow-lg">{t("3D karta se na ovom uređaju ne može prikazati. Vraćena je obična karta.")}</p>}
          {locationMessage && <p role="status" className="absolute bottom-20 left-3 right-16 z-[999] rounded-xl bg-white p-3 text-sm text-slate-700 shadow-lg">{locationMessage}</p>}
        </div>
      </div>
      {overlays}
      <InstallAppPrompt />
    </div>
  );
}

export default App;
