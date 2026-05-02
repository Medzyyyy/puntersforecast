/**
 * Understat.com xG (Expected Goals) Data Service
 *
 * Fetches post-match xG, xGA, shots, and form data for EPL, La Liga, and Bundesliga teams.
 * Understat is the gold standard for free European football analytics — no API key required.
 *
 * Data includes: xG per match, xGA, actual goals, result, opponent, home/away
 */

const UNDERSTAT_BASE = 'https://understat.com';
const CURRENT_SEASON = 2024; // 2024/25 season (use starting year)

// Map from our internal team names → Understat URL slugs
// Covers EPL, La Liga, and Bundesliga teams
const TEAM_URL_MAP: Record<string, string> = {
  // ── EPL ──────────────────────────────────────────────────────────────────
  'Arsenal': 'Arsenal',
  'Aston Villa': 'Aston_Villa',
  'Bournemouth': 'Bournemouth',
  'Brentford': 'Brentford',
  'Brighton': 'Brighton',
  'Chelsea': 'Chelsea',
  'Crystal Palace': 'Crystal_Palace',
  'Everton': 'Everton',
  'Fulham': 'Fulham',
  'Ipswich': 'Ipswich',
  'Ipswich Town': 'Ipswich',
  'Leicester': 'Leicester',
  'Leicester City': 'Leicester',
  'Liverpool': 'Liverpool',
  'Man City': 'Manchester_City',
  'Manchester City': 'Manchester_City',
  'Man United': 'Manchester_United',
  'Manchester United': 'Manchester_United',
  'Manchester Utd': 'Manchester_United',
  'Newcastle': 'Newcastle_United',
  'Newcastle United': 'Newcastle_United',
  'Nottingham Forest': 'Nottingham_Forest',
  'Nottm Forest': 'Nottingham_Forest',
  'Southampton': 'Southampton',
  'Spurs': 'Tottenham',
  'Tottenham': 'Tottenham',
  'Tottenham Hotspur': 'Tottenham',
  'West Ham': 'West_Ham',
  'West Ham United': 'West_Ham',
  'Wolves': 'Wolverhampton_Wanderers',
  'Wolverhampton': 'Wolverhampton_Wanderers',
  'Wolverhampton Wanderers': 'Wolverhampton_Wanderers',
  // ── LA LIGA ──────────────────────────────────────────────────────────────
  'Real Madrid': 'Real_Madrid',
  'Barcelona': 'Barcelona',
  'FC Barcelona': 'Barcelona',
  'Atletico Madrid': 'Atletico_Madrid',
  'Atlético Madrid': 'Atletico_Madrid',
  'Atletico de Madrid': 'Atletico_Madrid',
  'Athletic Club': 'Athletic_Club',
  'Athletic Bilbao': 'Athletic_Club',
  'Real Betis': 'Real_Betis',
  'Betis': 'Real_Betis',
  'Real Sociedad': 'Real_Sociedad',
  'Villarreal': 'Villarreal',
  'Sevilla': 'Sevilla',
  'Valencia': 'Valencia',
  'Girona': 'Girona',
  'Celta Vigo': 'Celta_Vigo',
  'Celta': 'Celta_Vigo',
  'Osasuna': 'Osasuna',
  'Las Palmas': 'Las_Palmas',
  'Rayo Vallecano': 'Rayo_Vallecano',
  'Rayo': 'Rayo_Vallecano',
  'Leganes': 'Leganes',
  'Leganés': 'Leganes',
  'Alaves': 'Alaves',
  'Alavés': 'Alaves',
  'Deportivo Alaves': 'Alaves',
  'Getafe': 'Getafe',
  'Espanyol': 'Espanyol',
  'RCD Espanyol': 'Espanyol',
  'Valladolid': 'Valladolid',
  'Real Valladolid': 'Valladolid',
  'Mallorca': 'Mallorca',
  'RCD Mallorca': 'Mallorca',
  // ── BUNDESLIGA ───────────────────────────────────────────────────────────
  'Bayern Munich': 'Bayern_Munich',
  'FC Bayern': 'Bayern_Munich',
  'FC Bayern Munich': 'Bayern_Munich',
  'Borussia Dortmund': 'Borussia_Dortmund',
  'Dortmund': 'Borussia_Dortmund',
  'BVB': 'Borussia_Dortmund',
  'RB Leipzig': 'RasenBallsport_Leipzig',
  'Leipzig': 'RasenBallsport_Leipzig',
  'Bayer Leverkusen': 'Bayer_Leverkusen',
  'Leverkusen': 'Bayer_Leverkusen',
  'Eintracht Frankfurt': 'Eintracht_Frankfurt',
  'Frankfurt': 'Eintracht_Frankfurt',
  'Borussia Monchengladbach': 'Borussia_Moenchengladbach',
  "Borussia M'gladbach": 'Borussia_Moenchengladbach',
  'Borussia Mönchengladbach': 'Borussia_Moenchengladbach',
  "M'gladbach": 'Borussia_Moenchengladbach',
  'SC Freiburg': 'Freiburg',
  'Freiburg': 'Freiburg',
  'Wolfsburg': 'Wolfsburg',
  'VfL Wolfsburg': 'Wolfsburg',
  'Mainz': 'Mainz_05',
  'Mainz 05': 'Mainz_05',
  'FSV Mainz 05': 'Mainz_05',
  'Union Berlin': 'Union_Berlin',
  '1. FC Union Berlin': 'Union_Berlin',
  'Hoffenheim': 'Hoffenheim',
  'TSG Hoffenheim': 'Hoffenheim',
  'Werder Bremen': 'Werder_Bremen',
  'Bremen': 'Werder_Bremen',
  'Heidenheim': 'Heidenheim',
  '1. FC Heidenheim': 'Heidenheim',
  'Augsburg': 'Augsburg',
  'FC Augsburg': 'Augsburg',
  'Stuttgart': 'Stuttgart',
  'VfB Stuttgart': 'Stuttgart',
  'Bochum': 'Bochum',
  'VfL Bochum': 'Bochum',
  'St. Pauli': 'St._Pauli',
  'FC St. Pauli': 'St._Pauli',
  'Holstein Kiel': 'Holstein_Kiel',
  'Kiel': 'Holstein_Kiel',
  // ── LIGUE 1 (France) — UCL participants ─────────────────────────────────
  'PSG': 'Paris_Saint_Germain',
  'Paris Saint-Germain': 'Paris_Saint_Germain',
  'Paris SG': 'Paris_Saint_Germain',
  'Paris Saint Germain': 'Paris_Saint_Germain',
  'Monaco': 'Monaco',
  'AS Monaco': 'Monaco',
  'Lille': 'Lille',
  'LOSC Lille': 'Lille',
  'Lyon': 'Lyon',
  'Olympique Lyonnais': 'Lyon',
  'Brest': 'Brest',
  'Stade Brestois': 'Brest',
  'Marseille': 'Marseille',
  'Olympique Marseille': 'Marseille',
  'Lens': 'Lens',
  'RC Lens': 'Lens',
  'Nice': 'Nice',
  'OGC Nice': 'Nice',
  'Rennes': 'Rennes',
  'Stade Rennais': 'Rennes',
  'Nantes': 'Nantes',
  'FC Nantes': 'Nantes',
  'Strasbourg': 'Strasbourg',
  'RC Strasbourg': 'Strasbourg',
  'Toulouse': 'Toulouse',
  'FC Toulouse': 'Toulouse',
  'Reims': 'Reims',
  'Stade de Reims': 'Reims',
  'Montpellier': 'Montpellier',
  // ── SERIE A (Italy) — UCL participants ───────────────────────────────────
  'Inter Milan': 'Internazionale',
  'Internazionale': 'Internazionale',
  'Inter': 'Internazionale',
  'FC Internazionale': 'Internazionale',
  'AC Milan': 'AC_Milan',
  'Milan': 'AC_Milan',
  'Juventus': 'Juventus',
  'Juve': 'Juventus',
  'Atalanta': 'Atalanta',
  'Atalanta BC': 'Atalanta',
  'Lazio': 'Lazio',
  'SS Lazio': 'Lazio',
  'Roma': 'Roma',
  'AS Roma': 'Roma',
  'Fiorentina': 'Fiorentina',
  'ACF Fiorentina': 'Fiorentina',
  'Bologna': 'Bologna',
  'Bologna FC': 'Bologna',
  'Napoli': 'Napoli',
  'SSC Napoli': 'Napoli',
  'Torino': 'Torino',
  'FC Torino': 'Torino',
  'Udinese': 'Udinese',
  'Genoa': 'Genoa',
  'Sassuolo': 'Sassuolo',
  'Empoli': 'Empoli',
  'Lecce': 'Lecce',
  'US Lecce': 'Lecce',
  'Verona': 'Verona',
  'Hellas Verona': 'Verona',
  'Cagliari': 'Cagliari',
  'Frosinone': 'Frosinone',
  'Monza': 'Monza',
  'AC Monza': 'Monza',
  'Como': 'Como',
  'Parma': 'Parma',
  'Venezia': 'Venezia',
};

export interface EPLXGMatch {
  date: string;
  opponent: string;
  homeAway: 'h' | 'a';
  xG: number;        // team's expected goals
  xGA: number;       // opponent's expected goals (expected goals against)
  goals: number;     // actual goals scored
  goalsAgainst: number; // actual goals conceded
  result: 'W' | 'D' | 'L';
  competition?: string; // 'UCL', 'EPL', 'LA_LIGA', 'BUNDESLIGA', 'LIGUE_1', etc.
}

export interface EPLTeamXGForm {
  teamName: string;
  matches: EPLXGMatch[];
  avgXG: number;
  avgXGA: number;
  avgGoals: number;
  avgGoalsAgainst: number;
  xGOverPerformance: number; // avgGoals - avgXG (positive = overperforming)
  xGAUnderPerformance: number; // avgGoalsAgainst - avgXGA (positive = leaking more than expected)
  // Home/Away xG splits (computed from all completed matches)
  homeAvgXG?: number;
  homeAvgXGA?: number;
  homeMatches?: number;
  awayAvgXG?: number;
  awayAvgXGA?: number;
  awayMatches?: number;
  // PPDA: Passes Per Defensive Action (pressing intensity)
  // Lower = higher press intensity (≤10 = high press, ≥14 = low block)
  ppda?: number;
  ppda_allowed?: number; // opponent's PPDA against this team
}

// 6-hour in-memory cache to avoid hammering Understat
const xgCache = new Map<string, { data: EPLTeamXGForm; fetchedAt: number }>();
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * Parse Understat's embedded JSON from HTML
 * Understat embeds data as: var {varName} = JSON.parse('...')
 * where the inner string uses \xHH hex escaping
 */
function parseUnderstatVar(html: string, varName: string): any {
  const regex = new RegExp(`var ${varName}\\s*=\\s*JSON\\.parse\\('(.*?)'\\)`, 's');
  const match = html.match(regex);
  if (!match) return null;

  try {
    // Decode \xHH hex escape sequences
    const decoded = match[1].replace(/\\x([0-9A-Fa-f]{2})/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    );
    return JSON.parse(decoded);
  } catch {
    return null;
  }
}

/**
 * Fetch xG form data for an EPL team from Understat
 * Returns last `limit` completed matches with xG stats
 */
export async function getTeamXGForm(
  teamName: string,
  limit: number = 6
): Promise<EPLTeamXGForm | null> {
  // Check cache
  const cached = xgCache.get(teamName);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return { ...cached.data, matches: cached.data.matches.slice(0, limit) };
  }

  const urlSlug = TEAM_URL_MAP[teamName];
  if (!urlSlug) {
    console.warn(`[UNDERSTAT] No URL mapping for team: "${teamName}"`);
    return null;
  }

  try {
    const url = `${UNDERSTAT_BASE}/team/${urlSlug}/${CURRENT_SEASON}`;
    console.log(`[UNDERSTAT] Fetching xG form for ${teamName}: ${url}`);

    const resp = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(10000),
    });

    if (!resp.ok) {
      console.error(`[UNDERSTAT] HTTP ${resp.status} for ${teamName}`);
      return null;
    }

    const html = await resp.text();
    const datesData = parseUnderstatVar(html, 'datesData');
    const teamsData = parseUnderstatVar(html, 'teamsData');

    if (!datesData || !Array.isArray(datesData)) {
      console.error(`[UNDERSTAT] Could not parse datesData for ${teamName}`);
      return null;
    }

    // Filter to completed matches only, sorted newest first
    const completed = datesData
      .filter((m: any) => m.isResult === true)
      .sort((a: any, b: any) =>
        new Date(b.datetime).getTime() - new Date(a.datetime).getTime()
      );

    const matches: EPLXGMatch[] = completed.map((m: any) => {
      const isHome = m.side === 'h';
      const xG = parseFloat(isHome ? m.xG.h : m.xG.a) || 0;
      const xGA = parseFloat(isHome ? m.xG.a : m.xG.h) || 0;
      const goals = parseInt(isHome ? m.goals.h : m.goals.a) || 0;
      const goalsAgainst = parseInt(isHome ? m.goals.a : m.goals.h) || 0;
      const opponent = isHome ? (m.a?.title || 'Unknown') : (m.h?.title || 'Unknown');

      const result: 'W' | 'D' | 'L' =
        goals > goalsAgainst ? 'W' : goals < goalsAgainst ? 'L' : 'D';

      return {
        date: m.datetime?.split(' ')[0] || '',
        opponent,
        homeAway: m.side,
        xG,
        xGA,
        goals,
        goalsAgainst,
        result,
      };
    });

    // Calculate rolling averages over last 6 matches
    const recent = matches.slice(0, 6);
    const n = recent.length || 1;
    const avgXG = recent.reduce((s, m) => s + m.xG, 0) / n;
    const avgXGA = recent.reduce((s, m) => s + m.xGA, 0) / n;
    const avgGoals = recent.reduce((s, m) => s + m.goals, 0) / n;
    const avgGoalsAgainst = recent.reduce((s, m) => s + m.goalsAgainst, 0) / n;

    // Compute home/away xG splits across all completed matches
    const homeMatches = matches.filter(m => m.homeAway === 'h');
    const awayMatches = matches.filter(m => m.homeAway === 'a');
    const homeAvgXG = homeMatches.length > 0
      ? homeMatches.reduce((s, m) => s + m.xG, 0) / homeMatches.length : undefined;
    const homeAvgXGA = homeMatches.length > 0
      ? homeMatches.reduce((s, m) => s + m.xGA, 0) / homeMatches.length : undefined;
    const awayAvgXG = awayMatches.length > 0
      ? awayMatches.reduce((s, m) => s + m.xG, 0) / awayMatches.length : undefined;
    const awayAvgXGA = awayMatches.length > 0
      ? awayMatches.reduce((s, m) => s + m.xGA, 0) / awayMatches.length : undefined;

    // Extract PPDA from teamsData JSON (pressing intensity metric)
    // teamsData is a league-wide object keyed by team slug names (e.g. "Manchester_City", "Arsenal").
    // Each entry has: { id, title, ppda: { att, def }, ppda_allowed: { att, def }, ... }
    // CRITICAL: must match against this team's urlSlug/teamName — never just pick the first valid entry.
    let ppda: number | undefined;
    let ppda_allowed: number | undefined;
    if (teamsData && typeof teamsData === 'object') {
      // Build candidate lookup keys for this team
      const slugLower = urlSlug.toLowerCase();
      const nameLower = teamName.toLowerCase();

      let teamEntry: any = null;

      // 1. Direct key match on urlSlug (case-insensitive) — most reliable
      for (const [key, entry] of Object.entries(teamsData as Record<string, any>)) {
        if (key.toLowerCase() === slugLower) {
          teamEntry = entry;
          break;
        }
      }

      // 2. Fallback: match by entry.title against teamName
      if (!teamEntry) {
        for (const entry of Object.values(teamsData as Record<string, any>)) {
          if (entry && typeof entry.title === 'string' &&
              entry.title.toLowerCase() === nameLower) {
            teamEntry = entry;
            break;
          }
        }
      }

      // 3. Partial-name fallback: slug contains teamName fragment
      if (!teamEntry) {
        for (const [key, entry] of Object.entries(teamsData as Record<string, any>)) {
          if (key.toLowerCase().includes(slugLower) || slugLower.includes(key.toLowerCase())) {
            teamEntry = entry;
            break;
          }
        }
      }

      if (teamEntry && teamEntry.ppda && teamEntry.ppda.att && teamEntry.ppda.def) {
        const ppdaVal = teamEntry.ppda.att / teamEntry.ppda.def;
        const ppdaAllowedVal = teamEntry.ppda_allowed
          ? teamEntry.ppda_allowed.att / teamEntry.ppda_allowed.def
          : undefined;
        if (ppdaVal >= 5 && ppdaVal <= 25) {
          ppda = Math.round(ppdaVal * 10) / 10;
          if (ppdaAllowedVal && ppdaAllowedVal >= 5 && ppdaAllowedVal <= 25) {
            ppda_allowed = Math.round(ppdaAllowedVal * 10) / 10;
          }
        }
      }
    }

    const form: EPLTeamXGForm = {
      teamName,
      matches,
      avgXG,
      avgXGA,
      avgGoals,
      avgGoalsAgainst,
      xGOverPerformance: avgGoals - avgXG,
      xGAUnderPerformance: avgGoalsAgainst - avgXGA,
      homeAvgXG,
      homeAvgXGA,
      homeMatches: homeMatches.length > 0 ? homeMatches.length : undefined,
      awayAvgXG,
      awayAvgXGA,
      awayMatches: awayMatches.length > 0 ? awayMatches.length : undefined,
      ppda,
      ppda_allowed,
    };

    xgCache.set(teamName, { data: form, fetchedAt: Date.now() });
    console.log(`[UNDERSTAT] ${teamName}: avg xG ${avgXG.toFixed(2)}, avg xGA ${avgXGA.toFixed(2)} (${matches.length} matches), home=${homeMatches.length}, away=${awayMatches.length}, PPDA=${ppda?.toFixed(1) ?? 'N/A'}`);

    return { ...form, matches: form.matches.slice(0, limit) };
  } catch (error) {
    console.error(`[UNDERSTAT] Error fetching xG for ${teamName}:`, error);
    return null;
  }
}

/**
 * Fetch xG form for both teams in a match (parallel)
 */
export async function getMatchXGForms(
  homeTeamName: string,
  awayTeamName: string,
  limit: number = 5
): Promise<{ home: EPLTeamXGForm | null; away: EPLTeamXGForm | null }> {
  const [home, away] = await Promise.all([
    getTeamXGForm(homeTeamName, limit),
    getTeamXGForm(awayTeamName, limit),
  ]);
  return { home, away };
}

/**
 * Format xG form data into a prediction prompt section
 * This is the primary output fed into the EPL AI prompt
 */
export function formatXGFormForPrompt(
  homeForm: EPLTeamXGForm | null,
  awayForm: EPLTeamXGForm | null,
  homeTeamName: string,
  awayTeamName: string
): string {
  if (!homeForm && !awayForm) return '';

  const formatMatchRow = (m: EPLXGMatch): string => {
    const venue = m.homeAway === 'h' ? 'vs' : '@';
    const compTag = m.competition ? ` [${m.competition}]` : '';
    return `  ${m.result} ${venue} ${m.opponent}${compTag}: xG ${m.xG.toFixed(2)} | xGA ${m.xGA.toFixed(2)} | Score ${m.goals}-${m.goalsAgainst}`;
  };

  const getRegression = (over: number): string => {
    if (over > 0.3) return 'OVERPERFORMING goals vs xG – NEGATIVE regression likely';
    if (over < -0.3) return 'UNDERPERFORMING goals vs xG – POSITIVE regression expected';
    return 'Performing in line with xG';
  };

  const getDefRegression = (under: number): string => {
    if (under > 0.3) return 'Conceding MORE than xGA – defense may stabilise';
    if (under < -0.3) return 'Conceding LESS than xGA – defensive luck may run out';
    return 'Defending in line with xGA';
  };

  let section = `
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⚽ xG (EXPECTED GOALS) FORM — Last 5 Matches [UNDERSTAT DATA]
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
xG = quality-adjusted chance creation. The GOLD STANDARD football metric.
Key insight: Teams regress toward their xG averages over time.
High xG + low goals = UNLUCKY (expect goals soon) | Low xGA + high goals conceded = LUCKY (expect improvement)
`;

  if (homeForm && homeForm.matches.length > 0) {
    const homeHomeSplit = (homeForm.homeAvgXG !== undefined && homeForm.homeMatches && homeForm.homeMatches >= 5)
      ? `  Home splits (${homeForm.homeMatches} home games): xG ${homeForm.homeAvgXG!.toFixed(2)} | xGA ${homeForm.homeAvgXGA!.toFixed(2)}\n`
      : '';
    const homeAwaySplit = (homeForm.awayAvgXG !== undefined && homeForm.awayMatches && homeForm.awayMatches >= 5)
      ? `  Away splits (${homeForm.awayMatches} away games): xG ${homeForm.awayAvgXG!.toFixed(2)} | xGA ${homeForm.awayAvgXGA!.toFixed(2)}\n`
      : '';
    const homePPDA = homeForm.ppda !== undefined
      ? `  Pressing intensity (PPDA): ${homeForm.ppda.toFixed(1)} ${homeForm.ppda <= 10 ? '← HIGH PRESS' : homeForm.ppda >= 14 ? '← LOW BLOCK / DEEP DEFENCE' : '← MID INTENSITY'}\n`
      : '';
    section += `
${homeTeamName} (HOME) — xG Form:
${homeForm.matches.slice(0, 5).map(formatMatchRow).join('\n')}
  Avg xG: ${homeForm.avgXG.toFixed(2)}/game | Avg xGA: ${homeForm.avgXGA.toFixed(2)}/game
  Actual: ${homeForm.avgGoals.toFixed(2)} scored / ${homeForm.avgGoalsAgainst.toFixed(2)} conceded
  Attack: ${getRegression(homeForm.xGOverPerformance)}
  Defence: ${getDefRegression(homeForm.xGAUnderPerformance)}
${homeHomeSplit}${homeAwaySplit}${homePPDA}`;
  }

  if (awayForm && awayForm.matches.length > 0) {
    const awayHomeSplit = (awayForm.homeAvgXG !== undefined && awayForm.homeMatches && awayForm.homeMatches >= 5)
      ? `  Home splits (${awayForm.homeMatches} home games): xG ${awayForm.homeAvgXG!.toFixed(2)} | xGA ${awayForm.homeAvgXGA!.toFixed(2)}\n`
      : '';
    const awayAwaySplit = (awayForm.awayAvgXG !== undefined && awayForm.awayMatches && awayForm.awayMatches >= 5)
      ? `  Away splits (${awayForm.awayMatches} away games): xG ${awayForm.awayAvgXG!.toFixed(2)} | xGA ${awayForm.awayAvgXGA!.toFixed(2)}\n`
      : '';
    const awayPPDA = awayForm.ppda !== undefined
      ? `  Pressing intensity (PPDA): ${awayForm.ppda.toFixed(1)} ${awayForm.ppda <= 10 ? '← HIGH PRESS' : awayForm.ppda >= 14 ? '← LOW BLOCK / DEEP DEFENCE' : '← MID INTENSITY'}\n`
      : '';
    section += `
${awayTeamName} (AWAY) — xG Form:
${awayForm.matches.slice(0, 5).map(formatMatchRow).join('\n')}
  Avg xG: ${awayForm.avgXG.toFixed(2)}/game | Avg xGA: ${awayForm.avgXGA.toFixed(2)}/game
  Actual: ${awayForm.avgGoals.toFixed(2)} scored / ${awayForm.avgGoalsAgainst.toFixed(2)} conceded
  Attack: ${getRegression(awayForm.xGOverPerformance)}
  Defence: ${getDefRegression(awayForm.xGAUnderPerformance)}
${awayHomeSplit}${awayAwaySplit}${awayPPDA}`;
  }

  // Add xG head-to-head comparison
  if (homeForm && awayForm) {
    const xgEdge = homeForm.avgXG - awayForm.avgXGA;
    const awayXgEdge = awayForm.avgXG - homeForm.avgXGA;
    section += `
xG MATCHUP EDGE:
  ${homeTeamName} attacking xG (${homeForm.avgXG.toFixed(2)}) vs ${awayTeamName} defensive xGA (${awayForm.avgXGA.toFixed(2)}) → Net edge: ${xgEdge >= 0 ? '+' : ''}${xgEdge.toFixed(2)} ${xgEdge > 0.2 ? `(${homeTeamName} ATTACKING EDGE)` : xgEdge < -0.2 ? `(${awayTeamName} DEFENSIVE EDGE)` : '(EVEN)'}
  ${awayTeamName} attacking xG (${awayForm.avgXG.toFixed(2)}) vs ${homeTeamName} defensive xGA (${homeForm.avgXGA.toFixed(2)}) → Net edge: ${awayXgEdge >= 0 ? '+' : ''}${awayXgEdge.toFixed(2)} ${awayXgEdge > 0.2 ? `(${awayTeamName} ATTACKING EDGE)` : awayXgEdge < -0.2 ? `(${homeTeamName} DEFENSIVE EDGE)` : '(EVEN)'}
`;
  }

  section += `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`;
  return section;
}

/**
 * Invalidate cache for a team (call after match completion)
 */
export function invalidateTeamXGCache(teamName: string): void {
  xgCache.delete(teamName);
}

/**
 * Get all cached team names (for admin monitoring)
 */
export function getXGCacheStatus(): Array<{ teamName: string; age: string; matches: number }> {
  const now = Date.now();
  return Array.from(xgCache.entries()).map(([name, entry]) => ({
    teamName: name,
    age: `${Math.round((now - entry.fetchedAt) / 60000)}m ago`,
    matches: entry.data.matches.length,
  }));
}
