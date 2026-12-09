"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

const EASE = "cubic-bezier(0.22,1,0.36,1)";

const TOOLS = ["Cursor", "Claude", "Codex"] as const;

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

      <CaptureLoops />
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

function CaptureLoops() {
  return (
    <section className="grid gap-4 lg:grid-cols-2">
      <ExtensionLoop />
      <SandboxLoop />
    </section>
  );
}

function ExtensionLoop() {
  const beat = useBeat(6, 900);
  const recording = beat >= 1 && beat <= 3;
  const done = beat >= 4;
  const seconds = recording ? beat : done ? 4 : 0;
  const rows = beat >= 2 ? beat - 1 : 0;
  return (
    <article className="flex flex-col gap-4 rounded-2xl bg-zinc-100 p-6 dark:bg-zinc-900">
      <div>
        <p className="font-mono text-xs text-teal-700 dark:text-teal-300">01</p>
        <h2 className="mt-2 text-xl font-semibold tracking-tight">Chrome extension</h2>
        <p className="mt-1 text-sm leading-6 text-zinc-600 dark:text-zinc-400">Record the tab you already have open. Console, network, and clicks come with the video.</p>
      </div>
      <div className="mx-auto w-full max-w-xs rounded-2xl border border-zinc-200 bg-white p-3 shadow-sm dark:border-zinc-700 dark:bg-zinc-950" aria-hidden>
        <div className="mb-3 flex items-center justify-between text-xs font-semibold">
          <span>Pangash</span>
          <span className={recording ? "text-rose-600" : "text-zinc-400"}>{recording ? `Recording 0:0${seconds}` : done ? "Saved" : "Ready"}</span>
        </div>
        {recording ? (
          <div className="rounded-lg bg-rose-600 py-2 text-center text-xs font-semibold text-white">Stop and save</div>
        ) : (
          <div className={`rounded-lg border px-3 py-2 text-xs font-medium ${beat === 0 ? "border-teal-600 text-teal-700 dark:text-teal-300" : "border-zinc-200 text-zinc-500 dark:border-zinc-700"}`}>
            {done ? "Open recording" : "Record tab"}
          </div>
        )}
        <ul className="mt-3 flex flex-col gap-1">
          {REQUESTS.slice(0, 3).map(([method, status, name], index) => (
            <li key={name} className="flex items-center gap-2 font-mono text-[10px] transition-opacity duration-500" style={{ opacity: index < rows || done ? 1 : 0.25, transitionTimingFunction: EASE }}>
              <span className="w-8 text-sky-700 dark:text-sky-300">{method}</span>
              <span className={status === "500" ? "text-rose-600" : "text-zinc-400"}>{status}</span>
              <span className="truncate">{name}</span>
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}

function SandboxLoop() {
  const beat = useBeat(6, 900);
  const typed = "https://shop.local/checkout".slice(0, Math.min(28, beat * 6));
  const capturing = beat === 3;
  const replay = beat >= 4;
  return (
    <article className="flex flex-col gap-4 rounded-2xl bg-zinc-100 p-6 dark:bg-zinc-900">
      <div>
        <p className="font-mono text-xs text-teal-700 dark:text-teal-300">02</p>
        <h2 className="mt-2 text-xl font-semibold tracking-tight">Sandbox</h2>
        <p className="mt-1 text-sm leading-6 text-zinc-600 dark:text-zinc-400">No extension on that machine. Open a page in the sandbox and capture the same clock.</p>
      </div>
      <div className="rounded-2xl border border-zinc-200 bg-white p-3 shadow-sm dark:border-zinc-700 dark:bg-zinc-950" aria-hidden>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1 truncate rounded-lg bg-zinc-100 px-2 py-1.5 font-mono text-[11px] text-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
            {typed || "https://"}
            {beat < 4 ? <span className="ml-px inline-block h-3 w-px bg-teal-600 align-middle" /> : null}
          </div>
          <span className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-medium text-white ${replay ? "bg-zinc-700" : "bg-teal-700"}`}>
            {replay ? "Replay" : capturing ? "Capturing" : "Record"}
          </span>
        </div>
        <div className="mt-3 grid grid-cols-[1fr_auto] gap-2 text-[11px]">
          <div className="rounded bg-zinc-950 px-2 py-3 text-zinc-500">checkout · place order</div>
          <ul className="flex flex-col justify-center gap-1 font-mono">
            {REQUESTS.slice(1).map(([method, status, name], index) => (
              <li key={name} className={`flex gap-1 ${replay && index === 2 ? "text-rose-600" : "text-zinc-400"}`} style={{ opacity: replay || beat > index + 2 ? 1 : 0.3 }}>
                <span>{method}</span>
                <span>{status}</span>
                <span>{name}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </article>
  );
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
