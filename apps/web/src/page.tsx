import { Settings } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@babylog/ui/components/button";
import type { Session } from "@babylog/web-kit/auth";
import { LogoutButton, Shell } from "@babylog/web-kit/layout";
import { version } from "./build.js";

/** A page of the user web app: the shell with login / sign-up or logout, and the site footer. */
export function Page({ title, session, area = "site", tabs = false, children }: { title: string; session?: Pick<Session, "sub">; area?: "site" | "app"; /** The page has the app's tabs (AppTabs): the header then leads to the family and account, where the footer's links are too. */ tabs?: boolean; children: ReactNode }) {
  return (
    <Shell
      title={title}
      area={area}
      version={version}
      head={
        <>
          <link rel="manifest" href="/manifest.webmanifest" />
          <meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff" />
          <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#121212" />
          <meta name="apple-mobile-web-app-title" content="베이비로그" />
          {/* Blocking, so the chosen light / dark applies before the first paint of a page drawn on the device. */}
          {area === "app" && <script src={`/static/client/theme.js?v=${version}`} />}
        </>
      }
      home={session ? "/app" : "/"}
      actions={
        session ? (
          <>
            {tabs && (
              <Button asChild variant="ghost" size="icon-lg">
                <a href="/app?view=more" data-nav data-to="more" aria-label="설정: 가족과 계정" title="설정">
                  <Settings />
                </a>
              </Button>
            )}
            <LogoutButton />
          </>
        ) : (
          <>
            <Button asChild variant="ghost" size="sm">
              <a href="/login">로그인</a>
            </Button>
            <Button asChild size="sm">
              <a href="/signup">회원가입</a>
            </Button>
          </>
        )
      }
      viewport={area === "app" ? "width=device-width, initial-scale=1, viewport-fit=cover" : undefined}
      footer={
        !tabs && <>
          <a className="hover:text-foreground" href="/connect">
            Claude 연결 방법
          </a>
          <a className="hover:text-foreground" href="/privacy">
            개인정보 처리방침
          </a>
          <a className="hover:text-foreground" href="/terms">
            이용약관
          </a>
        </>
      }
    >
      {children}
    </Shell>
  );
}
