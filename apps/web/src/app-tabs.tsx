import { TabBar, type Tab } from "@babylog/report/nav";

/** The tabs of the signed-in app: always at the bottom of the screen, as wide as it is (site.css). */
export function AppTabs({ active, to = (tab) => (tab === "today" ? "/app" : `/app?view=${tab}`) }: { active: Tab | null; to?: (tab: Tab) => string }) {
  return (
    <div data-tabbar className="bg-background fixed inset-x-0 bottom-0 z-10 border-t">
      <TabBar active={active} to={to} className="mx-auto max-w-5xl px-2 md:px-6" />
    </div>
  );
}
