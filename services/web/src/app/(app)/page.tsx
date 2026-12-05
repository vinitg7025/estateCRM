import { InboxPage } from '@/ui/inbox/InboxPage';

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  return <InboxPage tile={sp['tile'] ?? null} />;
}
