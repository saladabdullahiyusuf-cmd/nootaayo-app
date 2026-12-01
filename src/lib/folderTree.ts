import type { FolderItem } from '../types/nootaayo';

export const FOLDER_COLOR_PRESETS = [
  { hex: '#0B192C', label: 'Navy' },
  { hex: '#C59B38', label: 'Gold' },
  { hex: '#0F766E', label: 'Teal' },
  { hex: '#1D4ED8', label: 'Blue' },
  { hex: '#B91C1C', label: 'Crimson' },
  { hex: '#7E22CE', label: 'Violet' },
  { hex: '#D97706', label: 'Amber' },
  { hex: '#475569', label: 'Slate' },
] as const;

export interface FolderTreeNode {
  folder: FolderItem;
  depth: number;
  path: string;
  breadcrumb: FolderItem[];
}

export function buildFolderTree(folders: FolderItem[]): FolderTreeNode[] {
  const byId = new Map<number, FolderItem>();
  for (const f of folders) {
    byId.set(f.id, f);
  }

  const childrenMap = new Map<number | null, FolderItem[]>();
  for (const f of folders) {
    // Treat orphaned folders (whose parent is not in this set, e.g. archived/trashed) as top-level in this view
    const parentKey = f.parentId !== null && byId.has(f.parentId) ? f.parentId : null;
    const list = childrenMap.get(parentKey) || [];
    list.push(f);
    childrenMap.set(parentKey, list);
  }

  for (const [, list] of childrenMap) {
    list.sort((a, b) => a.name.localeCompare(b.name));
  }

  const result: FolderTreeNode[] = [];
  const visited = new Set<number>();

  function walk(parentKey: number | null, depth: number, trail: FolderItem[]) {
    const children = childrenMap.get(parentKey) || [];
    for (const f of children) {
      if (visited.has(f.id)) continue;
      visited.add(f.id);
      const nextTrail = [...trail, f];
      result.push({
        folder: f,
        depth,
        path: nextTrail.map((item) => item.name).join(' / '),
        breadcrumb: nextTrail,
      });
      walk(f.id, depth + 1, nextTrail);
    }
  }

  walk(null, 0, []);

  // Safety fallback for any disconnected cyclic nodes
  for (const f of folders) {
    if (!visited.has(f.id)) {
      result.push({
        folder: f,
        depth: 0,
        path: f.name,
        breadcrumb: [f],
      });
    }
  }

  return result;
}

export function getFolderBreadcrumb(folderId: number | null, folders: FolderItem[]): FolderItem[] {
  if (!folderId) return [];
  const byId = new Map(folders.map((f) => [f.id, f]));
  const chain: FolderItem[] = [];
  const seen = new Set<number>();
  let curr = byId.get(folderId);
  while (curr && !seen.has(curr.id)) {
    seen.add(curr.id);
    chain.unshift(curr);
    curr = curr.parentId ? byId.get(curr.parentId) : undefined;
  }
  return chain;
}

export function getFolderPath(folderId: number | null, folders: FolderItem[]): string {
  const chain = getFolderBreadcrumb(folderId, folders);
  return chain.map((f) => f.name).join(' / ');
}

export function getFolderDescendantIds(folderId: number, folders: FolderItem[]): Set<number> {
  const childrenMap = new Map<number, number[]>();
  for (const f of folders) {
    if (f.parentId !== null) {
      const arr = childrenMap.get(f.parentId) || [];
      arr.push(f.id);
      childrenMap.set(f.parentId, arr);
    }
  }
  const visited = new Set<number>([folderId]);
  const queue = [folderId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const childId of childrenMap.get(curr) || []) {
      if (!visited.has(childId)) {
        visited.add(childId);
        queue.push(childId);
      }
    }
  }
  return visited;
}

export function hasDuplicateFolderName(
  folders: FolderItem[],
  candidateName: string,
  excludeFolderId?: number,
): boolean {
  const normalized = candidateName.trim().toLowerCase();
  if (!normalized) return false;
  return folders.some(
    (f) =>
      !f.isTrashed &&
      f.id !== excludeFolderId &&
      f.name.trim().toLowerCase() === normalized,
  );
}
