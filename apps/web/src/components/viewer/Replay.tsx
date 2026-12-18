"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Comment, NetworkEvent, PangashEvent, Recording } from "@pangash/schema";
import { AnnotationLayer } from "@/components/annotation";
import { IntegrationsMenu } from "@/components/integrations/IntegrationsMenu";
import { formatClock, mediaTimeMs, seekSeconds } from "@/lib/viewer/clock";
import { toCurl } from "@/lib/viewer/curl";
import { describeSteps, stepsMarkdown } from "@/lib/viewer/steps";

type Tab = "info" | "console" | "network" | "actions" | "comments";
type NetFilter = "all" | "fetch" | "doc" | "js" | "css" | "media" | "font" | "ws" | "other";

const NET_FILTERS: { id: NetFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "fetch", label: "Fetch" },
  { id: "doc", label: "Doc" },
  { id: "js", label: "JS" },
  { id: "css", label: "CSS" },
  { id: "media", label: "Media" },
  { id: "font", label: "Font" },
  { id: "ws", label: "WS" },
  { id: "other", label: "Other" },
];

export function Replay({ initial }: { initial: Recording }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [recording, setRecording] = useState(initial);
  const [events, setEvents] = useState<PangashEvent[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [tab, setTab] = useState<Tab>("network");
  const [t, setT] = useState(0);
  const [follow, setFollow] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [editToken, setEditToken] = useState("");
  const [note, setNote] = useState("");
  const [commentBody, setCommentBody] = useState("");
  const [author, setAuthor] = useState("");
  const [netFilter, setNetFilter] = useState<NetFilter>("all");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [wide, setWide] = useState(false);
  const [rawJson, setRawJson] = useState(false);
  const [publicBase, setPublicBase] = useState<string | null>(null);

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
        const params = new URLSearchParams({ limit: "2000" });
        if (after !== undefined) params.set("after", String(after));
        const response = await fetch(`/api/v1/recordings/${recording.id}/events?${params}`, {
          headers: { "ngrok-skip-browser-warning": "1" },
        });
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

  // `pangash run --share` sets PANGASH_PUBLIC_URL on the server; the health route reports it so
  // links copied from localhost still point at the tunnel without a rebuild.
  useEffect(() => {
    let cancelled = false;
    void fetch("/api/v1/health", { headers: { "ngrok-skip-browser-warning": "1" } })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { publicUrl?: string | null } | null) => {
        if (!cancelled && body?.publicUrl) setPublicBase(body.publicUrl.replace(/\/$/, ""));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void fetch(`/api/v1/recordings/${recording.id}/comments`)
      .then((response) => response.json())
      .then((body: { comments?: Comment[] }) => setComments(body.comments ?? []));
  }, [recording.id]);

  const steps = useMemo(() => describeSteps(events), [events]);
  const network = events.filter((event): event is NetworkEvent => event.type === "network");
  const consoleEvents = events.filter((event) => event.type === "console" || event.type === "error");
  const markers = events.filter(
    (event) =>
      event.type === "error" ||
      event.type === "action" ||
      event.type === "navigation" ||
      event.type === "marker" ||
      (event.type === "network" && (event.phase === "failed" || (event.status ?? 0) >= 400)),
  );
  const needle = query.trim().toLowerCase();
  const visibleNetwork = network.filter((event) => {
    if (netFilter !== "all" && netBucket(event) !== netFilter) return false;
    if (errorsOnly && event.phase !== "failed" && (event.status ?? 0) < 400) return false;
    if (!needle) return true;
    return `${event.method} ${event.url} ${event.host} ${event.status ?? ""}`.toLowerCase().includes(needle);
  });
  const maxDuration = Math.max(1, ...visibleNetwork.map((event) => event.timing.durationMs ?? 0));
  const selectedEvent = network.find((event) => event.seq === selected);
  const bucketCount = (id: NetFilter) => id === "all" ? network.length : network.filter((event) => netBucket(event) === id).length;
  const active = events.filter((event) => event.t <= t).at(-1);
  const shot = recording.screenshots[0];

  function seek(next: number) {
    setT(next);
    const video = videoRef.current;
    if (video) video.currentTime = seekSeconds(next, startOffset);
  }

  function shareBase() {
    return publicBase || window.location.origin;
  }

  function mcpPrompt() {
    const base = shareBase();
    return [
      `Use the Pangash MCP to investigate this bug recording.`,
      `Replay: ${base}/r/${recording.id}`,
      `MCP endpoint: ${base}/api/mcp (header: Authorization: Bearer <MCP_TOKEN>)`,
      `Recording id: ${recording.id}`,
      `Call get_recording, get_console_logs, get_network_requests and get_user_events with recording "${recording.id}", then explain what failed and propose a fix.`,
    ].join("\n");
  }

  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    setNote("Copied");
    window.setTimeout(() => setNote(""), 1600);
  }

  const unfinished = recording.status === "recording" && Date.now() - recording.startedAtEpochMs > 60_000;

  async function finishRecording() {
    const response = await fetch(`/api/v1/recordings/${recording.id}/finalize`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(editToken ? { "x-edit-token": editToken } : {}) },
      body: JSON.stringify({
        endedAtEpochMs: Date.now(),
        durationMs: Math.max(recording.durationMs, events.at(-1)?.t ?? 0),
      }),
    });
    if (!response.ok) {
      setNote("Could not finish the recording. Open it from the Library or the extension link.");
      return;
    }
    setRecording((await response.json()) as Recording);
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

  return (
    <main
      className={`mx-auto grid w-full flex-1 gap-5 px-6 py-5 transition-[grid-template-columns,max-width,height] duration-500 ease-in-out ${wide ? "min-h-0 max-w-none overflow-hidden lg:grid-cols-[minmax(200px,240px)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]" : "max-w-6xl lg:grid-cols-[minmax(0,1.05fr)_minmax(380px,0.95fr)]"}`}
    >
      <section className={`flex flex-col gap-3 ${wide ? "min-h-0 overflow-auto" : ""}`}>
        <header className="flex flex-wrap items-center gap-2">
          <h1 className="max-w-full truncate text-lg font-semibold tracking-tight">{recording.title || recording.page.url}</h1>
          <Pill tone="sky">{recording.source}</Pill>
          <Pill tone={recording.status === "ready" ? "emerald" : recording.status === "failed" ? "rose" : "amber"}>{recording.status}</Pill>
          <span className="font-mono text-xs text-zinc-500">{formatClock(recording.durationMs)}</span>
        </header>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium shadow-sm hover:border-teal-300 dark:border-zinc-700 dark:bg-zinc-900" onClick={() => void copy(`${shareBase()}/r/${recording.id}`)}>
            Copy link
          </button>
          <button type="button" className="rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium shadow-sm hover:border-teal-300 dark:border-zinc-700 dark:bg-zinc-900" onClick={() => void copy(mcpPrompt())}>
            Copy MCP prompt
          </button>
          <IntegrationsMenu />
          {note ? <span className="self-center text-xs text-teal-700 dark:text-teal-300">{note}</span> : null}
        </div>
        {unfinished ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
            <span>This recording was never finished, so the video may be missing.</span>
            <button type="button" className="rounded-full bg-amber-600 px-3 py-1 text-xs font-medium text-white hover:bg-amber-700" onClick={() => void finishRecording()}>
              Finish recording
            </button>
          </div>
        ) : null}
        {segment ? (
          <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-950 shadow-sm dark:border-zinc-800">
            <video
              ref={videoRef}
              className="aspect-video w-full bg-black"
              src={segment.asset.url}
              poster={segment.poster?.url}
              controls
              onTimeUpdate={(event) => setT(mediaTimeMs(startOffset, event.currentTarget.currentTime))}
            />
          </div>
        ) : shot ? (
          <div className="relative overflow-hidden rounded-2xl border border-zinc-200 shadow-sm dark:border-zinc-800">
            <img src={shot.asset.url} alt="" className="w-full" />
            <AnnotationLayer />
          </div>
        ) : (
          <p className="rounded-2xl border border-dashed border-zinc-300 p-6 text-sm text-zinc-500 dark:border-zinc-700">No video yet. Events are listed on the right.</p>
        )}
        <div className="relative h-8 rounded-full bg-zinc-200/80 dark:bg-zinc-800">
          <div
            className="absolute top-0 h-full rounded-full bg-teal-500/30"
            style={{ width: `${recording.durationMs ? Math.min(100, (t / recording.durationMs) * 100) : 0}%` }}
          />
          {markers.slice(0, 120).map((event) => (
            <button
              key={event.seq}
              type="button"
              title={`${event.type} ${formatClock(event.t)}`}
              className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white dark:ring-zinc-900 ${markerColor(event)}`}
              style={{ left: `${recording.durationMs ? Math.min(100, (event.t / recording.durationMs) * 100) : 0}%` }}
              onClick={() => openEvent(event, setTab, seek)}
            />
          ))}
        </div>
        <p className="font-mono text-xs text-zinc-500">t {formatClock(t)}</p>
        {wide ? null : (
          <CommentBox
            comments={comments}
            author={author}
            body={commentBody}
            t={t}
            editToken={editToken}
            onAuthor={setAuthor}
            onBody={setCommentBody}
            onSeek={seek}
            onPost={() => void postComment()}
          />
        )}
      </section>

      <section className={`flex min-h-0 flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm transition-[height,max-height] duration-500 ease-in-out dark:border-zinc-800 dark:bg-zinc-900 ${wide ? "h-full" : "h-[calc(100dvh-7.5rem)] min-h-[28rem]"}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-4 py-2.5 dark:border-zinc-800">
          <h2 className="text-sm font-semibold">DevTools</h2>
          <span className="flex shrink-0 flex-wrap gap-1.5">
            <ReplayToolbarToggle active={wide} onClick={() => setWide((value) => !value)}>
              {wide ? "Split view" : "Widen"}
            </ReplayToolbarToggle>
            <ReplayToolbarToggle active={follow} onClick={() => setFollow((value) => !value)}>
              Follow {follow ? "on" : "off"}
            </ReplayToolbarToggle>
          </span>
        </div>
        <div className="flex flex-wrap gap-1 border-b border-zinc-100 px-3 py-2 dark:border-zinc-800">
          {(["info", "console", "network", "actions", "comments"] as Tab[]).map((name) => (
            <button
              key={name}
              type="button"
              className={`rounded-full px-2.5 py-1 text-xs font-medium capitalize ${tab === name ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950" : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"}`}
              onClick={() => setTab(name)}
            >
              {name}
              <span className="ml-1 opacity-70">{countFor(name, recording, comments.length)}</span>
            </button>
          ))}
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {tab === "info" ? <Info recording={recording} /> : null}
          {tab === "console" ? (
            <ul className="min-h-0 flex-1 overflow-auto">
              {consoleEvents
                .filter((event) => !needle || textOf(event).toLowerCase().includes(needle))
                .map((event) => (
                  <li key={event.seq}>
                    <button type="button" className={`grid w-full grid-cols-[4.5rem_1fr] gap-2 px-3 py-1.5 text-left text-sm ${rowTone(event)} ${active?.seq === event.seq && follow ? "ring-1 ring-inset ring-teal-400" : ""}`} onClick={() => seek(event.t)}>
                      <span className="font-mono text-[11px] text-zinc-500">{formatClock(event.t)}</span>
                      <span className="whitespace-pre-wrap break-words">{textOf(event)}</span>
                    </button>
                  </li>
                ))}
            </ul>
          ) : null}
          {tab === "network" ? (
            <div className={`flex min-h-0 flex-1 flex-col overflow-hidden transition-[grid-template-columns] duration-500 ease-in-out ${wide ? "lg:grid lg:grid-cols-[minmax(280px,0.9fr)_minmax(320px,1.1fr)] lg:grid-rows-1" : ""}`}>
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <div className="flex flex-wrap items-center gap-1 border-b border-zinc-100 px-2 py-2 dark:border-zinc-800">
                  <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter" className="mr-1 w-28 rounded-full border border-zinc-200 bg-zinc-50 px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-950" />
                  {NET_FILTERS.map((filter) => (
                    <button key={filter.id} type="button" className={`rounded-full px-2 py-0.5 text-[11px] ${netFilter === filter.id ? "bg-sky-600 text-white" : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"}`} onClick={() => setNetFilter((current) => current === filter.id && filter.id !== "all" ? "all" : filter.id)}>
                      {filter.label} {bucketCount(filter.id)}
                    </button>
                  ))}
                  <button type="button" className={`rounded-full px-2 py-0.5 text-[11px] ${errorsOnly ? "bg-rose-600 text-white" : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"}`} onClick={() => setErrorsOnly((value) => !value)}>
                    Errors
                  </button>
                </div>
                <div className="min-h-0 flex-1 overflow-auto">
                  <div className="grid grid-cols-[3.2rem_2.6rem_minmax(0,1fr)_3.2rem_5.5rem] gap-2 px-3 py-1 text-[10px] font-medium uppercase tracking-wide text-zinc-400">
                    <span>Method</span><span>Status</span><span>Name</span><span>Time</span><span>Waterfall</span>
                  </div>
                  {visibleNetwork.map((event) => (
                    <Fragment key={event.seq}>
                    <button
                      type="button"
                      className={`grid w-full grid-cols-[3.2rem_2.6rem_minmax(0,1fr)_3.2rem_5.5rem] items-center gap-2 px-3 py-1.5 text-left text-xs ${selected === event.seq ? "bg-zinc-100 dark:bg-zinc-800" : ""} ${active?.seq === event.seq && follow ? "bg-teal-50 dark:bg-teal-950/40" : ""}`}
                      onClick={() => { setSelected(event.seq); seek(event.t); }}
                    >
                      <span className={`font-semibold ${methodTone(event.method)}`}>{event.method}</span>
                      <span className={`font-mono ${statusTone(event)}`}>{event.status ?? event.phase}</span>
                      <span className="truncate" title={event.url}>{nameOf(event.url)}</span>
                      <span className="font-mono text-zinc-500">{event.timing.durationMs ?? ""}</span>
                      <Waterfall event={event} max={maxDuration} />
                    </button>
                    {!wide && selected === event.seq && selectedEvent ? (
                      <div className="pg-fade-up border-b border-zinc-100 bg-zinc-50/60 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950/40">
                        <NetworkDetail event={event} raw={rawJson} onRaw={setRawJson} onCopy={(text) => void copy(text)} compact />
                      </div>
                    ) : null}
                  </Fragment>
                ))}
                  {visibleNetwork.length === 0 ? <p className="px-3 py-4 text-xs text-zinc-500">No {netFilter === "all" ? "" : `${netFilter} `}requests match. Click the active chip to show all {network.length}.</p> : null}
                </div>
              </div>
              {wide ? (
                <div className="pg-fade-up flex min-h-[16rem] flex-1 flex-col overflow-hidden border-t border-zinc-100 lg:min-h-0 lg:border-l lg:border-t-0 dark:border-zinc-800">
                  {selectedEvent ? <NetworkDetail event={selectedEvent} raw={rawJson} onRaw={setRawJson} onCopy={(text) => void copy(text)} /> : <p className="p-3 text-xs text-zinc-500">Select a request. Its headers and body scroll here, separate from the list.</p>}
                </div>
              ) : null}
            </div>
          ) : null}
          {tab === "actions" ? (
            <div className="min-h-0 flex-1 overflow-auto">
              <div className="flex justify-end px-3 py-2">
                <button type="button" className="rounded-full border border-zinc-200 px-2 py-1 text-xs dark:border-zinc-700" onClick={() => void copy(stepsMarkdown(steps))}>
                  Copy steps
                </button>
              </div>
              <ul>
                {steps.map((step) => (
                  <li key={step.seq}>
                    <button type="button" className={`grid w-full grid-cols-[4.5rem_1fr] gap-2 px-3 py-1.5 text-left text-sm ${stepTone(step.text)}`} onClick={() => seek(step.t)}>
                      <span className="font-mono text-[11px] text-zinc-500">{formatClock(step.t)}</span>
                      <span>{step.actor === "agent" ? "agent " : ""}{step.text}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {tab === "comments" ? (
            <div className="min-h-0 flex-1 overflow-auto p-3">
              <CommentBox comments={comments} author={author} body={commentBody} t={t} editToken={editToken} onAuthor={setAuthor} onBody={setCommentBody} onSeek={seek} onPost={() => void postComment()} />
            </div>
          ) : null}
        </div>
      </section>
    </main>
  );
}

function Info({ recording }: { recording: Recording }) {
  const rows = [
    ["URL", recording.page.url],
    ["Started", new Date(recording.startedAtEpochMs).toLocaleString()],
    ["Browser", `${recording.device.browser.name} ${recording.device.browser.version}`],
    ["OS", recording.device.os.name],
    ["Viewport", `${recording.device.viewport.width}×${recording.device.viewport.height} @${recording.device.viewport.dpr}x`],
    ["Language", recording.device.language],
    ["Timezone", recording.device.timezone],
    ["Id", recording.id],
  ];
  return (
    <dl className="min-h-0 flex-1 divide-y divide-zinc-100 overflow-auto dark:divide-zinc-800">
      {rows.map(([label, value]) => (
        <div key={label} className="grid grid-cols-[7rem_1fr] gap-3 px-3 py-2 text-sm">
          <dt className="text-zinc-500">{label}</dt>
          <dd className="truncate">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function CommentBox({
  comments,
  author,
  body,
  t,
  editToken,
  onAuthor,
  onBody,
  onSeek,
  onPost,
}: {
  comments: Comment[];
  author: string;
  body: string;
  t: number;
  editToken: string;
  onAuthor: (value: string) => void;
  onBody: (value: string) => void;
  onSeek: (t: number) => void;
  onPost: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="text-sm font-semibold">Comments</h2>
      {comments.length === 0 ? <p className="text-xs text-zinc-500">No comments yet.</p> : null}
      {comments.map((comment) => (
        <button key={comment.id} type="button" className="rounded-lg bg-zinc-50 px-2 py-1.5 text-left text-sm dark:bg-zinc-950" onClick={() => comment.t !== null && onSeek(comment.t)}>
          <strong className="text-teal-800 dark:text-teal-200">{comment.authorName}</strong>{" "}
          <span className="font-mono text-[11px] text-zinc-500">{comment.t === null ? "" : formatClock(comment.t)}</span>{" "}
          {comment.body}
        </button>
      ))}
      <input value={author} onChange={(event) => onAuthor(event.target.value)} placeholder="Name" className="rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-950" />
      <textarea value={body} onChange={(event) => onBody(event.target.value)} placeholder={`Comment at ${formatClock(t)}`} className="rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-950" />
      <button type="button" className="self-start rounded-full bg-teal-700 px-3 py-1 text-sm text-white" onClick={onPost}>
        Comment
      </button>
      {editToken ? <p className="text-xs text-zinc-500">Creator token is stored for this recording.</p> : null}
    </div>
  );
}

function NetworkDetail({ event, raw, onRaw, onCopy, compact = false }: { event: NetworkEvent; raw: boolean; onRaw: (value: boolean) => void; onCopy: (text: string) => void; compact?: boolean }) {
  const [part, setPart] = useState<"headers" | "request" | "response">("response");
  const responseText = event.response?.body?.text || "";
  const requestText = event.request.body?.text || "";
  const responseJson = parseJson(responseText);
  const requestJson = parseJson(requestText);
  return (
    <div className={compact ? "text-xs" : "flex h-full min-h-0 flex-col p-2 text-xs"}>
      <p className="break-all text-zinc-700 dark:text-zinc-200">{event.url}</p>
      <p className="mt-1 text-zinc-500">{event.method} {event.status ?? event.phase} · {event.resourceType} · {event.mimeType || event.response?.body?.mimeType || "no mime"}</p>
      {event.redactions?.length ? <p className="mt-1 text-rose-700 dark:text-rose-300">redacted: {event.redactions.join(", ")}</p> : null}
      <div className="mt-2 flex flex-wrap gap-1">
        {(["headers", "request", "response"] as const).map((name) => (
          <button key={name} type="button" className={`rounded-full px-2 py-0.5 capitalize ${part === name ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950" : "bg-zinc-100 dark:bg-zinc-800"}`} onClick={() => setPart(name)}>
            {name}
          </button>
        ))}
        <button type="button" className={`rounded-full px-2 py-0.5 ${raw ? "bg-amber-500 text-white" : "bg-zinc-100 dark:bg-zinc-800"}`} onClick={() => onRaw(!raw)}>
          Raw JSON {raw ? "on" : "off"}
        </button>
        <button type="button" className="rounded-full px-2 py-0.5 text-sky-800 underline dark:text-sky-200" onClick={() => onCopy(toCurl({ method: event.method, url: event.url, headers: event.request.headers, body: requestText }))}>
          Copy as cURL
        </button>
      </div>
      {part === "headers" ? (
        <div className={`mt-2 space-y-2 overflow-auto ${compact ? "max-h-72" : "min-h-0 flex-1"}`}>
          <HeaderList title="Response headers" headers={event.response?.headers} />
          <HeaderList title="Request headers" headers={event.request.headers} />
        </div>
      ) : null}
      {part === "request" ? <BodyView text={requestText} json={requestJson} raw={raw} omitted={event.request.body?.omittedReason} compact={compact} /> : null}
      {part === "response" ? <BodyView text={responseText} json={responseJson} raw={raw} omitted={event.response?.body?.omittedReason} compact={compact} /> : null}
    </div>
  );
}

function HeaderList({ title, headers }: { title: string; headers?: Record<string, string> }) {
  const rows = Object.entries(headers ?? {});
  return (
    <div>
      <p className="font-medium text-zinc-500">{title}</p>
      {rows.length === 0 ? <p className="text-zinc-400">None captured.</p> : null}
      <dl>
        {rows.map(([key, value]) => (
          <div key={key} className="grid grid-cols-[9rem_minmax(0,1fr)] gap-2 border-b border-zinc-100 py-1 dark:border-zinc-800">
            <dt className="truncate text-violet-700 dark:text-violet-300">{key}</dt>
            <dd className="break-all">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function BodyView({ text, json, raw, omitted, compact = false }: { text: string; json: unknown; raw: boolean; omitted?: string; compact?: boolean }) {
  const box = compact ? "mt-2 max-h-72 overflow-auto" : "mt-2 min-h-0 flex-1 overflow-auto";
  if (!text) return <p className="mt-2 text-zinc-500">{omitted ? `Body omitted (${omitted}).` : "No inline body."}</p>;
  if (raw || json === undefined) {
    return <pre className={`${box} whitespace-pre-wrap rounded-lg bg-zinc-50 p-2 dark:bg-zinc-950`}>{json === undefined ? text : JSON.stringify(json, null, 2)}</pre>;
  }
  return (
    <div className={`${box} rounded-lg bg-zinc-50 p-2 dark:bg-zinc-950`}>
      <JsonNode value={json} />
    </div>
  );
}

function JsonNode({ value, depth = 0 }: { value: unknown; depth?: number }) {
  if (Array.isArray(value)) {
    return (
      <ul className={depth ? "ml-3 border-l border-zinc-200 pl-2 dark:border-zinc-700" : ""}>
        {value.map((item, index) => (
          <li key={index} className="py-0.5">
            <span className="font-mono text-zinc-400">{index}</span> <JsonNode value={item} depth={depth + 1} />
          </li>
        ))}
      </ul>
    );
  }
  if (value && typeof value === "object") {
    return (
      <ul className={depth ? "ml-3 border-l border-zinc-200 pl-2 dark:border-zinc-700" : ""}>
        {Object.entries(value).map(([key, child]) => (
          <li key={key} className="py-0.5">
            <span className="font-medium text-violet-700 dark:text-violet-300">{key}</span>
            {child && typeof child === "object" ? <JsonNode value={child} depth={depth + 1} /> : <span>: <JsonPrimitive value={child} /></span>}
          </li>
        ))}
      </ul>
    );
  }
  return <JsonPrimitive value={value} />;
}

function JsonPrimitive({ value }: { value: unknown }) {
  const tone = typeof value === "string" ? "text-emerald-700 dark:text-emerald-300" : typeof value === "number" ? "text-sky-700 dark:text-sky-300" : "text-amber-700 dark:text-amber-300";
  return <span className={`break-all font-mono ${tone}`}>{JSON.stringify(value)}</span>;
}

function parseJson(text: string): unknown | undefined {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return undefined;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return undefined;
  }
}

const WATERFALL_PHASES = [
  { key: "queuedMs", label: "Queued", hint: "Waiting in the browser", color: "bg-zinc-300" },
  { key: "dnsMs", label: "DNS", hint: "Looking up the host", color: "bg-sky-400" },
  { key: "connectMs", label: "Connect", hint: "Opening the connection", color: "bg-amber-400" },
  { key: "tlsMs", label: "TLS", hint: "HTTPS handshake", color: "bg-violet-400" },
  { key: "sendMs", label: "Send", hint: "Sending the request", color: "bg-emerald-400" },
  { key: "waitMs", label: "Wait", hint: "Waiting for the first byte", color: "bg-orange-400" },
  { key: "receiveMs", label: "Receive", hint: "Downloading the body", color: "bg-teal-500" },
] as const;

const TIP_WIDTH = 320;
const TIP_CLOSE_DELAY_MS = 180;

function Waterfall({ event, max }: { event: NetworkEvent; max: number }) {
  const timing = event.timing;
  const barRef = useRef<HTMLSpanElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const [anchor, setAnchor] = useState<{ left: number; top: number; above: boolean } | null>(null);
  const [expanded, setExpanded] = useState(false);

  const phases = WATERFALL_PHASES.map((phase) => ({ ...phase, ms: timing[phase.key] ?? 0 }));
  const known = phases.reduce((sum, phase) => sum + phase.ms, 0);
  const total = timing.durationMs ?? known;

  function cancelClose() {
    if (closeTimer.current !== undefined) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = undefined;
    }
  }

  function open() {
    cancelClose();
    const box = barRef.current?.getBoundingClientRect();
    if (!box) return;
    // Open above the bar unless there is not enough room, then open below.
    const above = box.top > 360;
    setAnchor({
      left: Math.max(8, Math.min(box.left, window.innerWidth - TIP_WIDTH - 8)),
      top: above ? box.top - 6 : box.bottom + 6,
      above,
    });
  }

  function scheduleClose() {
    cancelClose();
    closeTimer.current = window.setTimeout(() => {
      setAnchor(null);
      setExpanded(false);
    }, TIP_CLOSE_DELAY_MS);
  }

  useEffect(() => {
    if (!anchor) return;
    const close = () => {
      setAnchor(null);
      setExpanded(false);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [anchor]);

  useEffect(() => cancelClose, []);

  return (
    <span ref={barRef} className="relative block h-2" onMouseEnter={open} onMouseLeave={scheduleClose}>
      <span className="flex h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
        {known > 0
          ? phases.map((phase) =>
              phase.ms ? <span key={phase.key} className={phase.color} style={{ width: `${(phase.ms / max) * 100}%` }} /> : null,
            )
          : <span className="bg-teal-500" style={{ width: `${(total / max) * 100}%` }} />}
      </span>
      {anchor
        ? createPortal(
            <div
              role="tooltip"
              className="pg-fade-up fixed z-50 rounded-xl border border-zinc-200 bg-white p-3 text-xs text-zinc-800 shadow-xl dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              style={{ left: anchor.left, top: anchor.top, width: TIP_WIDTH, transform: anchor.above ? "translateY(-100%)" : undefined }}
              onMouseEnter={cancelClose}
              onMouseLeave={scheduleClose}
              onClick={(click) => click.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">{event.method} {nameOf(event.url)}</p>
                  <p className="truncate text-[11px] text-zinc-500" title={event.url}>{event.url}</p>
                </div>
                <span className="shrink-0 font-mono">{event.status ?? event.phase}</span>
              </div>

              <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                {known > 0
                  ? phases.map((phase) =>
                      phase.ms ? <span key={phase.key} className={phase.color} style={{ width: `${(phase.ms / known) * 100}%` }} /> : null,
                    )
                  : <span className="w-full bg-teal-500" />}
              </div>

              <table className="mt-2 w-full">
                <tbody>
                  {phases.map((phase) => (
                    <tr key={phase.key} className="align-middle">
                      <td className="w-4 py-0.5"><span className={`block h-2.5 w-2.5 rounded-sm ${phase.color}`} /></td>
                      <td className="py-0.5 font-medium">{phase.label}</td>
                      <td className="py-0.5 text-zinc-500">{phase.hint}</td>
                      <td className="py-0.5 text-right font-mono">{known > 0 ? `${phase.ms} ms` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {known === 0 ? <p className="mt-1 text-[11px] text-zinc-500">Chrome reported only the total time for this request.</p> : null}

              <div className="mt-2 flex items-center justify-between border-t border-zinc-100 pt-2 dark:border-zinc-800">
                <span className="text-zinc-500">Total</span>
                <span className="font-mono font-semibold">{total} ms · starts at {formatClock(event.t)}</span>
              </div>

              <button
                type="button"
                className="mt-2 text-[11px] font-medium text-sky-700 hover:underline dark:text-sky-300"
                onClick={() => setExpanded((value) => !value)}
              >
                {expanded ? "Hide details" : "Show more details"}
              </button>
              {expanded ? (
                <dl className="pg-fade-up mt-2 grid grid-cols-[7rem_minmax(0,1fr)] gap-x-2 gap-y-1 text-[11px]">
                  <dt className="text-zinc-500">Protocol</dt><dd>{event.protocol ?? "unknown"}</dd>
                  <dt className="text-zinc-500">Resource</dt><dd>{event.resourceType}</dd>
                  <dt className="text-zinc-500">MIME</dt><dd className="break-all">{event.mimeType || event.response?.body?.mimeType || "none"}</dd>
                  <dt className="text-zinc-500">Transfer size</dt><dd>{event.transferSizeBytes !== undefined ? `${event.transferSizeBytes} bytes` : "unknown"}</dd>
                  <dt className="text-zinc-500">From cache</dt><dd>{event.fromCache ? "yes" : "no"}</dd>
                  <dt className="text-zinc-500">Initiator</dt><dd>{event.initiator?.type ?? "unknown"}{event.initiator?.url ? ` · ${event.initiator.url}` : ""}</dd>
                  {event.failure ? (
                    <>
                      <dt className="text-rose-600">Failure</dt><dd className="text-rose-700 dark:text-rose-300">{event.failure.errorText}</dd>
                    </>
                  ) : null}
                </dl>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}

function ReplayToolbarToggle({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`inline-flex h-7 items-center rounded-full border px-3 text-xs font-medium transition-colors ${
        active
          ? "border-teal-600 bg-teal-600 text-white shadow-sm dark:border-teal-500 dark:bg-teal-600"
          : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-600"
      }`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Pill({ children, tone }: { children: string; tone: "sky" | "emerald" | "amber" | "rose" }) {
  const tones = {
    sky: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
    emerald: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
    amber: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100",
    rose: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200",
  };
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${tones[tone]}`}>{children}</span>;
}

function openEvent(event: PangashEvent, setTab: (tab: Tab) => void, seek: (t: number) => void) {
  seek(event.t);
  if (event.type === "network") setTab("network");
  if (event.type === "console" || event.type === "error") setTab("console");
  if (event.type === "action" || event.type === "navigation" || event.type === "marker") setTab("actions");
}

function netBucket(event: NetworkEvent): NetFilter {
  const type = event.resourceType;
  const url = event.url.toLowerCase();
  const mime = `${event.mimeType || ""} ${event.response?.body?.mimeType || ""}`.toLowerCase();
  if (type === "websocket" || url.startsWith("ws:") || url.startsWith("wss:")) return "ws";
  if (type === "font" || mime.includes("font") || /\.(woff2?|ttf|otf)(\?|$)/.test(url)) return "font";
  if (type === "stylesheet" || mime.includes("text/css") || /\.css(\?|$)/.test(url)) return "css";
  if (type === "script" || mime.includes("javascript") || /\.m?js(\?|$)/.test(url)) return "js";
  if (type === "document" || mime.includes("text/html")) return "doc";
  if (type === "image" || type === "media" || mime.startsWith("image/") || url.startsWith("data:image") || /favicon|\.(png|jpe?g|gif|webp|svg|ico|mp4|webm)(\?|$)/.test(url)) return "media";
  if (type === "fetch" || type === "xhr" || event.method === "OPTIONS" || mime.includes("json")) return "fetch";
  return "other";
}

function nameOf(url: string): string {
  if (url.startsWith("data:image")) return "inline image";
  try {
    const parsed = new URL(url);
    const leaf = parsed.pathname.split("/").filter(Boolean).at(-1);
    return leaf || parsed.pathname || parsed.host;
  } catch {
    return url;
  }
}

function textOf(event: PangashEvent): string {
  if (event.type === "console") return event.text;
  if (event.type === "error") return event.message;
  return event.type;
}

function rowTone(event: PangashEvent): string {
  if (event.type === "error" || (event.type === "console" && event.level === "error")) return "bg-rose-50 text-rose-950 dark:bg-rose-950/40 dark:text-rose-100";
  if (event.type === "console" && event.level === "warn") return "bg-amber-50 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100";
  if (event.type === "console" && (event.level === "info" || event.level === "debug")) return "bg-sky-50/60 dark:bg-sky-950/20";
  return "";
}

function stepTone(text: string): string {
  if (text.startsWith("Navigated")) return "bg-sky-50/80 dark:bg-sky-950/30";
  if (text.startsWith("Typed")) return "bg-violet-50/80 dark:bg-violet-950/30";
  if (text.startsWith("Flag")) return "bg-amber-50 dark:bg-amber-950/30";
  return "";
}

function methodTone(method: string): string {
  if (method === "GET") return "text-sky-700 dark:text-sky-300";
  if (method === "POST") return "text-emerald-700 dark:text-emerald-300";
  if (method === "OPTIONS") return "text-zinc-500";
  return "text-violet-700 dark:text-violet-300";
}

function statusTone(event: NetworkEvent): string {
  if (event.phase === "failed" || (event.status ?? 0) >= 500) return "text-rose-600";
  if ((event.status ?? 0) >= 400) return "text-amber-600";
  if ((event.status ?? 0) >= 300) return "text-sky-600";
  if ((event.status ?? 0) >= 200) return "text-emerald-600";
  return "text-zinc-500";
}

function markerColor(event: PangashEvent): string {
  if (event.type === "error" || (event.type === "console" && event.level === "error")) return "bg-rose-600";
  if (event.type === "network" && (event.phase === "failed" || (event.status ?? 0) >= 400)) return "bg-orange-500";
  if (event.type === "action") return "bg-violet-600";
  if (event.type === "navigation") return "bg-sky-500";
  if (event.type === "marker") return "bg-amber-400";
  return "bg-zinc-400";
}

function countFor(tab: Tab, recording: Recording, commentCount: number): string {
  if (tab === "console") return String(recording.counts.console + recording.counts.errors);
  if (tab === "network") return String(recording.counts.network);
  if (tab === "actions") return String(recording.counts.actions + recording.counts.navigations);
  if (tab === "comments") return String(commentCount);
  return "";
}
