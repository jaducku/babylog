import { Router, type Request, type Response } from "express";
import { Badge } from "@babylog/ui/components/badge";
import { Button } from "@babylog/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@babylog/ui/components/card";
import { Input } from "@babylog/ui/components/input";
import { PageHeader } from "@babylog/web-kit/layout";
import { config } from "./config.js";
import { Note, view } from "./console.js";
import { accountsEnabled, setTrustedHosts, trustedHosts } from "./keycloak.js";

/**
 * Which MCP programs may register themselves with Keycloak (dynamic client registration), by the host
 * their login returns to. The list is Keycloak's own "Trusted Hosts" policy; a change applies at once.
 */
export const programs = Router();

/** Always allowed: kc-sync puts these back on every Keycloak start (BUILT_IN_HOSTS in apps/keycloak/src/sync.ts). */
const BUILT_IN: Record<string, string> = { "claude.ai": "Claude", "claude.com": "Claude", localhost: "내 컴퓨터", "127.0.0.1": "내 컴퓨터" };
const MAX_HOSTS = 50;
const DONE: Record<string, string> = {
  added: "추가했습니다. 바로 적용되니 그 프로그램에서 다시 연결해 보세요.",
  removed: "뺐습니다. 새로 등록할 수 없습니다.",
  exists: "이미 허용한 주소입니다.",
  invalid: "주소를 알아볼 수 없습니다. agent.meta.ai 처럼 도메인을 넣거나 https:// 로 시작하는 콜백 주소를 붙여 넣으세요.",
  full: `주소는 ${MAX_HOSTS}개까지 넣을 수 있습니다.`,
};

/** The host in what the operator typed: a bare domain or a whole https callback address. No wildcards, IPs or ports. */
export function parseHost(input: string): string | null {
  const raw = input.trim();
  if (!raw || raw.length > 2000 || raw.includes("*")) return null;
  let url: URL;
  try {
    url = new URL(raw.includes("://") ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
  const label = "[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?";
  return url.hostname.length <= 253 && new RegExp(`^(${label}\\.)+(?=[a-z])${label}$`).test(url.hostname) ? url.hostname : null;
}

programs.get("/programs", async (req: Request, res: Response) => {
  if (!accountsEnabled) {
    return view(req, res, "연결 프로그램", "/programs", <PageHeader title="연결 프로그램" description="ADMIN_CLIENT_SECRET 이 없어 쓸 수 없습니다." />);
  }
  // Keycloak returns the list in no particular order: what the operator added first, then the built-in ones.
  const hosts = (await trustedHosts()).sort((a, b) => Number(Object.hasOwn(BUILT_IN, a)) - Number(Object.hasOwn(BUILT_IN, b)) || a.localeCompare(b));
  const done = typeof req.query.done === "string" ? DONE[req.query.done] : undefined;
  view(
    req,
    res,
    "연결 프로그램",
    "/programs",
    <div className="grid grid-cols-1 gap-6">
      <PageHeader title="연결 프로그램" description="여기 있는 주소의 프로그램만 베이비로그 MCP에 스스로 등록하고 연결할 수 있습니다." />
      {done && (
        <p role="status" className="bg-muted rounded-md px-4 py-3 text-sm">
          {done}
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle>프로그램 추가</CardTitle>
          <CardDescription>프로그램이 알려 주는 콜백(redirect) 주소를 그대로 붙여 넣어도 됩니다. 도메인만 저장합니다.</CardDescription>
        </CardHeader>
        <CardContent>
          <form method="post" action="/programs/add" className="flex gap-2">
            <Input name="host" required placeholder="app.example.com" aria-label="프로그램 주소" autoCapitalize="none" autoComplete="off" spellCheck={false} className="h-11 max-w-sm text-base" />
            <Button type="submit" className="h-11">
              추가
            </Button>
          </form>
        </CardContent>
      </Card>
      <Card className="gap-2">
        <CardHeader>
          <CardTitle>허용한 주소 {hosts.length}개</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {hosts.map((host) => (
              <li key={host} className="flex min-h-14 items-center justify-between gap-3 py-1.5">
                <span className="min-w-0 text-sm font-medium break-all">{host}</span>
                {Object.hasOwn(BUILT_IN, host) ? (
                  <Badge variant="secondary">기본 · {BUILT_IN[host]}</Badge>
                ) : (
                  <form method="post" action="/programs/remove">
                    <input type="hidden" name="host" value={host} />
                    <Button type="submit" variant="outline" className="h-11 sm:h-8" aria-label={`${host} 빼기`}>
                      빼기
                    </Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Note>믿을 수 있는 프로그램만 추가하세요. 로그인한 사용자가 허용하면 그 프로그램이 사용자의 기록을 읽고 쓸 수 있습니다.</Note>
      <Note>주소를 빼면 새 등록만 막힙니다. 이미 연결된 프로그램은 계속 쓸 수 있습니다.</Note>
    </div>,
  );
});

programs.post("/programs/:action", async (req: Request, res: Response) => {
  // The session cookie is SameSite=Lax; also refuse a form posted from another origin.
  const origin = req.get("origin");
  if (origin && origin !== new URL(config.publicUrl).origin) return void res.status(403).send("Forbidden");
  const action = String(req.params.action);
  if (!accountsEnabled || (action !== "add" && action !== "remove")) return void res.status(404).send("Not found");
  const done = (code: string) => res.redirect(303, `/programs?done=${code}`);

  const typed = typeof req.body?.host === "string" ? req.body.host : "";
  const hosts = await trustedHosts();
  const host = action === "add" ? parseHost(typed) : typed;
  if (!host) return void done("invalid");
  if (action === "add") {
    if (hosts.includes(host)) return void done("exists");
    if (hosts.length >= MAX_HOSTS) return void done("full");
    await setTrustedHosts([...hosts, host]);
  } else {
    if (Object.hasOwn(BUILT_IN, host)) return void res.status(400).send("Bad request");
    if (hosts.includes(host)) await setTrustedHosts(hosts.filter((h) => h !== host));
  }
  console.log(JSON.stringify({ level: "info", context: "admin action", action: `program-${action}`, actor: req.session!.sub, target: host.slice(0, 253) }));
  done(action === "add" ? "added" : "removed");
});
