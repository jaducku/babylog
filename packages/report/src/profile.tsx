import type { ReactNode } from "react";
import { babyAge, measureText, SEX } from "@babylog/core/format";
import type { Baby } from "@babylog/core/records";

/** "2026-11-02" → "2026년 11월 2일" */
function dateText(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

/** The baby's basic facts, one a line. What is measured over time is in MeasureTable. */
export function ProfileTable({ baby, todayStr }: { baby: Baby; todayStr: string }) {
  const rows: [string, ReactNode][] = [
    ["이름", baby.name],
    ["생일", baby.birth_date && dateText(baby.birth_date)],
    ["나이", baby.birth_date && (babyAge(baby.birth_date, todayStr) ?? "출생 예정")],
    ["성별", baby.sex && SEX[baby.sex]],
    ["출생 몸무게", baby.birth_weight_g != null && measureText("weight", baby.birth_weight_g)],
    ["출생 키", baby.birth_height_mm != null && measureText("height", baby.birth_height_mm)],
  ];
  return (
    <dl data-profile className="divide-y text-[15px]">
      {rows.map(([label, value]) => (
        <div key={label} className="flex min-h-11 items-center justify-between gap-3 py-2">
          <dt className="text-muted-foreground shrink-0">{label}</dt>
          <dd className="text-right font-medium break-keep tabular-nums">{value || <span className="text-muted-foreground font-normal">없음</span>}</dd>
        </div>
      ))}
    </dl>
  );
}
