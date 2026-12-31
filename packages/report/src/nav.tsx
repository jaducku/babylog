import { Baby, ChevronLeft, ChevronRight, House, type LucideIcon, Milk, NotebookPen, Pill } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { isMeasure, MEASURE_TYPES, type MeasureType } from "@babylog/core/records";
import { cn } from "@babylog/ui/utils";

/**
 * Moving between the pages of the report. The web app has a tab for the summary and one for each subject
 * (the baby, feeding and diapers, what was given and the vaccinations, the diary); a subject inside a tab
 * opens as a page of its own with a way back. The MCP App has no tabs: it shows one of these pages as a card.
 */

/** Where a tap leads: an address (server-rendered pages) or a function (the MCP App). */
export type Go = string | (() => void);

export function Act({ go, ...props }: { go: Go } & Omit<ComponentProps<"a"> & ComponentProps<"button">, "ref" | "type">) {
  return typeof go === "string" ? <a href={go} {...props} /> : <button type="button" onClick={go} {...props} />;
}

/**
 * `solid`: the icon of the tab that is open, the same drawing filled in. Its shapes (`fill`) are filled,
 * what is drawn on them (`cut`) shows in the colour behind, and the rest (`line`) stays a line.
 */
export const TABS = [
  {
    id: "today",
    label: "홈",
    icon: House,
    solid: {
      fill: ["M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"],
      cut: ["M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"],
    },
  },
  {
    id: "baby",
    label: "아기",
    icon: Baby,
    solid: {
      fill: ["M12 3a9 9 0 0 1 8.8 7.2 2 2 0 0 1 0 3.6 9 9 0 0 1-17.6 0 2 2 0 0 1 0-3.6A9 9 0 0 1 12 3z"],
      cut: ["M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5", "M15 12h.01", "M9 12h.01", "M12 3c2 0 3.5 1.1 3.5 2.5s-.9 2.5-2 2.5c-.8 0-1.5-.4-1.5-1"],
    },
  },
  {
    id: "records",
    label: "수유·기저귀",
    icon: Milk,
    solid: {
      fill: ["M9 2v2.789a4 4 0 0 1-.672 2.219l-.656.984A4 4 0 0 0 7 10.212V20a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-9.789a4 4 0 0 0-.672-2.219l-.656-.984A4 4 0 0 1 15 4.788V2"],
      cut: ["M7 15a6.47 6.47 0 0 1 5 0 6.47 6.47 0 0 0 5 0"],
      line: ["M8 2h8"],
    },
  },
  // What the baby was given: supplements and medicines, and the vaccinations. Both are looked at now and then.
  {
    id: "doses",
    label: "투약·접종",
    icon: Pill,
    solid: {
      fill: ["m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7z"],
      cut: ["m8.5 8.5 7 7"],
    },
  },
  // The family's own diary, and the community beside it, where a day or an entry is shared with other families.
  {
    id: "diary",
    label: "일기·수다",
    icon: NotebookPen,
    solid: {
      fill: ["M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"],
      cut: ["M21.378 5.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z"],
      line: ["M2 6h4", "M2 10h4", "M2 14h4", "M2 18h4"],
    },
  },
] as const satisfies readonly { id: string; label: string; icon: LucideIcon; solid: { fill: readonly string[]; cut: readonly string[]; line?: readonly string[] } }[];
export type Tab = (typeof TABS)[number]["id"];
export const isTab = (v: unknown): v is Tab => TABS.some((t) => t.id === v);

/** Every page, in the order they slide past: a tab, then the pages opened from it. `more` (family, account) is opened from the header. */
/** `community` is a card of the MCP App only: on the web it is pages of the server (apps/web/src/community.tsx), not of the report. */
export type PageId = Tab | "trend" | MeasureType | "given" | "vaccines" | "formula" | "family" | "more" | "community";
export const PAGES: readonly PageId[] = ["today", "baby", ...MEASURE_TYPES, "records", "trend", "doses", "given", "vaccines", "diary", "more", "formula", "family"];
/** The tab a page belongs to; none for the pages opened from elsewhere. */
export const tabOf = (page: PageId): Tab | null =>
  isTab(page) ? page : isMeasure(page) ? "baby" : page === "trend" ? "records" : page === "given" || page === "vaccines" ? "doses" : page === "community" ? "diary" : null;
export const tabLabel = (tab: Tab) => TABS.find((t) => t.id === tab)!.label;

/** The icon of a tab: a line drawing, filled in for the tab that is open. */
function TabIcon({ tab, solid, className }: { tab: (typeof TABS)[number]; solid: boolean; className?: string }) {
  if (!solid) return <tab.icon aria-hidden="true" className={className} />;
  const { fill, cut, line }: { fill: readonly string[]; cut: readonly string[]; line?: readonly string[] } = tab.solid;
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className}>
      {fill.map((d) => (
        <path key={d} d={d} fill="currentColor" />
      ))}
      {cut.map((d) => (
        <path key={d} d={d} className="stroke-background" />
      ))}
      {/* The outline again, over what was cut to the edge. */}
      {[...fill, ...(line ?? [])].map((d) => (
        <path key={`line-${d}`} d={d} />
      ))}
    </svg>
  );
}

/** The tabs. Where they sit (top or bottom) is up to the screen. */
export function TabBar({ active, to, className }: { active: Tab | null; to: (tab: Tab) => Go; className?: string }) {
  return (
    <nav data-tabs aria-label="메뉴" className={cn("grid grid-cols-5", className)}>
      {TABS.map((tab) => (
        <Act
          key={tab.id}
          go={to(tab.id)}
          data-nav
          data-tab={tab.id}
          aria-current={tab.id === active ? "page" : undefined}
          className={cn(
            "focus-visible:ring-ring/50 flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-lg text-[13px] leading-none whitespace-nowrap outline-none focus-visible:ring-[3px]",
            tab.id === active ? "font-semibold" : "text-muted-foreground hover:text-foreground font-medium",
          )}
        >
          {/* The open tab is told by its icon filled in and its name in bold (no mark behind it). */}
          <TabIcon tab={tab} solid={tab.id === active} className="size-6" />
          {tab.label}
        </Act>
      ))}
    </nav>
  );
}

/** The top of a page opened from a tab: the way back, and what the page is about. */
export function BackRow({ label, go, children }: { label: string; go: Go; children?: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-2">
      <Act go={go} data-nav data-back className="hover:bg-muted -ml-2 inline-flex h-11 items-center gap-1 rounded-lg pr-3 pl-1 text-[15px] font-medium">
        <ChevronLeft aria-hidden="true" className="size-5" />
        {label}
      </Act>
      {children && <span className="text-muted-foreground min-w-0 truncate text-[13px]">{children}</span>}
    </div>
  );
}

/** A line in a card that opens a page: what it is about, and its state on the right. */
export function NavRow({ page, icon, title, summary, go }: { page: PageId; icon?: ReactNode; title: ReactNode; summary?: ReactNode; go: Go }) {
  return (
    <Act go={go} data-nav data-to={page} className="hover:bg-muted/40 focus-visible:bg-muted/40 flex min-h-14 w-full items-center gap-2 px-4 py-2 text-left outline-none">
      {icon && <span className="[&_svg]:size-4">{icon}</span>}
      <span className="min-w-0 text-[15px] font-medium break-keep">{title}</span>
      <span className="text-muted-foreground ml-auto flex shrink-0 items-center justify-end gap-2 text-[13px] tabular-nums">{summary}</span>
      <ChevronRight aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
    </Act>
  );
}
