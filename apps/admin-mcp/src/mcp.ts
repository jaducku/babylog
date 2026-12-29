import type { CallAudit } from "@babylog/core/audit";
import type { User } from "@babylog/core/auth";
import * as catalog from "@babylog/core/catalog";
import { NUTRIENTS } from "@babylog/core/nutrition";
import { UserError } from "@babylog/core/repo";
import { guarded, ok, say } from "@babylog/mcp-kit";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");

/** Operator tools, for a user already checked to have the realm role admin. */
export function createOperatorServer(user: User, audit: CallAudit | null): McpServer {
  const guard = guarded(audit);
  const server = new McpServer(
    { name: "baby-log-operator", title: "베이비로그 운영", version: "0.1.0" },
    {
      instructions:
        "베이비로그 운영자 도구. 모든 가족이 분유를 등록할 때 고르는 분유 목록(국내 판매 분유 기준정보)을 관리한다. " +
        "제품을 조사할 때는 제조사 공식 페이지·캔 표시사항 같은 근거를 확인하고 source_url·notes 에 남긴다. 조유 기준과 영양성분은 추측하지 않는다.",
    },
  );

  const item = z.object({
    code: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80)
      .describe("고유키: 소문자·숫자·하이픈 {제조사}-{라인}-{단계}-{형태}-{용량}, 예 maeil-myungjak2fl-2-powder-800, aptamil-de-pronutra-1-powder-800"),
    market: z.enum(["kr", "import"]).optional().describe("kr=국내 정식 유통, import=해외 직구·병행수입판"),
    maker: z.string().min(1).max(40).optional().describe("제조·브랜드사 (매일유업, 뉴트리시아, 힙 …)"),
    brand: z.string().min(1).max(60).optional().describe("제품라인 (앱솔루트 명작 2FL)"),
    name: z.string().min(1).max(80).optional().describe("앱에 보일 이름 (앱솔루트 명작 2FL 2단계 800g, 압타밀 프로누트라 1 (독일판) 800g)"),
    stage: z.string().max(10).nullable().optional().describe("단계: Pre, 1, 2, 3, 4 …"),
    age_from_months: z.number().int().min(0).max(120).nullable().optional(),
    age_to_months: z.number().int().min(0).max(120).nullable().optional(),
    form: z.enum(["powder", "stick", "liquid"]).optional(),
    can_grams: z.number().int().min(1).max(100_000).nullable().optional().describe("1 판매단위 총 g (스틱은 개수×g)"),
    pack_count: z.number().int().min(1).max(1000).nullable().optional().describe("스틱·큐브 개수"),
    serving_g: z.number().positive().max(1000).nullable().optional().describe("조유 기준 분유 g (스푼 1개 무게)"),
    serving_ml: z.number().int().min(1).max(1000).nullable().optional().describe("조유 기준 ml"),
    serving_basis: z.enum(["water", "finished"]).nullable().optional()
      .describe("serving_ml 이 물 양이면 water(유럽판 '4.6g+물30ml'), 완성량이면 finished(국내판 '1스푼으로 40ml')"),
    use_within_days: z.number().int().min(1).max(365).nullable().optional().describe("개봉 후 사용 일수 (4주=28)"),
    kcal_per_100ml: z.number().positive().max(9999).nullable().optional().describe("조유한 분유 100ml당 열량"),
    nutrients: z
      .object(Object.fromEntries(NUTRIENTS.map((n) => [n.key, z.number().min(0).max(n.max).optional().describe(n.name)])))
      .strict()
      .nullable()
      .optional()
      .describe(
        "조유한 분유 100ml당 영양성분(제품 표시값). 주면 통째로 바뀐다. 이름 끝이 단위(g, mg, ug=µg)이니 맞춰 넣는다. " +
          "표시가 분유 100g당뿐이면 표준 조유 농도로 100ml 값을 계산하고 notes 에 적는다. 표시가 없는 항목은 뺀다",
      ),
    milk_base: z.enum(["cow", "goat", "soy", "other"]).nullable().optional(),
    origin_country: z.string().max(30).nullable().optional().describe("제조국 (대한민국, 독일 …)"),
    tags: z.array(z.enum(catalog.TAGS)).optional(),
    aliases: z.array(z.string().min(1).max(40)).max(30).optional().describe("검색 별칭 (명작, 독일압타밀 …). 주면 통째로 바뀐다"),
    barcode: z.string().max(20).nullable().optional(),
    discontinued: z.boolean().optional(),
    source_url: z.string().url().max(500).nullable().optional().describe("근거 페이지"),
    verified_on: dateSchema.nullable().optional().describe("확인한 날 YYYY-MM-DD"),
    notes: z.string().max(2000).nullable().optional().describe("조사 메모: 무엇을 어디서 확인했는지, 남은 것"),
  });
  server.registerTool(
    "manage_formula_catalog",
    {
      title: "분유 목록 관리 (운영자)",
      description:
        "운영자 전용: 모든 가족이 고르는 분유 목록(국내 판매 분유 기준정보)을 관리한다. " +
        "search=찾기(query, 숨긴 것 포함하려면 include_unlisted), get=한 제품 전체 정보(code), " +
        "save=추가·수정(items 배열, code 기준. 없는 code 는 새로 만들며 market·maker·brand·name·form 필수, " +
        "있는 code 는 준 항목만 바뀌고 null 은 지운다. 하나라도 틀리면 아무것도 저장하지 않는다), " +
        "unlist / relist=목록에서 숨기기·다시 보이기(code). " +
        "한 행은 판매 단위(제품라인×단계×형태×용량). 조유 기준·영양성분은 제품 표시값만 넣고 추측하지 않는다. " +
        "이미 고른 가족의 용량·조유 기준은 바뀌지 않지만(등록 때 복사), 열량·영양성분은 연결된 가족의 지난 기록 계산에도 바로 반영된다.",
      inputSchema: z.object({
        action: z.enum(["search", "get", "save", "unlist", "relist"]),
        query: z.string().max(100).optional(),
        include_unlisted: z.boolean().optional(),
        code: z.string().max(80).optional(),
        items: z.array(item).min(1).max(50).optional(),
      }),
      annotations: { destructiveHint: true, openWorldHint: false },
    },
    guard(async (a) => {
      const need = (v: unknown, what: string) => {
        if (v == null || v === "") throw new UserError("MISSING_ARG", `${what}가 필요합니다.`);
      };
      switch (a.action) {
        case "search": {
          const hits = await catalog.searchCatalog(a.query ?? "", 100, { unlisted: a.include_unlisted });
          const missing = (h: catalog.CatalogHit) =>
            [h.serving_g == null && h.form !== "liquid" && "조유", h.use_within_days == null && "개봉후일수", h.kcal_per_100ml == null && "kcal", !Object.keys(h.nutrients ?? {}).length && "영양성분"]
              .filter(Boolean).join("·");
          return say(
            hits.length
              ? `${hits.length}개${hits.length === 100 ? "(최대 100개, 검색어를 좁히세요)" : ""}:\n` +
                  hits.map((h) => `- ${catalog.describeCatalog(h)}${missing(h) ? ` [없음: ${missing(h)}]` : ""}`).join("\n")
              : "찾는 제품이 없습니다.",
            { items: hits.map(({ nutrients: _, ...h }) => h) }, // get has them
          );
        }
        case "get": {
          need(a.code, "code");
          const c = await catalog.getCatalog(a.code!);
          if (!c) throw new UserError("CATALOG_NOT_FOUND", `분유 목록에 code '${a.code}'가 없습니다.`);
          return ok(JSON.stringify(c, null, 2), { item: c });
        }
        case "save": {
          need(a.items, "items");
          const saved = await catalog.saveCatalog(a.items!, user.id);
          const made = saved.filter((s) => s.created).length;
          return say(
            `저장했습니다: 새 제품 ${made}개, 수정 ${saved.length - made}개\n` +
              saved.map((s) => `- ${s.created ? "추가" : "수정"} ${s.name} (code: ${s.code})`).join("\n"),
            { saved },
          );
        }
        case "unlist":
        case "relist": {
          need(a.code, "code");
          const r = await catalog.setListed(a.code!, a.action === "relist", user.id);
          return ok(`${r.name} (code: ${r.code})을(를) 목록에서 ${a.action === "relist" ? "다시 보이게 했습니다" : "숨겼습니다"}.`);
        }
      }
    }),
  );

  return server;
}
