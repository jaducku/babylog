import { readFileSync } from "node:fs";
import path from "node:path";
import express, { Router, type NextFunction, type Request, type Response } from "express";
import { BRAND_DIR } from "./assets.js";
import type { WebAuth } from "./auth.js";
import { SITE_JS, THEME_COOKIE } from "./layout.js";

/**
 * What every web app serves besides its pages: security headers, its stylesheet, the brand images,
 * the small site script and the light/dark switch.
 */
export function siteRoutes(opts: { publicUrl: string; issuer: string; cssFile: string }): Router {
  const router = Router();
  const issuerOrigin = new URL(opts.issuer).origin;
  let css: string | null = null;
  router.use((_req: Request, res: Response, next: NextFunction) => {
    res.set({
      "Content-Security-Policy": `default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; form-action 'self' ${issuerOrigin}; frame-ancestors 'none'; base-uri 'none'`,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
    });
    next();
  });
  router.get("/static/site.css", (_req, res) => {
    css ??= readFileSync(opts.cssFile, "utf8");
    res.type("text/css").set("Cache-Control", "public, max-age=3600").send(css);
  });
  router.use("/static/brand", express.static(BRAND_DIR, { maxAge: "1d" }));
  router.get("/favicon.ico", (_req, res) => res.set("Cache-Control", "public, max-age=86400").sendFile(path.join(BRAND_DIR, "favicon.ico")));
  router.get("/apple-touch-icon.png", (_req, res) =>
    res.set("Cache-Control", "public, max-age=86400").sendFile(path.join(BRAND_DIR, "apple-touch-icon.png")),
  );
  router.get("/static/site.js", (_req, res) => void res.type("text/javascript").set("Cache-Control", "public, max-age=3600").send(SITE_JS));
  // Remember light / dark for the site, then go back to the page it was chosen on.
  router.get("/theme", (req, res) => {
    const mode = req.query.mode === "dark" ? "dark" : "light";
    res.cookie(THEME_COOKIE, mode, { maxAge: 365 * 86_400_000, sameSite: "lax", secure: opts.publicUrl.startsWith("https:"), path: "/" });
    let back = "/";
    try {
      const ref = new URL(req.get("referer") ?? "");
      if (ref.origin === new URL(opts.publicUrl).origin && ref.pathname !== "/theme") back = ref.pathname + ref.search;
    } catch {
      // no or foreign referer: home
    }
    res.set("Cache-Control", "no-store").redirect(303, back);
  });
  return router;
}

/** Session loading and the login routes. `signup` adds /signup and /account/password (self-service apps). */
export function authRoutes(auth: WebAuth, opts: { signup?: boolean } = {}): Router {
  const router = Router();
  router.use(auth.loadSession);
  router.get("/login", (req, res) => auth.startLogin(req, res, "login"));
  if (opts.signup) {
    router.get("/signup", (req, res) => auth.startLogin(req, res, "signup"));
    router.get("/account/password", (req, res) => {
      if (!req.session) return void res.redirect("/login");
      return auth.startLogin(req, res, "password");
    });
  }
  router.get("/auth/callback", auth.finishLogin);
  router.post("/logout", auth.logout);
  router.use((_req, res, next) => {
    res.set("Cache-Control", "private, no-cache");
    next();
  });
  return router;
}
