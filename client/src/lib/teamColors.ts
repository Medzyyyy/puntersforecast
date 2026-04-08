const TEAM_COLORS: Record<string, string> = {
  // ── AFL ────────────────────────────────────────────────────────────────────
  'Adelaide Crows':             '#003087',
  'Brisbane Lions':             '#8B0034',
  'Carlton Blues':              '#002B5C',
  'Collingwood Magpies':        '__DARK_AWARE__',
  'Essendon Bombers':           '#CC0000',
  'Fremantle Dockers':          '#6B2D8B',
  'Geelong Cats':               '#001F5B',
  'Gold Coast Suns':            '#E8213A',
  'GWS Giants':                 '#F47920',
  'Hawthorn Hawks':             '#4E2003',
  'Melbourne Demons':           '#CC2031',
  'North Melbourne Kangaroos':  '#1B4BB3',
  'Port Adelaide Power':        '#008AAB',
  'Richmond Tigers':            '#FFD200',
  'St Kilda Saints':            '#ED0F05',
  'Sydney Swans':               '#E4022D',
  'West Coast Eagles':          '#003087',
  'Western Bulldogs':           '#014896',

  // ── NBA ────────────────────────────────────────────────────────────────────
  'Atlanta Hawks':              '#E03A3E',
  'Boston Celtics':             '#007A33',
  'Brooklyn Nets':              '__DARK_AWARE__',
  'Charlotte Hornets':          '#00788A',
  'Chicago Bulls':              '#CE1141',
  'Cleveland Cavaliers':        '#6F263D',
  'Dallas Mavericks':           '#00538C',
  'Denver Nuggets':             '#0E2240',
  'Detroit Pistons':            '#C8102E',
  'Golden State Warriors':      '#FFC72C',
  'Houston Rockets':            '#CE1141',
  'Indiana Pacers':             '#FDBB30',
  'LA Clippers':                '#C8102E',
  'Los Angeles Lakers':         '#FDB927',
  'Memphis Grizzlies':          '#5D76A9',
  'Miami Heat':                 '#98002E',
  'Milwaukee Bucks':            '#00471B',
  'Minnesota Timberwolves':     '#0C2340',
  'New Orleans Pelicans':       '#0C2340',
  'New York Knicks':            '#F58426',
  'Oklahoma City Thunder':      '#007AC1',
  'Orlando Magic':              '#0077C0',
  'Philadelphia 76ers':         '#006BB6',
  'Phoenix Suns':               '#1D1160',
  'Portland Trail Blazers':     '#E03A3E',
  'Sacramento Kings':           '#5A2D82',
  'San Antonio Spurs':          '__DARK_AWARE__',
  'Toronto Raptors':            '#CE1141',
  'Utah Jazz':                  '#F9A01B',
  'Washington Wizards':         '#E31837',

  // ── EPL ────────────────────────────────────────────────────────────────────
  'Arsenal':                    '#EF0107',
  'Aston Villa':                '#670E36',
  'Bournemouth':                '#DA020E',
  'Brentford':                  '#E30613',
  'Brighton':                   '#0057B8',
  'Burnley':                    '#6C1D45',
  'Chelsea':                    '#034694',
  'Crystal Palace':             '#C4122F',
  'Everton':                    '#003399',
  'Fulham':                     '__WHITE_AWARE__',
  'Liverpool':                  '#C8102E',
  'Luton Town':                 '#F78F1E',
  'Manchester City':            '#6CABDD',
  'Manchester United':          '#DA020E',
  'Newcastle United':           '__DARK_AWARE__',
  'Nottingham Forest':          '#DD0000',
  'Sheffield United':           '#EE2737',
  'Tottenham Hotspur':          '__WHITE_AWARE__',
  'West Ham United':            '#7A263A',
  'Wolverhampton Wanderers':    '#FDB913',

  // ── NFL ────────────────────────────────────────────────────────────────────
  'Arizona Cardinals':          '#97233F',
  'Atlanta Falcons':            '#A71930',
  'Baltimore Ravens':           '#241773',
  'Buffalo Bills':              '#00338D',
  'Carolina Panthers':          '#0085CA',
  'Chicago Bears':              '#0B162A',
  'Cincinnati Bengals':         '#FB4F14',
  'Cleveland Browns':           '#311D00',
  'Dallas Cowboys':             '#003594',
  'Denver Broncos':             '#FB4F14',
  'Detroit Lions':              '#0076B6',
  'Green Bay Packers':          '#203731',
  'Houston Texans':             '#03202F',
  'Indianapolis Colts':         '#002C5F',
  'Jacksonville Jaguars':       '#006778',
  'Kansas City Chiefs':         '#E31837',
  'Las Vegas Raiders':          '__DARK_AWARE__',
  'Los Angeles Chargers':       '#0080C6',
  'Los Angeles Rams':           '#003594',
  'Miami Dolphins':             '#008E97',
  'Minnesota Vikings':          '#4F2683',
  'New England Patriots':       '#002244',
  'New Orleans Saints':         '#D3BC8D',
  'New York Giants':            '#0B2265',
  'New York Jets':              '#125740',
  'Philadelphia Eagles':        '#004C54',
  'Pittsburgh Steelers':        '#FFB612',
  'San Francisco 49ers':        '#AA0000',
  'Seattle Seahawks':           '#002244',
  'Tampa Bay Buccaneers':       '#D50A0A',
  'Tennessee Titans':           '#0C2340',
  'Washington Commanders':      '#5A1414',

  // ── MLB ────────────────────────────────────────────────────────────────────
  'Arizona Diamondbacks':       '#A71930',
  'Atlanta Braves':             '#CE1141',
  'Baltimore Orioles':          '#DF4601',
  'Boston Red Sox':             '#BD3039',
  'Chicago Cubs':               '#0E3386',
  'Chicago White Sox':          '__DARK_AWARE__',
  'Cincinnati Reds':            '#C6011F',
  'Cleveland Guardians':        '#E31937',
  'Colorado Rockies':           '#333366',
  'Detroit Tigers':             '#0C2340',
  'Houston Astros':             '#EB6E1F',
  'Kansas City Royals':         '#004687',
  'Los Angeles Angels':         '#BA0021',
  'Los Angeles Dodgers':        '#005A9C',
  'Miami Marlins':              '#00A3E0',
  'Milwaukee Brewers':          '#B6922E',
  'Minnesota Twins':            '#C62033',
  'New York Mets':              '#002D72',
  'New York Yankees':           '#003087',
  'Oakland Athletics':          '#003831',
  'Philadelphia Phillies':      '#E81828',
  'Pittsburgh Pirates':         '#FDB827',
  'San Diego Padres':           '#2F241D',
  'San Francisco Giants':       '#FD5A1E',
  'Seattle Mariners':           '#0C2C56',
  'St. Louis Cardinals':        '#C41E3A',
  'Tampa Bay Rays':             '#092C5C',
  'Texas Rangers':              '#003278',
  'Toronto Blue Jays':          '#134A8E',
  'Washington Nationals':       '#AB0003',
};

const DARK_AWARE = new Set([
  'Collingwood Magpies',
  'Brooklyn Nets',
  'San Antonio Spurs',
  'Las Vegas Raiders',
  'Chicago White Sox',
  'Newcastle United',
]);

const WHITE_AWARE = new Set([
  'Fulham',
  'Tottenham Hotspur',
]);

export function getTeamColor(teamName: string, isDark: boolean): string {
  if (DARK_AWARE.has(teamName)) return isDark ? '#F1F5F9' : '#111827';
  if (WHITE_AWARE.has(teamName)) return isDark ? '#F1F5F9' : '#374151';

  const exact = TEAM_COLORS[teamName];
  if (exact && exact !== '__DARK_AWARE__' && exact !== '__WHITE_AWARE__') return exact;

  // Partial match by last word (e.g. "Lakers" → "Los Angeles Lakers")
  const lastWord = teamName.split(' ').pop()!.toLowerCase();
  const found = Object.entries(TEAM_COLORS).find(([k, v]) => {
    if (v === '__DARK_AWARE__' || v === '__WHITE_AWARE__') return false;
    return k.split(' ').pop()!.toLowerCase() === lastWord;
  });
  if (found) return found[1];

  return '#6366F1';
}

export function useTeamColors(homeTeam: string, awayTeam: string, isDark: boolean) {
  return {
    homeColor: getTeamColor(homeTeam, isDark),
    awayColor: getTeamColor(awayTeam, isDark),
  };
}
