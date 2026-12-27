import { language } from '../../src/services/i18n';

// Opis vozila stiže na engleskom: nazivi polja i česte vrijednosti ovdje su prevedeni, a nepoznata vrijednost ostaje izvorna
const FIELDS: [group: [string, string], fields: [path: string, hr: string, en: string][]][] = [
  [['Osnovno', 'Basics'], [
    ['vehicleType', 'Vrsta', 'Type'], ['family', 'Porodica', 'Family'], ['nickname', 'Nadimak', 'Nickname'], ['carsOrSections', 'Broj dijelova', 'Sections'],
    ['manufacturing.builder', 'Proizvođač', 'Builder'], ['manufacturing.factory', 'Tvornica', 'Factory'], ['manufacturing.designer', 'Konstruktor', 'Designer'],
    ['manufacturing.constructionYears', 'Godine proizvodnje', 'Built'], ['manufacturing.modernizationYears', 'Modernizacija', 'Modernised'], ['manufacturing.modernizationContractor', 'Modernizirao', 'Modernised by'],
    ['performance.maxSpeed', 'Najveća brzina', 'Top speed']]],
  [['Za putnike', 'For passengers'], [
    ['capacity.seats', 'Sjedala', 'Seats'], ['capacity.firstClassSeats', 'Sjedala 1. razreda', 'First class seats'], ['capacity.secondClassSeats', 'Sjedala 2. razreda', 'Second class seats'],
    ['capacity.standingPlaces', 'Stajaća mjesta', 'Standing places'], ['capacity.ratedCapacity', 'Ukupno mjesta', 'Total capacity'], ['capacity.wheelchairPlaces', 'Mjesta za kolica', 'Wheelchair places'], ['capacity.bicyclePlaces', 'Mjesta za bicikle', 'Bicycle places'],
    ['passengerFeatures.airConditioning', 'Klima', 'Air conditioning'], ['passengerFeatures.wifi', 'Wi-Fi', 'Wi-Fi'], ['passengerFeatures.toilets', 'Broj WC-a', 'Toilets'], ['passengerFeatures.toiletType', 'Vrsta WC-a', 'Toilet type'], ['passengerFeatures.accessibleToilet', 'WC za osobe s invaliditetom', 'Accessible toilet'],
    ['passengerFeatures.lowFloor', 'Niski pod', 'Low floor'], ['passengerFeatures.floorHeight', 'Visina poda', 'Floor height'], ['passengerFeatures.boardingAid', 'Pomoć pri ulasku', 'Boarding aid'], ['passengerFeatures.doorsEachSide', 'Vrata po strani', 'Doors per side'], ['passengerFeatures.doorWidth', 'Širina vrata', 'Door width'],
    ['passengerFeatures.bicycleRacks', 'Nosači za bicikle', 'Bicycle racks'], ['passengerFeatures.luggageRacks', 'Police za prtljagu', 'Luggage racks'], ['passengerFeatures.seatArrangement', 'Raspored sjedala', 'Seating'],
    ['passengerFeatures.passengerInformation', 'Zasloni za putnike', 'Passenger displays'], ['passengerFeatures.publicAddress', 'Razglas', 'Public address'], ['passengerFeatures.cctv', 'Videonadzor', 'CCTV'], ['passengerFeatures.heating', 'Grijanje', 'Heating'], ['passengerFeatures.ventilation', 'Ventilacija', 'Ventilation']]],
  [['Tehnički podaci', 'Technical data'], [
    ['dimensions.length', 'Duljina', 'Length'], ['dimensions.width', 'Širina', 'Width'], ['dimensions.height', 'Visina', 'Height'], ['dimensions.tareMass', 'Masa praznog', 'Tare mass'], ['dimensions.serviceMass', 'Radna masa', 'Service mass'], ['dimensions.maxMass', 'Najveća masa', 'Maximum mass'],
    ['power.propulsionType', 'Pogon', 'Propulsion'], ['power.electricSystem', 'Napajanje', 'Electric system'], ['power.currentCollection', 'Oduzimač struje', 'Current collection'], ['power.installedPower', 'Ugrađena snaga', 'Installed power'], ['power.tractionPower', 'Vučna snaga', 'Traction power'],
    ['power.engineManufacturer', 'Proizvođač motora', 'Engine builder'], ['power.engineModel', 'Model motora', 'Engine model'], ['power.engineCount', 'Broj motora', 'Engines'], ['power.enginePowerEach', 'Snaga po motoru', 'Power per engine'], ['power.fuelCapacity', 'Spremnik goriva', 'Fuel capacity'],
    ['power.batteryCapacity', 'Baterija', 'Battery'], ['power.chargingSystem', 'Punjenje', 'Charging'], ['performance.offWireRange', 'Doseg bez voda', 'Off-wire range'], ['performance.batteryMaxSpeed', 'Brzina na bateriju', 'Speed on battery'],
    ['power.transmissionType', 'Prijenos', 'Transmission'], ['power.tractionMotorType', 'Vučni motori', 'Traction motors'], ['power.tractionMotorCount', 'Broj vučnih motora', 'Number of traction motors'], ['power.tractionMotorPower', 'Snaga vučnog motora', 'Traction motor power'], ['power.converterType', 'Pretvarač', 'Converter'], ['power.transformerRating', 'Transformator', 'Transformer'],
    ['power.trainHeatingSupply', 'Napajanje grijanja', 'Heating supply'], ['power.regenerativeBraking', 'Vraćanje energije pri kočenju', 'Regenerative braking'], ['performance.acceleration', 'Ubrzanje', 'Acceleration'], ['performance.startingTractiveEffort', 'Vučna sila pri polasku', 'Starting tractive effort'], ['performance.continuousTractiveEffort', 'Trajna vučna sila', 'Continuous tractive effort'], ['performance.multipleWorking', 'Vožnja u spoju', 'Multiple working'],
    ['brakes.pneumaticBrakeType', 'Zračna kočnica', 'Air brake'], ['brakes.dynamicBrake', 'Dinamička kočnica', 'Dynamic brake'], ['brakes.magneticTrackBrake', 'Magnetska kočnica', 'Magnetic track brake'], ['brakes.parkingBrake', 'Parkirna kočnica', 'Parking brake'], ['brakes.brakeMass', 'Kočna masa', 'Brake mass'], ['brakes.deceleration', 'Usporenje', 'Deceleration'],
    ['runningGear.trackGauge', 'Razmak tračnica', 'Track gauge'], ['runningGear.axleArrangement', 'Raspored osovina', 'Axle arrangement'], ['runningGear.axleLoad', 'Osovinsko opterećenje', 'Axle load'], ['runningGear.wheelDiameterNew', 'Promjer novog kotača', 'New wheel diameter'], ['runningGear.wheelDiameterWorn', 'Promjer istrošenog kotača', 'Worn wheel diameter'],
    ['runningGear.bogieType', 'Okretna postolja', 'Bogies'], ['runningGear.bogieCentreDistance', 'Razmak postolja', 'Bogie centres'], ['runningGear.bogieWheelbase', 'Razmak osovina postolja', 'Bogie wheelbase'], ['runningGear.suspensionType', 'Ovjes', 'Suspension'], ['runningGear.couplerType', 'Kvačilo', 'Coupler'], ['runningGear.minimumCurveRadius', 'Najmanji zavoj', 'Minimum curve radius'],
    ['safety.trainProtection', 'Zaštita vlaka', 'Train protection'], ['safety.vigilance', 'Budnik', 'Vigilance device'], ['safety.trainRadio', 'Radioveza', 'Train radio'], ['safety.speedRecorder', 'Zapis brzine', 'Speed recorder'],
    ['design.activeTilting', 'Nagibni vlak', 'Active tilting'], ['design.tiltAngle', 'Kut naginjanja', 'Tilt angle'], ['design.articulated', 'Zglobni vlak', 'Articulated'], ['design.jacobsBogies', 'Jacobsova postolja', 'Jacobs bogies'], ['design.crashEnergyManagement', 'Zaštita pri sudaru', 'Crash energy management']]]
];

// Dulji izrazi idu prije kraćih koje sadrže
const WORDS: [RegExp, string][] = ([
  ['Tilting diesel-hydraulic motor car', 'nagibni dizelsko-hidraulični motorni vlak'], ['Multi-system electric multiple unit', 'višesustavni elektromotorni vlak'], ['Battery-electric multiple unit', 'baterijsko-električni vlak'], ['Battery multiple unit', 'baterijski vlak'],
  ['Electro-diesel multiple unit', 'elektrodizelski vlak'], ['Diesel-electric multiple unit', 'dizelsko-električni vlak'], ['Electric multiple unit', 'elektromotorni vlak'], ['Diesel-hydraulic shunting locomotive', 'dizelsko-hidraulična manevarka'], ['Diesel-electric locomotive', 'dizelsko-električna lokomotiva'], ['Electric locomotive', 'električna lokomotiva'],
  ['Diesel-hydraulic motor car', 'dizelsko-hidraulična motorna kola'], ['Diesel-hydraulic railcar', 'dizelsko-hidraulični motornjak'], ['Electric motor car', 'elektromotorna kola'], ['Driving trailer', 'upravljačka prikolica'], ['Passenger trailer', 'putnička prikolica'], ['wagon', 'vagon'],
  ['electro-diesel / dual-mode', 'elektrodizelski'], ['battery-electric', 'baterijsko-električni'], ['diesel-electric', 'dizelsko-električni'], ['diesel-hydraulic', 'dizelsko-hidraulični'], ['unpowered', 'bez pogona'],
  ['cab only', 'samo upravljačnica'], ['retractable step', 'izvlačna stepenica'], ['hydraulic lift', 'hidraulično dizalo'], ['ramp', 'rampa'], ['vacuum', 'vakuumski'], ['HVAC system', 'sustav klimatizacije'], ['low-floor', 'niski pod'], ['high-floor', 'visoki pod'],
  ['2 pantographs', '2 pantografa'], ['pantograph', 'pantograf'], ['electric underfloor heating panels', 'električno podno grijanje'], ['electric floor heating panels', 'električno podno grijanje'], ['electric train heating', 'električno grijanje vlaka'], ['25 kV train heating', 'grijanje vlaka 25 kV'], ['supplied via train line from motor car', 'iz motornih kola'], ['own (diesel-driven)', 'vlastito (dizelsko)'],
  ['fixed 1 MW charging connections', 'stabilni priključci od 1 MW'], ['overhead line and stationary 1 MW chargers', 'kontaktni vod i stabilni punjači od 1 MW'], ['Up to 3 units; compatible with', 'do 3 vlaka; spojiv sa'], ['3 units', '3 vlaka'], ['from 1997', 'od 1997.'],
  ['spring-applied accumulator brake', 'opružna kočnica'], ['spring-loaded accumulator brake', 'opružna kočnica'], ['hand brake', 'ručna kočnica'], ['indirect compressed-air with additional brake', 'posredna zračna s dodatnom kočnicom'], ['direct + indirect air brake (automatic)', 'izravna i posredna zračna (automatska)'], ['electro-pneumatic + indirect air brake', 'elektropneumatska i posredna zračna'],
  ['electro-pneumatic brake (all axles)', 'elektropneumatska (sve osovine)'], ['electro-pneumatic brake', 'elektropneumatska'], ['disc brakes', 'disk-kočnice'], ['compressed air', 'zračna'], ['air brake', 'zračna kočnica'],
  ['regenerative/electrodynamic, supplemented by pneumatic', 'rekuperativna elektrodinamička uz pneumatsku'], ['electric regenerative (preferred) + pneumatic supplementary', 'rekuperativna uz pneumatsku'], ['regenerative (electrodynamic), priority', 'rekuperativna, prednosna'], ['regenerative (electrodynamic) + pneumatic', 'rekuperativna i pneumatska'], ['electrodynamic', 'elektrodinamička'], ['rheostatic', 'otpornička'],
  ['Scharfenberg automatic coupler', 'automatsko Scharfenberg'], ['automatic coupler', 'automatsko kvačilo'], ['screw coupler', 'vijčano kvačilo'], ['outer end', 'vanjski kraj'],
  ['air suspension', 'zračni ovjes'], ['air spring (with cradle)', 'zračni jastuci s kolijevkom'], ['coil springs', 'zavojne opruge'], ['primary + secondary', 'primarni i sekundarni'],
  ['powered end bogies', 'pogonska krajnja postolja'], ['free Jacobs-type intermediate bogies', 'slobodna Jacobsova postolja'], ['Jacobs trailer bogies', 'nepogonska Jacobsova postolja'], ['Jacobs free bogies', 'slobodna Jacobsova postolja'], ['Jacobs intermediate bogies', 'Jacobsova međupostolja'], ['two-axle powered bogies', 'dvoosovinska pogonska postolja'], ['two-axle bogies', 'dvoosovinska postolja'], ['Thyssen two-axle bogie (developed from JŽ 441)', 'Thyssen dvoosovinsko postolje (prema JŽ 441)'], ['double swan-neck', 'dvostruki labuđi vrat'], ['air-sprung', 'zračni ovjes'],
  ['three-phase asynchronous induction', 'trofazni asinkroni'], ['three-phase asynchronous', 'trofazni asinkroni'], ['asynchronous', 'asinkroni'], ['DC separately-excited commutator motor', 'istosmjerni s neovisnom uzbudom'], ['DC separately-excited', 'istosmjerni s neovisnom uzbudom'], ['DC mixed-current', 'istosmjerni za valovitu struju'],
  ['predominantly single seats (suburban)', 'pretežno pojedinačna sjedala (prigradski)'], ['mostly 2+2 double seats', 'pretežno dvosjedi 2+2'], ['mainly 2+2 rows', 'pretežno redovi 2+2'], ['2+2 rows', 'redovi 2+2'], ['single and folding seats in wheelchair/pram area', 'pojedinačna i sklopiva sjedala u prostoru za kolica'], ['single + folding seats in wheelchair/pram area', 'pojedinačna i sklopiva sjedala u prostoru za kolica'], ['long-distance configuration', 'raspored za duge relacije'], ['1st and 2nd class', '1. i 2. razred'], ['22 folding seats included in total seating', 'u ukupnom broju su i 22 sklopiva sjedala'], ['2-seaters, single/folding in wheelchair zone', 'dvosjedi, pojedinačna i sklopiva u prostoru za kolica'],
  ['2+2 saloon with 4-seat table groups; configurations include a first-class compartment at one end or a multi-purpose bicycle/luggage area at the short-coupling end', 'salon 2+2 sa stolovima za četvero; neke izvedbe imaju odjeljak 1. razreda ili prostor za bicikle i prtljagu'],
  ['auto-stop device present', 'autostop'], ['auto-stop device', 'autostop'], ['dead-man', 'provjera budnosti'], ['time-based', 'vremenski'], ['passenger sections', 'putnički dio'], ['continuous', 'trajno'], ['one-hour', 'jednosatno'], ['maximum', 'najviše'], ['nominal', 'nazivno'],
  ['2 series-connected half-controlled bridges', '2 poluupravljiva mosta u seriji'], ['4 half-controlled rectifiers, microprocessor control', '4 poluupravljiva ispravljača, mikroprocesorsko upravljanje'],
  ['twin diesel-generator sets in PowerPack feeding electric traction', 'dva dizelska agregata u odjeljku PowerPack za električnu vuču'], ['main traction converter', 'glavni vučni pretvarač'], ['AC asynchronous drive', 'izmjenični asinkroni pogon'], ['genset + converters', 'agregat i pretvarači'], ['generators', 'generatora'],
  ['AC main generator', 'glavni izmjenični generator'], ['auxiliary generator', 'pomoćni generator'], ['hydrodynamic transmission (integrated retarder)', 'hidrodinamički prijenos s ugrađenim usporivačem'], ['torsion shaft with rubber coupling', 'torzijsko vratilo s gumenom spojkom'], ['gearbox', 'mjenjač'], ['reinforced', 'pojačani'],
  ['electric traction motors; thyristor rectifier control', 'elektromotori s tiristorskim ispravljačem'], ['IGBT-fed', 'IGBT napajanje'], ['powered', 'pogonski'], ['train bus', 'vod kroz vlak'], ['Scharfenberg-type', 'tip Scharfenberg'], ['and', 'i'],
  ['thyristor rectifier', 'tiristorski ispravljač'], ['thyristor', 'tiristorski'], ['traction converter', 'vučni pretvarač'], ['voltage-source inverter, redundant traction chain', 'naponski pretvarač, udvojeni pogon'], ['voltage-source', 'naponski'], ['inverter', 'pretvarač'],
  ['electric traction; overhead supply on electrified lines and diesel power on non-electrified lines', 'električna vuča: iz voda na elektrificiranim prugama, dizelski agregat na ostalima'], ['electric traction', 'električna vuča'], ['reduction gearbox', 'reduktor'], ['reduction gear', 'reduktor'], ['gear ratio', 'prijenosni omjer'], ['axle drive', 'osovinski pogon'], ['hydraulic', 'hidraulični'],
  ['electric', 'električno'], ['automatic', 'automatsko'], ['air', 'zračna']
] as [string, string][]).sort(([a], [b]) => b.length - a.length).map(([from, to]) => [new RegExp(`(?<![\\p{L}-])${from.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}s?(?![\\p{L}-])`, 'giu'), to]);

/** Imena tvrtki, mjesta i serija ostaju kako jesu */
const NAMES = /^(family|nickname|manufacturing\.|power\.engine)/;

function valueText(path: string, value: string | boolean) {
  if (typeof value === 'boolean') value = value ? 'Yes' : 'No';
  if (language !== 'hr' || NAMES.test(path)) return value;
  if (value === 'Yes') return 'da';
  if (value === 'No') return 'ne';
  if (path === 'power.propulsionType' && value === 'electric') return 'električni';
  return WORDS.reduce((text, [from, to]) => text.replace(from, to), value);
}

/** Popunjena polja po skupinama, spremna za prikaz */
export function specRows(specs: Record<string, string | boolean>) {
  const mine = language === 'hr' ? 0 : 1;
  return FIELDS.map(([title, fields]) => ({
    title: title[mine], rows: fields.flatMap(([path, hr, en]) => path in specs ? [[mine ? en : hr, valueText(path, specs[path])] as const] : [])
  })).filter(group => group.rows.length);
}
