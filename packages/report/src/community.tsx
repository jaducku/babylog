import { EyeOff } from "lucide-react";
import { sharedFigures, sharedRecords, sharedTitle, type Shared } from "@babylog/core/community-post";
import { ago } from "@babylog/core/format";
import { feedingGaps } from "@babylog/core/records";
import { cn } from "@babylog/ui/utils";
import { FeedLine } from "./feed-line.js";

/**
 * The pieces of a community post that the web app and the MCP App draw alike: who wrote it and when, and
 * what was shared with it. The controls around them (like, reply, report) are each screen's own.
 */

/** The writer's nickname and how long ago it was written. What an operator hid says so to its writer, who alone still reads it. */
export function Byline({ nickname, at, hidden = false, className }: { nickname: string; at: string; hidden?: boolean; className?: string }) {
  return (
    <span data-byline className={cn("flex min-w-0 items-baseline gap-2", className)}>
      <span className="min-w-0 truncate text-[15px] font-semibold">{nickname}</span>
      <span className="text-muted-foreground shrink-0 text-[13px] tabular-nums">{ago(at)}</span>
      {hidden && (
        <span className="text-destructive inline-flex shrink-0 items-center gap-1 text-[13px] font-medium">
          <EyeOff aria-hidden="true" className="size-3" />
          가려짐
        </span>
      )}
    </span>
  );
}

/**
 * What a post shares of the writer's records: a day (its totals, and in full its feedings on the line of the day)
 * or a diary entry. In a list it is cut short; the post's own page shows all of it.
 */
export function SharedBlock({ shared, full = false, className }: { shared: Shared; full?: boolean; className?: string }) {
  return (
    <div data-shared={shared.kind} className={cn("bg-muted/50 grid grid-cols-1 gap-1 rounded-lg border p-3 text-left", className)}>
      <span className="text-[13px] font-medium">{sharedTitle(shared)}</span>
      {shared.kind === "diary" ? (
        <p className={cn("text-[15px] break-words whitespace-pre-wrap", !full && "line-clamp-3")}>{shared.body}</p>
      ) : (
        <>
          <span className="text-muted-foreground text-[13px] tabular-nums">{sharedFigures(shared).join(" · ")}</span>
          {full && shared.feedings.length > 0 && <FeedLine records={sharedRecords(shared)} gaps={feedingGaps(sharedRecords(shared))} isToday={false} />}
        </>
      )}
    </div>
  );
}
