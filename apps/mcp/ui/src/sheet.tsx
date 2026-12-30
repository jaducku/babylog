import { Check, ChevronLeft } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Card } from "@babylog/ui/components/card";
import { cn } from "@babylog/ui/utils";

/** What every screen can reach. */
export interface Ui {
  /** A request is running. */
  busy: boolean;
  /** Says it under the card for a few seconds; `undo` adds a way to take it back. */
  notify: (text: string, undo?: () => void) => void;
  /** Where the screen came from, when it was opened from another one. */
  back: (() => void) | null;
  /** Where a form is drawn in place of the screen, and how it says that it is there. */
  slot: HTMLElement | null;
  hold: (by: 1 | -1) => void;
}
export const UiContext = createContext<Ui>({ busy: false, notify: () => {}, back: null, slot: null, hold: () => {} });
export const useUi = () => useContext(UiContext);

/**
 * One screen: a card with a line that says what it is. The view shows a single one of these,
 * as tall as what is in it; the chat scrolls, the card does not.
 */
export function Unit({ id, title, aside, className, children }: { id: string; title: ReactNode; aside?: ReactNode; className?: string; children: ReactNode }) {
  const { back } = useUi();
  return (
    <Card data-section={id} className={cn("gap-0 overflow-hidden py-0", className)}>
      <header data-unit-head className={cn("flex min-h-12 items-center gap-1 border-b pr-4", back ? "pl-1" : "pl-4")}>
        {back && (
          <button type="button" data-back aria-label="뒤로" onClick={back} className="hover:bg-muted focus-visible:ring-ring/50 inline-flex size-11 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:ring-[3px]">
            <ChevronLeft className="size-5" />
          </button>
        )}
        <h1 className="min-w-0 flex-1 truncate font-semibold">{title}</h1>
        {aside != null && aside !== false && <div className="text-muted-foreground flex shrink-0 items-center gap-1 text-[13px] tabular-nums">{aside}</div>}
      </header>
      {children}
    </Card>
  );
}

/**
 * A form that takes the place of the screen while it is open: the card becomes the form, with its button at the
 * bottom, and goes back to what it was. Closes with its ‹ or Esc.
 */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const { slot, hold } = useUi();
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    hold(1);
    return () => hold(-1);
  }, [open, hold]);
  useEffect(() => {
    if (!open) return;
    card.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open || !slot) return null;
  return createPortal(
    <m.div ref={card} data-sheet role="group" aria-label={title} tabIndex={-1} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="outline-none">
      <Card className="gap-0 overflow-hidden py-0">
        <header className="flex min-h-12 items-center gap-1 border-b pr-4 pl-1">
          <button type="button" aria-label="닫기" onClick={onClose} className="hover:bg-muted focus-visible:ring-ring/50 inline-flex size-11 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:ring-[3px]">
            <ChevronLeft className="size-5" />
          </button>
          <h1 className="min-w-0 flex-1 truncate font-semibold">{title}</h1>
        </header>
        {children}
      </Card>
    </m.div>,
    slot,
  );
}

/** The fields of a form. */
export function SheetBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("px-4 py-4", className)}>{children}</div>;
}

/** The buttons of a form: at its bottom, and not to be pressed while a request runs. */
export function SheetFooter({ children }: { children: ReactNode }) {
  const { busy } = useUi();
  return (
    <fieldset disabled={busy} className="flex min-w-0 gap-3 border-t px-4 py-3">
      {children}
    </fieldset>
  );
}

export interface Notice {
  id: number;
  text: string;
  undo?: () => void;
}

/**
 * A line under the card once something is done; it leaves after a few seconds. It has a place of its own:
 * in a frame as small as the card, a notice laid over it would cover the button just pressed.
 */
export function Toast({ notice, onDone }: { notice: Notice | null; onDone: () => void }) {
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(onDone, notice.undo ? 6000 : 4000);
    return () => clearTimeout(t);
  }, [notice, onDone]);
  return (
    <div role="status" className="grid grid-cols-1 empty:hidden">
      <AnimatePresence initial={false}>
        {notice && (
          <m.div key="notice" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0, transition: { duration: 0.15 } }} className="overflow-hidden">
            <div className={cn("bg-foreground text-background flex min-h-11 items-center gap-2 rounded-lg pl-4 text-[13px]", notice.undo ? "pr-1" : "pr-4")}>
              <Check className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{notice.text}</span>
              {notice.undo && (
                <button
                  type="button"
                  className="h-11 shrink-0 rounded-lg px-3 font-semibold underline underline-offset-4 outline-none focus-visible:ring-[3px]"
                  onClick={() => {
                    notice.undo!();
                    onDone();
                  }}
                >
                  되돌리기
                </button>
              )}
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
