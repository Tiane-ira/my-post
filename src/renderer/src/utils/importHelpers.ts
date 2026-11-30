import { ParsedApiDocItem } from '../../../common/importers';

export const IMPORT_URL_HISTORY_STORAGE_KEY = 'mypost:import:url_history';
export const MAX_IMPORT_URL_HISTORY = 30;

export interface ImportUrlHistoryItem {
  url: string;
  title?: string;
  apiCount?: number;
  lastUsedAt: number;
}

export interface ImportPreviewApiEntry {
  index: number;
  item: ParsedApiDocItem;
}

export interface ImportPreviewFolderNode {
  id: string;
  name: string;
  fullPath: string;
  depth: number;
  isRootGroup?: boolean;
  children: ImportPreviewFolderNode[];
  apis: ImportPreviewApiEntry[];
  allApiIndices: number[];
}

export type TriStateChecked = 'checked' | 'indeterminate' | 'unchecked';

function getStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return null;
}

export function loadImportUrlHistory(): ImportUrlHistoryItem[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(IMPORT_URL_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ImportUrlHistoryItem => Boolean(item && typeof item.url === 'string' && item.url.trim()))
      .map((item) => ({
        url: item.url.trim(),
        title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : undefined,
        apiCount: typeof item.apiCount === 'number' && Number.isFinite(item.apiCount) ? item.apiCount : undefined,
        lastUsedAt: typeof item.lastUsedAt === 'number' && Number.isFinite(item.lastUsedAt) ? item.lastUsedAt : 0,
      }))
      .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
      .slice(0, MAX_IMPORT_URL_HISTORY);
  } catch {
    return [];
  }
}

function persistImportUrlHistory(items: ImportUrlHistoryItem[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(IMPORT_URL_HISTORY_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore quota or serialization errors
  }
}

export function saveImportUrlHistory(
  url: string,
  meta?: { title?: string; apiCount?: number; now?: number }
): ImportUrlHistoryItem[] {
  const trimmed = (url || '').trim();
  const current = loadImportUrlHistory();
  if (!trimmed) return current;

  const nextItem: ImportUrlHistoryItem = {
    url: trimmed,
    title: meta?.title?.trim() || undefined,
    apiCount: typeof meta?.apiCount === 'number' ? meta.apiCount : undefined,
    lastUsedAt: meta?.now ?? Date.now(),
  };

  const next = [nextItem, ...current.filter((item) => item.url !== trimmed)].slice(0, MAX_IMPORT_URL_HISTORY);
  persistImportUrlHistory(next);
  return next;
}

export function removeImportUrlHistory(url: string): ImportUrlHistoryItem[] {
  const trimmed = (url || '').trim();
  const next = loadImportUrlHistory().filter((item) => item.url !== trimmed);
  persistImportUrlHistory(next);
  return next;
}

export function clearImportUrlHistory(): ImportUrlHistoryItem[] {
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(IMPORT_URL_HISTORY_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  return [];
}

export function filterImportUrlHistory(items: ImportUrlHistoryItem[], query: string): ImportUrlHistoryItem[] {
  const q = (query || '').trim().toLowerCase();
  if (!q) return items;
  return items.filter(
    (item) =>
      item.url.toLowerCase().includes(q) ||
      (item.title ? item.title.toLowerCase().includes(q) : false)
  );
}

/**
 * Builds a hierarchical folder/API preview tree from parsed API items,
 * preserving each item's original index in `items` for stable selection state.
 */
export function buildImportPreviewTree(
  items: ParsedApiDocItem[],
  filterQuery = ''
): { nodes: ImportPreviewFolderNode[]; visibleIndices: number[] } {
  const q = (filterQuery || '').trim().toLowerCase();
  const rootNodes: ImportPreviewFolderNode[] = [];
  const rootMap = new Map<string, ImportPreviewFolderNode>();
  const visibleIndices: number[] = [];
  let defaultRootNode: ImportPreviewFolderNode | null = null;

  const getOrCreateChild = (
    parentChildren: ImportPreviewFolderNode[],
    nodeMap: Map<string, ImportPreviewFolderNode>,
    seg: string,
    mapKey: string,
    fullPath: string,
    depth: number
  ): ImportPreviewFolderNode => {
    const existing = nodeMap.get(mapKey);
    if (existing) return existing;
    const node: ImportPreviewFolderNode = {
      id: `folder:${mapKey}`,
      name: seg,
      fullPath,
      depth,
      children: [],
      apis: [],
      allApiIndices: [],
    };
    nodeMap.set(mapKey, node);
    parentChildren.push(node);
    return node;
  };

  items.forEach((item, index) => {
    const folderSegments = (item.folderPath || []).map((s) => s.trim()).filter(Boolean);
    const folderLabel = folderSegments.length ? folderSegments.join(' / ') : '默认根分组';

    if (q) {
      const haystacks = [
        item.name || '',
        item.url || '',
        item.rawUrl || '',
        item.method || '',
        folderLabel,
      ];
      const matched = haystacks.some((h) => h.toLowerCase().includes(q));
      if (!matched) return;
    }

    visibleIndices.push(index);

    if (folderSegments.length === 0) {
      if (!defaultRootNode) {
        defaultRootNode = {
          id: '__root__',
          name: '默认根分组',
          fullPath: '默认根分组',
          depth: 0,
          isRootGroup: true,
          children: [],
          apis: [],
          allApiIndices: [],
        };
        rootNodes.push(defaultRootNode);
      }
      defaultRootNode.apis.push({ index, item });
      return;
    }

    let currentChildren = rootNodes;
    let currentMap = rootMap;
    let accPath = '';
    let accKey = '';
    let targetNode: ImportPreviewFolderNode | null = null;

    folderSegments.forEach((seg, depthIdx) => {
      accPath = accPath ? `${accPath} / ${seg}` : seg;
      accKey = accKey ? `${accKey}\0${seg}` : seg;
      const node = getOrCreateChild(currentChildren, currentMap, seg, accKey, accPath, depthIdx);
      targetNode = node;
      currentChildren = node.children;
      currentMap = rootMap;
    });

    if (targetNode) {
      (targetNode as ImportPreviewFolderNode).apis.push({ index, item });
    }
  });

  const collectIndices = (node: ImportPreviewFolderNode): number[] => {
    const childIndices = node.children.flatMap((c) => collectIndices(c));
    node.allApiIndices = [...node.apis.map((a) => a.index), ...childIndices];
    return node.allApiIndices;
  };

  rootNodes.forEach((node) => collectIndices(node));
  return { nodes: rootNodes, visibleIndices };
}

export function collectAllFolderIds(nodes: ImportPreviewFolderNode[]): string[] {
  const ids: string[] = [];
  const walk = (list: ImportPreviewFolderNode[]) => {
    for (const n of list) {
      ids.push(n.id);
      if (n.children.length) walk(n.children);
    }
  };
  walk(nodes);
  return ids;
}

export function getIndicesSelectionState(indices: number[], selectedIndices: Set<number>): TriStateChecked {
  if (indices.length === 0) return 'unchecked';
  let selectedCount = 0;
  for (const idx of indices) {
    if (selectedIndices.has(idx)) selectedCount++;
  }
  if (selectedCount === 0) return 'unchecked';
  if (selectedCount === indices.length) return 'checked';
  return 'indeterminate';
}

export function toggleIndicesSelection(indices: number[], selectedIndices: Set<number>): Set<number> {
  const next = new Set(selectedIndices);
  const state = getIndicesSelectionState(indices, selectedIndices);
  if (state === 'checked') {
    for (const idx of indices) next.delete(idx);
  } else {
    for (const idx of indices) next.add(idx);
  }
  return next;
}

export function toggleSingleIndexSelection(index: number, selectedIndices: Set<number>): Set<number> {
  const next = new Set(selectedIndices);
  if (next.has(index)) {
    next.delete(index);
  } else {
    next.add(index);
  }
  return next;
}
