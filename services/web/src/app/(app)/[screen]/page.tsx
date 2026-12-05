import { notFound } from 'next/navigation';
import { ScreenPage } from '@/ui/screens/ScreenPage';
import { isScreen } from '@/ui/screens/names';

export default async function Page({ params, searchParams }: { params: Promise<{ screen: string }>; searchParams: Promise<Record<string, string>> }) {
  const { screen } = await params;
  if (!isScreen(screen)) notFound();
  return <ScreenPage name={screen} params={await searchParams} />;
}
