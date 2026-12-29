import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import express, { Router } from "express";
import { renderToStaticMarkup } from "react-dom/server";
import { Button } from "@babylog/ui/components/button";
import { brandUrl } from "@babylog/web-kit/assets";
import { send } from "@babylog/web-kit/layout";
import { CLIENT_DIR, SW_FILE, version } from "./build.js";
import { Page } from "./page.js";

/**
 * The installable app: manifest, service worker, and the pages the worker keeps on the device.
 * None of it holds anything of the person's, so none of it needs a login.
 */
export const pwa = Router();

pwa.use("/static/client", express.static(CLIENT_DIR, { maxAge: "1h" }));

pwa.get("/manifest.webmanifest", (_req, res) => {
  res
    .set("Cache-Control", "public, max-age=3600")
    .type("application/manifest+json")
    .send(
      JSON.stringify({
        id: "/app",
        name: "베이비로그",
        short_name: "베이비로그",
        description: "아기 수유·기저귀 기록 리포트",
        lang: "ko",
        start_url: "/app",
        scope: "/",
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#ffffff",
        icons: [
          { src: brandUrl("icon-192.png"), sizes: "192x192", type: "image/png" },
          { src: brandUrl("icon-512.png"), sizes: "512x512", type: "image/png" },
          { src: brandUrl("icon-maskable-512.png"), sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      }),
    );
});

/** The report page without its report: the worker puts one, drawn on the device, where REPORT_SLOT is. */
const REPORT_SLOT = "%REPORT%";
const shell = (
  <Page title="내 기록" session={{ sub: "" }} area="app" tabs>
    {REPORT_SLOT}
  </Page>
);
const offline = (
  <Page title="연결 안 됨" session={{ sub: "" }} area="app">
    <div className="mx-auto grid max-w-md gap-6 py-8 text-center">
      <div className="grid grid-cols-1 gap-2">
        <h1 className="text-base font-semibold">연결할 수 없어요</h1>
        <p className="text-muted-foreground text-[15px] leading-relaxed break-keep">인터넷 연결을 확인하고 다시 시도하세요. 전에 불러온 기록이 있으면 연결 없이도 볼 수 있습니다.</p>
      </div>
      <Button asChild size="xl" className="mx-auto">
        <a href="/app">내 기록 보기</a>
      </Button>
    </div>
  </Page>
);
pwa.get("/static/app/shell", (_req, res) => send(res, shell));
pwa.get("/static/app/offline", (_req, res) => send(res, offline));

/** What the worker stores when it installs: both pages and every file they load. */
const assets = (() => {
  const pages = renderToStaticMarkup(shell) + renderToStaticMarkup(offline);
  const files = [...pages.matchAll(/(?:src|href)="(\/(?:static\/|favicon|apple-touch)[^"]+)"/g)].map((m) => m[1]!);
  const scripts = ["motion-on.js", "report.js"].map((f) => `/static/client/${f}?v=${version}`);
  return { build: createHash("sha256").update(version).update(pages).digest("hex").slice(0, 10), urls: [...new Set([...files, ...scripts])] };
})();

let worker: string | undefined;
pwa.get("/sw.js", (_req, res) => {
  // The list in front changes the script whenever any file does, which is what makes browsers install the new one.
  worker ??= `self.__APP=${JSON.stringify({ ...assets, version })};\n${readFileSync(SW_FILE, "utf8")}`;
  res.set("Cache-Control", "no-cache").type("text/javascript").send(worker);
});
