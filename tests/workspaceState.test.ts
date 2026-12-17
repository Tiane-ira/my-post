import { describe, it, expect } from 'vitest';
import { ApiDetail, ApiTreeNode, EnvironmentInfo } from '../src/common/types';
import {
  buildProjectWorkspaceState,
  clampSidebarWidth,
  createDefaultWorkspaceLayout,
  DEFAULT_SIDEBAR_WIDTH,
  loadCachedUiLayout,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  normalizeWorkspaceLayout,
  normalizeWorkspaceState,
  persistWorkspaceState,
  resolveRestoredProjectSession,
} from '../src/renderer/src/utils/workspaceState';

function makeApi(overrides: Partial<ApiDetail> & { target_id: string }): ApiDetail {
  return {
    parent_id: '0',
    project_id: 'proj-1',
    target_type: 'api',
    name: 'Test API',
    method: 'GET',
    url: '/test',
    sort: 1000,
    status: 1,
    request: {
      query: { parameter: [] },
      header: { parameter: [] },
      body: { mode: 'none' },
      auth: { type: 'none' },
    },
    ...overrides,
  };
}

describe('workspaceState', () => {
  it('builds project state with drafts only for modified and quick unsaved tabs', () => {
    const savedApi = makeApi({ target_id: 'api-saved', name: 'Saved' });
    const modifiedApi = makeApi({ target_id: 'api-mod', name: 'Modified', url: '/edited' });
    const quickApi = makeApi({ target_id: 'api-quick-1', name: 'Quick Req' });

    const treeItems: ApiTreeNode[] = [
      {
        target_id: 'api-saved',
        parent_id: '0',
        target_type: 'api',
        name: 'Saved',
        method: 'GET',
        url: '/test',
        sort: 1000,
        status: 1,
      },
      {
        target_id: 'api-mod',
        parent_id: '0',
        target_type: 'api',
        name: 'Modified',
        method: 'GET',
        url: '/test',
        sort: 2000,
        status: 1,
      },
    ];

    const state = buildProjectWorkspaceState({
      selectedEnvId: null,
      tabs: [
        { id: 'api-saved', name: 'Saved', method: 'GET', type: 'api', isDirty: false },
        { id: 'api-mod', name: 'Modified', method: 'GET', type: 'api', isDirty: true },
        { id: 'api-quick-1', name: 'Quick Req', method: 'GET', type: 'api', isDirty: true },
      ],
      activeTabId: 'api-quick-1',
      treeItems,
      modifiedApis: { 'api-mod': modifiedApi },
      cachedApis: {
        'api-saved': savedApi,
        'api-mod': modifiedApi,
        'api-quick-1': quickApi,
      },
    });

    expect(state.selectedEnvId).toBeNull();
    expect(state.activeTabId).toBe('api-quick-1');
    expect(state.tabs.map((t) => t.id)).toEqual(['api-saved', 'api-mod', 'api-quick-1']);
    expect(Object.keys(state.drafts || {}).sort()).toEqual(['api-mod', 'api-quick-1']);
  });

  it('normalizes malformed workspace JSON safely', () => {
    const normalized = normalizeWorkspaceState({
      activeProjectId: 'proj-2',
      activeNavTab: 'shares',
      isSidebarCollapsed: true,
      projects: {
        'proj-2': {
          selectedEnvId: null,
          activeTabId: 'api-1',
          tabs: [
            { id: 'api-1', name: 'One', method: 'POST', type: 'api', isDirty: false },
            { id: 'api-1', name: 'Dup', method: 'GET', type: 'api', isDirty: false },
            { bad: true },
          ],
        },
      },
    });

    expect(normalized.activeProjectId).toBe('proj-2');
    expect(normalized.activeNavTab).toBe('shares');
    expect(normalized.isSidebarCollapsed).toBe(true);
    expect(normalized.projects['proj-2'].selectedEnvId).toBeNull();
    expect(normalized.projects['proj-2'].tabs).toHaveLength(1);
  });

  it('restores tabs, drafts, quick tabs, env selection, and prunes deleted items', async () => {
    const envs: EnvironmentInfo[] = [
      { env_id: 'env-1', name: 'Dev', pre_url: 'http://localhost', list: [] },
      { env_id: 'env-2', name: 'Prod', pre_url: 'https://api.example.com', list: [] },
    ];
    const treeItems: ApiTreeNode[] = [
      {
        target_id: 'fld-1',
        parent_id: '0',
        target_type: 'folder',
        name: 'Users',
        method: '',
        url: '',
        sort: 1000,
        status: 1,
      },
      {
        target_id: 'api-1',
        parent_id: 'fld-1',
        target_type: 'api',
        name: 'Get User',
        method: 'GET',
        url: '/users',
        sort: 2000,
        status: 1,
      },
      {
        target_id: 'sse-1',
        parent_id: '0',
        target_type: 'sse',
        name: 'Stream',
        method: 'GET',
        url: '/sse',
        sort: 3000,
        status: 1,
      },
    ];

    const diskDetails: Record<string, ApiDetail> = {
      'api-1': makeApi({ target_id: 'api-1', parent_id: 'fld-1', name: 'Get User' }),
      'sse-1': makeApi({ target_id: 'sse-1', target_type: 'sse', name: 'Stream', url: '/sse' }),
    };

    const quickDraft = makeApi({ target_id: 'api-quick-9', name: 'Unsaved Quick', url: '/tmp' });
    const modifiedSseDraft = makeApi({
      target_id: 'sse-1',
      target_type: 'sse',
      name: 'Stream Edited',
      url: '/sse/v2',
    });

    const restored = await resolveRestoredProjectSession({
      projectId: 'proj-1',
      savedProjectState: {
        selectedEnvId: 'env-2',
        activeTabId: 'api-deleted',
        tabs: [
          { id: 'api-1', name: 'Get User', method: 'GET', type: 'api', isDirty: false },
          { id: 'api-deleted', name: 'Gone', method: 'DELETE', type: 'api', isDirty: false },
          { id: 'sse-1', name: 'Stream Edited', method: 'GET', type: 'sse', isDirty: true },
          { id: 'api-quick-9', name: 'Unsaved Quick', method: 'GET', type: 'api', isDirty: true },
          { id: '0', name: '根目录', method: '', type: 'folder', isDirty: false },
        ],
        drafts: {
          'sse-1': modifiedSseDraft,
          'api-quick-9': quickDraft,
        },
      },
      treeItems,
      envs,
      fetchApiDetail: async (_p, id) => diskDetails[id] || null,
    });

    expect(restored.selectedEnv?.env_id).toBe('env-2');
    expect(restored.tabs.map((t) => t.id)).toEqual(['api-1', 'sse-1', 'api-quick-9', '0']);
    // Deleted activeTabId falls back to the last surviving tab ('0')
    expect(restored.activeTabId).toBe('0');
    expect(restored.activeFolder?.target_id).toBe('0');
    expect(restored.activeDetail).toBeNull();
    expect(restored.streamingTabs['sse-1'].url).toBe('/sse/v2');
    expect(restored.modifiedApis['api-quick-9']).toBeDefined();
    expect(restored.modifiedApis['sse-1']).toBeDefined();
    expect(restored.modifiedApis['api-1']).toBeUndefined();
  });

  it('preserves explicitly empty tabs and null environment', async () => {
    const envs: EnvironmentInfo[] = [
      { env_id: 'env-1', name: 'Dev', pre_url: '', list: [] },
    ];
    const restored = await resolveRestoredProjectSession({
      projectId: 'proj-1',
      savedProjectState: {
        selectedEnvId: null,
        activeTabId: null,
        tabs: [],
      },
      treeItems: [],
      envs,
      fetchApiDetail: async () => null,
    });

    expect(restored.selectedEnv).toBeNull();
    expect(restored.tabs).toEqual([]);
    expect(restored.activeTabId).toBeNull();
    expect(restored.activeDetail).toBeNull();
    expect(restored.activeFolder).toBeNull();
  });

  it('normalizes and clamps persisted layout values with backward-compatible defaults', () => {
    expect(normalizeWorkspaceState({ activeProjectId: 'p1' }).layout).toEqual(
      createDefaultWorkspaceLayout()
    );

    expect(
      normalizeWorkspaceLayout({
        sidebarWidth: 999,
        httpReqHeightPercent: 5,
        sseReqHeightPercent: 98.44,
        wsUpperHeightPercent: Number.NaN,
        wsLeftWidthPercent: 62.34,
      })
    ).toEqual({
      sidebarWidth: MAX_SIDEBAR_WIDTH,
      httpReqHeightPercent: 15,
      sseReqHeightPercent: 85,
      wsUpperHeightPercent: 45,
      wsLeftWidthPercent: 62.3,
    });

    expect(clampSidebarWidth(100)).toBe(MIN_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(480, 420)).toBe(420);
    expect(clampSidebarWidth(DEFAULT_SIDEBAR_WIDTH)).toBe(DEFAULT_SIDEBAR_WIDTH);
  });

  it('persists and synchronously restores cached UI layout for zero-flash startup', async () => {
    const store = new Map<string, string>();
    const prevStorage = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });
    try {
      await persistWorkspaceState({
        version: 1,
        activeProjectId: 'proj-1',
        activeNavTab: 'apis',
        isSidebarCollapsed: true,
        layout: {
          sidebarWidth: 348,
          httpReqHeightPercent: 58.5,
          sseReqHeightPercent: 36,
          wsUpperHeightPercent: 52,
          wsLeftWidthPercent: 44,
        },
        projects: {},
      });

      expect(loadCachedUiLayout()).toEqual({
        activeNavTab: 'apis',
        isSidebarCollapsed: true,
        layout: {
          sidebarWidth: 348,
          httpReqHeightPercent: 58.5,
          sseReqHeightPercent: 36,
          wsUpperHeightPercent: 52,
          wsLeftWidthPercent: 44,
        },
      });
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: prevStorage,
      });
    }
  });
});
