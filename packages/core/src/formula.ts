import { sql } from "./db.js";
import type { User } from "./auth.js";
import { type CatalogHit, servingText } from "./catalog.js";
import type { Food, Nutrients } from "./nutrition.js";
import { FORMULA_COST, type FamilyContext, UserError } from "./repo.js";

/**
 * Formula as family master data: products registered once, and cans of each product
 * with their own expiry date. Stock is the number of unopened cans; a can is in use
 * from `opened_on` until `finished_on`. Feeding amounts never change stock.
 */

export interface FormulaCan {
  id: string;
  product_id: string;
  status: "unopened" | "opened";
  expires_on: string | null;
  opened_on: string | null;
  /** Last day to use it: the expiry date, or for an opened can the earlier of expiry and opened + use_within_days. */
  use_by: string | null;
  days_left: number | null;
  /** What this can cost (won); null uses the product's default price. */
  price_won: number | null;
}

export interface FormulaProduct {
  id: string;
  name: string;
  /** Catalog entry it was picked from (code), when it was. */
  catalog_code: string | null;
  /** Energy in 100ml of milk, from the catalog entry. */
  kcal_per_100ml: number | null;
  use_within_days: number;
  memo: string | null;
  /** Default price of one can (won), for cans bought without a price of their own. */
  price_won: number | null;
  /** Powder in one can (g). */
  can_grams: number | null;
  /** Mixing ratio from the can: serving_g of powder per serving_ml of water. */
  serving_g: number | null;
  serving_ml: number | null;
  /** serving_ml is water added (water, or unknown when null) or milk made (finished). */
  serving_basis: "water" | "finished" | null;
  /** Price used for feedings now: the opened can's, else the default, else the next can's. */
  current_price: number | null;
  /** Cost of 100ml of milk (won) at current_price, when the can size and mixing ratio are known. */
  cost_per_100ml: number | null;
  last_used_at: string | null;
  /** Unopened cans. */
  stock: number;
  opened: FormulaCan | null;
  /** Unopened cans, soonest expiry first. */
  cans: FormulaCan[];
}

export interface FormulaAlert {
  product_id: string;
  product: string;
  kind: "expired" | "use_soon" | "expiring" | "out_of_stock";
  text: string;
}

export interface Inventory {
  today: string;
  products: FormulaProduct[];
  alerts: FormulaAlert[];
}

/** Unopened cans expiring within this many days are flagged. */
const EXPIRING_DAYS = 30;
/** An opened can is flagged this many days before it must be used up. */
const USE_SOON_DAYS = 3;

export async function inventory(ctx: FamilyContext): Promise<Inventory> {
  const tz = ctx.timezone;
  const today = await localToday(ctx);
  const products = await sql<Omit<FormulaProduct, "stock" | "opened" | "cans" | "current_price" | "cost_per_100ml">[]>`
    select p.id, p.name, fc.code as catalog_code, fc.kcal_per_100ml::float8 as kcal_per_100ml, p.use_within_days, p.memo, p.price_won, p.can_grams, p.serving_g::float8 as serving_g, p.serving_ml, p.serving_basis,
      (select max(r.at) from records r where r.formula_product_id = p.id) as last_used_at
    from formula_products p
    left join formula_catalog fc on fc.id = p.catalog_id
    where p.family_id = ${ctx.familyId} and not p.archived
    order by last_used_at desc nulls last, p.created_at`;
  const cans = await sql<FormulaCan[]>`
    select c.id, c.product_id,
      case when c.opened_on is null then 'unopened' else 'opened' end as status,
      to_char(c.expires_on, 'YYYY-MM-DD') as expires_on,
      to_char(c.opened_on, 'YYYY-MM-DD') as opened_on,
      to_char(u.use_by, 'YYYY-MM-DD') as use_by,
      (u.use_by - ${today}::date) as days_left,
      c.price_won
    from formula_cans c
    join formula_products p on p.id = c.product_id
    cross join lateral (
      select case when c.opened_on is null then c.expires_on
                  else least(c.expires_on, c.opened_on + p.use_within_days) end as use_by
    ) u
    where c.family_id = ${ctx.familyId} and c.finished_on is null and not p.archived
    order by u.use_by nulls last, c.created_at`;

  const list: FormulaProduct[] = products.map((p) => {
    const mine = cans.filter((c) => c.product_id === p.id);
    const unopened = mine.filter((c) => c.status === "unopened");
    const opened = mine.find((c) => c.status === "opened") ?? null;
    const current_price = (opened ? (opened.price_won ?? p.price_won) : (p.price_won ?? unopened[0]?.price_won)) ?? null;
    const cost_per_100ml =
      current_price != null && p.can_grams && p.serving_g && p.serving_ml ? (100 * p.serving_g * current_price) / (p.serving_ml * p.can_grams) : null;
    return { ...p, current_price, cost_per_100ml, stock: unopened.length, opened, cans: unopened };
  });

  const alerts: FormulaAlert[] = [];
  for (const p of list) {
    const add = (kind: FormulaAlert["kind"], text: string) => alerts.push({ product_id: p.id, product: p.name, kind, text });
    const o = p.opened;
    if (o && o.days_left != null) {
      if (o.days_left < 0) add("expired", `${p.name} 개봉한 통: 사용 기한(${o.use_by})이 지났어요`);
      else if (o.days_left <= USE_SOON_DAYS) add("use_soon", `${p.name} 개봉한 통: ${o.use_by}까지 써야 해요 (${dday(o.days_left)})`);
    }
    for (const c of p.cans) {
      if (c.days_left == null) continue;
      if (c.days_left < 0) add("expired", `${p.name} 미개봉 통: 유통기한(${c.expires_on})이 지났어요`);
      else if (c.days_left <= EXPIRING_DAYS) add("expiring", `${p.name} 미개봉 통: 유통기한 ${c.expires_on} (${dday(c.days_left)})`);
    }
    if (p.stock === 0) add("out_of_stock", `${p.name}: 남은 새 통이 없어요`);
  }
  return { today, products: list, alerts };
}

/**
 * What 100ml of each of the family's products holds, by product id, for products linked to a catalog
 * entry with label values. Removed products are included, for their past feedings. Read from the
 * catalog each time (unlike costs), so correcting a label value corrects past days too.
 */
export async function foods(ctx: FamilyContext): Promise<Record<string, Food>> {
  const rows = await sql<{ id: string; kcal: number; nutrients: Nutrients | null }[]>`
    select p.id, c.kcal_per_100ml::float8 as kcal, c.nutrients
    from formula_products p join formula_catalog c on c.id = p.catalog_id
    where p.family_id = ${ctx.familyId} and c.kcal_per_100ml is not null`;
  return Object.fromEntries(rows.map((r) => [r.id, { kcal: r.kcal, nutrients: r.nutrients ?? {} }]));
}

export function dday(n: number): string {
  return n === 0 ? "D-day" : n > 0 ? `D-${n}` : `D+${-n}`;
}

/** Find a registered product by id or name ("앱솔" finds 앱솔루트 명작 when it is the only match). */
export function resolveProduct(products: Pick<FormulaProduct, "id" | "name">[], ref: string) {
  if (products.length === 0) {
    throw new UserError("NO_FORMULA", "등록된 분유가 없습니다. manage_formula add_product 로 먼저 등록하세요.");
  }
  const needle = ref.trim().toLowerCase();
  const names = products.map((p) => p.name).join(", ");
  const exact = products.find((p) => p.id === ref.trim()) ?? products.find((p) => p.name.toLowerCase() === needle);
  if (exact) return exact;
  const partial = products.filter((p) => p.name.toLowerCase().includes(needle) || needle.includes(p.name.toLowerCase()));
  if (partial.length === 1) return partial[0]!;
  if (partial.length > 1) throw new UserError("FORMULA_AMBIGUOUS", `'${ref}'에 해당하는 분유가 여럿입니다: ${partial.map((p) => p.name).join(", ")}`);
  throw new UserError("FORMULA_NOT_FOUND", `'${ref}' 분유를 찾을 수 없습니다. 등록된 분유: ${names}`);
}

async function activeProducts(ctx: FamilyContext) {
  return sql<{ id: string; name: string }[]>`
    select p.id, p.name from formula_products p
    where p.family_id = ${ctx.familyId} and not p.archived
    order by (select max(r.at) from records r where r.formula_product_id = p.id) desc nulls last, p.created_at`;
}

/**
 * The product a formula feeding refers to: the one named, else the most recently used
 * (or the only one registered). Null when the family has registered none.
 */
export async function formulaFor(ctx: FamilyContext, ref: string | undefined): Promise<{ id: string; name: string } | null> {
  const products = await activeProducts(ctx);
  if (ref?.trim()) return resolveProduct(products, ref);
  return products[0] ?? null;
}

export async function findProduct(ctx: FamilyContext, ref: string | undefined) {
  if (!ref?.trim()) throw new UserError("MISSING_ARG", "product(분유 이름 또는 id)가 필요합니다.");
  return resolveProduct(await activeProducts(ctx), ref);
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

/** Can price, can size and mixing ratio; null clears a field. */
export interface Pricing {
  priceWon?: number | null;
  canGrams?: number | null;
  servingG?: number | null;
  servingMl?: number | null;
  servingBasis?: "water" | "finished" | null;
}

function pricingColumns(p: Pricing): Record<string, number | string | null> {
  const set: Record<string, number | string | null> = {};
  if (p.priceWon !== undefined) set.price_won = p.priceWon;
  if (p.canGrams !== undefined) set.can_grams = p.canGrams;
  if (p.servingG !== undefined) set.serving_g = p.servingG;
  if (p.servingMl !== undefined) set.serving_ml = p.servingMl;
  if (p.servingBasis !== undefined) set.serving_basis = p.servingBasis;
  return set;
}

/**
 * Give a cost to the product's formula feedings that have none yet (logged before the
 * pricing was complete). Feedings that already have a cost keep it.
 */
export async function priceUncosted(ctx: FamilyContext, productId: string): Promise<number> {
  await adoptUnlinked(ctx, productId);
  const rows = await sql`
    update records r set formula_cost_won = ${FORMULA_COST}
    where r.formula_product_id = ${productId} and r.family_id = ${ctx.familyId}
      and r.formula_cost_won is null and r.amount_ml is not null
    returning r.id`;
  return rows.length;
}

/**
 * Formula feedings logged with no product (before any was registered) belong to the
 * family's product when it has only one, so they show its name and get a cost.
 */
async function adoptUnlinked(ctx: FamilyContext, productId: string) {
  await sql`
    update records r set formula_product_id = ${productId}
    where r.family_id = ${ctx.familyId} and r.feed_kind = 'formula' and r.formula_product_id is null
      and (select count(*) from formula_products p where p.family_id = ${ctx.familyId} and not p.archived) = 1
      and exists (select 1 from formula_products p where p.id = ${productId} and p.family_id = ${ctx.familyId} and not p.archived)`;
}

/**
 * Catalog values for fields the caller did not give: the catalog fills what is left out,
 * an explicit value (null included) wins.
 */
export function withCatalog<T extends { useWithinDays?: number } & Pricing>(input: T, c: CatalogHit | undefined): T {
  if (!c) return input;
  return {
    ...input,
    useWithinDays: input.useWithinDays ?? c.use_within_days ?? undefined,
    canGrams: input.canGrams !== undefined ? input.canGrams : c.can_grams,
    servingG: input.servingG !== undefined ? input.servingG : c.serving_g,
    servingMl: input.servingMl !== undefined ? input.servingMl : c.serving_ml,
    servingBasis: input.servingBasis !== undefined ? input.servingBasis : c.serving_basis,
  };
}

export async function addProduct(
  ctx: FamilyContext,
  input: { name?: string; useWithinDays?: number; memo?: string; catalog?: CatalogHit } & Pricing,
) {
  const full = withCatalog(input, input.catalog);
  const name = (input.name ?? input.catalog?.name ?? "").trim();
  if (!name) throw new UserError("MISSING_ARG", "name(분유 이름) 또는 catalog(분유 목록에서 고른 제품)가 필요합니다.");
  const pricing = pricingColumns(full);
  try {
    const [row] = await sql<{ id: string; name: string }[]>`
      insert into formula_products ${sql({
        family_id: ctx.familyId,
        name,
        catalog_id: input.catalog?.id ?? null,
        use_within_days: full.useWithinDays ?? 28,
        memo: input.memo?.trim() || null,
        ...pricing,
      })}
      returning id, name`;
    await priceUncosted(ctx, row!.id);
    return row!;
  } catch (err) {
    if (isUniqueViolation(err)) throw new UserError("FORMULA_EXISTS", `'${name}'은(는) 이미 등록되어 있습니다.`);
    throw err;
  }
}

export async function updateProduct(
  ctx: FamilyContext,
  id: string,
  input: { name?: string; useWithinDays?: number; memo?: string | null; catalog?: CatalogHit } & Pricing,
): Promise<{ id: string; name: string; priced: number }> {
  input = withCatalog(input, input.catalog);
  const set: Record<string, unknown> = pricingColumns(input);
  if (input.catalog) set.catalog_id = input.catalog.id;
  if (input.name?.trim()) set.name = input.name.trim();
  if (input.useWithinDays !== undefined) set.use_within_days = input.useWithinDays;
  if (input.memo !== undefined) set.memo = input.memo?.trim() || null;
  if (Object.keys(set).length === 0) {
    throw new UserError("MISSING_ARG", "바꿀 항목(name, catalog, use_within_days, memo, price, can_grams, serving_g, serving_ml)을 주세요.");
  }
  try {
    const [row] = await sql<{ id: string; name: string }[]>`
      update formula_products set ${sql(set)} where id = ${id} and family_id = ${ctx.familyId} returning id, name`;
    const priced = Object.keys(pricingColumns(input)).length ? await priceUncosted(ctx, id) : 0;
    return { ...row!, priced };
  } catch (err) {
    if (isUniqueViolation(err)) throw new UserError("FORMULA_EXISTS", `'${input.name}'은(는) 이미 등록되어 있습니다.`);
    throw err;
  }
}

/** Hide a product from lists and pickers. Past feedings keep showing its name. */
export async function archiveProduct(ctx: FamilyContext, id: string) {
  await sql`update formula_products set archived = true where id = ${id} and family_id = ${ctx.familyId}`;
}

export async function addCans(ctx: FamilyContext, user: User, productId: string, count: number, expiresOn?: string, priceWon?: number) {
  await sql`
    insert into formula_cans (family_id, product_id, expires_on, price_won, created_by)
    select ${ctx.familyId}, ${productId}, ${expiresOn ?? null}::date, ${priceWon ?? null}::int, ${user.id}
    from generate_series(1, ${count}::int)`;
}


async function localToday(ctx: FamilyContext): Promise<string> {
  const [row] = await sql<{ d: string }[]>`select to_char(now() at time zone ${ctx.timezone}, 'YYYY-MM-DD') as d`;
  return row!.d;
}

interface CanRow {
  id: string;
  product_id: string;
  opened_on: string | null;
  finished_on: string | null;
}

async function getCan(ctx: FamilyContext, canId: string): Promise<CanRow> {
  if (!/^[0-9a-f-]{36}$/i.test(canId)) throw new UserError("BAD_CAN_ID", "통 id 형식이 올바르지 않습니다.");
  const [can] = await sql<CanRow[]>`
    select c.id, c.product_id, to_char(c.opened_on, 'YYYY-MM-DD') as opened_on, to_char(c.finished_on, 'YYYY-MM-DD') as finished_on
    from formula_cans c join formula_products p on p.id = c.product_id
    where c.id = ${canId} and c.family_id = ${ctx.familyId} and not p.archived`;
  if (!can) throw new UserError("CAN_NOT_FOUND", "해당 통을 찾을 수 없습니다.");
  return can;
}

/**
 * Open a can: the one given, else the unopened can of the product that expires first.
 * The product's can in use until now is marked finished on the same day.
 */
export async function openCan(ctx: FamilyContext, opts: { productId?: string; canId?: string; on?: string }) {
  const on = opts.on ?? (await localToday(ctx));
  return sql.begin(async (tx) => {
    let can: CanRow | undefined;
    if (opts.canId) {
      can = await getCan(ctx, opts.canId);
      if (can.opened_on) throw new UserError("CAN_ALREADY_OPEN", "이미 개봉한 통입니다.");
    } else {
      [can] = await tx<CanRow[]>`
        select id, product_id, null as opened_on, null as finished_on from formula_cans
        where product_id = ${opts.productId!} and family_id = ${ctx.familyId} and opened_on is null and finished_on is null
        order by expires_on nulls last, created_at limit 1`;
      if (!can) throw new UserError("NO_STOCK", "남은 새 통이 없습니다. add_cans 로 통을 추가하세요.");
    }
    await tx`update formula_cans set finished_on = greatest(opened_on, ${on}::date)
             where product_id = ${can.product_id} and family_id = ${ctx.familyId}
               and opened_on is not null and finished_on is null`;
    await tx`update formula_cans set opened_on = ${on}::date where id = ${can.id}`;
    return can.id;
  });
}

/** Mark the product's opened can (or the given can) as used up. */
export async function finishCan(ctx: FamilyContext, opts: { productId?: string; canId?: string; on?: string }) {
  const on = opts.on ?? (await localToday(ctx));
  const rows = opts.canId
    ? await sql`update formula_cans set finished_on = greatest(coalesce(opened_on, ${on}::date), ${on}::date),
                                         opened_on = coalesce(opened_on, ${on}::date)
                where id = ${(await getCan(ctx, opts.canId)).id} and finished_on is null returning id`
    : await sql`update formula_cans set finished_on = greatest(opened_on, ${on}::date)
                where product_id = ${opts.productId!} and family_id = ${ctx.familyId}
                  and opened_on is not null and finished_on is null returning id`;
  if (rows.length === 0) throw new UserError("NO_OPEN_CAN", "개봉한 통이 없습니다.");
}

export async function updateCan(
  ctx: FamilyContext,
  canId: string,
  input: { expiresOn?: string | null; openedOn?: string; priceWon?: number | null },
): Promise<{ priced: number }> {
  const can = await getCan(ctx, canId);
  const set: Record<string, unknown> = {};
  if (input.expiresOn !== undefined) set.expires_on = input.expiresOn;
  if (input.priceWon !== undefined) set.price_won = input.priceWon;
  if (input.openedOn !== undefined) {
    if (!can.opened_on) throw new UserError("CAN_NOT_OPEN", "아직 개봉하지 않은 통입니다. open_can 을 쓰세요.");
    set.opened_on = input.openedOn;
  }
  if (Object.keys(set).length === 0) throw new UserError("MISSING_ARG", "바꿀 항목(expires_on, opened_on, price)을 주세요.");
  await sql`update formula_cans set ${sql(set)} where id = ${can.id}`;
  return { priced: "price_won" in set || "opened_on" in set ? await priceUncosted(ctx, can.product_id) : 0 };
}

/** Delete a can entered by mistake. */
export async function removeCan(ctx: FamilyContext, canId: string) {
  const can = await getCan(ctx, canId);
  await sql`delete from formula_cans where id = ${can.id}`;
}

const krw = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

/** "800g · 분유 4.3g당 물 30ml · 기본 32,000원 · 100ml당 약 573원", or what is missing. */
export function describePricing(p: FormulaProduct): string {
  const parts: string[] = [];
  if (p.can_grams != null) parts.push(`${p.can_grams}g`);
  if (p.serving_g != null && p.serving_ml != null) parts.push(servingText(p));
  if (p.price_won != null) parts.push(`기본 가격 1통 ${krw(p.price_won)}`);
  if (p.cost_per_100ml != null) parts.push(`지금 100ml당 약 ${krw(p.cost_per_100ml)}`);
  if (p.cost_per_100ml == null) parts.push("비용 계산 안 됨(통 가격·용량·조유 기준 필요)");
  return parts.join(" · ");
}

const priceText = (c: FormulaCan) => (c.price_won != null ? ` · ${krw(c.price_won)}` : "");

/** Inventory as text for the model. */
export function describeInventory(inv: Inventory): string {
  if (inv.products.length === 0) return "등록된 분유가 없습니다. add_product 로 등록하세요.";
  const lines: string[] = [];
  for (const p of inv.products) {
    lines.push(`■ ${p.name} (id: ${p.id}) · 새 통 ${p.stock}개 · 개봉 후 ${p.use_within_days}일 내 사용${p.memo ? ` · ${p.memo}` : ""}`);
    lines.push(`  - ${describePricing(p)}`);
    lines.push(
      p.kcal_per_100ml != null
        ? `  - 영양정보: 100ml당 ${p.kcal_per_100ml}kcal`
        : p.catalog_code
          ? "  - 영양정보 없음(분유 목록에 아직 값이 없음)"
          : "  - 영양정보 없음(분유 목록 제품과 연결하면 열량·영양소를 계산: update_product 의 catalog)",
    );
    if (p.opened) {
      const o = p.opened;
      lines.push(`  - 사용 중: ${o.opened_on} 개봉${o.use_by ? `, ${o.use_by}까지 (${dday(o.days_left!)})` : ""}${priceText(o)} (id: ${o.id})`);
    }
    for (const c of p.cans) {
      lines.push(`  - 새 통: 유통기한 ${c.expires_on ? `${c.expires_on} (${dday(c.days_left!)})` : "미입력"}${priceText(c)} (id: ${c.id})`);
    }
  }
  if (inv.alerts.length) lines.push("", "알림:", ...inv.alerts.map((a) => `- ${a.text}`));
  return lines.join("\n");
}
