/** One touch is one gesture: a pull down to refresh or a swipe to the tab beside, not both. Whoever takes it first has it. */
let held: string | null = null;

export function claim(who: string): boolean {
  if (held !== null && held !== who) return false;
  held = who;
  return true;
}

export function release(who: string) {
  if (held === who) held = null;
}
