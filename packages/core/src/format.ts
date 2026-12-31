import { isMeasure, MEASURE_TYPES, MEASURES, recordName, TYPE_NAME, type DaySummary, type MeasureType, type RecordRow, type RecordType, type Sex } from "./records.js";

export const FEED: Record<string, string> = { breast: "모유(직수)", formula: "분유", pumped: "유축 모유" };
export const SIDE: Record<string, string> = { left: "왼쪽", right: "오른쪽", both: "양쪽" };
export const DIAPER: Record<string, string> = { wet: "소변", dirty: "대변", both: "소변+대변" };
export const SEX: Record<Sex, string> = { female: "여아", male: "남아" };
export const COLOR: Record<string, string> = {
  yellow: "노랑", green: "초록", brown: "갈색", black: "검정", red: "빨강", white: "흰색", other: "기타",
};
export const TEXTURE: Record<string, string> = { watery: "물변", loose: "묽음", soft: "보통", formed: "된변", hard: "딱딱함" };

/** "분유 · 140ml", "소변+대변 · 노랑 · 보통": what was recorded, without time or memo. */
export function recordDetail(r: RecordRow): string {
  const parts: string[] = [];
  if (r.type === "feeding") {
    parts.push(FEED[r.feed_kind ?? ""] ?? "수유");
    if (r.formula_name) parts.push(r.formula_name);
    if (r.side) parts.push(SIDE[r.side]!);
    if (r.amount_ml != null) parts.push(`${r.amount_ml}ml`);
    if (r.duration_min != null) parts.push(`${r.duration_min}분`);
    if (r.formula_cost_won != null) parts.push(won(r.formula_cost_won));
  } else if (isMeasure(r.type)) {
    const value = r[MEASURES[r.type].column];
    parts.push(value != null ? measureText(r.type, value) : TYPE_NAME[r.type]);
  } else if (r.type === "supplement") {
    parts.push(r.supplement_name ?? recordName(r));
    if (r.dose != null) parts.push(`${r.dose}${r.supplement_unit ?? ""}`);
  } else {
    parts.push(DIAPER[r.diaper_kind ?? ""] ?? "기저귀");
    if (r.stool_color) parts.push(COLOR[r.stool_color] ?? r.stool_color);
    if (r.stool_texture) parts.push(TEXTURE[r.stool_texture] ?? r.stool_texture);
  }
  return parts.join(" · ");
}

/** One record as the model reads it, id included so it can edit the record. */
export function describeRecord(r: RecordRow): string {
  const detail = r.type === "feeding" ? recordDetail(r) : `${recordName(r)} ${recordDetail(r)}`;
  const memo = r.memo ? ` "${r.memo}"` : "";
  return `${r.local_date} ${r.local_time} [${r.baby_name}] ${detail}${memo} (id: ${r.id})`;
}

/** A day's totals; with `type`, only that kind of record. */
export function describeSummary(s: DaySummary, type?: RecordType): string {
  if (isMeasure(type)) return `${s.date}: ${dayMeasure(s, type) || `${TYPE_NAME[type]} 기록 없음`}`;
  const measures = MEASURE_TYPES.map((t) => dayMeasure(s, t)).filter(Boolean).join(", ");
  const supplements = supplementTimes(s);
  const medicines = medicineTimes(s);
  if (type === "supplement") return `${s.date}: ${[supplements && `영양제 ${supplements}`, medicines && `약 ${medicines}`].filter(Boolean).join(" / ") || "영양제·약 기록 없음"}`;
  const diaper = `기저귀 ${s.diapers}회 (소변 ${s.wet}, 대변 ${s.dirty})`;
  if (type === "diaper") return `${s.date}: ${diaper}`;
  const feed: string[] = [`수유 ${s.feedings}회`];
  if (s.formula_ml) feed.push(`분유 ${s.formula_ml}ml${s.formula_cost ? ` (${won(s.formula_cost)})` : ""}`);
  if (s.pumped_ml) feed.push(`유축 ${s.pumped_ml}ml`);
  if (s.breast_min) feed.push(`직수 ${s.breast_min}분`);
  if (type === "feeding") return `${s.date}: ${feed.join(", ")}`;
  return `${s.date}: ${feed.join(", ")} / ${diaper}${supplements ? ` / 영양제 ${supplements}` : ""}${medicines ? ` / 약 ${medicines}` : ""}${measures ? ` / ${measures}` : ""}`;
}

const times = (given: Record<string, number> | undefined) =>
  Object.entries(given ?? {})
    .map(([name, n]) => (n > 1 ? `${name} ${n}회` : name))
    .join(", ");

/** "비타민D, 유산균 2회": the day's supplements, or "" when none. */
export const supplementTimes = (s: DaySummary) => times(s.supplements);
/** "해열제 2회": the day's medicines, or "" when none. */
export const medicineTimes = (s: DaySummary) => times(s.medicines);

/** "몸무게 6.24kg", "체온 최고 38.2℃ (3회)": what a day's measurements of a type came to, or "". */
export function dayMeasure(s: DaySummary, type: MeasureType): string {
  const m = s.measures[type];
  if (!m) return "";
  const many = m.times > 1;
  return `${TYPE_NAME[type]} ${type === "temperature" && many ? "최고 " : ""}${measureText(type, m.value)}${many ? ` (${m.times}회)` : ""}`;
}

/** A stored measurement as people read it: "6.24kg", "36.8℃", "62.5cm". */
export function measureText(type: MeasureType, value: number): string {
  if (type === "weight") return kg(value);
  if (type === "temperature") return `${value.toFixed(1)}℃`;
  return `${(value / MEASURES[type].scale).toLocaleString("ko-KR", { maximumFractionDigits: 1 })}cm`;
}

/** The change between two measurements: "+140g", "-0.4℃", "+1.5cm". */
export function measureDelta(type: MeasureType, diff: number): string {
  if (type === "weight") return gramsDelta(diff);
  const d = type === "temperature" ? Math.round(diff * 10) / 10 : diff;
  return `${d > 0 ? "+" : d < 0 ? "-" : "±"}${measureText(type, Math.abs(d))}`;
}

/** 6240 (g) → "6.24kg", 6200 → "6.2kg". */
export function kg(grams: number): string {
  return `${(grams / 1000).toLocaleString("ko-KR", { maximumFractionDigits: 2 })}kg`;
}

/** A weight change in grams: "+140g", "-30g", "±0g"; "+1.2kg" from a kilo on. */
export function gramsDelta(g: number): string {
  const sign = g > 0 ? "+" : g < 0 ? "-" : "±";
  const a = Math.abs(g);
  return a >= 1000 ? `${sign}${kg(a)}` : `${sign}${a.toLocaleString("ko-KR")}g`;
}

/** 1234 → "1,234원". */
export function won(n: number): string {
  return `${Math.round(n).toLocaleString("ko-KR")}원`;
}

/**
 * A date in a line: "12/31". A bare month and day is read as the nearest such day, so a date more than
 * half a year from today carries its year: "2027/8/10". Dates are written two ways only: this, and the
 * long one of a heading (dayLabel in @babylog/report, longDate).
 */
export function shortDate(date: string, todayStr: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const near = Math.abs(Date.parse(date) - Date.parse(todayStr)) <= 183 * 86_400_000;
  return `${near ? "" : `${y}/`}${m}/${d}`;
}

/** A moment as the database words it ("2026-12-31 07:25", or a date alone) → "12/31 07:25". */
export function shortStamp(stamp: string, todayStr: string): string {
  return `${shortDate(stamp.slice(0, 10), todayStr)}${stamp.slice(10)}`;
}

/** Today's date ("YYYY-MM-DD") in a time zone. */
export function todayIn(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Minutes into the day (0–1439) in a time zone, right now. */
export function minuteOfDay(timezone: string, now = new Date()): number {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now).split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** "2026-11-02" → "2026년 11월 2일": a date on its own, where the year matters (a birthday). */
export function longDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

/** A length of time from its minutes: "2시간 40분", "3시간", "40분". */
export function span(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? (m ? `${h}시간 ${m}분` : `${h}시간`) : `${m}분`;
}

export function ago(iso: string | Date, now = new Date()): string {
  const min = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (min < 1) return "방금";
  if (min < 60) return `${min}분 전`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 24) return m ? `${h}시간 ${m}분 전` : `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

/**
 * A baby's age on a day, from the birth date ("YYYY-MM-DD"): "생후 49일째 · 1개월 18일".
 * Days count the birth day as day 1 (as for 백일); months are calendar months (a 31st birthday counts
 * from the month's last day in shorter months). From 2 years on: "만 2세 3개월". Null before birth.
 */
export function babyAge(birth: string, on: string): string | null {
  const days = Math.round((Date.parse(on) - Date.parse(birth)) / 86_400_000);
  if (!Number.isFinite(days) || days < 0) return null;
  const [by, bm, bd] = birth.split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = on.split("-").map(Number) as [number, number, number];
  let months = (ty - by) * 12 + (tm - bm);
  const anchor = (n: number) => {
    const last = new Date(Date.UTC(by, bm - 1 + n + 1, 0)).getUTCDate();
    return Date.UTC(by, bm - 1 + n, Math.min(bd, last));
  };
  if (anchor(months) > Date.UTC(ty, tm - 1, td)) months--;
  const rest = Math.round((Date.UTC(ty, tm - 1, td) - anchor(months)) / 86_400_000);
  if (months >= 24) return `만 ${Math.floor(months / 12)}세${months % 12 ? ` ${months % 12}개월` : ""}`;
  if (months < 1) return `생후 ${days + 1}일째`;
  return `생후 ${days + 1}일째 · ${months}개월${rest ? ` ${rest}일` : ""}`;
}
