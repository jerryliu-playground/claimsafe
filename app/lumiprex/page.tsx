import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getBrandPage } from "@/lib/contentful/delivery";

const SLUG = "lumiprex";
const DEMO_NOTICE = "Demo project. Product and content are fictional.";

export async function generateMetadata(): Promise<Metadata> {
  const result = await getBrandPage(SLUG);
  return {
    title: result.ok ? `${result.page.title} | Lumiprex (fictional demo)` : "Lumiprex (fictional demo)",
    description: DEMO_NOTICE,
  };
}

export default async function LumiprexPage() {
  const result = await getBrandPage(SLUG);

  if (!result.ok && result.code === "NOT_FOUND") notFound();

  return (
    <div className="flex flex-1 flex-col bg-white text-zinc-900">
      <header className="border-b border-zinc-200 bg-teal-50">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-6 py-4">
          <p className="text-lg font-semibold tracking-tight text-teal-900">Lumiprex</p>
          <p className="text-sm text-teal-900">{DEMO_NOTICE}</p>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
        {result.ok ? (
          <article className="flex flex-col gap-10">
            <h1 className="text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
              {result.page.title}
            </h1>

            {result.page.sections.map((section) => (
              <section key={section.heading} className="flex flex-col gap-3">
                <h2 className="text-xl font-semibold text-teal-900">{section.heading}</h2>
                <p className="text-lg leading-8 text-zinc-800">{section.body}</p>
              </section>
            ))}

            {result.page.safetyInfo && (
              <section
                aria-labelledby="safety-info"
                className="flex flex-col gap-3 rounded-lg border border-zinc-300 bg-zinc-50 p-6"
              >
                <h2 id="safety-info" className="text-xl font-semibold">
                  Important safety information
                </h2>
                <p className="leading-7 text-zinc-800">{result.page.safetyInfo}</p>
              </section>
            )}
          </article>
        ) : (
          <InvalidContent problems={result.code === "INVALID" ? result.problems : []} />
        )}
      </main>

      <footer className="border-t border-zinc-200">
        <p className="mx-auto w-full max-w-3xl px-6 py-6 text-sm text-zinc-700">
          <em>{DEMO_NOTICE}</em> Lumiprex and Northvale Pharma do not exist.
        </p>
      </footer>
    </div>
  );
}

function InvalidContent({ problems }: { problems: string[] }) {
  // Details go to the server log only; the public page shows a neutral message.
  console.error(`Brand page "${SLUG}" has invalid content:\n  ${problems.join("\n  ")}`);
  return (
    <section role="alert" className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">This page is temporarily unavailable</h1>
      <p className="text-zinc-800">Please check back later.</p>
    </section>
  );
}
