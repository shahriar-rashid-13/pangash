"use client";

import { useEffect, useRef, useState } from "react";

const EASE = "cubic-bezier(0.22,1,0.36,1)";

/** One pass through a recording, from the live tab to the replay. */
const BEATS = 9;
const BEAT_MS = 1200;

const NET = [
  ["POST", "204", "collect", "bg-orange-400", "w-8"],
  ["GET", "200", "app.js", "bg-sky-400", "w-3"],
  ["GET", "200", "checkout", "bg-amber-400", "w-6"],
  ["POST", "500", "order", "bg-orange-500", "w-10"],
] as const;

/** One laptop. The lid and the keyboard share one transform, so scroll never pulls them apart. */
export function MacStory() {
  const scene = useRef<HTMLElement>(null);
  const [active, setActive] = useState(false);

  useEffect(() => {
    const node = scene.current;
    if (!node) return;
    const seen = new IntersectionObserver(
      (entries) => setActive(entries.some((entry) => entry.isIntersecting)),
      { threshold: 0.35 },
    );
    seen.observe(node);
    return () => seen.disconnect();
  }, []);

  return (
    <section ref={scene} className="flex flex-col items-center gap-8">
      <h2 className="max-w-[680px] text-center text-3xl font-semibold tracking-tight">
        Record the tab, press Stop,
        <br />
        land in the replay
      </h2>
      <div className="w-full max-w-3xl [perspective:1400px]">
        <div className="origin-center" style={{ transform: "rotateX(8deg)" }}>
          <div className="rounded-t-2xl bg-zinc-950 p-2 pb-0 shadow-2xl ring-1 ring-black/40">
            <div className="relative aspect-[16/10] overflow-hidden rounded-t-lg bg-white">
              <StoryScreen active={active} />
            </div>
          </div>
          <div className="rounded-b-2xl bg-zinc-200 px-6 pb-4 pt-3 shadow-xl dark:bg-zinc-700">
            <div className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-zinc-400/80 dark:bg-zinc-900" />
            <div className="grid grid-cols-12 gap-1">
              {Array.from({ length: 48 }, (_, index) => (
                <span key={index} className="h-3 rounded-sm bg-zinc-800/80 dark:bg-zinc-950" />
              ))}
            </div>
            <div className="mx-auto mt-3 h-10 w-40 rounded-lg bg-zinc-300 shadow-inner dark:bg-zinc-600" />
          </div>
        </div>
      </div>
    </section>
  );
}

function StoryScreen({ active }: { active: boolean }) {
  const [beat, setBeat] = useState(0);

  useEffect(() => {
    if (!active) {
      setBeat(0);
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setBeat(BEATS - 1);
      return;
    }
    setBeat(0);
    const timer = window.setInterval(() => setBeat((value) => (value + 1) % BEATS), BEAT_MS);
    return () => window.clearInterval(timer);
  }, [active]);

  const popup = beat >= 2 && beat <= 6;
  const recording = beat >= 4 && beat <= 6;
  const replay = beat >= 7;
  const pointer = replay
    ? { x: 30, y: 60, show: false }
    : beat === 6
      ? { x: 84, y: 30, show: true }
      : beat >= 4
        ? { x: 84, y: 30, show: true }
        : beat >= 2
          ? { x: 78, y: 26, show: true }
          : beat === 1
            ? { x: 91, y: 7, show: true }
            : { x: 46, y: 62, show: true };

  return (
    <div className="relative h-full w-full overflow-hidden bg-zinc-100 dark:bg-zinc-950">
      <BrowserBar recording={recording} replay={replay} />
      <div className="absolute inset-x-0 bottom-0 top-7 overflow-hidden">
        {replay ? <ReplayScreen /> : <ShopScreen />}
        {popup ? <ExtensionPopup recording={recording} pressing={beat === 3 || beat === 6} /> : null}
        <span
          className="pointer-events-none absolute z-20 h-4 w-4 -translate-x-1 -translate-y-1 transition-all duration-700"
          style={{
            left: `${pointer.x}%`,
            top: `${pointer.y}%`,
            opacity: pointer.show ? 1 : 0,
            transitionTimingFunction: EASE,
          }}
          aria-hidden
        >
          <span className="block h-3.5 w-3.5 rounded-full border-2 border-white bg-zinc-950 shadow" />
        </span>
      </div>
    </div>
  );
}

function BrowserBar({ recording, replay }: { recording: boolean; replay: boolean }) {
  const url = replay ? "localhost:3847/r/order-500" : "shop.local/checkout";
  return (
    <div className="absolute inset-x-0 top-0 z-10 flex h-7 items-center gap-2 bg-zinc-200 px-2 dark:bg-zinc-800">
      <span className="h-2 w-2 rounded-full bg-rose-400" />
      <span className="h-2 w-2 rounded-full bg-amber-300" />
      <span className="h-2 w-2 rounded-full bg-emerald-400" />
      <span className="ml-2 min-w-0 flex-1 truncate rounded-md bg-white px-2 py-0.5 font-mono text-[10px] text-zinc-500 dark:bg-zinc-950">
        {url}
      </span>
      <span className={`h-3.5 w-3.5 rounded-sm ${recording ? "bg-rose-600" : "bg-teal-700"}`} title="Pangash" />
    </div>
  );
}

function ShopScreen() {
  return (
    <div className="h-full bg-white p-4 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100" aria-hidden>
      <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-teal-700">Northwind</p>
      <p className="mt-2 text-lg font-semibold tracking-tight">Checkout</p>
      <div className="mt-3 grid max-w-sm gap-2">
        <span className="h-6 rounded-md bg-zinc-100 dark:bg-zinc-900" />
        <span className="h-6 rounded-md bg-zinc-100 dark:bg-zinc-900" />
        <span className="h-7 w-28 rounded-full bg-teal-700" />
      </div>
      <p className="mt-4 font-mono text-[10px] text-rose-600">POST /order → 500</p>
    </div>
  );
}

function ExtensionPopup({ recording, pressing }: { recording: boolean; pressing: boolean }) {
  return (
    <div className="absolute right-3 top-2 z-10 w-44 rounded-xl border border-zinc-200 bg-white p-2 text-zinc-900 shadow-xl" aria-hidden>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="flex items-center gap-1 text-[10px] font-bold">
          <img src="/pangash-logo.png" alt="" className="h-3.5 w-3.5 rounded-sm" />
          Pangash
        </span>
        <span className="text-[8px] text-zinc-400">Settings</span>
      </div>
      <div className={`mb-1.5 flex items-center gap-1 rounded-md px-1.5 py-1 text-[9px] font-semibold ${recording ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${recording ? "bg-rose-600" : "bg-emerald-600"}`} />
        {recording ? "Recording 0:03" : "Ready"}
      </div>
      {recording ? (
        <div className={`rounded-md bg-rose-600 py-1.5 text-center text-[9px] font-bold text-white transition-transform duration-300 ${pressing ? "scale-95" : ""}`}>Stop and save</div>
      ) : (
        <div className="flex flex-col gap-1">
          {["Record tab", "Capture screenshot", "Full page screenshot"].map((label, index) => (
            <div key={label} className={`rounded-md border px-1.5 py-1 text-[9px] font-semibold ${index === 0 && pressing ? "border-teal-700 bg-teal-50" : "border-zinc-200"}`}>
              {label}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ReplayScreen() {
  return (
    <div className="grid h-full grid-cols-[1.1fr_0.9fr] gap-2 bg-zinc-50 p-2 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100" aria-hidden>
      <div>
        <p className="truncate text-[11px] font-semibold">Checkout failed on place order</p>
        <p className="mt-1 flex gap-1 text-[8px]">
          <span className="rounded-full bg-sky-100 px-1.5 text-sky-800">extension</span>
          <span className="rounded-full bg-emerald-100 px-1.5 text-emerald-800">ready</span>
          <span className="font-mono text-zinc-400">00:12.4</span>
        </p>
        <div className="mt-2 aspect-video rounded-md bg-zinc-950" />
        <div className="mt-1 flex gap-1">
          {["bg-rose-500", "bg-sky-500", "bg-amber-400", "bg-teal-500", "bg-violet-400"].map((color) => (
            <span key={color} className={`h-1.5 w-1.5 rounded-full ${color}`} />
          ))}
        </div>
      </div>
      <div className="overflow-hidden rounded-md border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center justify-between border-b border-zinc-100 px-2 py-1 text-[9px] dark:border-zinc-800">
          <span className="font-semibold">DevTools</span>
          <span className="rounded-full bg-teal-600 px-1.5 text-white">Follow on</span>
        </div>
        <p className="px-2 py-1 text-[8px] font-medium text-zinc-400">NETWORK</p>
        <ul>
          {NET.map(([method, status, name, bar, width]) => (
            <li key={name} className="grid grid-cols-[2rem_1.4rem_1fr_1.5rem] items-center gap-1 px-2 py-0.5 font-mono text-[8px]">
              <span className={method === "POST" ? "font-semibold text-amber-700" : "font-semibold text-sky-700"}>{method}</span>
              <span className={status === "500" ? "text-rose-600" : "text-zinc-400"}>{status}</span>
              <span className="truncate">{name}</span>
              <span className={`h-1 rounded-full ${bar} ${width}`} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
