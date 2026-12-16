import {
  ADMIN_SCREENS,
  type AdminScreen,
  screenForPath,
} from '@/lib/admin-permissions';

export type AdminRole = 'admin' | 'staff';

export type AdminNavItem = {
  title: string;
  icon: string;
  path: string;
  exact?: boolean;
  moduleId?: string;
  roles: AdminRole[];
  screen: AdminScreen;
};

export type AdminNavSection = {
  label: string;
  items: AdminNavItem[];
};

const GROUP_ORDER: AdminScreen['group'][] = ['Sell', 'Catalog', 'Customers', 'Reports', 'Team', 'Store'];

export const ADMIN_NAV: AdminNavSection[] = GROUP_ORDER.map((label) => ({
  label,
  items: ADMIN_SCREENS.filter((screen) => screen.group === label).map((screen): AdminNavItem => ({
    title: screen.title,
    icon: screen.icon,
    path: screen.path,
    exact: screen.exact,
    moduleId: screen.moduleId,
    roles: screen.adminOnly ? ['admin'] : ['admin', 'staff'],
    screen,
  })),
})).filter((section) => section.items.length > 0);

export function isAdminRole(role: string | null | undefined): role is AdminRole {
  return role === 'admin' || role === 'staff';
}

export function canAccessAdminPath(role: string | null | undefined, pathname: string): boolean {
  if (pathname === '/admin/login') return true;
  if (!isAdminRole(role)) return false;
  if (role === 'admin') return true;
  const screen = screenForPath(pathname);
  if (!screen) return false;
  return !screen.adminOnly;
}
