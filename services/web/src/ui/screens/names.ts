// Screen names routed under /[screen] (CR-014 step 1). Shared by the server page and the client shell.
export const SCREENS = ['calls', 'matches', 'contacts', 'lists', 'listings', 'dashboards', 'quick-add', 'upload', 'review', 'other'] as const;
export type ScreenName = (typeof SCREENS)[number];
export const isScreen = (s: string): s is ScreenName => (SCREENS as readonly string[]).includes(s);
