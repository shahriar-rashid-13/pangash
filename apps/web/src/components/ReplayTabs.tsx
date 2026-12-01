"use client";

import { useMemo, useState } from "react";

type TabId = "console" | "network" | "dom" | "screenshots";

export interface ReplayConsoleEntry {
  id: string;
  ts: string;
  level: string;
  text: string;
}

export interface ReplayNetworkEntry {
  id: string;
  ts: string;
  phase: string;
  method?: string;
  url?: string;
  status?: number;
  errorText?: string;
}

export interface ReplayDomEntry {
  id: string;
  ts: string;
  nodeCount: number;
}

export interface ReplayScreenshotEntry {
  id: string;
  ts: string;
  label: string;
  src: string;
}

export function ReplayTabs(props: {
  consoleEntries: ReplayConsoleEntry[];
  networkEntries: ReplayNetworkEntry[];
  domEntries: ReplayDomEntry[];
  screenshots: ReplayScreenshotEntry[];
}) {
  const [tab, setTab] = useState<TabId>("console");

  const tabs = useMemo(
    () =>
      [
        { id: "console" as const, label: `Console (${props.consoleEntries.length})` },
        { id: "network" as const, label: `Network (${props.networkEntries.length})` },
        { id: "dom" as const, label: `DOM (${props.domEntries.length})` },
        {
          id: "screenshots" as const,
          label: `Screenshots (${props.screenshots.length})`,
        },
      ] as const,
    [props],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 border-b border-zinc-200 pb-2">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={
              tab === item.id
                ? "rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white"
                : "rounded-md px-3 py-1.5 text-sm font-medium text-zinc-600 hover:bg-zinc-100"
            }
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "console" ? (
        <ul className="max-h-[28rem] space-y-1 overflow-auto font-mono text-xs">
          {props.consoleEntries.length === 0 ? (
            <li className="text-zinc-400">No console events</li>
          ) : (
            props.consoleEntries.map((entry) => (
              <li key={entry.id}>
                <span className="text-zinc-400">{entry.ts}</span>{" "}
                <span className="uppercase text-zinc-500">[{entry.level}]</span>{" "}
                {entry.text}
              </li>
            ))
          )}
        </ul>
      ) : null}

      {tab === "network" ? (
        <ul className="max-h-[28rem] space-y-1 overflow-auto font-mono text-xs">
          {props.networkEntries.length === 0 ? (
            <li className="text-zinc-400">No network events</li>
          ) : (
            props.networkEntries.map((entry) => (
              <li key={entry.id}>
                <span className="text-zinc-400">{entry.ts}</span> {entry.phase}{" "}
                {entry.method ?? ""} {entry.url ?? ""}{" "}
                {entry.status != null ? `(${entry.status})` : ""}{" "}
                {entry.errorText ?? ""}
              </li>
            ))
          )}
        </ul>
      ) : null}

      {tab === "dom" ? (
        <ul className="max-h-[28rem] space-y-2 overflow-auto text-sm">
          {props.domEntries.length === 0 ? (
            <li className="text-zinc-400">No DOM snapshots</li>
          ) : (
            props.domEntries.map((entry) => (
              <li key={entry.id} className="font-mono text-xs">
                {entry.ts} · {entry.nodeCount} nodes · id {entry.id}
              </li>
            ))
          )}
        </ul>
      ) : null}

      {tab === "screenshots" ? (
        <div className="flex flex-wrap gap-3">
          {props.screenshots.length === 0 ? (
            <p className="text-sm text-zinc-400">No screenshots</p>
          ) : (
            props.screenshots.map((shot) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={shot.id}
                src={shot.src}
                alt={shot.label}
                className="max-h-56 rounded border border-zinc-200"
              />
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
