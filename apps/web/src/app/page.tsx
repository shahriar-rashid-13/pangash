export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 px-6 py-16">
      <p className="text-sm font-medium uppercase tracking-[0.2em] text-zinc-500">
        Pangash · Phase 0
      </p>
      <h1 className="text-4xl font-semibold tracking-tight text-zinc-950">
        Sandboxed browser debug foundations
      </h1>
      <p className="text-lg leading-8 text-zinc-600">
        This control app is a stub. Phase 0 ships the monorepo layout, Dockerized
        Chromium with CDP, and local env docs. Capture, replay, and MCP tools
        arrive in later phases.
      </p>
      <ol className="list-decimal space-y-2 pl-5 text-zinc-700">
        <li>
          Copy <code className="rounded bg-zinc-200/80 px-1.5 py-0.5 text-sm">.env.example</code> to{" "}
          <code className="rounded bg-zinc-200/80 px-1.5 py-0.5 text-sm">.env</code>
        </li>
        <li>
          Run{" "}
          <code className="rounded bg-zinc-200/80 px-1.5 py-0.5 text-sm">
            npm run docker:smoke
          </code>{" "}
          to verify CDP
        </li>
      </ol>
    </main>
  );
}
