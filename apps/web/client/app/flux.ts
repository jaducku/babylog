/**
 * Flux, as small as this page needs it. Everything that changes what the page shows goes one way round:
 *
 *   a tap, a swipe, a scroll, the app coming into view   (report.ts, swipe.ts, pull.ts)
 *     → an action creator, which does what takes time: reading a page, writing the history   (actions.ts)
 *       → an action, through the one dispatcher
 *         → the stores, which alone hold what is so   (stores.ts)
 *           → the views, which bring the document in line with the stores   (views.ts, pager.ts, patch.ts)
 *
 * A view never changes a store and never calls another view; what it needs done it asks of an action creator.
 */

/** Hands every action to every store, one action at a time. */
export class Dispatcher<A> {
  private readonly stores: ((action: A) => void)[] = [];
  private readonly waiting: A[] = [];
  private busy = false;

  register(store: (action: A) => void) {
    this.stores.push(store);
  }

  /** An action sent while another is being handled (by a view that was told of a change) waits for that one to finish. */
  dispatch(action: A) {
    this.waiting.push(action);
    if (this.busy) return;
    this.busy = true;
    try {
      for (let next = this.waiting.shift(); next; next = this.waiting.shift()) for (const store of this.stores) store(next);
    } finally {
      this.busy = false;
      this.waiting.length = 0;
    }
  }
}

/** Holds one part of what is so. It changes only by an action, and tells its views when it has. */
export class Store<S, A> {
  private readonly views = new Set<(state: S, before: S) => void>();

  constructor(
    dispatcher: Dispatcher<A>,
    private state: S,
    reduce: (state: S, action: A) => S,
  ) {
    dispatcher.register((action) => {
      const before = this.state;
      this.state = reduce(before, action);
      if (this.state !== before) for (const view of this.views) view(this.state, before);
    });
  }

  get(): S {
    return this.state;
  }

  subscribe(view: (state: S, before: S) => void) {
    this.views.add(view);
  }
}
