import { Plus } from "lucide-react";
import { nextFeeding, type RecordRow } from "@babylog/core/records";
import { Button } from "@babylog/ui/components/button";

/**
 * The buttons of the home that record a feeding or a diaper, now and in one tap (quick.ts writes it). Each is a
 * plain form; the page script sends it without leaving the page (client/app/actions.ts: record()).
 * No server code here: the service worker draws these too.
 */
export const QUICK_URL = "/app/quick";

const KIND = { formula: "분유", pumped: "유축", breast: "직수" } as const;
const SIDE = { left: "왼쪽", right: "오른쪽", both: "양쪽" } as const;
type Feeding = ReturnType<typeof nextFeeding>;

const amount = (f: Feeding) => (f.amount_ml != null ? `${f.amount_ml}ml` : f.duration_min != null ? `${f.duration_min}분` : null);

/** "분유 120ml", "직수 왼쪽 15분". */
export const feedingText = (f: Feeding) => [KIND[f.feed_kind], f.side && SIDE[f.side], amount(f)].filter(Boolean).join(" ");

/** One column, 48px wide, as high as two buttons: the feeding's one button and the diaper's two come to the same size. */
const COLUMN = "grid w-12 shrink-0 grid-cols-1 gap-1 snug:gap-0";

/** A feeding like the last one. It says how much that is, and names the one it goes by: what is shown is what is recorded. */
export function QuickFeeding({ baby, last }: { baby: string; last: RecordRow | null }) {
  const next = nextFeeding(last);
  return (
    <form method="post" action={QUICK_URL} data-quick="feeding" className={COLUMN}>
      <input type="hidden" name="baby" value={baby} />
      <input type="hidden" name="like" value={last?.id ?? ""} />
      <Button type="submit" name="what" value="feeding" variant="outline" aria-label={`수유 추가: ${feedingText(next)}`} className="snug:h-22 h-25 flex-col gap-1 px-0 text-[13px] tabular-nums has-[>svg]:px-0">
        <Plus aria-hidden="true" />
        <span>수유</span>
        {amount(next) && <span>{amount(next)}</span>}
      </Button>
    </form>
  );
}

export function QuickDiaper({ baby }: { baby: string }) {
  return (
    <form method="post" action={QUICK_URL} data-quick="diaper" className={COLUMN}>
      <input type="hidden" name="baby" value={baby} />
      {(["wet", "dirty"] as const).map((kind) => (
        <Button key={kind} type="submit" name="what" value={kind} variant="outline" aria-label={kind === "wet" ? "소변 기저귀 추가" : "대변 기저귀 추가"} className="snug:h-11 h-12 px-0 text-[13px]">
          {kind === "wet" ? "소변" : "대변"}
        </Button>
      ))}
    </form>
  );
}
