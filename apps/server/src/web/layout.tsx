import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Response } from "express";
import { Check, ChevronRight, Copy, Moon, Sun } from "lucide-react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Button } from "@babylog/ui/components/button";
import { cn } from "@babylog/ui/utils";
import { brandUrl } from "./assets.js";
import type { Session } from "./session.js";

/** Tailwind build of site.css (npm run build:css), shipped as dist/web/site.css. */
const CSS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "dist", "web", "site.css");
let css: string | null = null;
export function siteCss(): string {
  css ??= readFileSync(CSS_FILE, "utf8");
  return css;
}

export const SITE_JS = `document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-copy]");
  if (!b) return;
  navigator.clipboard.writeText(b.dataset.copy).then(() => {
    b.dataset.copied = "true";
    setTimeout(() => delete b.dataset.copied, 1500);
  });
});`;

export interface PageProps {
  title: string;
  session?: Session;
  /** "admin" pages get the wide layout and the console nav. */
  area?: "site" | "app" | "admin";
  nav?: ReactNode;
  children: ReactNode;
}

export const THEME_COOKIE = "theme";

/** The colour scheme the person chose on the site ("light" / "dark"), or null to follow the OS. */
export function chosenTheme(cookieHeader: string | undefined): "light" | "dark" | null {
  const m = /(?:^|;\s*)theme=(light|dark)(?:;|$)/.exec(cookieHeader ?? "");
  return (m?.[1] as "light" | "dark" | undefined) ?? null;
}

export function send(res: Response, page: ReactNode, status = 200) {
  let html = renderToStaticMarkup(page);
  // Rendered on the server so the chosen theme applies before first paint, with no script.
  const theme = chosenTheme(res.req.headers.cookie);
  if (theme) html = html.replace("<html ", `<html data-theme="${theme}" `);
  res.status(status).type("html").send("<!doctype html>" + html);
}

/** Switch light/dark. Both links are rendered; CSS shows the one that switches away from what is on screen. */
function ThemeToggle() {
  return (
    <>
      <Button asChild variant="ghost" size="icon-lg" className="dark:hidden">
        <a href="/theme?mode=dark" aria-label="다크 모드" title="다크 모드">
          <Moon className="size-5" />
        </a>
      </Button>
      <Button asChild variant="ghost" size="icon-lg" className="hidden dark:inline-flex">
        <a href="/theme?mode=light" aria-label="라이트 모드" title="라이트 모드">
          <Sun className="size-5" />
        </a>
      </Button>
    </>
  );
}

export function container(area: PageProps["area"]) {
  return cn("mx-auto w-full px-4 sm:px-6", area === "admin" ? "max-w-6xl" : "max-w-5xl");
}

export function Page({ title, session, area = "site", nav, children }: PageProps) {
  return (
    <html lang="ko">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <title>{`${title} · 베이비로그`}</title>
        <link rel="icon" href={brandUrl("favicon.ico", "/favicon.ico")} sizes="48x48" />
        <link rel="icon" href={brandUrl("favicon.svg")} type="image/svg+xml" sizes="any" />
        <link rel="apple-touch-icon" href={brandUrl("apple-touch-icon.png", "/apple-touch-icon.png")} />
        <link rel="stylesheet" href="/static/site.css" />
        <script src="/static/site.js" defer />
      </head>
      <body className="min-h-dvh">
        <header className="bg-background/95 sticky top-0 z-10 border-b backdrop-blur">
          <div className={cn(container(area), "flex h-14 items-center justify-between gap-4")}>
            <a href={session ? "/app" : "/"} className="flex shrink-0 items-center gap-2 font-semibold whitespace-nowrap">
              <img src={brandUrl("mark.png")} alt="" width={30} height={32} className="h-8 w-auto" />
              베이비로그
              {area === "admin" && <span className="text-muted-foreground font-normal">운영</span>}
            </a>
            <nav className="flex min-w-0 items-center gap-0.5 sm:gap-1">
              <ThemeToggle />
              {session?.admin && area !== "admin" && (
                <Button asChild variant="ghost" size="sm">
                  <a href="/admin">운영 콘솔</a>
                </Button>
              )}
              {area === "admin" && (
                <Button asChild variant="ghost" size="sm">
                  <a href="/app">내 기록</a>
                </Button>
              )}
              {session ? (
                <form method="post" action="/logout">
                  <Button variant="ghost" size="sm" type="submit">
                    로그아웃
                  </Button>
                </form>
              ) : (
                <>
                  <Button asChild variant="ghost" size="sm">
                    <a href="/login">로그인</a>
                  </Button>
                  <Button asChild size="sm">
                    <a href="/signup">회원가입</a>
                  </Button>
                </>
              )}
            </nav>
          </div>
          {nav && <div className={container(area)}>{nav}</div>}
        </header>
        <main className={cn(container(area), "py-8 sm:py-10")}>{children}</main>
        <footer className="border-t">
          <div className={cn(container(area), "text-muted-foreground flex flex-wrap gap-x-6 gap-y-2 py-6 text-sm")}>
            <a className="hover:text-foreground" href="/connect">
              Claude 연결 방법
            </a>
            <a className="hover:text-foreground" href="/privacy">
              개인정보 처리방침
            </a>
            <a className="hover:text-foreground" href="/terms">
              이용약관
            </a>
          </div>
        </footer>
      </body>
    </html>
  );
}

/** Links styled as shadcn Tabs (a server-rendered page has no client-side tabs). */
export function LinkTabs({ items, className }: { items: { href: string; label: string; active: boolean }[]; className?: string }) {
  return (
    <nav className={cn("bg-muted text-muted-foreground inline-flex h-9 w-fit max-w-full items-center overflow-x-auto rounded-lg p-[3px]", className)}>
      {items.map((t) => (
        <a
          key={t.href}
          href={t.href}
          aria-current={t.active ? "page" : undefined}
          className={cn(
            "inline-flex h-[calc(100%-1px)] items-center justify-center rounded-md border border-transparent px-3 text-sm font-medium whitespace-nowrap transition-[color,box-shadow]",
            t.active ? "bg-background text-foreground dark:border-input dark:bg-input/30 shadow-sm" : "hover:text-foreground",
          )}
        >
          {t.label}
        </a>
      ))}
    </nav>
  );
}

/** Underlined section nav under the header (admin console). */
export function SubNav({ items }: { items: { href: string; label: string; active?: boolean; external?: boolean }[] }) {
  return (
    <nav className="-mb-px flex gap-4 overflow-x-auto text-sm">
      {items.map((t) => (
        <a
          key={t.href}
          href={t.href}
          {...(t.external ? { target: "_blank", rel: "noopener" } : {})}
          aria-current={t.active ? "page" : undefined}
          className={cn(
            "border-b-2 py-3 whitespace-nowrap transition-colors",
            t.active ? "border-foreground text-foreground font-medium" : "text-muted-foreground hover:text-foreground border-transparent",
          )}
        >
          {t.label}
          {t.external ? " ↗" : ""}
        </a>
      ))}
    </nav>
  );
}

export function CopyField({ value }: { value: string }) {
  return (
    <div className="bg-muted flex items-center gap-2 rounded-lg border p-1.5 pl-3">
      <code className="min-w-0 flex-1 overflow-x-auto font-mono text-sm whitespace-nowrap">{value}</code>
      <Button variant="outline" size="sm" type="button" data-copy={value} className="group">
        <Copy className="group-data-[copied]:hidden" />
        <Check className="hidden group-data-[copied]:block" />
        <span className="group-data-[copied]:hidden">복사</span>
        <span className="hidden group-data-[copied]:inline">복사됨</span>
      </Button>
    </div>
  );
}

export function PageHeader({ title, description, children }: { title: ReactNode; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {description && <p className="text-muted-foreground text-sm">{description}</p>}
      </div>
      {children}
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "bad" }) {
  return (
    <div className="bg-card text-card-foreground grid gap-1 rounded-xl border p-4 shadow-sm sm:p-5">
      <div className="text-muted-foreground text-xs font-medium sm:text-sm">{label}</div>
      <div className={cn("text-2xl font-semibold tracking-tight tabular-nums", tone === "bad" && "text-destructive")}>{value}</div>
      {hint && <div className="text-muted-foreground text-xs">{hint}</div>}
    </div>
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
  href?: string;
  active?: boolean;
  muted?: boolean;
}

/**
 * The phone form of a table: one row per item with a title, a figure on the
 * right and wrapped facts below, so nothing scrolls sideways. Shown below `sm`;
 * pair it with the real table in a `hidden sm:block` wrapper.
 */
export function StackList({ items, empty, className }: { items: StackItem[]; empty?: string; className?: string }) {
  if (items.length === 0) {
    return empty ? <p className={cn("text-muted-foreground px-2 py-8 text-center text-sm sm:hidden", className)}>{empty}</p> : null;
  }
  return (
    <ul data-slot="stack-list" className={cn("divide-y sm:hidden", className)}>
      {items.map((it) => {
        const body = (
          <>
            {it.leading}
            <div className="grid min-w-0 flex-1 gap-1">
              <div className="flex items-baseline justify-between gap-3">
                <span className={cn("min-w-0 font-medium break-words", it.muted && "text-muted-foreground font-normal")}>{it.title}</span>
                {it.aside != null && <span className="shrink-0 text-sm tabular-nums">{it.aside}</span>}
              </div>
              {it.lines
                ?.filter((l) => l.length > 0)
                .map((line, i) => (
                  <div key={i} className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm tabular-nums">
                    {line.map((part, j) => (
                      <span key={j} className="inline-flex items-center gap-1.5">
                        {j > 0 && <span aria-hidden="true">·</span>}
                        {part}
                      </span>
                    ))}
                  </div>
                ))}
            </div>
            {it.href && <ChevronRight className="text-muted-foreground size-4 shrink-0" />}
          </>
        );
        const cls = cn("flex min-h-12 items-center gap-3 rounded-md px-2 py-3", it.active && "bg-muted");
        return (
          <li key={it.key}>
            {it.href ? (
              <a href={it.href} aria-current={it.active ? "true" : undefined} className={cn(cls, "hover:bg-muted/50 active:bg-muted transition-colors")}>
                {body}
              </a>
            ) : (
              <div className={cls}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
