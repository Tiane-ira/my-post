import { ApiDetail, ApiTreeNode, GlobalParams, KeyValueItem } from './types';

export interface InheritedParamItem {
  key: string;
  value: string;
  data_type?: string;
  is_required?: number;
  source: 'folder' | 'auth' | 'system' | 'global';
  sourceId?: string;
  sourceName: string;
  description?: string;
  is_checked: number;
  overridden?: boolean;
}

export interface InheritedAuthInfo {
  auth: NonNullable<ApiDetail['request']['auth']>;
  source: 'folder' | 'global';
  sourceId?: string;
  sourceName: string;
}

export interface InheritedTaskInfo {
  script: string;
  source: 'folder' | 'global';
  sourceName: string;
}

export interface ImplicitParamsResult {
  headers: InheritedParamItem[];
  query: InheritedParamItem[];
  body: InheritedParamItem[];
  cookie: InheritedParamItem[];
  inheritedAuth: InheritedAuthInfo | null;
  inheritedPreTasks: InheritedTaskInfo[];
  inheritedPostTasks: InheritedTaskInfo[];
}

export const HTTP2_HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-connection',
  'transfer-encoding',
  'upgrade',
]);

export const WS_PROTECTED_HANDSHAKE_HEADERS = new Set([
  'upgrade',
  'connection',
  'sec-websocket-key',
  'sec-websocket-version',
  'sec-websocket-extensions',
]);

export class ParamUtils {
  public static getInheritedItemToken(
    item: Pick<InheritedParamItem, 'source' | 'sourceId' | 'key'>,
    caseInsensitive: boolean
  ): string {
    const normalizedKey = caseInsensitive ? (item.key || '').trim().toLowerCase() : (item.key || '').trim();
    return `${item.source}:${item.sourceId || ''}:${normalizedKey}`;
  }

  public static toggleDisabledInherited(
    disabledMap: ApiDetail['request']['disabled_inherited'] | undefined,
    kind: 'header' | 'query' | 'body' | 'cookie',
    item: Pick<InheritedParamItem, 'source' | 'sourceId' | 'key'>
  ): NonNullable<ApiDetail['request']['disabled_inherited']> {
    const caseInsensitive = kind === 'header';
    const token = this.getInheritedItemToken(item, caseInsensitive);
    const current = Array.isArray(disabledMap?.[kind]) ? [...disabledMap![kind]!] : [];
    const idx = current.indexOf(token);
    if (idx >= 0) {
      current.splice(idx, 1);
    } else {
      current.push(token);
    }
    return {
      ...(disabledMap || {}),
      [kind]: current,
    };
  }

  private static markDisabledItems(
    inherited: InheritedParamItem[],
    disabledTokens: string[] | undefined,
    caseInsensitive: boolean
  ): void {
    if (!Array.isArray(disabledTokens) || disabledTokens.length === 0) return;
    const disabledSet = new Set(disabledTokens);
    for (const item of inherited) {
      if (disabledSet.has(this.getInheritedItemToken(item, caseInsensitive))) {
        item.is_checked = -1;
      }
    }
  }

  public static isHttp2HopByHopHeader(key: string): boolean {
    return HTTP2_HOP_BY_HOP_HEADERS.has((key || '').trim().toLowerCase());
  }

  public static isWsProtectedHeader(key: string): boolean {
    return WS_PROTECTED_HANDSHAKE_HEADERS.has((key || '').trim().toLowerCase());
  }
  /**
   * Retrieves all ancestor folder nodes for a given item from bottom to top (including root '0')
   */
  public static getAncestorFolders(treeItems: ApiTreeNode[], startParentId?: string): ApiTreeNode[] {
    const ancestors: ApiTreeNode[] = [];
    const visited = new Set<string>();
    let curId = startParentId;

    while (curId && curId !== '0' && !visited.has(curId)) {
      visited.add(curId);
      const node = (treeItems || []).find((t) => t.target_id === curId);
      if (!node) break;
      ancestors.push(node);
      curId = node.parent_id;
    }

    return ancestors;
  }

  private static isParamChecked(item: any): boolean {
    if (!item || typeof item !== 'object') return false;
    return item.is_checked === undefined || item.is_checked === 1 || item.is_checked === true || item.is_checked === '1';
  }

  private static getEffectiveParentId(item: { target_id?: string; parent_id?: string }, treeItems: ApiTreeNode[]): string {
    const treeNode = (treeItems || []).find((t) => t.target_id === item.target_id);
    return treeNode && treeNode.parent_id !== undefined ? treeNode.parent_id : (item.parent_id || '0');
  }

  private static getTopDownAncestors(
    treeItems: ApiTreeNode[],
    parentId: string,
    includeRoot: boolean
  ): Array<{ id: string; name: string; isRoot: boolean }> {
    if (!includeRoot) return [];
    const chain: Array<{ id: string; name: string; isRoot: boolean }> = [
      { id: '0', name: '根目录', isRoot: true },
    ];
    const ancestorNodes = this.getAncestorFolders(treeItems, parentId).reverse();
    for (const node of ancestorNodes) {
      chain.push({ id: node.target_id, name: node.name, isRoot: false });
    }
    return chain;
  }

  private static extractFolderGroupItems(
    folderDetail: any,
    kind: 'header' | 'query' | 'body' | 'cookie'
  ): KeyValueItem[] {
    const req = folderDetail?.request;
    if (!req) return [];
    const list =
      kind === 'header'
        ? req.header?.parameter
        : kind === 'query'
        ? req.query?.parameter
        : kind === 'cookie'
        ? req.cookie?.parameter
        : req.body?.parameter;
    return Array.isArray(list) ? list.filter((i: any) => i?.key && this.isParamChecked(i)) : [];
  }

  private static collectInheritedParamGroup(
    kind: 'header' | 'query' | 'body' | 'cookie',
    ancestors: Array<{ id: string; name: string; isRoot: boolean }>,
    folderDetailsCache: Record<string, any>,
    globalParams?: GlobalParams
  ): InheritedParamItem[] {
    const result: InheritedParamItem[] = [];
    const kindLabels: Record<'header' | 'query' | 'body' | 'cookie', { title: string; desc: string }> = {
      header: { title: '全局参数 (Header)', desc: '继承自项目全局请求头' },
      query: { title: '全局参数 (Query)', desc: '继承自项目全局 Query 参数' },
      body: { title: '全局参数 (Body)', desc: '继承自项目全局 Body 参数' },
      cookie: { title: '全局参数 (Cookie)', desc: '继承自项目全局 Cookie' },
    };

    const rawGlobal =
      kind === 'header'
        ? globalParams?.header
        : kind === 'query'
        ? globalParams?.query
        : kind === 'body'
        ? globalParams?.body
        : globalParams?.cookie;

    for (const item of rawGlobal || []) {
      if (item?.key && this.isParamChecked(item)) {
        result.push({
          key: item.key,
          value: item.value || '',
          data_type: item.data_type || (item.type === 'file' ? 'file' : 'string'),
          is_required: item.is_required || 0,
          source: 'global',
          sourceId: 'global',
          sourceName: kindLabels[kind].title,
          description: item.description || kindLabels[kind].desc,
          is_checked: 1,
        });
      }
    }

    for (const anc of ancestors) {
      const detail = folderDetailsCache[anc.id];
      const items = this.extractFolderGroupItems(detail, kind);
      const sourceName = anc.isRoot ? '根目录公共参数' : `目录: ${anc.name}`;
      const defaultDesc = anc.isRoot ? '继承自根目录全局配置' : `继承自上级目录 [${anc.name}]`;
      for (const item of items) {
        result.push({
          key: item.key,
          value: item.value || '',
          data_type: item.data_type || (item.type === 'file' ? 'file' : 'string'),
          is_required: item.is_required || 0,
          source: 'folder',
          sourceId: anc.id,
          sourceName,
          description: item.description || defaultDesc,
          is_checked: 1,
        });
      }
    }

    return result;
  }

  private static resolveInheritedAuth(
    ancestors: Array<{ id: string; name: string; isRoot: boolean }>,
    folderDetailsCache: Record<string, any>,
    globalParams?: GlobalParams
  ): InheritedAuthInfo | null {
    for (let i = ancestors.length - 1; i >= 0; i--) {
      const anc = ancestors[i];
      const auth = folderDetailsCache[anc.id]?.request?.auth;
      if (auth && auth.type && auth.type !== 'inherit' && auth.type !== 'none') {
        return {
          auth,
          source: 'folder',
          sourceId: anc.id,
          sourceName: anc.isRoot ? '根目录认证' : `目录认证: ${anc.name}`,
        };
      }
    }
    if (globalParams?.auth && globalParams.auth.type && globalParams.auth.type !== 'inherit' && globalParams.auth.type !== 'none') {
      return {
        auth: globalParams.auth,
        source: 'global',
        sourceId: 'global',
        sourceName: '全局认证',
      };
    }
    return null;
  }

  private static collectInheritedTasks(
    kind: 'pre_tasks' | 'post_tasks',
    ancestors: Array<{ id: string; name: string; isRoot: boolean }>,
    folderDetailsCache: Record<string, any>,
    globalParams?: GlobalParams
  ): InheritedTaskInfo[] {
    const tasks: InheritedTaskInfo[] = [];
    for (const t of globalParams?.[kind] || []) {
      if (t?.script?.trim()) {
        tasks.push({ script: t.script, source: 'global', sourceName: '全局脚本' });
      }
    }
    for (const anc of ancestors) {
      const list = folderDetailsCache[anc.id]?.request?.[kind];
      for (const t of list || []) {
        if (t?.script?.trim()) {
          tasks.push({
            script: t.script,
            source: 'folder',
            sourceName: anc.isRoot ? '根目录脚本' : `目录: ${anc.name}`,
          });
        }
      }
    }
    return tasks;
  }

  private static appendAuthDerivedParams(
    auth: ApiDetail['request']['auth'] | undefined,
    srcType: 'auth' | 'folder' | 'global',
    srcId: string,
    prefix: string,
    isFromParent: boolean,
    headers: InheritedParamItem[],
    query: InheritedParamItem[]
  ): void {
    if (!auth || auth.type === 'none' || auth.type === 'inherit') return;
    if (auth.type === 'bearer' && auth.bearer?.token) {
      headers.push({
        key: 'Authorization',
        value: `Bearer ${auth.bearer.token}`,
        data_type: 'string',
        source: srcType,
        sourceId: srcId,
        sourceName: `${prefix} (Bearer Token)`,
        description: isFromParent ? `继承自${prefix} (Bearer)` : '由接口 Auth 配置自动生成鉴权头',
        is_checked: 1,
      });
    } else if (auth.type === 'basic' && auth.basic?.username) {
      headers.push({
        key: 'Authorization',
        value: `Basic (Base64 [${auth.basic.username}:***])`,
        data_type: 'string',
        source: srcType,
        sourceId: srcId,
        sourceName: `${prefix} (Basic Auth)`,
        description: isFromParent ? `继承自${prefix} (Basic)` : '由接口 Auth 用户名密码自动 Base64 编码注入',
        is_checked: 1,
      });
    } else if (auth.type === 'apikey' && auth.apikey?.key) {
      if (auth.apikey.in === 'header') {
        headers.push({
          key: auth.apikey.key,
          value: auth.apikey.value || '',
          data_type: 'string',
          source: srcType,
          sourceId: srcId,
          sourceName: `${prefix} (API Key Header)`,
          description: isFromParent ? `继承自${prefix} (API Key)` : '由接口 Auth ApiKey 自动注入请求头',
          is_checked: 1,
        });
      } else {
        query.push({
          key: auth.apikey.key,
          value: auth.apikey.value || '',
          data_type: 'string',
          source: srcType,
          sourceId: srcId,
          sourceName: `${prefix} (API Key Query)`,
          description: isFromParent ? `继承自${prefix} (API Key)` : '由接口 Auth ApiKey 自动追加 URL 参数',
          is_checked: 1,
        });
      }
    }
  }

  private static markOverriddenItems(
    inherited: InheritedParamItem[],
    explicitItems: KeyValueItem[] | undefined,
    caseInsensitive: boolean
  ): void {
    const keys = new Set(
      (explicitItems || [])
        .filter((i) => this.isParamChecked(i) && i?.key)
        .map((i) => (caseInsensitive ? i.key.trim().toLowerCase() : i.key.trim()))
    );
    for (const item of inherited) {
      const k = caseInsensitive ? item.key.trim().toLowerCase() : item.key.trim();
      if (keys.has(k)) {
        item.overridden = true;
      }
    }
  }

  /**
   * Computes all implicit and inherited parameters for a Folder from global params and strictly ancestor folders.
   */
  public static computeFolderImplicitParams(
    folderId: string,
    folderRequest: Partial<ApiDetail['request']> | undefined,
    treeItems: ApiTreeNode[] = [],
    folderDetailsCache: Record<string, any> = {},
    globalParams?: GlobalParams
  ): ImplicitParamsResult {
    const isRoot = folderId === '0';
    const parentId = isRoot ? '' : this.getEffectiveParentId({ target_id: folderId, parent_id: '0' }, treeItems);
    const ancestors = this.getTopDownAncestors(treeItems, parentId, !isRoot);

    const headers = this.collectInheritedParamGroup('header', ancestors, folderDetailsCache, globalParams);
    const query = this.collectInheritedParamGroup('query', ancestors, folderDetailsCache, globalParams);
    const body = this.collectInheritedParamGroup('body', ancestors, folderDetailsCache, globalParams);
    const cookie = this.collectInheritedParamGroup('cookie', ancestors, folderDetailsCache, globalParams);
    const inheritedAuth = this.resolveInheritedAuth(ancestors, folderDetailsCache, globalParams);

    const ownAuth = folderRequest?.auth;
    if (!ownAuth || ownAuth.type === 'inherit') {
      if (inheritedAuth) {
        this.appendAuthDerivedParams(
          inheritedAuth.auth,
          inheritedAuth.source,
          inheritedAuth.sourceId || inheritedAuth.source,
          inheritedAuth.sourceName,
          true,
          headers,
          query
        );
      }
    } else if (ownAuth.type !== 'none') {
      this.appendAuthDerivedParams(ownAuth, 'auth', 'auth', '目录认证', false, headers, query);
    }

    this.markOverriddenItems(headers, folderRequest?.header?.parameter, true);
    this.markOverriddenItems(query, folderRequest?.query?.parameter, false);
    this.markOverriddenItems(body, folderRequest?.body?.parameter, false);
    this.markOverriddenItems(cookie, folderRequest?.cookie?.parameter, false);

    this.markDisabledItems(headers, folderRequest?.disabled_inherited?.header, true);
    this.markDisabledItems(query, folderRequest?.disabled_inherited?.query, false);
    this.markDisabledItems(body, folderRequest?.disabled_inherited?.body, false);
    this.markDisabledItems(cookie, folderRequest?.disabled_inherited?.cookie, false);

    return {
      headers,
      query,
      body,
      cookie,
      inheritedAuth,
      inheritedPreTasks: this.collectInheritedTasks('pre_tasks', ancestors, folderDetailsCache, globalParams),
      inheritedPostTasks: this.collectInheritedTasks('post_tasks', ancestors, folderDetailsCache, globalParams),
    };
  }

  /**
   * Computes all implicit and inherited headers, query, body & cookie parameters for any interface type (HTTP, SSE, WebSocket)
   */
  public static computeImplicitParams(
    api: ApiDetail,
    treeItems: ApiTreeNode[] = [],
    folderDetailsCache: Record<string, any> = {},
    options: { isSse?: boolean; isWs?: boolean; globalParams?: GlobalParams } = {}
  ): ImplicitParamsResult {
    const effectiveParentId = this.getEffectiveParentId(api, treeItems);
    const ancestors = this.getTopDownAncestors(treeItems, effectiveParentId, true);

    const headers = this.collectInheritedParamGroup('header', ancestors, folderDetailsCache, options.globalParams);
    const query = this.collectInheritedParamGroup('query', ancestors, folderDetailsCache, options.globalParams);
    const body = this.collectInheritedParamGroup('body', ancestors, folderDetailsCache, options.globalParams);
    const cookie = this.collectInheritedParamGroup('cookie', ancestors, folderDetailsCache, options.globalParams);
    const inheritedAuth = this.resolveInheritedAuth(ancestors, folderDetailsCache, options.globalParams);

    // 2. Auth Authorization Parameters (resolving 'inherit' from ancestor folders -> globalParams.auth)
    const apiAuth = api.request?.auth;
    if (apiAuth?.type === 'inherit') {
      if (inheritedAuth) {
        this.appendAuthDerivedParams(
          inheritedAuth.auth,
          inheritedAuth.source,
          inheritedAuth.sourceId || inheritedAuth.source,
          inheritedAuth.sourceName,
          true,
          headers,
          query
        );
      }
    } else if (apiAuth && apiAuth.type !== 'none') {
      this.appendAuthDerivedParams(apiAuth, 'auth', 'auth', 'Auth', false, headers, query);
    }

    // 3. System Protocol Headers
    if (options.isSse) {
      headers.push({
        key: 'Accept',
        value: 'text/event-stream',
        data_type: 'string',
        source: 'system',
        sourceId: 'system',
        sourceName: 'SSE 协议标准',
        description: '流式事件流必须的协商请求头',
        is_checked: 1,
      });
      headers.push({
        key: 'Cache-Control',
        value: 'no-cache',
        data_type: 'string',
        source: 'system',
        sourceId: 'system',
        sourceName: '系统防缓存',
        description: '确保实时接收数据流',
        is_checked: 1,
      });
    } else if (!options.isWs) {
      // Standard HTTP
      headers.push({
        key: 'User-Agent',
        value: 'mypost/1.0 (Desktop; Offline)',
        data_type: 'string',
        source: 'system',
        sourceId: 'system',
        sourceName: '客户端身份标识',
        description: '系统预设客户端 User-Agent',
        is_checked: 1,
      });

      const bodyMode = api.request?.body?.mode;
      if (bodyMode === 'json' || (bodyMode === 'raw' && (!api.request?.body?.raw_type || api.request.body.raw_type === 'json'))) {
        headers.push({
          key: 'Content-Type',
          value: 'application/json',
          data_type: 'string',
          source: 'system',
          sourceId: 'system',
          sourceName: '请求体类型推导',
          description: '根据 Body Mode (JSON) 自动注入的内容格式头',
          is_checked: 1,
        });
      } else if (bodyMode === 'urlencoded') {
        headers.push({
          key: 'Content-Type',
          value: 'application/x-www-form-urlencoded',
          data_type: 'string',
          source: 'system',
          sourceId: 'system',
          sourceName: '表单类型推导',
          description: '根据 Body Mode (URL-Encoded) 自动注入的内容格式头',
          is_checked: 1,
        });
      }
    }

    // 4. Mark items overridden if defined in api's own explicit items
    this.markOverriddenItems(headers, api.request?.header?.parameter, true);
    this.markOverriddenItems(query, api.request?.query?.parameter, false);
    const bodyExplicitItems =
      api.request?.body?.mode === 'urlencoded' && Array.isArray(api.request?.body?.urlencoded) && api.request.body.urlencoded.length > 0
        ? api.request.body.urlencoded
        : api.request?.body?.parameter;
    this.markOverriddenItems(body, bodyExplicitItems, false);
    this.markOverriddenItems(cookie, api.request?.cookie?.parameter, false);

    // 5. Mark explicitly unchecked inherited items on this API
    this.markDisabledItems(headers, api.request?.disabled_inherited?.header, true);
    this.markDisabledItems(query, api.request?.disabled_inherited?.query, false);
    this.markDisabledItems(body, api.request?.disabled_inherited?.body, false);
    this.markDisabledItems(cookie, api.request?.disabled_inherited?.cookie, false);

    return {
      headers,
      query,
      body,
      cookie,
      inheritedAuth,
      inheritedPreTasks: this.collectInheritedTasks('pre_tasks', ancestors, folderDetailsCache, options.globalParams),
      inheritedPostTasks: this.collectInheritedTasks('post_tasks', ancestors, folderDetailsCache, options.globalParams),
    };
  }

  private static mergeKvLayer(
    inheritedItems: KeyValueItem[],
    explicitItems: KeyValueItem[],
    caseInsensitive: boolean
  ): KeyValueItem[] {
    const activeExplicitKeys = new Set(
      explicitItems
        .filter((item: any) => this.isParamChecked(item) && item?.key)
        .map((item: any) => (caseInsensitive ? item.key.trim().toLowerCase() : item.key.trim()))
    );
    const effectiveInherited = inheritedItems.filter((item) => {
      const k = caseInsensitive ? item.key.trim().toLowerCase() : item.key.trim();
      return !activeExplicitKeys.has(k);
    });
    return [...effectiveInherited, ...explicitItems];
  }

  private static collectRawGroupForMerge(
    kind: 'header' | 'query' | 'body' | 'cookie',
    ancestors: Array<{ id: string; name: string; isRoot: boolean }>,
    folderDetailsCache: Record<string, any>,
    globalParams?: GlobalParams,
    disabledTokens?: string[]
  ): KeyValueItem[] {
    const items: KeyValueItem[] = [];
    const caseInsensitive = kind === 'header';
    const disabledSet = new Set(disabledTokens || []);
    const isEnabledInherited = (source: 'global' | 'folder', sourceId: string, key: string) =>
      disabledSet.size === 0 || !disabledSet.has(this.getInheritedItemToken({ source, sourceId, key }, caseInsensitive));

    const rawGlobal =
      kind === 'header'
        ? globalParams?.header
        : kind === 'query'
        ? globalParams?.query
        : kind === 'body'
        ? globalParams?.body
        : globalParams?.cookie;
    if (Array.isArray(rawGlobal)) {
      items.push(
        ...rawGlobal.filter(
          (i: any) => this.isParamChecked(i) && i?.key && isEnabledInherited('global', 'global', i.key)
        )
      );
    }
    for (const anc of ancestors) {
      items.push(
        ...this.extractFolderGroupItems(folderDetailsCache[anc.id], kind).filter((i) =>
          isEnabledInherited('folder', anc.id, i.key)
        )
      );
    }
    return items;
  }

  /**
   * Returns true if the given API defines non-empty request body parameters/content.
   */
  public static hasBodyParams(api?: ApiDetail | null): boolean {
    const body = api?.request?.body;
    if (!body || !body.mode || body.mode === 'none') {
      return false;
    }

    const hasKvItems = (items?: KeyValueItem[]): boolean =>
      Array.isArray(items) &&
      items.some((item) =>
        Boolean(
          item &&
            (item.key?.trim() ||
              item.value?.trim() ||
              item.file_path?.trim() ||
              item.file_name?.trim())
        )
      );

    switch (body.mode) {
      case 'form-data':
        return hasKvItems(body.parameter) || hasKvItems((body as any).form_data);
      case 'urlencoded':
        return hasKvItems(body.urlencoded) || hasKvItems(body.parameter);
      case 'json':
        return Boolean((body.raw_json ?? body.raw ?? '').trim());
      case 'raw': {
        const rawType = body.raw_type || 'json';
        const rawContent =
          rawType === 'json'
            ? body.raw_json ?? body.raw ?? ''
            : rawType === 'xml'
            ? body.raw_xml ?? body.raw ?? ''
            : body.raw_text ?? body.raw ?? '';
        return Boolean(rawContent.trim());
      }
      case 'msgpack':
        return Boolean((body.msgpack_raw ?? body.raw ?? '').trim());
      case 'binary':
        return Boolean((body.binary_file || body.raw || '').trim());
      default:
        return false;
    }
  }

  /**
   * Merges all ancestor folder & global parameters into an ApiDetail copy.
   * Folder parameters are inherited in top-down order, and the api's own explicit
   * parameters override matching folder keys (case-insensitively for headers).
   */
  public static mergeApiWithFolderParams(
    api: ApiDetail,
    treeItems: ApiTreeNode[] = [],
    folderDetailsCache: Record<string, any> = {},
    globalParams?: GlobalParams
  ): ApiDetail {
    const effectiveParentId = this.getEffectiveParentId(api, treeItems);
    const ancestors = this.getTopDownAncestors(treeItems, effectiveParentId, true);

    const disabledInherited = api.request?.disabled_inherited;
    const mergedHeaders = this.mergeKvLayer(
      this.collectRawGroupForMerge('header', ancestors, folderDetailsCache, globalParams, disabledInherited?.header),
      api.request?.header?.parameter || [],
      true
    );
    const mergedQuery = this.mergeKvLayer(
      this.collectRawGroupForMerge('query', ancestors, folderDetailsCache, globalParams, disabledInherited?.query),
      api.request?.query?.parameter || [],
      false
    );
    const mergedCookies = this.mergeKvLayer(
      this.collectRawGroupForMerge('cookie', ancestors, folderDetailsCache, globalParams, disabledInherited?.cookie),
      api.request?.cookie?.parameter || [],
      false
    );

    // Body parameters (global + ancestor folders, only apply when body mode is form-data or urlencoded, per PRD §4.5)
    let mergedBody = api.request?.body;
    const bodyMode = api.request?.body?.mode;
    const inheritedBodyItems = this.collectRawGroupForMerge(
      'body',
      ancestors,
      folderDetailsCache,
      globalParams,
      disabledInherited?.body
    );
    if (inheritedBodyItems.length > 0 && (bodyMode === 'form-data' || bodyMode === 'urlencoded')) {
      const hasUrlencodedList =
        bodyMode === 'urlencoded' && Array.isArray(api.request?.body?.urlencoded) && api.request.body.urlencoded.length > 0;
      const apiBodyItems = hasUrlencodedList
        ? api.request.body.urlencoded!
        : (api.request?.body?.parameter || []);
      const combinedBodyItems = this.mergeKvLayer(inheritedBodyItems, apiBodyItems, false);
      mergedBody = {
        ...api.request.body,
        parameter: hasUrlencodedList ? (api.request?.body?.parameter || []) : combinedBodyItems,
        ...(hasUrlencodedList ? { urlencoded: combinedBodyItems } : {}),
      };
    }

    // Auth inheritance ('inherit' -> nearest ancestor folder -> root '0' -> globalParams.auth)
    let resolvedAuth = api.request?.auth;
    const authOrigin =
      resolvedAuth?.type === 'inherit'
        ? this.resolveInheritedAuth(ancestors, folderDetailsCache, globalParams)
        : null;
    if (resolvedAuth?.type === 'inherit' && authOrigin) {
      resolvedAuth = authOrigin.auth;
    }
    if (resolvedAuth && resolvedAuth.type !== 'none' && resolvedAuth.type !== 'inherit') {
      const authSrc = authOrigin ? authOrigin.source : 'auth';
      const authSrcId = authOrigin ? (authOrigin.sourceId || authOrigin.source) : 'auth';
      if (resolvedAuth.type === 'bearer' || resolvedAuth.type === 'basic') {
        const disabledHeaderSet = new Set(disabledInherited?.header || []);
        if (disabledHeaderSet.has(this.getInheritedItemToken({ source: authSrc, sourceId: authSrcId, key: 'Authorization' }, true))) {
          resolvedAuth = { type: 'none' };
        }
      } else if (resolvedAuth.type === 'apikey' && resolvedAuth.apikey?.key) {
        const isHeader = resolvedAuth.apikey.in === 'header';
        const disabledSet = new Set((isHeader ? disabledInherited?.header : disabledInherited?.query) || []);
        if (disabledSet.has(this.getInheritedItemToken({ source: authSrc, sourceId: authSrcId, key: resolvedAuth.apikey.key }, isHeader))) {
          resolvedAuth = { type: 'none' };
        }
      }
    }

    // Pre/post tasks from global params + ancestor folders (prepend before API's own tasks)
    const ancestorPreTasks = this.collectInheritedTasks('pre_tasks', ancestors, folderDetailsCache, globalParams).map(
      (t) => ({ type: 'script', script: t.script })
    );
    const ancestorPostTasks = this.collectInheritedTasks('post_tasks', ancestors, folderDetailsCache, globalParams).map(
      (t) => ({ type: 'script', script: t.script })
    );

    return {
      ...api,
      request: {
        ...api.request,
        header: {
          ...api.request?.header,
          parameter: mergedHeaders,
        },
        query: {
          ...api.request?.query,
          parameter: mergedQuery,
        },
        cookie: {
          ...api.request?.cookie,
          parameter: mergedCookies,
        },
        body: mergedBody,
        auth: resolvedAuth,
        pre_tasks: [...ancestorPreTasks, ...(api.request?.pre_tasks || [])],
        post_tasks: [...ancestorPostTasks, ...(api.request?.post_tasks || [])],
      },
    };
  }
}
