import type { Metadata } from 'next';
import VendorShell from './VendorShell';

/**
 * The vendor area is its own app ("KTU MARKET Vendor"), separate from the
 * shop's. Anyone who is not signed in is sent to the vendor login by
 * middleware, before any of these pages render.
 */
export const metadata: Metadata = {
  title: { absolute: 'KTU MARKET Vendor' },
  applicationName: 'KTU MARKET Vendor',
  robots: { index: false, follow: false },
};

export default function VendorLayout({ children }: { children: React.ReactNode }) {
  return <VendorShell>{children}</VendorShell>;
}
