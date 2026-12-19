import type { ReactNode } from "react";
import { Button } from "@babylog/ui/components/button";
import type { Session } from "@babylog/web-kit/auth";
import { LogoutButton, Shell } from "@babylog/web-kit/layout";

/** A page of the user web app: the shell with login / sign-up or logout, and the site footer. */
export function Page({ title, session, area = "site", children }: { title: string; session?: Session; area?: "site" | "app"; children: ReactNode }) {
  return (
    <Shell
      title={title}
      area={area}
      home={session ? "/app" : "/"}
      actions={
        session ? (
          <LogoutButton />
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
      footer={
        <>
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
