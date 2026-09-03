/**
 * Open/closed state for the internal tool's sidebar (AppSidebar), which is a permanent column on
 * a wide screen and an off-canvas drawer below 1024px.
 *
 * The toggle lives in AppTopbar and the drawer in AppSidebar — siblings under layouts/default.vue
 * — so the flag has to be shared rather than local. `useState` rather than a Pinia store because
 * this is view state with no server side to it, and rather than a plain module-level `ref`
 * because that would be shared across *requests* on the SSR side, leaking one visitor's open
 * drawer into the next visitor's first paint.
 */
export function useAppNav() {
  const open = useState('app-nav-open', () => false);
  const route = useRoute();

  // Tapping a nav item is a navigation *and* the gesture that dismisses the drawer — without
  // this the new page renders behind a drawer that is still covering it.
  watch(() => route.fullPath, () => { open.value = false; });

  return {
    open,
    toggle: () => { open.value = !open.value; },
    close: () => { open.value = false; },
  };
}
