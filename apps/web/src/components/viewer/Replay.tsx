"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Comment, PangashEvent, Recording } from "@pangash/schema";
import { AnnotationLayer } from "@/components/annotation";
import { IntegrationsMenu } from "@/components/integrations/IntegrationsMenu";
import { formatClock, mediaTimeMs, seekSeconds } from "@/lib/viewer/clock";
import { toCurl } from "@/lib/viewer/curl";
import { describeSteps, stepsMarkdown } from "@/lib/viewer/steps";

type Tab = "info" | "console" | "network" | "actions" | "comments";

export function Replay({ initial }: { initial: Recording }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [recording, setRecording] = useState(initial);
  const [events, setEvents] = useState<PangashEvent[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [tab, setTab] = useState<Tab>("console");
  const [t, setT] = useState(0);
  const [follow, setFollow] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [editToken, setEditToken] = useState("");
  const [note, setNote] = useState("");
  const [commentBody, setCommentBody] = useState("");
  const [author, setAuthor] = useState("");

  const segment = recording.video?.segments[0];
  const startOffset = segment?.startOffsetMs ?? 0;

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const token = hash.get("edit") || sessionStorage.getItem(`pangash-edit:${recording.id}`) || "";
    if (token) {
      sessionStorage.setItem(`pangash-edit:${recording.id}`, token);
      setEditToken(token);
    }
    setAuthor(localStorage.getItem("pangash-author") || "");
  }, [recording.id]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const all: PangashEvent[] = [];
      let after: number | undefined;
      for (let page = 0; page < 20; page += 1) {
        const query = new URLSearchParams({ limit: "2000" });
        if (after !== undefined) query.set("after", String(after));
        const response = await fetch(`/api/v1/recordings/${recording.id}/events?${query}`);
        if (!response.ok) break;
        const body = (await response.json()) as { events: PangashEvent[]; nextAfterSeq: number | null };
        all.push(...body.events);
        if (!body.nextAfterSeq) break;
        after = body.nextAfterSeq;
      }
      if (!cancelled) setEvents(all.sort((a, b) => a.t - b.t || a.seq - b.seq));
    })();
    return () => {
      cancelled = true;
    };
  }, [recording.id, recording.status]);

  useEffect(() => {
    if (recording.status !== "recording" && recording.status !== "processing") return;
    const timer = window.setInterval(() => {
      void fetch(`/api/v1/recordings/${recording.id}`)
        .then((response) => response.json())
        .then((body: Recording) => setRecording(body));
    }, 2000);
    return () => window.clearInterval(timer);
  }, [recording.id, recording.status]);

  useEffect(() => {
    void fetch(`/api/v1/recordings/${recording.id}/comments`)
      .then((response) => response.json())
      .then((body: { comments?: Comment[] }) => setComments(body.comments ?? []));
  }, [recording.id]);

  const steps = useMemo(() => describeSteps(events), [events]);
  const network = events.filter((event) => event.type === "network");
  const consoleEvents = events.filter((event) => event.type === "console" || event.type === "error");
  const active = events.filter((event) => event.t <= t).at(-1);

  function seek(next: number) {
    setT(next);
    const video = videoRef.current;
    if (video) video.currentTime = seekSeconds(next, startOffset);
  }

  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    setNote("Copied");
  }

  async function postComment() {
    if (!commentBody.trim() || !author.trim()) return;
    localStorage.setItem("pangash-author", author);
    const response = await fetch(`/api/v1/recordings/${recording.id}/comments`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ t, authorName: author, body: commentBody }),
    });
    if (!response.ok) {
      setNote("Comment was not saved");
      return;
    }
    setCommentBody("");
    const created = (await response.json()) as Comment;
    setComments((current) => [...current, created]);
  }

  const shot = recording.screenshots[0];

  return (
    <main className="mx-auto grid w-full max-w-6xl flex-1 gap-4 px-4 py-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
      <section className="flex flex-col gap-3">
        <header className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold">{recording.title || recording.id}</h1>
          <span className="rounded bg-zinc-200 px-2 py-0.5 text-xs dark:bg-zinc-800">{recording.source}</span>
          <span className="rounded bg-zinc-200 px-2 py-0.5 text-xs dark:bg-zinc-800">{recording.status}</span>
          <span className="text-sm text-zinc-500">{formatClock(recording.durationMs)}</span>
          <button type="button" className="rounded border px-2 py-1 text-sm" onClick={() => void copy(`${location.origin}/r/${recording.id}`)}>
            Copy link
          </button>
          <button type="button" className="rounded border px-2 py-1 text-sm" onClick={() => void copy(`Use the Pangash MCP: investigate ${location.origin}/r/${recording.id}`)}>
            Copy MCP prompt
          </button>
          <IntegrationsMenu />
        </header>
        {note ? <p className="text-sm text-zinc-500">{note}</p> : null}
        {segment ? (
          <video
            ref={videoRef}
            className="w-full rounded bg-black"
            src={segment.asset.url}
            poster={segment.poster?.url}
            controls
            onTimeUpdate={(event) => setT(mediaTimeMs(startOffset, event.currentTarget.currentTime))}
          />
        ) : shot ? (
          <div className="relative">
            <img src={shot.asset.url} alt="" className="w-full rounded" />
            <AnnotationLayer />
          </div>
        ) : (
          <p className="rounded border p-6 text-sm">No video yet. Events are listed on the right.</p>
        )}
        <div className="flex flex-wrap gap-1">
          {events
            .filter((event) => event.type === "error" || event.type === "action" || event.type === "navigation" || (event.type === "network" && (event.phase === "failed" || (event.status ?? 0) >= 400)))
            .slice(0, 80)
            .map((event) => (
              <button
                key={event.seq}
                type="button"
                title={event.type}
                className={`h-3 w-3 rounded-full ${markerColor(event)}`}
                style={{ marginLeft: `${recording.durationMs ? (event.t / recording.durationMs) * 4 : 0}px` }}
                onClick={() => {
                  seek(event.t);
                  if (event.type === "network") setTab("network");
                  if (event.type === "console" || event.type === "error") setTab("console");
                  if (event.type === "action" || event.type === "navigation") setTab("actions");
                }}
              />
            ))}
        </div>
        <p className="font-mono text-sm">t {formatClock(t)}</p>
      </section>
      <section className="flex min-h-96 flex-col rounded border border-zinc-200 dark:border-zinc-800">
        <div className="flex flex-wrap gap-1 border-b p-2">
          {(["info", "console", "network", "actions", "comments"] as Tab[]).map((name) => (
            <button key={name} type="button" className={`rounded px-2 py-1 text-sm ${tab === name ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950" : ""}`} onClick={() => setTab(name)}>
              {name} {countFor(name, recording, comments.length)}
            </button>
          ))}
          <button type="button" className="ml-auto text-sm" onClick={() => setFollow((value) => !value)}>
            Follow {follow ? "on" : "off"}
          </button>
        </div>
        <div className="max-h-[70vh] overflow-auto p-2 text-sm">
          {tab === "info" ? <Info recording={recording} /> : null}
          {tab === "console"
            ? consoleEvents.map((event) => (
                <button key={event.seq} type="button" className={`block w-full rounded px-2 py-1 text-left ${active?.seq === event.seq && follow ? "bg-amber-100 dark:bg-amber-950" : ""}`} onClick={() => seek(event.t)}>
                  <span className="font-mono text-zinc-500">{formatClock(event.t)}</span> {event.type === "console" ? event.text : event.message}
                </button>
              ))
            : null}
          {tab === "network"
            ? network.map((event) => (
                <div key={event.seq}>
                  <button type="button" className="grid w-full grid-cols-[4rem_3rem_1fr_4rem] gap-2 px-2 py-1 text-left" onClick={() => { setSelected(event.seq); seek(event.t); }}>
                    <span>{event.method}</span>
                    <span>{event.status ?? event.phase}</span>
                    <span className="truncate">{pathOf(event.url)}</span>
                    <span>{event.timing.durationMs ?? ""}</span>
                  </button>
                  {selected === event.seq ? <NetworkDetail event={event} onCopy={(text) => void copy(text)} /> : null}
                </div>
              ))
            : null}
          {tab === "actions" ? (
            <div>
              <button type="button" className="mb-2 rounded border px-2 py-1" onClick={() => void copy(stepsMarkdown(steps))}>
                Copy steps
              </button>
              {steps.map((step) => (
                <button key={step.seq} type="button" className="block w-full px-2 py-1 text-left" onClick={() => seek(step.t)}>
                  <span className="font-mono text-zinc-500">{formatClock(step.t)}</span> {step.actor === "agent" ? "agent " : ""}
                  {step.text}
                </button>
              ))}
            </div>
          ) : null}
          {tab === "comments" ? (
            <div className="flex flex-col gap-2">
              {comments.map((comment) => (
                <button key={comment.id} type="button" className="text-left" onClick={() => comment.t !== null && seek(comment.t)}>
                  <strong>{comment.authorName}</strong> {comment.t === null ? "" : formatClock(comment.t)} {comment.body}
                </button>
              ))}
              <input value={author} onChange={(event) => setAuthor(event.target.value)} placeholder="Name" className="rounded border px-2 py-1" />
              <textarea value={commentBody} onChange={(event) => setCommentBody(event.target.value)} placeholder={`Comment at ${formatClock(t)}`} className="rounded border px-2 py-1" />
              <button type="button" className="rounded bg-zinc-900 px-3 py-1 text-white dark:bg-zinc-100 dark:text-zinc-950" onClick={() => void postComment()}>
                Comment
              </button>
              {editToken ? <p className="text-xs text-zinc-500">Creator token is stored for this recording.</p> : null}
            </div>
          ) : null}
        </div>
      </section>
    </main>
  );
}

function Info({ recording }: { recording: Recording }) {
  return (
    <dl className="grid grid-cols-[8rem_1fr] gap-1">
      <dt>URL</dt><dd className="truncate">{recording.page.url}</dd>
      <dt>Browser</dt><dd>{recording.device.browser.name} {recording.device.browser.version}</dd>
      <dt>OS</dt><dd>{recording.device.os.name}</dd>
      <dt>Viewport</dt><dd>{recording.device.viewport.width}×{recording.device.viewport.height}</dd>
      <dt>Id</dt><dd className="truncate">{recording.id}</dd>
    </dl>
  );
}

function NetworkDetail({ event, onCopy }: { event: Extract<PangashEvent, { type: "network" }>; onCopy: (text: string) => void }) {
  const body = event.response?.body?.text || event.request.body?.text || "";
  return (
    <div className="mb-2 rounded bg-zinc-100 p-2 dark:bg-zinc-900">
      <p className="break-all">{event.url}</p>
      {event.redactions?.length ? <p>redacted: {event.redactions.join(", ")}</p> : null}
      <pre className="max-h-40 overflow-auto whitespace-pre-wrap">{body || "No inline body"}</pre>
      <button type="button" className="mr-2 underline" onClick={() => onCopy(toCurl({ method: event.method, url: event.url, headers: event.request.headers, body: event.request.body?.text }))}>
        Copy as cURL
      </button>
      {body ? (
        <button type="button" className="underline" onClick={() => onCopy(body)}>
          Copy response
        </button>
      ) : null}
    </div>
  );
}

function pathOf(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.pathname || url;
  } catch {
    return url;
  }
}

function markerColor(event: PangashEvent): string {
  if (event.type === "error" || (event.type === "console" && event.level === "error")) return "bg-red-600";
  if (event.type === "network" && (event.phase === "failed" || (event.status ?? 0) >= 400)) return "bg-orange-500";
  if (event.type === "action") return "bg-blue-600";
  return "bg-zinc-400";
}

function countFor(tab: Tab, recording: Recording, commentCount: number): string {
  if (tab === "console") return String(recording.counts.console + recording.counts.errors);
  if (tab === "network") return String(recording.counts.network);
  if (tab === "actions") return String(recording.counts.actions + recording.counts.navigations);
  if (tab === "comments") return String(commentCount);
  return "";
}
