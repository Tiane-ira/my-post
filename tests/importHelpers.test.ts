import { describe, it, expect, beforeEach } from 'vitest';
import { ParsedApiDocItem } from '../src/common/importers';
import {
  MAX_IMPORT_URL_HISTORY,
  buildImportPreviewTree,
  clearImportUrlHistory,
  collectAllFolderIds,
  filterImportUrlHistory,
  getIndicesSelectionState,
  loadImportUrlHistory,
  removeImportUrlHistory,
  saveImportUrlHistory,
  toggleIndicesSelection,
  toggleSingleIndexSelection,
} from '../src/renderer/src/utils/importHelpers';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('importHelpers', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    (global as any).localStorage = storage;
    if ((global as any).window) {
      (global as any).window.localStorage = storage;
    }
  });

  describe('URL history persistence and filtering', () => {
    it('saves, deduplicates, orders by most recent, and caps history', () => {
      saveImportUrlHistory('https://a.example.com/v3/api-docs', { title: 'Service A', apiCount: 5, now: 100 });
      saveImportUrlHistory('https://b.example.com/swagger.json', { title: 'Service B', apiCount: 12, now: 200 });
      // Re-saving Service A moves it to the top and updates metadata
      const updated = saveImportUrlHistory('  https://a.example.com/v3/api-docs  ', {
        title: 'Service A v2',
        apiCount: 8,
        now: 300,
      });

      expect(updated.length).toBe(2);
      expect(updated[0]).toEqual({
        url: 'https://a.example.com/v3/api-docs',
        title: 'Service A v2',
        apiCount: 8,
        lastUsedAt: 300,
      });
      expect(updated[1].url).toBe('https://b.example.com/swagger.json');
      expect(loadImportUrlHistory().length).toBe(2);

      // Capping test
      for (let i = 0; i < MAX_IMPORT_URL_HISTORY + 5; i++) {
        saveImportUrlHistory(`https://host-${i}.example.com/api-docs`, { now: 1000 + i });
      }
      const capped = loadImportUrlHistory();
      expect(capped.length).toBe(MAX_IMPORT_URL_HISTORY);
      expect(capped[0].url).toBe(`https://host-${MAX_IMPORT_URL_HISTORY + 4}.example.com/api-docs`);
    });

    it('filters history by url or title and supports removing/clearing', () => {
      saveImportUrlHistory('https://petstore.swagger.io/v2/swagger.json', { title: 'Swagger Petstore', now: 100 });
      saveImportUrlHistory('http://127.0.0.1:8080/v3/api-docs', { title: '订单服务 API', now: 200 });

      const all = loadImportUrlHistory();
      expect(filterImportUrlHistory(all, 'petstore').map((i) => i.url)).toEqual([
        'https://petstore.swagger.io/v2/swagger.json',
      ]);
      expect(filterImportUrlHistory(all, '订单').map((i) => i.url)).toEqual([
        'http://127.0.0.1:8080/v3/api-docs',
      ]);
      expect(filterImportUrlHistory(all, '').length).toBe(2);

      const afterRemove = removeImportUrlHistory('https://petstore.swagger.io/v2/swagger.json');
      expect(afterRemove.length).toBe(1);
      expect(afterRemove[0].url).toBe('http://127.0.0.1:8080/v3/api-docs');

      const afterClear = clearImportUrlHistory();
      expect(afterClear).toEqual([]);
      expect(loadImportUrlHistory()).toEqual([]);
    });
  });

  describe('Selective preview tree and selection state', () => {
    const sampleItems: ParsedApiDocItem[] = [
      { name: '获取用户列表', method: 'GET', url: '/users', folderPath: ['用户管理'] },
      { name: '创建用户', method: 'POST', url: '/users', folderPath: ['用户管理'] },
      { name: '订单详情', method: 'GET', url: '/orders/{id}', folderPath: ['订单中心', '查询'] },
      { name: '创建订单', method: 'POST', url: '/orders', folderPath: ['订单中心', '操作'] },
      { name: '健康检查', method: 'GET', url: '/health', folderPath: [] },
    ];

    it('builds nested folders and root group while preserving original item indices', () => {
      const { nodes, visibleIndices } = buildImportPreviewTree(sampleItems);
      expect(visibleIndices).toEqual([0, 1, 2, 3, 4]);
      expect(nodes.map((n) => n.name)).toEqual(['用户管理', '订单中心', '默认根分组']);

      const orderNode = nodes[1];
      expect(orderNode.children.map((c) => c.name)).toEqual(['查询', '操作']);
      expect(orderNode.allApiIndices).toEqual([2, 3]);
      expect(orderNode.children[0].apis[0].index).toBe(2);
      expect(orderNode.children[1].apis[0].index).toBe(3);

      const folderIds = collectAllFolderIds(nodes);
      expect(folderIds.length).toBe(5);
    });

    it('filters preview tree while keeping original indices intact', () => {
      const { nodes, visibleIndices } = buildImportPreviewTree(sampleItems, '/orders');
      expect(visibleIndices).toEqual([2, 3]);
      expect(nodes.length).toBe(1);
      expect(nodes[0].name).toBe('订单中心');
      expect(nodes[0].allApiIndices).toEqual([2, 3]);
    });

    it('computes tri-state selection and toggles folders and single APIs accurately', () => {
      const { nodes } = buildImportPreviewTree(sampleItems);
      const userFolder = nodes[0];
      const orderFolder = nodes[1];

      // Start with all selected
      let selected = new Set([0, 1, 2, 3, 4]);
      expect(getIndicesSelectionState(orderFolder.allApiIndices, selected)).toBe('checked');

      // Deselect one API inside nested order folder -> parent becomes indeterminate
      selected = toggleSingleIndexSelection(2, selected);
      expect(getIndicesSelectionState(orderFolder.allApiIndices, selected)).toBe('indeterminate');
      expect(getIndicesSelectionState(userFolder.allApiIndices, selected)).toBe('checked');

      // Clicking indeterminate folder selects all its descendants
      selected = toggleIndicesSelection(orderFolder.allApiIndices, selected);
      expect(getIndicesSelectionState(orderFolder.allApiIndices, selected)).toBe('checked');

      // Clicking checked folder deselects all its descendants
      selected = toggleIndicesSelection(userFolder.allApiIndices, selected);
      expect(getIndicesSelectionState(userFolder.allApiIndices, selected)).toBe('unchecked');
      expect(Array.from(selected).sort()).toEqual([2, 3, 4]);
    });
  });
});
