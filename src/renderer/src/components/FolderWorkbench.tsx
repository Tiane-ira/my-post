import React, { useState } from 'react';
import {
  Folder,
  FolderPlus,
  FilePlus,
  Share2,
  Trash2,
  ArrowRight,
  Sparkles,
  Save,
  Search,
  X,
  ShieldCheck,
} from 'lucide-react';
import { ApiDetail, ApiTreeNode, GlobalParams, HttpMethod, KeyValueItem } from '../../../common/types';
import { TreeUtils } from '../../../common/treeUtils';
import { InheritedParamItem, ParamUtils } from '../../../common/paramUtils';
import { KeyValueTable } from './KeyValueTable';
import { JsonCodeEditor } from './JsonCodeEditor';
import { useFeedback } from './FeedbackContext';
import { VariableInput, VariableItem } from './VariableInput';

type FolderTabId =
  | 'header'
  | 'body'
  | 'query'
  | 'auth'
  | 'cookie'
  | 'pre'
  | 'tests'
  | 'apis'
  | 'desc';

interface FolderWorkbenchProps {
  folder: ApiTreeNode;
  treeItems: ApiTreeNode[];
  onUpdateFolderName: (folderId: string, newName: string) => void;
  onSelectApi: (targetId: string) => void;
  onCreateApi: (parentId: string) => void;
  onCreateSubFolder: (parentId: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onOpenShare: (folderId: string) => void;
  folderDetail?: any;
  folderDetails?: Record<string, any>;
  globalParams?: GlobalParams;
  onSaveFolder?: (folderId: string, detail: any) => Promise<void>;
  onChangeFolder?: (detail: any) => void;
  isDirty?: boolean;
  availableVars?: Record<string, VariableItem>;
}

const DEFAULT_AUTH: NonNullable<ApiDetail['request']['auth']> = { type: 'inherit' };

export const FolderWorkbench: React.FC<FolderWorkbenchProps> = ({
  folder,
  treeItems,
  onUpdateFolderName,
  onSelectApi,
  onCreateApi,
  onCreateSubFolder,
  onDeleteFolder,
  onOpenShare,
  folderDetail,
  folderDetails = {},
  globalParams,
  onSaveFolder,
  onChangeFolder,
  isDirty = false,
  availableVars = {},
}) => {
  const { confirm, toast } = useFeedback();
  const [folderName, setFolderName] = useState(folder.name);
  const [activeTab, setActiveTab] = useState<FolderTabId>('header');
  const [description, setDescription] = useState(folderDetail?.description || '');
  const [commonHeaders, setCommonHeaders] = useState<KeyValueItem[]>(() =>
    Array.isArray(folderDetail?.request?.header?.parameter) ? folderDetail.request.header.parameter : []
  );
  const [commonBody, setCommonBody] = useState<KeyValueItem[]>(() =>
    Array.isArray(folderDetail?.request?.body?.parameter) ? folderDetail.request.body.parameter : []
  );
  const [commonParams, setCommonParams] = useState<KeyValueItem[]>(() =>
    Array.isArray(folderDetail?.request?.query?.parameter) ? folderDetail.request.query.parameter : []
  );
  const [commonCookies, setCommonCookies] = useState<KeyValueItem[]>(() =>
    Array.isArray(folderDetail?.request?.cookie?.parameter) ? folderDetail.request.cookie.parameter : []
  );
  const [commonAuth, setCommonAuth] = useState<NonNullable<ApiDetail['request']['auth']>>(
    () => folderDetail?.request?.auth || DEFAULT_AUTH
  );
  const [preTasks, setPreTasks] = useState<{ type: string; script?: string }[]>(() =>
    Array.isArray(folderDetail?.request?.pre_tasks) ? folderDetail.request.pre_tasks : []
  );
  const [postTasks, setPostTasks] = useState<{ type: string; script?: string }[]>(() =>
    Array.isArray(folderDetail?.request?.post_tasks) ? folderDetail.request.post_tasks : []
  );
  const [disabledInherited, setDisabledInherited] = useState<ApiDetail['request']['disabled_inherited']>(
    () => folderDetail?.request?.disabled_inherited
  );
  const [savedTip, setSavedTip] = useState(false);
  const [saving, setSaving] = useState(false);
  const [apiSearchQuery, setApiSearchQuery] = useState('');

  const currentFolderIdRef = React.useRef(folder.target_id);
  const loadedDetailFolderIdRef = React.useRef<string | null>(null);
  const tablistRef = React.useRef<HTMLDivElement>(null);

  const applyDetailToState = (detail: any) => {
    setDescription(detail?.description || '');
    setCommonHeaders(Array.isArray(detail?.request?.header?.parameter) ? detail.request.header.parameter : []);
    setCommonBody(Array.isArray(detail?.request?.body?.parameter) ? detail.request.body.parameter : []);
    setCommonParams(Array.isArray(detail?.request?.query?.parameter) ? detail.request.query.parameter : []);
    setCommonCookies(Array.isArray(detail?.request?.cookie?.parameter) ? detail.request.cookie.parameter : []);
    setCommonAuth(detail?.request?.auth || DEFAULT_AUTH);
    setPreTasks(Array.isArray(detail?.request?.pre_tasks) ? detail.request.pre_tasks : []);
    setPostTasks(Array.isArray(detail?.request?.post_tasks) ? detail.request.post_tasks : []);
    setDisabledInherited(detail?.request?.disabled_inherited);
  };

  React.useEffect(() => {
    if (currentFolderIdRef.current !== folder.target_id) {
      currentFolderIdRef.current = folder.target_id;
      loadedDetailFolderIdRef.current = folderDetail ? folder.target_id : null;
      setFolderName(folder.name);
      applyDetailToState(folderDetail);
      setApiSearchQuery('');
    } else if (folder.name !== folderName && !isDirty) {
      setFolderName(folder.name);
    }
  }, [folder.target_id, folder.name, isDirty]);

  React.useEffect(() => {
    if (folderDetail && loadedDetailFolderIdRef.current !== folder.target_id) {
      loadedDetailFolderIdRef.current = folder.target_id;
      applyDetailToState(folderDetail);
    }
  }, [folderDetail, folder.target_id]);

  const directChildren = TreeUtils.getFolderChildren(treeItems, folder.target_id, false);
  const allDescendants = TreeUtils.getFolderChildren(treeItems, folder.target_id, true);
  const childApis = allDescendants.filter(
    (d) => d.target_type === 'api' || d.target_type === 'sse' || d.target_type === 'websocket'
  );
  const subFolders = directChildren.filter((d) => d.target_type === 'folder');
  const breadcrumbs = TreeUtils.buildBreadcrumbs(treeItems, folder.target_id);

  const currentRequestPayload = React.useMemo(
    () => ({
      header: { parameter: commonHeaders },
      query: { parameter: commonParams },
      body: {
        mode: (commonBody.length > 0 ? 'form-data' : 'none') as 'form-data' | 'none',
        parameter: commonBody,
      },
      cookie: { parameter: commonCookies },
      auth: commonAuth,
      pre_tasks: preTasks,
      post_tasks: postTasks,
      disabled_inherited: disabledInherited,
    }),
    [commonHeaders, commonParams, commonBody, commonCookies, commonAuth, preTasks, postTasks, disabledInherited]
  );

  // Compute inherited parameters from project globals & strictly ancestor folders
  const inherited = React.useMemo(
    () =>
      ParamUtils.computeFolderImplicitParams(
        folder.target_id,
        currentRequestPayload,
        treeItems,
        folderDetails,
        globalParams
      ),
    [folder.target_id, currentRequestPayload, treeItems, folderDetails, globalParams]
  );

  const filteredChildApis = React.useMemo(() => {
    if (!apiSearchQuery.trim()) return childApis;
    const q = apiSearchQuery.trim().toLowerCase();
    return childApis.filter(
      (api) =>
        Boolean(api) &&
        ((typeof api.name === 'string' && api.name.toLowerCase().includes(q)) ||
          (typeof api.url === 'string' && api.url.toLowerCase().includes(q)) ||
          (typeof api.method === 'string' && api.method.toLowerCase().includes(q)))
    );
  }, [childApis, apiSearchQuery]);

  const buildPayload = (overrides?: {
    name?: string;
    description?: string;
    headers?: KeyValueItem[];
    body?: KeyValueItem[];
    params?: KeyValueItem[];
    cookies?: KeyValueItem[];
    auth?: NonNullable<ApiDetail['request']['auth']>;
    pre_tasks?: { type: string; script?: string }[];
    post_tasks?: { type: string; script?: string }[];
    disabled_inherited?: ApiDetail['request']['disabled_inherited'];
  }) => {
    const nextBody = overrides?.body ?? commonBody;
    return {
      name: overrides?.name ?? folderName,
      description: overrides?.description ?? description,
      request: {
        header: { parameter: overrides?.headers ?? commonHeaders },
        query: { parameter: overrides?.params ?? commonParams },
        body: {
          mode: nextBody.length > 0 ? 'form-data' : 'none',
          parameter: nextBody,
        },
        cookie: { parameter: overrides?.cookies ?? commonCookies },
        auth: overrides?.auth ?? commonAuth,
        pre_tasks: overrides?.pre_tasks ?? preTasks,
        post_tasks: overrides?.post_tasks ?? postTasks,
        disabled_inherited: overrides?.disabled_inherited ?? disabledInherited,
      },
    };
  };

  const handleNameBlur = () => {
    const trimmed = folderName.trim();
    if (trimmed && trimmed !== folder.name) {
      onUpdateFolderName(folder.target_id, trimmed);
      toast.success(`目录名称已更新为 "${trimmed}"`);
    } else if (!trimmed) {
      setFolderName(folder.name);
    }
  };

  const handleHeadersChange = (headers: KeyValueItem[]) => {
    setCommonHeaders(headers);
    onChangeFolder?.(buildPayload({ headers }));
  };

  const handleBodyChange = (body: KeyValueItem[]) => {
    setCommonBody(body);
    onChangeFolder?.(buildPayload({ body }));
  };

  const handleParamsChange = (params: KeyValueItem[]) => {
    setCommonParams(params);
    onChangeFolder?.(buildPayload({ params }));
  };

  const handleCookiesChange = (cookies: KeyValueItem[]) => {
    setCommonCookies(cookies);
    onChangeFolder?.(buildPayload({ cookies }));
  };

  const handleToggleInherited = (kind: 'header' | 'query' | 'body' | 'cookie', item: InheritedParamItem) => {
    const nextDisabled = ParamUtils.toggleDisabledInherited(disabledInherited, kind, item);
    setDisabledInherited(nextDisabled);
    onChangeFolder?.(buildPayload({ disabled_inherited: nextDisabled }));
  };

  const handleAuthChange = (auth: NonNullable<ApiDetail['request']['auth']>) => {
    setCommonAuth(auth);
    onChangeFolder?.(buildPayload({ auth }));
  };

  const handlePreTasksChange = (nextPre: { type: string; script?: string }[]) => {
    setPreTasks(nextPre);
    onChangeFolder?.(buildPayload({ pre_tasks: nextPre }));
  };

  const handlePostTasksChange = (nextPost: { type: string; script?: string }[]) => {
    setPostTasks(nextPost);
    onChangeFolder?.(buildPayload({ post_tasks: nextPost }));
  };

  const handleDescChange = (val: string) => {
    setDescription(val);
    onChangeFolder?.(buildPayload({ description: val }));
  };

  const handleNameChange = (val: string) => {
    setFolderName(val);
    onChangeFolder?.(buildPayload({ name: val }));
  };

  const handleSaveConfig = async () => {
    if (saving) return;
    setSaving(true);
    try {
      if (onSaveFolder) {
        await onSaveFolder(
          folder.target_id,
          buildPayload({ name: folderName.trim() || folder.name })
        );
      }
      setSavedTip(true);
      setTimeout(() => setSavedTip(false), 2000);
      toast.success('目录公共配置已保存');
    } catch (e: any) {
      toast.error(`保存失败: ${e.message || e}`);
    } finally {
      setSaving(false);
    }
  };

  const insertScriptSnippet = (kind: 'pre' | 'tests', snippet: string) => {
    if (kind === 'pre') {
      const old = preTasks[0]?.script || '';
      handlePreTasksChange([{ type: 'script', script: old ? `${old}\n${snippet}` : snippet }]);
    } else {
      const old = postTasks[0]?.script || '';
      handlePostTasksChange([{ type: 'script', script: old ? `${old}\n${snippet}` : snippet }]);
    }
  };

  const getMethodBadge = (method: HttpMethod | '', targetType?: string) => {
    if (targetType === 'sse') {
      return <span className="text-[10px] font-bold text-sky-400 bg-sky-500/10 px-1.5 py-0.5 rounded border border-sky-500/20 font-mono">SSE</span>;
    }
    if (targetType === 'websocket') {
      return <span className="text-[10px] font-bold text-teal-400 bg-teal-500/10 px-1.5 py-0.5 rounded border border-teal-500/20 font-mono">WS</span>;
    }
    switch (method) {
      case 'GET':
        return <span className="text-[10px] font-bold text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20 font-mono">GET</span>;
      case 'POST':
        return <span className="text-[10px] font-bold text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/20 font-mono">POST</span>;
      case 'PUT':
        return <span className="text-[10px] font-bold text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20 font-mono">PUT</span>;
      case 'DELETE':
        return <span className="text-[10px] font-bold text-rose-400 bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/20 font-mono">DEL</span>;
      case 'PATCH':
        return <span className="text-[10px] font-bold text-purple-400 bg-purple-500/10 px-1.5 py-0.5 rounded border border-purple-500/20 font-mono">PAT</span>;
      default:
        return <span className="text-[10px] font-bold text-gray-400 bg-gray-500/10 px-1.5 py-0.5 rounded border border-gray-500/20 font-mono">API</span>;
    }
  };

  const activeCount = (list: KeyValueItem[]) =>
    list.filter((i) => i.is_checked === 1 && i.key).length;

  const isRoot = folder.target_id === '0';
  const displayBreadcrumbs = isRoot ? ['根目录'] : breadcrumbs;

  const tabs: Array<{ id: FolderTabId; label: string; count?: number; hasDot?: boolean }> = [
    { id: 'header', label: 'Header', count: activeCount(commonHeaders) },
    { id: 'body', label: 'Body', count: activeCount(commonBody) },
    { id: 'query', label: 'Query', count: activeCount(commonParams) },
    {
      id: 'auth',
      label: '认证',
      hasDot: Boolean(commonAuth?.type && commonAuth.type !== 'inherit' && commonAuth.type !== 'none'),
    },
    { id: 'cookie', label: 'Cookie', count: activeCount(commonCookies) },
    { id: 'pre', label: '预执行操作', hasDot: Boolean(preTasks[0]?.script?.trim()) },
    { id: 'tests', label: '后执行操作', hasDot: Boolean(postTasks[0]?.script?.trim()) },
    { id: 'apis', label: '接口列表', count: childApis.length },
    { id: 'desc', label: '说明文档', hasDot: Boolean(description.trim()) },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = tabs.findIndex((t) => t.id === activeTab);
    if (idx < 0) return;
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      const targetTab = tabs[nextIdx];
      setActiveTab(targetTab.id);
      const btn = tablistRef.current?.querySelector<HTMLButtonElement>(`#folder-tab-${targetTab.id}`);
      btn?.focus();
      btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  return (
    <div className="app-page-shell bg-canvas select-none">
      {/* Top Bar: Folder Name & Actions */}
      <div className="app-page-header border-b border-line bg-subtle">
        <div className="flex items-center gap-2.5 min-w-[180px] flex-1">
          <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
            <Folder className="w-4 h-4" />
          </div>
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <input
              type="text"
              value={folderName}
              disabled={isRoot}
              onChange={(e) => handleNameChange(e.target.value)}
              onBlur={handleNameBlur}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  (e.target as HTMLInputElement).blur();
                  handleSaveConfig();
                }
              }}
              className={`bg-transparent border-none text-sm font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-amber-500 px-1.5 py-0.5 rounded truncate min-w-[100px] max-w-[55%] ${
                isRoot ? 'cursor-default opacity-90' : ''
              }`}
              placeholder="目录名称"
            />
            <span
              className="text-[11px] px-2 py-0.5 rounded bg-subtle border border-line text-gray-400 font-mono truncate hidden sm:inline-block min-w-0 max-w-[45%]"
              title={displayBreadcrumbs.join(' / ')}
            >
              {displayBreadcrumbs.join(' / ')}
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onCreateApi(folder.target_id)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent/15 hover:bg-accent/25 border border-accent/30 text-xs text-accent font-semibold transition cursor-pointer"
            title="在此目录下新建接口"
          >
            <FilePlus className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">新建接口</span>
          </button>

          <button
            type="button"
            onClick={() => onCreateSubFolder(folder.target_id)}
            className="p-1.5 rounded-lg bg-subtle hover:bg-hover border border-line text-gray-300 hover:text-amber-400 transition cursor-pointer"
            title="新建子目录"
          >
            <FolderPlus className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onOpenShare(folder.target_id)}
            className="p-1.5 rounded-lg bg-subtle hover:bg-hover border border-line text-gray-300 hover:text-sky-400 transition cursor-pointer"
            title={isRoot ? '分享根目录文档 (项目全部接口)' : '分享目录文档'}
          >
            <Share2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={async () => {
              const ok = await confirm({
                title: isRoot ? '清空根目录下所有接口' : '删除目录确认',
                message: isRoot
                  ? `确认清空根目录下的全部接口与子目录吗？此操作将永久删除当前项目中的全部接口数据 (${childApis.length} 个接口)，且无法恢复。`
                  : `确认删除目录 "${folder.name}" 及其全部子接口吗？此操作无法撤销。`,
                type: 'danger',
                confirmText: isRoot ? '确认清空全部' : '确认删除',
                cancelText: '取消',
              });
              if (ok) {
                onDeleteFolder(folder.target_id);
                toast.success(isRoot ? '已清空根目录下的所有接口' : `已删除目录 "${folder.name}"`);
              }
            }}
            className="p-1.5 rounded-lg bg-subtle hover:bg-rose-500/20 border border-line hover:border-rose-500/30 text-gray-400 hover:text-rose-400 transition cursor-pointer"
            title={isRoot ? '清空根目录下所有接口' : '删除此目录'}
          >
            <Trash2 className="w-4 h-4" />
          </button>

          <div className="h-4 w-[1px] bg-line mx-1" />

          <button
            type="button"
            onClick={handleSaveConfig}
            disabled={saving}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition shadow-sm cursor-pointer ${
              isDirty
                ? 'bg-accent hover:bg-accent-hover text-white shadow-accent/20'
                : 'bg-subtle hover:bg-hover border border-line text-gray-200'
            }`}
            title="保存当前目录配置 (Ctrl+S)"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savedTip ? '已保存！' : '保存'}</span>
          </button>
        </div>
      </div>

      {/* Reference-style Underline Tabs Strip */}
      <div
        ref={tablistRef}
        role="tablist"
        aria-label="目录详情配置"
        onKeyDown={handleTabKeyDown}
        className="h-10 px-4 sm:px-5 bg-surface border-b border-line flex items-center gap-1 text-xs shrink-0 overflow-x-auto no-scrollbar min-w-0"
      >
        {tabs.map((tab, idx) => {
          const isSelected = activeTab === tab.id;
          const showDividerBefore = tab.id === 'apis' && idx > 0;
          return (
            <React.Fragment key={tab.id}>
              {showDividerBefore && <div className="h-3.5 w-[1px] bg-line mx-1.5 shrink-0" />}
              <button
                id={`folder-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                onClick={(e) => {
                  setActiveTab(tab.id);
                  e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }}
                className={`relative px-3 h-full flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  isSelected
                    ? 'text-foreground font-medium after:content-[""] after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-accent'
                    : 'text-gray-400 hover:text-foreground'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                      isSelected ? 'bg-accent/15 text-accent' : 'bg-subtle text-gray-400'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
                {tab.hasDot && (
                  <span className="w-1.5 h-1.5 rounded-full bg-accent inline-block shrink-0" />
                )}
              </button>
            </React.Fragment>
          );
        })}
      </div>

      {/* Tab Panel Content Area */}
      <div
        role="tabpanel"
        aria-labelledby={`folder-tab-${activeTab}`}
        className="app-page-scroll w-full"
      >
        {activeTab === 'header' && (
          <div className="space-y-3 w-full">
            <KeyValueTable
              items={commonHeaders}
              onChange={handleHeadersChange}
              inheritedItems={inherited.headers}
              inheritedTitle="公共参数 (Header)"
              defaultShowInherited={true}
              onToggleInherited={(item) => handleToggleInherited('header', item)}
              availableVars={availableVars}
              showType={true}
              showRequired={true}
              keyPlaceholder="参数名"
              valuePlaceholder="参数值"
            />
          </div>
        )}

        {activeTab === 'body' && (
          <div className="space-y-3 w-full">
            <KeyValueTable
              items={commonBody}
              onChange={handleBodyChange}
              inheritedItems={inherited.body}
              inheritedTitle="公共参数 (Body)"
              defaultShowInherited={true}
              onToggleInherited={(item) => handleToggleInherited('body', item)}
              availableVars={availableVars}
              showType={true}
              showRequired={true}
              keyPlaceholder="参数名"
              valuePlaceholder="参数值"
              toolbarExtra={
                <span className="text-[11px] text-gray-500 ml-1">
                  仅对 form-data / urlencoded 请求生效
                </span>
              }
            />
          </div>
        )}

        {activeTab === 'query' && (
          <div className="space-y-3 w-full">
            <KeyValueTable
              items={commonParams}
              onChange={handleParamsChange}
              inheritedItems={inherited.query}
              inheritedTitle="公共参数 (Query)"
              defaultShowInherited={true}
              onToggleInherited={(item) => handleToggleInherited('query', item)}
              availableVars={availableVars}
              showType={true}
              showRequired={true}
              keyPlaceholder="参数名"
              valuePlaceholder="参数值"
            />
          </div>
        )}

        {activeTab === 'auth' && (
          <div className="w-full max-w-2xl space-y-4 text-xs text-gray-300">
            <div>
              <label className="block text-gray-400 mb-1">目录默认认证方式 (Auth Type)</label>
              <select
                value={commonAuth?.type || 'inherit'}
                onChange={(e) =>
                  handleAuthChange({
                    ...commonAuth,
                    type: e.target.value as any,
                  })
                }
                className="w-full bg-subtle border border-line rounded-lg px-3 py-1.5 text-foreground focus:outline-none focus:border-accent"
              >
                <option value="inherit">继承父级 (Inherit from parent / Global)</option>
                <option value="none">No Auth (无需认证)</option>
                <option value="bearer">Bearer Token</option>
                <option value="basic">Basic Auth</option>
                <option value="apikey">API Key</option>
              </select>
            </div>

            {(!commonAuth?.type || commonAuth.type === 'inherit') && (
              <div className="p-3 rounded-lg border border-line bg-subtle/40 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                <div className="space-y-1">
                  {inherited.inheritedAuth ? (
                    <>
                      <div className="text-foreground font-medium">
                        当前继承自：{inherited.inheritedAuth.sourceName}
                      </div>
                      <div className="text-[11px] text-gray-400 font-mono">
                        类型：{inherited.inheritedAuth.auth.type.toUpperCase()}
                      </div>
                    </>
                  ) : (
                    <div className="text-gray-400">
                      上级目录与全局参数均未配置默认认证，子接口在设为「继承父级」时将不附带认证头。
                    </div>
                  )}
                </div>
              </div>
            )}

            {commonAuth?.type === 'bearer' && (
              <div>
                <label className="block text-gray-400 mb-1">Token</label>
                <VariableInput
                  value={commonAuth.bearer?.token || ''}
                  onChange={(token) =>
                    handleAuthChange({
                      ...commonAuth,
                      type: 'bearer',
                      bearer: { token },
                    })
                  }
                  availableVars={availableVars}
                  placeholder="Bearer Token 字符串，支持 {{token}} 变量"
                />
              </div>
            )}

            {commonAuth?.type === 'basic' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-gray-400 mb-1">Username</label>
                  <VariableInput
                    value={commonAuth.basic?.username || ''}
                    onChange={(username) =>
                      handleAuthChange({
                        ...commonAuth,
                        type: 'basic',
                        basic: {
                          username,
                          password: commonAuth.basic?.password || '',
                        },
                      })
                    }
                    availableVars={availableVars}
                    placeholder="用户名"
                  />
                </div>
                <div>
                  <label className="block text-gray-400 mb-1">Password</label>
                  <VariableInput
                    value={commonAuth.basic?.password || ''}
                    onChange={(password) =>
                      handleAuthChange({
                        ...commonAuth,
                        type: 'basic',
                        basic: {
                          username: commonAuth.basic?.username || '',
                          password,
                        },
                      })
                    }
                    availableVars={availableVars}
                    placeholder="密码"
                  />
                </div>
              </div>
            )}

            {commonAuth?.type === 'apikey' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-gray-400 mb-1">Key</label>
                  <VariableInput
                    value={commonAuth.apikey?.key || ''}
                    onChange={(key) =>
                      handleAuthChange({
                        ...commonAuth,
                        type: 'apikey',
                        apikey: {
                          key,
                          value: commonAuth.apikey?.value || '',
                          in: commonAuth.apikey?.in || 'header',
                        },
                      })
                    }
                    availableVars={availableVars}
                    placeholder="例如: X-API-KEY 或 api_key"
                  />
                </div>
                <div>
                  <label className="block text-gray-400 mb-1">Value</label>
                  <VariableInput
                    value={commonAuth.apikey?.value || ''}
                    onChange={(value) =>
                      handleAuthChange({
                        ...commonAuth,
                        type: 'apikey',
                        apikey: {
                          key: commonAuth.apikey?.key || '',
                          value,
                          in: commonAuth.apikey?.in || 'header',
                        },
                      })
                    }
                    availableVars={availableVars}
                    placeholder="Key 的对应取值"
                  />
                </div>
                <div>
                  <label className="block text-gray-400 mb-1">Add to</label>
                  <select
                    value={commonAuth.apikey?.in || 'header'}
                    onChange={(e) =>
                      handleAuthChange({
                        ...commonAuth,
                        type: 'apikey',
                        apikey: {
                          key: commonAuth.apikey?.key || '',
                          value: commonAuth.apikey?.value || '',
                          in: e.target.value as 'header' | 'query',
                        },
                      })
                    }
                    className="w-full bg-subtle border border-line rounded-lg px-3 py-1.5 text-foreground focus:outline-none focus:border-accent"
                  >
                    <option value="header">Header (请求头)</option>
                    <option value="query">Query Params (URL 参数)</option>
                  </select>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'cookie' && (
          <div className="space-y-3 w-full">
            <KeyValueTable
              items={commonCookies}
              onChange={handleCookiesChange}
              inheritedItems={inherited.cookie}
              inheritedTitle="公共参数 (Cookie)"
              defaultShowInherited={true}
              onToggleInherited={(item) => handleToggleInherited('cookie', item)}
              availableVars={availableVars}
              showType={false}
              showRequired={false}
              keyPlaceholder="Cookie 名"
              valuePlaceholder="Cookie 值"
            />
          </div>
        )}

        {activeTab === 'pre' && (
          <div className="h-full flex flex-col space-y-2.5 min-h-[320px]">
            {inherited.inheritedPreTasks.length > 0 && (
              <div className="px-3 py-2 rounded-lg border border-line bg-subtle/40 text-[11px] text-gray-400 flex items-center justify-between gap-2">
                <span>
                  已继承 {inherited.inheritedPreTasks.length} 段上级/全局预执行脚本（将在本目录脚本之前依次执行）
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20">
                  {inherited.inheritedPreTasks.map((t) => t.sourceName).join(' · ')}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between text-xs text-gray-400">
              <span>当前目录及子目录下接口发送请求前自动执行的 JavaScript 脚本</span>
              <button
                type="button"
                onClick={() =>
                  insertScriptSnippet('pre', 'mypost.setEnvironmentVariable("timestamp", Date.now());')
                }
                className="px-2 py-0.5 rounded bg-subtle hover:bg-hover border border-line text-xs text-gray-300 hover:text-foreground transition cursor-pointer"
              >
                + 设置环境时间戳
              </button>
            </div>
            <div className="flex-1 min-h-[260px]">
              <JsonCodeEditor
                format="javascript"
                value={preTasks[0]?.script || ''}
                onChange={(newVal) =>
                  handlePreTasksChange(newVal ? [{ type: 'script', script: newVal }] : [])
                }
                placeholder="// 在此处编写目录级预执行 JS 脚本，例如: mypost.setEnvironmentVariable('token', 'xxx');"
                minHeight="260px"
                className="h-full"
              />
            </div>
          </div>
        )}

        {activeTab === 'tests' && (
          <div className="h-full flex flex-col space-y-2.5 min-h-[320px]">
            {inherited.inheritedPostTasks.length > 0 && (
              <div className="px-3 py-2 rounded-lg border border-line bg-subtle/40 text-[11px] text-gray-400 flex items-center justify-between gap-2">
                <span>
                  已继承 {inherited.inheritedPostTasks.length} 段上级/全局后执行脚本（将在本目录脚本之前依次执行）
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20">
                  {inherited.inheritedPostTasks.map((t) => t.sourceName).join(' · ')}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between text-xs text-gray-400">
              <span>当前目录及子目录下接口收到响应后自动执行的断言与提取脚本</span>
              <button
                type="button"
                onClick={() =>
                  insertScriptSnippet(
                    'tests',
                    'mypost.test("Status is 200", function() {\n  mypost.assert(response.statusCode === 200);\n});'
                  )
                }
                className="px-2 py-0.5 rounded bg-subtle hover:bg-hover border border-line text-xs text-gray-300 hover:text-foreground transition cursor-pointer"
              >
                + 状态码 200 断言
              </button>
            </div>
            <div className="flex-1 min-h-[260px]">
              <JsonCodeEditor
                format="javascript"
                value={postTasks[0]?.script || ''}
                onChange={(newVal) =>
                  handlePostTasksChange(newVal ? [{ type: 'script', script: newVal }] : [])
                }
                placeholder="// 在此处编写目录级断言脚本，例如: mypost.test('Status is 200', function() { mypost.assert(response.statusCode === 200); });"
                minHeight="260px"
                className="h-full"
              />
            </div>
          </div>
        )}

        {activeTab === 'apis' && (
          <div className="space-y-3 w-full">
            <div className="border border-line rounded-xl overflow-hidden bg-surface shadow-sm">
              <div className="px-4 py-2.5 bg-subtle/50 border-b border-line flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-gray-300">
                    {isRoot ? '项目全部接口' : `"${folder.name}" 目录内接口`}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/30">
                    {childApis.length} 个
                  </span>
                  {subFolders.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-subtle text-gray-400 border border-line">
                      {subFolders.length} 个子目录
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  {childApis.length > 3 && (
                    <div className="relative flex items-center">
                      <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 pointer-events-none" />
                      <input
                        type="text"
                        value={apiSearchQuery}
                        onChange={(e) => setApiSearchQuery(e.target.value)}
                        placeholder="搜索目录内接口名或路径..."
                        className="pl-8 pr-7 py-1 text-xs bg-sidebar border border-line rounded-lg text-gray-200 placeholder-gray-500 focus:outline-none focus:border-amber-500 w-44 sm:w-60 transition"
                      />
                      {apiSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setApiSearchQuery('')}
                          className="absolute right-2 text-gray-500 hover:text-gray-300"
                          title="清除搜索"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}
                  <span className="text-[11px] text-gray-500 hidden lg:inline-block">点击任意接口直接打开调试</span>
                </div>
              </div>

              {filteredChildApis.length > 0 ? (
                <div className="divide-y divide-line">
                  {filteredChildApis.map((apiItem) => (
                    <div
                      key={apiItem.target_id}
                      onClick={() => onSelectApi(apiItem.target_id)}
                      className="px-4 py-2.5 hover:bg-hover cursor-pointer transition flex items-center justify-between group gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {getMethodBadge(apiItem.method, apiItem.target_type)}
                        <span className="text-xs font-medium text-gray-200 group-hover:text-amber-400 transition truncate shrink-0 max-w-[45%]">
                          {apiItem.name}
                        </span>
                        <code className="text-[11px] font-mono text-gray-500 group-hover:text-gray-400 truncate flex-1 min-w-0">
                          {apiItem.url || '/'}
                        </code>
                      </div>

                      <ArrowRight className="w-3.5 h-3.5 text-gray-500 group-hover:text-amber-400 group-hover:translate-x-0.5 transition shrink-0 ml-2" />
                    </div>
                  ))}
                </div>
              ) : childApis.length > 0 ? (
                <div className="p-8 text-center text-gray-500 text-xs">
                  <p>没有匹配 "{apiSearchQuery}" 的接口</p>
                </div>
              ) : (
                <div className="p-8 text-center text-gray-500 text-xs">
                  <p>当前目录下暂无接口，点击右上角「新建接口」开始创建</p>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'desc' && (
          <div className="space-y-3 w-full h-full flex flex-col min-h-0">
            <label className="text-xs font-semibold text-gray-300 block shrink-0">
              目录模块说明与业务规范
            </label>
            <textarea
              value={description}
              onChange={(e) => handleDescChange(e.target.value)}
              className="w-full flex-1 min-h-[320px] bg-sidebar border border-line rounded-xl p-4 text-xs text-gray-200 focus:outline-none focus:border-amber-500 font-mono leading-relaxed resize-y"
              placeholder="编写该模块的业务说明、规范文档或注意事项..."
            />
          </div>
        )}
      </div>
    </div>
  );
};
