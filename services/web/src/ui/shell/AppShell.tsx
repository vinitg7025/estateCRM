'use client';
// Layout (ADR-0009, CR-014 step 1): sidebar | screen in the main area, with the command bar and answer drawer at the
// bottom. Registers the cards and panels.
import type { ReactNode } from 'react';
import '../cards/all';
import { Icon } from './Icon';
import { NotificationBell } from './NotificationBell';
import { ShellProvider, useShell } from './ShellProvider';
import { CommandBar } from './CommandBar';
import { Sidebar } from './Sidebar';
import type { Me } from './types';

export function AppShell({ me, children }: { me: Me; children: ReactNode }) {
  return (
    <ShellProvider me={me}>
      <Layout>{children}</Layout>
    </ShellProvider>
  );
}

function Layout({ children }: { children: ReactNode }) {
  const shell = useShell();
  const { me } = shell;
  return (
    <div className="app">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Sidebar />
      <main className="main" id="main" tabIndex={-1}>
        <div className="topbar">
          <button
            type="button"
            className="ibtn menu-btn"
            aria-label="Menu"
            aria-expanded={shell.sideOpen}
            aria-controls="sidebar"
            onClick={() => shell.setSideOpen(!shell.sideOpen)}
          >
            <Icon name="menu" />
          </button>
          <h1>{shell.current?.title ?? '11estates CRM'}</h1>
          {me.environment.pilot && (
            <span className="proto" role="note">
              Pilot mode: contacts hidden
            </span>
          )}
          <span className="small muted" style={{ marginLeft: me.environment.pilot ? 0 : 'auto' }}>
            {me.displayName}
          </span>
          <NotificationBell />
        </div>
        {children}
        <CommandBar />
      </main>
      {shell.toastMessage && (
        <div className="toast" role="status">
          {shell.toastMessage}
        </div>
      )}
    </div>
  );
}
