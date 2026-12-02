import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 px-6 py-16">
      <p className="text-sm font-medium uppercase tracking-[0.2em] text-zinc-500 dark:text-zinc-400">
        Pangash
      </p>
      <h1 className="text-4xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
        Local bug recordings
      </h1>
      <p className="text-lg leading-8 text-zinc-600 dark:text-zinc-400">
        The ingest API is on this host. Open the golden recording while fixture mode is on, or
        create one through <code>POST /api/v1/recordings</code>.
      </p>
      <div className="flex flex-wrap gap-3">
        <Link
          href="/sandbox"
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
        >
          Record in sandbox
        </Link>
        <Link
          href="/library"
          className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
        >
          Library
        </Link>
        <Link
          href="/api/v1/recordings/goldenSandbox0000000001"
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
        >
          Golden recording JSON
        </Link>
        <Link
          href="/fixtures/golden.mp4"
          className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
        >
          Golden video
        </Link>
      </div>
    </main>
  );
}
