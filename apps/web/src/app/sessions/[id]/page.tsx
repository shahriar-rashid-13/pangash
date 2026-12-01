import Link from "next/link";
import { notFound } from "next/navigation";
import {
  readConsole,
  readNetwork,
  readScreenshots,
} from "@/lib/artifacts/store";
import { getSessionPublic } from "@/lib/sessions/service";


export default async function SessionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = getSessionPublic(id);
  if (!session) notFound();

  const consoleEntries = readConsole(id);
  const networkEntries = readNetwork(id);
  const screenshots = readScreenshots(id);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-12">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-zinc-500">
            Session
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">{session.title}</h1>
          <p className="mt-1 font-mono text-xs text-zinc-500">{session.id}</p>
        </div>
        <div className="flex gap-3 text-sm">
          <Link href="/sessions" className="underline underline-offset-2">
            All
          </Link>
          <Link href="/sessions/new" className="underline underline-offset-2">
            New
          </Link>
        </div>
      </div>

      <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="text-zinc-500">Status</dt>
        <dd className="uppercase tracking-wide">{session.status}</dd>
        <dt className="text-zinc-500">Target</dt>
        <dd className="break-all font-mono text-xs">{session.targetUrl}</dd>
        <dt className="text-zinc-500">CDP</dt>
        <dd className="font-mono">{session.cdpPort ?? "—"}</dd>
        <dt className="text-zinc-500">Artifacts</dt>
        <dd>
          console {session.artifacts.console} · network {session.artifacts.network} ·
          screenshots {session.artifacts.screenshots} · dom {session.artifacts.dom}
        </dd>
      </dl>

      {session.sandboxViewUrl ? (
        <p className="text-sm">
          Open sandbox CDP:{" "}
          <a
            href={`${session.sandboxViewUrl}/json/version`}
            target="_blank"
            rel="noreferrer"
            className="font-mono underline underline-offset-2"
          >
            {session.sandboxViewUrl}/json/version
          </a>
        </p>
      ) : null}

      <section>
        <h2 className="text-lg font-medium">Console</h2>
        <ul className="mt-3 max-h-64 space-y-1 overflow-auto font-mono text-xs">
          {consoleEntries.length === 0 ? (
            <li className="text-zinc-400">No console events</li>
          ) : (
            consoleEntries.map((e) => (
              <li key={e.id}>
                [{e.level}] {e.text}
              </li>
            ))
          )}
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-medium">Network</h2>
        <ul className="mt-3 max-h-64 space-y-1 overflow-auto font-mono text-xs">
          {networkEntries.length === 0 ? (
            <li className="text-zinc-400">No network events</li>
          ) : (
            networkEntries.map((e) => (
              <li key={e.id}>
                {e.phase} {e.method} {e.url} {e.status ?? e.errorText ?? ""}
              </li>
            ))
          )}
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-medium">Screenshots</h2>
        <div className="mt-3 flex flex-wrap gap-3">
          {screenshots.length === 0 ? (
            <p className="text-sm text-zinc-400">No screenshots</p>
          ) : (
            screenshots.map((shot) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={shot.id}
                src={`/api/sessions/${id}/screenshots/${shot.id}`}
                alt={shot.label}
                className="max-h-48 rounded border border-zinc-200"
              />
            ))
          )}
        </div>
      </section>
    </main>
  );
}
