'use client';
import { RecordScreen, Screen } from './Screen';
import { RecordView } from '../record/RecordView';
import type { ScreenName } from './names';

export function ScreenPage({ name, params }: { name: ScreenName; params: Record<string, string> }) {
  return (
    <div className="scroll">
      <Screen name={name} params={params} />
    </div>
  );
}

export function RecordPage({ code, mode }: { code: string; mode: 'call' | 'open' }) {
  return (
    <div className="scroll">
      {/^(INV|DEM)-/.test(code) ? <RecordView code={code} mode={mode} /> : <RecordScreen code={code} />}
    </div>
  );
}
