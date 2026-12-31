import { ChevronDown, ChevronRight } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@babylog/ui/utils";

/** Pieces of a page that need nothing from the server, so they also render in a service worker. */

/** Links styled as shadcn Tabs (a server-rendered page has no client-side tabs). */
export function LinkTabs({ items, className, ...props }: { items: { href: string; label: string; active: boolean }[]; className?: string } & Omit<ComponentProps<"nav">, "children">) {
  return (
    <nav {...props} className={cn("bg-muted text-muted-foreground inline-flex w-fit max-w-full flex-wrap items-center gap-1 rounded-lg p-1", className)}>
      {items.map((t) => (
        <a
          key={t.href}
          href={t.href}
          aria-current={t.active ? "page" : undefined}
          className={cn(
            "inline-flex h-11 items-center justify-center rounded-lg border border-transparent px-3 text-[15px] font-medium whitespace-nowrap transition-[color,box-shadow]",
            t.active ? "bg-background text-foreground dark:border-input dark:bg-input/30 shadow-sm" : "hover:text-foreground",
          )}
        >
          {t.label}
        </a>
      ))}
    </nav>
  );
}

export interface StackItem {
  key: string;
  title: ReactNode;
  /** One figure on the right of the title (a count or a time). */
  aside?: ReactNode;
  /** Something before the text, such as a time column or an icon. */
  leading?: ReactNode;
  /** Lines of short facts under the title; the facts of a line are joined with a dot. */
  lines?: ReactNode[][];
  /** Controls under the facts, e.g. action buttons (not with href: a link cannot hold buttons). */
  footer?: ReactNode;
  /** Kept folded under the row until it is tapped (StackList only, not with href). */
  more?: ReactNode;
  href?: string;
  active?: boolean;
  muted?: boolean;
}

/** The inside of a row, for a list that wraps it in its own link or button. */
export function StackRow({ item: it }: { item: StackItem }) {
  return (
    <>
      {it.leading}
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex items-baseline justify-between gap-3">
          <span className={cn("min-w-0 font-medium break-words", it.muted && "text-muted-foreground font-normal")}>{it.title}</span>
          {it.aside != null && <span className="shrink-0 text-[15px] tabular-nums">{it.aside}</span>}
        </div>
        {it.lines
          ?.filter((l) => l.length > 0)
          .map((line, i) => (
            <div key={i} className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] tabular-nums">
              {line.map((part, j) => (
                <span key={j} className="inline-flex items-center gap-2">
                  {j > 0 && <span aria-hidden="true">·</span>}
                  {part}
                </span>
              ))}
            </div>
          ))}
        {it.footer && <div className="pt-1">{it.footer}</div>}
      </div>
      {it.href && <ChevronRight className="text-muted-foreground size-4 shrink-0" />}
      {it.more != null && !it.href && <ChevronDown aria-hidden="true" data-fold className="text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-180" />}
    </>
  );
}

const UNTIL = { sm: "sm:hidden", md: "md:hidden", lg: "lg:hidden", never: "" };

/**
 * The phone form of a table: one row per item with a title, a figure on the
 * right and wrapped facts below, so nothing scrolls sideways. Shown below `sm`;
 * pair it with the real table in a `hidden sm:block` wrapper. A table that needs more
 * room takes over later: `until="md"` with `hidden md:block`, and so on. A list that is a list
 * at every width (no table behind it) says `until="never"`.
 */
export function StackList({ items, empty, until = "sm", className }: { items: StackItem[]; empty?: string; until?: keyof typeof UNTIL; className?: string }) {
  if (items.length === 0) {
    return empty ? <p className={cn("text-muted-foreground px-2 py-8 text-center text-[13px]", UNTIL[until], className)}>{empty}</p> : null;
  }
  return (
    <ul data-slot="stack-list" className={cn("divide-y", UNTIL[until], className)}>
      {items.map((it) => {
        const body = <StackRow item={it} />;
        const cls = cn("flex min-h-12 items-center gap-3 rounded-lg px-2 py-3", it.active && "bg-muted");
        return (
          <li key={it.key}>
            {it.href ? (
              <a href={it.href} aria-current={it.active ? "true" : undefined} className={cn(cls, "hover:bg-muted/50 active:bg-muted transition-colors")}>
                {body}
              </a>
            ) : it.more != null ? (
              // Opens without a script: the report is also drawn where none has run yet.
              <details data-fold className="group">
                <summary className={cn(cls, "hover:bg-muted/50 cursor-pointer list-none transition-colors [&::-webkit-details-marker]:hidden")}>{body}</summary>
                <div className="px-2 pb-3">{it.more}</div>
              </details>
            ) : (
              <div className={cls}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
