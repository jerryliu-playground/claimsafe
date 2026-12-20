/** Shared Tailwind classes for the editor (light theme, AA contrast). */
export const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700";

export const buttonPrimary = `inline-flex items-center justify-center rounded-md bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-zinc-500 ${focusRing}`;

export const buttonSecondary = `inline-flex items-center justify-center rounded-md border border-zinc-500 bg-white px-4 py-2 font-medium text-zinc-900 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:border-zinc-300 disabled:text-zinc-500 ${focusRing}`;

export const input = `w-full rounded-md border border-zinc-500 bg-white px-3 py-2 text-zinc-900 aria-[invalid=true]:border-red-700 ${focusRing}`;
