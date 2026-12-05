'use client';
// Command bar (rule 6.4): the chat input at the bottom of every screen, with the answer drawer above it. Recent chats
// are the drawer's history (they left the sidebar, rule 6.3). The main area never changes because of an answer.
import { usePathname } from 'next/navigation';
import { panelFor } from '../cards/registry';
import { Thread } from '../chat/Thread';
import { Composer } from './Composer';
import { Icon } from './Icon';
import { useShell } from './ShellProvider';

export function CommandBar() {
  const shell = useShell();
  const pathname = usePathname();
  if (pathname?.startsWith('/chat/')) return null; // the chat page has its own thread and composer
  const recents = shell.conversations.filter((c) => c.turns.length > 0);
  const Panel = shell.panel ? panelFor(shell.panel.kind) : null;
  return (
    <div className="commandbar">
      {shell.drawerOpen && (
        <section className="drawer" aria-label="Answers">
          <div className="drawer-h">
            <label className="small">
              <span className="sr-only">Chat history</span>
              <select
                aria-label="Chat history"
                value={shell.drawer?.id ?? ''}
                onChange={(e) => shell.openDrawerChat(e.target.value || null)}
              >
                <option value="">New chat</option>
                {recents.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="ibtn" aria-label="Close answers" onClick={() => shell.setDrawerOpen(false)}>
              <Icon name="close" />
            </button>
          </div>
          <div className="drawer-b">
            {shell.drawer ? (
              <Thread conversation={shell.drawer} />
            ) : (
              <p className="small muted">Ask a question, or type / for commands. Answers show here.</p>
            )}
            {shell.panel && Panel && (
              <div className="drawer-panel">
                <h3>{shell.panel.title}</h3>
                <Panel props={shell.panel.props ?? {}} shell={shell} />
              </div>
            )}
          </div>
        </section>
      )}
      {!shell.drawerOpen && recents.length > 0 && (
        <button type="button" className="linkbtn small drawer-open" onClick={() => shell.setDrawerOpen(true)}>
          Show answers
        </button>
      )}
      <Composer />
    </div>
  );
}
