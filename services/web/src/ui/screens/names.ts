// Screen names routed under /[screen] (CR-019 step 1). Shared by the server page and the client shell.
export const SCREENS = ['calls', 'matches', 'contacts', 'lists', 'deal-desk', 'dashboards', 'quick-add', 'upload', 'review', 'other'] as const;
export type ScreenName = (typeof SCREENS)[number];
export const isScreen = (s: string): s is ScreenName => (SCREENS as readonly string[]).includes(s);
