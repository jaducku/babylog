import { Baby, CalendarDays, ChevronLeft, ChevronRight, Ellipsis, House } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { MEASURE_TYPES, type MeasureType } from "@babylog/core/records";
import { cn } from "@babylog/ui/utils";

/**
 * Moving between the pages of the report. The web app and the MCP App have the same four tabs;
 * a subject inside a tab opens as a page of its own with a way back.
 */

/** Where a tap leads: an address (server-rendered pages) or a function (the MCP App). */
export type Go = string | (() => void);

export function Act({ go, ...props }: { go: Go } & Omit<ComponentProps<"a"> & ComponentProps<"button">, "ref" | "type">) {
  return typeof go === "string" ? <a href={go} {...props} /> : <button type="button" onClick={go} {...props} />;
}

export const TABS = [
  { id: "today", label: "오늘", icon: House },
  { id: "records", label: "기록", icon: CalendarDays },
  { id: "baby", label: "아기", icon: Baby },
  { id: "more", label: "더보기", icon: Ellipsis },
] as const;
export type Tab = (typeof TABS)[number]["id"];
export const isTab = (v: unknown): v is Tab => TABS.some((t) => t.id === v);

/** Every page, in the order they slide past: a tab, then the pages opened from it. */
export type PageId = Tab | "trend" | MeasureType | "vaccines" | "formula" | "family";
export const PAGES: readonly PageId[] = ["today", "records", "trend", "baby", ...MEASURE_TYPES, "vaccines", "more", "formula", "family"];
export const tabOf = (page: PageId): Tab => [...PAGES.slice(0, PAGES.indexOf(page) + 1)].reverse().find(isTab)!;
export const tabLabel = (tab: Tab) => TABS.find((t) => t.id === tab)!.label;

/** The tabs. Where they sit (top or bottom) is up to the screen. */
export function TabBar({ active, to, className }: { active: Tab; to: (tab: Tab) => Go; className?: string }) {
  return (
    <nav data-tabs aria-label="메뉴" className={cn("grid grid-cols-4", className)}>
      {TABS.map(({ id, label, icon: Icon }) => (
        <Act
          key={id}
          go={to(id)}
          data-nav
          data-tab={id}
          aria-current={id === active ? "page" : undefined}
          className={cn(
            "focus-visible:ring-ring/50 flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg text-[13px] leading-none outline-none focus-visible:ring-[3px]",
            id === active ? "font-semibold" : "text-muted-foreground hover:text-foreground font-medium",
          )}
        >
          <Icon aria-hidden="true" className={cn("size-5", id === active && "text-primary")} />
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
