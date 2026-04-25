import React from "react";
import { Lock, TrendingUp, Users, ChevronRight, AlertTriangle, ShieldAlert } from "lucide-react";

export function Syndicate() {
  const plays = [
    {
      id: "p1",
      league: "NBA",
      matchup: "Cleveland Cavaliers @ Boston Celtics",
      time: "19:30 ET",
      pick: "CAVS +4.5",
      odds: "-110",
      confidence: 73,
      edge: "+6.2%",
      tier: "PREMIUM",
      reasoning: "Mitchell is back to full minutes after a two-game rest and the market is still pricing in his absence. Cleveland's defense ranks 3rd vs Boston's offensive sets over the last 10 games, and Boston is on the second night of a back-to-back after a 38-minute Tatum shift. The number opened CAVS +5.5 and steamed to +4.5 on sharp money — there's still juice on the +4.5 before this gets to +3.5 by tip.",
      consensus: { riding: 71, fading: 29, total: 882 }
    },
    {
      id: "p2",
      league: "NBA",
      matchup: "LA Lakers vs Denver Nuggets",
      time: "22:00 ET",
      pick: "UNDER 224.5",
      odds: "-108",
      confidence: 61,
      edge: "+3.4%",
      tier: "FREE",
      reasoning: "Both teams in bottom 8 for pace this month; Lakers on a back-to-back.",
      consensus: { riding: 54, fading: 46, total: 673 }
    },
    {
      id: "p3",
      league: "EPL",
      matchup: "Liverpool vs Arsenal",
      time: "12:30 ET",
      pick: "Arsenal +0.5",
      odds: "+112",
      confidence: 68,
      edge: "+5.1%",
      tier: "PREMIUM",
      reasoning: "Arteta's xG model edge in away London derbies + Salah carrying a knock.",
      consensus: { riding: 62, fading: 38, total: 771 }
    },
    {
      id: "p4",
      league: "EPL",
      matchup: "Manchester City vs Tottenham",
      time: "10:00 ET",
      pick: "Both Teams To Score — YES",
      odds: "-130",
      confidence: 56,
      edge: "+2.1%",
      tier: "FREE",
      reasoning: "Spurs' high line vs Haaland; City's defensive injuries.",
      consensus: { riding: 48, fading: 52, total: 598 }
    },
    {
      id: "p5",
      league: "NRL",
      matchup: "Penrith Panthers vs Melbourne Storm",
      time: "19:50 AEST",
      pick: "Storm +6.5",
      odds: "-105",
      confidence: 64,
      edge: "+4.0%",
      tier: "PREMIUM",
      reasoning: "Penrith resting Cleary's minutes; Storm forward pack rested.",
      consensus: { riding: 66, fading: 34, total: 820 }
    },
    {
      id: "p6",
      league: "NRL",
      matchup: "Brisbane Broncos vs Sydney Roosters",
      time: "17:30 AEST",
      pick: "UNDER 41.5",
      odds: "+100",
      confidence: 59,
      edge: "+2.9%",
      tier: "FREE",
      reasoning: "Forecast rain in Brisbane; both defenses top-6 in points conceded.",
      consensus: { riding: 51, fading: 49, total: 633 }
    }
  ];

  const stream = [
    { callsign: "ORACLE-04", action: "rode", pick: "CAVS +4.5", time: "2m ago" },
    { callsign: "NIGHTOWL-22", action: "faded", pick: "LAKERS UNDER", time: "7m ago" },
    { callsign: "KOALA-09", action: "rode", pick: "STORM +6.5", time: "14m ago" },
    { callsign: "FADE-KING", action: "faded", pick: "CAVS +4.5", time: "18m ago" },
    { callsign: "RAINMAN-77", action: "rode", pick: "ARSENAL +0.5", time: "22m ago" },
    { callsign: "BLUE-CHIP", action: "rode", pick: "CITY BTTS", time: "25m ago" },
    { callsign: "GUTSY-13", action: "faded", pick: "BRONCOS UNDER", time: "31m ago" },
    { callsign: "SHARP-ONE", action: "rode", pick: "CAVS +4.5", time: "36m ago" },
    { callsign: "ORACLE-04", action: "rode", pick: "STORM +6.5", time: "42m ago" },
    { callsign: "NIGHTOWL-22", action: "rode", pick: "ARSENAL +0.5", time: "45m ago" },
    { callsign: "KOALA-09", action: "rode", pick: "LAKERS UNDER", time: "52m ago" },
    { callsign: "BLUE-CHIP", action: "faded", pick: "STORM +6.5", time: "58m ago" }
  ];

  const leaderboard = [
    { rank: 1, callsign: "RAINMAN-77", alignment: "82%", units: "+14.2u", next: "CAVS +4.5" },
    { rank: 2, callsign: "BLUE-CHIP", alignment: "78%", units: "+11.5u", next: "ARSENAL +0.5" },
    { rank: 3, callsign: "ORACLE-04", alignment: "74%", units: "+9.8u", next: "CAVS +4.5", isMe: true },
    { rank: 4, callsign: "SHARP-ONE", alignment: "71%", units: "+8.4u", next: "STORM +6.5" },
    { rank: 5, callsign: "GUTSY-13", alignment: "68%", units: "+6.1u", next: "BRONCOS UNDER" },
    { rank: 6, callsign: "KOALA-09", alignment: "65%", units: "+5.2u", next: "CITY BTTS" }
  ];

  return (
    <div className="min-h-[100dvh] bg-[#0c0a09] text-zinc-300 font-['JetBrains_Mono'] selection:bg-[#d4a017] selection:text-black">
      
      {/* HEADER */}
      <header className="border-b border-[#d4a017]/20 bg-[#0c0a09] sticky top-0 z-10">
        <div className="px-6 py-4 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 border-2 border-[#d4a017] flex items-center justify-center text-[#d4a017]">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter">
                <path d="M12 2L2 22h20L12 2z" />
                <path d="M12 10L6 20h12l-6-10z" />
              </svg>
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-[#d4a017] uppercase">
                WELCOME BACK, ORACLE-04
              </h1>
            </div>
          </div>
          <div className="text-sm text-zinc-500 uppercase tracking-wider flex items-center gap-2">
            <Users className="w-4 h-4" />
            1,247 OF US IN THE ROOM RIGHT NOW
          </div>
        </div>
        <div className="px-6 py-2 bg-[#d4a017]/10 border-t border-[#d4a017]/20 flex flex-wrap gap-4 text-xs md:text-sm text-[#d4a017] font-bold tracking-widest">
          <span>WE'RE 7-2 THIS WEEK</span>
          <span className="opacity-50">·</span>
          <span>WE'RE +8.4u</span>
          <span className="opacity-50">·</span>
          <span>THE MACHINE IS +12.4u SEASON</span>
          <span className="opacity-50">·</span>
          <span>WE'RE 64% ALIGNED WITH THE MACHINE THIS WEEK</span>
        </div>
      </header>

      <div className="max-w-[1400px] mx-auto p-6 grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-8">
        
        {/* MAIN COLUMN */}
        <main className="flex flex-col gap-12">
          
          <div className="flex flex-col gap-6">
            <div className="flex items-center gap-3 border-b border-zinc-800 pb-2">
              <h2 className="text-xl text-white font-bold tracking-widest uppercase">THE SLATE</h2>
              <span className="text-sm text-zinc-500">Saturday, April 25, 2026</span>
            </div>

            {plays.map((play) => (
              <div key={play.id} className="bg-[#12100e] border border-zinc-800 relative group transition-colors hover:border-zinc-700">
                {play.id === "p1" && (
                  <div className="absolute -top-3 left-4 bg-[#d4a017] text-black text-xs font-bold px-2 py-0.5 tracking-wider uppercase">
                    PICK OF THE DAY
                  </div>
                )}
                
                <div className="p-5 flex flex-col gap-5">
                  {/* Card Header */}
                  <div className="flex justify-between items-start">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-2 text-xs text-zinc-500 font-bold tracking-wider">
                        <span className="text-zinc-400">{play.league}</span>
                        <span>·</span>
                        <span>{play.time}</span>
                      </div>
                      <h3 className="text-lg text-white font-bold">{play.matchup}</h3>
                    </div>
                  </div>

                  {/* Consensus Split */}
                  <div className="flex flex-col gap-2">
                    <div className="flex justify-between items-end text-xs uppercase font-bold tracking-wider">
                      <span className="text-[#d4a017]">THE ROOM</span>
                      <span className="text-zinc-500">({play.consensus.total} of 1,247 voted)</span>
                    </div>
                    <div className="h-3 w-full bg-zinc-900 flex relative border border-zinc-800">
                      <div 
                        className="h-full bg-[#d4a017] transition-all duration-1000" 
                        style={{ width: `${play.consensus.riding}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-xs font-bold">
                      <span className="text-[#d4a017]">{play.consensus.riding}% RIDING</span>
                      <span className="text-zinc-500">{play.consensus.fading}% FADING</span>
                    </div>
                  </div>

                  {/* Machine Pick */}
                  <div className="flex flex-col gap-3 bg-black/40 p-4 border border-zinc-800/50">
                    <div className="text-xs uppercase font-bold tracking-wider text-zinc-500 flex items-center justify-between">
                      <span>THE MACHINE</span>
                      {play.tier === "PREMIUM" && (
                        <span className="text-[#d4a017] flex items-center gap-1 border border-[#d4a017]/30 px-1.5 py-0.5 bg-[#d4a017]/10">
                          <Lock className="w-3 h-3" />
                          PREMIUM
                        </span>
                      )}
                    </div>
                    <div className="text-lg text-white">
                      "{play.pick} — <span className="text-[#4ade80]">{play.confidence}% confidence</span> · <span className="text-[#4ade80]">{play.edge} edge</span> · {play.odds}"
                    </div>

                    {play.tier === "FREE" ? (
                      <p className="text-sm text-zinc-400 leading-relaxed border-l-2 border-zinc-800 pl-3">
                        {play.reasoning}
                      </p>
                    ) : (
                      <button className="text-sm text-[#d4a017] flex items-center gap-1 hover:text-[#fde047] transition-colors w-fit border-b border-[#d4a017]/30 pb-0.5 font-bold">
                        Unlock to see reasoning <ChevronRight className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <button className="bg-[#d4a017] text-black py-3 px-4 font-bold text-sm tracking-widest uppercase hover:bg-[#fde047] transition-colors flex items-center justify-center gap-2">
                      <TrendingUp className="w-4 h-4" />
                      RIDE WITH US
                    </button>
                    <button className="bg-transparent border border-zinc-700 text-zinc-400 py-3 px-4 font-bold text-sm tracking-widest uppercase hover:border-zinc-500 hover:text-zinc-200 transition-colors flex items-center justify-center gap-2">
                      <AlertTriangle className="w-4 h-4" />
                      FADE THE ROOM
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* LEADERBOARD */}
          <div className="flex flex-col gap-4 pb-12">
            <div className="flex items-center gap-3 border-b border-zinc-800 pb-2">
              <h2 className="text-xl text-white font-bold tracking-widest uppercase">THE LEADERBOARD</h2>
              <span className="text-sm text-zinc-500">Most aligned with the syndicate this week</span>
            </div>
            
            <div className="border border-zinc-800 bg-[#12100e]">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-zinc-800 text-left text-xs uppercase tracking-wider text-zinc-500">
                    <th className="p-3 font-normal">Rank</th>
                    <th className="p-3 font-normal">Callsign</th>
                    <th className="p-3 font-normal text-right">Alignment %</th>
                    <th className="p-3 font-normal text-right">Units</th>
                    <th className="p-3 font-normal hidden sm:table-cell">Riding Next</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.map((row) => (
                    <tr 
                      key={row.rank} 
                      className={`border-b border-zinc-800/50 last:border-0 transition-colors ${row.isMe ? 'bg-[#d4a017]/10' : 'hover:bg-zinc-800/20'}`}
                    >
                      <td className="p-3 text-zinc-400">{row.rank}</td>
                      <td className={`p-3 font-bold ${row.isMe ? 'text-[#d4a017]' : 'text-zinc-300'}`}>
                        {row.callsign}
                        {row.isMe && <span className="ml-2 text-[10px] bg-[#d4a017] text-black px-1 py-0.5 rounded-sm">YOU</span>}
                      </td>
                      <td className="p-3 text-right text-white">{row.alignment}</td>
                      <td className="p-3 text-right text-[#4ade80]">{row.units}</td>
                      <td className="p-3 text-zinc-500 hidden sm:table-cell">{row.next}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </main>

        {/* RIGHT RAIL */}
        <aside className="hidden lg:flex flex-col">
          <div className="sticky top-32 flex flex-col gap-4 border border-zinc-800 bg-[#12100e] p-5">
            <div className="flex flex-col gap-1 border-b border-zinc-800 pb-4">
              <h2 className="text-lg text-white font-bold tracking-widest uppercase">SYNDICATE FLOOR</h2>
              <div className="text-xs text-[#d4a017] font-bold tracking-wider">
                1,247 ON THE FLOOR · 312 PICKS LAST HOUR
              </div>
            </div>
            
            <div className="flex flex-col gap-3 pt-2">
              {stream.map((item, i) => (
                <div key={i} className="text-xs leading-relaxed">
                  <span className="font-bold text-zinc-300">{item.callsign}</span>
                  <span className="text-zinc-500 mx-1">{item.action}</span>
                  <span className={`font-bold ${item.action === 'rode' ? 'text-[#d4a017]' : 'text-zinc-400'}`}>
                    {item.pick}
                  </span>
                  <span className="text-zinc-600 ml-2">· {item.time}</span>
                </div>
              ))}
            </div>
          </div>
        </aside>

      </div>

      {/* FOOTER */}
      <footer className="border-t border-[#d4a017]/20 bg-black py-8 px-6 text-center flex flex-col items-center gap-3">
        <div className="flex items-center gap-2 text-[#d4a017] text-sm md:text-base font-bold tracking-widest">
          <ShieldAlert className="w-5 h-5" />
          WE FADED KNICKS YESTERDAY AND GOT BURNED. WE'LL BE BACK.
        </div>
        <div className="text-zinc-600 text-xs font-bold tracking-widest">
          — v2.41
        </div>
      </footer>

    </div>
  );
}
