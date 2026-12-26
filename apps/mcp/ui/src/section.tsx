import { ChevronDown } from "lucide-react";
import { m } from "motion/react";
import { type ReactNode, useId, useState } from "react";
import { Card } from "@babylog/ui/components/card";
import { Collapse } from "./motion";

/**
 * One subject below the day's records (weight, vaccinations, formula …): a line with its state
 * that unfolds in place. `alone` is the same subject by itself, when Claude opened it.
 */
export function Section({
  id,
  icon,
  title,
  summary,
  alone = false,
  onOpen,
  children,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  summary?: ReactNode;
  alone?: boolean;
  /** Called when it unfolds, to load what it shows. */
  onOpen?: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const body = useId();
  const head = (
    <>
      <span className="[&_svg]:size-4">{icon}</span>
      <span className="font-semibold">{title}</span>
    </>
  );
  if (alone) {
    return (
      <Card data-section={id} className="gap-4 px-4 py-4">
        <h2 className="flex items-center gap-2">{head}</h2>
        {children}
      </Card>
    );
  }
  return (
    <div data-section={id}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={body}
        onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
        className="hover:bg-muted/40 focus-visible:bg-muted/40 flex min-h-14 w-full items-center gap-2 px-4 py-2 text-left outline-none"
      >
        {head}
        <span className="text-muted-foreground ml-auto flex min-w-0 items-center justify-end gap-2 truncate text-[13px] tabular-nums">{summary}</span>
        <m.span animate={{ rotate: open ? 180 : 0 }} className="shrink-0">
          <ChevronDown className="text-muted-foreground size-4" />
        </m.span>
      </button>
      <div id={body}>
        <Collapse show={open}>
          <div className="grid grid-cols-1 gap-4 px-4 pt-1 pb-4">{children}</div>
        </Collapse>
      </div>
    </div>
  );
}
