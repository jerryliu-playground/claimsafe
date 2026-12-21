/** What `npm run quality` measures (SPEC §7 Day 4 item 1). */

export type AxeTarget = {
  id: string;
  path: string;
  /** Must be visible before the scan; proves the real page rendered, not an error state. */
  ready: string;
  /** Button to click first, and the text that shows the result has arrived. */
  action?: { button: string; doneText: string };
};

export const AXE_TARGETS: readonly AxeTarget[] = [
  { id: "home", path: "/", ready: 'main a[href="/lumiprex"]' },
  { id: "brand page", path: "/lumiprex", ready: "main article h1" },
  { id: "editor", path: "/editor", ready: "main form" },
  {
    id: "editor, sample draft checked",
    path: "/editor",
    ready: "main form",
    action: { button: "Load sample draft", doneText: "Check complete:" },
  },
];

export const VIEWPORTS = [
  { name: "desktop", width: 1280, height: 900 },
  { name: "mobile", width: 375, height: 812 },
] as const;

export const COLOR_SCHEMES = ["light", "dark"] as const;

/** WCAG 2.0, 2.1 and 2.2, levels A and AA. */
export const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

export const LIGHTHOUSE_PATHS = ["/", "/lumiprex"] as const;
export const LIGHTHOUSE_RUNS = 3;
