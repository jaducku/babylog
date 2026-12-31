import { TabBar, type Tab } from "@babylog/report/nav";

/**
 * The tabs of the signed-in app: a dock that floats at the bottom of the screen, clear of its edges (site.css),
 * as wide as a phone and no wider on a larger screen. The page shows through it, blurred, as it moves under it.
 */
export function AppTabs({ active, to = (tab) => (tab === "today" ? "/app" : `/app?view=${tab}`) }: { active: Tab | null; to?: (tab: Tab) => string }) {
  return (
    <div data-tabbar className="bg-background/80 fixed inset-x-2 bottom-2 z-10 mx-auto max-w-md rounded-xl border shadow-lg backdrop-blur-xl">
      <TabBar active={active} to={to} />
    </div>
  );
}
