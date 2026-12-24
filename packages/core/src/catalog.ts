import { readFileSync } from "node:fs";
import { sql } from "./db.js";
import { nutrientProblems, type NutrientKey, type Nutrients } from "./nutrition.js";
import { UserError } from "./repo.js";

/**
 * Global formula catalog: formula products sold in Korea, collected by us and kept in
 * `data/formula_catalog.csv` (one row per sales unit: line × stage × form × size).
 * The CSV seeds `formula_catalog` (see seedCatalog); after that the table is edited with
 * manage_formula_catalog.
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
  /** Label values per 100ml of prepared milk. Null: not filled in yet; empty: cleared by an operator. */
  nutrients: Nutrients | null;
  milk_base: (typeof MILK)[number] | null;
  origin_country: string | null;
  tags: string[];
  aliases: string[];
  barcode: string | null;
  discontinued: boolean;
  source_url: string | null;
  verified_on: string | null;
  /** Research memo: what was checked where, what is still unknown. */
  notes: string | null;
}

const COLUMNS = [
  "code", "market", "maker", "brand", "name", "stage", "age_from_months", "age_to_months", "form",
  "can_grams", "pack_count", "serving_g", "serving_ml", "serving_basis", "use_within_days", "kcal_per_100ml", "nutrients",
  "milk_base", "origin_country", "tags", "aliases", "barcode", "discontinued", "source_url", "verified_on", "notes",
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

/** Rules across fields, shared by the CSV seed and manage_formula_catalog. */
export function itemProblems(c: CatalogItem): string[] {
  const out: string[] = [];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.code)) out.push(`code '${c.code}' must be lowercase letters, digits and hyphens`);
  for (const k of ["maker", "brand", "name"] as const) if (!c[k]?.trim()) out.push(`${k} is required`);
  if (!MARKETS.includes(c.market)) out.push("market must be kr or import");
  if (!FORMS.includes(c.form)) out.push("form must be powder, stick or liquid");
  if ((c.serving_g == null) !== (c.serving_ml == null)) out.push("serving_g and serving_ml go together");
  if ((c.serving_g == null) !== (c.serving_basis == null)) out.push("serving_basis goes with serving_g / serving_ml");
  if (c.age_from_months != null && c.age_to_months != null && c.age_to_months < c.age_from_months) out.push("age_to_months is before age_from_months");
  for (const t of c.tags) if (!TAGS.includes(t as (typeof TAGS)[number])) out.push(`tag '${t}' must be one of ${TAGS.join("/")}`);
  out.push(...nutrientProblems(c.kcal_per_100ml, c.nutrients));
  return out;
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

    // "protein_g=1.4;fat_g=3.5"; itemProblems checks the names and values.
    const nutrients: Nutrients = {};
    for (const pair of list("nutrients")) {
      const [key = "", value = ""] = pair.split("=").map((x) => x.trim());
      if (!value) bad(`nutrients '${pair}' must be name=value`);
      if (key in nutrients) bad(`nutrient '${key}' is given twice`);
      nutrients[key as NutrientKey] = Number(value);
    }

    const code = get("code");
    if (seen.has(code)) bad(`code '${code}' is duplicated`);
    seen.add(code);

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
      nutrients: Object.keys(nutrients).length ? nutrients : null,
      milk_base: oneOf("milk_base", MILK, false),
      origin_country: opt("origin_country"),
      tags,
      aliases: list("aliases"),
      barcode: opt("barcode"),
      discontinued: disc === "true",
      source_url: opt("source_url"),
      verified_on: verified,
      notes: opt("notes"),
    };
    for (const e of itemProblems(item)) bad(e);
    items.push(item);
  });
  if (errors.length) throw new Error(`catalog: ${errors.length} problem(s)\n${errors.join("\n")}`);
  return items;
}

export function readCatalogFile(): CatalogItem[] {
  return parseCatalog(readFileSync(CATALOG_FILE, "utf8"));
}

const norm = (s: string) => s.toLowerCase().replace(/[\s()\-_/·.,]+/g, "");

const MARKET_WORDS: Record<CatalogItem["market"], string> = { kr: "국내판 정식수입", import: "수입판 직구 해외" };

function haystack(c: CatalogItem): string {
  const stage = c.stage ? `${c.stage}단계 ${c.stage}` : "";
  return norm([c.maker, c.brand, c.name, stage, c.aliases.join(" "), MARKET_WORDS[c.market], c.origin_country ?? "", c.barcode ?? "", c.code].join(" "));
}

/** Latin words and tags ("ha", "ar", "a2", "pre"): short Latin queries match these whole, not inside "hipp". */
function latinWords(c: CatalogItem): Set<string> {
  const text = [c.name, c.brand, c.aliases.join(" ")].join(" ").toLowerCase();
  return new Set([...(text.match(/[a-z0-9+]+/g) ?? []), ...c.tags]);
}

export type CatalogHit = CatalogItem & { id: string; listed: boolean };

/**
 * Seed the catalog from the CSV: rows whose code is not in the table yet are added; rows
 * already there are left alone, since the catalog is edited with manage_formula_catalog.
 * The one exception is nutrients never filled in (null): they are added from the CSV, with the
 * energy if that is missing too. An operator's values, or their clearing them, stay.
 */
export async function seedCatalog(items: CatalogItem[] = readCatalogFile()): Promise<void> {
  const { added, filled } = await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(424243)`;
    let [added, filled] = [0, 0];
    for (const c of items) {
      const row = { ...c, nutrients: c.nutrients && tx.json(c.nutrients) };
      const made = await tx`insert into formula_catalog ${tx(row)} on conflict (code) do nothing returning id`;
      added += made.length;
      if (made.length || !c.nutrients) continue;
      const rows = await tx`
        update formula_catalog set nutrients = ${tx.json(c.nutrients)}, kcal_per_100ml = coalesce(kcal_per_100ml, ${c.kcal_per_100ml})
        where code = ${c.code} and nutrients is null returning id`;
      filled += rows.length;
    }
    return { added, filled };
  });
  if (added) console.log(`formula catalog: ${added} products seeded`);
  if (filled) console.log(`formula catalog: nutrients added to ${filled} products`);
}

/** Catalog rows; the catalog is a few hundred rows, so search runs over all of them in memory. */
async function loadCatalog(opts: { unlisted?: boolean } = {}): Promise<CatalogHit[]> {
  return sql<CatalogHit[]>`
    select id, code, market, maker, brand, name, stage, age_from_months, age_to_months, form,
      can_grams, pack_count, serving_g::float8 as serving_g, serving_ml, serving_basis, use_within_days,
      kcal_per_100ml::float8 as kcal_per_100ml, nutrients, milk_base, origin_country, tags, aliases, barcode,
      discontinued, source_url, to_char(verified_on, 'YYYY-MM-DD') as verified_on, notes, listed
    from formula_catalog
    where listed or ${opts.unlisted ?? false}`;
}

/**
 * Catalog entries matching every word of the query (spaces ignored, so "명작2단계" works),
 * current products first, then the typed stage, then Korean market, then by name.
 */
export async function searchCatalog(query: string, limit = 20, opts: { unlisted?: boolean } = {}): Promise<CatalogHit[]> {
  const words = query.split(/\s+/).map(norm).filter(Boolean);
  // A word typed without spaces ("명작2단계") also matches by its pieces ("명작", "2단계").
  const pieces = (w: string) => w.match(/[0-9]+[가-힣]*|[가-힣]+|[a-z]+/g) ?? [w];
  const rows = (await loadCatalog(opts)).map((c) => ({ c, hay: haystack(c), latin: latinWords(c) }));
  const short = (w: string) => /^[a-z]{1,3}$/.test(w);
  const has = (r: (typeof rows)[number], w: string) =>
    short(w)
      ? [...r.latin].some((x) => x === w || (w.length === 3 && x.startsWith(w)))
      : r.hay.includes(w) || pieces(w).every((p) => (short(p) ? r.latin.has(p) : r.hay.includes(p)));
  const hits = rows.filter((r) => words.every((w) => has(r, w))).map((r) => r.c);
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
  return hits.slice(0, limit);
}

export async function getCatalog(code: string): Promise<CatalogHit | null> {
  const r = code.trim();
  return (await loadCatalog({ unlisted: true })).find((c) => c.code === r || c.id === r) ?? null;
}

/** The listed catalog entry a reference names: its code, or the only search match. */
export async function resolveCatalog(ref: string): Promise<CatalogHit> {
  const r = ref.trim();
  const all = await loadCatalog();
  const exact = all.find((c) => c.code === r || c.id === r || norm(c.name) === norm(r));
  if (exact) return exact;
  const hits = await searchCatalog(r, 11);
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

/** Fields of a catalog entry to save: code identifies it; a field left out keeps its value (null clears it). */
export type CatalogPatch = { code: string } & Partial<Omit<CatalogItem, "code">>;

const REQUIRED_NEW = ["market", "maker", "brand", "name", "form"] as const;

/**
 * Add or change catalog entries (by code), all or nothing. Returns what happened to each.
 * Families that already picked an entry keep the values copied then.
 */
export async function saveCatalog(patches: CatalogPatch[], userId: string): Promise<{ code: string; name: string; created: boolean }[]> {
  const codes = patches.map((p) => p.code);
  const dup = codes.find((c, i) => codes.indexOf(c) !== i);
  if (dup) throw new UserError("CATALOG_INVALID", `code '${dup}'가 두 번 들어 있습니다.`);
  const existing = new Map((await loadCatalog({ unlisted: true })).map((c) => [c.code, c]));
  const errors: string[] = [];
  const rows = patches.map((p) => {
    const old = existing.get(p.code);
    const lacking = old ? [] : REQUIRED_NEW.filter((k) => p[k] == null);
    if (lacking.length) errors.push(`${p.code}: 새 제품에는 ${lacking.join(", ")}이(가) 필요합니다`);
    const base: CatalogItem = old ?? {
      code: p.code, market: "kr", maker: "", brand: "", name: "", stage: null, age_from_months: null, age_to_months: null,
      form: "powder", can_grams: null, pack_count: null, serving_g: null, serving_ml: null, serving_basis: null,
      use_within_days: null, kcal_per_100ml: null, nutrients: null, milk_base: null, origin_country: null, tags: [], aliases: [],
      barcode: null, discontinued: false, source_url: null, verified_on: null, notes: null,
    };
    const merged = { ...base } as Record<string, unknown>;
    for (const [k, v] of Object.entries(p)) if (v !== undefined && k in base) merged[k] = v;
    const item = merged as unknown as CatalogItem;
    // Cleared on purpose, so the seed does not fill it in again.
    if (p.nutrients === null) item.nutrients = {};
    if (!lacking.length) for (const e of itemProblems(item)) errors.push(`${p.code}: ${e}`);
    return { item, created: !old };
  });
  if (errors.length) throw new UserError("CATALOG_INVALID", `저장하지 않았습니다. 고칠 점:\n- ${errors.join("\n- ")}`);
  await sql.begin(async (tx) => {
    for (const { item } of rows) {
      const { id: _id, listed: _l, ...fields } = item as CatalogItem & { id?: string; listed?: boolean };
      const row = { ...fields, nutrients: fields.nutrients && tx.json(fields.nutrients), updated_at: new Date(), updated_by: userId };
      const cols = Object.keys(row).filter((k) => k !== "code") as (keyof typeof row)[];
      await tx`insert into formula_catalog ${tx(row)} on conflict (code) do update set ${tx(row, cols)}`;
    }
  });
  return rows.map(({ item, created }) => ({ code: item.code, name: item.name, created }));
}

/** Hide an entry from pickers (listed = false) or show it again. Families keep their links. */
export async function setListed(code: string, listed: boolean, userId: string): Promise<{ code: string; name: string }> {
  const [row] = await sql<{ code: string; name: string }[]>`
    update formula_catalog set listed = ${listed}, updated_at = now(), updated_by = ${userId}
    where code = ${code.trim()} returning code, name`;
  if (!row) throw new UserError("CATALOG_NOT_FOUND", `분유 목록에 code '${code}'가 없습니다.`);
  return row;
}

/** One line for the model: "앱솔루트 명작 2FL 2단계 800g (code: …) · 6~12개월 · 분유 4.3g당 물 30ml · 개봉 후 28일". */
export function describeCatalog(c: CatalogHit): string {
  const parts = [`${c.name} (code: ${c.code})`];
  if (c.market === "import") parts.push(`수입판${c.origin_country ? `·${c.origin_country}` : ""}`);
  if (c.age_from_months != null) parts.push(ageText(c));
  if (c.serving_g != null) parts.push(servingText(c));
  if (c.use_within_days != null) parts.push(`개봉 후 ${c.use_within_days}일`);
  if (c.kcal_per_100ml != null) parts.push(`100ml당 ${c.kcal_per_100ml}kcal`);
  if (c.discontinued) parts.push("단종");
  if (!c.listed) parts.push("목록에서 숨김");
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
