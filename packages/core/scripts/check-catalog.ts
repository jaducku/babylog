// Validate data/formula_catalog.csv without a database: npm run check:catalog
// catalog.ts pulls in the db module, which reads its settings at import; nothing connects here.
process.env.DATABASE_URL ??= "postgres://check@localhost/check";
process.env.OIDC_ISSUER ??= "http://localhost:8180/realms/baby-log";
const { readCatalogFile } = await import("../src/catalog.js");

const items = readCatalogFile();
const by = new Map<string, number>();
for (const c of items) by.set(`${c.market} ${c.maker}`, (by.get(`${c.market} ${c.maker}`) ?? 0) + 1);
console.log(`formula catalog OK: ${items.length} products`);
for (const [k, n] of [...by].sort()) console.log(`  ${k}: ${n}`);
const noServing = items.filter((c) => c.form !== "liquid" && c.serving_g == null).length;
if (noServing) console.log(`  (조유 기준 없음: ${noServing})`);
console.log(`  영양성분 있음: ${items.filter((c) => c.nutrients).length}`);
process.exit(0);
