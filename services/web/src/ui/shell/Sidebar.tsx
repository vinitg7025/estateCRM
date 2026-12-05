'use client';
// Sidebar (CR-014 step 1, brief rule 6.3): exactly 12 items in the owner's order, each opening its screen in the main
// area: Inbox, Calls, Matches, Contacts, Lists, Listings, Dashboards, Quick add, Upload, Review, Other opportunities,
// Settings. Badges: Inbox (action today), Calls (planned today), Matches (new), Review (open items).
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { operations as Records } from '@11e/contracts/records';
import { useDataVersion, useResource } from '../lib/api';
import type { Ok } from '../lib/contract';
import { initials } from '../lib/format';
import { Icon } from './Icon';
import { useShell } from './ShellProvider';
import { SignOutButton } from './SignOutButton';
import { ThemeToggle } from './ThemeToggle';
import { Wordmark } from './Wordmark';

type Tiles = Ok<Records['getInboxTiles']>;
type IconName = Parameters<typeof Icon>[0]['name'];
const CALL_ROLES = new Set(['Admin', 'Manager', 'Demand agent', 'Supply agent']);

export function Sidebar() {
  const shell = useShell();
  const pathname = usePathname() ?? '/';
  const { me, sideOpen } = shell;
  const changed = useDataVersion();
  const tiles = useResource<Tiles>('/v1/inbox/tiles', changed ? { fresh: true, v: changed } : undefined, 5 * 60_000);
  const calls = useResource<{ callsLeft: number }>(CALL_ROLES.has(me.role) ? '/v1/calls-list' : null, { limit: 1, ...(changed ? { v: changed } : {}) }, 5 * 60_000);
  const reviewer = me.role === 'Admin' || me.role === 'Manager' || me.role === 'Data operator' || me.isDataOperator;
  const review = useResource<{ groups: { open: number }[] }>(reviewer ? '/v1/review-items/summary' : null, changed ? { v: changed } : undefined, 5 * 60_000);
  const reviewCount = review.data?.groups.reduce((n, g) => n + g.open, 0);
  const quickAddSide = me.role === 'Supply agent' ? 'Supply' : 'Demand';

  const items: { href: string; label: string; icon: IconName; badge?: number | undefined; badgeLabel?: string; show?: boolean }[] = [
    { href: '/', label: 'Inbox', icon: 'inbox', badge: tiles.data?.actionToday, badgeLabel: 'rows needing action today' },
    { href: '/calls', label: 'Calls', icon: 'queue', badge: calls.data?.callsLeft, badgeLabel: 'calls planned today', show: CALL_ROLES.has(me.role) },
    { href: '/matches', label: 'Matches', icon: 'match', badge: tiles.data?.newMatches, badgeLabel: 'new matches' },
    { href: '/contacts', label: 'Contacts', icon: 'contacts' },
    { href: '/lists', label: 'Lists', icon: 'lists' },
    { href: '/listings', label: 'Listings', icon: 'listing', badge: tiles.data?.enquiriesToCall, badgeLabel: 'enquiries not yet called' },
    { href: '/dashboards', label: 'Dashboards', icon: 'dash' },
    { href: `/quick-add?side=${quickAddSide}`, label: 'Quick add', icon: 'add', show: me.role !== 'Data operator' },
    { href: '/upload', label: 'Upload', icon: 'up' },
    { href: '/review', label: 'Review', icon: 'review', badge: reviewCount, badgeLabel: 'rows to review', show: reviewer },
    { href: '/other', label: 'Other opportunities', icon: 'desk' },
    { href: '/settings', label: 'Settings', icon: 'gear', show: me.role === 'Admin' || me.role === 'Manager' },
  ];
  const active = (href: string) => {
    const path = href.split('?')[0] ?? href;
    return path === '/' ? pathname === '/' : pathname.startsWith(path);
  };

  return (
    <nav className="side" aria-label="Main" data-closed={sideOpen ? undefined : ''} id="sidebar">
      <Wordmark />
      <ul className="navlist">
        {items
          .filter((i) => i.show !== false)
          .map((i) => (
            <li key={i.label}>
              <Link
                href={i.href}
                className={`sbtn ${active(i.href) ? 'on' : ''}`}
                aria-current={active(i.href) ? 'page' : undefined}
                onClick={() => shell.setSideOpen(false)}
              >
                <Icon name={i.icon} />
                {i.label}
                {i.badge !== undefined && i.badge > 0 && (
                  <span className="cnt" aria-label={`${i.badge} ${i.badgeLabel ?? ''}`}>
                    {i.badge.toLocaleString('en-IN')}
                  </span>
                )}
              </Link>
            </li>
          ))}
      </ul>
      <div className="me">
        <div className="me-row">
          <span className="avatar" aria-hidden="true">
            {initials(me.displayName)}
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>{me.displayName}</div>
            <div className="small muted">
              {me.role}
              {me.isDataOperator && me.role !== 'Data operator' ? ' · Data operator' : ''}
            </div>
          </div>
          <ThemeToggle />
        </div>
        <SignOutButton />
      </div>
    </nav>
  );
}
