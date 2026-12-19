/**
 * Container entrypoint: start Keycloak, then apply kc-sync once it is up. Keycloak keeps
 * running if the sync fails. Signals are passed on so Railway can stop it cleanly.
 * Compiled with sync.ts into one standalone binary with Bun (see Dockerfile).
 */
import { spawn } from "node:child_process";
import { sync } from "./sync.ts";

const keycloak = spawn("/opt/keycloak/bin/kc.sh", process.argv.slice(2), { stdio: "inherit" });
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => keycloak.kill(signal));
keycloak.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));

try {
  await sync();
} catch (err) {
  console.error(`[kc-sync] FAILED: ${(err as Error).message}`);
  console.log("[kc-sync] continuing without sync");
}
