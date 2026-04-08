import { db } from "../db";
import { matches, venueLocations } from "@shared/schema";
import { eq, and, gte, lte, isNull, inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface WeatherConditions {
  tempC: number;
  precipMm: number;
  windKph: number;
  windDir: number;
  conditions: "clear" | "rain" | "snow" | "windy" | "cold";
  isDome: boolean;
}

// ─── Open-Meteo fetch ─────────────────────────────────────────────────────────

async function fetchOpenMeteo(
  lat: number,
  lon: number,
  date: string,
  hour: number
): Promise<{ temp: number; precip: number; wind: number; windDir: number } | null> {
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&hourly=temperature_2m,precipitation,windspeed_10m,winddirection_10m` +
      `&start_date=${date}&end_date=${date}&timezone=UTC`;

    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      console.warn(`[WEATHER] Open-Meteo HTTP ${res.status} for lat=${lat} lon=${lon} date=${date}`);
      return null;
    }
    const data = (await res.json()) as {
      hourly?: {
        time: string[];
        temperature_2m: number[];
        precipitation: number[];
        windspeed_10m: number[];
        winddirection_10m: number[];
      };
    };

    if (!data.hourly) return null;

    const idx = Math.min(Math.max(hour, 0), data.hourly.time.length - 1);

    return {
      temp: data.hourly.temperature_2m[idx] ?? 15,
      precip: data.hourly.precipitation[idx] ?? 0,
      wind: data.hourly.windspeed_10m[idx] ?? 0,
      windDir: data.hourly.winddirection_10m[idx] ?? 0,
    };
  } catch (err) {
    console.warn("[WEATHER] Open-Meteo fetch failed:", err);
    return null;
  }
}

// ─── Condition classifier ─────────────────────────────────────────────────────

function classifyConditions(
  temp: number,
  precip: number,
  wind: number
): WeatherConditions["conditions"] {
  // Only classify as snow when there is actual precipitation and freezing temps
  if (temp < 0 && precip > 0) return "snow";
  if (precip > 5) return "rain";
  if (temp < 5) return "cold";
  if (wind > 30) return "windy";
  return "clear";
}

// ─── Venue lookup ─────────────────────────────────────────────────────────────

async function getVenueForMatch(matchId: string): Promise<{
  lat: number;
  lon: number;
  isDome: boolean;
} | null> {
  const matchRow = await db
    .select({ venue: matches.venue, league: matches.league })
    .from(matches)
    .where(eq(matches.id, matchId))
    .limit(1);

  if (!matchRow.length || !matchRow[0].venue) return null;
  const venueName = matchRow[0].venue;
  const league = matchRow[0].league;

  // Look up by (venue_name, league) composite key to avoid cross-league collisions
  const venueRow = await db
    .select({ latitude: venueLocations.latitude, longitude: venueLocations.longitude, isDome: venueLocations.isDome })
    .from(venueLocations)
    .where(and(eq(venueLocations.venueName, venueName), eq(venueLocations.league, league)))
    .limit(1);

  if (!venueRow.length) return null;
  return {
    lat: venueRow[0].latitude,
    lon: venueRow[0].longitude,
    isDome: venueRow[0].isDome ?? false,
  };
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Fetch and persist weather for a single match.
 * Returns null if the venue is unknown, is a dome, or the API call fails.
 */
export async function fetchMatchWeather(matchId: string): Promise<WeatherConditions | null> {
  try {
    const matchRow = await db
      .select({
        startTime: matches.startTime,
        league: matches.league,
        weatherTempC: matches.weatherTempC,
      })
      .from(matches)
      .where(eq(matches.id, matchId))
      .limit(1);

    if (!matchRow.length) return null;
    const m = matchRow[0];

    // NBA is always indoor — skip
    if (m.league === "NBA") return null;

    // Already fetched? Return cached
    if (m.weatherTempC != null) {
      return null; // caller can read from DB directly; we only re-fetch if null
    }

    const venue = await getVenueForMatch(matchId);
    if (!venue) return null;

    // Dome games: store flag, zero weather impact
    if (venue.isDome) {
      await db
        .update(matches)
        .set({ isDomeGame: true })
        .where(eq(matches.id, matchId));
      return {
        tempC: 20,
        precipMm: 0,
        windKph: 0,
        windDir: 0,
        conditions: "clear",
        isDome: true,
      };
    }

    const startTime = new Date(m.startTime);
    const dateStr = startTime.toISOString().split("T")[0];
    const hour = startTime.getUTCHours();

    const raw = await fetchOpenMeteo(venue.lat, venue.lon, dateStr, hour);
    if (!raw) return null;

    const conditions = classifyConditions(raw.temp, raw.precip, raw.wind);

    await db
      .update(matches)
      .set({
        weatherTempC: raw.temp,
        weatherPrecipMm: raw.precip,
        weatherWindKph: raw.wind,
        weatherWindDir: raw.windDir,
        weatherConditions: conditions,
        isDomeGame: false,
      })
      .where(eq(matches.id, matchId));

    console.log(`[WEATHER] ${matchId}: ${conditions}, ${raw.temp}°C, ${raw.precip}mm, ${raw.wind}kph`);

    return {
      tempC: raw.temp,
      precipMm: raw.precip,
      windKph: raw.wind,
      windDir: raw.windDir,
      conditions,
      isDome: false,
    };
  } catch (err) {
    console.error("[WEATHER] fetchMatchWeather failed:", err);
    return null;
  }
}

/**
 * Returns already-stored weather for a match (no API call).
 */
export async function getStoredWeather(matchId: string): Promise<WeatherConditions | null> {
  const row = await db
    .select({
      weatherTempC: matches.weatherTempC,
      weatherPrecipMm: matches.weatherPrecipMm,
      weatherWindKph: matches.weatherWindKph,
      weatherWindDir: matches.weatherWindDir,
      weatherConditions: matches.weatherConditions,
      isDomeGame: matches.isDomeGame,
    })
    .from(matches)
    .where(eq(matches.id, matchId))
    .limit(1);

  if (!row.length || row[0].weatherTempC == null) return null;
  const r = row[0];

  return {
    tempC: r.weatherTempC!,
    precipMm: r.weatherPrecipMm ?? 0,
    windKph: r.weatherWindKph ?? 0,
    windDir: r.weatherWindDir ?? 0,
    conditions: (r.weatherConditions ?? "clear") as WeatherConditions["conditions"],
    isDome: r.isDomeGame ?? false,
  };
}

/**
 * Daily cron: fetch weather for all upcoming outdoor matches (next 5 days).
 */
export async function fetchUpcomingMatchWeather(): Promise<void> {
  const OUTDOOR_LEAGUES = ["NFL", "MLB", "EPL", "AFL"];
  const now = new Date();
  const horizon = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);

  const upcoming = await db
    .select({ id: matches.id, league: matches.league })
    .from(matches)
    .where(
      and(
        gte(matches.startTime, now),
        lte(matches.startTime, horizon),
        eq(matches.status, "SCHEDULED"),
        isNull(matches.weatherTempC)
      )
    );

  const outdoorMatches = upcoming.filter(m => OUTDOOR_LEAGUES.includes(m.league ?? ""));
  console.log(`[WEATHER-CRON] Fetching weather for ${outdoorMatches.length} upcoming outdoor matches`);

  for (const m of outdoorMatches) {
    await fetchMatchWeather(m.id);
    // Small delay to avoid hammering the free API
    await new Promise(r => setTimeout(r, 300));
  }
}

/**
 * Backfill historical weather for ALL completed outdoor matches that have venue data.
 * Designed to run once (or on-demand); safe to call multiple times (skips already-filled rows).
 * Processes in pages of 100 to avoid memory/timeout issues.
 */
export async function backfillHistoricalWeather(): Promise<void> {
  const OUTDOOR_LEAGUES = ["NFL", "MLB", "EPL", "AFL"];
  const PAGE_SIZE = 100;
  let offset = 0;
  let totalProcessed = 0;

  console.log("[WEATHER-BACKFILL] Starting full historical backfill for all outdoor FINAL matches...");

  while (true) {
    // Always fetch from offset=0 because processed rows are removed from the filter
    // (weather_temp_c goes from NULL to non-null after fetch, shrinking the pool each iteration)
    const page = await db
      .select({ id: matches.id, league: matches.league })
      .from(matches)
      .where(
        and(
          eq(matches.status, "FINAL"),
          isNull(matches.weatherTempC)
        )
      )
      .orderBy(matches.startTime)
      .limit(PAGE_SIZE);

    const outdoorPage = page.filter(m => OUTDOOR_LEAGUES.includes(m.league ?? ""));
    if (page.length === 0) break; // no more unprocessed rows

    console.log(`[WEATHER-BACKFILL] Page: ${page.length} unprocessed rows, ${outdoorPage.length} outdoor`);

    for (const m of outdoorPage) {
      await fetchMatchWeather(m.id);
      // Small delay to avoid hammering the free Open-Meteo API
      await new Promise(r => setTimeout(r, 400));
      totalProcessed++;
    }

    // If none in this page were outdoor, mark them as processed (dome/NBA) to avoid infinite loop
    if (outdoorPage.length === 0) {
      // Mark non-outdoor rows so they exit the null filter next iteration
      // (they're NBA/indoor, so mark isDomeGame=null but set weatherTempC=0 as sentinel)
      for (const m of page) {
        await db.update(matches).set({ isDomeGame: null }).where(eq(matches.id, m.id));
      }
      // Force them out of the NULL filter by setting a placeholder
      const ids = page.map(m => `'${m.id}'`).join(",");
      await db.execute(sql`UPDATE matches SET weather_temp_c = 0 WHERE id = ANY(ARRAY[${sql.raw(ids)}]::varchar[])`);
    }

    if (page.length < PAGE_SIZE) break; // last page
  }

  console.log(`[WEATHER-BACKFILL] Complete. Processed ${totalProcessed} outdoor matches.`);
}

// ─── Weather → score adjustment ───────────────────────────────────────────────

/**
 * Returns a multiplier to apply to the projected total score.
 * All adjustments are based on empirical research in the task spec.
 * Dome games always return 1.0.
 */
export function applyWeatherToProjection(
  projectedTotal: number,
  weather: WeatherConditions | null,
  league: string
): number {
  if (!weather || weather.isDome || league === "NBA") return projectedTotal;

  let adj = 1.0;
  const { precipMm, windKph, tempC, conditions } = weather;

  switch (league) {
    case "EPL":
      if (precipMm > 5) adj -= 0.05;    // -5% in rain
      if (windKph > 30) adj -= 0.04;    // -4% in heavy wind
      break;

    case "AFL":
      if (precipMm > 5) adj -= 0.08;    // -8% in rain
      if (windKph > 30) adj -= 0.06;    // -6% in heavy wind
      break;

    case "NFL":
      if (precipMm > 5) adj -= 0.03;    // -3% in rain
      if (windKph > 30) adj -= 0.05;    // -5% in heavy wind
      if (tempC < 0) adj -= 0.07;       // -7% in freezing cold (snow already implies this)
      break;

    case "MLB":
      // Wind blowing out at 15+ kph is modelled as a park factor at venue seed time;
      // here we just handle precipitation dampening
      if (precipMm > 5) adj -= 0.04;
      break;
  }

  // Cap the maximum total adjustment at ±15%
  adj = Math.max(0.85, Math.min(1.15, adj));

  const adjusted = Math.round(projectedTotal * adj * 2) / 2;
  console.log(`[WEATHER-ADJ] ${league}: raw=${projectedTotal} adj=${adj.toFixed(3)} final=${adjusted} (${conditions}, ${tempC}°C, ${precipMm}mm, ${windKph}kph)`);
  return adjusted;
}
