import React from 'react';
import { describe, it, expect, beforeAll } from 'vitest';
import { renderToString } from 'react-dom/server';
import { FeedbackProvider } from '../src/renderer/src/components/FeedbackContext';
import { EnvModal } from '../src/renderer/src/components/EnvModal';
import { ImportModal } from '../src/renderer/src/components/ImportModal';
import { SettingsModal } from '../src/renderer/src/components/SettingsModal';
import { ResponseViewer } from '../src/renderer/src/components/ResponseViewer';
import { WebSocketWorkbench } from '../src/renderer/src/components/WebSocketWorkbench';
import { ApiWorkbench } from '../src/renderer/src/components/ApiWorkbench';
import { SseWorkbench } from '../src/renderer/src/components/SseWorkbench';
import { FolderWorkbench } from '../src/renderer/src/components/FolderWorkbench';
import { ShareManagementPage } from '../src/renderer/src/components/ShareManagementPage';
import { DocPreview } from '../src/renderer/src/components/DocPreview';
import { TitleBar } from '../src/renderer/src/components/TitleBar';
import {
  computeHiddenTabs,
  TabItem,
  TabManager,
  updateVariableValue,
} from '../src/renderer/src/components/TabManager';
import { KeyValueTable } from '../src/renderer/src/components/KeyValueTable';
import { JsonCodeEditor } from '../src/renderer/src/components/JsonCodeEditor';
import { InheritedParamItem } from '../src/common/paramUtils';
import { EnvironmentInfo, GlobalParams, ProjectInfo, ApiTreeNode, HttpResponseResult, ApiDetail } from '../src/common/types';

describe('Modal Rendering Diagnostics', () => {
  beforeAll(() => {
    if (typeof window === 'undefined') {
      (global as any).window = {
        matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
        localStorage: {
          getItem: (k: string) => null,
          setItem: () => {},
          removeItem: () => {},
        },
        addEventListener: () => {},
        removeEventListener: () => {},
      };
      (global as any).localStorage = (global as any).window.localStorage;
      (global as any).document = {
        documentElement: {
          classList: {
            add: () => {},
            remove: () => {},
          },
        },
      };
    }
  });

  it('renders SettingsModal when isOpen is true with standard props', () => {
    const project: ProjectInfo = {
      project_id: 'p1',
      name: 'Test Project',
      intro: 'Intro',
      path: '/path/to/p1',
      created_at: '2026-01-01',
      updated_at: '2026-01-01',
    };
    const treeItems: ApiTreeNode[] = [
      {
        target_id: 'api-1',
        parent_id: '0',
        target_type: 'api',
        name: 'Get User',
        method: 'GET',
        url: '/users',
        sort: 0,
        status: 1,
      },
    ];

    expect(() => {
      renderToString(
        <FeedbackProvider>
          <SettingsModal
            isOpen={true}
            onClose={() => {}}
            currentProject={project}
            treeItems={treeItems}
          />
        </FeedbackProvider>
      );
    }).not.toThrow();
  });

  it('renders SettingsModal when currentProject is null or treeItems is empty or has nulls', () => {
    expect(() => {
      renderToString(
        <FeedbackProvider>
          <SettingsModal
            isOpen={true}
            onClose={() => {}}
            currentProject={null}
            treeItems={[] as any}
          />
        </FeedbackProvider>
      );
    }).not.toThrow();

    expect(() => {
      renderToString(
        <FeedbackProvider>
          <SettingsModal
            isOpen={true}
            onClose={() => {}}
            currentProject={null}
            treeItems={[null as any, undefined as any]}
          />
        </FeedbackProvider>
      );
    }).not.toThrow();
  });

  it('renders EnvModal when isOpen is true with standard props', () => {
    const envs: EnvironmentInfo[] = [
      {
        env_id: 'e1',
        name: 'Dev',
        pre_url: 'http://localhost',
        list: [
          {
            param_id: 'v1',
            key: 'token',
            value: 'xyz',
            description: '用户Token',
            is_checked: 1,
          },
        ],
      },
    ];
    const globals: GlobalParams = {
      header: [],
      query: [],
      body: [],
      vars: [
        {
          param_id: 'g1',
          key: 'baseUrl',
          value: 'http://api',
          description: '',
          is_checked: 1,
        },
      ],
    };

    expect(() => {
      renderToString(
        <FeedbackProvider>
          <EnvModal
            isOpen={true}
            onClose={() => {}}
            envs={envs}
            globalParams={globals}
            onSaveEnv={async () => {}}
            onDeleteEnv={async () => {}}
            onSaveGlobalParams={async () => {}}
          />
        </FeedbackProvider>
      );
    }).not.toThrow();
  });

  it('renders EnvModal with empty envs and globals', () => {
    expect(() => {
      renderToString(
        <FeedbackProvider>
          <EnvModal
            isOpen={true}
            onClose={() => {}}
            envs={[]}
            globalParams={{ header: [], query: [], body: [], vars: [] }}
            onSaveEnv={async () => {}}
            onDeleteEnv={async () => {}}
            onSaveGlobalParams={async () => {}}
          />
        </FeedbackProvider>
      );
    }).not.toThrow();
  });

  it('renders EnvModal with null/undefined items in envs, lists, and globals', () => {
    const corruptEnvs = [
      null as any,
      undefined as any,
      {
        env_id: 'e1',
        name: undefined as any,
        pre_url: undefined as any,
        list: [null as any, undefined as any, { param_id: 'v1', key: 'k1' }] as any,
      },
    ];
    const corruptGlobals: any = {
      vars: [null, undefined, { key: 'g1' }],
    };

    expect(() => {
      renderToString(
        <FeedbackProvider>
          <EnvModal
            isOpen={true}
            onClose={() => {}}
            envs={corruptEnvs}
            globalParams={corruptGlobals}
            onSaveEnv={async () => {}}
            onDeleteEnv={async () => {}}
            onSaveGlobalParams={async () => {}}
          />
        </FeedbackProvider>
      );
    }).not.toThrow();
  });

  it('renders EnvModal when globalParams is undefined or envs is undefined', () => {
    expect(() => {
      renderToString(
        <FeedbackProvider>
          <EnvModal
            isOpen={true}
            onClose={() => {}}
            envs={undefined as any}
            globalParams={undefined as any}
            onSaveEnv={async () => {}}
            onDeleteEnv={async () => {}}
            onSaveGlobalParams={async () => {}}
          />
        </FeedbackProvider>
      );
    }).not.toThrow();
  });

  it('renders SettingsModal and EnvModal with actual user roaming data', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const os = await import('os');
    const userDataDir = path.join(os.homedir(), 'AppData', 'Roaming', 'mypost');
    const registryPath = path.join(userDataDir, 'offline-projects.json');

    const safeRead = (p: string, fallback: any) => {
      try {
        return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf-8')) : fallback;
      } catch {
        return fallback;
      }
    };

    const rawRegistry = safeRead(registryPath, []);
    const projects: any[] = Array.isArray(rawRegistry) && rawRegistry.length > 0
      ? rawRegistry.map((item: any) => {
          const projDir = item.path || path.join(userDataDir, 'offline-data', item.project_id);
          const meta = safeRead(path.join(projDir, 'project.json'), {});
          return {
            project_id: item.project_id,
            name: meta.name || item.name || '未命名项目',
            intro: meta.intro || '',
            path: projDir,
            created_at: meta.created_at || item.created_at || new Date().toISOString(),
            updated_at: meta.updated_at || new Date().toISOString(),
          };
        })
      : [
          {
            project_id: 'demo-proj',
            name: '默认项目',
            intro: '',
            path: '',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        ];

    for (const proj of projects) {
      const treeData = proj.path ? safeRead(path.join(proj.path, 'apis', 'index.json'), { items: [] }) : { items: [] };
      const tree = Array.isArray(treeData) ? treeData : (treeData.items || []);
      const envIndex = proj.path ? safeRead(path.join(proj.path, 'envs', 'index.json'), { list: [] }) : { list: [] };
      const envEntries = Array.isArray(envIndex) ? envIndex : (envIndex.list || envIndex.items || []);
      const envs = envEntries.map((e: any) => {
        const envDetail = proj.path ? safeRead(path.join(proj.path, 'envs', `${e.env_id}.json`), {}) : {};
        return {
          env_id: e.env_id,
          name: e.name || '环境',
          pre_url: envDetail.pre_url || e.pre_url || '',
          list: Array.isArray(envDetail.list) ? envDetail.list : [],
        };
      });
      const globals = proj.path
        ? safeRead(path.join(proj.path, 'global_params.json'), { header: [], query: [], body: [], vars: [] })
        : { header: [], query: [], body: [], vars: [] };

      expect(() => {
        renderToString(
          <FeedbackProvider>
            <SettingsModal
              isOpen={true}
              onClose={() => {}}
              currentProject={proj}
              treeItems={tree}
            />
          </FeedbackProvider>
        );
      }).not.toThrow();

      expect(() => {
        renderToString(
          <FeedbackProvider>
            <EnvModal
              isOpen={true}
              onClose={() => {}}
              envs={envs}
              globalParams={globals}
              onSaveEnv={async () => {}}
              onDeleteEnv={async () => {}}
              onSaveGlobalParams={async () => {}}
            />
          </FeedbackProvider>
        );
      }).not.toThrow();
    }
  });

  it('auto-positions EnvModal tab to currentEnv and displays current badge', () => {
    const testEnvs: EnvironmentInfo[] = [
      { env_id: 'env-dev', name: '开发环境', pre_url: 'http://dev.api.com', list: [] },
      { env_id: 'env-prod', name: '生产环境', pre_url: 'https://api.com', list: [] },
    ];
    const globals: GlobalParams = { header: [], query: [], body: [], vars: [] };

    // 1. When currentEnv is env-prod, html should focus on env-prod and show value pre_url
    const htmlProd = renderToString(
      <FeedbackProvider>
        <EnvModal
          isOpen={true}
          onClose={() => {}}
          envs={testEnvs}
          currentEnv={testEnvs[1]}
          globalParams={globals}
          onSaveEnv={async () => {}}
          onDeleteEnv={async () => {}}
          onSaveGlobalParams={async () => {}}
        />
      </FeedbackProvider>
    );
    expect(htmlProd).toContain('https://api.com');
    expect(htmlProd).toContain('当前');

    // 2. When currentEnv is null (无环境), it should focus on Globals
    const htmlNone = renderToString(
      <FeedbackProvider>
        <EnvModal
          isOpen={true}
          onClose={() => {}}
          envs={testEnvs}
          currentEnv={null}
          globalParams={globals}
          onSaveEnv={async () => {}}
          onDeleteEnv={async () => {}}
          onSaveGlobalParams={async () => {}}
        />
      </FeedbackProvider>
    );
    expect(htmlNone).toContain('全局变量 (Globals)');
    expect(htmlNone).toContain('当前');

    // 3. When initialEnvId is explicitly provided, it should respect initialEnvId
    const htmlInitial = renderToString(
      <FeedbackProvider>
        <EnvModal
          isOpen={true}
          onClose={() => {}}
          envs={testEnvs}
          currentEnv={testEnvs[1]}
          initialEnvId="env-dev"
          globalParams={globals}
          onSaveEnv={async () => {}}
          onDeleteEnv={async () => {}}
          onSaveGlobalParams={async () => {}}
        />
      </FeedbackProvider>
    );
    expect(htmlInitial).toContain('http://dev.api.com');

    // 4. Global Params tab displays env reference selector and variable placeholders
    const globalsWithRef: GlobalParams = {
      header: [{ param_id: 'gh1', key: 'X-Token', value: '{{env_token}}', is_checked: 1 }],
      query: [],
      body: [],
      vars: [],
      auth: { type: 'bearer', bearer: { token: '{{env_token}}' } },
    };
    const envsWithToken: EnvironmentInfo[] = [
      {
        env_id: 'env-dev',
        name: '开发环境',
        pre_url: 'http://dev.api.com',
        list: [{ param_id: 'v1', key: 'env_token', value: 'secret-123', is_checked: 1 }],
      },
    ];
    const htmlGlobalParams = renderToString(
      <FeedbackProvider>
        <EnvModal
          isOpen={true}
          onClose={() => {}}
          envs={envsWithToken}
          currentEnv={envsWithToken[0]}
          initialEnvId="global-params"
          globalParams={globalsWithRef}
          onSaveEnv={async () => {}}
          onDeleteEnv={async () => {}}
          onSaveGlobalParams={async () => {}}
        />
      </FeedbackProvider>
    );
    expect(htmlGlobalParams).toContain('全局参数参考环境');
    expect(htmlGlobalParams).toContain('{{env_token}}');
  });

  it('renders ResponseViewer with cancel button in response body when loading', () => {
    let cancelCalled = false;
    const html = renderToString(
      <FeedbackProvider>
        <ResponseViewer
          response={null}
          loading={true}
          onCancel={() => { cancelCalled = true; }}
        />
      </FeedbackProvider>
    );
    expect(html).toContain('取消请求');
    expect(html).toContain('请求进行中');
  });

  it('renders ResponseViewer with canceled banner when response statusText is Canceled', () => {
    const canceledResponse: HttpResponseResult = {
      statusCode: 0,
      statusText: 'Canceled',
      timeMs: 120,
      sizeBytes: 0,
      headers: {},
      cookies: [],
      data: null,
      rawText: '',
      error: '请求已被手动取消',
      logs: ['[CANCEL] 用户手动取消了本次请求'],
    };

    const html = renderToString(
      <FeedbackProvider>
        <ResponseViewer
          response={canceledResponse}
          loading={false}
        />
      </FeedbackProvider>
    );
    expect(html).toContain('已取消 (Canceled)');
    expect(html).toContain('请求已手动取消');
  });

  it('renders WebSocketWorkbench with top-bottom layout (params on top-left, sender on top-right, response area at bottom)', () => {
    const wsApi: ApiDetail = {
      target_id: 'ws-1',
      parent_id: '0',
      name: 'Echo WebSocket',
      method: 'GET',
      url: 'wss://echo.websocket.events',
      protocol: 'websocket',
      request: {
        query: {
          parameter: [
            { key: 'token', value: 'xyz123', is_checked: 1, type: 'string' },
          ],
        },
        path: {
          parameter: [
            { key: 'channel', value: 'general', is_checked: 1, type: 'string' },
          ],
        },
        header: {
          parameter: [
            { key: 'X-Client', value: 'MyPost', is_checked: 1, type: 'string' },
          ],
        },
      },
      websocket: {
        protocols: 'v1.proto',
        heartbeat: {
          enabled: true,
          interval: 20,
          message: 'ping',
        },
        messageDraft: '{"msg":"hello"}',
        messageMode: 'json',
      },
    };

    const html = renderToString(
      <FeedbackProvider>
        <WebSocketWorkbench
          api={wsApi}
          onChange={() => {}}
          onSave={() => {}}
        />
      </FeedbackProvider>
    );

    // Top-left: Parameters editing area (Headers first, followed by Params, Path, Protocols, 心跳保活)
    expect(html).toContain('Headers');
    expect(html).toContain('Params');
    expect(html).toContain('Path');
    expect(html).toContain('Protocols');
    expect(html).toContain('心跳保活');
    expect(html.indexOf('Headers')).toBeLessThan(html.indexOf('Params'));
    expect(html.indexOf('Params')).toBeLessThan(html.indexOf('Path'));

    // Top-right: Message composer area
    expect(html).toContain('消息发送');
    expect(html).toContain('发送消息');

    // Bottom: Response area referencing HTTP interface
    expect(html).toContain('实时消息');
    expect(html).toContain('握手与连接');
    expect(html).toContain('未连接');
    expect(html).toContain('仅匹配');
  });

  it('renders ApiWorkbench with cachedResponse intact on mount and tab restoration', () => {
    const httpApi: ApiDetail = {
      target_id: 'http-1',
      parent_id: '0',
      name: 'Get User Info',
      method: 'GET',
      url: '/api/v1/user/123',
      request: {
        query: { parameter: [] },
        header: { parameter: [] },
      },
    };

    const cachedRes: HttpResponseResult = {
      statusCode: 200,
      statusText: 'OK',
      timeMs: 45,
      sizeBytes: 1024,
      headers: { 'content-type': 'application/json' },
      cookies: [],
      data: { user: 'Alice', role: 'admin' },
      rawText: '{"user":"Alice","role":"admin"}',
      logs: ['[RES] HTTP 200 OK'],
    };

    const html = renderToString(
      <FeedbackProvider>
        <ApiWorkbench
          api={httpApi}
          onChange={() => {}}
          onSave={() => {}}
          onSend={async () => cachedRes}
          cachedResponse={cachedRes}
          onResponseChange={() => {}}
        />
      </FeedbackProvider>
    );

    // Verify status code, time, and data from cached response are rendered
    expect(html).toContain('200');
    expect(html).toContain('OK');
    expect(html).toContain('45');
    expect(html).toContain('ms');
    expect(html).toContain('Alice');
  });

  it('renders TitleBar and TabManager environment lookups without throwing', () => {
    const currentEnv: EnvironmentInfo = {
      env_id: 'e1',
      name: 'Prod',
      pre_url: 'https://api.example.com',
      list: [
        { param_id: 'p1', key: 'token', value: 'secret-123', is_checked: 1 },
      ],
    };
    const globalParams: GlobalParams = {
      header: [],
      query: [],
      body: [],
      vars: [{ param_id: 'g1', key: 'appId', value: 'app-999', is_checked: 1 }],
    };
    const titleHtml = renderToString(
      <TitleBar
        projects={[]}
        currentProject={null}
        onSelectProject={() => {}}
        onOpenCreateProject={() => {}}
      />
    );
    expect(titleHtml).toContain('新建/导入项目');
    expect(titleHtml).toContain('打开位置');

    const tabHtml = renderToString(
      <TabManager
        tabs={[
          { id: 't1', name: '获取用户', method: 'GET', type: 'api', isDirty: false },
        ]}
        activeTabId="t1"
        onSelectTab={() => {}}
        onCloseTab={() => {}}
        onNewTab={() => {}}
        envs={[currentEnv]}
        currentEnv={currentEnv}
        globalParams={globalParams}
        onSelectEnv={() => {}}
        onOpenEnvModal={() => {}}
      />
    );
    expect(tabHtml).toContain('Prod');
    expect(tabHtml).toContain('获取用户');
    // Removed "+" new blank tab button and "⋯" more actions button from the tab bar
    expect(tabHtml).not.toContain('新建空白请求标签');
    expect(tabHtml).not.toContain('更多标签操作');
  });

  it('computes hidden tabs dynamically as the tab strip scrolls left and right', () => {
    const tabs: TabItem[] = [
      { id: 't1', name: 'Tab 1', method: 'GET', type: 'api' },
      { id: 't2', name: 'Tab 2', method: 'POST', type: 'api' },
      { id: 't3', name: 'Tab 3', method: 'PUT', type: 'api' },
      { id: 't4', name: 'Tab 4', method: 'DELETE', type: 'api' },
      { id: 't5', name: 'Tab 5', method: 'GET', type: 'sse' },
    ];
    const container = { left: 100, right: 400 }; // 300px viewport

    // Each tab is 120px wide; scrollLeft = 0 -> t1, t2 visible; t3 partially clipped right; t4, t5 hidden right
    const makeRects = (scrollLeft: number) =>
      tabs.map((tab, idx) => ({
        id: tab.id,
        left: 100 + idx * 120 - scrollLeft,
        right: 100 + (idx + 1) * 120 - scrollLeft,
      }));

    expect(
      computeHiddenTabs(tabs, container, makeRects(0)).map((e) => `${e.side}:${e.tab.id}`)
    ).toEqual(['right:t3', 'right:t4', 'right:t5']);

    // Scroll right by 120px (mouse wheel down) -> t1 moves to left hidden, t3 enters view
    expect(
      computeHiddenTabs(tabs, container, makeRects(120)).map((e) => `${e.side}:${e.tab.id}`)
    ).toEqual(['left:t1', 'right:t4', 'right:t5']);

    // Scroll right to the end (300px) -> t1, t2, t3 hidden on left; t4, t5 visible
    expect(
      computeHiddenTabs(tabs, container, makeRects(300)).map((e) => `${e.side}:${e.tab.id}`)
    ).toEqual(['left:t1', 'left:t2', 'left:t3']);

    // When all tabs fit inside viewport -> no hidden tabs
    expect(
      computeHiddenTabs(tabs.slice(0, 2), container, makeRects(0).slice(0, 2))
    ).toEqual([]);
  });

  it('updates Quick Look variable values immutably and skips no-op saves', () => {
    const original = [
      { param_id: 'p1', key: 'token', value: 'old', is_checked: 1 },
      { param_id: 'p2', key: 'host', value: 'localhost', is_checked: 1 },
    ];

    expect(updateVariableValue(original, 0, 'old')).toBeNull();
    expect(updateVariableValue(original, 5, 'x')).toBeNull();

    const updated = updateVariableValue(original, 0, 'new-secret');
    expect(updated).not.toBeNull();
    expect(updated![0].value).toBe('new-secret');
    expect(updated![1]).toBe(original[1]);
    expect(original[0].value).toBe('old');
  });

  it('renders KeyValueTable with reference common parameters UI and badges', () => {
    const inherited: InheritedParamItem[] = [
      {
        key: 'Authorization',
        value: 'Bearer {{token}}',
        data_type: 'string',
        source: 'global',
        sourceName: '全局参数 (Header)',
        description: '自动注入鉴权头',
        is_checked: 1,
      },
      {
        key: 'User-Agent',
        value: 'mypost/1.0',
        data_type: 'string',
        source: 'system',
        sourceName: '系统预设客户端',
        is_checked: 1,
        overridden: true,
      },
    ];

    const collapsedHtml = renderToString(
      <KeyValueTable
        items={[]}
        onChange={() => {}}
        inheritedItems={inherited}
        inheritedTitle="公共参数 (Header)"
        availableVars={{
          token: { key: 'token', value: 'secret-xyz', description: '' },
        }}
      />
    );

    expect(collapsedHtml).toContain('公共参数 (Header)');
    expect(collapsedHtml).toContain('aria-expanded="false"');
    expect(collapsedHtml).toMatch(/\((?:<!--\s*-->)?2(?:<!--\s*-->)?\)/);
    expect(collapsedHtml).toContain('1 项已覆盖');
    expect(collapsedHtml).not.toContain('Authorization');

    const html = renderToString(
      <KeyValueTable
        items={[]}
        onChange={() => {}}
        inheritedItems={inherited}
        inheritedTitle="公共参数 (Header)"
        defaultShowInherited={true}
        availableVars={{
          token: { key: 'token', value: 'secret-xyz', description: '' },
        }}
      />
    );

    expect(html).toContain('公共参数 (Header)');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toMatch(/\((?:<!--\s*-->)?2(?:<!--\s*-->)?\)/);
    expect(html).toContain('1 项已覆盖');
    expect(html).toContain('Authorization');
    expect(html).toContain('String');
    expect(html).toContain('全局');
    expect(html).toContain('系统');
    expect(html).toContain('已覆盖');

    const toggleableHtml = renderToString(
      <KeyValueTable
        items={[]}
        onChange={() => {}}
        onToggleInherited={() => {}}
        defaultShowInherited={true}
        inheritedItems={[
          inherited[0],
          { ...inherited[1], overridden: false, is_checked: -1 },
        ]}
        inheritedTitle="公共参数 (Header)"
      />
    );
    expect(toggleableHtml).toContain('1 项已禁用');
    expect(toggleableHtml).toContain('已禁用');
    expect(toggleableHtml).toContain('aria-pressed="true"');
    expect(toggleableHtml).toContain('aria-pressed="false"');
  });

  it('renders ResponseViewer binary file card with inferred filename and save button', () => {
    const binaryResponse: HttpResponseResult = {
      statusCode: 200,
      statusText: 'OK',
      timeMs: 88,
      sizeBytes: 2048,
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': 'attachment; filename="statement.pdf"',
      },
      cookies: [],
      data: null,
      rawText: '',
      rawBase64: Buffer.from('%PDF-1.7 mock').toString('base64'),
      isBinary: true,
    };

    const html = renderToString(
      <FeedbackProvider>
        <ResponseViewer response={binaryResponse} loading={false} />
      </FeedbackProvider>
    );

    expect(html).toContain('响应体为二进制文件');
    expect(html).toContain('statement.pdf');
    expect(html).toContain('application/pdf');
    expect(html).toContain('保存文件');
  });

  it('auto-beautifies XML and JSON responses in read-only Pretty mode without code/tree toggle', () => {
    const xmlResponse: HttpResponseResult = {
      statusCode: 200,
      statusText: 'OK',
      timeMs: 32,
      sizeBytes: 64,
      headers: { 'content-type': 'application/xml' },
      cookies: [],
      data: '<root><user><name>Alice</name></user></root>',
      rawText: '<root><user><name>Alice</name></user></root>',
    };

    const xmlHtml = renderToString(
      <FeedbackProvider>
        <ResponseViewer response={xmlResponse} loading={false} />
      </FeedbackProvider>
    );

    expect(xmlHtml).toContain('XML');
    expect(xmlHtml).toContain('  &lt;user&gt;');
    expect(xmlHtml).not.toContain('美化 XML');
    expect(xmlHtml).not.toContain('代码文本模式');
    expect(xmlHtml).not.toContain('树状结构模式');
    expect(xmlHtml).not.toContain('语法错误');
    expect(xmlHtml).toMatch(/<textarea[^>]*\sreadonly(?:=""|\s|>)/i);

    const jsonResponse: HttpResponseResult = {
      statusCode: 200,
      statusText: 'OK',
      timeMs: 18,
      sizeBytes: 18,
      headers: { 'content-type': 'application/json' },
      cookies: [],
      data: { ok: true, n: 1 },
      rawText: '{"ok":true,"n":1}',
    };

    const jsonHtml = renderToString(
      <FeedbackProvider>
        <ResponseViewer response={jsonResponse} loading={false} />
      </FeedbackProvider>
    );

    expect(jsonHtml).toContain('JSON');
    expect(jsonHtml).not.toContain('美化 JSON');
    expect(jsonHtml).not.toContain('代码文本模式');
    expect(jsonHtml).not.toContain('树状结构模式');
    expect(jsonHtml).toMatch(/<textarea[^>]*\sreadonly(?:=""|\s|>)/i);
  });

  it('renders unified structured JsonCodeEditor for XML, JavaScript, and Text request bodies without code/tree toggle', () => {
    const xmlHtml = renderToString(
      <JsonCodeEditor
        format="xml"
        value="<soap:Envelope><soap:Body/></soap:Envelope>"
        onChange={() => {}}
      />
    );

    expect(xmlHtml).toContain('XML');
    expect(xmlHtml).toContain('美化 XML');
    expect(xmlHtml).toContain('全部折叠');
    expect(xmlHtml).toContain('全部展开');
    expect(xmlHtml).not.toContain('代码文本模式');
    expect(xmlHtml).not.toContain('树状结构模式');
    expect(xmlHtml).not.toMatch(/<textarea[^>]*\sreadonly(?:=""|\s|>)/i);

    const jsHtml = renderToString(
      <JsonCodeEditor
        format="javascript"
        value={'pm.test("ok", function () {\n  pm.expect(1).to.equal(1);\n});'}
        onChange={() => {}}
      />
    );

    expect(jsHtml).toContain('JS');
    expect(jsHtml).toContain('全部折叠');
    expect(jsHtml).toContain('全部展开');
    expect(jsHtml).not.toContain('代码文本模式');

    const textHtml = renderToString(
      <JsonCodeEditor
        format="text"
        value="plain request body"
        onChange={() => {}}
      />
    );

    expect(textHtml).toContain('Text');
    expect(textHtml).not.toContain('语法错误');

    const compactJsonHtml = renderToString(
      <JsonCodeEditor
        format="json"
        autoFormat={true}
        value={'{\n  "roles": ["admin", "tester"],\n  "meta": {"env": "dev"}\n}'}
        onChange={() => {}}
      />
    );
    expect(compactJsonHtml).toMatch(/9(?:<!--\s*-->)?\s*行/);
    expect(compactJsonHtml).toContain('&quot;admin&quot;');
    expect(compactJsonHtml).toContain('&quot;env&quot;: &quot;dev&quot;');
  });

  it('uses unified full-width adaptive layout shell across all workspace pages', () => {
    const project: ProjectInfo = {
      project_id: 'p1',
      name: '默认项目',
      intro: '',
      path: '/tmp/p1',
      created_at: '2026-01-01',
      updated_at: '2026-01-01',
    };
    const folderNode: ApiTreeNode = {
      target_id: 'f1',
      parent_id: '0',
      target_type: 'folder',
      name: '用户模块',
      method: '',
      url: '',
      sort: 1,
      status: 1,
    };
    const sampleApi: ApiDetail = {
      target_id: 'a1',
      parent_id: '0',
      name: '获取用户信息',
      method: 'GET',
      url: '/api/user',
      request: {
        query: { parameter: [] },
        header: { parameter: [] },
      },
    };
    const sseApi: ApiDetail = { ...sampleApi, target_id: 's1', target_type: 'sse' };
    const wsApi: ApiDetail = { ...sampleApi, target_id: 'w1', target_type: 'websocket', url: 'wss://echo.example' };

    const shareHtml = renderToString(
      <FeedbackProvider>
        <ShareManagementPage currentProject={project} onOpenShareModal={() => {}} />
      </FeedbackProvider>
    );
    expect(shareHtml).toContain('app-page-shell');
    expect(shareHtml).toContain('app-page-header');
    expect(shareHtml).toContain('app-page-scroll');
    expect(shareHtml).not.toContain('max-w-6xl mx-auto');

    const docHtml = renderToString(
      <FeedbackProvider>
        <DocPreview api={sampleApi} onBackToDebug={() => {}} />
      </FeedbackProvider>
    );
    expect(docHtml).toContain('app-page-shell');
    expect(docHtml).toContain('app-page-header');
    expect(docHtml).toContain('app-page-scroll');
    expect(docHtml).not.toContain('max-w-4xl mx-auto');
    expect(docHtml).not.toContain('max-w-5xl mx-auto');

    const folderHtml = renderToString(
      <FeedbackProvider>
        <FolderWorkbench
          folder={folderNode}
          treeItems={[folderNode]}
          globalParams={{
            header: [{ param_id: 'gh1', key: 'Accept', value: '*/*', is_checked: 1 }],
            query: [],
            body: [],
            vars: [],
          }}
          onUpdateFolderName={() => {}}
          onSelectApi={() => {}}
          onCreateApi={() => {}}
          onCreateSubFolder={() => {}}
          onDeleteFolder={() => {}}
          onOpenShare={() => {}}
        />
      </FeedbackProvider>
    );
    expect(folderHtml).toContain('app-page-shell');
    expect(folderHtml).toContain('app-page-header');
    expect(folderHtml).toContain('app-page-scroll');
    expect(folderHtml).toContain('Header');
    expect(folderHtml).toContain('Body');
    expect(folderHtml).toContain('Query');
    expect(folderHtml).toContain('认证');
    expect(folderHtml).toContain('Cookie');
    expect(folderHtml).toContain('预执行操作');
    expect(folderHtml).toContain('后执行操作');
    expect(folderHtml).toContain('公共参数 (Header)');
    expect(folderHtml).toContain('Accept');
    expect(folderHtml).toContain('全局');

    const httpHtml = renderToString(
      <FeedbackProvider>
        <ApiWorkbench api={sampleApi} onChange={() => {}} onSave={() => {}} onSend={async () => ({} as any)} />
      </FeedbackProvider>
    );
    expect(httpHtml).toContain('app-page-shell');
    expect(httpHtml).toContain('app-page-header');
    expect(httpHtml).toContain('公共参数 (Header)');
    expect(httpHtml).toContain('aria-expanded="false"');

    const sseHtml = renderToString(
      <FeedbackProvider>
        <SseWorkbench
          api={sseApi}
          onChange={() => {}}
          onSave={() => {}}
          globalParams={{
            header: [],
            query: [{ param_id: 'gq1', key: 'token', value: '123', is_checked: 1 }],
            body: [],
            cookie: [],
          }}
        />
      </FeedbackProvider>
    );
    expect(sseHtml).toContain('app-page-shell');
    expect(sseHtml).toContain('app-page-header');
    expect(sseHtml).toContain('公共参数 (Query)');
    expect(sseHtml).toContain('aria-expanded="false"');

    const wsHtml = renderToString(
      <FeedbackProvider>
        <WebSocketWorkbench
          api={wsApi}
          onChange={() => {}}
          onSave={() => {}}
          globalParams={{
            header: [{ param_id: 'gh1', key: 'X-App-Id', value: 'mypost', is_checked: 1 }],
            query: [],
            body: [],
            cookie: [],
          }}
        />
      </FeedbackProvider>
    );
    expect(wsHtml).toContain('app-page-shell');
    expect(wsHtml).toContain('app-page-header');
    expect(wsHtml).toContain('ws-upper-split');
    expect(wsHtml).toContain('公共参数 (Header)');
    expect(wsHtml).toContain('aria-expanded="false"');
  });

  it('defaults to Body tab when opening an API with body parameters, and Header/Query tab otherwise', () => {
    const bodyApi: ApiDetail = {
      target_id: 'api-with-body',
      parent_id: '0',
      project_id: 'p1',
      target_type: 'api',
      name: '创建用户',
      method: 'POST',
      url: 'https://api.example.com/users',
      sort: 1,
      status: 1,
      request: {
        query: { parameter: [] },
        header: { parameter: [{ param_id: 'h1', key: 'X-Trace', value: '1', is_checked: 1 }] },
        body: {
          mode: 'raw',
          raw_type: 'json',
          raw: '{"name": "Alice"}',
          raw_json: '{"name": "Alice"}',
        },
        auth: { type: 'none' },
      },
    };

    const httpWithBodyHtml = renderToString(
      <FeedbackProvider>
        <ApiWorkbench api={bodyApi} onChange={() => {}} onSave={() => {}} onSend={async () => ({} as any)} />
      </FeedbackProvider>
    );
    expect(httpWithBodyHtml).toContain('name="body_mode"');
    expect(httpWithBodyHtml).not.toContain('参数名 (Header Key)');

    const noBodyApi: ApiDetail = {
      ...bodyApi,
      target_id: 'api-without-body',
      method: 'GET',
      request: {
        ...bodyApi.request,
        body: { mode: 'none' },
      },
    };

    const httpWithoutBodyHtml = renderToString(
      <FeedbackProvider>
        <ApiWorkbench api={noBodyApi} onChange={() => {}} onSave={() => {}} onSend={async () => ({} as any)} />
      </FeedbackProvider>
    );
    expect(httpWithoutBodyHtml).toContain('参数名 (Header Key)');
    expect(httpWithoutBodyHtml).not.toContain('name="body_mode"');

    const sseWithBodyApi: ApiDetail = {
      ...bodyApi,
      target_id: 'sse-with-body',
      target_type: 'sse',
    };
    const sseWithBodyHtml = renderToString(
      <FeedbackProvider>
        <SseWorkbench api={sseWithBodyApi} onChange={() => {}} onSave={() => {}} />
      </FeedbackProvider>
    );
    expect(sseWithBodyHtml).toContain('name="request_editor_body_mode"');
  });

  it('renders ImportModal with Swagger URL as the first and default source and shows saved URL history', () => {
    const prevStorage = (global as any).localStorage;
    const store = new Map<string, string>();
    store.set(
      'mypost:import:url_history',
      JSON.stringify([
        {
          url: 'https://petstore.swagger.io/v2/swagger.json',
          title: 'Petstore API',
          apiCount: 20,
          lastUsedAt: 1700000000000,
        },
      ])
    );
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    };
    (global as any).localStorage = mockStorage;
    if ((global as any).window) (global as any).window.localStorage = mockStorage;

    try {
      const html = renderToString(
        <FeedbackProvider>
          <ImportModal
            isOpen={true}
            onClose={() => {}}
            projectId="p1"
            onImportComplete={async () => {}}
          />
        </FeedbackProvider>
      );

      expect(html).toContain('Swagger URL');
      expect(html).toContain('Swagger');
      expect(html).toContain('cURL导入');
      expect(html).toContain('Postman');
      expect(html.indexOf('Swagger URL')).toBeLessThan(html.indexOf('.json / .yaml'));
      expect(html).toContain('输入swagger地址');
      expect(html).toContain('历史记录');
      expect(html).toContain('1');
    } finally {
      (global as any).localStorage = prevStorage;
      if ((global as any).window) (global as any).window.localStorage = prevStorage;
    }
  });
});



