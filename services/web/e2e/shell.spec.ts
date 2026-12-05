// Shell and sign-in (WEB-01, WEB-02; CR-014 step 1): Inbox home, 12-item sidebar opening screens, "/" commands, answer
// drawer, theme, accessibility. Owner tests T1, T2, T27, T28, T29 (brief §20).
import { test as base } from '@playwright/test';
import { expect, expectAccessible, send, test } from './fixtures';

base('unauthenticated visitors land on the accessible sign-in page', async ({ page }) => {
  await page.goto('/chat/anything');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fchat%2Fanything/);
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  await expectAccessible(page);
});

base('API calls without a session are 401 RFC 7807 problems with a correlation id', async ({ request }) => {
  const res = await request.get('/v1/me');
  expect(res.status()).toBe(401);
  expect(res.headers()['content-type']).toContain('application/problem+json');
  const body = await res.json();
  expect(body).toMatchObject({ code: 'unauthenticated', status: 401 });
  expect(body.correlationId).toBeTruthy();
});

const SIDEBAR = ['Inbox', 'Calls', 'Matches', 'Contacts', 'Lists', 'Listings', 'Dashboards', 'Quick add', 'Upload', 'Review', 'Other opportunities', 'Settings'];
// CR-015: Seen in and Matches left the table (Seen in is on the record screen).
const COLUMNS = ['Side', 'Type', 'Locality', 'Config', 'Area', 'Price', 'Advertiser', 'Phone', 'Complete', 'State', 'Flag', 'Open'];

test('T1 home is the Inbox: tiles and table, no chat thread; accessible in light and dark', async ({ as }) => {
  const page = await as('admin');
  await expect(page.getByRole('heading', { level: 2, name: 'Inbox' })).toBeVisible();
  const tiles = page.getByRole('region', { name: 'Today' });
  for (const t of ['New today', 'Ready to list', 'Needs a side', 'Enquiries to call', 'Calls today'])
    await expect(tiles.getByText(t, { exact: true })).toBeVisible();
  await expect(page.locator('.thread')).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectAccessible(page);
});

test('T27 the Inbox table has the brief §7.3 columns in order (CR-015: without Seen in and Matches)', async ({ as }) => {
  const page = await as('admin');
  const headers = page.locator('table.inbox-table thead th');
  await expect(headers).toHaveCount(COLUMNS.length + 1);
  expect((await headers.allTextContents()).slice(1).map((t) => t.replace(/[▲▼]/g, '').trim())).toEqual(COLUMNS);
});

test('T2 the sidebar has the 12 items in order and each opens its screen in the main area', async ({ as }) => {
  const page = await as('admin');
  const nav = page.getByRole('navigation', { name: 'Main' });
  const labels = (await nav.getByRole('link').allInnerTexts()).map((t) => t.replace(/[\d,]+$/, '').trim()).filter((t) => SIDEBAR.includes(t));
  expect(labels).toEqual(SIDEBAR);
  for (const item of SIDEBAR.slice(1)) {
    await nav.getByRole('link', { name: new RegExp(`^${item}`) }).click();
    await expect(page.locator('main h2').first()).toBeVisible();
    await expect(page.locator('aside.panel')).toHaveCount(0);
  }
  await nav.getByRole('link', { name: /^Inbox/ }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Inbox' })).toBeVisible();
});

test('T29 a tile filters the table, is outlined, and a second click clears it', async ({ as }) => {
  const page = await as('admin');
  const tile = page.getByRole('region', { name: 'Today' }).getByRole('button', { name: /Needs a side/ });
  const filtered = page.waitForRequest((r) => r.url().includes('/v1/inbox?') && r.url().includes('tile=needsSide'));
  await tile.click();
  await filtered;
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
  await tile.click();
  await expect(tile).toHaveAttribute('aria-pressed', 'false');
});

test('T28 phone buttons are one-click tel: and wa.me links', async ({ as }) => {
  const page = await as('admin');
  await page.waitForLoadState('networkidle');
  for (const href of await page.locator('table.inbox-table a[title="Call"]').evaluateAll((as) => as.map((a) => a.getAttribute('href'))))
    expect(href).toMatch(/^tel:/);
  for (const href of await page.locator('table.inbox-table a[title="WhatsApp"]').evaluateAll((as) => as.map((a) => a.getAttribute('href'))))
    expect(href).toMatch(/^https:\/\/wa\.me\/\d+$/);
});

test('"/" opens the quick-action menu; /calls opens the Calls screen', async ({ as }) => {
  const page = await as('admin');
  const box = page.getByRole('combobox', { name: 'Message' });
  await box.fill('/');
  const menu = page.getByRole('listbox', { name: 'Quick actions' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('option')).toHaveCount(10);
  await box.press('ArrowDown');
  await expect(menu.getByRole('option', { name: /\/desks/ })).toHaveAttribute('aria-selected', 'true');
  await box.press('Escape');
  await expect(menu).toBeHidden();
  await box.fill('/cal');
  await box.press('Enter');
  await expect(page).toHaveURL(/\/calls$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Calls' })).toBeVisible();
});

test('the theme toggle switches to dark and back', async ({ as }) => {
  const page = await as('supply');
  const toggle = page.getByRole('button', { name: /Theme:/ });
  await toggle.click(); // system → light
  await toggle.click(); // light → dark
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await toggle.click(); // dark → system
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./);
});

test('sign out ends the session', async ({ as }) => {
  const page = await as('operator');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  const res = await page.request.get('/v1/me');
  expect(res.status()).toBe(401);
});

test('a free question opens the answer drawer; the main area stays (rule 6.4)', async ({ as }) => {
  const page = await as('manager');
  await send(page, 'How are we doing?');
  const drawer = page.getByRole('region', { name: 'Answers' });
  await expect(drawer.locator('.u-msg', { hasText: 'How are we doing?' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Inbox' })).toBeVisible();
  await expect(page.getByText('The assistant proposes. Nothing changes until you click.')).toBeVisible();
});
