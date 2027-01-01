/** What the modules of the page script share about the document. */

export const reduce = matchMedia("(prefers-reduced-motion: reduce)");

export const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<T>(sel)];

/** The report: its frame (the tabs), and the page inside it that moves. */
export const REPORT = "[data-report]";
export const PAGE = ":scope > [data-page]";
/** The calendar with the day it chose. */
export const CAL = "[data-cal-root]";

export const report = () => document.querySelector<HTMLElement>(REPORT);

/** The browser's own cross-fade between two states of the document, where it has one. */
export type Transitions = Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
