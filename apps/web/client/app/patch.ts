/**
 * Bring an element in line with a newly drawn one, changing only what differs: an attribute, a text, the children
 * of the one element whose children are no longer the same. What is the same on both sides is left as it stands,
 * so what moves there goes on moving, a list keeps where it was scrolled to, and the eye is drawn only to what changed.
 *
 * Children are matched in place when both sides have the same ones in the same order (by their tags, and by
 * `data-part` where the markup names a part). Otherwise the named parts are kept and the rest is replaced.
 */

/** What the page script itself sets on an element stays: where an animation has it, whether a fold is open. */
const KEPT = new Set(["style", "open", "data-giggle"]);
/** Kept as the page script set it, where the new markup has it too. */
const KEPT_VALUE = new Set(["data-heartbeat"]);

const part = (n: Node) => (n instanceof Element ? n.getAttribute("data-part") : null);
const alike = (a: Node, b: Node) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && part(a) === part(b);

/** The attributes alone, as the new markup has them. */
export function attributes(a: Element, b: Element) {
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && !KEPT.has(name)) a.removeAttribute(name);
  for (const { name, value } of [...b.attributes]) {
    if (KEPT.has(name) || (KEPT_VALUE.has(name) && a.hasAttribute(name))) continue;
    if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  }
}

/** `entered`: gathers the elements that are new in `a` (the tops of what was put in). */
export function patch(a: Element, b: Element, entered?: Element[]) {
  attributes(a, b);
  const from = [...a.childNodes];
  const to = [...b.childNodes];
  if (from.length === to.length && from.every((n, i) => alike(n, to[i]!))) {
    from.forEach((n, i) => {
      const m = to[i]!;
      if (n instanceof Element) patch(n, m as Element, entered);
      else if (n.nodeValue !== m.nodeValue) n.nodeValue = m.nodeValue;
    });
    return;
  }
  const named = new Map<string, Element>();
  for (const n of from) {
    const name = part(n);
    if (name) named.set(name, n as Element);
  }
  let at = a.firstChild;
  for (const m of to) {
    const name = part(m);
    const kept = name ? named.get(name) : undefined;
    let want: ChildNode = m;
    if (kept && kept.nodeName === m.nodeName) {
      named.delete(name!);
      patch(kept, m as Element, entered);
      want = kept;
    } else if (m instanceof Element) entered?.push(m);
    if (want === at) at = at.nextSibling;
    else a.insertBefore(want, at);
  }
  while (at) {
    const next = at.nextSibling;
    at.remove();
    at = next;
  }
}
