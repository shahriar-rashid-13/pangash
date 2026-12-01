import Link from "next/link";
import { notFound } from "next/navigation";
import { ReplayTabs } from "@/components/ReplayTabs";
import {
  readConsole,
  readDomIndex,
  readNetwork,
  readScreenshots,
} from "@/lib/artifacts/store";
import { getSessionPublic } from "@/lib/sessions/service";
import { resolveValidShare } from "@/lib/share/store";

export default async function ShareReplayPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const share = resolveValidShare(token);
  if (!share) notFound();

  const session = getSessionPublic(share.sessionId);
  if (!session) notFound();

  const consoleEntries = readConsole(session.id);
  const networkEntries = readNetwork(session.id);
  const domEntries = readDomIndex(session.id);
  const screenshots = readScreenshots(session.id);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-12">
      <div>
        <p className="text-sm font-medium uppercase tracking-[0.2em] text-zinc-500 dark:text-zinc-400">
          Pangash · shared replay
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          {session.title}
        </h1>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          Read-only evidence. Host filesystem and secrets stay outside the sandbox.
        </p>
        {share.expiresAt ? (
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Expires {new Date(share.expiresAt).toLocaleString()}
          </p>
        ) : null}
      </div>

      <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="text-zinc-500 dark:text-zinc-400">Target</dt>
        <dd className="break-all font-mono text-xs text-zinc-900 dark:text-zinc-100">
          {session.targetUrl}
        </dd>
        <dt className="text-zinc-500 dark:text-zinc-400">Status</dt>
        <dd className="uppercase tracking-wide text-zinc-900 dark:text-zinc-100">
          {session.status}
        </dd>
        <dt className="text-zinc-500 dark:text-zinc-400">Artifacts</dt>
        <dd className="text-zinc-900 dark:text-zinc-100">
          console {session.artifacts.console} · network {session.artifacts.network} ·
          screenshots {session.artifacts.screenshots} · dom {session.artifacts.dom}
        </dd>
      </dl>

      <ReplayTabs
        consoleEntries={consoleEntries}
        networkEntries={networkEntries}
        domEntries={domEntries}
        screenshots={screenshots.map((shot) => ({
          ...shot,
          src: `/api/share/${token}/screenshots/${shot.id}`,
        }))}
      />

      <p className="text-sm text-zinc-500 dark:text-zinc-400">
        <Link href="/" className="underline underline-offset-2">
          Pangash home
        </Link>
      </p>
    </main>
  );
}
