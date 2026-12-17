import {
  ApiDetail,
  ApiTreeNode,
  EnvironmentInfo,
  HttpMethod,
  HttpResponseResult,
} from '../../../common/types';

export interface SavedTabItem {
  id: string;
  name: string;
  method?: HttpMethod | '';
  type?: 'api' | 'folder' | 'sse' | 'websocket';
  isDirty?: boolean;
}

export interface ProjectWorkspaceState {
  selectedEnvId?: string | null;
  tabs: SavedTabItem[];
  activeTabId: string | null;
  drafts?: Record<string, ApiDetail>;
}

export const DEFAULT_SIDEBAR_WIDTH = 260;
export const MIN_SIDEBAR_WIDTH = 180;
export const MAX_SIDEBAR_WIDTH = 560;
export const DEFAULT_HTTP_REQ_HEIGHT_PERCENT = 45;
export const DEFAULT_SSE_REQ_HEIGHT_PERCENT = 42;
export const DEFAULT_WS_UPPER_HEIGHT_PERCENT = 45;
export const DEFAULT_WS_LEFT_WIDTH_PERCENT = 50;

export interface WorkspaceLayoutState {
  sidebarWidth: number;
  httpReqHeightPercent: number;
  sseReqHeightPercent: number;
  wsUpperHeightPercent: number;
  wsLeftWidthPercent: number;
}

export interface WorkspaceState {
  version: 1;
  activeProjectId: string | null;
  activeNavTab: 'apis' | 'shares';
  isSidebarCollapsed: boolean;
  layout: WorkspaceLayoutState;
  projects: Record<string, ProjectWorkspaceState>;
}

export interface RestoredProjectSession {
  selectedEnv: EnvironmentInfo | null;
  tabs: SavedTabItem[];
  activeTabId: string | null;
  activeDetail: ApiDetail | null;
  activeFolder: ApiTreeNode | null;
  streamingTabs: Record<string, ApiDetail>;
  folderDetails: Record<string, ApiDetail>;
  apiDetailsCache: Record<string, ApiDetail>;
  modifiedApis: Record<string, ApiDetail>;
  apiResponses: Record<string, HttpResponseResult>;
}

const FALLBACK_STORAGE_KEY = 'mypost:workspace:state:v1';
const LAYOUT_CACHE_STORAGE_KEY = 'mypost:workspace:layout:v1';

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, min), max);
}

export function clampSidebarWidth(width: number, maxWidth: number = MAX_SIDEBAR_WIDTH): number {
  const effectiveMax = Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, maxWidth));
  return Math.round(clampNumber(width, MIN_SIDEBAR_WIDTH, effectiveMax, DEFAULT_SIDEBAR_WIDTH));
}

export function createDefaultWorkspaceLayout(): WorkspaceLayoutState {
  return {
    sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
    httpReqHeightPercent: DEFAULT_HTTP_REQ_HEIGHT_PERCENT,
    sseReqHeightPercent: DEFAULT_SSE_REQ_HEIGHT_PERCENT,
    wsUpperHeightPercent: DEFAULT_WS_UPPER_HEIGHT_PERCENT,
    wsLeftWidthPercent: DEFAULT_WS_LEFT_WIDTH_PERCENT,
  };
}

export function normalizeWorkspaceLayout(raw: unknown): WorkspaceLayoutState {
  if (!raw || typeof raw !== 'object') return createDefaultWorkspaceLayout();
  const obj = raw as Record<string, unknown>;
  return {
    sidebarWidth: Math.round(
      clampNumber(obj.sidebarWidth, MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH, DEFAULT_SIDEBAR_WIDTH)
    ),
    httpReqHeightPercent:
      Math.round(clampNumber(obj.httpReqHeightPercent, 15, 85, DEFAULT_HTTP_REQ_HEIGHT_PERCENT) * 10) / 10,
    sseReqHeightPercent:
      Math.round(clampNumber(obj.sseReqHeightPercent, 15, 85, DEFAULT_SSE_REQ_HEIGHT_PERCENT) * 10) / 10,
    wsUpperHeightPercent:
      Math.round(clampNumber(obj.wsUpperHeightPercent, 15, 85, DEFAULT_WS_UPPER_HEIGHT_PERCENT) * 10) / 10,
    wsLeftWidthPercent:
      Math.round(clampNumber(obj.wsLeftWidthPercent, 20, 80, DEFAULT_WS_LEFT_WIDTH_PERCENT) * 10) / 10,
  };
}

export function createEmptyWorkspaceState(): WorkspaceState {
  return {
    version: 1,
    activeProjectId: null,
    activeNavTab: 'apis',
    isSidebarCollapsed: false,
    layout: createDefaultWorkspaceLayout(),
    projects: {},
  };
}

export function loadCachedUiLayout(): {
  activeNavTab: 'apis' | 'shares';
  isSidebarCollapsed: boolean;
  layout: WorkspaceLayoutState;
} {
  try {
    if (typeof localStorage !== 'undefined') {
      const rawStr = localStorage.getItem(LAYOUT_CACHE_STORAGE_KEY);
      if (rawStr) {
        const parsed = JSON.parse(rawStr) as Record<string, unknown>;
        return {
          activeNavTab: parsed?.activeNavTab === 'shares' ? 'shares' : 'apis',
          isSidebarCollapsed: Boolean(parsed?.isSidebarCollapsed),
          layout: normalizeWorkspaceLayout(parsed?.layout),
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return {
    activeNavTab: 'apis',
    isSidebarCollapsed: false,
    layout: createDefaultWorkspaceLayout(),
  };
}

function cacheUiLayout(state: WorkspaceState): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        LAYOUT_CACHE_STORAGE_KEY,
        JSON.stringify({
          activeNavTab: state.activeNavTab,
          isSidebarCollapsed: state.isSidebarCollapsed,
          layout: state.layout,
        })
      );
    }
  } catch {
    // Ignore storage write errors
  }
}

export function normalizeWorkspaceState(raw: unknown): WorkspaceState {
  const base = createEmptyWorkspaceState();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  const projectsRaw =
    obj.projects && typeof obj.projects === 'object'
      ? (obj.projects as Record<string, unknown>)
      : {};
  const projects: Record<string, ProjectWorkspaceState> = {};

  for (const [projId, projVal] of Object.entries(projectsRaw)) {
    if (!projVal || typeof projVal !== 'object') continue;
    const pObj = projVal as Record<string, unknown>;
    const tabsRaw = Array.isArray(pObj.tabs) ? pObj.tabs : [];
    const seen = new Set<string>();
    const tabs: SavedTabItem[] = [];
    for (const item of tabsRaw) {
      if (!item || typeof item !== 'object') continue;
      const t = item as Record<string, unknown>;
      if (typeof t.id !== 'string' || !t.id || seen.has(t.id)) continue;
      seen.add(t.id);
      tabs.push({
        id: t.id,
        name: typeof t.name === 'string' ? t.name : '',
        method: typeof t.method === 'string' ? (t.method as HttpMethod | '') : undefined,
        type:
          t.type === 'folder' || t.type === 'sse' || t.type === 'websocket' || t.type === 'api'
            ? t.type
            : 'api',
        isDirty: Boolean(t.isDirty),
      });
    }

    const drafts: Record<string, ApiDetail> = {};
    if (pObj.drafts && typeof pObj.drafts === 'object') {
      for (const [id, detail] of Object.entries(pObj.drafts as Record<string, unknown>)) {
        if (detail && typeof detail === 'object') {
          drafts[id] = detail as ApiDetail;
        }
      }
    }

    const entry: ProjectWorkspaceState = {
      tabs,
      activeTabId: typeof pObj.activeTabId === 'string' ? pObj.activeTabId : null,
    };
    if (pObj.selectedEnvId === null || typeof pObj.selectedEnvId === 'string') {
      entry.selectedEnvId = pObj.selectedEnvId;
    }
    if (Object.keys(drafts).length > 0) {
      entry.drafts = drafts;
    }
    projects[projId] = entry;
  }

  return {
    version: 1,
    activeProjectId: typeof obj.activeProjectId === 'string' ? obj.activeProjectId : null,
    activeNavTab: obj.activeNavTab === 'shares' ? 'shares' : 'apis',
    isSidebarCollapsed: Boolean(obj.isSidebarCollapsed),
    layout: normalizeWorkspaceLayout(obj.layout),
    projects,
  };
}

export function buildProjectWorkspaceState(params: {
  selectedEnvId: string | null;
  tabs: SavedTabItem[];
  activeTabId: string | null;
  treeItems: ApiTreeNode[];
  modifiedApis: Record<string, ApiDetail>;
  cachedApis: Record<string, ApiDetail>;
}): ProjectWorkspaceState {
  const { selectedEnvId, tabs, activeTabId, treeItems, modifiedApis, cachedApis } = params;
  const treeIds = new Set(treeItems.map((n) => n.target_id));
  const drafts: Record<string, ApiDetail> = {};
  const cleanTabs: SavedTabItem[] = [];
  const seen = new Set<string>();

  for (const tab of tabs) {
    if (!tab.id || seen.has(tab.id)) continue;
    seen.add(tab.id);
    cleanTabs.push({
      id: tab.id,
      name: tab.name,
      method: tab.method,
      type: tab.type,
      isDirty: Boolean(tab.isDirty),
    });

    const modified = modifiedApis[tab.id];
    if (modified) {
      drafts[tab.id] = modified;
    } else if (tab.type !== 'folder' && !treeIds.has(tab.id) && cachedApis[tab.id]) {
      // Unsaved quick-request tab only lives in memory until saved to disk
      drafts[tab.id] = cachedApis[tab.id];
    }
  }

  const result: ProjectWorkspaceState = {
    selectedEnvId,
    tabs: cleanTabs,
    activeTabId,
  };
  if (Object.keys(drafts).length > 0) {
    result.drafts = drafts;
  }
  return result;
}

export async function resolveRestoredProjectSession(params: {
  projectId: string;
  savedProjectState: ProjectWorkspaceState;
  treeItems: ApiTreeNode[];
  envs: EnvironmentInfo[];
  fetchApiDetail: (projectId: string, targetId: string) => Promise<ApiDetail | null>;
}): Promise<RestoredProjectSession> {
  const { projectId, savedProjectState, treeItems, envs, fetchApiDetail } = params;
  const treeMap = new Map<string, ApiTreeNode>();
  for (const node of treeItems) {
    treeMap.set(node.target_id, node);
  }

  let selectedEnv: EnvironmentInfo | null = null;
  if (savedProjectState.selectedEnvId === undefined) {
    selectedEnv = envs[0] || null;
  } else if (savedProjectState.selectedEnvId === null) {
    selectedEnv = null;
  } else {
    selectedEnv =
      envs.find((e) => e.env_id === savedProjectState.selectedEnvId) || envs[0] || null;
  }

  const streamingTabs: Record<string, ApiDetail> = {};
  const folderDetails: Record<string, ApiDetail> = {};
  const apiDetailsCache: Record<string, ApiDetail> = {};
  const modifiedApis: Record<string, ApiDetail> = {};
  const apiResponses: Record<string, HttpResponseResult> = {};

  const resolvedItems = await Promise.all(
    savedProjectState.tabs.map(async (tab): Promise<SavedTabItem | null> => {
      const draft = savedProjectState.drafts?.[tab.id];
      const treeNode = treeMap.get(tab.id);

      if (tab.type === 'folder' || tab.id === '0') {
        if (tab.id !== '0' && treeNode?.target_type !== 'folder') {
          return null;
        }
        const detail = draft || (await fetchApiDetail(projectId, tab.id).catch(() => null));
        if (detail) {
          apiDetailsCache[tab.id] = detail;
          folderDetails[tab.id] = detail;
          if (draft) {
            modifiedApis[tab.id] = detail;
          }
        }
        return {
          id: tab.id,
          name: draft?.name || treeNode?.name || (tab.id === '0' ? '根目录' : tab.name),
          method: '',
          type: 'folder',
          isDirty: Boolean(draft && tab.isDirty !== false),
        };
      }

      if (draft) {
        const synced: ApiDetail =
          treeNode?.parent_id !== undefined && draft.parent_id !== treeNode.parent_id
            ? { ...draft, parent_id: treeNode.parent_id }
            : draft;
        apiDetailsCache[tab.id] = synced;
        const isDirty = Boolean(tab.isDirty || !treeNode);
        if (isDirty) {
          modifiedApis[tab.id] = synced;
        }
        if (synced.target_type === 'sse' || synced.target_type === 'websocket') {
          streamingTabs[tab.id] = synced;
        }
        return {
          id: tab.id,
          name: synced.name || tab.name,
          method: synced.method || tab.method,
          type:
            synced.target_type === 'sse' || synced.target_type === 'websocket'
              ? synced.target_type
              : 'api',
          isDirty,
        };
      }

      const detail = await fetchApiDetail(projectId, tab.id).catch(() => null);
      if (!detail) {
        return null;
      }
      if (treeNode?.parent_id !== undefined) {
        detail.parent_id = treeNode.parent_id;
      }
      apiDetailsCache[detail.target_id] = detail;
      if (detail.target_type === 'sse' || detail.target_type === 'websocket') {
        streamingTabs[detail.target_id] = detail;
      } else if (detail.response?.savedResponse) {
        apiResponses[detail.target_id] = detail.response.savedResponse;
      }
      return {
        id: detail.target_id,
        name: detail.name,
        method: detail.method,
        type:
          detail.target_type === 'sse' || detail.target_type === 'websocket'
            ? detail.target_type
            : 'api',
        isDirty: false,
      };
    })
  );

  const restoredTabs = resolvedItems.filter((t): t is SavedTabItem => t !== null);
  const activeTabId =
    savedProjectState.activeTabId && restoredTabs.some((t) => t.id === savedProjectState.activeTabId)
      ? savedProjectState.activeTabId
      : restoredTabs.length > 0
        ? restoredTabs[restoredTabs.length - 1].id
        : null;

  let activeDetail: ApiDetail | null = null;
  let activeFolder: ApiTreeNode | null = null;
  if (activeTabId) {
    const activeTab = restoredTabs.find((t) => t.id === activeTabId);
    if (activeTab?.type === 'folder' || activeTabId === '0') {
      activeFolder =
        activeTabId === '0'
          ? {
              target_id: '0',
              parent_id: '',
              target_type: 'folder',
              name: '根目录',
              method: '',
              url: '',
              sort: 0,
              status: 1,
            }
          : treeMap.get(activeTabId) || null;
    } else {
      activeDetail = apiDetailsCache[activeTabId] || null;
    }
  }

  return {
    selectedEnv,
    tabs: restoredTabs,
    activeTabId,
    activeDetail,
    activeFolder,
    streamingTabs,
    folderDetails,
    apiDetailsCache,
    modifiedApis,
    apiResponses,
  };
}

export async function loadWorkspaceState(): Promise<WorkspaceState> {
  try {
    if (typeof window !== 'undefined' && window.mypostAPI?.getWorkspaceState) {
      const raw = await window.mypostAPI.getWorkspaceState();
      if (raw) {
        const normalized = normalizeWorkspaceState(raw);
        cacheUiLayout(normalized);
        return normalized;
      }
    }
  } catch (err) {
    console.warn('Failed to load workspace state from backend:', err);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const rawStr = localStorage.getItem(FALLBACK_STORAGE_KEY);
      if (rawStr) {
        const normalized = normalizeWorkspaceState(JSON.parse(rawStr));
        cacheUiLayout(normalized);
        return normalized;
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return createEmptyWorkspaceState();
}

export async function persistWorkspaceState(state: WorkspaceState): Promise<void> {
  cacheUiLayout(state);
  try {
    if (typeof window !== 'undefined' && window.mypostAPI?.saveWorkspaceState) {
      await window.mypostAPI.saveWorkspaceState(state);
      return;
    }
  } catch (err) {
    console.warn('Failed to save workspace state to backend:', err);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore storage write errors
  }
}
