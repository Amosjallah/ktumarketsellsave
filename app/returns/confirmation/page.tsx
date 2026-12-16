import { permanentRedirect } from 'next/navigation';

// Exchanges are arranged with the shop on WhatsApp or by phone, so there is no online return form.
export default function Page() {
  permanentRedirect('/returns');
}
