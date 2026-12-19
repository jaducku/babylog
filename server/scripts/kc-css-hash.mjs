// Give the compiled Keycloak login CSS a content-hashed name and point theme.properties at it.
// Keycloak serves theme files under a fixed version path with a 30-day cache, so a new name
// is what makes browsers fetch a changed theme.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const theme = path.join(import.meta.dirname, "..", "..", "keycloak", "theme", "baby-log", "login");
const cssDir = path.join(theme, "resources", "css");
const built = path.join(cssDir, "login.css");
const hash = createHash("sha256").update(readFileSync(built)).digest("hex").slice(0, 10);
const name = `login.${hash}.css`;
for (const f of readdirSync(cssDir)) if (/^login\.[0-9a-f]+\.css$/.test(f) && f !== name) rmSync(path.join(cssDir, f));
renameSync(built, path.join(cssDir, name));
const props = path.join(theme, "theme.properties");
writeFileSync(props, readFileSync(props, "utf8").replace(/^styles=.*$/m, `styles=css/${name}`));
console.log(`kc css: ${name}`);
