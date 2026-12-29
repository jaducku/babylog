import { AlertCircle, Check, X } from "lucide-react";
import { AnimatePresence, m, useDragControls } from "motion/react";
import { Dialog } from "radix-ui";
import { createContext, type ReactNode, useContext, useEffect } from "react";
import { cn } from "@babylog/ui/utils";
import { EASE_OUT, SOFT } from "./motion";

/** What every screen can reach: whether a request is running, and a word to say once something is done. */
export interface Ui {
  busy: boolean;
  /** What went wrong with the last request; a sheet shows it too, since it covers the page. */
  error: string | null;
  /** Says it above the tabs for a few seconds; `undo` adds a way to take it back. */
  notify: (text: string, undo?: () => void) => void;
}
export const UiContext = createContext<Ui>({ busy: false, error: null, notify: () => {} });
export const useUi = () => useContext(UiContext);

/**
 * A form that comes up from the bottom, over the page and the tabs: the page under it stays where it is,
 * and the button that saves is always in reach. Closes with its ✕, a tap outside, Esc, or a pull down on its top.
 */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const { busy, error } = useUi();
  const drag = useDragControls();
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <m.div className="fixed inset-0 z-40 bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
            </Dialog.Overlay>
            <Dialog.Content
              asChild
              forceMount
              aria-describedby={undefined}
              // The keyboard should not come up before a field is chosen.
              onOpenAutoFocus={(e) => {
                e.preventDefault();
                (e.currentTarget as HTMLElement).focus();
              }}
            >
              <m.div
                data-sheet
                tabIndex={-1}
                aria-busy={busy}
                className="bg-card fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[calc(100dvh-var(--safe-top,0px)-2rem)] w-full max-w-[480px] flex-col rounded-t-xl border-t pb-[calc(var(--safe-bottom,0px))] shadow-lg outline-none"
                initial={{ y: "100%" }}
                animate={{ y: 0, transition: SOFT }}
                exit={{ y: "100%", transition: { duration: 0.2, ease: EASE_OUT } }}
                drag="y"
                dragControls={drag}
                dragListener={false}
                dragConstraints={{ top: 0, bottom: 0 }}
                dragElastic={{ top: 0, bottom: 0.6 }}
                onDragEnd={(_, info) => (info.offset.y > 96 || info.velocity.y > 600) && onClose()}
              >
                <div className="relative flex shrink-0 touch-none items-center justify-between gap-2 pt-2 pr-1 pl-4" onPointerDown={(e) => drag.start(e)}>
                  <span aria-hidden="true" className="bg-muted-foreground/30 absolute inset-x-0 top-2 mx-auto h-1 w-8 rounded-full" />
                  <Dialog.Title className="min-w-0 truncate font-semibold">{title}</Dialog.Title>
                  <Dialog.Close
                    aria-label="닫기"
                    className="text-muted-foreground hover:bg-muted focus-visible:ring-ring/50 inline-flex size-11 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:ring-[3px]"
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <X className="size-5" />
                  </Dialog.Close>
                </div>
                {error && (
                  <p role="alert" className="text-destructive flex shrink-0 items-start gap-2 px-4 pb-2 text-[13px]">
                    <AlertCircle className="size-4 shrink-0" />
                    {error}
                  </p>
                )}
                {children}
              </m.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

/** The fields of a sheet: they scroll when the sheet cannot be taller. */
export function SheetBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-4 pt-2 pb-4", className)}>{children}</div>;
}

/** The buttons of a sheet: they stay at its bottom, and cannot be pressed while a request runs. */
export function SheetFooter({ children }: { children: ReactNode }) {
  const { busy } = useUi();
  return (
    <fieldset disabled={busy} className="flex min-w-0 shrink-0 gap-3 border-t px-4 py-3">
      {children}
    </fieldset>
  );
}

export interface Notice {
  id: number;
  text: string;
  undo?: () => void;
}

/** A word above the tabs once something is done; it leaves after a few seconds. */
export function Toast({ notice, onDone }: { notice: Notice | null; onDone: () => void }) {
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(onDone, notice.undo ? 6000 : 4000);
    return () => clearTimeout(t);
  }, [notice, onDone]);
  return (
    <div role="status" className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-3">
      <AnimatePresence>
        {notice && (
          <m.div
            key={notice.id}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8, transition: { duration: 0.15 } }}
            className={cn("bg-foreground text-background pointer-events-auto flex min-h-11 max-w-full items-center gap-2 rounded-lg pl-4 text-[13px] shadow-lg", notice.undo ? "pr-1" : "pr-4")}
          >
            <Check className="size-4 shrink-0" />
            <span className="min-w-0 truncate">{notice.text}</span>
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
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
