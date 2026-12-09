"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

const EASE = "cubic-bezier(0.22,1,0.36,1)";

const STEPS = [
  { n: "01", title: "Record the tab", body: "The extension captures the page, the video, and what the browser did." },
  { n: "02", title: "Replay one clock", body: "Video, console, network, and clicks stay lined up to the same moment." },
  { n: "03", title: "Hand it over", body: "Share the link, or point Cursor at the recording through MCP." },
];

const REQUESTS = [
  ["POST", "204", "collect", "w-2/3"],
  ["GET", "200", "app.js", "w-1/4"],
  ["GET", "200", "checkout", "w-1/2"],
  ["POST", "500", "order", "w-5/6"],
] as const;

export function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-24 px-6 py-16 sm:py-24">
      <section className="grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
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
        <ReplayFrame />
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {STEPS.map((step) => (
          <article key={step.n} className="rounded-2xl bg-zinc-100 p-6 dark:bg-zinc-900">
            <p className="font-mono text-xs text-teal-700 dark:text-teal-300">{step.n}</p>
            <h2 className="mt-3 text-xl font-semibold tracking-tight">{step.title}</h2>
            <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">{step.body}</p>
          </article>
        ))}
      </section>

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

function ReplayFrame() {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-950" aria-hidden>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <div className="flex flex-col gap-2">
          <div className="relative aspect-video overflow-hidden rounded bg-zinc-950">
            <div className="absolute inset-x-6 top-8 h-2 rounded-full bg-zinc-800" />
            <div className="absolute inset-x-6 top-14 h-2 w-2/3 rounded-full bg-zinc-800" />
            <div className="absolute bottom-4 left-4 right-4 flex items-center gap-2">
              <span className="h-6 w-6 rounded-full bg-teal-600" />
              <span className="h-1 flex-1 rounded-full bg-zinc-700">
                <span className="block h-1 w-1/3 rounded-full bg-teal-500" />
              </span>
              <span className="font-mono text-[10px] text-zinc-400">00:12</span>
            </div>
          </div>
          <div className="flex h-3 items-center gap-1 px-1">
            {["bg-rose-500", "bg-sky-500", "bg-amber-400", "bg-teal-500", "bg-violet-400", "bg-rose-500"].map((color, index) => (
              <span key={color + index} className={`h-2 w-2 rounded-full ${color}`} />
            ))}
            <span className="ml-auto font-mono text-[10px] text-zinc-400">t 00:12.4</span>
          </div>
        </div>
        <div className="rounded bg-zinc-50 p-2 dark:bg-zinc-900">
          <p className="px-1 pb-2 text-[10px] font-medium uppercase tracking-wide text-zinc-400">Network</p>
          <ul className="flex flex-col gap-1.5">
            {REQUESTS.map(([method, status, name, bar]) => (
              <li key={name} className="grid grid-cols-[2.2rem_1.8rem_minmax(0,1fr)] items-center gap-1 px-1 text-[11px]">
                <span className={method === "POST" ? "font-semibold text-amber-700 dark:text-amber-300" : "font-semibold text-sky-700 dark:text-sky-300"}>{method}</span>
                <span className={status === "500" ? "font-mono text-rose-600" : "font-mono text-zinc-500"}>{status}</span>
                <span className="flex items-center gap-2">
                  <span className="truncate">{name}</span>
                  <span className={`h-1.5 shrink-0 rounded-full bg-orange-400 ${bar}`} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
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
