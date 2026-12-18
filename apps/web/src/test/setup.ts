// jsdom does not implement scrolling; the router's scroll restoration calls it.
if (typeof window !== 'undefined') {
  window.scrollTo = () => undefined;
}
