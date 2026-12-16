import { permanentRedirect } from 'next/navigation';

// Customers reach the shop through the contact page, WhatsApp or phone.
export default function Page() {
  permanentRedirect('/contact');
}
