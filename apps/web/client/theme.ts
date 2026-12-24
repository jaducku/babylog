/**
 * Loaded in the head, before anything is drawn. A page drawn on the device (sw/sw.tsx) does not
 * know the chosen light / dark, which the server reads from the cookie: apply it here.
 */
const chosen = /(?:^|;\s*)theme=(light|dark)(?:;|$)/.exec(document.cookie)?.[1];
if (chosen) document.documentElement.dataset.theme = chosen;
