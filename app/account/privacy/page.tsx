import { redirect } from 'next/navigation';

// Data requests are handled by the shop directly (see the Privacy Policy page).
export default function Page() {
  redirect('/account');
}
