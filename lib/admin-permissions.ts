export type AdminScreen = {
  key: string;
  title: string;
  icon: string;
  path: string;
  description: string;
  exact?: boolean;
  moduleId?: string;
  /** Owner-only screens are never granted to staff. */
  adminOnly?: boolean;
  group: 'Sell' | 'Catalog' | 'Customers' | 'Reports' | 'Team' | 'Store';
};

export const ADMIN_SCREENS: AdminScreen[] = [
  { key: 'dashboard', title: 'Dashboard', icon: 'ri-dashboard-line', path: '/admin', exact: true, group: 'Sell', description: 'Store overview and key numbers' },
  { key: 'orders', title: 'Orders', icon: 'ri-shopping-bag-line', path: '/admin/orders', group: 'Sell', description: 'View and update customer orders' },
  { key: 'international_orders', title: 'International Orders', icon: 'ri-earth-line', path: '/admin/international-orders', group: 'Sell', description: 'Orders shipping outside Ghana, and a packing list' },
  { key: 'pos', title: 'POS System', icon: 'ri-store-3-line', path: '/admin/pos', group: 'Sell', description: 'Ring up in-store sales' },
  { key: 'sms_credit', title: 'Buy SMS', icon: 'ri-message-2-line', path: '/admin/sms-credit', adminOnly: true, group: 'Sell', description: 'Top up the store SMS balance' },
  { key: 'live', title: 'Live shoppers', icon: 'ri-pulse-line', path: '/admin/live', group: 'Sell', description: 'People shopping on the website right now' },
  { key: 'end_of_day', title: 'End of Day', icon: 'ri-calendar-check-line', path: '/admin/end-of-day', group: 'Sell', description: 'Daily close: sales, stock, website vs POS' },
  { key: 'products', title: 'Products', icon: 'ri-box-3-line', path: '/admin/products', group: 'Catalog', description: 'Add and edit products' },
  { key: 'categories', title: 'Categories', icon: 'ri-folder-line', path: '/admin/categories', group: 'Catalog', description: 'Organise the catalogue' },
  { key: 'inventory', title: 'Inventory', icon: 'ri-stack-line', path: '/admin/inventory', group: 'Catalog', description: 'Stock levels' },
  { key: 'sales', title: 'Sale & discounts', icon: 'ri-price-tag-2-line', path: '/admin/sales', group: 'Catalog', description: 'Whole-store sales and product markdowns' },
  { key: 'coupons', title: 'Coupons', icon: 'ri-coupon-2-line', path: '/admin/coupons', group: 'Catalog', description: 'Checkout discount codes' },
  { key: 'customers', title: 'Customers', icon: 'ri-group-line', path: '/admin/customers', group: 'Customers', description: 'Customer records' },
  { key: 'abandoned_carts', title: 'Abandoned carts', icon: 'ri-shopping-cart-2-line', path: '/admin/abandoned-carts', group: 'Customers', description: 'Incomplete checkouts to follow up with buyers' },
  { key: 'vendors', title: 'Vendors', icon: 'ri-store-2-line', path: '/admin/vendors', group: 'Customers', description: 'Approve shops selling on the market' },
  { key: 'affiliates', title: 'Partners', icon: 'ri-user-star-line', path: '/admin/affiliates', group: 'Customers', description: 'Approve partners, commissions, and payouts' },
  { key: 'reviews', title: 'Reviews', icon: 'ri-chat-smile-2-line', path: '/admin/reviews', group: 'Customers', description: 'Approve product reviews' },
  { key: 'customer_insights', title: 'Customer Insights', icon: 'ri-user-search-line', path: '/admin/customer-insights', moduleId: 'customer-insights', group: 'Customers', description: 'Buying patterns' },
  { key: 'notifications', title: 'Notifications', icon: 'ri-notification-3-line', path: '/admin/notifications', moduleId: 'notifications', group: 'Customers', description: 'Messages to customers' },
  { key: 'analytics', title: 'Analytics', icon: 'ri-bar-chart-line', path: '/admin/analytics', group: 'Reports', description: 'Sales and traffic reports' },
  { key: 'expenses', title: 'Expenses', icon: 'ri-bill-line', path: '/admin/expenses', group: 'Reports', description: 'Money staff spent, for the admin to check' },
  { key: 'profit', title: 'Profit margins', icon: 'ri-scales-3-line', path: '/admin/profit', adminOnly: true, group: 'Reports', description: 'Supplier cost and margin per product' },
  { key: 'activity', title: 'Staff activity', icon: 'ri-history-line', path: '/admin/activity', adminOnly: true, group: 'Team', description: 'Everything staff did, and who sold what' },
  { key: 'staff', title: 'Staff', icon: 'ri-team-line', path: '/admin/staff', adminOnly: true, group: 'Team', description: 'Invite and remove team members' },
  { key: 'roles', title: 'Roles & access', icon: 'ri-shield-user-line', path: '/admin/roles', adminOnly: true, group: 'Team', description: 'Which screens staff can open' },
  { key: 'blog', title: 'Blog', icon: 'ri-article-line', path: '/admin/blog', moduleId: 'blog', group: 'Store', description: 'Journal posts' },
  { key: 'sms_debugger', title: 'SMS Debugger', icon: 'ri-message-2-line', path: '/admin/test-sms', adminOnly: true, group: 'Store', description: 'Send a test SMS' },
  { key: 'sms_resend', title: 'SMS Resend', icon: 'ri-refresh-line', path: '/admin/sms-resend', adminOnly: true, group: 'Store', description: 'Resend order SMS for a date range' },
  { key: 'watermark', title: 'Image watermark', icon: 'ri-copyright-line', path: '/admin/watermark', adminOnly: true, group: 'Store', description: 'Put the store logo or name on product photos' },
  { key: 'settings', title: 'Shop settings', icon: 'ri-settings-3-line', path: '/admin/settings', group: 'Store', description: 'Pay half at checkout and order alerts on your phone' },
  { key: 'modules', title: 'Modules', icon: 'ri-puzzle-line', path: '/admin/modules', adminOnly: true, group: 'Store', description: 'Turn store features on or off' },
];

export const STAFF_PERMISSIONS_KEY = 'staff_permissions';

export const DEFAULT_STAFF_PERMISSIONS: Record<string, boolean> = {
  pos: true,
  orders: true,
  international_orders: true,
  products: true,
  expenses: true,
  settings: true,
};

export type StaffPermissions = Record<string, boolean>;

export function blankStaffPermissions(): StaffPermissions {
  const out: StaffPermissions = {};
  for (const screen of ADMIN_SCREENS) {
    if (screen.adminOnly) continue;
    out[screen.key] = DEFAULT_STAFF_PERMISSIONS[screen.key] === true;
  }
  return out;
}

export function hasSavedScreens(preferences: unknown): boolean {
  return Boolean(preferences && typeof preferences === 'object' && preferences !== null && 'screens' in preferences);
}

export function permissionsFromProfile(preferences: unknown): StaffPermissions {
  if (preferences && typeof preferences === 'object' && preferences !== null && 'screens' in preferences) {
    return parseStaffPermissions(preferences);
  }
  return blankStaffPermissions();
}

export function parseStaffPermissions(value: unknown): StaffPermissions {
  const raw =
    value && typeof value === 'object' && !Array.isArray(value)
      ? ((value as { screens?: unknown }).screens ?? value)
      : null;
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_STAFF_PERMISSIONS };
  const out: StaffPermissions = {};
  for (const screen of ADMIN_SCREENS) {
    if (screen.adminOnly) continue;
    const stored = (raw as Record<string, unknown>)[screen.key];
    out[screen.key] = stored === undefined ? DEFAULT_STAFF_PERMISSIONS[screen.key] === true : stored === true;
  }
  return out;
}

export function screenForPath(pathname: string): AdminScreen | undefined {
  const matches = ADMIN_SCREENS.filter((s) =>
    s.exact ? pathname === s.path : pathname === s.path || pathname.startsWith(`${s.path}/`)
  );
  return matches.sort((a, b) => b.path.length - a.path.length)[0];
}

export function canOpen(
  role: string | null,
  screen: AdminScreen | undefined,
  permissions: StaffPermissions
): boolean {
  if (role === 'admin') return true;
  if (role !== 'staff' || !screen) return false;
  if (screen.adminOnly) return false;
  return permissions[screen.key] === true;
}

export function firstAllowedPath(role: string | null, permissions: StaffPermissions): string {
  const first = ADMIN_SCREENS.find((s) => canOpen(role, s, permissions));
  return first?.path ?? '/admin/login';
}
