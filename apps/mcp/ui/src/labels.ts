export { ago, babyAge, measureDelta, measureText, recordDetail, won } from "@babylog/core/format";
export { shiftDate, TYPE_NAME } from "@babylog/core/records";

/** Short names for the choices of a form. */
export const FEED = { formula: "분유", pumped: "유축", breast: "직수" } as const;
export const SIDE = { left: "왼쪽", right: "오른쪽", both: "양쪽" } as const;
export const DIAPER = { wet: "소변", dirty: "대변", both: "둘 다" } as const;
export const COLORS = {
  yellow: ["노랑", "#e8b923"],
  green: ["초록", "#6b8e23"],
  brown: ["갈색", "#8b5a2b"],
  black: ["검정", "#2b2b2b"],
  red: ["빨강", "#c0392b"],
  white: ["흰색", "#e9e4d8"],
} as const;
export const TEXTURES = { watery: "물변", loose: "묽음", soft: "보통", formed: "된변", hard: "딱딱" } as const;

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
