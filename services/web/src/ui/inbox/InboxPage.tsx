'use client';
// Home (rule 6.1): the Inbox. `?tile=` preselects a tile (e.g. /list opens Ready to list).
import { InboxView } from './InboxView';

export function InboxPage({ tile }: { tile: string | null }) {
  return (
    <div className="scroll">
      <InboxView key={tile ?? ''} initialTile={tile} />
    </div>
  );
}
