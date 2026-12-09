"use client";

import createGlobe, { type Arc, type COBEOptions, type Marker } from "cobe";
import { useEffect, useRef, useState } from "react";

type LatLng = [number, number];

/** The machine that recorded the bug. */
const ORIGIN: LatLng = [23.8103, 90.4125];

/** Teammates who open the same replay from their own device. */
const PEERS: { name: string; at: LatLng }[] = [
  { name: "London", at: [51.5074, -0.1278] },
  { name: "San Francisco", at: [37.7749, -122.4194] },
  { name: "Berlin", at: [52.52, 13.405] },
  { name: "Singapore", at: [1.3521, 103.8198] },
  { name: "Sydney", at: [-33.8688, 151.2093] },
  { name: "Toronto", at: [43.6532, -79.3832] },
];

const STEPS = [
  { title: "Record on your device", body: "Tab or sandbox. The video, console, network, and clicks are captured together." },
  { title: "Send the link", body: "One link opens the replay. Nobody needs the extension to watch it." },
  { title: "They replay the same bug", body: "A developer or a QA engineer scrubs to the failing request, wherever they are." },
];

const SIZE = 1000;

function palette(dark: boolean): Pick<COBEOptions, "dark" | "baseColor" | "glowColor" | "markerColor" | "arcColor" | "mapBrightness" | "diffuse"> {
  return dark
    ? {
        dark: 1,
        baseColor: [0.28, 0.3, 0.32],
        glowColor: [0.06, 0.12, 0.12],
        markerColor: [0.37, 0.92, 0.83],
        arcColor: [0.37, 0.92, 0.83],
        mapBrightness: 6,
        diffuse: 1.2,
      }
    : {
        dark: 0,
        baseColor: [1, 1, 1],
        glowColor: [0.85, 0.93, 0.92],
        markerColor: [0.06, 0.46, 0.43],
        arcColor: [0.06, 0.46, 0.43],
        mapBrightness: 5,
        diffuse: 1.1,
      };
}

function markers(): Marker[] {
  return [
    { location: ORIGIN, size: 0.09 },
    ...PEERS.map((peer): Marker => ({ location: peer.at, size: 0.05 })),
  ];
}

function arcs(time: number, settled: boolean): Arc[] {
  return PEERS.map((peer, index): Arc => {
    if (settled) return { from: ORIGIN, to: peer.at, progress: 1 };
    // A short pulse travels from the recording machine to each teammate, staggered per arc.
    const head = (time * 0.35 + index / PEERS.length) % 1.35;
    return { from: ORIGIN, to: peer.at, progress: [Math.max(0, head - 0.35), Math.min(1, head)] };
  });
}

export function ShareGlobe() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [unsupported, setUnsupported] = useState(false);

  useEffect(() => {
    const node = canvas.current;
    const box = frame.current;
    if (!node || !box) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isDark = () => document.documentElement.classList.contains("dark");
    let phi = 4.2;
    let time = 0;
    let raf = 0;
    let visible = true;

    let globe: ReturnType<typeof createGlobe>;
    try {
      globe = createGlobe(node, {
        width: SIZE,
        height: SIZE,
        devicePixelRatio: Math.min(2, window.devicePixelRatio || 1),
        phi,
        theta: 0.25,
        mapSamples: 16000,
        markers: markers(),
        arcs: arcs(0, reduce),
        arcWidth: 0.6,
        arcHeight: 0.28,
        markerElevation: 0.015,
        ...palette(isDark()),
      });
    } catch {
      setUnsupported(true);
      return;
    }

    const tick = () => {
      raf = 0;
      if (!visible) return;
      phi += 0.0035;
      time += 1 / 60;
      globe.update({ phi, arcs: arcs(time, false) });
      raf = window.requestAnimationFrame(tick);
    };
    const start = () => {
      if (reduce || raf) return;
      raf = window.requestAnimationFrame(tick);
    };

    // Only spin while the globe is on screen.
    const seen = new IntersectionObserver(
      (entries) => {
        visible = entries.some((entry) => entry.isIntersecting);
        if (visible) start();
      },
      { threshold: 0.05 },
    );
    seen.observe(box);

    const theme = new MutationObserver(() => globe.update(palette(isDark())));
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    start();
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      seen.disconnect();
      theme.disconnect();
      globe.destroy();
    };
  }, []);

  return (
    <section className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="max-w-[680px]">
        <p className="font-mono text-xs text-teal-700 dark:text-teal-300">02</p>
        <h2 className="mt-2 text-3xl font-semibold tracking-tight">Share the bug, not a description of it</h2>
        <p className="mt-3 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          Any developer or QA engineer can record on their own device and hand the replay to someone else, anywhere.
        </p>
        <ol className="mt-6 flex flex-col gap-4">
          {STEPS.map((step, index) => (
            <li key={step.title} className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-700 font-mono text-xs text-white">{index + 1}</span>
              <div>
                <p className="text-sm font-semibold">{step.title}</p>
                <p className="mt-0.5 text-sm leading-6 text-zinc-600 dark:text-zinc-400">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
      <div ref={frame} className="mx-auto aspect-square w-full max-w-[520px] rounded-2xl bg-zinc-100 p-4 dark:bg-zinc-900" aria-hidden>
        {unsupported ? (
          <ul className="flex h-full flex-col justify-center gap-2 font-mono text-xs text-zinc-500">
            <li className="text-teal-700 dark:text-teal-300">Dhaka · recorded</li>
            {PEERS.map((peer) => (
              <li key={peer.name}>→ {peer.name}</li>
            ))}
          </ul>
        ) : (
          <canvas ref={canvas} width={SIZE} height={SIZE} className="h-full w-full" />
        )}
      </div>
    </section>
  );
}
