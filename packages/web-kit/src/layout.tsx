import type { Response } from "express";
import { Check, Copy, Moon, Sun } from "lucide-react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { cn } from "@babylog/ui/utils";
import { brandUrl } from "./assets.js";

export * from "./lists.js";

export const SITE_JS = `document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-copy]");
  if (!b) return;
  navigator.clipboard.writeText(b.dataset.copy).then(() => {
    b.dataset.copied = "true";
    setTimeout(() => delete b.dataset.copied, 1500);
  });
});`;

export interface ShellProps {
  title: string;
  /** "admin" pages get the wide layout. */
  area?: "site" | "app" | "admin";
  /** Where the logo links to. */
  home?: string;
  /** Small label after the name, e.g. "운영". */
  badge?: string;
  /** No header: the page draws its own top bar (the signed-in app of the user web app). */
  bare?: boolean;
  /** Header buttons after the theme toggle: login / logout and the like. */
  actions?: ReactNode;
  nav?: ReactNode;
  /** Footer links. */
  footer?: ReactNode;
  /** More of the document head, e.g. an app manifest. */
  head?: ReactNode;
  viewport?: string;
  /** Build of the site's files, added to their URLs so a new build is not mixed with cached old ones. */
  version?: string;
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

export function container(area: ShellProps["area"]) {
  return cn("mx-auto w-full px-4 md:px-6", area === "admin" ? "max-w-6xl" : "max-w-5xl");
}

/** The page every app renders into: head, header with the brand, optional sub-navigation and footer. */
export function Shell({ title, area = "site", home = "/", badge, bare = false, actions, nav, footer, head, viewport = "width=device-width, initial-scale=1", version, children }: ShellProps) {
  const v = version ? `?v=${version}` : "";
  return (
    <html lang="ko">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content={viewport} />
        <meta name="color-scheme" content="light dark" />
        <title>{`${title} · 베이비로그${badge ? ` ${badge}` : ""}`}</title>
        <link rel="icon" href={brandUrl("favicon.ico", "/favicon.ico")} sizes="48x48" />
        <link rel="icon" href={brandUrl("favicon.svg")} type="image/svg+xml" sizes="any" />
        <link rel="apple-touch-icon" href={brandUrl("apple-touch-icon.png", "/apple-touch-icon.png")} />
        <link rel="stylesheet" href={`/static/site.css${v}`} />
        <script src={`/static/site.js${v}`} defer />
        {head}
      </head>
      <body className="min-h-dvh">
        {/* With a section nav the header can take three lines on a phone: it stays in view from md only. */}
        {!bare && <header className={cn("bg-background/95 z-10 border-b backdrop-blur", nav ? "md:sticky md:top-0" : "sticky top-0")}>
          <div className={cn(container(area), "flex h-14 items-center justify-between gap-4")}>
            <a href={home} className="flex min-h-11 shrink-0 items-center gap-2 font-semibold whitespace-nowrap">
              <img src={brandUrl("mark.png")} alt="" width={30} height={32} className="h-8 w-auto" />
              베이비로그
              {badge && <span className="text-muted-foreground font-normal">{badge}</span>}
            </a>
            <nav className="flex min-w-0 items-center gap-1">
              <ThemeToggle />
              {actions}
            </nav>
          </div>
          {nav && <div className={container(area)}>{nav}</div>}
        </header>}
        <main className={cn(container(area), "py-6 md:py-8")}>{children}</main>
        {footer && (
          <footer className="border-t">
            <div className={cn(container(area), "text-muted-foreground flex flex-wrap gap-x-6 py-4 text-[13px] [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center")}>{footer}</div>
          </footer>
        )}
      </body>
    </html>
  );
}

/** A header button that posts to /logout. */
export function LogoutButton() {
  return (
    <form method="post" action="/logout">
      <Button variant="ghost" size="sm" type="submit">
        로그아웃
      </Button>
    </form>
  );
}

/** Underlined section nav under the header (admin console). Wraps on a phone. */
export function SubNav({ items }: { items: { href: string; label: string; active?: boolean; external?: boolean }[] }) {
  return (
    <nav className="-mx-2 -mb-px flex flex-wrap text-[15px]">
      {items.map((t) => (
        <a
          key={t.href}
          href={t.href}
          {...(t.external ? { target: "_blank", rel: "noopener" } : {})}
          aria-current={t.active ? "page" : undefined}
          className={cn(
            "inline-flex min-h-11 items-center border-b-2 px-2 whitespace-nowrap transition-colors",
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
    <div className="bg-muted flex items-center gap-2 rounded-lg border p-1 pl-3">
      <code className="min-w-0 flex-1 py-2 font-mono text-[13px] break-all">{value}</code>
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
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="grid gap-1">
        <h1 className="text-base font-semibold">{title}</h1>
        {description && <p className="text-muted-foreground text-[13px] break-keep">{description}</p>}
      </div>
      {children}
    </div>
  );
}

export interface StatItem {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "bad";
}

/** Figures of one kind in one card: a line each, in two columns once the card is wide enough. */
export function StatCard({ title, items }: { title: string; items: StatItem[] }) {
  return (
    <Card className="gap-3 pb-2">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="@container">
        <dl className="grid grid-cols-1 @2xl:grid-cols-2 @2xl:gap-x-8">
          {items.map((it) => (
            <div key={it.label} className="flex items-baseline justify-between gap-3 border-t py-2">
              <dt className="text-muted-foreground text-[15px]">{it.label}</dt>
              <dd className="flex items-baseline gap-2 tabular-nums">
                {it.hint && <span className="text-muted-foreground text-[13px]">{it.hint}</span>}
                <span className={cn("font-semibold", it.tone === "bad" && "text-destructive")}>{it.value}</span>
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
