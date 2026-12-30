import type { ReactNode } from "react";
import { TabBar, type Tab } from "@babylog/report/nav";

/** The tabs of the signed-in app: always at the bottom of the screen, as wide as it is (site.css). */
export function AppTabs({ active, to = (tab) => (tab === "today" ? "/app" : `/app?view=${tab}`) }: { active: Tab | null; to?: (tab: Tab) => string }) {
  return (
    <div data-tabbar className="bg-background fixed inset-x-0 bottom-0 z-10 border-t">
      <TabBar active={active} to={to} className="mx-auto max-w-5xl px-2 md:px-6" />
    </div>
  );
}

/**
 * The bar at the top of the signed-in app, in the place of the site's header: fixed to the screen, 56px, as wide as
 * it is (site.css). It holds what the page is of (the baby and the settings button on a tab, the way back on a page
 * opened from one), so the page under it starts with its content.
 */
export function AppBar({ children }: { children: ReactNode }) {
  return (
    <header data-appbar className="bg-background/95 fixed inset-x-0 top-0 z-10 border-b backdrop-blur">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4 md:px-6">{children}</div>
    </header>
  );
}
