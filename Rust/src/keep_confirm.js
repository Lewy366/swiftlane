// The dialog plugin swaps the page's confirm()/alert() for versions that return at once without
// asking, so "Are you sure?" was always a yes. This runs first and keeps the real ones.
for (const name of ['confirm', 'alert']) {
  const real = window[name].bind(window);
  Object.defineProperty(window, name, { get: () => real, set: () => {} });
}
