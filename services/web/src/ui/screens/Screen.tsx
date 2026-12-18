'use client';
// Screens in the main area (ADR-0009, CR-019 step 1, brief rule 6.2/6.3). Screens of later build steps reuse today's
// cards and panels full width until their step replaces them (owner decision S1-3).
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { cardFor, panelFor } from '../cards/registry';
import { DealDeskView } from '../dealdesk/DealDeskView';
import { Tabs } from '../cards/common';
import { panelForCode } from '../chat/intents';
import { InboxView } from '../inbox/InboxView';
import { MatchesView } from '../matches/MatchesView';
import { OverviewView } from '../dashboards/OverviewView';
import { CallsView } from '../calls/CallsView';
import { useShell } from '../shell/ShellProvider';
import { call } from '../lib/api';
import type { ScreenName } from './names';


function CardScreen({ kind, props, title }: { kind: string; props: Record<string, unknown>; title: string }) {
  const shell = useShell();
  const [state, setState] = useState(props);
  const CardView = cardFor(kind);
  return (
    <div className="screen">
      <div className="screen-h">
        <h2>{title}</h2>
      </div>
      <div className="screen-card">
        <CardView spec={{ id: `screen-${kind}`, kind, props: state }} shell={shell} patch={(p) => setState((s) => ({ ...s, ...p }))} />
      </div>
    </div>
  );
}

function PanelScreen({ kind, props = {}, title }: { kind: string; props?: Record<string, unknown>; title: string }) {
  const shell = useShell();
  const Panel = panelFor(kind);
  return (
    <div className="screen">
      <div className="screen-h">
        <h2>{title}</h2>
      </div>
      <div className="screen-body">
        <Panel key={`${kind}:${JSON.stringify(props)}`} props={props} shell={shell} />
      </div>
    </div>
  );
}

export function Screen({ name, params }: { name: ScreenName; params: Record<string, string> }) {
  const { me } = useShell();
  switch (name) {
    case 'calls':
      return <CallsView />;
    case 'dashboards':
      return <OverviewView />;
    case 'other':
      return <OtherScreen />;
    case 'upload':
      return <CardScreen kind="upload" props={{}} title="Upload file" />;
    case 'review':
      return <ReviewScreen />;
    case 'quick-add': {
      const side = params['side'] === 'Supply' || (!params['side'] && me.role === 'Supply agent') ? 'Supply' : 'Demand';
      // Add another (brief §8.2): the phone travels in sessionStorage, never in the URL.
      let text: string | undefined;
      if (params['from'] === 'record' && typeof window !== 'undefined') {
        try {
          const p = JSON.parse(sessionStorage.getItem('11e.quickadd.prefill') ?? 'null') as { text?: string; at?: number } | null;
          if (p?.text && p.at && Date.now() - p.at < 5 * 60_000) text = p.text;
        } catch {
          text = undefined;
        }
      }
      return <CardScreen key={side} kind="quick-add" props={{ side, ...(text ? { phone: text } : {}) }} title="Quick add" />;
    }
    case 'matches':
      return <MatchesView />;
    case 'deal-desk':
      // CR-021: everything shared on the Deal Desk, with Remove
      return <DealDeskView />;
    case 'contacts':
      return <InboxView preset={{ title: 'Contacts', hideTiles: true, note: 'Search by phone number or name.' }} />;
    case 'lists':
      return (
        <div className="screen">
          <div className="screen-h">
            <h2>Lists</h2>
          </div>
          <p className="muted">Saved lists are not available yet.</p>
          <p className="small">
            Saved contact lists and WhatsApp campaign lists arrive with Contacts. Meanwhile, use the <Link href="/">Inbox</Link> filters and
            Download Excel.
          </p>
        </div>
      );
  }
}

/** Review (brief §15.4): the records a person must decide, in the Inbox table; upload review items stay one tab away. */
function ReviewScreen() {
  const [tab, setTab] = useState<'Records to decide' | 'Upload items'>('Records to decide');
  return (
    <>
      <Tabs tabs={['Records to decide', 'Upload items'] as const} value={tab} onChange={setTab} label="Review sections" />
      {tab === 'Records to decide' ? (
        <InboxView preset={{ title: 'Review', review: true, hideTiles: true, sort: 'review', note: 'Never blocks calls or listing. Most useful first.' }} />
      ) : (
        <CardScreen kind="review" props={{}} title="Upload review items" />
      )}
    </>
  );
}

/** Other opportunities (brief §13): out-of-scope records (other regions, JV, Equity, business sales) and the desks. */
function OtherScreen() {
  const [tab, setTab] = useState<'Other regions and JV' | 'Desks'>('Other regions and JV');
  return (
    <>
      <div className="screen" style={{ paddingBottom: 0 }}>
        <div className="screen-h">
          <h2>Other opportunities</h2>
        </div>
        <Tabs tabs={['Other regions and JV', 'Desks'] as const} value={tab} onChange={setTab} label="Other opportunities" />
      </div>
      {tab === 'Other regions and JV' ? (
        <InboxView preset={{ title: ' ', other: true, hideTiles: true, note: 'Never in Calls, matching or listing. Move a row to the Mumbai scope to work it.' }} />
      ) : (
        <PanelScreen kind="desks" title="Business, Capital, Equipment, Network and Watchlist" />
      )}
    </>
  );
}

/** The record screen (from Open, a match row or a code): today's record panel full width; access-logged. */
export function RecordScreen({ code }: { code: string }) {
  const spec = panelForCode(code);
  useEffect(() => {
    if (!spec) return;
    // Access log (PRD §5.6.5): resolve the id, then one record_viewed entry. Failures never block the screen.
    const path = code.startsWith('INV') ? `/v1/offers/${code}` : code.startsWith('DEM') ? `/v1/demands/${code}` : code.startsWith('PER') ? `/v1/people/${code}` : null;
    if (!path) return;
    const subjectType = code.startsWith('INV') ? 'offer' : code.startsWith('DEM') ? 'demand' : 'person';
    call<{ id: string }>('GET', path)
      .then((r) => call('POST', '/v1/me/record-views', { body: { subjectType, subjectId: r.data.id } }))
      .catch(() => undefined);
  }, [code, spec]);
  if (!spec)
    return (
      <div className="screen">
        <p className="muted">Unknown record code {code}.</p>
      </div>
    );
  return <PanelScreen kind={spec.kind} props={spec.props ?? {}} title={code} />;
}
