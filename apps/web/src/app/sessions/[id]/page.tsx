import Link from "next/link";
import { notFound } from "next/navigation";
import { ReplayTabs } from "@/components/ReplayTabs";
import { ShareControls } from "@/components/ShareControls";
import {
  readConsole,
  readDomIndex,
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
  const domEntries = readDomIndex(id);
  const screenshots = readScreenshots(id);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-12">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-zinc-500 dark:text-zinc-400">
            Session replay
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            {session.title}
          </h1>
          <p className="mt-1 font-mono text-xs text-zinc-500 dark:text-zinc-400">
            {session.id}
          </p>
        </div>
        <div className="flex gap-3 text-sm text-zinc-700 dark:text-zinc-300">
          <Link href="/sessions" className="underline underline-offset-2">
            All
          </Link>
          <Link href="/sessions/new" className="underline underline-offset-2">
            New
          </Link>
        </div>
      </div>

      <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="text-zinc-500 dark:text-zinc-400">Status</dt>
        <dd className="uppercase tracking-wide text-zinc-900 dark:text-zinc-100">
          {session.status}
        </dd>
        <dt className="text-zinc-500 dark:text-zinc-400">Target</dt>
        <dd className="break-all font-mono text-xs text-zinc-900 dark:text-zinc-100">
          {session.targetUrl}
        </dd>
        <dt className="text-zinc-500 dark:text-zinc-400">Artifacts</dt>
        <dd className="text-zinc-900 dark:text-zinc-100">
          console {session.artifacts.console} · network {session.artifacts.network} ·
          screenshots {session.artifacts.screenshots} · dom {session.artifacts.dom}
        </dd>
      </dl>

      {session.sandboxViewUrl ? (
        <p className="text-sm text-zinc-700 dark:text-zinc-300">
          Open sandbox CDP:{" "}
          <a
            href={`${session.sandboxViewUrl}/json/version`}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-zinc-950 underline underline-offset-2 dark:text-zinc-100"
          >
            {session.sandboxViewUrl}/json/version
          </a>
        </p>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-medium text-zinc-950 dark:text-zinc-50">
          Replay
        </h2>
        <ReplayTabs
          consoleEntries={consoleEntries}
          networkEntries={networkEntries}
          domEntries={domEntries}
          screenshots={screenshots.map((shot) => ({
            ...shot,
            src: `/api/sessions/${id}/screenshots/${shot.id}`,
          }))}
        />
      </section>

      <ShareControls sessionId={id} />
    </main>
  );
}
