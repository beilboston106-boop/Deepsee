export interface OceanLandmark {
  id: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  seafloorDepthM: number;
  spawnDepthM: number;
  isEscapeOrigin: boolean;
  description: string;
}

export interface OceanEnvironmentInfo {
  oceanName: string;
  seafloorDepthM: number;
  currentName: string;
  currentEastMps: number;
  currentNorthMps: number;
  temperatureC: number;
  zoneLabel: 'Sunlight Zone' | 'Twilight Zone' | 'Midnight Zone' | 'Abyssal Zone' | 'Hadal Trench';
  inLand: boolean;
}

export const EARTH_RADIUS_KM = 6371.0;

// Simplified real-world continental & major island polygons [lon, lat]
// Care taken to preserve major navigable straits (Gibraltar, Bering, Malacca, Drake Passage, Mozambique Channel, Tasman Sea).
const LAND_POLYGONS: Array<{ name: string; ring: Array<[number, number]> }> = [
  {
    name: 'North America',
    ring: [
      [-166, 65], [-161, 59], [-152, 60], [-141, 60], [-131, 55], [-125, 48],
      [-124, 41], [-121, 35], [-117, 32], [-110, 23], [-105, 20], [-96, 16],
      [-88, 14], [-83, 9], [-78, 8], [-77, 10], [-83, 12], [-88, 17],
      [-87, 21], [-91, 21], [-97, 22], [-97, 27], [-89, 29], [-83, 29],
      [-81, 25], [-80, 31], [-76, 35], [-74, 40], [-70, 42], [-66, 45],
      [-60, 46], [-54, 47], [-56, 53], [-64, 59], [-78, 63], [-85, 68],
      [-95, 70], [-115, 70], [-135, 70], [-156, 71], [-166, 68],
    ],
  },
  {
    name: 'South America',
    ring: [
      [-78, 8], [-75, 11], [-69, 12], [-62, 10], [-52, 5], [-49, 0],
      [-35, -6], [-38, -13], [-41, -22], [-48, -26], [-53, -34], [-58, -38],
      [-65, -43], [-67, -50], [-67, -55], [-73, -54], [-75, -47], [-72, -36],
      [-71, -24], [-70, -18], [-77, -12], [-81, -5], [-79, 2],
    ],
  },
  {
    name: 'Africa',
    ring: [
      [-6, 35.5], [10, 37], [15, 32], [25, 31.5], [32.3, 31.2], [34, 28],
      [40, 18], [43.5, 12.5], [51, 12], [49, 4], [41, -2], [40, -11],
      [35, -20], [31, -30], [20, -34.7], [18.3, -34.2], [15, -26], [12, -16],
      [12, -6], [9, 4], [2, 6], [-8, 4.5], [-16, 12], [-17.4, 14.7],
      [-16, 22], [-10, 30], [-6, 35.5],
    ],
  },
  {
    name: 'Eurasia',
    ring: [
      [-9.2, 38.7], [-9, 43], [-2, 43.5], [-4.5, 48], [2, 51], [8, 54],
      [10, 58], [6, 61], [15, 69], [28, 71], [45, 68], [65, 70],
      [95, 76], [135, 72], [170, 69], [178, 66], [169, 64], [162, 59],
      [156, 51], [142, 54], [138, 45], [129, 40], [128, 35], [126, 37],
      [122, 39], [120, 35], [122, 30], [116, 23], [109, 20], [108, 12],
      [103.8, 1.4], [100, 5], [98, 11], [96, 16], [90, 22], [85, 19],
      [80, 13], [77.5, 8], [73, 15], [68, 23], [60, 25], [56, 26],
      [50, 29], [58, 22], [53, 16], [44, 13], [35, 29], [34, 34],
      [27, 37], [23, 38], [18, 40], [15, 38], [12, 42], [9, 44],
      [4, 43], [0, 39], [-5.4, 36.1],
    ],
  },
  {
    name: 'Australia',
    ring: [
      [114, -22], [122, -17], [130, -12], [136, -12], [142, -11],
      [146, -18], [153, -26], [150, -37], [141, -38], [134, -34],
      [124, -34], [115, -34], [113, -27],
    ],
  },
  {
    name: 'Greenland',
    ring: [
      [-52, 60], [-42, 60], [-32, 68], [-20, 75], [-22, 82],
      [-45, 83], [-68, 77], [-56, 70], [-53, 64],
    ],
  },
  {
    name: 'Great Britain',
    ring: [
      [-5.5, 50.1], [-1.5, 50.8], [1.7, 52.5], [-1.5, 55.5], [-3, 58.6],
      [-6.2, 57.5], [-5, 54], [-5, 51.5],
    ],
  },
  {
    name: 'Japan',
    ring: [
      [130.5, 31.5], [133, 33.5], [136.5, 34.5], [140.8, 35.8], [141.8, 40.5],
      [145, 43.3], [142, 45.3], [139.8, 41], [136.8, 37], [132, 35], [129.8, 33],
    ],
  },
  {
    name: 'Madagascar',
    ring: [
      [44, -25], [47, -25], [50, -15], [49, -12], [45, -16], [43.5, -21],
    ],
  },
  {
    name: 'New Zealand',
    ring: [
      [166.5, -46], [170, -45.5], [174, -41.5], [178, -37.5], [174, -35],
      [172.5, -39], [169, -43],
    ],
  },
  {
    name: 'Borneo',
    ring: [
      [109, -3], [116, -3], [118.5, 2], [117, 6.5], [112, 3], [109, 1],
    ],
  },
  {
    name: 'New Guinea',
    ring: [
      [131, -2], [138, -2], [146, -6], [150, -10], [144, -8], [136, -5], [132, -4],
    ],
  },
  {
    name: 'Antarctica',
    ring: [
      [-180, -72], [-120, -73], [-64, -64], [-57, -64], [-30, -74],
      [20, -70], [80, -68], [140, -67], [170, -72], [180, -72],
      [180, -89.9], [-180, -89.9],
    ],
  },
];

export const CORAL_REEF_SITE = {
  id: 'great_barrier_reef',
  name: 'Great Barrier Reef Shelf',
  region: 'Coral Sea · Australia',
  lat: -18.29,
  lon: 147.70,
  seafloorDepthM: 22,
  spawnDepthM: 8,
  isEscapeOrigin: false,
  description: 'A shallow coral garden with a sandy channel leading out toward the shelf.',
} satisfies OceanLandmark;

export function isSunlitReefSite(lat: number, lon: number): boolean {
  return Math.abs(lat - CORAL_REEF_SITE.lat) < 0.035 && Math.abs(lon - CORAL_REEF_SITE.lon) < 0.035;
}

export const HUMPBACK_SITE = {
  id: 'maui_nui',
  name: 'Maui Nui Whale Grounds',
  region: 'Hawaiʻi · Central Pacific',
  lat: 20.89,
  lon: -156.81,
  seafloorDepthM: 83,
  spawnDepthM: 8,
  isEscapeOrigin: false,
  description: 'Blue water above a shallow channel where humpbacks overwinter with their calves.',
} satisfies OceanLandmark;

export function isHumpbackSite(lat: number, lon: number): boolean {
  return Math.abs(lat - HUMPBACK_SITE.lat) < 0.030 && Math.abs(lon - HUMPBACK_SITE.lon) < 0.030;
}

export const OCEAN_LANDMARKS: OceanLandmark[] = [
  {
    id: 'challenger_deep',
    name: 'Challenger Deep',
    region: 'Mariana Trench · Western Pacific',
    lat: 11.37,
    lon: 142.59,
    seafloorDepthM: 10920,
    spawnDepthM: 2800,
    isEscapeOrigin: true,
    description: 'Deepest known point in Earth’s seabed, lit only by hydrothermal plumes.',
  },
  {
    id: 'puerto_rico_trench',
    name: 'Milwaukee Deep',
    region: 'Puerto Rico Trench · Atlantic',
    lat: 19.72,
    lon: -67.32,
    seafloorDepthM: 8376,
    spawnDepthM: 2400,
    isEscapeOrigin: true,
    description: 'Deepest trench in the Atlantic Ocean bordering the Caribbean Basin.',
  },
  {
    id: 'tonga_trench',
    name: 'Horizon Deep',
    region: 'Tonga Trench · South Pacific',
    lat: -23.26,
    lon: -174.73,
    seafloorDepthM: 10800,
    spawnDepthM: 2600,
    isEscapeOrigin: true,
    description: 'Subduction abyss plunging nearly 11 km below South Pacific swells.',
  },
  {
    id: 'lost_city',
    name: 'Lost City Hydrothermal Field',
    region: 'Mid-Atlantic Ridge · North Atlantic',
    lat: 30.12,
    lon: -42.12,
    seafloorDepthM: 3800,
    spawnDepthM: 1950,
    isEscapeOrigin: true,
    description: 'Towering white carbonate chimneys rising above the Atlantis Massif.',
  },
  {
    id: 'java_trench',
    name: 'Sunda Deep',
    region: 'Java Trench · Indian Ocean',
    lat: -10.32,
    lon: 109.97,
    seafloorDepthM: 7258,
    spawnDepthM: 2300,
    isEscapeOrigin: true,
    description: 'Tectonic trench south of Java bridging the Indian and Pacific basins.',
  },
  CORAL_REEF_SITE,
  HUMPBACK_SITE,
  {
    id: 'tokyo_bay',
    name: 'Sagami Trough · Tokyo Approach',
    region: 'Philippine Sea · Japan',
    lat: 34.75,
    lon: 139.60,
    seafloorDepthM: 1450,
    spawnDepthM: 120,
    isEscapeOrigin: false,
    description: 'Steep submarine canyon feeding the fast Kuroshio Current.',
  },
  {
    id: 'galapagos',
    name: 'Galápagos Marine Reserve',
    region: 'Eastern Equatorial Pacific',
    lat: -0.65,
    lon: -90.55,
    seafloorDepthM: 1800,
    spawnDepthM: 90,
    isEscapeOrigin: false,
    description: 'Nutrient-rich upwelling crossroads where three ocean currents converge.',
  },
  {
    id: 'monterey_canyon',
    name: 'Monterey Submarine Canyon',
    region: 'California Coast · North Pacific',
    lat: 36.75,
    lon: -122.15,
    seafloorDepthM: 3200,
    spawnDepthM: 180,
    isEscapeOrigin: false,
    description: 'Deep cold-water gorge rivaling the Grand Canyon just off California.',
  },
  {
    id: 'sargasso_sea',
    name: 'Sargasso Sea · Gulf Stream',
    region: 'North Atlantic Gyre',
    lat: 28.50,
    lon: -66.00,
    seafloorDepthM: 5100,
    spawnDepthM: 60,
    isEscapeOrigin: false,
    description: 'Crystal-blue pelagic sea bounded by the sweeping Gulf Stream.',
  },
  {
    id: 'gibraltar',
    name: 'Strait of Gibraltar',
    region: 'Atlantic–Mediterranean Sill',
    lat: 35.98,
    lon: -5.50,
    seafloorDepthM: 900,
    spawnDepthM: 80,
    isEscapeOrigin: false,
    description: 'Narrow oceanic gateway linking the Atlantic to the Mediterranean Sea.',
  },
  {
    id: 'cape_good_hope',
    name: 'Cape of Good Hope',
    region: 'Atlantic–Indian Convergence',
    lat: -35.20,
    lon: 18.40,
    seafloorDepthM: 1200,
    spawnDepthM: 110,
    isEscapeOrigin: false,
    description: 'Where the warm Agulhas meets the roaring Southern Benguela swell.',
  },
  {
    id: 'cape_horn',
    name: 'Drake Passage · Cape Horn',
    region: 'Southern Ocean',
    lat: -57.20,
    lon: -67.20,
    seafloorDepthM: 3900,
    spawnDepthM: 140,
    isEscapeOrigin: false,
    description: 'Fierce circumpolar highway connecting the Pacific and Atlantic.',
  },
  {
    id: 'hawaii',
    name: 'Oahu Pelagic Drop-off',
    region: 'Central North Pacific',
    lat: 21.15,
    lon: -158.20,
    seafloorDepthM: 4600,
    spawnDepthM: 75,
    isEscapeOrigin: false,
    description: 'Volcanic seamount wall dropping rapidly into deep tropical blue.',
  },
  {
    id: 'red_sea',
    name: 'Red Sea Axial Rift',
    region: 'Red Sea · Indian Basin',
    lat: 22.50,
    lon: 37.20,
    seafloorDepthM: 2200,
    spawnDepthM: 90,
    isEscapeOrigin: false,
    description: 'Warm, hypersaline rift valley glowing with coral walls and brine pools.',
  },
  {
    id: 'bering_strait',
    name: 'Bering Strait',
    region: 'Pacific–Arctic Gateway',
    lat: 65.75,
    lon: -168.90,
    seafloorDepthM: 52,
    spawnDepthM: 25,
    isEscapeOrigin: false,
    description: 'Shallow frigid passage separating Siberia and Alaska.',
  },
  {
    id: 'maldives',
    name: 'Maldives Atoll Channels',
    region: 'Central Indian Ocean',
    lat: 4.17,
    lon: 73.51,
    seafloorDepthM: 2400,
    spawnDepthM: 50,
    isEscapeOrigin: false,
    description: 'Coral ring passages where manta rays ride monsoon currents.',
  },
  {
    id: 'reykjanes',
    name: 'Reykjanes Ridge',
    region: 'Iceland · Subpolar Atlantic',
    lat: 62.80,
    lon: -24.50,
    seafloorDepthM: 1900,
    spawnDepthM: 160,
    isEscapeOrigin: false,
    description: 'Volcanic rift rising out of the cold North Atlantic toward Iceland.',
  },
];

export function normalizeLon(lon: number): number {
  let l = lon;
  while (l > 180) l -= 360;
  while (l < -180) l += 360;
  return l;
}

export function clampLat(lat: number): number {
  return Math.max(-85, Math.min(85, lat));
}

function pointInRing(lon: number, lat: number, ring: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isLand(lat: number, lon: number): boolean {
  const nLon = normalizeLon(lon);
  if (lat <= -79) return true; // Deep Antarctic interior
  for (let i = 0; i < LAND_POLYGONS.length; i++) {
    if (pointInRing(nLon, lat, LAND_POLYGONS[i].ring)) {
      return true;
    }
  }
  return false;
}

export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = normalizeLon(lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function initialBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const phi1 = lat1 * toRad;
  const phi2 = lat2 * toRad;
  const dLam = normalizeLon(lon2 - lon1) * toRad;
  const y = Math.sin(dLam) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLam);
  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return (brng + 360) % 360;
}

export function getDepthZoneLabel(depthM: number): OceanEnvironmentInfo['zoneLabel'] {
  if (depthM <= 200) return 'Sunlight Zone';
  if (depthM <= 1000) return 'Twilight Zone';
  if (depthM <= 4000) return 'Midnight Zone';
  if (depthM <= 6000) return 'Abyssal Zone';
  return 'Hadal Trench';
}

export function getOceanInfo(lat: number, lon: number, currentDepthM = 0): OceanEnvironmentInfo {
  const nLon = normalizeLon(lon);
  const inLand = isLand(lat, nLon);

  // Determine real-world ocean / sea basin name
  let oceanName = 'Open Ocean';
  if (lat > 66.5) {
    oceanName = 'Arctic Ocean';
  } else if (lat < -60) {
    oceanName = 'Southern Ocean';
  } else if (lat > 30 && lat < 46 && nLon > -5.5 && nLon < 37) {
    oceanName = 'Mediterranean Sea';
  } else if (lat > 12.5 && lat < 30 && nLon > 32 && nLon < 44) {
    oceanName = 'Red Sea';
  } else if (lat > 9 && lat < 25 && nLon > -88 && nLon < -60) {
    oceanName = 'Caribbean Sea';
  } else if (lat >= 18 && lat <= 31 && nLon >= -98 && nLon <= -81) {
    oceanName = 'Gulf of Mexico';
  } else if (nLon > 20 && nLon < 120 && lat <= 30) {
    oceanName = 'Indian Ocean';
  } else if (
    (nLon >= -70 && nLon <= 20) ||
    (nLon > -100 && nLon < -70 && lat > 9)
  ) {
    oceanName = lat >= 0 ? 'North Atlantic Ocean' : 'South Atlantic Ocean';
  } else {
    oceanName = lat >= 0 ? 'North Pacific Ocean' : 'South Pacific Ocean';
  }

  // Approximate real seafloor bathymetry using major trenches, ridges, and basin baseline
  let seafloorDepthM = 4100;
  if (oceanName === 'Mediterranean Sea') seafloorDepthM = 1800;
  if (oceanName === 'Red Sea') seafloorDepthM = 1300;
  if (oceanName === 'Arctic Ocean') seafloorDepthM = 2800;

  // Shelf shallowing near major coastal landmarks / shallow seas
  if (lat > 58 && lat < 68 && nLon > -175 && nLon < -160) seafloorDepthM = 55; // Bering shelf
  if (lat > -24 && lat < -10 && nLon > 142 && nLon < 154) seafloorDepthM = 140; // Great Barrier Reef / Coral shelf

  const reefDistance = Math.hypot(lat - CORAL_REEF_SITE.lat, nLon - CORAL_REEF_SITE.lon);
  if (reefDistance < 0.05) {
    const transition = Math.max(0, (reefDistance - 0.028) / 0.022);
    const blend = transition * transition * (3 - 2 * transition);
    seafloorDepthM = Math.round(CORAL_REEF_SITE.seafloorDepthM + (seafloorDepthM - CORAL_REEF_SITE.seafloorDepthM) * blend);
  }
  const mauiDistance = Math.hypot(lat - HUMPBACK_SITE.lat, nLon - HUMPBACK_SITE.lon);
  if (mauiDistance < 0.18) {
    const t = Math.max(0, (mauiDistance - 0.06) / 0.12);
    seafloorDepthM = Math.round(HUMPBACK_SITE.seafloorDepthM + (seafloorDepthM - HUMPBACK_SITE.seafloorDepthM) * t * t * (3 - 2 * t));
  }

  // Real trench signatures
  const trenchInfluence = (tLat: number, tLon: number, maxD: number, radiusKm: number) => {
    const d = haversineDistanceKm(lat, nLon, tLat, tLon);
    if (d < radiusKm) {
      const k = Math.cos((d / radiusKm) * (Math.PI / 2));
      seafloorDepthM = Math.max(seafloorDepthM, Math.round(4100 + (maxD - 4100) * k * k));
    }
  };

  trenchInfluence(11.37, 142.59, 10920, 420); // Mariana Trench
  trenchInfluence(-23.26, -174.73, 10800, 400); // Tonga Trench
  trenchInfluence(19.72, -67.32, 8376, 360); // Puerto Rico Trench
  trenchInfluence(-10.32, 109.97, 7258, 380); // Java Trench
  trenchInfluence(44.5, 152.0, 9600, 420); // Kuril-Kamchatka Trench

  // Mid-Atlantic Ridge shallowing
  if (nLon > -46 && nLon < -26 && lat > -45 && lat < 60) {
    seafloorDepthM = Math.min(seafloorDepthM, 2650);
  }

  // Real ocean currents (in m/s)
  let currentName = 'Calm Drift';
  let currentEastMps = 0.08;
  let currentNorthMps = 0.02;

  if (lat > 25 && lat < 45 && nLon > -80 && nLon < -40) {
    currentName = 'Gulf Stream';
    currentEastMps = 1.65;
    currentNorthMps = 0.85;
  } else if (lat > 24 && lat < 40 && nLon > 125 && nLon < 155) {
    currentName = 'Kuroshio Current';
    currentEastMps = 1.5;
    currentNorthMps = 0.7;
  } else if (lat < -45 && lat > -65) {
    currentName = 'Antarctic Circumpolar Current';
    currentEastMps = 1.35;
    currentNorthMps = 0.0;
  } else if (lat > -8 && lat < 8) {
    currentName = 'Equatorial Current';
    currentEastMps = -0.75;
    currentNorthMps = 0.05;
  } else if (lat < -20 && lat > -38 && nLon > 20 && nLon < 42) {
    currentName = 'Agulhas Current';
    currentEastMps = -0.6;
    currentNorthMps = -1.2;
  }

  // Temperature gradient by latitude + depth thermocline
  const surfaceTemp = Math.max(-1.8, 28.5 - Math.abs(lat) * 0.42);
  const thermoclineFactor = Math.exp(-Math.max(0, currentDepthM) / 420);
  const temperatureC = Number((1.5 + (surfaceTemp - 1.5) * thermoclineFactor).toFixed(1));

  return {
    oceanName,
    seafloorDepthM,
    currentName,
    currentEastMps,
    currentNorthMps,
    temperatureC,
    zoneLabel: getDepthZoneLabel(currentDepthM),
    inLand,
  };
}

export function stepLatLon(
  lat: number,
  lon: number,
  velocityNorthMps: number,
  velocityEastMps: number,
  dtSeconds: number,
): { lat: number; lon: number; hitLand: boolean } {
  const metersPerDegLat = 111132.92;
  const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const metersPerDegLon = 111319.9 * cosLat;

  const nextLat = clampLat(lat + (velocityNorthMps * dtSeconds) / metersPerDegLat);
  const nextLon = normalizeLon(lon + (velocityEastMps * dtSeconds) / metersPerDegLon);

  if (!isLand(nextLat, nextLon)) {
    return { lat: nextLat, lon: nextLon, hitLand: false };
  }

  // Slide along coastline if one axis remains in water
  if (!isLand(nextLat, lon)) {
    return { lat: nextLat, lon, hitLand: true };
  }
  if (!isLand(lat, nextLon)) {
    return { lat, lon: nextLon, hitLand: true };
  }

  return { lat, lon, hitLand: true };
}

export function formatLatLon(lat: number, lon: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lonDir = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}° ${latDir}, ${Math.abs(lon).toFixed(2)}° ${lonDir}`;
}

export function formatEta(distanceKm: number, speedKmh: number): string {
  if (speedKmh <= 0.05) return '—';
  const hours = distanceKm / speedKmh;
  if (hours < 1 / 60) {
    return `${Math.max(1, Math.round(hours * 3600))} s`;
  }
  if (hours < 1) {
    return `${Math.round(hours * 60)} min`;
  }
  if (hours < 48) {
    return `${hours.toFixed(1)} hrs`;
  }
  return `${(hours / 24).toFixed(1)} days`;
}

export function findNearestValidWater(lat: number, lon: number): { lat: number; lon: number } {
  if (!isLand(lat, lon)) return { lat, lon };
  for (let radius = 0.5; radius <= 20; radius += 0.5) {
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 6) {
      const cLat = clampLat(lat + Math.sin(angle) * radius);
      const cLon = normalizeLon(lon + Math.cos(angle) * radius);
      if (!isLand(cLat, cLon)) return { lat: cLat, lon: cLon };
    }
  }
  return { lat: 0, lon: -160 };
}

export function getLandPolygons(): Array<{ name: string; ring: Array<[number, number]> }> {
  return LAND_POLYGONS;
}
