"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { MacStory } from "@/components/home/MacStory";
import { ShareGlobe } from "@/components/home/ShareGlobe";

const EASE = "cubic-bezier(0.22,1,0.36,1)";

const TOOLS = ["Cursor", "Claude", "Codex"] as const;

export function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-24 px-6 py-16 sm:py-24">
      <section className="flex flex-col gap-10">
        <div className="max-w-[680px]">
          <p className="flex items-center gap-2 text-sm font-medium uppercase tracking-[0.18em] text-teal-700 dark:text-teal-300">
            <img src="/pangash-logo.png" alt="" className="h-8 w-8 rounded-md" />
            Pangash
          </p>
          <h1 className="mt-6 max-w-[680px] bg-gradient-to-r from-black to-zinc-500 bg-clip-text text-5xl font-semibold tracking-tight text-transparent sm:text-6xl dark:from-white dark:to-zinc-400">
            See the bug
            <br />
            the way it happened
          </h1>
          <p className="mt-6 max-w-[680px] text-lg leading-8 text-zinc-600 dark:text-zinc-400">
            Record a tab or a sandbox, then replay the video, console, network, and clicks on one clock.
          </p>
          <div className="mt-8">
            <Link
              href="/sandbox"
              className="inline-flex h-11 items-center rounded-full bg-teal-700 px-5 text-sm font-medium text-white transition-colors duration-300 hover:bg-teal-800"
              style={{ transitionTimingFunction: EASE }}
            >
              Record in sandbox
            </Link>
          </div>
        </div>
      </section>

      <MacStory />
      <ShareGlobe />
      <AgentStrip />

      <Tagline />

      <section className="flex flex-col items-start gap-6 border-t border-zinc-200 pt-16 dark:border-zinc-800">
        <h2 className="max-w-[680px] text-3xl font-semibold tracking-tight">Record the next bug in the sandbox.</h2>
        <Link
          href="/sandbox"
          className="inline-flex h-11 items-center rounded-full bg-teal-700 px-5 text-sm font-medium text-white transition-colors duration-300 hover:bg-teal-800"
          style={{ transitionTimingFunction: EASE }}
        >
          Record in sandbox
        </Link>
        <p className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-zinc-500">
          <Link href="/library" className="underline decoration-zinc-300 underline-offset-4 hover:text-zinc-900 dark:hover:text-zinc-100">
            Library
          </Link>
          <Link href="/api/v1/recordings/goldenSandbox0000000001" className="underline decoration-zinc-300 underline-offset-4 hover:text-zinc-900 dark:hover:text-zinc-100">
            Golden recording JSON
          </Link>
          <Link href="/fixtures/golden.mp4" className="underline decoration-zinc-300 underline-offset-4 hover:text-zinc-900 dark:hover:text-zinc-100">
            Golden video
          </Link>
        </p>
      </section>
    </main>
  );
}

function useBeat(steps: number, ms: number): number {
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setBeat(steps - 1);
      return;
    }
    const timer = window.setInterval(() => setBeat((value) => (value + 1) % steps), ms);
    return () => window.clearInterval(timer);
  }, [ms, steps]);
  return beat;
}

function AgentStrip() {
  const beat = useBeat(TOOLS.length, 1400);
  return (
    <section className="rounded-2xl bg-zinc-100 p-6 dark:bg-zinc-900">
      <p className="font-mono text-xs text-teal-700 dark:text-teal-300">03</p>
      <h2 className="mt-2 max-w-[680px] text-xl font-semibold tracking-tight">Hand the same link to any agent</h2>
      <p className="mt-1 max-w-[680px] text-sm leading-6 text-zinc-600 dark:text-zinc-400">Cursor, Claude, and Codex read the recording through MCP. The prompt is the link plus the failing request.</p>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {TOOLS.map((tool, index) => {
          const on = index === beat;
          return (
            <div key={tool} className={`rounded-xl border bg-white p-3 transition-colors duration-500 dark:bg-zinc-950 ${on ? "border-teal-600" : "border-zinc-200 dark:border-zinc-800"}`} style={{ transitionTimingFunction: EASE }}>
              <p className="text-sm font-semibold">{tool}</p>
              <p className="mt-2 truncate font-mono text-[11px] text-zinc-500" style={{ opacity: on ? 1 : 0.45 }}>
                investigate /r/order-500 · POST order
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Tagline() {
  const root = useRef<HTMLElement>(null);
  const lines = ["One recording.", "The whole bug."];

  useEffect(() => {
    const section = root.current;
    if (!section) return;
    const words = [...section.querySelectorAll<HTMLElement>("[data-word]")];
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for (const word of words) word.style.opacity = "1";
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          (entry.target as HTMLElement).style.opacity = "1";
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -20% 0px", threshold: 0.6 },
    );
    for (const word of words) observer.observe(word);
    return () => observer.disconnect();
  }, []);

  return (
    <section ref={root} className="max-w-[680px] py-8">
      {lines.map((line) => (
        <p key={line} className="text-4xl font-semibold tracking-tight sm:text-5xl">
          {line.split(" ").map((word, index) => (
            <span
              key={word}
              data-word=""
              className="mr-[0.3em] inline-block opacity-[0.3] transition-opacity duration-700"
              style={{ transitionTimingFunction: EASE, transitionDelay: `${index * 60}ms` }}
            >
              {word}
            </span>
          ))}
        </p>
      ))}
    </section>
  );
}
