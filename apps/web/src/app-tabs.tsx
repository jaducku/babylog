import { TabBar, type Tab } from "@babylog/report/nav";

/** The tabs of the signed-in app: at the bottom of a phone's screen, under the header on wider ones (site.css). */
export function AppTabs({ active, to = (tab) => (tab === "today" ? "/app" : `/app?view=${tab}`) }: { active: Tab; to?: (tab: Tab) => string }) {
  return (
    <div data-tabbar className="bg-background fixed inset-x-0 bottom-0 z-10 border-t px-2 md:bg-card md:sticky md:top-16 md:bottom-auto md:rounded-xl md:border md:shadow-sm">
      <TabBar active={active} to={to} className="mx-auto max-w-lg md:max-w-none" />
    </div>
  );
}
