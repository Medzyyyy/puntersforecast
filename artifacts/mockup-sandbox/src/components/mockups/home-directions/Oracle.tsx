import React from "react";
import { Lock } from "lucide-react";

export function Oracle() {
  return (
    <div className="min-h-screen bg-[#050505] text-[#ededed] font-['JetBrains_Mono'] selection:bg-[#ededed] selection:text-[#050505] flex flex-col">
      {/* Top spacer for ritual feel */}
      <div className="h-16 md:h-32"></div>

      {/* MAIN VIEWPORT: THE RITUAL */}
      <main className="flex-1 flex flex-col items-center justify-center px-6 text-center max-w-5xl mx-auto w-full">
        <header className="mb-16 md:mb-24">
          <p className="text-[10px] md:text-xs tracking-[0.3em] text-[#888888] uppercase mb-8">
            Oracle Reading · Session 247 · April 25, 2026
          </p>
          <h1 className="text-4xl md:text-6xl lg:text-8xl font-serif tracking-widest text-[#ffffff] font-light opacity-90 leading-tight">
            CLEVELAND <span className="text-[#444444] text-2xl md:text-4xl px-4 align-middle">vs</span> BOSTON
          </h1>
        </header>

        <div className="mb-16 md:mb-24 w-full">
          <div className="text-6xl md:text-8xl lg:text-[10rem] leading-none tracking-tighter mb-4 text-[#ffffff]">
            CAVS +4.5
          </div>
          <div className="flex items-center justify-center gap-6 text-[#888888]">
            <div className="text-[8rem] md:text-[12rem] leading-none tracking-tighter font-light text-[#ffffff]">
              73
            </div>
            <div className="flex flex-col text-left justify-center">
              <span className="text-xl md:text-3xl tracking-widest text-[#ffffff]">%</span>
              <span className="text-xs tracking-[0.2em] uppercase mt-1">Confidence</span>
            </div>
          </div>
        </div>

        <div className="relative max-w-xl mx-auto w-full mb-24">
          <div className="text-sm md:text-base font-serif leading-relaxed text-left text-[#aaaaaa] blur-[4px] select-none">
            Mitchell is back to full minutes after a two-game rest and the market is still pricing in his absence. Cleveland's defense ranks 3rd vs Boston's offensive sets over the last 10 games, and Boston is on the second night of a back-to-back after a 38-minute Tatum shift. The number opened CAVS +5.5 and steamed to +4.5 on sharp money — there's still juice on the +4.5 before this gets to +3.5 by tip.
          </div>
          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-t from-[#050505] via-transparent to-transparent">
            <button className="border border-[#b8860b] text-[#b8860b] px-6 py-3 text-xs tracking-[0.2em] uppercase flex items-center gap-3 hover:bg-[#b8860b] hover:text-[#050505] transition-colors duration-500">
              <Lock className="w-3 h-3" />
              Unlock with 7-day free trial
            </button>
          </div>
        </div>

        <div className="flex w-full justify-between items-center max-w-2xl mx-auto mb-16 px-4">
          <button className="text-xl md:text-2xl tracking-[0.2em] text-[#888888] hover:text-[#ffffff] transition-colors duration-500 group">
            <span className="opacity-50 group-hover:opacity-100 transition-opacity">[</span> AGREE <span className="opacity-50 group-hover:opacity-100 transition-opacity">]</span>
          </button>
          <div className="w-px h-8 bg-[#333333]"></div>
          <button className="text-xl md:text-2xl tracking-[0.2em] text-[#888888] hover:text-[#ffffff] transition-colors duration-500 group">
            <span className="opacity-50 group-hover:opacity-100 transition-opacity">[</span> FADE <span className="opacity-50 group-hover:opacity-100 transition-opacity">]</span>
          </button>
        </div>

        <div className="text-[10px] tracking-[0.2em] text-[#555555] uppercase pb-24 border-b border-[#111111] w-full max-w-3xl mx-auto">
          Edge: +6.2% <span className="mx-3 opacity-50">·</span> Odds: -110 <span className="mx-3 opacity-50">·</span> Tip-off: 19:30 ET <span className="mx-3 opacity-50">·</span> DraftKings
        </div>
      </main>

      {/* BELOW THE FOLD: THE OTHER 5 PLAYS */}
      <section className="py-24 px-6 max-w-5xl mx-auto w-full">
        <h2 className="text-xs tracking-[0.3em] text-[#666666] uppercase mb-12 text-center">
          The other 5 plays today
        </h2>
        
        <div className="grid grid-cols-1 md:grid-cols-5 gap-px bg-[#111111] border border-[#111111]">
          {[
            {
              sport: "NBA",
              matchup: "LAL vs DEN",
              pick: "UNDER 224.5",
              tier: "FREE"
            },
            {
              sport: "EPL",
              matchup: "LIV vs ARS",
              pick: "ARS +0.5",
              tier: "PREMIUM"
            },
            {
              sport: "EPL",
              matchup: "MCI vs TOT",
              pick: "BTTS YES",
              tier: "FREE"
            },
            {
              sport: "NRL",
              matchup: "PEN vs MEL",
              pick: "STORM +6.5",
              tier: "PREMIUM"
            },
            {
              sport: "NRL",
              matchup: "BRI vs SYD",
              pick: "UNDER 41.5",
              tier: "FREE"
            }
          ].map((play, i) => (
            <button key={i} className="bg-[#050505] p-6 text-center hover:bg-[#0a0a0a] transition-colors group flex flex-col items-center justify-center min-h-[160px]">
              <div className="text-[9px] tracking-[0.2em] text-[#555555] mb-4">
                {play.sport} {play.tier === "PREMIUM" && <Lock className="inline w-2 h-2 ml-1 mb-0.5 text-[#b8860b]" />}
              </div>
              <div className="text-xs text-[#888888] mb-2">{play.matchup}</div>
              <div className="text-sm tracking-wider text-[#dddddd] group-hover:text-[#ffffff] transition-colors">{play.pick}</div>
            </button>
          ))}
        </div>
      </section>

      {/* FOOTER: TRACK RECORD */}
      <footer className="py-8 border-t border-[#111111] text-center mt-auto">
        <p className="text-[10px] tracking-[0.2em] text-[#444444] uppercase">
          4-2 Last 6 <span className="mx-3 opacity-50">·</span> +12.4u <span className="mx-3 opacity-50">·</span> The Machine v2.41
        </p>
      </footer>
    </div>
  );
}
