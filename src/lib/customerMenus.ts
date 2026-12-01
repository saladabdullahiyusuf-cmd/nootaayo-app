export type CustomerMenuId =
  | 'dashboard'
  | 'write_paper'
  | 'documents'
  | 'upload'
  | 'not_started'
  | 'in_progress'
  | 'completed'
  | 'folders'
  | 'search'
  | 'recent'
  | 'favorites'
  | 'trash'
  | 'storage'
  | 'subscription'
  | 'settings';

export interface CustomerMenuDefinition {
  id: CustomerMenuId;
  label: string;
  description: string;
}

export const CUSTOMER_MENUS: CustomerMenuDefinition[] = [
  { id: 'dashboard', label: 'Dashboard', description: 'Workspace overview, metrics, and quick actions' },
  { id: 'write_paper', label: 'Write Nootaayo Paper', description: 'Generate and export Somali Nootaayo agreements as PDF or Word' },
  { id: 'documents', label: 'My Documents', description: 'Active office files and list/grid manager' },
  { id: 'upload', label: 'Upload Documents', description: 'Upload new files into folders and categories' },
  { id: 'not_started', label: 'Not Started', description: 'Documents awaiting initial review' },
  { id: 'in_progress', label: 'In Progress', description: 'Documents currently in active processing' },
  { id: 'completed', label: 'Completed', description: 'Finalized and completed documents' },
  { id: 'folders', label: 'Folders & Categories', description: 'Create and organize office folders and categories' },
  { id: 'search', label: 'Search Archive', description: 'Search across active and archived documents and folders' },
  { id: 'recent', label: 'Recent Documents', description: 'Recently uploaded or updated documents' },
  { id: 'favorites', label: 'Favorites', description: 'Starred documents and folders' },
  { id: 'trash', label: 'Trash', description: 'Deleted documents and folders pending restore' },
  { id: 'storage', label: 'Storage Usage', description: 'Storage quota breakdown and usage trends' },
  { id: 'subscription', label: 'Subscription', description: 'Plan status, billing details, and payment history' },
  { id: 'settings', label: 'Settings', description: 'Office profile, language, team users, and security' },
];

export const ALL_CUSTOMER_MENU_IDS: CustomerMenuId[] = CUSTOMER_MENUS.map((m) => m.id);

const VALID_MENU_SET = new Set<string>(ALL_CUSTOMER_MENU_IDS);

export function normalizeHiddenMenus(raw: unknown): CustomerMenuId[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<CustomerMenuId>();
  for (const item of raw) {
    if (typeof item === 'string' && VALID_MENU_SET.has(item)) {
      seen.add(item as CustomerMenuId);
    }
  }
  return Array.from(seen);
}
