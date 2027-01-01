/**
 * Pull to refresh: pulling down from the top of the page (touch) reads the records from the server again and the
 * page changes in place, at any time. Where there is no touch, a button does the same.
 *
 * The pill follows the finger on its own (that is nobody else's business); what it says once let go is what the
 * sync store says of the reading.
 */
import { refresh } from "./actions";
import { claim, release } from "./gesture";
import { stores } from "./stores";

/** How far (px) the indicator must be pulled for a release to refresh, and the furthest it goes. */
const PULL_AT = 64;
const PULL_MAX = 96;
/** Movement (px) still taken for a tap. */
const SLOP = 4;

const PULL_TEXT = {
  pull: "당겨서 새로고침",
  release: "놓으면 새로고침",
  busy: "불러오는 중",
  done: "새로고침했어요",
  error: "불러오지 못했어요. 다시 당겨 주세요.",
} as const;

/** Whether the touch is in a part of the page that scrolls on its own and is not at its top: a pull there scrolls it back. */
function scrolledIn(from: Element | null): boolean {
  for (let el = from; el && el !== document.body; el = el.parentElement) if (el.scrollTop > 0) return true;
  return false;
}

export function mountPull(pill: HTMLElement) {
  const label = pill.querySelector<HTMLElement>("[data-pull-label]")!;
  const icon = pill.querySelector<SVGElement>("svg")!;
  let start: { x: number; y: number } | null = null;
  let pulled = 0;
  let hide: ReturnType<typeof setTimeout> | undefined;

  const show = (state: keyof typeof PULL_TEXT) => {
    pill.dataset.pull = state;
    if (label.textContent !== PULL_TEXT[state]) label.textContent = PULL_TEXT[state];
  };
  /** Place the pill `px` below the header; 0 puts it away. */
  const place = (px: number) => {
    pulled = px;
    pill.style.transform = px ? `translate(-50%, ${px - 44}px)` : "";
    pill.style.opacity = String(Math.min(1, px / 40));
  };
  const settle = () => {
    start = null;
    release("pull");
    icon.style.transform = "";
    delete pill.dataset.dragging;
    place(0);
  };

  // The reading a pull asked for: under way, then how it ended.
  stores.sync.subscribe((s, before) => {
    if (s.reading?.by === "pull" && s.reading !== before.reading) {
      clearTimeout(hide);
      place(PULL_AT);
      show("busy");
    }
    if (s.last === before.last || s.last?.by !== "pull") return;
    const { ok } = s.last;
    // A tapped page or day took over.
    if (ok === null) return place(0);
    show(ok ? "done" : "error");
    hide = setTimeout(() => place(0), ok ? 900 : 3000);
  });

  document.addEventListener(
    "touchstart",
    (e) => {
      if (start) return settle(); // a second finger: not a pull
      if (e.touches.length > 1 || scrollY > 0 || stores.page.get().pending || (visualViewport?.scale ?? 1) > 1.01) return;
      if (scrolledIn(e.target as Element)) return;
      start = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY };
    },
    { passive: true },
  );
  document.addEventListener(
    "touchmove",
    (e) => {
      if (!start) return;
      const dx = e.touches[0]!.clientX - start.x;
      const dy = e.touches[0]!.clientY - start.y;
      if (!pulled) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
        // Sideways, upward, already scrolling, or a swipe to the next tab: leave the touch to them.
        if (dy <= Math.abs(dx) || scrollY > 0 || !e.cancelable || !claim("pull")) return void (start = null);
        clearTimeout(hide);
        pill.dataset.dragging = "";
      }
      if (e.cancelable) e.preventDefault();
      // Resists more the further it goes; never 0 while the finger is down, so the pull stays ours.
      const px = Math.max(1, PULL_MAX * (1 - Math.exp(-Math.max(0, dy) / 130)));
      place(px);
      icon.style.transform = `rotate(${(px / PULL_AT) * 270}deg)`;
      show(px >= PULL_AT ? "release" : "pull");
    },
    { passive: false },
  );
  document.addEventListener("touchcancel", () => start && settle());
  document.addEventListener("touchend", () => {
    if (!start) return;
    const far = pulled >= PULL_AT;
    settle();
    if (far) void refresh("pull");
  });
  // The button shown where there is no touch.
  document.addEventListener("click", (e) => {
    if (!(e.target as Element).closest?.("a[data-refresh]") || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (!stores.page.get().pending) void refresh("pull");
  });
  // This replaces the browser's own pull to refresh, which reloads the whole page.
  document.documentElement.classList.add("pull-on");
}
