import { readFileSync } from "node:fs";
import { sql } from "./db.js";
import { UserError } from "./repo.js";

/**
 * Global formula catalog: formula products sold in Korea, collected by us and kept in
 * `data/formula_catalog.csv` (one row per sales unit: line × stage × form × size).
 * Every start syncs the CSV into `formula_catalog` by `code`; rows that left the CSV are
 * unlisted, not deleted, because families' products may point at them.
 * Families pick an entry when they register a product; see formula.addProduct.
 */

export const CATALOG_FILE = new URL("../data/formula_catalog.csv", import.meta.url);

const MARKETS = ["kr", "import"] as const;
const FORMS = ["powder", "stick", "liquid"] as const;
const BASIS = ["water", "finished"] as const;
const MILK = ["cow", "goat", "soy", "other"] as const;
export const TAGS = ["ha", "lactose_free", "ar", "organic", "preterm", "special", "a2", "growing"] as const;

export interface CatalogItem {
  code: string;
  market: (typeof MARKETS)[number];
  maker: string;
  brand: string;
  name: string;
  stage: string | null;
  age_from_months: number | null;
  age_to_months: number | null;
  form: (typeof FORMS)[number];
  can_grams: number | null;
  pack_count: number | null;
  serving_g: number | null;
  serving_ml: number | null;
  /** serving_ml is water added (water) or milk made (finished). */
  serving_basis: (typeof BASIS)[number] | null;
  use_within_days: number | null;
  kcal_per_100ml: number | null;
  milk_base: (typeof MILK)[number] | null;
  origin_country: string | null;
  tags: string[];
  aliases: string[];
  barcode: string | null;
  discontinued: boolean;
  source_url: string | null;
  verified_on: string | null;
}

const COLUMNS = [
  "code", "market", "maker", "brand", "name", "stage", "age_from_months", "age_to_months", "form",
  "can_grams", "pack_count", "serving_g", "serving_ml", "serving_basis", "use_within_days", "kcal_per_100ml",
  "milk_base", "origin_country", "tags", "aliases", "barcode", "discontinued", "source_url", "verified_on",
] as const;

/** RFC 4180 CSV: quoted fields may hold commas, quotes ("") and newlines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") row.push(field), (field = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field), rows.push(row), (row = []), (field = "");
    } else field += c;
  }
  if (field || row.length) row.push(field), rows.push(row);
  return rows.filter((r) => r.some((f) => f.trim()));
}

/** Parse and validate the catalog CSV. Throws with every problem found (line numbers are 1-based). */
export function parseCatalog(text: string): CatalogItem[] {
  const [header, ...body] = parseCsv(text);
  if (!header) throw new Error("catalog: empty file");
  const idx = new Map(header.map((h, i) => [h.trim(), i]));
  const missing = COLUMNS.filter((c) => !idx.has(c));
  if (missing.length) throw new Error(`catalog: missing columns ${missing.join(", ")}`);

  const errors: string[] = [];
  const seen = new Set<string>();
  const items: CatalogItem[] = [];
  body.forEach((cells, n) => {
    const line = n + 2;
    const bad = (msg: string) => errors.push(`line ${line}: ${msg}`);
    const get = (c: (typeof COLUMNS)[number]) => (cells[idx.get(c)!] ?? "").trim();
    const opt = (c: (typeof COLUMNS)[number]) => get(c) || null;
    const num = (c: (typeof COLUMNS)[number], min: number, max: number, int = true): number | null => {
      const v = get(c);
      if (!v) return null;
      const x = Number(v);
      if (!Number.isFinite(x) || x < min || x > max || (int && !Number.isInteger(x))) {
        bad(`${c} '${v}' is not a number in ${min}..${max}`);
        return null;
      }
      return x;
    };
    const oneOf = <T extends string>(c: (typeof COLUMNS)[number], allowed: readonly T[], required: boolean): T | null => {
      const v = get(c);
      if (!v) {
        if (required) bad(`${c} is required`);
        return null;
      }
      if (!allowed.includes(v as T)) bad(`${c} '${v}' must be one of ${allowed.join("/")}`);
      return v as T;
    };
    const list = (c: (typeof COLUMNS)[number]) =>
      get(c).split(";").map((x) => x.trim()).filter(Boolean);

    const code = get("code");
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(code)) bad(`code '${code}' must be lowercase letters, digits and hyphens`);
    if (seen.has(code)) bad(`code '${code}' is duplicated`);
    seen.add(code);
    for (const c of ["maker", "brand", "name"] as const) if (!get(c)) bad(`${c} is required`);

    const tags = list("tags");
    for (const t of tags) if (!TAGS.includes(t as (typeof TAGS)[number])) bad(`tag '${t}' must be one of ${TAGS.join("/")}`);
    const disc = get("discontinued").toLowerCase();
    if (disc && disc !== "true" && disc !== "false") bad(`discontinued '${disc}' must be true or false`);
    const verified = opt("verified_on");
    if (verified && !/^\d{4}-\d{2}-\d{2}$/.test(verified)) bad(`verified_on '${verified}' must be YYYY-MM-DD`);

    const item: CatalogItem = {
      code,
      market: oneOf("market", MARKETS, true)!,
      maker: get("maker"),
      brand: get("brand"),
      name: get("name"),
      stage: opt("stage"),
      age_from_months: num("age_from_months", 0, 120),
      age_to_months: num("age_to_months", 0, 120),
      form: oneOf("form", FORMS, true)!,
      can_grams: num("can_grams", 1, 100_000),
      pack_count: num("pack_count", 1, 1000),
      serving_g: num("serving_g", 0.1, 1000, false),
      serving_ml: num("serving_ml", 1, 1000),
      serving_basis: oneOf("serving_basis", BASIS, false),
      use_within_days: num("use_within_days", 1, 365),
      kcal_per_100ml: num("kcal_per_100ml", 1, 9999, false),
      milk_base: oneOf("milk_base", MILK, false),
      origin_country: opt("origin_country"),
      tags,
      aliases: list("aliases"),
      barcode: opt("barcode"),
      discontinued: disc === "true",
      source_url: opt("source_url"),
      verified_on: verified,
    };
    if ((item.serving_g == null) !== (item.serving_ml == null)) bad("serving_g and serving_ml go together");
    if ((item.serving_g == null) !== (item.serving_basis == null)) bad("serving_basis goes with serving_g / serving_ml");
    items.push(item);
  });
  if (errors.length) throw new Error(`catalog: ${errors.length} problem(s)\n${errors.join("\n")}`);
  return items;
}

export function readCatalogFile(): CatalogItem[] {
  return parseCatalog(readFileSync(CATALOG_FILE, "utf8"));
}

/** Catalog rows held in memory for search; the catalog changes only on deploy. */
let cache: (CatalogItem & { id: string; haystack: string; words: Set<string> })[] = [];

const norm = (s: string) => s.toLowerCase().replace(/[\s()\-_/·.,]+/g, "");

const MARKET_WORDS: Record<CatalogItem["market"], string> = { kr: "국내판 정식수입", import: "수입판 직구 해외" };

function haystack(c: CatalogItem): string {
  const stage = c.stage ? `${c.stage}단계 ${c.stage}` : "";
  return norm([c.maker, c.brand, c.name, stage, c.aliases.join(" "), MARKET_WORDS[c.market], c.origin_country ?? "", c.barcode ?? ""].join(" "));
}

/** Latin words and tags ("ha", "ar", "a2", "pre"): short Latin queries match these whole, not inside "hipp". */
function latinWords(c: CatalogItem): Set<string> {
  const text = [c.name, c.brand, c.aliases.join(" ")].join(" ").toLowerCase();
  return new Set([...(text.match(/[a-z0-9+]+/g) ?? []), ...c.tags]);
}

/** Upsert the CSV into formula_catalog and refresh the in-memory search list. */
export async function syncCatalog(items: CatalogItem[] = readCatalogFile()): Promise<void> {
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(424243)`;
    for (const c of items) {
      const row = { ...c, listed: true, updated_at: new Date() };
      const cols = Object.keys(row).filter((k) => k !== "code") as (keyof typeof row)[];
      await tx`insert into formula_catalog ${tx(row)} on conflict (code) do update set ${tx(row, cols)}`;
    }
    const codes = items.map((c) => c.code);
    await tx`update formula_catalog set listed = false, updated_at = now() where listed and code <> all(${codes}::text[])`;
  });
  const rows = await sql<{ id: string; code: string }[]>`select id, code from formula_catalog where listed`;
  const ids = new Map(rows.map((r) => [r.code, r.id]));
  cache = items.map((c) => ({ ...c, id: ids.get(c.code)!, haystack: haystack(c), words: latinWords(c) }));
  console.log(`formula catalog: ${items.length} products`);
}

export type CatalogHit = CatalogItem & { id: string };

/**
 * Catalog entries matching every word of the query (spaces ignored, so "명작2단계" works),
 * current products first, then Korean market, then by name.
 */
export function searchCatalog(query: string, limit = 20): CatalogHit[] {
  const words = query.split(/\s+/).map(norm).filter(Boolean);
  // A word typed without spaces ("명작2단계") also matches by its pieces ("명작", "2단계").
  const pieces = (w: string) => w.match(/[0-9]+[가-힣]*|[가-힣]+|[a-z]+/g) ?? [w];
  const has = (c: (typeof cache)[number], w: string) =>
    /^[a-z]{1,3}$/.test(w) ? [...c.words].some((x) => x === w || (w.length === 3 && x.startsWith(w))) :
    c.haystack.includes(w) || pieces(w).every((p) => (/^[a-z]{1,3}$/.test(p) ? c.words.has(p) : c.haystack.includes(p)));
  const hits = cache.filter((c) => words.every((w) => has(c, w)));
  // A typed stage ("1", "2단계", "pre") ranks products of that stage first.
  const stages = new Set(words.flatMap((w) => pieces(w)).map((p) => p.replace(/단계$/, "")));
  const off = (c: CatalogItem) => Number(!(c.stage && stages.has(c.stage.toLowerCase())));
  hits.sort(
    (a, b) =>
      Number(a.discontinued) - Number(b.discontinued) ||
      off(a) - off(b) ||
      Number(a.market !== "kr") - Number(b.market !== "kr") ||
      a.name.localeCompare(b.name, "ko"),
  );
  return hits.slice(0, limit).map(({ haystack: _h, words: _w, ...c }) => c);
}

/** The catalog entry a reference names: its code, or the only search match. */
export function resolveCatalog(ref: string): CatalogHit {
  const r = ref.trim();
  const exact = cache.find((c) => c.code === r || c.id === r || norm(c.name) === norm(r));
  if (exact) return (({ haystack: _h, words: _w, ...c }) => c)(exact);
  const hits = searchCatalog(r, 11);
  if (hits.length === 1) return hits[0]!;
  if (hits.length === 0) {
    throw new UserError("CATALOG_NOT_FOUND", `분유 목록에서 '${r}'을(를) 찾지 못했습니다. 다른 이름으로 찾거나 name 으로 직접 등록하세요.`);
  }
  const more = hits.length > 10 ? " 외 더 있음" : "";
  throw new UserError(
    "CATALOG_AMBIGUOUS",
    `'${r}'에 해당하는 분유가 여럿입니다. 하나를 골라 catalog 에 code 를 주세요:\n` +
      hits.slice(0, 10).map((h) => `- ${h.name} (code: ${h.code})`).join("\n") + more,
  );
}

/** One line for the model: "앱솔루트 명작 2FL 2단계 800g (code: …) · 6~12개월 · 분유 4.3g당 물 30ml · 개봉 후 28일". */
export function describeCatalog(c: CatalogHit): string {
  const parts = [`${c.name} (code: ${c.code})`];
  if (c.market === "import") parts.push(`수입판${c.origin_country ? `·${c.origin_country}` : ""}`);
  if (c.age_from_months != null) parts.push(ageText(c));
  if (c.serving_g != null) parts.push(servingText(c));
  if (c.use_within_days != null) parts.push(`개봉 후 ${c.use_within_days}일`);
  if (c.discontinued) parts.push("단종");
  return parts.join(" · ");
}

/** "분유 4.6g당 물 30ml" or "분유 5.6g으로 40ml(완성량)". */
export function servingText(c: Pick<CatalogItem, "serving_g" | "serving_ml" | "serving_basis">): string {
  return c.serving_basis === "finished"
    ? `분유 ${c.serving_g}g으로 ${c.serving_ml}ml(완성량)`
    : `분유 ${c.serving_g}g당 물 ${c.serving_ml}ml`;
}

/** "0~6개월", or "12개월~" when open-ended. */
export function ageText(c: Pick<CatalogItem, "age_from_months" | "age_to_months">): string {
  return c.age_to_months == null ? `${c.age_from_months}개월~` : `${c.age_from_months}~${c.age_to_months}개월`;
}
