import { TabBar, type Tab } from "@babylog/report/nav";

/**
 * The tabs of the signed-in app: a dock that floats at the bottom of the screen, clear of its edges (site.css),
 * as wide as a phone and no wider on a larger screen. It is glass: half see-through, so the page shows through it as it moves under it, blurred only as much as
 * the names of the tabs need to stay readable.
 */
export function AppTabs({ active, to = (tab) => (tab === "today" ? "/app" : `/app?view=${tab}`) }: { active: Tab | null; to?: (tab: Tab) => string }) {
  return (
    <div data-tabbar className="bg-background/50 fixed inset-x-2 bottom-2 z-10 mx-auto max-w-md rounded-xl border shadow-lg backdrop-blur-md backdrop-saturate-150">
      <TabBar active={active} to={to} />
    </div>
  );
}
