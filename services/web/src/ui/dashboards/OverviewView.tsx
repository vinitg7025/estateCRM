'use client';
// Dashboards (CR-019 step 6, brief §12): one page, four blocks (Stock, Listings, Pipeline, Data health) with a period
// switch, the change against the previous period on every period tile, "Updated X min ago" with a grey Stale tag past
// an hour, the funnel strip, Source quality and the Rejected rows list. Every tile opens its filtered list.
import { useState } from 'react';
import type { CSSProperties } from 'react';
import type { operations as Insight } from '@11e/contracts/insight';
import { useRouter } from 'next/navigation';
import { useResource } from '../lib/api';
import type { Ok } from '../lib/contract';
import { relative } from '../lib/format';
import { RejectedRows } from '../screens/RejectedRows';
import { useShell } from '../shell/ShellProvider';
import { BreakdownTile, Grid, openTile } from '../cards/insight/Dashboards';
import { isGridTile } from '../cards/insight/logic';
import type { GridTile, Tile } from '../cards/insight/logic';
import { formatFigure } from '../cards/insight/views';

type Overview = Ok<Insight['getOverviewDashboard']>;
type Period = 'today' | 'this_week' | 'this_month';

const PERIODS: { value: Period; label: string; versus: string }[] = [
  { value: 'today', label: 'Today', versus: 'yesterday' },
  { value: 'this_week', label: 'This week', versus: 'last week' },
  { value: 'this_month', label: 'This month', versus: 'last month' },
];

const LINK_PATH: Record<NonNullable<Tile['link']>, string> = {
  inbox: '/',
  calls: '/calls',
  listings: '/deal-desk',
  matches: '/matches',
  'rejected-rows': '#rejected-rows',
  'other-opportunities': '/other',
};

const tileButton: CSSProperties = { font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer', width: '100%' };

/** "+312 vs last week" (brief 12.2). */
export function changeText(t: Pick<Tile, 'changeVsPrevious' | 'unit'>, versus: string): string | null {
  if (t.changeVsPrevious === null || t.changeVsPrevious === undefined) return null;
  const c = t.changeVsPrevious;
  const body = t.unit === 'inr' ? formatFigure(Math.abs(c), 'inr') : t.unit === 'pct' ? `${Math.abs(c)} pts` : Math.abs(c).toLocaleString('en-IN');
  return `${c > 0 ? '+' : c < 0 ? '−' : '±'}${body} vs ${versus}`;
}

function OverviewTile({ tile, versus }: { tile: Tile; versus: string }) {
  const shell = useShell();
  const router = useRouter();
  const change = changeText(tile, versus);
  const open = () => {
    if (tile.drillDown) openTile(shell, 'Dashboards', tile.title, tile.drillDown);
    else if (tile.link) {
      const path = LINK_PATH[tile.link];
      if (path.startsWith('#')) document.getElementById(path.slice(1))?.scrollIntoView({ behavior: 'smooth' });
      else router.push(path);
    }
  };
  const opens = !!(tile.drillDown || tile.link);
  const body = (
    <>
      <div className="l">{tile.title}</div>
      <div className="v">{tile.value === null || tile.value === undefined ? '–' : formatFigure(tile.value, tile.unit)}</div>
      {change && <div className="small muted">{change}</div>}
      {tile.note && <div className="small muted">{tile.note}</div>}
      {tile.breakdown && tile.breakdown.length > 0 && (
        <div className="small muted">{tile.breakdown.slice(0, 4).map((b) => `${b.label ?? b.key} ${formatFigure(b.value ?? null, tile.unit)}`).join(' · ')}</div>
      )}
    </>
  );
  return opens ? (
    <button type="button" className="kpi" style={tileButton} onClick={open}>
      {body}
      <span className="sr-only">Open the list</span>
    </button>
  ) : (
    <div className="kpi">{body}</div>
  );
}

function Tiles({ tiles, versus }: { tiles: readonly (Tile | GridTile)[]; versus: string }) {
  const shell = useShell();
  return (
    <div className="kpis">
      {tiles.map((t, i) =>
        isGridTile(t) ? (
          <Grid key={t.tileId ?? i} tile={t} dashboard="Dashboards" shell={shell} />
        ) : t.breakdown && t.breakdown.length > 0 && !t.link && (t.tileId === 'supply_records' || t.tileId === 'demand_records' || t.tileId.endsWith('life_curve')) ? (
          <BreakdownTile key={t.tileId ?? i} tile={t} dashboard="Dashboards" shell={shell} />
        ) : (
          <OverviewTile key={t.tileId ?? i} tile={t} versus={versus} />
        ),
      )}
    </div>
  );
}

export function OverviewView() {
  const [period, setPeriod] = useState<Period>('this_week');
  const res = useResource<Overview>('/v1/dashboards/overview', { period }, 60_000);
  const versus = PERIODS.find((p) => p.value === period)?.versus ?? 'last week';
  const d = res.data;
  return (
    <div className="screen dashboards">
      <div className="screen-h">
        <h2>Dashboards</h2>
        <div className="chips" role="group" aria-label="Period" style={{ marginLeft: 12 }}>
          {PERIODS.map((p) => (
            <button key={p.value} type="button" className={`chipbtn ${period === p.value ? 'on' : ''}`} aria-pressed={period === p.value} onClick={() => setPeriod(p.value)}>
              {p.label}
            </button>
          ))}
        </div>
        <span style={{ marginLeft: 'auto' }} className="small muted">
          <span title="Built in step 9">Activity log</span> · <span title="Built in step 10">Market data</span> (later steps)
        </span>
      </div>
      {res.loading && !d && <p className="small muted">Loading…</p>}
      {res.error !== undefined && !d && <p className="small" role="alert">Could not load the dashboards. <button type="button" className="linkbtn" onClick={res.reload}>Try again</button></p>}
      {d && (
        <>
          {d.blocks.map((b) => (
            <section key={b.blockId} aria-label={b.title} style={{ marginBottom: 18 }}>
              <h3 className="slabel">
                {b.title}{' '}
                <span className="small muted">Updated {relative(b.dataAsOf)}</span>
                {b.stale && <span className="tag grey" title="This block is more than an hour behind">Stale</span>}
                {b.blockId === 'stock' && <span className="small muted"> · always the current total</span>}
              </h3>
              {b.sections.map((s) => (
                <div key={s.sectionId}>
                  <div className="qh">{s.title}</div>
                  <Tiles tiles={s.tiles} versus={versus} />
                </div>
              ))}
              {b.blockId === 'pipeline' && (
                <ol className="funnel" aria-label="Funnel" style={{ display: 'flex', gap: 8, listStyle: 'none', padding: 0, flexWrap: 'wrap' }}>
                  {d.funnel.map((f, i) => (
                    <li key={f.stage} className="kpi" style={{ minWidth: 90 }}>
                      <div className="l">{f.label}</div>
                      <div className="v">{formatFigure(f.count, 'count')}</div>
                      {i < d.funnel.length - 1 && <span aria-hidden="true">→</span>}
                    </li>
                  ))}
                </ol>
              )}
              {b.blockId === 'data_health' && (
                <>
                  <div className="qh">Source quality</div>
                  {d.sourceQuality.length === 0 ? (
                    <p className="small muted">No newspaper or channel names on the records yet.</p>
                  ) : (
                    <div className="tw" tabIndex={0} role="region" aria-label="Source quality">
                      <table>
                        <thead>
                          <tr>
                            {['Source', 'Rows uploaded', 'Ready to list', 'Got an enquiry', 'Reached a call'].map((h) => (
                              <th key={h} scope="col" className="n">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {d.sourceQuality.map((x) => (
                            <tr key={x.source}>
                              <th scope="row">{x.source}</th>
                              <td className="n">{formatFigure(x.rowsUploaded, 'count')}</td>
                              <td className="n">{formatFigure(x.readyToList, 'count')}</td>
                              <td className="n">{formatFigure(x.withEnquiry, 'count')}</td>
                              <td className="n">{formatFigure(x.reachedCall, 'count')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <div id="rejected-rows">
                    <RejectedRows />
                  </div>
                </>
              )}
            </section>
          ))}
        </>
      )}
    </div>
  );
}
