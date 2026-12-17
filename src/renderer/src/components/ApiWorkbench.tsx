import React, { useState, useEffect } from 'react';
import {
  Send,
  Save,
  Copy,
  Check,
  Sparkles,
  Code2,
  FileText,
  ChevronDown,
  Minimize2,
  BookmarkPlus,
  Share2,
  Variable,
  Plus,
  Trash2,
  Layers,
  FileCode,
  X,
  Folder,
} from 'lucide-react';
import { ApiDetail, ApiTreeNode, GlobalParams, HttpMethod, HttpProtocol, HttpResponseResult } from '../../../common/types';
import { InheritedParamItem, ParamUtils } from '../../../common/paramUtils';
import { UrlUtils } from '../../../common/urlUtils';
import { DataImporters } from '../../../common/importers';
import { KeyValueTable } from './KeyValueTable';
import { VisualFieldModal } from './VisualFieldModal';
import { JsonCodeEditor } from './JsonCodeEditor';
import { ResponseViewer } from './ResponseViewer';
import { Tooltip } from './Tooltip';
import { CodeDrawer } from './CodeDrawer';
import { DocPreview } from './DocPreview';
import { VariableInput, VariableItem } from './VariableInput';
import { useFeedback } from './FeedbackContext';
import { MoveToModal } from './MoveToModal';

interface ApiWorkbenchProps {
  api: ApiDetail;
  onChange: (updated: ApiDetail) => void;
  onSave: () => void | Promise<void>;
  onSaveAs?: () => void;
  onOpenShare?: () => void;
  isDirty?: boolean;
  onSend: (api: ApiDetail, requestId?: string) => Promise<HttpResponseResult>;
  cachedResponse?: HttpResponseResult | null;
  onResponseChange?: (res: HttpResponseResult | null, requestId?: string) => void;
  preUrl?: string;
  availableVars?: Record<string, VariableItem>;
  onExtractVariable?: (key: string, value: string) => void;
  treeItems?: ApiTreeNode[];
  folderDetails?: Record<string, any>;
  globalParams?: GlobalParams;
  onMoveApi?: (targetId: string, newParentId: string) => Promise<void> | void;
  reqHeightPercent?: number;
  onReqHeightPercentChange?: (percent: number) => void;
}


export const ApiWorkbench: React.FC<ApiWorkbenchProps> = ({
  api,
  onChange,
  onSave,
  onSaveAs,
  onOpenShare,
  isDirty = false,
  onSend,
  cachedResponse = null,
  onResponseChange,
  preUrl = '',
  availableVars = {},
  onExtractVariable,
  treeItems = [],
  folderDetails = {},
  globalParams,
  onMoveApi,
  reqHeightPercent: reqHeightPercentProp,
  onReqHeightPercentChange,
}) => {
  const { toast } = useFeedback();
  const [isMoveModalOpen, setIsMoveModalOpen] = useState(false);
  const [sendMenuOpen, setSendMenuOpen] = useState(false);
  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  const [activeReqTab, setActiveReqTab] = useState<
    'header' | 'query' | 'path' | 'body' | 'auth' | 'cookie' | 'pre' | 'tests'
  >(() => (ParamUtils.hasBodyParams(api) ? 'body' : 'header'));
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<HttpResponseResult | null>(cachedResponse || null);
  const reqSeqRef = React.useRef(0);
  const activeRequestIdRef = React.useRef<string | null>(null);
  const reqStartTimeRef = React.useRef<number>(0);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [isVarMenuOpen, setIsVarMenuOpen] = useState(false);
  const [isVisualModalOpen, setIsVisualModalOpen] = useState(false);

  // Compute all implicit / inherited parameters from global params, parent folders, Auth, and system defaults
  const {
    headers: inheritedHeaders,
    query: inheritedQuery,
    body: inheritedBody,
    cookie: inheritedCookies,
    inheritedAuth,
  } = React.useMemo(() => {
    return ParamUtils.computeImplicitParams(api, treeItems, folderDetails, { globalParams });
  }, [api, treeItems, folderDetails, globalParams]);

  // Current folder name lookup
  const currentFolderName = React.useMemo(() => {
    const treeNode = (treeItems || []).find((t) => t.target_id === api.target_id);
    const parentId = (treeNode && treeNode.parent_id !== undefined) ? treeNode.parent_id : (api.parent_id || '0');
    if (!parentId || parentId === '0') return '根目录';
    const parentNode = (treeItems || []).find((t) => t.target_id === parentId);
    return parentNode?.name || '指定目录';
  }, [api.target_id, api.parent_id, treeItems]);

  // Advanced feature drawer & modes
  const [isDocMode, setIsDocMode] = useState(false);
  const [isCodeDrawerOpen, setIsCodeDrawerOpen] = useState(false);

  // Vertical split resizer state
  const [internalReqHeightPercent, setInternalReqHeightPercent] = useState<number>(
    reqHeightPercentProp ?? 45
  );
  const reqHeightPercent = reqHeightPercentProp ?? internalReqHeightPercent;
  const updateReqHeightPercent = React.useCallback(
    (percent: number) => {
      setInternalReqHeightPercent(percent);
      onReqHeightPercentChange?.(percent);
    },
    [onReqHeightPercentChange]
  );
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const splitRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!splitRef.current) return;
      const rect = splitRef.current.getBoundingClientRect();
      const relativeY = e.clientY - rect.top;
      const totalH = rect.height;
      if (totalH > 0) {
        const percent = Math.round(Math.min(Math.max((relativeY / totalH) * 100, 15), 85) * 10) / 10;
        updateReqHeightPercent(percent);
      }
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'row-resize';

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('blur', handleMouseUp);
    return () => {
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('blur', handleMouseUp);
    };
  }, [isDragging, updateReqHeightPercent]);

  const cachedResponseRef = React.useRef(cachedResponse);
  cachedResponseRef.current = cachedResponse;
  const isMountedRef = React.useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const prevTargetIdRef = React.useRef(api.target_id);
  // When switching between APIs, restore cached response if present or reset
  useEffect(() => {
    reqSeqRef.current++;
    setResponse(cachedResponseRef.current || null);
    setLoading(false);
    if (prevTargetIdRef.current !== api.target_id) {
      prevTargetIdRef.current = api.target_id;
      setActiveReqTab(ParamUtils.hasBodyParams(api) ? 'body' : 'header');
    }
  }, [api.target_id]);

  // Sync response if cachedResponse updates externally (e.g., in-flight request completes after switching back)
  useEffect(() => {
    if (!loading) {
      setResponse(cachedResponse || null);
    }
  }, [cachedResponse, loading]);

  // Safe fallback normalization for request
  const req = {
    query: api.request?.query || { parameter: [] },
    path: api.request?.path || { parameter: [] },
    header: api.request?.header || { parameter: [] },
    cookie: api.request?.cookie || { parameter: [] },
    body: api.request?.body || { mode: 'form-data' },
    auth: api.request?.auth || { type: 'none' },
    pre_tasks: api.request?.pre_tasks || [],
    post_tasks: api.request?.post_tasks || [],
    disabled_inherited: api.request?.disabled_inherited,
  };

  const updateReq = (patch: Partial<ApiDetail['request']>) => {
    onChange({
      ...api,
      request: {
        ...req,
        ...patch,
      },
    });
  };

  const handleToggleInherited = (kind: 'header' | 'query' | 'body' | 'cookie', item: InheritedParamItem) => {
    updateReq({
      disabled_inherited: ParamUtils.toggleDisabledInherited(req.disabled_inherited, kind, item),
    });
  };


  // Synchronize path params on initial load/mount if URL has path variables or query string
  useEffect(() => {
    if (api?.url && api.url.includes('?')) {
      const { cleanUrl, queryParams } = UrlUtils.syncUrlToParams(api.url, req.query?.parameter || []);
      const extracted = UrlUtils.extractPathParams(cleanUrl, req.path?.parameter || []);
      onChange({
        ...api,
        url: cleanUrl,
        request: {
          ...(api.request || req),
          query: { parameter: queryParams },
          path: { parameter: extracted },
        },
      });
      return;
    }
    if (api?.url) {
      const currentParams = req.path?.parameter || [];
      const extracted = UrlUtils.extractPathParams(api.url, currentParams);
      const keysExtracted = extracted.map((p) => p.key).sort().join(',');
      const keysCurrent = currentParams.map((p) => p.key).sort().join(',');
      if (keysExtracted !== keysCurrent) {
        onChange({
          ...api,
          request: {
            ...(api.request || req),
            path: { parameter: extracted },
          },
        });
      }
    }
  }, [api?.target_id]);

  // URL input handler with automatic cURL command detection & URL -> Query & Path parameter sync
  const handleUrlChange = (newUrl: string) => {
    if (DataImporters.isCurl(newUrl)) {
      try {
        const parsedApi = DataImporters.curlToApiDetail(newUrl, api, preUrl);
        onChange(parsedApi);
        return;
      } catch (err: any) {
        console.error('Failed to parse curl from input:', err);
      }
    }

    const { cleanUrl, queryParams } = UrlUtils.syncUrlToParams(newUrl, req.query?.parameter || []);
    const pathParams = UrlUtils.extractPathParams(cleanUrl, req.path?.parameter || []);

    onChange({
      ...api,
      url: cleanUrl,
      request: {
        ...req,
        query: { parameter: queryParams },
        path: { parameter: pathParams },
      },
    });
  };

  const handleUrlPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pastedText = e.clipboardData.getData('text');
    if (DataImporters.isCurl(pastedText)) {
      e.preventDefault();
      try {
        const parsedApi = DataImporters.curlToApiDetail(pastedText, api, preUrl);
        onChange(parsedApi);
      } catch (err: any) {
        console.error('Failed to parse pasted curl:', err);
      }
    }
  };

  // Query parameter table update: URL bar does not display query parameters; do not sync query params into api.url
  const handleQueryParamsChange = (parameter: any[]) => {
    const cleanUrl = (api.url || '').split('?')[0];
    onChange({
      ...api,
      url: cleanUrl,
      request: {
        ...req,
        query: { parameter },
      },
    });
  };

  // Path parameter table update with automatic Params -> URL sync
  const handlePathParamsChange = (parameter: any[]) => {
    const newUrl = UrlUtils.syncPathParamsToUrl(api.url || '', parameter, req.path?.parameter || []);
    onChange({
      ...api,
      url: newUrl,
      request: {
        ...req,
        path: { parameter },
      },
    });
  };

  const handleSend = async () => {
    if (loading) return;
    reqSeqRef.current += 1;
    const thisReqId = reqSeqRef.current;
    const requestId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    activeRequestIdRef.current = requestId;
    reqStartTimeRef.current = performance.now();

    // Clear previous response immediately so only new request data is shown
    setResponse(null);
    onResponseChange?.(null, requestId);
    setLoading(true);
    try {
      const res = await onSend({ ...api, request: req }, requestId);
      if (reqSeqRef.current === thisReqId) {
        setResponse(res);
        onResponseChange?.(res, requestId);
      }
    } catch (err: any) {
      if (reqSeqRef.current === thisReqId) {
        const errorRes: HttpResponseResult = {
          statusCode: 0,
          statusText: 'Error',
          timeMs: Math.round(performance.now() - reqStartTimeRef.current),
          sizeBytes: 0,
          headers: {},
          cookies: [],
          data: null,
          rawText: '',
          error: err.message || '请求执行失败',
          logs: [`[${new Date().toLocaleTimeString()}] [ERROR] ${err.message || '请求执行失败'}`],
        };
        setResponse(errorRes);
        onResponseChange?.(errorRes, requestId);
      }
    } finally {
      if (reqSeqRef.current === thisReqId) {
        setLoading(false);
        activeRequestIdRef.current = null;
      }
    }
  };

  const handleCancel = async () => {
    if (!loading) return;
    const reqId = activeRequestIdRef.current;
    reqSeqRef.current += 1;
    setLoading(false);
    activeRequestIdRef.current = null;
    const durationMs = Math.round(performance.now() - reqStartTimeRef.current);
    const cancelRes: HttpResponseResult = {
      statusCode: 0,
      statusText: 'Canceled',
      timeMs: durationMs,
      sizeBytes: 0,
      headers: {},
      cookies: [],
      data: null,
      rawText: '',
      error: '请求已被手动取消',
      logs: [
        ...(response?.logs || []),
        `[${new Date().toLocaleTimeString()}] [CANCEL] 用户手动取消了本次请求 (等待耗时: ${durationMs}ms)`,
      ],
    };
    setResponse(cancelRes);
    onResponseChange?.(cancelRes, reqId || undefined);
    if (reqId && window.mypostAPI?.cancelRequest) {
      try {
        await window.mypostAPI.cancelRequest(reqId);
      } catch (err) {
        console.error('Failed to cancel request:', err);
      }
    }
  };

  const handleCopyCurl = () => {
    const method = api.method || 'GET';
    let curl = `curl -X ${method} "${api.url}"`;
    if (req.header?.parameter) {
      for (const h of req.header.parameter) {
        if (h.is_checked === 1 && h.key) {
          curl += ` \\\n  -H "${h.key}: ${h.value}"`;
        }
      }
    }
    if (['POST', 'PUT', 'PATCH'].includes(method) && req.body?.raw) {
      curl += ` \\\n  -d '${req.body.raw.replace(/'/g, "'\\''")}'`;
    }
    navigator.clipboard.writeText(curl);
    setCopiedCurl(true);
    setTimeout(() => setCopiedCurl(false), 2000);
    toast.success('已复制 cURL 命令行');
  };

  const formatJsonBody = () => {
    try {
      const parsed = JSON.parse(req.body?.raw || '{}');
      const pretty = JSON.stringify(parsed, null, 2);
      updateReq({
        body: {
          ...req.body,
          raw: pretty,
        },
      });
      toast.info('JSON 已格式化');
    } catch {
      toast.error('JSON 语法错误，无法格式化');
    }
  };

  const handleBodyModeChange = (mode: 'none' | 'form-data' | 'urlencoded' | 'binary' | 'msgpack' | 'raw') => {
    let targetRaw = req.body?.raw;
    if (mode === 'raw') {
      const sub = req.body?.raw_type || 'json';
      if (sub === 'json') {
        targetRaw = req.body?.raw_json ?? req.body?.raw ?? '{\n  \n}';
      } else if (sub === 'xml') {
        targetRaw = req.body?.raw_xml ?? '';
      } else {
        targetRaw = req.body?.raw_text ?? '';
      }
    } else if (mode === 'msgpack') {
      targetRaw = req.body?.msgpack_raw ?? (req.body?.mode === 'msgpack' ? req.body?.raw : '') ?? '{\n  \n}';
    } else if (mode === 'binary') {
      targetRaw = req.body?.binary_file ?? (req.body?.mode === 'binary' ? req.body?.raw : '') ?? '';
    }

    updateReq({
      body: {
        ...req.body,
        mode: mode as any,
        raw: targetRaw,
        raw_type: req.body?.raw_type || 'json',
      },
    });
  };

  const handleRawTypeChange = (newRawType: 'json' | 'xml' | 'text') => {
    const currentSub = req.body?.raw_type || 'json';
    const currentRaw = req.body?.raw || '';
    const updatedSlots: Record<string, string> = {};
    if (currentSub === 'json') updatedSlots.raw_json = currentRaw;
    else if (currentSub === 'xml') updatedSlots.raw_xml = currentRaw;
    else if (currentSub === 'text') updatedSlots.raw_text = currentRaw;

    let nextRaw = '';
    if (newRawType === 'json') {
      nextRaw = req.body?.raw_json ?? (currentSub === 'json' ? currentRaw : '{\n  \n}');
    } else if (newRawType === 'xml') {
      nextRaw = req.body?.raw_xml ?? (currentSub === 'xml' ? currentRaw : '');
    } else {
      nextRaw = req.body?.raw_text ?? (currentSub === 'text' ? currentRaw : '');
    }

    updateReq({
      body: {
        ...req.body,
        ...updatedSlots,
        mode: 'raw',
        raw_type: newRawType,
        raw: nextRaw,
      },
    });
  };

  const insertVarIntoBody = (varKey: string) => {
    const placeholder = `{{${varKey}}}`;
    const cur = req.body?.raw || '';
    const updated = cur + (cur ? ' ' : '') + placeholder;
    const isXml = req.body?.raw_type === 'xml';
    const isJson = req.body?.raw_type === 'json' || !req.body?.raw_type;
    const isMsgpack = req.body?.mode === 'msgpack';

    updateReq({
      body: {
        ...req.body,
        raw: updated,
        ...(isMsgpack
          ? { msgpack_raw: updated }
          : isJson
          ? { raw_json: updated }
          : isXml
          ? { raw_xml: updated }
          : { raw_text: updated }),
      },
    });
    setIsVarMenuOpen(false);
    toast.success(`已插入占位符 ${placeholder}`);
  };

  const insertPreScriptSnippet = (snippet: string) => {
    const old = req.pre_tasks?.[0]?.script || '';
    const newScript = old ? `${old}\n${snippet}` : snippet;
    updateReq({
      pre_tasks: [{ type: 'script', script: newScript }],
    });
  };

  const insertTestSnippet = (snippet: string) => {
    const old = req.post_tasks?.[0]?.script || '';
    const newScript = old ? `${old}\n${snippet}` : snippet;
    updateReq({
      post_tasks: [{ type: 'script', script: newScript }],
    });
  };



  const methodColors: Record<HttpMethod, string> = {
    GET: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
    POST: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
    PUT: 'text-blue-400 bg-blue-500/10 border-blue-500/30',
    DELETE: 'text-rose-400 bg-rose-500/10 border-rose-500/30',
    PATCH: 'text-purple-400 bg-purple-500/10 border-purple-500/30',
    HEAD: 'text-teal-400 bg-teal-500/10 border-teal-500/30',
    OPTIONS: 'text-gray-400 bg-gray-500/10 border-gray-500/30',
  };

  if (isDocMode) {
    return (
      <DocPreview
        api={api}
        onBackToDebug={() => setIsDocMode(false)}
      />
    );
  }

  return (
    <div className="app-page-shell bg-canvas relative">
      {/* Top Bar: Name, Status Badge, Action Buttons */}
      <div className="app-page-header border-b border-line bg-subtle">
        <div className="flex items-center gap-2.5 flex-1 min-w-[180px]">
          <input
            type="text"
            value={api.name || ''}
            onChange={(e) => onChange({ ...api, name: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                (e.target as HTMLInputElement).blur();
                onSave();
              }
            }}
            placeholder="接口名称"
            className="bg-transparent border-none text-sm font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-accent px-2 py-0.5 rounded flex-1 min-w-[100px]"
          />
          {onMoveApi && (
            <button
              type="button"
              onClick={() => setIsMoveModalOpen(true)}
              className="flex items-center gap-1.5 px-2 py-1 rounded-md text-xs bg-canvas/60 hover:bg-hover border border-line text-gray-400 hover:text-foreground transition group shrink-0"
              title="当前所属目录 (点击更换目录)"
            >
              <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="max-w-[clamp(80px,14vw,180px)] truncate">{currentFolderName}</span>
              <ChevronDown className="w-3 h-3 text-gray-500 group-hover:text-foreground shrink-0" />
            </button>
          )}
        </div>

        {/* Right side: Save As, Share, Doc Preview, and Code Drawer buttons */}
        <div className="flex items-center gap-1.5 text-xs shrink-0">
          {onSaveAs && (
            <Tooltip content="另存为 (复制为新接口)" delayMs={400}>
              <button
                type="button"
                onClick={onSaveAs}
                className="p-1.5 hover:bg-hover rounded-lg border border-line text-gray-400 hover:text-foreground transition flex items-center justify-center"
                aria-label="另存为"
              >
                <BookmarkPlus className="w-4 h-4" />
              </button>
            </Tooltip>
          )}

          {onOpenShare && (
            <Tooltip content="生成局域网免登录在线分享文档" delayMs={400}>
              <button
                type="button"
                onClick={onOpenShare}
                className="p-1.5 hover:bg-hover rounded-lg border border-line text-gray-400 hover:text-foreground transition flex items-center justify-center"
                aria-label="分享接口"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </Tooltip>
          )}

          <Tooltip content="文档预览与 Markdown 导出" delayMs={400}>
            <button
              type="button"
              onClick={() => setIsDocMode(true)}
              className="p-1.5 hover:bg-hover rounded-lg border border-line text-gray-400 hover:text-foreground transition flex items-center justify-center"
              aria-label="文档预览"
            >
              <FileText className="w-4 h-4" />
            </button>
          </Tooltip>

          <Tooltip
            content={isCodeDrawerOpen ? '收起代码侧边栏' : '生成客户端代码 (右侧抽屉)'}
            delayMs={400}
          >
            <button
              type="button"
              onClick={() => setIsCodeDrawerOpen(!isCodeDrawerOpen)}
              className={`p-1.5 rounded-lg border transition flex items-center justify-center ${
                isCodeDrawerOpen
                  ? 'bg-accent/20 text-accent border-accent/40 shadow-sm'
                  : 'bg-subtle hover:bg-hover border-line text-accent hover:text-accent-hover'
              }`}
              aria-label="生成客户端代码"
            >
              <Code2 className="w-4 h-4" />
            </button>
          </Tooltip>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        {/* Main Workbench Body */}
        <div className="flex-1 flex flex-col overflow-hidden min-w-0">

      {/* URL & Send Bar (40px height) */}
      <div className="px-3 py-2 bg-surface border-b border-line flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0 shrink-0">
        {/* Method + URL + HTTP Protocol composite control */}
        <div className="flex-1 flex items-center bg-canvas border border-line focus-within:border-accent rounded h-10 transition min-w-[220px]">
          <select
            value={api.method || 'GET'}
            onChange={(e) => onChange({ ...api, method: e.target.value as HttpMethod })}
            className={`h-full w-[86px] px-2 font-bold font-mono text-xs border-r border-line appearance-none text-center bg-transparent focus:outline-none cursor-pointer shrink-0 select-none ${
              methodColors[api.method] ? methodColors[api.method].split(' ')[0] : 'text-foreground'
            }`}
            title="切换请求方法"
          >
            {(['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'] as const).map((m) => (
              <option
                key={m}
                value={m}
                className="bg-surface text-foreground font-mono font-bold text-xs py-1"
              >
                {m}
              </option>
            ))}
          </select>

          <div className="flex-1 flex items-center px-3 min-w-0">
            {preUrl && (
              <span
                className="text-gray-500 text-xs font-mono select-none mr-1.5 max-w-[40%] truncate shrink-0"
                title={preUrl}
              >
                {preUrl}
              </span>
            )}
            <VariableInput
              value={api.url || ''}
              onChange={handleUrlChange}
              onPaste={handleUrlPaste}
              availableVars={availableVars}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="请输入URL或粘贴cURL文本"
              className="w-full bg-transparent border-none text-xs text-foreground placeholder-gray-500 font-mono focus:outline-none"
            />
          </div>

          {/* HTTP Protocol Version Selector (http/1.1 | http/2) */}
          <div className="relative h-full flex items-center border-l border-line shrink-0">
            <select
              value={api.protocol === 'http/2' ? 'http/2' : 'http/1.1'}
              onChange={(e) =>
                onChange({ ...api, protocol: e.target.value as HttpProtocol })
              }
              className="h-full pl-2.5 pr-6 bg-transparent text-xs font-mono text-gray-400 hover:text-foreground appearance-none cursor-pointer focus:outline-none"
              title="切换 HTTP 协议版本 (HTTP/1.1 或 HTTP/2)"
            >
              <option value="http/1.1" className="bg-surface text-foreground">http/1.1</option>
              <option value="http/2" className="bg-surface text-foreground">http/2</option>
            </select>
            <ChevronDown className="w-3 h-3 text-gray-400 absolute right-1.5 pointer-events-none" />
          </div>
        </div>

        {/* Send Split Button (发送 / 取消 + 发送并保存) */}
        <div className="relative flex items-center shrink-0">
          <button
            type="button"
            onClick={loading ? handleCancel : handleSend}
            className={`h-10 w-[70px] rounded-l font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer ${
              loading
                ? 'bg-rose-500 hover:bg-rose-600 text-white'
                : 'bg-accent hover:bg-accent-hover text-white shadow-xs'
            }`}
            title={loading ? '取消当前请求' : '发送请求 (Ctrl+Enter)'}
          >
            {loading ? (
              <span>取消</span>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                <span>发送</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setSendMenuOpen((p) => !p);
              setSaveMenuOpen(false);
            }}
            className="h-10 w-[26px] rounded-r bg-accent hover:bg-accent-hover text-white border-l border-white/20 flex items-center justify-center cursor-pointer transition"
            title="更多发送选项"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
          {sendMenuOpen && (
            <div className="absolute right-0 top-full mt-1 w-36 bg-surface border border-line rounded-lg shadow-2xl py-1 z-40 text-xs">
              <button
                type="button"
                onClick={() => {
                  setSendMenuOpen(false);
                  handleSend();
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-hover text-foreground"
              >
                仅发送请求
              </button>
              <button
                type="button"
                onClick={async () => {
                  setSendMenuOpen(false);
                  await handleSend();
                  if (isMountedRef.current) {
                    await onSave();
                  }
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-hover text-foreground"
              >
                发送并保存
              </button>
            </div>
          )}
        </div>

        {/* Save Split Button (保存 + 另存为) */}
        <div className="relative flex items-center shrink-0">
          <button
            type="button"
            onClick={onSave}
            className={`h-10 px-3.5 rounded-l border bg-canvas hover:bg-hover font-bold text-xs flex items-center gap-1.5 transition select-none cursor-pointer ${
              isDirty ? 'border-accent text-accent' : 'border-line text-foreground'
            }`}
            title="保存接口修改 (Ctrl+S)"
            aria-label="保存修改"
          >
            <Save className="w-3.5 h-3.5" />
            <span>保存</span>
            {isDirty && (
              <span className="w-1.5 h-1.5 rounded-full bg-rose-400 ml-0.5" title="有未保存修改" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setSaveMenuOpen((p) => !p);
              setSendMenuOpen(false);
            }}
            className={`h-10 w-[24px] rounded-r border border-l-0 bg-canvas hover:bg-hover flex items-center justify-center cursor-pointer transition ${
              isDirty ? 'border-accent text-accent' : 'border-line text-gray-400'
            }`}
            title="更多保存选项"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
          {saveMenuOpen && (
            <div className="absolute right-0 top-full mt-1 w-32 bg-surface border border-line rounded-lg shadow-2xl py-1 z-40 text-xs">
              <button
                type="button"
                onClick={() => {
                  setSaveMenuOpen(false);
                  onSave();
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-hover text-foreground"
              >
                保存 (Ctrl+S)
              </button>
              {onSaveAs && (
                <button
                  type="button"
                  onClick={() => {
                    setSaveMenuOpen(false);
                    onSaveAs();
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-hover text-foreground"
                >
                  另存为...
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Resizable Request & Response Split Workspace */}
      <div
        ref={splitRef}
        className={`flex-1 flex flex-col overflow-hidden min-h-0 relative ${
          isDragging ? 'select-none' : ''
        }`}
      >
        {/* Upper Area: Request Configuration (Vertically Resizable) */}
        <div
          style={{ height: `${reqHeightPercent}%` }}
          className="flex flex-col border-b border-line bg-surface overflow-hidden min-h-[90px]"
        >
        {/* Request Tabs: Header, Query, Path, Body, 认证, Cookie, 预执行操作, 后执行操作 */}
        <div className="h-9 px-3 bg-subtle border-b border-line flex items-center gap-1 text-xs select-none overflow-x-auto">
          <button
            onClick={() => setActiveReqTab('header')}
            className={`px-3 py-1 rounded-md transition font-medium ${
              activeReqTab === 'header'
                ? 'bg-accent/20 text-accent'
                : 'text-gray-400 hover:text-foreground'
            }`}
          >
            Header
            {(req.header?.parameter || []).filter((h) => h.is_checked === 1 && h.key).length > 0 && (
              <span className="ml-1 px-1 rounded-full text-[10px] bg-subtle text-accent">
                {(req.header?.parameter || []).filter((h) => h.is_checked === 1 && h.key).length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveReqTab('query')}
            className={`px-3 py-1 rounded-md transition font-medium ${
              activeReqTab === 'query'
                ? 'bg-accent/20 text-accent'
                : 'text-gray-400 hover:text-foreground'
            }`}
          >
            Query
            {(req.query?.parameter || []).filter((p) => p.is_checked === 1 && p.key).length > 0 && (
              <span className="ml-1 px-1 rounded-full text-[10px] bg-subtle text-accent">
                {(req.query?.parameter || []).filter((p) => p.is_checked === 1 && p.key).length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveReqTab('path')}
            className={`px-3 py-1 rounded-md transition font-medium ${
              activeReqTab === 'path'
                ? 'bg-accent/20 text-accent'
                : 'text-gray-400 hover:text-foreground'
            }`}
          >
            Path
            {(req.path?.parameter || []).filter((p) => p.is_checked === 1 && p.key).length > 0 && (
              <span className="ml-1 px-1 rounded-full text-[10px] bg-subtle text-accent">
                {(req.path?.parameter || []).filter((p) => p.is_checked === 1 && p.key).length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveReqTab('body')}
            className={`px-3 py-1 rounded-md transition font-medium ${
              activeReqTab === 'body'
                ? 'bg-accent/20 text-accent'
                : 'text-gray-400 hover:text-foreground'
            }`}
          >
            Body
            {req.body?.mode && req.body.mode !== 'none' && (
              <span className="ml-1 px-1.5 py-0.2 rounded-full text-[9px] bg-subtle text-gray-300">
                {req.body.mode}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveReqTab('auth')}
            className={`px-3 py-1 rounded-md transition font-medium ${
              activeReqTab === 'auth'
                ? 'bg-accent/20 text-accent'
                : 'text-gray-400 hover:text-foreground'
            }`}
          >
            认证
            {req.auth?.type && req.auth.type !== 'none' && (
              <span className="ml-1 w-1.5 h-1.5 rounded-full bg-accent inline-block"></span>
            )}
          </button>

          <button
            onClick={() => setActiveReqTab('cookie')}
            className={`px-3 py-1 rounded-md transition font-medium ${
              activeReqTab === 'cookie'
                ? 'bg-accent/20 text-accent'
                : 'text-gray-400 hover:text-foreground'
            }`}
          >
            Cookie
            {(req.cookie?.parameter || []).filter((c) => c.is_checked === 1 && c.key).length > 0 && (
              <span className="ml-1 px-1 rounded-full text-[10px] bg-subtle text-accent">
                {(req.cookie?.parameter || []).filter((c) => c.is_checked === 1 && c.key).length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveReqTab('pre')}
            className={`px-3 py-1 rounded-md transition font-medium ${
              activeReqTab === 'pre'
                ? 'bg-accent/20 text-accent'
                : 'text-gray-400 hover:text-foreground'
            }`}
          >
            预执行操作
          </button>

          <button
            onClick={() => setActiveReqTab('tests')}
            className={`px-3 py-1 rounded-md transition font-medium ${
              activeReqTab === 'tests'
                ? 'bg-accent/20 text-accent'
                : 'text-gray-400 hover:text-foreground'
            }`}
          >
            后执行操作
          </button>
        </div>

        {/* Tab Panels */}
        <div className="flex-1 p-3 overflow-y-auto">
          {activeReqTab === 'header' && (
            <KeyValueTable
              items={req.header?.parameter || []}
              onChange={(parameter) =>
                updateReq({
                  header: {
                    ...req.header,
                    parameter,
                  },
                })
              }
              inheritedItems={inheritedHeaders}
              inheritedTitle="公共参数 (Header)"
              onToggleInherited={(item) => handleToggleInherited('header', item)}
              availableVars={availableVars}
              allowFile={false}
              showType={true}
              showContentType={false}
              showRequired={true}
              http2Warning={api.protocol === 'http/2'}
              keyPlaceholder="参数名 (Header Key)"
              valuePlaceholder="参数值"
            />
          )}

          {activeReqTab === 'query' && (
            <KeyValueTable
              items={req.query?.parameter || []}
              onChange={handleQueryParamsChange}
              inheritedItems={inheritedQuery}
              inheritedTitle="公共参数 (Query)"
              onToggleInherited={(item) => handleToggleInherited('query', item)}
              availableVars={availableVars}
              allowFile={false}
              showType={true}
              showContentType={false}
              showRequired={true}
              keyPlaceholder="参数名"
              valuePlaceholder="参数值"
              toolbarExtra={
                <label className="flex items-center gap-1.5 text-[11px] text-gray-400 cursor-pointer ml-2 select-none">
                  <input
                    type="checkbox"
                    checked={req.query?.query_add_equal !== 0}
                    onChange={(e) =>
                      updateReq({
                        query: {
                          ...req.query,
                          query_add_equal: e.target.checked ? 1 : 0,
                        },
                      })
                    }
                    className="accent-accent"
                  />
                  <span>空值时自动添加 =</span>
                </label>
              }
            />
          )}

          {activeReqTab === 'path' && (
            <KeyValueTable
              items={req.path?.parameter || []}
              onChange={handlePathParamsChange}
              availableVars={availableVars}
              allowFile={false}
              showType={false}
              showContentType={false}
              showRequired={false}
              keyPlaceholder="参数名 (:id 或 {id})"
              valuePlaceholder="参数值"
              toolbarExtra={
                <span className="text-[11px] text-gray-500 ml-2">
                  从 URL 路径 :param / &#123;param&#125; 自动提取，发送时自动 URL 编码
                </span>
              }
            />
          )}

          {activeReqTab === 'body' && (
            <div className="h-full flex flex-col space-y-2 min-w-0">
              {/* Body Mode Selector: none, form-data, urlencoded, binary, msgpack, raw */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-300">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0">
                  {(['none', 'form-data', 'urlencoded', 'binary', 'msgpack', 'raw'] as const).map(
                    (mode) => {
                      const isSelected =
                        req.body?.mode === mode || (mode === 'raw' && req.body?.mode === 'json');
                      return (
                        <div key={mode} className="flex items-center gap-1.5">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="radio"
                              name="body_mode"
                              checked={isSelected}
                              onChange={() => handleBodyModeChange(mode)}
                              className="accent-accent"
                            />
                            <span
                              className={
                                isSelected ? 'text-accent font-medium' : 'text-gray-400'
                              }
                            >
                              {mode}
                            </span>
                          </label>

                          {/* When raw is selected, show sub-type dropdown: JSON / XML / Text(txt) */}
                          {mode === 'raw' && isSelected && (
                            <div className="flex items-center gap-2 ml-0.5">
                              <div className="relative shrink-0 flex items-center">
                                <select
                                  value={req.body?.raw_type || (req.body?.mode === 'json' ? 'json' : 'json')}
                                  onChange={(e) => handleRawTypeChange(e.target.value as 'json' | 'xml' | 'text')}
                                  className="appearance-none bg-subtle hover:bg-hover border border-accent/40 text-accent font-mono text-[11px] font-semibold pl-2 pr-5 py-0.5 rounded cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent transition"
                                  title="选择 Raw 编辑类型 (JSON / XML / Text)"
                                >
                                  <option value="json" className="bg-subtle text-gray-200">
                                    JSON
                                  </option>
                                  <option value="xml" className="bg-subtle text-gray-200">
                                    XML
                                  </option>
                                  <option value="text" className="bg-subtle text-gray-200">
                                    Text (txt)
                                  </option>
                                </select>
                                <ChevronDown className="w-2.5 h-2.5 text-accent opacity-70 absolute right-1.5 pointer-events-none" />
                              </div>

                              {/* Visual Field Editor Modal Trigger for JSON and XML */}
                              {((req.body?.raw_type || (req.body?.mode === 'json' ? 'json' : 'json')) === 'json' ||
                                req.body?.raw_type === 'xml') && (
                                <button
                                  type="button"
                                  onClick={() => setIsVisualModalOpen(true)}
                                  className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-subtle hover:bg-hover border border-accent/40 hover:border-accent text-amber-400 hover:text-amber-300 transition text-[11px] font-medium shadow-sm ml-1"
                                  title="弹窗打开可视化字段编辑"
                                >
                                  <Layers className="w-3.5 h-3.5 text-accent" />
                                  <span>可视化编辑</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    }
                  )}
                </div>

                {(req.body?.mode === 'json' || req.body?.mode === 'raw' || req.body?.mode === 'msgpack') && (
                  <div className="flex items-center gap-2">
                    {/* Insert Variable helper */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setIsVarMenuOpen(!isVarMenuOpen)}
                        className="flex items-center gap-1 px-2 py-0.5 rounded bg-subtle hover:bg-hover text-[11px] text-amber-300 border border-amber-500/20"
                      >
                        <Variable className="w-3 h-3 text-accent" />
                        <span>+ 插入变量 (&#123;&#123;&#125;&#125;)</span>
                      </button>
                      {isVarMenuOpen && (
                        <div className="absolute right-0 top-7 z-30 bg-surface border border-line rounded-xl shadow-2xl py-1 w-52 max-h-48 overflow-y-auto">
                          {Object.keys(availableVars).length === 0 ? (
                            <div className="px-3 py-2 text-[11px] text-gray-500 italic">当前环境暂无配置变量</div>
                          ) : (
                            Object.entries(availableVars).map(([key, item]) => (
                              <button
                                key={key}
                                type="button"
                                onClick={() => insertVarIntoBody(key)}
                                className="w-full text-left px-3 py-1.5 hover:bg-hover text-xs flex items-center justify-between transition"
                              >
                                <span className="font-mono text-amber-300 font-bold">&#123;&#123;{key}&#125;&#125;</span>
                                <span className="text-[10px] text-gray-400 truncate max-w-[80px]">{item.value}</span>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>

                    {/* JSON & XML formatting is handled directly by JsonCodeEditor */}
                  </div>
                )}
              </div>

              {/* Protocol notice for GET/HEAD with non-none Body */}
              {(['GET', 'HEAD'].includes(api.method) && req.body?.mode && req.body.mode !== 'none') && (
                <div className="px-3 py-1.5 rounded bg-amber-500/10 border border-amber-500/25 text-amber-400 text-[11px]">
                  HTTP 规范提示：{api.method} 请求通常不包含请求体 (Body)，部分网关或 HTTP/2 服务器可能拒绝或忽略该载荷。
                </div>
              )}

              {/* Body Content Editor */}
              {req.body?.mode === 'none' && (
                <div className="flex-1 flex flex-col items-center justify-center text-gray-500 text-xs gap-2">
                  <Layers className="w-8 h-8 opacity-35 stroke-1" />
                  <span>当前请求未包含 Body</span>
                </div>
              )}

              {(req.body?.mode === 'json' || req.body?.mode === 'raw') && (() => {
                const rawType: 'json' | 'xml' | 'text' =
                  req.body?.raw_type ||
                  (!req.body?.raw_type && (req.body?.mode === 'json' || req.body?.mode === 'raw') ? 'json' : 'text');
                const bodyValue =
                  rawType === 'json'
                    ? (req.body?.raw_json ?? req.body?.raw ?? '')
                    : rawType === 'xml'
                    ? (req.body?.raw_xml ?? req.body?.raw ?? '')
                    : (req.body?.raw_text ?? req.body?.raw ?? '');
                const placeholderText =
                  rawType === 'json'
                    ? '{\n  "key": "value"\n}'
                    : rawType === 'xml'
                    ? '<?xml version="1.0" encoding="UTF-8"?>\n<root>\n  <key>value</key>\n</root>'
                    : '输入纯文本内容 (Text / txt)...';

                return (
                  <div className="flex-1 min-h-0 min-w-0 flex flex-col">
                    <JsonCodeEditor
                      format={rawType}
                      autoFormat={rawType === 'json' || rawType === 'xml'}
                      value={bodyValue}
                      onChange={(newVal) =>
                        updateReq({
                          body: {
                            ...req.body,
                            mode: 'raw',
                            raw_type: rawType,
                            raw: newVal,
                            ...(rawType === 'json'
                              ? { raw_json: newVal }
                              : rawType === 'xml'
                              ? { raw_xml: newVal }
                              : { raw_text: newVal }),
                          },
                        })
                      }
                      placeholder={placeholderText}
                      className="h-full"
                    />
                  </div>
                );
              })()}

              {req.body?.mode === 'form-data' && (
                <KeyValueTable
                  items={req.body.parameter || []}
                  onChange={(parameter) =>
                    updateReq({
                      body: {
                        ...req.body,
                        parameter,
                      },
                    })
                  }
                  inheritedItems={inheritedBody}
                  inheritedTitle="公共参数 (Body)"
                  onToggleInherited={(item) => handleToggleInherited('body', item)}
                  availableVars={availableVars}
                  allowFile={true}
                  isFormData={true}
                  showContentType={true}
                  showType={true}
                  showRequired={true}
                  keyPlaceholder="参数名"
                  valuePlaceholder="参数值"
                />
              )}

              {req.body?.mode === 'urlencoded' && (
                <KeyValueTable
                  items={req.body.urlencoded || []}
                  onChange={(urlencoded) =>
                    updateReq({
                      body: {
                        ...req.body,
                        urlencoded,
                      },
                    })
                  }
                  inheritedItems={inheritedBody}
                  inheritedTitle="公共参数 (Body)"
                  onToggleInherited={(item) => handleToggleInherited('body', item)}
                  availableVars={availableVars}
                  allowFile={false}
                  showContentType={false}
                  showType={true}
                  showRequired={true}
                  keyPlaceholder="参数名"
                  valuePlaceholder="参数值"
                />
              )}

              {req.body?.mode === 'binary' && (
                <div className="flex-1 flex flex-col items-center justify-center p-6 border border-dashed border-line rounded-lg bg-surface space-y-3">
                  <FileCode className="w-10 h-10 text-amber-400 stroke-1" />
                  <div className="text-gray-300 font-medium text-xs">
                    选择要作为 Binary 载荷发送的本地二进制文件
                  </div>
                  {(req.body.binary_file || (req.body.mode === 'binary' ? req.body.raw : '')) ? (
                    <div className="flex items-center gap-2 p-2 rounded bg-subtle border border-line text-xs font-mono">
                      <span className="text-gray-200">{req.body.binary_file || req.body.raw}</span>
                      <button
                        type="button"
                        onClick={() => updateReq({ body: { ...req.body, binary_file: '', raw: '' } })}
                        className="text-gray-400 hover:text-rose-400"
                        title="清除文件"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        if (window.mypostAPI?.openFileDialog) {
                          const res = await window.mypostAPI.openFileDialog();
                          if (res && res.filePath) {
                            updateReq({
                              body: {
                                ...req.body,
                                binary_file: res.filePath,
                                raw: res.filePath,
                              },
                            });
                          }
                        }
                      }}
                      className="px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white font-medium text-xs shadow-md transition"
                    >
                      选择本地文件
                    </button>
                  )}
                </div>
              )}

              {req.body?.mode === 'msgpack' && (
                <div className="flex-1 min-h-0 flex flex-col space-y-2">
                  <div className="text-[11px] text-gray-400 flex items-center justify-between px-1 shrink-0">
                    <span className="flex items-center gap-1.5">
                      <Sparkles className="w-3 h-3 text-amber-400" />
                      <span>编写 JSON 结构，发送请求时自动进行 MessagePack 二进制序列化</span>
                    </span>
                    <span className="font-mono text-gray-500 text-[10px]">Content-Type: application/msgpack</span>
                  </div>
                  <div className="flex-1 min-h-0 min-w-0 flex flex-col">
                    <JsonCodeEditor
                      format="json"
                      autoFormat={true}
                      value={req.body?.msgpack_raw ?? (req.body?.mode === 'msgpack' ? req.body?.raw : '') ?? '{\n  \n}'}
                      onChange={(newVal) =>
                        updateReq({
                          body: {
                            ...req.body,
                            mode: 'msgpack',
                            msgpack_raw: newVal,
                            raw: newVal,
                          },
                        })
                      }
                      placeholder={'{\n  "key": "value"\n}'}
                      className="h-full"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {activeReqTab === 'cookie' && (
            <KeyValueTable
              items={req.cookie?.parameter || []}
              onChange={(parameter) =>
                updateReq({
                  cookie: {
                    ...req.cookie,
                    parameter,
                  },
                })
              }
              inheritedItems={inheritedCookies}
              inheritedTitle="公共参数 (Cookie)"
              onToggleInherited={(item) => handleToggleInherited('cookie', item)}
              availableVars={availableVars}
              allowFile={false}
              showContentType={false}
              showType={false}
              showRequired={false}
              keyPlaceholder="Cookie 名"
              valuePlaceholder="Cookie 值"
              toolbarExtra={
                <label className="flex items-center gap-1.5 text-[11px] text-gray-400 cursor-pointer ml-2 select-none">
                  <input
                    type="checkbox"
                    checked={req.cookie?.cookie_url_encode === 1}
                    onChange={(e) =>
                      updateReq({
                        cookie: {
                          ...req.cookie,
                          parameter: req.cookie?.parameter || [],
                          cookie_url_encode: e.target.checked ? 1 : 0,
                        },
                      })
                    }
                    className="accent-accent"
                  />
                  <span>请求时对 Cookie 值进行 URL 编码</span>
                </label>
              }
            />
          )}

          {activeReqTab === 'auth' && (
            <div className="w-full max-w-2xl space-y-4 text-xs text-gray-300">
              <div>
                <label className="block text-gray-400 mb-1">认证类型 (Auth Type)</label>
                <select
                  value={req.auth?.type || 'none'}
                  onChange={(e) =>
                    updateReq({
                      auth: {
                        ...req.auth,
                        type: e.target.value as any,
                      },
                    })
                  }
                  className="w-full bg-subtle border border-line rounded-lg px-3 py-1.5 text-foreground focus:outline-none focus:border-accent"
                >
                  <option value="inherit">Inherit from parent (继承全局默认认证)</option>
                  <option value="none">No Auth (无需认证)</option>
                  <option value="bearer">Bearer Token</option>
                  <option value="basic">Basic Auth</option>
                  <option value="apikey">API Key</option>
                </select>
              </div>
              {req.auth?.type === 'inherit' && (
                <div className="p-2.5 rounded bg-subtle/60 border border-line text-[11px] text-gray-400">
                  {inheritedAuth
                    ? `当前接口将自动继承「${inheritedAuth.sourceName}」配置的认证凭据（类型：${inheritedAuth.auth.type.toUpperCase()}）。`
                    : '上级目录与全局参数均未配置默认认证，当前接口将不附带认证凭据。'}
                </div>
              )}

              {req.auth?.type === 'bearer' && (
                <div>
                  <label className="block text-gray-400 mb-1">Token</label>
                  <VariableInput
                    value={req.auth.bearer?.token || ''}
                    onChange={(token) =>
                      updateReq({
                        auth: {
                          ...req.auth,
                          bearer: { token },
                        },
                      })
                    }
                    availableVars={availableVars}
                    placeholder="输入 Bearer Token，支持 {{token}} 变量"
                    className="w-full bg-subtle border border-line rounded-lg px-2.5 py-1.5 text-gray-200 font-mono focus:outline-none focus:border-accent"
                  />
                </div>
              )}

              {req.auth?.type === 'basic' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-gray-400 mb-1">用户名 (Username)</label>
                    <VariableInput
                      value={req.auth.basic?.username || ''}
                      onChange={(username) =>
                        updateReq({
                          auth: {
                            ...req.auth,
                            basic: {
                              username,
                              password: req.auth.basic?.password || '',
                            },
                          },
                        })
                      }
                      availableVars={availableVars}
                      placeholder="用户名，支持 {{username}}"
                      className="w-full bg-subtle border border-line rounded-lg px-2.5 py-1.5 text-gray-200 focus:outline-none focus:border-accent"
                    />
                  </div>
                  <div>
                    <label className="block text-gray-400 mb-1">密码 (Password)</label>
                    <VariableInput
                      type="password"
                      value={req.auth.basic?.password || ''}
                      onChange={(password) =>
                        updateReq({
                          auth: {
                            ...req.auth,
                            basic: {
                              username: req.auth.basic?.username || '',
                              password,
                            },
                          },
                        })
                      }
                      availableVars={availableVars}
                      placeholder="密码，支持 {{password}}"
                      className="w-full bg-subtle border border-line rounded-lg px-2.5 py-1.5 text-gray-200 focus:outline-none focus:border-accent"
                    />
                  </div>
                </div>
              )}

              {req.auth?.type === 'apikey' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-gray-400 mb-1">参数名 (Key)</label>
                      <VariableInput
                        value={req.auth.apikey?.key || ''}
                        onChange={(k) =>
                          updateReq({
                            auth: {
                              ...req.auth,
                              apikey: {
                                key: k,
                                value: req.auth.apikey?.value || '',
                                in: req.auth.apikey?.in || 'header',
                              },
                            },
                          })
                        }
                        availableVars={availableVars}
                        placeholder="例如 X-API-Key"
                        className="w-full bg-subtle border border-line rounded-lg px-2.5 py-1.5 text-gray-200 focus:outline-none focus:border-accent"
                      />
                    </div>
                    <div>
                      <label className="block text-gray-400 mb-1">参数值 (Value)</label>
                      <VariableInput
                        value={req.auth.apikey?.value || ''}
                        onChange={(v) =>
                          updateReq({
                            auth: {
                              ...req.auth,
                              apikey: {
                                key: req.auth.apikey?.key || '',
                                value: v,
                                in: req.auth.apikey?.in || 'header',
                              },
                            },
                          })
                        }
                        availableVars={availableVars}
                        placeholder="例如 {{apiKey}}"
                        className="w-full bg-subtle border border-line rounded-lg px-2.5 py-1.5 text-gray-200 focus:outline-none focus:border-accent"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-gray-400 mb-1">添加到 (Add to)</label>
                    <select
                      value={req.auth.apikey?.in || 'header'}
                      onChange={(e) =>
                        updateReq({
                          auth: {
                            ...req.auth,
                            apikey: {
                              key: req.auth.apikey?.key || '',
                              value: req.auth.apikey?.value || '',
                              in: e.target.value as 'header' | 'query',
                            },
                          },
                        })
                      }
                      className="w-full bg-subtle border border-line rounded-lg px-3 py-1.5 text-gray-200 focus:outline-none focus:border-accent"
                    >
                      <option value="header">Header (请求头)</option>
                      <option value="query">Query (请求参数)</option>
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeReqTab === 'pre' && (
            <div className="adaptive-script-split">
              <div className="flex-1 min-h-0 min-w-0 flex flex-col">
                <JsonCodeEditor
                  format="javascript"
                  value={req.pre_tasks?.[0]?.script || ''}
                  onChange={(newVal) =>
                    updateReq({
                      pre_tasks: [{ type: 'script', script: newVal }],
                    })
                  }
                  placeholder={`// 示例：\npm.environment.set("timestamp", Date.now());\nconsole.log("Pre-request script executed");`}
                  className="h-full"
                />
              </div>

              {/* Snippets Sidebar */}
              <div className="adaptive-script-sidebar bg-surface border border-line rounded-lg p-3 space-y-2 text-xs overflow-y-auto">
                <div className="font-semibold text-gray-300 flex items-center gap-1.5 pb-1 border-b border-line">
                  <BookmarkPlus className="w-3.5 h-3.5 text-accent" />
                  <span>常用前置片段</span>
                </div>
                <div className="space-y-1">
                  <button
                    onClick={() => insertPreScriptSnippet('pm.environment.set("timestamp", Date.now());')}
                    className="w-full text-left px-2 py-1 rounded bg-subtle hover:bg-hover text-gray-300 hover:text-foreground transition"
                  >
                    + 时间戳变量
                  </button>
                  <button
                    onClick={() => insertPreScriptSnippet('pm.environment.set("token", "my-test-token");')}
                    className="w-full text-left px-2 py-1 rounded bg-subtle hover:bg-hover text-gray-300 hover:text-foreground transition"
                  >
                    + 写入环境变量
                  </button>
                  <button
                    onClick={() => insertPreScriptSnippet('var cur = pm.environment.get("token");\nconsole.log("Token:", cur);')}
                    className="w-full text-left px-2 py-1 rounded bg-subtle hover:bg-hover text-gray-300 hover:text-foreground transition"
                  >
                    + 读取环境变量
                  </button>
                  <button
                    onClick={() => insertPreScriptSnippet('pm.globals.set("globalDomain", "https://api.example.com");')}
                    className="w-full text-left px-2 py-1 rounded bg-subtle hover:bg-hover text-gray-300 hover:text-foreground transition"
                  >
                    + 写入全局变量
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeReqTab === 'tests' && (
            <div className="adaptive-script-split">
              <div className="flex-1 min-h-0 min-w-0 flex flex-col">
                <JsonCodeEditor
                  format="javascript"
                  value={req.post_tasks?.[0]?.script || ''}
                  onChange={(newVal) =>
                    updateReq({
                      post_tasks: [{ type: 'script', script: newVal }],
                    })
                  }
                  placeholder={`// 示例断言：\npm.test("Status is 200", function() {\n  pm.expect(pm.response.code).to.eql(200);\n});`}
                  className="h-full"
                />
              </div>
              <div className="adaptive-script-sidebar bg-surface border border-line rounded-lg p-3 space-y-2 text-xs overflow-y-auto">
                <div className="font-semibold text-gray-300 flex items-center gap-1.5 pb-1 border-b border-line">
                  <Sparkles className="w-3.5 h-3.5 text-accent" />
                  <span>常用后置断言</span>
                </div>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => insertTestSnippet('pm.test("状态码为 200", function () {\n  pm.expect(pm.response.code).to.eql(200);\n});')}
                    className="w-full text-left px-2 py-1 rounded bg-subtle hover:bg-hover text-gray-300 hover:text-foreground transition"
                  >
                    + 状态码 200 校验
                  </button>
                  <button
                    type="button"
                    onClick={() => insertTestSnippet('pm.test("响应时间小于 1000ms", function () {\n  pm.expect(pm.response.responseTime).to.be.below(1000);\n});')}
                    className="w-full text-left px-2 py-1 rounded bg-subtle hover:bg-hover text-gray-300 hover:text-foreground transition"
                  >
                    + 响应耗时断言
                  </button>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>

      {/* Vertical Drag Resizer Bar */}
      <div
        onMouseDown={() => setIsDragging(true)}
        onDoubleClick={() => updateReqHeightPercent(45)}
        className={`h-1.5 hover:h-2 bg-subtle hover:bg-accent/40 border-y border-line cursor-row-resize transition-all flex items-center justify-center select-none group z-10 shrink-0 ${
          isDragging ? 'bg-accent/50 h-2' : ''
        }`}
        title="上下拖动调整请求/响应区域高度 (双击恢复默认 45%)"
      >
        <div className="w-8 h-1 rounded-full bg-gray-400/40 group-hover:bg-accent transition" />
      </div>

      {/* Lower Area: Response View */}
      <div
        style={{ height: `calc(${100 - reqHeightPercent}% - 6px)` }}
        className="flex-1 flex flex-col bg-surface overflow-hidden min-h-[90px]"
      >
        <ResponseViewer
          response={response}
          loading={loading}
          activeApi={api}
          onCancel={handleCancel}
        />
      </div>
      </div>
    </div>

    {/* Visual Field Editor Modal */}
    <VisualFieldModal
      isOpen={isVisualModalOpen}
      onClose={() => setIsVisualModalOpen(false)}
      value={req.body?.raw || ''}
      format={req.body?.raw_type === 'xml' ? 'xml' : 'json'}
      onSave={(newRaw) => {
        updateReq({
          body: {
            ...req.body,
            mode: 'raw',
            raw_type: req.body?.raw_type || 'json',
            raw: newRaw,
          },
        });
      }}
      availableVars={availableVars}
    />

    {/* Right Sidebar: Code Generator Drawer */}
    <CodeDrawer
      api={React.useMemo(() => {
        const currentApi = { ...api, request: req };
        return ParamUtils.mergeApiWithFolderParams(currentApi, treeItems, folderDetails, globalParams);
      }, [api, req, treeItems, folderDetails, globalParams])}
      isOpen={isCodeDrawerOpen}
      onClose={() => setIsCodeDrawerOpen(false)}
      preUrl={preUrl}
      availableVars={availableVars}
    />

    {/* Move to directory modal */}
    <MoveToModal
      isOpen={isMoveModalOpen}
      onClose={() => setIsMoveModalOpen(false)}
      targetNode={api}
      treeItems={treeItems}
      onMove={async (targetId, newParentId) => {
        if (onMoveApi) {
          await onMoveApi(targetId, newParentId);
        }
      }}
    />
  </div>
</div>
  );
};
