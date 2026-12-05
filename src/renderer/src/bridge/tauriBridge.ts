import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import { platform as getOsPlatform } from '@tauri-apps/plugin-os';
import {
  ApiDetail,
  ApiTreeNode,
  DocShareItem,
  DocShareRecord,
  EnvironmentInfo,
  GlobalParams,
  HttpResponseResult,
  ProjectInfo,
  ResponseExample,
  ShareServerInfo,
  TestResult,
} from '../../../common/types';
import { DataImporters, ParsedApiDocResult } from '../../../common/importers';
import { ScriptSandbox } from '../utils/scriptSandbox';

function detectInitialPlatform(): string {
  if (typeof navigator === 'undefined') return 'linux';
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('mac')) return 'darwin';
  if (ua.includes('win')) return 'win32';
  return 'linux';
}

const pendingEventRegistrations = new Set<Promise<void>>();

function subscribeTauriEvent<T>(eventName: string, callback: (payload: T) => void): () => void {
  let disposed = false;
  let unlistenFn: UnlistenFn | null = null;

  const regPromise = listen<T>(eventName, (event) => {
    if (!disposed) {
      callback(event.payload);
    }
  })
    .then((fn) => {
      if (disposed) {
        try {
          fn();
        } catch {}
      } else {
        unlistenFn = fn;
      }
    })
    .catch((err) => {
      console.error(`[tauriBridge] Failed to listen to ${eventName}:`, err);
    })
    .finally(() => {
      pendingEventRegistrations.delete(regPromise);
    });

  pendingEventRegistrations.add(regPromise);

  return () => {
    disposed = true;
    if (unlistenFn) {
      try {
        unlistenFn();
      } catch {}
      unlistenFn = null;
    }
  };
}

async function flushPendingSubscriptions(): Promise<void> {
  if (pendingEventRegistrations.size > 0) {
    await Promise.all(Array.from(pendingEventRegistrations));
  }
}

export interface WsConnectOptions {
  url: string;
  protocols?: string[];
  headers?: Record<string, string>;
  rejectUnauthorized?: boolean;
}

async function flushWorkspaceBeforeExit(): Promise<void> {
  if (typeof window === 'undefined') return;
  const promises: Promise<void>[] = [];
  window.dispatchEvent(new CustomEvent('mypost:flush-workspace', { detail: { promises } }));
  if (promises.length > 0) {
    await Promise.race([
      Promise.allSettled(promises),
      new Promise((resolve) => setTimeout(resolve, 300)),
    ]);
  }
}

export const apiBridge = {
  // Platform & Window controls
  platform: detectInitialPlatform(),
  minimize: (): Promise<void> => invoke('window_minimize'),
  maximize: (): Promise<void> => invoke('window_maximize'),
  close: async (): Promise<void> => {
    await flushWorkspaceBeforeExit();
    return invoke('window_close');
  },
  isMaximized: (): Promise<boolean> => invoke('window_is_maximized'),
  onMaximizedChange: (callback: (isMaximized: boolean) => void) =>
    subscribeTauriEvent<boolean>('window:maximized-changed', (v) => callback(Boolean(v))),

  // App & System Tray controls
  quitApp: async (): Promise<void> => {
    await flushWorkspaceBeforeExit();
    return invoke('app_quit');
  },
  getCloseToTray: (): Promise<boolean> => invoke('app_get_close_to_tray'),
  setCloseToTray: (enabled: boolean): Promise<boolean> =>
    invoke('app_set_close_to_tray', { enabled }),
  writeDebugLog: (text: string): Promise<void> => invoke('app_write_debug_log', { text }),
  showMainWindow: (): Promise<void> => invoke('app_show_main_window'),

  // Project and FileDB
  listProjects: (): Promise<ProjectInfo[]> => invoke('db_list_projects'),
  createProject: (name: string, intro?: string, customPath?: string): Promise<ProjectInfo> =>
    invoke('db_create_project', { name, intro: intro ?? null, customPath: customPath ?? null }),
  updateProject: (
    projectId: string,
    updates: { name?: string; intro?: string }
  ): Promise<ProjectInfo | null> => invoke('db_update_project', { projectId, updates }),
  deleteProject: (projectId: string, deleteFiles?: boolean): Promise<boolean> =>
    invoke('db_delete_project', { projectId, deleteFiles: Boolean(deleteFiles) }),
  getProjectTree: (projectId: string): Promise<ApiTreeNode[]> =>
    invoke('db_get_project_tree', { projectId }),
  saveProjectTree: (projectId: string, items: ApiTreeNode[]): Promise<boolean> =>
    invoke('db_save_project_tree', { projectId, items }),
  getApiDetail: (projectId: string, targetId: string): Promise<ApiDetail | null> =>
    invoke('db_get_api_detail', { projectId, targetId }),
  saveApiDetail: (projectId: string, targetId: string, detail: ApiDetail): Promise<boolean> =>
    invoke('db_save_api_detail', { projectId, targetId, detail }),
  deleteApi: (projectId: string, targetId: string): Promise<boolean> =>
    invoke('db_delete_api', { projectId, targetId }),
  batchImportApis: (
    projectId: string,
    apiDetails: ApiDetail[],
    tree: ApiTreeNode[]
  ): Promise<boolean> => invoke('db_batch_import_apis', { projectId, apiDetails, tree }),
  clearProjectApis: (projectId: string): Promise<boolean> =>
    invoke('db_clear_project_apis', { projectId }),
  moveApi: (projectId: string, targetId: string, newParentId: string): Promise<boolean> =>
    invoke('db_move_api', { projectId, targetId, newParentId }),
  saveResponseExample: (
    projectId: string,
    targetId: string,
    example: ResponseExample
  ): Promise<boolean> => invoke('db_save_response_example', { projectId, targetId, example }),

  // Environments
  getEnvs: (projectId: string): Promise<EnvironmentInfo[]> =>
    invoke('db_get_envs', { projectId }),
  saveEnv: (projectId: string, env: EnvironmentInfo): Promise<boolean> =>
    invoke('db_save_env', { projectId, env }),
  deleteEnv: (projectId: string, envId: string): Promise<boolean> =>
    invoke('db_delete_env', { projectId, envId }),

  // Global Params
  getGlobalParams: (projectId: string): Promise<GlobalParams> =>
    invoke('db_get_global_params', { projectId }),
  saveGlobalParams: (projectId: string, params: GlobalParams): Promise<boolean> =>
    invoke('db_save_global_params', { projectId, params }),

  // Workspace & Tab Session State
  getWorkspaceState: (): Promise<any | null> => invoke('db_get_workspace_state'),
  saveWorkspaceState: (workspace: any): Promise<boolean> =>
    invoke('db_save_workspace_state', { workspace }),

  // Network Engine (Pre/Post scripts executed in sandbox, transport executed in Rust)
  sendRequest: async (
    api: ApiDetail,
    envVars: Record<string, string>,
    globalVars: Record<string, string>,
    preUrl?: string,
    requestId?: string,
    options?: { timeoutMs?: number; rejectUnauthorized?: boolean; maxRedirects?: number }
  ): Promise<HttpResponseResult> => {
    let currentEnv = { ...(envVars || {}) };
    let currentGlobals = { ...(globalVars || {}) };
    const scriptLogs: string[] = [];

    if (api.request?.pre_tasks && api.request.pre_tasks.length > 0) {
      for (const task of api.request.pre_tasks) {
        if (task.script) {
          const preRes = await ScriptSandbox.runPreScript(task.script, {
            env: currentEnv,
            globals: currentGlobals,
          });
          currentEnv = preRes.env;
          currentGlobals = preRes.globals;
          scriptLogs.push(...preRes.logs);
        }
      }
    }

    const res = await invoke<HttpResponseResult>('net_send_request', {
      api,
      envVars: currentEnv,
      globalVars: currentGlobals,
      preUrl: preUrl ?? null,
      requestId: requestId ?? null,
      options: options ?? null,
    });

    const combinedLogs = [...scriptLogs, ...(res.logs || [])];
    const testResults: TestResult[] = [...(res.tests || [])];

    if (!res.error && res.statusCode > 0 && api.request?.post_tasks && api.request.post_tasks.length > 0) {
      for (const task of api.request.post_tasks) {
        if (task.script) {
          const testRes = await ScriptSandbox.runTests(
            task.script,
            {
              code: res.statusCode,
              responseTime: res.timeMs,
              responseSize: res.sizeBytes,
              rawText: res.rawText || '',
              data: res.data,
            },
            {
              env: currentEnv,
              globals: currentGlobals,
            }
          );
          testResults.push(...testRes.tests);
          combinedLogs.push(...testRes.logs);
          currentEnv = testRes.env;
          currentGlobals = testRes.globals;
        }
      }
    }

    return {
      ...res,
      logs: combinedLogs,
      tests: testResults,
    };
  },
  cancelRequest: (requestId: string): Promise<boolean> =>
    invoke('net_cancel_request', { requestId }),

  // Network & Doc Fetching
  fetchDocUrl: (url: string): Promise<string> => invoke('net_fetch_doc_url', { url }),
  parseApiDoc: (content: string): Promise<ParsedApiDocResult> =>
    DataImporters.parseApiDocAsync(content),

  // Dialogs & Utils
  openFileDialog: (): Promise<{ filePath: string; fileName: string } | null> =>
    invoke('dialog_open_file'),
  readDocFile: (): Promise<{ filePath: string; fileName: string; content: string } | null> =>
    invoke('dialog_read_doc_file'),
  selectDirectory: (): Promise<string | null> => invoke('dialog_select_directory'),
  saveFile: (defaultPath: string, content: string, isBase64?: boolean): Promise<boolean> =>
    invoke('dialog_save_file', { defaultPath, content, isBase64: Boolean(isBase64) }),
  openPath: (targetPath: string): Promise<boolean> => invoke('shell_open_path', { targetPath }),
  openExternal: (url: string): Promise<void> => invoke('shell_open_external', { url }),

  // LAN Document Share Service
  createDocShare: (
    record: DocShareRecord
  ): Promise<{ lanUrl: string; localUrl: string; shareId: string }> =>
    invoke('share_create_doc_share', { record }),
  listDocShares: (): Promise<DocShareItem[]> => invoke('share_list_doc_shares'),
  deleteDocShare: (shareId: string): Promise<boolean> =>
    invoke('share_delete_doc_share', { shareId }),
  clearAllDocShares: (): Promise<boolean> => invoke('share_clear_all_doc_shares'),
  getShareServerInfo: (): Promise<ShareServerInfo> => invoke('share_get_server_info'),

  // SSE Streaming Engine
  startSseStream: async (
    streamId: string,
    options: {
      url: string;
      method?: string;
      headers?: Record<string, string>;
      body?: string;
    }
  ): Promise<boolean> => {
    await flushPendingSubscriptions();
    return invoke('sse_start', { streamId, options });
  },
  stopSseStream: (streamId: string): Promise<boolean> => invoke('sse_stop', { streamId }),
  onSseConnected: (
    streamId: string,
    callback: (info: { statusCode: number; headers: any }) => void
  ) => subscribeTauriEvent<{ statusCode: number; headers: any }>(`sse:connected:${streamId}`, callback),
  onSseChunk: (streamId: string, callback: (chunk: string) => void) =>
    subscribeTauriEvent<string>(`sse:chunk:${streamId}`, callback),
  onSseEnd: (streamId: string, callback: () => void) =>
    subscribeTauriEvent<void>(`sse:end:${streamId}`, () => callback()),
  onSseError: (streamId: string, callback: (errorMsg: string) => void) =>
    subscribeTauriEvent<string>(`sse:error:${streamId}`, callback),

  // WebSocket Proxy Engine (Supports custom Headers & self-signed certs via Rust backend)
  wsConnect: async (connId: string, options: WsConnectOptions): Promise<boolean> => {
    await flushPendingSubscriptions();
    return invoke('ws_connect', { connId, options });
  },
  wsSend: (connId: string, message: string): Promise<boolean> =>
    invoke('ws_send', { connId, message }),
  wsDisconnect: (connId: string, code?: number, reason?: string): Promise<boolean> =>
    invoke('ws_disconnect', { connId, code: code ?? null, reason: reason ?? null }),
  onWsOpen: (connId: string, callback: () => void) =>
    subscribeTauriEvent<void>(`ws:open:${connId}`, () => callback()),
  onWsMessage: (connId: string, callback: (data: string) => void) =>
    subscribeTauriEvent<string>(`ws:message:${connId}`, callback),
  onWsError: (connId: string, callback: (errorMsg: string) => void) =>
    subscribeTauriEvent<string>(`ws:error:${connId}`, callback),
  onWsClose: (connId: string, callback: (info: { code: number; reason: string }) => void) =>
    subscribeTauriEvent<{ code: number; reason: string }>(`ws:close:${connId}`, callback),
};

export type MypostAPI = typeof apiBridge;

export async function initTauriBridge(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (isTauri() || (window as any).__TAURI_INTERNALS__ || (window as any).__TAURI__) {
    (window as any).mypostAPI = apiBridge;
    try {
      const p = getOsPlatform();
      if (p === 'macos') apiBridge.platform = 'darwin';
      else if (p === 'windows') apiBridge.platform = 'win32';
      else if (p) apiBridge.platform = p;
    } catch {}
  }
}
