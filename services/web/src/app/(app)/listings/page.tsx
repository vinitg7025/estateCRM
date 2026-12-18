// CR-023: the Listings screen is retired; the Deal Desk replaces it. Old links and bookmarks land there.
import { redirect } from 'next/navigation';

export default function Page() {
  redirect('/deal-desk');
}
