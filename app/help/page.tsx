import { permanentRedirect } from 'next/navigation';

// Shop questions are answered on one page.
export default function Page() {
  permanentRedirect('/faqs');
}
