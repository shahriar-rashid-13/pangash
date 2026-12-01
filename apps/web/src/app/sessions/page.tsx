import Link from "next/link";
import { listSessionsPublic } from "@/lib/sessions/service";


export default function SessionsPage() {
  const sessions = listSessionsPublic();

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-12">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-zinc-500">
            Pangash · Phase 1
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Sessions</h1>
        </div>
        <Link
          href="/sessions/new"
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white"
        >
          New capture
        </Link>
      </div>

      {sessions.length === 0 ? (
        <p className="text-zinc-600">No sessions yet. Start a capture to reproduce a bug.</p>
      ) : (
        <ul className="divide-y divide-zinc-200 border-t border-zinc-200">
          {sessions.map((session) => (
            <li key={session.id} className="flex items-center justify-between gap-4 py-4">
              <div>
                <Link
                  href={`/sessions/${session.id}`}
                  className="font-medium text-zinc-900 underline-offset-2 hover:underline"
                >
                  {session.title}
                </Link>
                <p className="mt-1 font-mono text-xs text-zinc-500">{session.id}</p>
                <p className="mt-1 text-sm text-zinc-600">
                  {session.status} · console {session.artifacts.console} · network{" "}
                  {session.artifacts.network} · shots {session.artifacts.screenshots}
                </p>
              </div>
              <span className="text-xs uppercase tracking-wide text-zinc-500">
                {new Date(session.createdAt).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
