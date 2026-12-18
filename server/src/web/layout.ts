import { config } from "../config.js";
import { html, type Html } from "./html.js";
import type { Session } from "./session.js";

export interface PageOpts {
  title: string;
  session?: Session;
  /** "admin" pages get the wide layout and the console nav. */
  area?: "site" | "app" | "admin";
  nav?: Html;
}

export function page(opts: PageOpts, body: Html): string {
  const { session, area = "site" } = opts;
  return html`<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${opts.title} · Baby Log</title>
<link rel="stylesheet" href="/static/site.css">
<script src="/static/site.js" defer></script>
</head>
<body class="${area}">
<header class="top">
  <a class="brand" href="${session ? "/app" : "/"}">Baby Log${area === "admin" ? " · 운영" : ""}</a>
  <nav>
    ${session?.admin && area !== "admin" ? html`<a href="/admin">운영 콘솔</a>` : null}
    ${area === "admin" ? html`<a href="/app">내 기록</a>` : null}
    ${session
      ? html`<form method="post" action="/logout"><button class="link">로그아웃</button></form>`
      : html`<a href="/login">로그인</a>`}
  </nav>
</header>
${opts.nav ?? null}
<main>${body}</main>
<footer>
  <a href="/connect">Claude 연결 방법</a>
  <a href="/privacy">개인정보 처리방침</a>
  <a href="/terms">이용약관</a>
</footer>
</body>
</html>`.value;
}

export const connectorUrl = () => config.resourceUrl;

export function copyField(value: string): Html {
  return html`<div class="copy"><code>${value}</code><button type="button" data-copy="${value}">복사</button></div>`;
}

export const SITE_JS = `document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-copy]");
  if (!b) return;
  navigator.clipboard.writeText(b.dataset.copy).then(() => {
    const t = b.textContent; b.textContent = "복사됨"; setTimeout(() => (b.textContent = t), 1500);
  });
});`;

export const SITE_CSS = `
:root{--bg:#fff;--fg:#111;--muted:#6b6b6b;--line:#e6e6e6;--soft:#f5f5f5;--accent:#111;--accent-fg:#fff;--series:#257de0;--bad:#c0392b;
  --font:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Pretendard","Noto Sans KR","Segoe UI",sans-serif}
@media (prefers-color-scheme:dark){:root{--bg:#191919;--fg:#f2f2f2;--muted:#a0a0a0;--line:#2e2e2e;--soft:#222;--accent:#f2f2f2;--accent-fg:#111;--series:#338ced;--bad:#ff6b5e}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 var(--font)}
a{color:inherit}
main,header.top,footer,nav.sub{max-width:720px;margin:0 auto;padding:0 20px}
body.admin main,body.admin header.top,body.admin footer,body.admin nav.sub{max-width:1080px}
header.top{display:flex;align-items:center;justify-content:space-between;height:60px;border-bottom:1px solid var(--line)}
header.top .brand{font-weight:700;text-decoration:none}
header.top nav{display:flex;gap:16px;align-items:center;font-size:15px}
header.top nav a{text-decoration:none;color:var(--muted)}
form{display:inline;margin:0}
button.link{background:none;border:0;padding:0;font:inherit;color:var(--muted);cursor:pointer}
nav.sub{display:flex;gap:4px;padding-top:12px;overflow-x:auto}
nav.sub a{padding:8px 12px;border-radius:8px;text-decoration:none;color:var(--muted);white-space:nowrap;font-size:15px}
nav.sub a.on{background:var(--soft);color:var(--fg);font-weight:600}
main{padding-top:24px;padding-bottom:48px}
h1{font-size:28px;line-height:1.3;margin:24px 0 12px;letter-spacing:-.01em}
h2{font-size:18px;margin:36px 0 12px}
h3{font-size:16px;margin:24px 0 8px}
p{margin:0 0 12px}
.muted{color:var(--muted)}
.small{font-size:14px}
.btns{display:flex;gap:8px;flex-wrap:wrap;margin:20px 0}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 20px;border-radius:10px;border:1px solid var(--line);
  text-decoration:none;font-weight:600;background:var(--bg);color:var(--fg)}
.btn.primary{background:var(--accent);color:var(--accent-fg);border-color:var(--accent)}
.steps{counter-reset:s;list-style:none;padding:0;margin:0}
.steps li{counter-increment:s;position:relative;padding:0 0 16px 40px}
.steps li::before{content:counter(s);position:absolute;left:0;top:0;width:28px;height:28px;border-radius:50%;background:var(--soft);
  display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px}
.copy{display:flex;gap:8px;align-items:center;background:var(--soft);border-radius:10px;padding:8px 8px 8px 12px;margin:8px 0}
.copy code{flex:1;overflow-x:auto;white-space:nowrap;font-size:14px}
.copy button{min-height:36px;padding:0 12px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--fg);font:inherit;font-size:14px;cursor:pointer}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:12px 0}
.card{border:1px solid var(--line);border-radius:12px;padding:14px 16px}
.card .k{font-size:13px;color:var(--muted)}
.card .v{font-size:24px;font-weight:700;letter-spacing:-.01em}
.card .d{font-size:14px;color:var(--muted)}
.card .v.bad{color:var(--bad)}
.tabs{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}
.tabs a{padding:6px 14px;border-radius:999px;border:1px solid var(--line);text-decoration:none;font-size:15px}
.tabs a.on{background:var(--accent);color:var(--accent-fg);border-color:var(--accent)}
.scroll{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:15px}
th,td{text-align:left;padding:10px 8px;border-bottom:1px solid var(--line);white-space:nowrap}
th{font-weight:600;font-size:13px;color:var(--muted)}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
td.wrap{white-space:normal}
tr.zero td{color:var(--muted)}
.chart{margin:12px 0 20px}
.chart figcaption{font-size:14px;font-weight:600;margin-bottom:4px}
.chart svg{width:100%;height:auto;display:none}
.chart svg.w340{display:block}
@media (min-width:500px){.chart svg.w340{display:none}.chart svg.w560{display:block}}
@media (min-width:720px){.chart svg.w560{display:none}.chart svg.w680{display:block}}
@media (min-width:1080px){body.admin .chart svg.w680{display:none}body.admin .chart svg.w1040{display:block}}
details>summary{cursor:pointer;color:var(--muted);font-size:15px;padding:8px 0}
.chart .grid{stroke:var(--line);stroke-width:1}
.chart .axis{fill:var(--muted);font-size:11px}
.chart .value{fill:var(--fg);font-size:12px;font-weight:600}
.chart .bar{fill:var(--series)}
.chart .hit{fill:transparent}
.chart .col:hover .hit,.chart .col:focus .hit{fill:var(--soft)}
.chart .col:focus{outline:none}
.badge{display:inline-block;padding:2px 8px;border-radius:6px;font-size:13px;background:var(--soft)}
.badge.server_error{color:var(--bad);font-weight:600}
.filters{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:12px 0}
.filters select,.filters input{min-height:40px;border:1px solid var(--line);border-radius:8px;padding:0 10px;background:var(--bg);color:var(--fg);font:inherit;font-size:15px}
.filters button{min-height:40px;padding:0 14px;border-radius:8px;border:1px solid var(--accent);background:var(--accent);color:var(--accent-fg);font:inherit;font-size:15px}
.note{background:var(--soft);border-radius:12px;padding:14px 16px;margin:16px 0;font-size:15px}
footer{display:flex;gap:16px;flex-wrap:wrap;padding-top:20px;padding-bottom:40px;border-top:1px solid var(--line);font-size:14px}
footer a{color:var(--muted);text-decoration:none}
.prose h2{font-size:17px}
.prose li{margin-bottom:6px}
`;
