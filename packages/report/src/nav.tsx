import { Baby, ChevronLeft, ChevronRight, House, Milk, NotebookPen, Pill } from "lucide-react";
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

export const TABS = [
  { id: "today", label: "홈", icon: House },
  { id: "baby", label: "아기", icon: Baby },
  { id: "records", label: "수유·기저귀", icon: Milk },
  // What the baby was given: supplements and medicines, and the vaccinations. Both are looked at now and then.
  { id: "doses", label: "투약·접종", icon: Pill },
  { id: "diary", label: "일기", icon: NotebookPen },
] as const;
export type Tab = (typeof TABS)[number]["id"];
export const isTab = (v: unknown): v is Tab => TABS.some((t) => t.id === v);

/** Every page, in the order they slide past: a tab, then the pages opened from it. `more` (family, account) is opened from the header. */
export type PageId = Tab | "trend" | MeasureType | "given" | "vaccines" | "formula" | "family" | "more";
export const PAGES: readonly PageId[] = ["today", "baby", ...MEASURE_TYPES, "records", "trend", "doses", "given", "vaccines", "diary", "more", "formula", "family"];
/** The tab a page belongs to; none for the pages opened from elsewhere. */
export const tabOf = (page: PageId): Tab | null =>
  isTab(page) ? page : isMeasure(page) ? "baby" : page === "trend" ? "records" : page === "given" || page === "vaccines" ? "doses" : null;
export const tabLabel = (tab: Tab) => TABS.find((t) => t.id === tab)!.label;

/** The tabs. Where they sit (top or bottom) is up to the screen. */
export function TabBar({ active, to, className }: { active: Tab | null; to: (tab: Tab) => Go; className?: string }) {
  return (
    <nav data-tabs aria-label="메뉴" className={cn("grid grid-cols-5", className)}>
      {TABS.map(({ id, label, icon: Icon }) => (
        <Act
          key={id}
          go={to(id)}
          data-nav
          data-tab={id}
          aria-current={id === active ? "page" : undefined}
          className={cn(
            "focus-visible:ring-ring/50 flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-lg text-[13px] leading-none whitespace-nowrap outline-none focus-visible:ring-[3px]",
            id === active ? "font-semibold" : "text-muted-foreground hover:text-foreground font-medium",
          )}
        >
          {/* The mark behind the chosen tab's icon: on the web it slides to the next tab as the page turns (site.css). */}
          <span className="relative flex h-8 w-14 items-center justify-center">
            {id === active && <span data-tab-mark className="bg-primary/10 absolute inset-0 rounded-lg" />}
            <Icon aria-hidden="true" className={cn("relative size-5", id === active && "text-primary")} />
          </span>
          {label}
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
