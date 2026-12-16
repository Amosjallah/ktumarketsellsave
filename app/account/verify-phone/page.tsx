import { redirect } from 'next/navigation';

// Email and phone are shown on the account page; there is no separate verification step.
export default function Page() {
  redirect('/account');
}
