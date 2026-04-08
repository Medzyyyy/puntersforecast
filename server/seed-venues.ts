/**
 * Venue geocoding seed data for weather integration.
 * Run once via: npx tsx server/seed-venues.ts
 * Safe to re-run — uses upsert (ON CONFLICT DO UPDATE).
 */
import { db } from "./db";
import { venueLocations } from "@shared/schema";
import { sql } from "drizzle-orm";

interface VenueSeed {
  venueName: string;
  league: string;
  latitude: number;
  longitude: number;
  isDome?: boolean;
  altitudeM?: number;
  parkFactor?: number;
}

// ─── NFL Stadiums ─────────────────────────────────────────────────────────────
const NFL_VENUES: VenueSeed[] = [
  // Dome / retractable roof teams
  { venueName: "AT&T Stadium", league: "NFL", latitude: 32.748, longitude: -97.093, isDome: true },
  { venueName: "NRG Stadium", league: "NFL", latitude: 29.685, longitude: -95.411, isDome: true },
  { venueName: "Lucas Oil Stadium", league: "NFL", latitude: 39.760, longitude: -86.164, isDome: true },
  { venueName: "Mercedes-Benz Stadium", league: "NFL", latitude: 33.756, longitude: -84.401, isDome: true },
  { venueName: "Caesars Superdome", league: "NFL", latitude: 29.951, longitude: -90.081, isDome: true },
  { venueName: "Ford Field", league: "NFL", latitude: 42.340, longitude: -83.046, isDome: true },
  { venueName: "U.S. Bank Stadium", league: "NFL", latitude: 44.974, longitude: -93.258, isDome: true },
  { venueName: "State Farm Stadium", league: "NFL", latitude: 33.528, longitude: -112.263, isDome: true },
  { venueName: "Allegiant Stadium", league: "NFL", latitude: 36.091, longitude: -115.184, isDome: true },
  { venueName: "SoFi Stadium", league: "NFL", latitude: 33.954, longitude: -118.339, isDome: true },
  // Outdoor stadiums
  { venueName: "Gillette Stadium", league: "NFL", latitude: 42.091, longitude: -71.264 },
  { venueName: "MetLife Stadium", league: "NFL", latitude: 40.813, longitude: -74.075 },
  { venueName: "M&T Bank Stadium", league: "NFL", latitude: 39.278, longitude: -76.623 },
  { venueName: "Bank of America Stadium", league: "NFL", latitude: 35.226, longitude: -80.853 },
  { venueName: "Lincoln Financial Field", league: "NFL", latitude: 39.901, longitude: -75.168 },
  { venueName: "FedExField", league: "NFL", latitude: 38.908, longitude: -76.864 },
  { venueName: "Empower Field at Mile High", league: "NFL", latitude: 39.744, longitude: -105.020, altitudeM: 1609 },
  { venueName: "Arrowhead Stadium", league: "NFL", latitude: 39.049, longitude: -94.484 },
  { venueName: "Levi's Stadium", league: "NFL", latitude: 37.403, longitude: -121.970 },
  { venueName: "SoFi Stadium", league: "NFL", latitude: 33.954, longitude: -118.339 },
  { venueName: "Lambeau Field", league: "NFL", latitude: 44.501, longitude: -88.062 },
  { venueName: "Soldier Field", league: "NFL", latitude: 41.862, longitude: -87.617 },
  { venueName: "Cleveland Browns Stadium", league: "NFL", latitude: 41.506, longitude: -81.700 },
  { venueName: "FirstEnergy Stadium", league: "NFL", latitude: 41.506, longitude: -81.700 },
  { venueName: "Paycor Stadium", league: "NFL", latitude: 39.095, longitude: -84.516 },
  { venueName: "Acrisure Stadium", league: "NFL", latitude: 40.447, longitude: -80.016 },
  { venueName: "Hard Rock Stadium", league: "NFL", latitude: 25.958, longitude: -80.239 },
  { venueName: "Raymond James Stadium", league: "NFL", latitude: 27.976, longitude: -82.503 },
  { venueName: "TIAA Bank Field", league: "NFL", latitude: 30.324, longitude: -81.638 },
  { venueName: "Lumen Field", league: "NFL", latitude: 47.596, longitude: -122.332 },
  { venueName: "Nissan Stadium", league: "NFL", latitude: 36.166, longitude: -86.772 },
  { venueName: "Highmark Stadium", league: "NFL", latitude: 42.774, longitude: -78.787 },
];

// ─── MLB Ballparks ────────────────────────────────────────────────────────────
const MLB_VENUES: VenueSeed[] = [
  // Park factors from Baseball Reference (2023 season averages)
  { venueName: "Fenway Park", league: "MLB", latitude: 42.347, longitude: -71.098, parkFactor: 1.07 },
  { venueName: "Yankee Stadium", league: "MLB", latitude: 40.830, longitude: -73.926, parkFactor: 1.04 },
  { venueName: "Citi Field", league: "MLB", latitude: 40.757, longitude: -73.846, parkFactor: 0.95 },
  { venueName: "Wrigley Field", league: "MLB", latitude: 41.948, longitude: -87.656, parkFactor: 1.05 },
  { venueName: "Guaranteed Rate Field", league: "MLB", latitude: 41.830, longitude: -87.634, parkFactor: 1.02 },
  { venueName: "Great American Ball Park", league: "MLB", latitude: 39.097, longitude: -84.507, parkFactor: 1.06 },
  { venueName: "Progressive Field", league: "MLB", latitude: 41.496, longitude: -81.685, parkFactor: 0.97 },
  { venueName: "Comerica Park", league: "MLB", latitude: 42.339, longitude: -83.049, parkFactor: 0.95 },
  { venueName: "American Family Field", league: "MLB", latitude: 43.029, longitude: -87.971, parkFactor: 1.01, isDome: true },
  { venueName: "Target Field", league: "MLB", latitude: 44.982, longitude: -93.278, parkFactor: 0.99 },
  { venueName: "Tropicana Field", league: "MLB", latitude: 27.768, longitude: -82.653, parkFactor: 0.92, isDome: true },
  { venueName: "Camden Yards", league: "MLB", latitude: 39.284, longitude: -76.622, parkFactor: 1.03 },
  { venueName: "Nationals Park", league: "MLB", latitude: 38.873, longitude: -77.008, parkFactor: 1.01 },
  { venueName: "Citizens Bank Park", league: "MLB", latitude: 39.906, longitude: -75.166, parkFactor: 1.08 },
  { venueName: "PNC Park", league: "MLB", latitude: 40.447, longitude: -80.006, parkFactor: 0.98 },
  { venueName: "Truist Park", league: "MLB", latitude: 33.891, longitude: -84.468, parkFactor: 1.02 },
  { venueName: "loanDepot park", league: "MLB", latitude: 25.778, longitude: -80.220, parkFactor: 0.94, isDome: true },
  { venueName: "American Airlines Field", league: "MLB", latitude: 33.154, longitude: -97.083, parkFactor: 1.06 },
  { venueName: "Minute Maid Park", league: "MLB", latitude: 29.757, longitude: -95.356, parkFactor: 1.03, isDome: false },
  { venueName: "Busch Stadium", league: "MLB", latitude: 38.623, longitude: -90.193, parkFactor: 0.99 },
  { venueName: "Kauffman Stadium", league: "MLB", latitude: 39.051, longitude: -94.481, parkFactor: 1.00 },
  { venueName: "Coors Field", league: "MLB", latitude: 39.756, longitude: -104.994, altitudeM: 1609, parkFactor: 1.29 },
  { venueName: "Chase Field", league: "MLB", latitude: 33.446, longitude: -112.067, parkFactor: 1.03, isDome: false },
  { venueName: "Petco Park", league: "MLB", latitude: 32.708, longitude: -117.157, parkFactor: 0.94 },
  { venueName: "Dodger Stadium", league: "MLB", latitude: 34.074, longitude: -118.240, parkFactor: 0.97 },
  { venueName: "Angel Stadium", league: "MLB", latitude: 33.800, longitude: -117.883, parkFactor: 0.97 },
  { venueName: "Oakland Coliseum", league: "MLB", latitude: 37.752, longitude: -122.201, parkFactor: 0.92 },
  { venueName: "T-Mobile Park", league: "MLB", latitude: 47.591, longitude: -122.333, parkFactor: 0.96 },
  { venueName: "Oracle Park", league: "MLB", latitude: 37.778, longitude: -122.389, parkFactor: 0.92 },
  { venueName: "Globe Life Field", league: "MLB", latitude: 32.748, longitude: -97.082, parkFactor: 1.03, isDome: true },
];

// ─── EPL Grounds ──────────────────────────────────────────────────────────────
const EPL_VENUES: VenueSeed[] = [
  { venueName: "Emirates Stadium", league: "EPL", latitude: 51.555, longitude: -0.109 },
  { venueName: "Villa Park", league: "EPL", latitude: 52.509, longitude: -1.885 },
  { venueName: "Falmer Stadium", league: "EPL", latitude: 50.862, longitude: -0.083 },
  { venueName: "Amex Stadium", league: "EPL", latitude: 50.862, longitude: -0.083 },
  { venueName: "Turf Moor", league: "EPL", latitude: 53.789, longitude: -2.231 },
  { venueName: "Stamford Bridge", league: "EPL", latitude: 51.482, longitude: -0.191 },
  { venueName: "Selhurst Park", league: "EPL", latitude: 51.398, longitude: -0.086 },
  { venueName: "Goodison Park", league: "EPL", latitude: 53.439, longitude: -2.966 },
  { venueName: "Craven Cottage", league: "EPL", latitude: 51.475, longitude: -0.222 },
  { venueName: "Elland Road", league: "EPL", latitude: 53.778, longitude: -1.572 },
  { venueName: "King Power Stadium", league: "EPL", latitude: 52.620, longitude: -1.142 },
  { venueName: "Anfield", league: "EPL", latitude: 53.431, longitude: -2.961 },
  { venueName: "Etihad Stadium", league: "EPL", latitude: 53.483, longitude: -2.200 },
  { venueName: "Old Trafford", league: "EPL", latitude: 53.463, longitude: -2.291 },
  { venueName: "St. James' Park", league: "EPL", latitude: 54.976, longitude: -1.622 },
  { venueName: "City Ground", league: "EPL", latitude: 52.940, longitude: -1.133 },
  { venueName: "Bramall Lane", league: "EPL", latitude: 53.370, longitude: -1.471 },
  { venueName: "Tottenham Hotspur Stadium", league: "EPL", latitude: 51.604, longitude: -0.066 },
  { venueName: "St. Mary's Stadium", league: "EPL", latitude: 50.906, longitude: -1.391 },
  { venueName: "London Stadium", league: "EPL", latitude: 51.539, longitude: -0.017 },
  { venueName: "Molineux Stadium", league: "EPL", latitude: 52.590, longitude: -2.130 },
  { venueName: "Vitality Stadium", league: "EPL", latitude: 50.735, longitude: -1.838 },
  { venueName: "Brentford Community Stadium", league: "EPL", latitude: 51.491, longitude: -0.289 },
];

// ─── AFL Grounds ──────────────────────────────────────────────────────────────
const AFL_VENUES: VenueSeed[] = [
  { venueName: "Melbourne Cricket Ground", league: "AFL", latitude: -37.820, longitude: 144.984 },
  { venueName: "MCG", league: "AFL", latitude: -37.820, longitude: 144.984 },
  { venueName: "Marvel Stadium", league: "AFL", latitude: -37.817, longitude: 144.947, isDome: true },
  { venueName: "Etihad Stadium", league: "AFL", latitude: -37.817, longitude: 144.947, isDome: true },
  { venueName: "Adelaide Oval", league: "AFL", latitude: -34.916, longitude: 138.596 },
  { venueName: "Optus Stadium", league: "AFL", latitude: -31.951, longitude: 115.889 },
  { venueName: "SCG", league: "AFL", latitude: -33.892, longitude: 151.225 },
  { venueName: "Sydney Cricket Ground", league: "AFL", latitude: -33.892, longitude: 151.225 },
  { venueName: "Gabba", league: "AFL", latitude: -27.486, longitude: 153.038 },
  { venueName: "The Gabba", league: "AFL", latitude: -27.486, longitude: 153.038 },
  { venueName: "GMHBA Stadium", league: "AFL", latitude: -38.157, longitude: 144.352 },
  { venueName: "Kardinia Park", league: "AFL", latitude: -38.157, longitude: 144.352 },
  { venueName: "Mars Stadium", league: "AFL", latitude: -37.556, longitude: 143.843 },
  { venueName: "TIO Stadium", league: "AFL", latitude: -12.368, longitude: 130.882 },
  { venueName: "Norwood Oval", league: "AFL", latitude: -34.930, longitude: 138.644 },
  { venueName: "UTAS Stadium", league: "AFL", latitude: -41.415, longitude: 147.130 },
  { venueName: "Cazalys Stadium", league: "AFL", latitude: -16.880, longitude: 145.753 },
  { venueName: "Manuka Oval", league: "AFL", latitude: -35.325, longitude: 149.130 },
];

const ALL_VENUES: VenueSeed[] = [
  ...NFL_VENUES,
  ...MLB_VENUES,
  ...EPL_VENUES,
  ...AFL_VENUES,
];

export async function seedVenues(): Promise<void> {
  console.log(`[SEED-VENUES] Upserting ${ALL_VENUES.length} venue records…`);

  for (const v of ALL_VENUES) {
    await db.execute(sql`
      INSERT INTO venue_locations (venue_name, league, latitude, longitude, is_dome, altitude_m, park_factor)
      VALUES (
        ${v.venueName},
        ${v.league},
        ${v.latitude},
        ${v.longitude},
        ${v.isDome ?? false},
        ${v.altitudeM ?? 0},
        ${v.parkFactor ?? 1.0}
      )
      ON CONFLICT (venue_name) DO UPDATE SET
        league      = EXCLUDED.league,
        latitude    = EXCLUDED.latitude,
        longitude   = EXCLUDED.longitude,
        is_dome     = EXCLUDED.is_dome,
        altitude_m  = EXCLUDED.altitude_m,
        park_factor = EXCLUDED.park_factor
    `);
  }

  console.log("[SEED-VENUES] Done.");
}

// ─── Direct execution only ────────────────────────────────────────────────────
// Guard: only run when invoked directly (npx tsx server/seed-venues.ts)
// Never runs on import (e.g. from routes.ts admin endpoint)
const isMainModule = process.argv[1]?.endsWith("seed-venues.ts") ||
  process.argv[1]?.endsWith("seed-venues.js");

if (isMainModule) {
  seedVenues()
    .then(() => process.exit(0))
    .catch(err => {
      console.error(err);
      process.exit(1);
    });
}
