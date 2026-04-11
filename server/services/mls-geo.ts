/**
 * MLS Geographic Analytics Service
 *
 * Provides:
 *  - Home venue altitude flags (Colorado/Salt Lake City are high-altitude)
 *  - Haversine travel distance between MLS team home cities
 *  - Fatigue context for long-haul road trips in MLS
 *
 * Altitude threshold: > 1000 m above sea level flags as "high altitude"
 * Colorado (1609m) and Salt Lake City (1290m) are the primary affected venues.
 */

export interface MLSVenueInfo {
  city: string;
  lat: number;
  lon: number;
  altitudeM: number;
  isHighAltitude: boolean;
}

const HIGH_ALTITUDE_THRESHOLD_M = 1000;

export const MLS_TEAM_VENUES: Record<string, MLSVenueInfo> = {
  'Colorado Rapids': { city: 'Commerce City, CO', lat: 39.805, lon: -104.892, altitudeM: 1609, isHighAltitude: true },
  'Real Salt Lake': { city: 'Sandy, UT', lat: 40.583, lon: -111.893, altitudeM: 1290, isHighAltitude: true },
  'New England Revolution': { city: 'Foxborough, MA', lat: 42.091, lon: -71.264, altitudeM: 15, isHighAltitude: false },
  'New York City FC': { city: 'Bronx, NY', lat: 40.823, lon: -73.927, altitudeM: 15, isHighAltitude: false },
  'New York Red Bulls': { city: 'Harrison, NJ', lat: 40.737, lon: -74.150, altitudeM: 20, isHighAltitude: false },
  'Atlanta United': { city: 'Atlanta, GA', lat: 33.755, lon: -84.400, altitudeM: 320, isHighAltitude: false },
  'Chicago Fire': { city: 'Chicago, IL', lat: 41.862, lon: -87.616, altitudeM: 182, isHighAltitude: false },
  'Columbus Crew': { city: 'Columbus, OH', lat: 39.968, lon: -82.991, altitudeM: 242, isHighAltitude: false },
  'D.C. United': { city: 'Washington, DC', lat: 38.869, lon: -77.012, altitudeM: 21, isHighAltitude: false },
  'FC Cincinnati': { city: 'Cincinnati, OH', lat: 39.110, lon: -84.528, altitudeM: 232, isHighAltitude: false },
  'Inter Miami CF': { city: 'Fort Lauderdale, FL', lat: 25.958, lon: -80.239, altitudeM: 1, isHighAltitude: false },
  'CF Montréal': { city: 'Montreal, QC', lat: 45.562, lon: -73.551, altitudeM: 26, isHighAltitude: false },
  'CF Montreal': { city: 'Montreal, QC', lat: 45.562, lon: -73.551, altitudeM: 26, isHighAltitude: false },
  'Nashville SC': { city: 'Nashville, TN', lat: 36.130, lon: -86.771, altitudeM: 192, isHighAltitude: false },
  'Philadelphia Union': { city: 'Chester, PA', lat: 39.833, lon: -75.381, altitudeM: 5, isHighAltitude: false },
  'Toronto FC': { city: 'Toronto, ON', lat: 43.633, lon: -79.418, altitudeM: 76, isHighAltitude: false },
  'Charlotte FC': { city: 'Charlotte, NC', lat: 35.225, lon: -80.853, altitudeM: 232, isHighAltitude: false },
  'St. Louis City SC': { city: 'St. Louis, MO', lat: 38.627, lon: -90.200, altitudeM: 142, isHighAltitude: false },
  'San Jose Earthquakes': { city: 'San Jose, CA', lat: 37.352, lon: -121.925, altitudeM: 19, isHighAltitude: false },
  'LA Galaxy': { city: 'Carson, CA', lat: 33.864, lon: -118.261, altitudeM: 36, isHighAltitude: false },
  'LAFC': { city: 'Los Angeles, CA', lat: 34.013, lon: -118.285, altitudeM: 86, isHighAltitude: false },
  'Los Angeles FC': { city: 'Los Angeles, CA', lat: 34.013, lon: -118.285, altitudeM: 86, isHighAltitude: false },
  'Seattle Sounders': { city: 'Seattle, WA', lat: 47.596, lon: -122.332, altitudeM: 26, isHighAltitude: false },
  'Seattle Sounders FC': { city: 'Seattle, WA', lat: 47.596, lon: -122.332, altitudeM: 26, isHighAltitude: false },
  'Portland Timbers': { city: 'Portland, OR', lat: 45.521, lon: -122.692, altitudeM: 18, isHighAltitude: false },
  'Vancouver Whitecaps': { city: 'Vancouver, BC', lat: 49.277, lon: -123.111, altitudeM: 15, isHighAltitude: false },
  'Vancouver Whitecaps FC': { city: 'Vancouver, BC', lat: 49.277, lon: -123.111, altitudeM: 15, isHighAltitude: false },
  'Minnesota United': { city: 'Saint Paul, MN', lat: 44.953, lon: -93.165, altitudeM: 272, isHighAltitude: false },
  'Minnesota United FC': { city: 'Saint Paul, MN', lat: 44.953, lon: -93.165, altitudeM: 272, isHighAltitude: false },
  'FC Dallas': { city: 'Frisco, TX', lat: 33.155, lon: -97.113, altitudeM: 185, isHighAltitude: false },
  'Houston Dynamo': { city: 'Houston, TX', lat: 29.752, lon: -95.351, altitudeM: 17, isHighAltitude: false },
  'Houston Dynamo FC': { city: 'Houston, TX', lat: 29.752, lon: -95.351, altitudeM: 17, isHighAltitude: false },
  'Sporting Kansas City': { city: 'Kansas City, KS', lat: 39.122, lon: -94.827, altitudeM: 236, isHighAltitude: false },
  'Austin FC': { city: 'Austin, TX', lat: 30.388, lon: -97.719, altitudeM: 166, isHighAltitude: false },
  'Orlando City': { city: 'Orlando, FL', lat: 28.541, lon: -81.389, altitudeM: 28, isHighAltitude: false },
  'Orlando City SC': { city: 'Orlando, FL', lat: 28.541, lon: -81.389, altitudeM: 28, isHighAltitude: false },
  'San Diego FC': { city: 'San Diego, CA', lat: 32.783, lon: -117.072, altitudeM: 56, isHighAltitude: false },
};

/**
 * Calculate haversine distance in kilometres between two lat/lon points.
 */
export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export interface MLSMatchGeoContext {
  homeVenue: MLSVenueInfo | null;
  awayVenue: MLSVenueInfo | null;
  travelDistanceKm: number | null;
  isHighAltitudeVenue: boolean;
  altitudeNote: string | null;
  travelNote: string | null;
}

/**
 * Get MLS geographic context for a match — altitude flags and travel distance.
 */
export function getMLSGeoContext(homeTeamName: string, awayTeamName: string): MLSMatchGeoContext {
  const homeVenue = MLS_TEAM_VENUES[homeTeamName] ?? null;
  const awayVenue = MLS_TEAM_VENUES[awayTeamName] ?? null;

  const travelDistanceKm =
    homeVenue && awayVenue
      ? haversineDistanceKm(awayVenue.lat, awayVenue.lon, homeVenue.lat, homeVenue.lon)
      : null;

  const isHighAltitudeVenue = homeVenue?.isHighAltitude ?? false;

  let altitudeNote: string | null = null;
  if (isHighAltitudeVenue && homeVenue) {
    altitudeNote = `${homeTeamName} home venue (${homeVenue.city}) sits at ${homeVenue.altitudeM}m altitude — visiting teams from sea level typically experience reduced aerobic capacity, slower recovery between sprints, and a 3–5% cardiovascular performance penalty in the first half before acclimatisation kicks in.`;
  }

  let travelNote: string | null = null;
  if (travelDistanceKm !== null) {
    if (travelDistanceKm > 3500) {
      travelNote = `${awayTeamName} have travelled ${travelDistanceKm.toLocaleString()} km to reach ${homeVenue?.city ?? 'this venue'} — a cross-continental road trip. Expect squad fatigue, potential jet-lag, and disrupted recovery routines.`;
    } else if (travelDistanceKm > 2000) {
      travelNote = `${awayTeamName} have travelled ${travelDistanceKm.toLocaleString()} km — a long-haul MLS trip. Travel fatigue is a measurable factor, particularly for back-to-back fixtures.`;
    } else if (travelDistanceKm > 1000) {
      travelNote = `${awayTeamName} have travelled ${travelDistanceKm.toLocaleString()} km — a moderate road trip.`;
    }
  }

  return { homeVenue, awayVenue, travelDistanceKm, isHighAltitudeVenue, altitudeNote, travelNote };
}
