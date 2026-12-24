import type { RecordRow } from "./types";

export const FEED = { formula: "분유", pumped: "유축", breast: "직수" } as const;
export const SIDE = { left: "왼쪽", right: "오른쪽", both: "양쪽" } as const;
export const DIAPER = { wet: "소변", dirty: "대변", both: "둘 다" } as const;
const DIAPER_TEXT = { wet: "소변", dirty: "대변", both: "소변+대변" } as const;
export const COLORS = {
  yellow: ["노랑", "#e8b923"],
  green: ["초록", "#6b8e23"],
  brown: ["갈색", "#8b5a2b"],
  black: ["검정", "#2b2b2b"],
  red: ["빨강", "#c0392b"],
  white: ["흰색", "#e9e4d8"],
} as const;
export const TEXTURES = { watery: "물변", loose: "묽음", soft: "보통", formed: "된변", hard: "딱딱" } as const;

export function recordText(r: RecordRow): string {
  if (r.type === "feeding") {
    const p: string[] = [FEED[r.feed_kind ?? "formula"]];
    if (r.formula_name) p.push(r.formula_name);
    if (r.side) p.push(SIDE[r.side]);
    if (r.amount_ml != null) p.push(`${r.amount_ml}ml`);
    if (r.duration_min != null) p.push(`${r.duration_min}분`);
    if (r.formula_cost_won != null) p.push(won(r.formula_cost_won));
    return p.join(" · ");
  }
  if (r.type === "weight") return r.weight_g != null ? kg(r.weight_g) : "몸무게";
  if (r.type === "supplement") {
    return [r.supplement_name ?? "영양제", ...(r.dose != null ? [`${r.dose}${r.supplement_unit ?? ""}`] : [])].join(" · ");
  }
  const p: string[] = [DIAPER_TEXT[r.diaper_kind ?? "wet"]];
  if (r.stool_color) p.push(COLORS[r.stool_color as keyof typeof COLORS]?.[0] ?? r.stool_color);
  if (r.stool_texture) p.push(TEXTURES[r.stool_texture as keyof typeof TEXTURES] ?? r.stool_texture);
  return p.join(" · ");
}

/** 6240 (g) → "6.24kg" */
export function kg(grams: number): string {
  return `${(grams / 1000).toLocaleString("ko-KR", { maximumFractionDigits: 2 })}kg`;
}

/** A weight change in grams: "+140g", "-30g", "±0g"; "+1.2kg" from a kilo on. */
export function gramsDelta(g: number): string {
  const sign = g > 0 ? "+" : g < 0 ? "-" : "±";
  const a = Math.abs(g);
  return a >= 1000 ? `${sign}${kg(a)}` : `${sign}${a.toLocaleString("ko-KR")}g`;
}

/** 1234 → "1,234원" */
export function won(n: number): string {
  return `${Math.round(n).toLocaleString("ko-KR")}원`;
}

export function ago(iso: string, now: number): string {
  const min = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (min < 1) return "방금";
  if (min < 60) return `${min}분 전`;
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 ? `${h}시간 ${min % 60}분 전` : `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

export function fmtDate(date: string, today: string): string {
  const [, m, d] = date.split("-").map(Number);
  const wd = "일월화수목금토"[new Date(`${date}T12:00:00Z`).getUTCDay()];
  const rel = date === today ? " · 오늘" : date === shiftDate(today, -1) ? " · 어제" : "";
  return `${m}월 ${d}일 (${wd})${rel}`;
}

export function shiftDate(date: string, days: number): string {
  const t = new Date(`${date}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

/** Current "HH:MM" in a time zone. */
export function nowHM(tz: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    new Date(),
  );
}

export function dday(n: number): string {
  return n === 0 ? "D-day" : n > 0 ? `D-${n}` : `D+${-n}`;
}

/** "2027-05-01" → "27.5.1" */
export function shortDate(d: string): string {
  const [y, m, day] = d.split("-");
  return `${y!.slice(2)}.${Number(m)}.${Number(day)}`;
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
