import React from 'react';

const BOOT_LOG = `[OK] connecting to oracle.puntersforecast.io ......... 0.04s
[OK] loading model weights v2.41 ................... 0.12s
[OK] pulled 6 markets across 3 books ............... 0.08s
[OK] calibrated against last 10000 samples ......... 0.31s
[OK] track record loaded: 23-17 season (+12.4u) .... 0.02s
[READY] 6 plays available. session opens 14:32 AEST.`;

const TICKER = `MARKET TICKER
────────────────────────
CLE +5.5 → +4.5
ARS +0.5 stable
STORM +7.5 → +6.5
LAL/DEN U225.5 → U224.5
MCY/TOT BTTS -135 → -130
BRI/SYD U42.5 → U41.5
────────────────────────
SYSTEM STATUS
CPU: 42% | RAM: 18%
NET: 12ms | DB: SYNCED
────────────────────────
SYNDICATE
1,247 MEMBERS ONLINE
> ORACLE-04: RIDING CLE
> NIGHTOWL-22: FADING
> KOALA-09: RIDING ARS
> FADE-KING: FADING LAL
> RAINMAN-77: RIDING MCY`;

interface Play {
  id: string;
  sport: string;
  match: string;
  time: string;
  pick: string;
  odds: string;
  confidence: number;
  edge: string;
  tier: 'PREMIUM' | 'FREE';
  reasoning: string[];
}

const PLAYS: Play[] = [
  {
    id: '01',
    sport: 'NBA',
    match: 'CLE @ BOS',
    time: '19:30 ET',
    pick: 'CAVS +4.5',
    odds: '-110 (DraftKings)',
    confidence: 73,
    edge: '+6.2%',
    tier: 'PREMIUM',
    reasoning: [
      'Mitchell back to full minutes after a two-game rest and the market is',
      'still pricing in his absence. Cleveland\'s defense ranks 3rd vs Boston\'s',
      'offensive sets over the last 10 games, and Boston is on the second night',
      'of a back-to-back after a 38-minute Tatum shift. The number opened',
      'CAVS +5.5 and steamed to +4.5 on sharp money — there\'s still juice',
      'on the +4.5 before this gets to +3.5 by tip.'
    ]
  },
  {
    id: '02',
    sport: 'NBA',
    match: 'LAL vs DEN',
    time: '22:00 ET',
    pick: 'UNDER 224.5',
    odds: '-108',
    confidence: 61,
    edge: '+3.4%',
    tier: 'FREE',
    reasoning: [
      'Both teams in bottom 8 for pace this month; Lakers on a back-to-back.'
    ]
  },
  {
    id: '03',
    sport: 'EPL',
    match: 'LIV vs ARS',
    time: '12:30 ET',
    pick: 'Arsenal +0.5 (AH)',
    odds: '+112',
    confidence: 68,
    edge: '+5.1%',
    tier: 'PREMIUM',
    reasoning: [
      'Arteta\'s xG model edge in away London derbies + Salah carrying a knock.'
    ]
  },
  {
    id: '04',
    sport: 'EPL',
    match: 'MCI vs TOT',
    time: '10:00 ET',
    pick: 'BTTS — YES',
    odds: '-130',
    confidence: 56,
    edge: '+2.1%',
    tier: 'FREE',
    reasoning: [
      'Spurs\' high line vs Haaland; City\'s defensive injuries.'
    ]
  },
  {
    id: '05',
    sport: 'NRL',
    match: 'PEN vs MEL',
    time: '19:50 AEST',
    pick: 'STORM +6.5',
    odds: '-105',
    confidence: 64,
    edge: '+4.0%',
    tier: 'PREMIUM',
    reasoning: [
      'Penrith resting Cleary\'s minutes; Storm forward pack rested.'
    ]
  },
  {
    id: '06',
    sport: 'NRL',
    match: 'BRI vs SYD',
    time: '17:30 AEST',
    pick: 'UNDER 41.5',
    odds: '+100',
    confidence: 59,
    edge: '+2.9%',
    tier: 'FREE',
    reasoning: [
      'Forecast rain in Brisbane; both defenses top-6 in points conceded.'
    ]
  }
];

const pad = (str: string, len: number) => {
  if (str.length >= len) return str.substring(0, len);
  return str + ' '.repeat(len - str.length);
};

const renderBar = (pct: number) => {
  const filled = Math.round((pct / 100) * 16);
  const empty = 16 - filled;
  return '█'.repeat(filled) + '░'.repeat(empty);
};

const renderPlay = (play: Play) => {
  const innerWidth = 73;
  const headerText = `─ ${play.sport} · ${play.match} · ${play.time} `;
  const topBorder = `╭${headerText}${pad('', innerWidth - headerText.length).replace(/ /g, '─')}╮`;
  const bottomBorder = `╰${pad('', innerWidth).replace(/ /g, '─')}╯`;
  const emptyLine = `│ ${pad('', innerWidth - 2)} │`;

  const lines = [];
  lines.push(topBorder);
  lines.push(`│ ${pad(`PICK ........... ${play.pick}`, innerWidth - 2)} │`);
  lines.push(`│ ${pad(`ODDS ........... ${play.odds}`, innerWidth - 2)} │`);
  
  // Color code confidence bar based on level
  const confBar = renderBar(play.confidence);
  lines.push(`│ ${pad(`CONFIDENCE ..... ${play.confidence}%   ${confBar}`, innerWidth - 2)} │`);
  lines.push(`│ ${pad(`EDGE (EV) ...... ${play.edge}`, innerWidth - 2)} │`);
  
  if (play.tier === 'PREMIUM') {
    lines.push(`│ ${pad(`TIER ........... [ PREMIUM — UNLOCK ]`, innerWidth - 2)} │`);
    lines.push(emptyLine);
    
    // Partially mask reasoning
    const visibleLines = play.reasoning.slice(0, 1);
    visibleLines.forEach(l => lines.push(`│ ${pad(l, innerWidth - 2)} │`));
    lines.push(`│ ${pad('█████████████████████████████████████████ [LOCKED]', innerWidth - 2)} │`);
  } else {
    lines.push(`│ ${pad(`TIER ........... [ FREE ]`, innerWidth - 2)} │`);
    lines.push(emptyLine);
    
    play.reasoning.forEach(l => {
      lines.push(`│ ${pad(l, innerWidth - 2)} │`);
    });
  }

  lines.push(emptyLine);
  lines.push(`│ ${pad('[ AGREE ]  [ FADE ]  [ DETAIL > ]', innerWidth - 2)} │`);
  lines.push(bottomBorder);

  return lines.join('\n');
};

export function Terminal() {
  return (
    <div className="min-h-screen bg-black text-[#4ade80] font-['JetBrains_Mono'] p-4 md:p-8 relative overflow-hidden flex flex-col text-sm leading-tight">
      {/* Scanline overlay */}
      <div className="pointer-events-none fixed inset-0 z-50 opacity-[0.03] bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.25)_50%),linear-gradient(90deg,rgba(255,0,0,0.06),rgba(0,255,0,0.02),rgba(0,0,255,0.06))] bg-[length:100%_4px,3px_100%] shadow-[inset_0_0_100px_rgba(0,0,0,0.9)]" />

      {/* CRT Vignette */}
      <div className="pointer-events-none fixed inset-0 z-40 bg-[radial-gradient(circle_at_center,transparent_50%,rgba(0,0,0,0.4)_100%)]" />

      <header className="mb-6 opacity-80 border-b border-[#4ade80]/30 pb-2">
        <div>USER: ORACLE-04  ·  SESSION: #247  ·  MODEL: v2.41  ·  14:32 AEST</div>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row gap-8 pb-16 z-10">
        
        {/* Main Content */}
        <div className="flex-1 flex flex-col gap-6">
          <pre className="text-[#22c55e] opacity-70 whitespace-pre-wrap font-inherit">
            {BOOT_LOG}
          </pre>

          <div className="flex flex-col gap-4 mt-4">
            {PLAYS.map((play, i) => {
              // Extract parts for syntax highlighting
              const raw = renderPlay(play);
              // We could just render raw, but let's make it look cooler with mixed colors
              return (
                <div key={play.id} className="relative group">
                  <pre className="font-inherit text-[#4ade80] hover:text-[#86efac] transition-colors cursor-default whitespace-pre-wrap">
                    {/* We'll use a simple regex hack to colorize certain parts if we want, but plain green is more authentic to a dumb terminal */}
                    {raw.split('\n').map((line, idx) => {
                      let colorClass = "text-[#4ade80]";
                      if (line.includes('PREMIUM — UNLOCK')) colorClass = "text-[#f59e0b]";
                      if (line.includes('CAVS +4.5') || line.includes('EDGE (EV) ...... +')) colorClass = "text-white/90";
                      if (line.includes('[LOCKED]')) colorClass = "text-[#f59e0b] opacity-80";
                      if (line.includes('FREE')) colorClass = "text-emerald-300";
                      
                      // Dim borders
                      if (line.startsWith('╭') || line.startsWith('╰') || line.startsWith('│')) {
                        const content = line.substring(2, line.length - 2);
                        return (
                          <div key={idx}>
                            <span className="text-[#22c55e]/50">{line.substring(0, 2)}</span>
                            <span className={colorClass}>{content}</span>
                            <span className="text-[#22c55e]/50">{line.substring(line.length - 2)}</span>
                          </div>
                        );
                      }

                      return <div key={idx} className={colorClass}>{line}</div>;
                    })}
                  </pre>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Rail */}
        <aside className="w-full lg:w-72 shrink-0 hidden md:block">
          <pre className="text-[#22c55e]/80 font-inherit whitespace-pre-wrap border border-[#22c55e]/30 p-4">
            {TICKER}
          </pre>
          
          <div className="mt-8 border border-[#22c55e]/30 p-4 text-[#22c55e]/80">
            <div className="mb-2">LAST 24H LOG</div>
            <div className="text-red-400">[-] NYK -3 (LOST BY 4)</div>
            <div className="text-emerald-400">[+] NEW/BHA O2.5 (WON)</div>
            <div className="text-red-400">[-] NQL -4.5 (LOST)</div>
          </div>
        </aside>

      </div>

      {/* Sticky Footer Bar */}
      <footer className="fixed bottom-0 left-0 right-0 bg-[#0a0a0a] border-t border-[#4ade80]/40 p-2 text-xs md:text-sm z-50 text-[#22c55e] flex items-center justify-between px-4 md:px-8 shadow-[0_-4px_20px_rgba(0,0,0,0.8)]">
        <div className="flex gap-4">
          <span>MODEL: v2.41</span>
          <span className="hidden sm:inline">LAST CALIBRATED: 2h ago</span>
          <span>TODAY: 6 PLAYS</span>
          <span className="text-emerald-400">STREAK: 4-2</span>
          <span className="text-emerald-400">ROI: +14.3%</span>
        </div>
        <div className="flex gap-4 opacity-80">
          <span className="cursor-pointer hover:text-white transition-colors">[F1] HELP</span>
          <span className="cursor-pointer hover:text-white transition-colors">[F2] PLAYS</span>
          <span className="cursor-pointer hover:text-white transition-colors">[F3] LEDGER</span>
          <span className="cursor-pointer hover:text-white transition-colors text-red-400">[Q] QUIT</span>
        </div>
      </footer>
    </div>
  );
}
