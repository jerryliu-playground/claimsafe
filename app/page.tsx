import Link from "next/link";

export default function Home() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-16">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">ClaimSafe</h1>
        <p className="text-lg leading-8 text-zinc-700 dark:text-zinc-300">
          An AI content assistant for pharma brand websites. AI drafts. Rules
          check. Humans decide.
        </p>
      </header>

      <main>
        <nav aria-label="Demo pages">
          <ul className="flex flex-col gap-3">
            <li>
              <Link
                href="/lumiprex"
                className="font-medium text-blue-700 underline underline-offset-4 hover:text-blue-900 focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 dark:text-blue-300 dark:hover:text-blue-100 dark:focus-visible:outline-blue-300"
              >
                Lumiprex brand page
              </Link>
              <span className="text-zinc-700 dark:text-zinc-300">
                {" "}
                (published content, read from Contentful)
              </span>
            </li>
            <li>
              <Link
                href="/editor"
                prefetch={false}
                className="font-medium text-blue-700 underline underline-offset-4 hover:text-blue-900 focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 dark:text-blue-300 dark:hover:text-blue-100 dark:focus-visible:outline-blue-300"
              >
                Content editor
              </Link>
              <span className="text-zinc-700 dark:text-zinc-300">
                {" "}
                (internal, password protected)
              </span>
            </li>
          </ul>
        </nav>
      </main>

      <footer className="mt-auto text-sm text-zinc-600 dark:text-zinc-400">
        Demo project. Lumiprex and Northvale Pharma are fictional, as are all
        claims and study references.
      </footer>
    </div>
  );
}
