/**
 * The Korean national immunization schedule for children (국가예방접종, KDCA 표준예방접종일정표)
 * worked out against a baby's birth date and the shots given. Static data and arithmetic, no
 * database, so the web app's service worker can use it in the browser too.
 */

// ---------------------------------------------------------------- schedule

export interface DoseDef {
  n: number;
  /** Recommended time as people say it: "생후 2개월", "만 4–6세", "1차 후 6–18개월". */
  when: string;
  /** Recommended age window in months from birth, inclusive: [2, 2] is the whole third month. */
  months?: [number, number];
  /** Recommended age window in days (BCG: within 4 weeks). */
  days?: [number, number];
  /** Window in days after the previous dose was given. */
  afterPrev?: [number, number];
}

export interface VaccineDef {
  code: string;
  name: string;
  /** What it protects against. */
  disease: string;
  national: boolean;
  /** Other names people use for it, for finding it. */
  aliases: string[];
  /** Product names (also found, and kept as the record's product). */
  products?: string[];
  /** National schedule doses; optional vaccines have none (their doses are just counted). */
  doses: DoseDef[];
  /** Alternatives of which a baby gets one (rotavirus: 2 or 3 doses; Japanese encephalitis: inactivated or live). */
  group?: { key: string; label: string };
  note?: string;
}

const m = (a: number, b = a): [number, number] => [a, b];

export const VACCINES: VaccineDef[] = [
  {
    code: "bcg", name: "BCG", disease: "결핵", national: true, aliases: ["결핵", "비씨지", "bcg"],
    doses: [{ n: 1, when: "생후 4주 이내", days: [0, 28] }],
  },
  {
    code: "hepb", name: "B형간염", disease: "B형간염", national: true, aliases: ["hepb", "b형간염", "b간염"], products: ["헤파박스", "유박스"],
    doses: [
      { n: 1, when: "출생 시", days: [0, 7] },
      { n: 2, when: "생후 1개월", months: m(1) },
      { n: 3, when: "생후 6개월", months: m(6) },
    ],
    note: "B형간염 양성 산모에게서 태어났으면 출생 즉시 면역글로불린과 함께 맞고 일정이 다릅니다.",
  },
  {
    code: "dtap", name: "DTaP", disease: "디프테리아·파상풍·백일해", national: true,
    aliases: ["dtap", "디티에이피", "디프테리아", "파상풍", "백일해"], products: ["인판릭스", "보령디티에이피"],
    doses: [
      { n: 1, when: "생후 2개월", months: m(2) },
      { n: 2, when: "생후 4개월", months: m(4) },
      { n: 3, when: "생후 6개월", months: m(6) },
      { n: 4, when: "생후 15–18개월", months: m(15, 18) },
      { n: 5, when: "만 4–6세", months: m(48, 83) },
    ],
  },
  {
    code: "tdap", name: "Tdap/Td", disease: "디프테리아·파상풍·백일해", national: true, aliases: ["tdap", "td"], products: ["부스트릭스", "아다셀"],
    doses: [{ n: 1, when: "만 11–12세", months: m(132, 155) }],
  },
  {
    code: "ipv", name: "IPV", disease: "폴리오", national: true, aliases: ["ipv", "폴리오", "소아마비"], products: ["이모박스"],
    doses: [
      { n: 1, when: "생후 2개월", months: m(2) },
      { n: 2, when: "생후 4개월", months: m(4) },
      { n: 3, when: "생후 6–18개월", months: m(6, 18) },
      { n: 4, when: "만 4–6세", months: m(48, 83) },
    ],
  },
  {
    code: "hib", name: "Hib", disease: "b형 헤모필루스 인플루엔자", national: true, aliases: ["hib", "히브", "뇌수막염"], products: ["악티브", "퍼백스"],
    doses: [
      { n: 1, when: "생후 2개월", months: m(2) },
      { n: 2, when: "생후 4개월", months: m(4) },
      { n: 3, when: "생후 6개월", months: m(6) },
      { n: 4, when: "생후 12–15개월", months: m(12, 15) },
    ],
  },
  {
    code: "pcv", name: "폐렴구균", disease: "폐렴구균", national: true,
    aliases: ["pcv", "폐구균", "폐렴구균"], products: ["프리베나", "신플로릭스", "박스뉴반스", "캡박시브"],
    doses: [
      { n: 1, when: "생후 2개월", months: m(2) },
      { n: 2, when: "생후 4개월", months: m(4) },
      { n: 3, when: "생후 6개월", months: m(6) },
      { n: 4, when: "생후 12–15개월", months: m(12, 15) },
    ],
  },
  {
    code: "rv1", name: "로타바이러스 (로타릭스)", disease: "로타바이러스", national: true, aliases: ["rv1"], products: ["로타릭스", "rotarix"],
    group: { key: "rv", label: "로타릭스(2회) 또는 로타텍(3회) 중 하나" },
    doses: [
      { n: 1, when: "생후 2개월", months: m(2) },
      { n: 2, when: "생후 4개월", months: m(4) },
    ],
    note: "1차는 생후 14주 6일까지 시작하고, 마지막 접종은 생후 8개월 0일까지 마칩니다. 그 뒤로는 맞지 않습니다.",
  },
  {
    code: "rv5", name: "로타바이러스 (로타텍)", disease: "로타바이러스", national: true, aliases: ["rv5"], products: ["로타텍", "rotateq"],
    group: { key: "rv", label: "로타릭스(2회) 또는 로타텍(3회) 중 하나" },
    doses: [
      { n: 1, when: "생후 2개월", months: m(2) },
      { n: 2, when: "생후 4개월", months: m(4) },
      { n: 3, when: "생후 6개월", months: m(6) },
    ],
    note: "1차는 생후 14주 6일까지 시작하고, 마지막 접종은 생후 8개월 0일까지 마칩니다. 그 뒤로는 맞지 않습니다.",
  },
  {
    code: "mmr", name: "MMR", disease: "홍역·유행성이하선염·풍진", national: true, aliases: ["mmr", "홍역", "볼거리", "풍진", "엠엠알"], products: ["프리오릭스"],
    doses: [
      { n: 1, when: "생후 12–15개월", months: m(12, 15) },
      { n: 2, when: "만 4–6세", months: m(48, 83) },
    ],
  },
  {
    code: "var", name: "수두", disease: "수두", national: true, aliases: ["var", "수두"], products: ["바리박스", "스카이바리셀라", "배리셀라"],
    doses: [{ n: 1, when: "생후 12–15개월", months: m(12, 15) }],
    note: "2차(만 4–6세)는 국가접종이 아니어서 선택 접종으로 기록합니다.",
  },
  {
    code: "hepa", name: "A형간염", disease: "A형간염", national: true, aliases: ["hepa", "a형간염", "a간염"], products: ["하브릭스", "박타"],
    doses: [
      { n: 1, when: "생후 12–23개월", months: m(12, 23) },
      { n: 2, when: "1차 후 6–18개월", afterPrev: [182, 548] },
    ],
  },
  {
    code: "ijev", name: "일본뇌염 (불활성화)", disease: "일본뇌염", national: true, aliases: ["ijev", "일본뇌염 불활성화", "일본뇌염 사백신"], products: ["보령세포배양일본뇌염", "녹십자세포배양일본뇌염"],
    group: { key: "je", label: "불활성화 백신(5회) 또는 약독화 생백신(2회) 중 하나" },
    doses: [
      { n: 1, when: "생후 12–23개월", months: m(12, 23) },
      { n: 2, when: "1차 후 7–30일", afterPrev: [7, 30] },
      { n: 3, when: "2차 후 11개월", afterPrev: [334, 395] },
      { n: 4, when: "만 6세", months: m(72, 83) },
      { n: 5, when: "만 12세", months: m(144, 155) },
    ],
  },
  {
    code: "ljev", name: "일본뇌염 (생백신)", disease: "일본뇌염", national: true, aliases: ["ljev", "일본뇌염 생백신"], products: ["이모젭", "씨디제박스"],
    group: { key: "je", label: "불활성화 백신(5회) 또는 약독화 생백신(2회) 중 하나" },
    doses: [
      { n: 1, when: "생후 12–23개월", months: m(12, 23) },
      { n: 2, when: "1차 후 12개월", afterPrev: [365, 425] },
    ],
  },
  {
    code: "hpv", name: "HPV", disease: "사람유두종바이러스", national: true, aliases: ["hpv", "자궁경부암"], products: ["가다실", "서바릭스"],
    doses: [
      { n: 1, when: "만 12세", months: m(144, 155) },
      { n: 2, when: "1차 후 6–12개월", afterPrev: [182, 365] },
    ],
    note: "국가접종은 만 12세 여아·남아 대상입니다(남아는 2026년부터).",
  },
  // influenza is national for 6 months to 14 years (2026–27 season) but yearly, so it is worked out by season (fluStatus)
  {
    code: "flu", name: "인플루엔자", disease: "인플루엔자", national: true, aliases: ["flu", "독감", "인플루엔자"],
    doses: [],
    note: "생후 6개월부터 만 14세까지 매년 국가접종입니다. 만 9세 미만이고 지금까지 1회 이하로 맞았으면 그 절기에 4주 이상 간격으로 2회.",
  },
  // optional (유료) vaccines: recorded and counted, not scheduled
  { code: "var2", name: "수두 2차", disease: "수두", national: false, aliases: ["수두 2차", "수두2차"], doses: [], note: "보통 만 4–6세" },
  {
    code: "menacwy", name: "수막구균 ACWY", disease: "수막구균", national: false,
    aliases: ["수막구균", "menacwy"], products: ["멘비오", "메낙트라", "멘쿼드피", "니멘릭스"], doses: [],
  },
  { code: "menb", name: "수막구균 B", disease: "수막구균 B군", national: false, aliases: ["menb", "수막구균 b"], products: ["벡세로"], doses: [] },
  { code: "rsv", name: "RSV 항체주사", disease: "RSV", national: false, aliases: ["rsv", "니르세비맙", "호흡기세포융합바이러스"], products: ["베이포투스"], doses: [] },
  { code: "covid", name: "코로나19", disease: "코로나19", national: false, aliases: ["코로나", "covid"], doses: [] },
  { code: "other", name: "기타", disease: "", national: false, aliases: ["기타"], doses: [] },
];

/** Combination vaccines given as one shot: recording one records the next dose of each part. */
export const COMBOS: { code: string; name: string; parts: string[]; aliases: string[] }[] = [
  { code: "dtap-ipv", name: "DTaP-IPV", parts: ["dtap", "ipv"], aliases: ["dtap-ipv", "테트락심", "인판릭스-ipv", "인판릭스ipv", "콰드라셀"] },
  { code: "dtap-ipv-hib", name: "DTaP-IPV/Hib", parts: ["dtap", "ipv", "hib"], aliases: ["dtap-ipv/hib", "dtap-ipv-hib", "펜탁심", "5가", "5가혼합"] },
];

const BY_CODE = new Map(VACCINES.map((v) => [v.code, v]));
export const vaccineDef = (code: string): VaccineDef | undefined => BY_CODE.get(code);

// ---------------------------------------------------------------- dates

const DAY = 86_400_000;
const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => iso(utc(d) + n * DAY);
/** "YYYY-MM-DD" plus whole months; a 31st becomes the month's last day in shorter months. */
export function addMonths(d: string, n: number): string {
  const [y, mo, day] = d.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, mo - 1 + n + 1, 0)).getUTCDate();
  return iso(Date.UTC(y, mo - 1 + n, Math.min(day, last)));
}
const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DAY);

// ---------------------------------------------------------------- records

export interface VaccinationRow {
  id: string;
  baby_id: string;
  vaccine: string;
  dose: number | null;
  /** Name for 'other' vaccines. */
  name: string | null;
  given_on: string;
  product: string | null;
  place: string | null;
  memo: string | null;
  created_by_name: string | null;
}

// ---------------------------------------------------------------- plan

export type DoseStatus = "done" | "overdue" | "due" | "soon" | "later";

export interface PlanItem {
  key: string;
  vaccine: string;
  name: string;
  disease: string;
  dose: number;
  doses: number;
  when: string;
  status: DoseStatus;
  /** Recommended window (from, until), when it can be worked out. */
  from: string | null;
  until: string | null;
  given: VaccinationRow | null;
  /** Alternatives to choose between, until one is chosen. */
  choice: string | null;
  note: string | null;
}

export interface FluStatus {
  /** "2026–27" */
  season: string;
  /** Doses wanted this season (2 for the first season under 9). */
  needed: number;
  given: VaccinationRow[];
  status: "done" | "due" | "later" | "none";
  /** When the baby turns 6 months, if not yet. */
  from: string | null;
}

export interface VaccinePlan {
  birth_date: string | null;
  today: string;
  items: PlanItem[];
  flu: FluStatus | null;
  /** Shots outside the dose schedule (influenza, optional and other), newest first. */
  others: VaccinationRow[];
  counts: { done: number; overdue: number; due: number; soon: number; total_to_date: number; done_to_date: number };
}

const SOON_DAYS = 30;

function statusOf(from: string, until: string, today: string): DoseStatus {
  if (today > until) return "overdue";
  if (today >= from) return "due";
  if (daysBetween(today, from) <= SOON_DAYS) return "soon";
  return "later";
}

function fluSeason(today: string): { start: string; end: string; label: string } {
  const y = Number(today.slice(0, 4));
  const startYear = Number(today.slice(5, 7)) >= 9 ? y : y - 1;
  return { start: `${startYear}-09-01`, end: `${startYear + 1}-08-31`, label: `${startYear}–${String(startYear + 1).slice(2)}` };
}

/** The national schedule for a baby against what was given, plus the flu season and optional shots. */
export function vaccinePlan(birth: string | null, today: string, given: VaccinationRow[]): VaccinePlan {
  const items: PlanItem[] = [];
  const of = (code: string) => given.filter((g) => g.vaccine === code);
  const chosen = new Map<string, string>();
  for (const g of given) {
    const def = BY_CODE.get(g.vaccine);
    if (def?.group && !chosen.has(def.group.key)) chosen.set(def.group.key, def.code);
  }
  for (const v of VACCINES) {
    if (!v.national || v.doses.length === 0) continue;
    if (v.group) {
      const pick = chosen.get(v.group.key) ?? VACCINES.find((x) => x.group?.key === v.group!.key)!.code;
      if (pick !== v.code) continue;
    }
    const recs = of(v.code);
    let prev: VaccinationRow | null = null;
    for (const d of v.doses) {
      const rec = recs.find((r) => r.dose === d.n) ?? null;
      let from: string | null = null;
      let until: string | null = null;
      if (d.afterPrev) {
        if (prev) [from, until] = [addDays(prev.given_on, d.afterPrev[0]), addDays(prev.given_on, d.afterPrev[1])];
      } else if (birth && d.days) {
        [from, until] = [addDays(birth, d.days[0]), addDays(birth, d.days[1])];
      } else if (birth && d.months) {
        [from, until] = [addMonths(birth, d.months[0]), addDays(addMonths(birth, d.months[1] + 1), -1)];
      }
      // rotavirus: the first dose by 14 weeks 6 days, the last by the day before 8 months; past that it is not given
      if (birth && v.group?.key === "rv" && !rec && from && until) {
        const start = addDays(birth, 104);
        const last = d.n === 1 ? start : addDays(addMonths(birth, 8), -1);
        if (today > last || (recs.length === 0 && today > start)) continue;
        if (until > last) until = last;
      }
      // a dose timed from the previous one stays "later" (without dates) until that one is given
      const status: DoseStatus = rec ? "done" : from && until ? statusOf(from, until, today) : "later";
      items.push({
        key: `${v.code}-${d.n}`,
        vaccine: v.code,
        name: v.name,
        disease: v.disease,
        dose: d.n,
        doses: v.doses.length,
        when: d.when,
        status,
        from,
        until,
        given: rec,
        choice: v.group && !chosen.has(v.group.key) ? v.group.label : null,
        note: v.note ?? null,
      });
      prev = rec;
    }
  }
  // A fixed locale: the server and a phone set to Korean order Latin and Hangul names differently.
  items.sort((a, b) => (a.from ?? "9999").localeCompare(b.from ?? "9999") || a.name.localeCompare(b.name, "en") || a.dose - b.dose);

  let flu: FluStatus | null = null;
  if (birth) {
    const s = fluSeason(today);
    const sixMonths = addMonths(birth, 6);
    // national through age 14 (until the 15th birthday)
    const fifteen = addMonths(birth, 15 * 12);
    if (today < fifteen) {
      const all = of("flu");
      const inSeason = all.filter((g) => g.given_on >= s.start && g.given_on <= s.end);
      // under 9 with at most one dose ever before this season: two doses, 4+ weeks apart
      const before = all.filter((g) => g.given_on < s.start).length;
      const needed = before < 2 && today < addMonths(birth, 9 * 12) ? 2 : 1;
      flu = {
        season: s.label,
        needed,
        given: inSeason,
        status: today < sixMonths ? "later" : inSeason.length >= needed ? "done" : "due",
        from: today < sixMonths ? sixMonths : null,
      };
    }
  }

  const others = given.filter((g) => !BY_CODE.get(g.vaccine)?.doses.length).reverse();
  // doses whose time has come, plus any given early
  const toDate = items.filter((i) => i.status === "done" || (i.from && i.from <= today));
  const counts = {
    done: items.filter((i) => i.status === "done").length,
    overdue: items.filter((i) => i.status === "overdue").length,
    due: items.filter((i) => i.status === "due").length,
    soon: items.filter((i) => i.status === "soon").length,
    total_to_date: toDate.length,
    done_to_date: toDate.filter((i) => i.status === "done").length,
  };
  return { birth_date: birth, today, items, flu, others, counts };
}

/** "DTaP 2차", "인플루엔자 (2026–27)", "기타: 장티푸스" */
export function vaccinationLabel(r: VaccinationRow): string {
  const def = BY_CODE.get(r.vaccine);
  if (r.vaccine === "other") return `기타: ${r.name ?? "접종"}`;
  const name = def?.name ?? r.vaccine;
  return r.dose != null ? `${name} ${r.dose}차` : name;
}

/** The plan as text for the model. */
export function describePlan(babyName: string, plan: VaccinePlan): string {
  if (!plan.birth_date) {
    return `${babyName}의 생일이 없어 접종 시기를 계산할 수 없습니다. manage_family update_baby 로 birth_date 를 등록하세요. 맞은 접종 기록은 할 수 있습니다.`;
  }
  const line = (i: PlanItem) =>
    `- ${i.name} ${i.dose}차 (${i.disease}) · 권장 ${i.when}${i.from ? ` (${i.from}~${i.until})` : ""}${i.choice ? ` · ${i.choice}` : ""}`;
  const by = (s: DoseStatus) => plan.items.filter((i) => i.status === s);
  const out: string[] = [`${babyName} 예방접종 (생일 ${plan.birth_date}, 오늘 ${plan.today}) · 지금까지 맞을 시기가 된 국가접종 ${plan.counts.total_to_date}건 중 ${plan.counts.done_to_date}건 완료`];
  const overdue = by("overdue");
  if (overdue.length) out.push("", "권장 시기가 지난 접종:", ...overdue.map(line));
  const due = by("due");
  if (due.length) out.push("", "지금 맞을 시기:", ...due.map(line));
  const soon = by("soon");
  if (soon.length) out.push("", `${SOON_DAYS}일 안에 다가오는 접종:`, ...soon.map(line));
  const next = by("later").slice(0, 4);
  if (next.length) out.push("", "그다음 일정:", ...next.map(line));
  if (plan.flu) {
    const f = plan.flu;
    out.push(
      "",
      `인플루엔자 ${f.season}절기: ${
        f.status === "later" ? `${f.from}(생후 6개월)부터` : f.status === "done" ? "완료" : `${f.given.length}/${f.needed}회`
      }`,
    );
  }
  const done = by("done");
  if (done.length) out.push("", `완료 ${done.length}건: ${done.map((i) => `${i.name} ${i.dose}차(${i.given!.given_on})`).join(", ")}`);
  if (plan.others.length) out.push("", `인플루엔자·선택 접종 기록: ${plan.others.map((r) => `${vaccinationLabel(r)}(${r.given_on})`).join(", ")}`);
  out.push("", "접종 일정은 질병관리청 표준예방접종일정 기준이며, 정확한 일정은 소아청소년과와 예방접종도우미(nip.kdca.go.kr)에서 확인하세요.");
  return out.join("\n");
}

/** Records as text, ids included so they can be fixed. */
export function describeVaccination(r: VaccinationRow): string {
  const extra = [r.product, r.place, r.memo && `"${r.memo}"`].filter(Boolean).join(" · ");
  return `${r.given_on} ${vaccinationLabel(r)}${extra ? ` · ${extra}` : ""} (id: ${r.id})`;
}
