import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 px-6 py-16">
      <p className="text-sm font-medium uppercase tracking-[0.2em] text-zinc-500 dark:text-zinc-400">
        Pangash · Domain 8
      </p>
      <h1 className="text-4xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
        Sandboxed browser debug agent
      </h1>
      <p className="text-lg leading-8 text-zinc-600 dark:text-zinc-400">
        Reproduce bugs inside Dockerized Chromium, capture console / network / DOM /
        screenshots, share read-only replays, and inspect evidence in Cursor via MCP.
      </p>
      <div className="flex flex-wrap gap-3">
        <Link
          href="/sessions/new"
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
        >
          Start capture
        </Link>
        <Link
          href="/sessions"
          className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
        >
          Sessions
        </Link>
        <Link
          href="/fixtures/fail.html"
          className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
        >
          Failing fixture
        </Link>
      </div>
    </main>
  );
}
