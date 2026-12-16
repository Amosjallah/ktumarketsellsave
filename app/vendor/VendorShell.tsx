'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { vendorFetch } from '@/lib/vendor-fetch';

export interface VendorProfile {
  id: string;
  shop_name: string;
  slug: string;
  status: 'pending' | 'approved' | 'suspended' | 'rejected';
  rejection_reason: string | null;
}

interface NavItem {
  title: string;
  icon: string;
  path: string;
  exact?: boolean;
  badgeKey?: 'notifications';
}

interface NavGroup {
  label?: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    items: [
      { title: 'Dashboard', icon: 'ri-home-5-line', path: '/vendor', exact: true },
      { title: 'Orders', icon: 'ri-shopping-bag-3-line', path: '/vendor/orders' },
      { title: 'Payments due', icon: 'ri-bank-card-line', path: '/vendor/payments-due' },
      { title: 'Preorders', icon: 'ri-time-line', path: '/vendor/preorders' },
      { title: 'Buy SMS', icon: 'ri-chat-3-line', path: '/vendor/buy-sms' },
    ],
  },
  {
    label: 'Catalog',
    items: [
      { title: 'Products', icon: 'ri-box-3-line', path: '/vendor/products' },
      { title: 'Categories', icon: 'ri-folder-3-line', path: '/vendor/categories' },
      { title: 'Inventory', icon: 'ri-stack-line', path: '/vendor/inventory' },
    ],
  },
  {
    label: 'Customers',
    items: [
      { title: 'Customers', icon: 'ri-group-line', path: '/vendor/customers' },
      { title: 'Abandoned carts', icon: 'ri-shopping-cart-2-line', path: '/vendor/abandoned-carts' },
      { title: 'Notifications', icon: 'ri-notification-3-line', path: '/vendor/notifications', badgeKey: 'notifications' },
    ],
  },
  {
    label: 'Store',
    items: [
      { title: 'Settings', icon: 'ri-equalizer-line', path: '/vendor/settings' },
    ],
  },
];

const STATUS_LABEL: Record<string, string> = {
  pending: 'Awaiting approval',
  approved: 'Approved',
  suspended: 'Suspended',
  rejected: 'Rejected',
};

export default function VendorShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [profile, setProfile] = useState<VendorProfile | null>(null);
  const [email, setEmail] = useState('');
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  const isPublic = pathname === '/vendor/login' || pathname === '/vendor/register';

  const refreshUnread = useCallback(async () => {
    try {
      const res = await vendorFetch<{ unreadCount: number }>('/api/vendor/notifications?summary=1');
      setUnreadNotifications(Number(res.unreadCount || 0));
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    if (isPublic) {
      setIsLoading(false);
      return;
    }

    async function load() {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        router.replace('/vendor/login');
        return;
      }
      if (session.user.email) setEmail(session.user.email);
      try {
        const { vendor } = await vendorFetch<{ vendor: VendorProfile | null }>('/api/vendor/profile');
        if (!vendor) {
          router.replace('/vendor/login?error=unauthorized');
          return;
        }
        setProfile(vendor);
        await refreshUnread();
      } catch {
        router.replace('/vendor/login?error=unauthorized');
        return;
      }
      setIsLoading(false);
    }

    load();
    const onNotificationsUpdated = () => refreshUnread();
    window.addEventListener('vendor-notifications-updated', onNotificationsUpdated);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        router.replace('/vendor/login');
      }
    });
    return () => {
      window.removeEventListener('vendor-notifications-updated', onNotificationsUpdated);
      subscription.unsubscribe();
    };
  }, [pathname, isPublic, router, refreshUnread]);

  useEffect(() => {
    if (window.innerWidth < 1024) setIsSidebarOpen(false);
  }, []);

  const handleLogout = async () => {
    document.cookie = 'sb-access-token=; path=/; max-age=0; SameSite=Lax; Secure';
    document.cookie = 'sb-refresh-token=; path=/; max-age=0; SameSite=Lax; Secure';
    await supabase.auth.signOut();
    router.push('/vendor/login');
  };

  if (isPublic) return <>{children}</>;

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-brand-deep gap-3">
        <div className="w-8 h-8 border-2 border-brand-cream/20 border-t-brand-gold rounded-full animate-spin" />
        <p className="text-[9px] font-black tracking-[0.5em] uppercase text-brand-cream/60">Loading shop</p>
      </div>
    );
  }

  const status = profile?.status || 'pending';

  return (
    <div className="min-h-screen bg-ui-100">
      {isSidebarOpen && (
        <div
          className="fixed inset-0 bg-ui-950/60 backdrop-blur-sm z-30 lg:hidden"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* ── SIDEBAR ──────────────────────────────────────── */}
      <aside className={`
        fixed top-0 bottom-0 left-0 z-40 bg-white border-r border-ui-200 flex flex-col
        transition-all duration-300 w-64
        ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}
        ${isSidebarOpen ? 'lg:w-64' : 'lg:w-0 lg:overflow-hidden lg:border-r-0'}
        lg:translate-x-0
      `}>
        <div className="flex items-center gap-3 px-5 py-4 border-b border-ui-200 flex-shrink-0">
          <Link href="/vendor" className="flex items-center gap-3 w-full min-w-0">
            <img src="/logo.png" alt="KTU MARKET" className="h-9 w-auto object-contain flex-shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-black tracking-wide uppercase text-ui-900 truncate">KTU Market</p>
              <p className="text-[10px] font-bold tracking-[0.2em] uppercase text-brand-gold">Seller Hub</p>
            </div>
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-5">
          {NAV_GROUPS.map((group, gi) => (
            <div key={gi} className="space-y-1">
              {group.label && (
                <p className="px-3 pb-1 text-xs font-medium text-ui-400">
                  {group.label}
                </p>
              )}
              {group.items.map((item) => {
                const isActive = item.exact
                  ? pathname === item.path
                  : pathname === item.path || pathname.startsWith(`${item.path}/`);
                const badgeCount = item.badgeKey === 'notifications' ? unreadNotifications : 0;
                return (
                  <Link
                    key={item.path}
                    href={item.path}
                    onClick={() => window.innerWidth < 1024 && setIsSidebarOpen(false)}
                    className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-all duration-150 cursor-pointer ${
                      isActive
                        ? 'bg-ui-950 text-white shadow-sm'
                        : 'text-ui-700 hover:bg-ui-100 hover:text-ui-950'
                    }`}
                  >
                    <i className={`${item.icon} text-[17px] flex-shrink-0`} />
                    <span className="text-[13px] font-medium flex-1 truncate">{item.title}</span>
                    {badgeCount > 0 && (
                      <span className="inline-flex items-center justify-center min-w-[24px] h-5 px-2 rounded-full bg-red-700 text-white text-[11px] font-bold">
                        {badgeCount > 99 ? '99+' : badgeCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="flex-shrink-0 border-t border-ui-200 p-3 space-y-1">
          <Link
            href="/"
            target="_blank"
            className="flex items-center gap-3 px-3.5 py-2 rounded-xl text-ui-600 hover:bg-ui-100 hover:text-ui-950 transition-all cursor-pointer"
          >
            <i className="ri-external-link-line text-base flex-shrink-0" />
            <span className="text-[13px] font-medium">View storefront</span>
          </Link>

          <div className="flex items-center gap-3 px-3 py-2">
            <div className="w-8 h-8 rounded-lg bg-brand-deep flex items-center justify-center flex-shrink-0 text-white font-black text-xs">
              {(profile?.shop_name || email || 'V').charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-ui-900 truncate">{profile?.shop_name || 'My shop'}</p>
              <p className="text-[10px] text-ui-500 truncate">{email}</p>
            </div>
            <button
              onClick={handleLogout}
              title="Logout"
              aria-label="Logout"
              className="p-2 text-ui-400 hover:text-red-600 transition-colors flex-shrink-0 cursor-pointer"
            >
              <i className="ri-logout-box-line text-base" />
            </button>
          </div>
        </div>
      </aside>

      {/* ── MAIN ─────────────────────────────────────────── */}
      <div className={`transition-all duration-300 ml-0 ${isSidebarOpen ? 'lg:ml-64' : 'lg:ml-0'}`}>
        <header className="bg-white border-b border-ui-200 sticky top-0 z-30">
          <div className="px-4 lg:px-6 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                aria-label={isSidebarOpen ? 'Close menu' : 'Open menu'}
                className="w-10 h-10 lg:w-9 lg:h-9 flex items-center justify-center rounded-xl text-ui-500 hover:text-ui-900 hover:bg-ui-100 transition-all cursor-pointer"
              >
                <i className={`${isSidebarOpen ? 'ri-menu-fold-line' : 'ri-menu-unfold-line'} text-lg`} />
              </button>
              <div className="min-w-0">
                <p className="text-sm font-bold text-ui-900 truncate">{profile?.shop_name}</p>
                <p className="text-[10px] text-ui-500">KTU MARKET seller dashboard</p>
              </div>
            </div>

            <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap ${
              status === 'approved' ? 'bg-emerald-100 text-emerald-700'
                : status === 'rejected' ? 'bg-red-100 text-red-700'
                : status === 'suspended' ? 'bg-orange-100 text-orange-700'
                : 'bg-amber-100 text-amber-700'
            }`}>
              <i className={`${status === 'approved' ? 'ri-checkbox-circle-line' : 'ri-time-line'} text-sm`} />
              {STATUS_LABEL[status]}
            </span>
          </div>
        </header>

        {status !== 'approved' && (
          <div className={`px-4 lg:px-6 py-3 text-sm border-b ${
            status === 'rejected'
              ? 'bg-red-50 border-red-100 text-red-800'
              : status === 'suspended'
              ? 'bg-orange-50 border-orange-100 text-orange-800'
              : 'bg-amber-50 border-amber-100 text-amber-800'
          }`}>
            {status === 'pending' && 'Your shop is awaiting admin approval. You can set up your shop details now — you can add products once approved.'}
            {status === 'rejected' && (profile?.rejection_reason ? `Your shop was not approved: ${profile.rejection_reason}` : 'Your shop was not approved. Contact the market admin.')}
            {status === 'suspended' && 'Your shop is suspended. Contact the market admin to restore it.'}
          </div>
        )}

        <main className="p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
