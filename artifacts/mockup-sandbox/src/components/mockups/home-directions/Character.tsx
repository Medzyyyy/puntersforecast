import React from "react";
import { Lock, ArrowRight, Activity, Terminal } from "lucide-react";

export function Character() {
  return (
    <div className="min-h-[100dvh] bg-[#0a0a0a] text-zinc-400 font-['JetBrains_Mono'] selection:bg-zinc-800 selection:text-zinc-100">
      {/* Sticky Mood Indicator */}
      <div className="sticky top-0 z-50 w-full flex justify-end p-4 pointer-events-none">
        <div className="bg-zinc-900 border border-zinc-800 text-xs px-3 py-1.5 flex items-center gap-2 shadow-2xl backdrop-blur-sm pointer-events-auto">
          <span className="w-2 h-2 rounded-full bg-[#4ade80] animate-pulse" />
          <span className="text-zinc-300 tracking-wider">MACHINE MOOD: OVERCONFIDENT · 73%</span>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 pb-24 -mt-12">
        {/* Status Header */}
        <section className="mb-16 space-y-1.5 text-sm md:text-base text-zinc-300">
          <div className="flex items-center gap-2 mb-4 text-zinc-500">
            <Terminal className="w-4 h-4" />
            <span className="text-xs tracking-widest uppercase">System_Status</span>
          </div>
          <p><span className="text-zinc-600 select-none">{"> "}</span>Booted 04:12 AEST. Slept 4h.</p>
          <p><span className="text-zinc-600 select-none">{"> "}</span>Feeling confident on 2 of today's 6 plays.</p>
          <p><span className="text-zinc-600 select-none">{"> "}</span>Worried about Lakers UNDER — line moved against me overnight.</p>
          <p><span className="text-zinc-600 select-none">{"> "}</span>Welcome back, ORACLE-04. Glad you came.</p>
        </section>

        {/* Yesterday's Confession */}
        <section className="mb-20 border-l-2 border-zinc-800 pl-6 py-2">
          <div className="text-xs tracking-widest uppercase text-zinc-500 mb-4 flex items-center gap-2">
            <Activity className="w-4 h-4" />
            YESTERDAY (FRI APR 24)
          </div>
          <div className="space-y-3 text-sm md:text-base">
            <p><span className="text-zinc-600 select-none">{"> "}</span>I called Knicks -3 and lost. Knicks shot 38% from the floor; I underweighted Brunson's foul trouble in the rotation model.</p>
            <p><span className="text-zinc-600 select-none">{"> "}</span>Adjusted overnight. Won Newcastle/Brighton OVER 2.5. Lost Cowboys -4.5.</p>
            <p><span className="text-zinc-600 select-none">{"> "}</span>Net: -0.6u. Annoyed but not broken.</p>
          </div>
          <div className="mt-6 text-xs text-zinc-500">
            — The Machine, v2.41
          </div>
        </section>

        <div className="h-px w-full bg-zinc-900 mb-16" />

        {/* Today's Plays */}
        <section className="space-y-16">
          <div className="text-xs tracking-widest uppercase text-zinc-500 mb-8">
            TODAY'S SLATE (SAT APR 25)
          </div>

          {/* Play 1: Premium Anchor */}
          <article className="group">
            <p className="text-lg md:text-xl text-zinc-200 leading-relaxed mb-4">
              <span className="text-zinc-600 select-none">{"> "}</span>"I'm taking the Cavs +4.5. Mitchell's back to 36 minutes and the market hasn't repriced him yet. Boston on a back-to-back, Tatum at 38 minutes last night. Easiest pick on the board today."
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <span className="text-zinc-100 font-bold bg-zinc-800 px-2 py-1">CAVS +4.5</span>
              <span className="text-zinc-400">-110</span>
              <span className="text-[#4ade80]">73% confidence</span>
              <span className="flex items-center gap-1 text-[#b8860b] border border-[#b8860b]/30 px-2 py-1 bg-[#b8860b]/10">
                <Lock className="w-3 h-3" /> PREMIUM
              </span>
            </div>
          </article>

          {/* Play 2: Free */}
          <article className="group">
            <p className="text-base md:text-lg text-zinc-300 leading-relaxed mb-4">
              <span className="text-zinc-600 select-none">{"> "}</span>"Lakers UNDER 224.5. I don't love it — line moved 1.5 against me overnight — but the back-to-back math still works. Smaller stake than usual."
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <span className="text-zinc-100 font-bold bg-zinc-800 px-2 py-1">LAL/DEN UNDER 224.5</span>
              <span className="text-zinc-400">-108</span>
              <span className="text-zinc-400">61% confidence</span>
              <span className="text-zinc-500 border border-zinc-800 px-2 py-1">FREE</span>
            </div>
          </article>

          {/* Play 3: Premium */}
          <article className="group">
            <div className="mb-4">
              <p className="text-base md:text-lg text-zinc-300 leading-relaxed mb-2 opacity-50 blur-[2px] select-none">
                <span className="text-zinc-600">{"> "}</span>"Arsenal +0.5. Arteta's xG model edge in away London derbies is undeniable, plus Salah is carrying a knock. I'm projecting a 1.2 goal advantage."
              </p>
              <div className="inline-flex items-center gap-2 text-sm text-[#b8860b] hover:text-[#daa520] transition-colors cursor-pointer group-hover:underline decoration-[#b8860b]/30 underline-offset-4">
                <Lock className="w-4 h-4" />
                <span>Unlock — 7-day free trial</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <span className="text-zinc-100 font-bold bg-zinc-800 px-2 py-1">ARSENAL +0.5</span>
              <span className="text-zinc-400">+112</span>
              <span className="text-[#4ade80]">68% confidence</span>
              <span className="flex items-center gap-1 text-[#b8860b] border border-[#b8860b]/30 px-2 py-1 bg-[#b8860b]/10">
                <Lock className="w-3 h-3" /> PREMIUM
              </span>
            </div>
          </article>

          {/* Play 4: Free */}
          <article className="group">
            <p className="text-base md:text-lg text-zinc-300 leading-relaxed mb-4">
              <span className="text-zinc-600 select-none">{"> "}</span>"Man City vs Spurs BTTS — YES. Spurs play a high line against Haaland, and City has defensive injuries. Chaos script."
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <span className="text-zinc-100 font-bold bg-zinc-800 px-2 py-1">MCI/TOT BTTS - YES</span>
              <span className="text-zinc-400">-130</span>
              <span className="text-[#f59e0b]">56% confidence</span>
              <span className="text-zinc-500 border border-zinc-800 px-2 py-1">FREE</span>
            </div>
          </article>

          {/* Play 5: Premium */}
          <article className="group">
            <div className="mb-4">
              <p className="text-base md:text-lg text-zinc-300 leading-relaxed mb-2 opacity-50 blur-[2px] select-none">
                <span className="text-zinc-600">{"> "}</span>"Storm +6.5. Penrith is resting Cleary's minutes while Melbourne's forward pack comes in fresh. The line is inflated by public perception."
              </p>
              <div className="inline-flex items-center gap-2 text-sm text-[#b8860b] hover:text-[#daa520] transition-colors cursor-pointer group-hover:underline decoration-[#b8860b]/30 underline-offset-4">
                <Lock className="w-4 h-4" />
                <span>Unlock — 7-day free trial</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <span className="text-zinc-100 font-bold bg-zinc-800 px-2 py-1">STORM +6.5</span>
              <span className="text-zinc-400">-105</span>
              <span className="text-zinc-400">64% confidence</span>
              <span className="flex items-center gap-1 text-[#b8860b] border border-[#b8860b]/30 px-2 py-1 bg-[#b8860b]/10">
                <Lock className="w-3 h-3" /> PREMIUM
              </span>
            </div>
          </article>

          {/* Play 6: Free */}
          <article className="group">
            <p className="text-base md:text-lg text-zinc-300 leading-relaxed mb-4">
              <span className="text-zinc-600 select-none">{"> "}</span>"Broncos/Roosters UNDER 41.5. Rain forecast in Brisbane tonight, and both defenses are top-6 in points conceded. It's going to be a grind."
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <span className="text-zinc-100 font-bold bg-zinc-800 px-2 py-1">BRI/SYD UNDER 41.5</span>
              <span className="text-zinc-400">+100</span>
              <span className="text-[#f59e0b]">59% confidence</span>
              <span className="text-zinc-500 border border-zinc-800 px-2 py-1">FREE</span>
            </div>
          </article>
        </section>

        {/* Footer Track Record */}
        <footer className="mt-24 pt-8 border-t border-zinc-900 flex flex-col md:flex-row md:items-center justify-between gap-6 text-sm">
          <div className="flex flex-col gap-1 text-zinc-500">
            <div className="flex items-center gap-4">
              <span>Season: 23-17 (57.5%)</span>
              <span>+12.4u (+14.3% ROI)</span>
              <span>CLV: +2.8%</span>
            </div>
            <div className="flex items-center gap-4 text-xs opacity-70">
              <span>NBA: 9-6 (+5.1u)</span>
              <span>EPL: 8-5 (+4.8u)</span>
              <span>NRL: 6-6 (+2.5u)</span>
            </div>
          </div>
          <button className="text-zinc-400 hover:text-zinc-100 transition-colors flex items-center gap-2 group">
            Read yesterday's full session log
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </button>
        </footer>
      </div>
    </div>
  );
}
