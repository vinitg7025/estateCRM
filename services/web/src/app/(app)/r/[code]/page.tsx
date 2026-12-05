import { RecordPage } from '@/ui/screens/ScreenPage';

export default async function Page({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<Record<string, string>> }) {
  const { code } = await params;
  const sp = await searchParams;
  return <RecordPage code={decodeURIComponent(code).toUpperCase()} mode={sp['mode'] === 'call' ? 'call' : 'open'} />;
}
