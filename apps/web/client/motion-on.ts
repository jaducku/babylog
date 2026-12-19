/**
 * Loaded before the report's content (a small blocking script; the CSP allows no
 * inline one). It marks the page so CSS holds back the elements that are about
 * to animate in, instead of flashing them first. If the main script never
 * arrives, the mark is taken off again and everything simply shows.
 */
const root = document.documentElement;
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  root.classList.add("motion-on");
  setTimeout(() => {
    if (!(window as { __reportReady?: boolean }).__reportReady) root.classList.remove("motion-on");
  }, 2500);
}
