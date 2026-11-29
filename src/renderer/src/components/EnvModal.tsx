import React, { useState, useEffect } from 'react';
import {
  X,
  Plus,
  Trash2,
  Globe,
  Save,
  Copy,
  Layers,
  FileText,
  Cookie,
  Sliders,
  Search,
  Check,
} from 'lucide-react';
import {
  CookieJarEntry,
  EnvironmentInfo,
  EnvironmentService,
  GlobalParams,
  KeyValueItem,
} from '../../../common/types';
import { KeyValueTable } from './KeyValueTable';
import { VariableInput, VariableItem } from './VariableInput';
import { useFeedback } from './FeedbackContext';
import { JsonCodeEditor } from './JsonCodeEditor';

interface EnvModalProps {
  isOpen: boolean;
  onClose: () => void;
  envs: EnvironmentInfo[];
  currentEnv?: EnvironmentInfo | null;
  initialEnvId?: string | null;
  globalParams: GlobalParams;
  onSaveEnv: (env: EnvironmentInfo) => Promise<void>;
  onDeleteEnv: (envId: string) => Promise<void>;
  onSaveGlobalParams: (params: GlobalParams) => Promise<void>;
}

const CLEAN_LEGACY_DESCS = new Set([
  '用户Token',
  '全局鉴权Token',
  '环境专属Token',
  '默认接口版本',
  '应用ID',
  '服务器地址',
]);

const cleanLegacyItems = (items?: any[]): KeyValueItem[] => {
  if (!items || !Array.isArray(items)) return [];
  return items
    .filter((item): item is KeyValueItem => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      ...item,
      param_id: item.param_id || `param-${idx}-${Math.random().toString(36).substring(2, 7)}`,
      key: typeof item.key === 'string' ? item.key : String(item.key || ''),
      value: typeof item.value === 'string' ? item.value : String(item.value || ''),
      description: CLEAN_LEGACY_DESCS.has(String(item.description || '')) ? '' : String(item.description || ''),
      is_checked: item.is_checked !== undefined ? item.is_checked : 1,
      data_type: item.data_type || 'string',
      type: item.type || 'text',
      is_required: item.is_required || 0,
    }));
};

const normalizeEnvServices = (env: EnvironmentInfo): EnvironmentService[] => {
  if (Array.isArray(env.services) && env.services.length > 0) {
    return env.services;
  }
  return [
    {
      service_id: '1',
      name: '默认服务',
      pre_url: env.pre_url || '',
      is_default: true,
    },
  ];
};

export const EnvModal: React.FC<EnvModalProps> = ({
  isOpen,
  onClose,
  envs,
  currentEnv,
  initialEnvId,
  globalParams,
  onSaveEnv,
  onDeleteEnv,
  onSaveGlobalParams,
}) => {
  const { confirm, toast } = useFeedback();

  const safeEnvs = React.useMemo(() => {
    return (Array.isArray(envs) ? envs : []).filter(
      (e): e is EnvironmentInfo => Boolean(e && typeof e === 'object' && e.env_id)
    );
  }, [envs]);

  const safeGlobalParams = React.useMemo<GlobalParams>(() => {
    if (!globalParams || typeof globalParams !== 'object') {
      return { header: [], query: [], body: [], vars: [], cookie: [], auth: { type: 'none' }, pre_tasks: [], post_tasks: [], cookieManager: [] };
    }
    return {
      header: cleanLegacyItems(globalParams.header),
      query: cleanLegacyItems(globalParams.query),
      body: cleanLegacyItems(globalParams.body),
      vars: cleanLegacyItems(globalParams.vars),
      cookie: cleanLegacyItems(globalParams.cookie),
      auth: globalParams.auth || { type: 'none' },
      pre_tasks: Array.isArray(globalParams.pre_tasks) ? globalParams.pre_tasks : [],
      post_tasks: Array.isArray(globalParams.post_tasks) ? globalParams.post_tasks : [],
      cookieManager: Array.isArray(globalParams.cookieManager) ? globalParams.cookieManager : [],
    };
  }, [globalParams]);

  const resolveTargetTab = () => {
    if (initialEnvId) {
      if (initialEnvId === 'globals' || initialEnvId === 'global-params' || initialEnvId === 'cookie-manager') {
        return initialEnvId;
      }
      if (safeEnvs.some((e) => e.env_id === initialEnvId)) return initialEnvId;
    }
    if (currentEnv) {
      const matched = safeEnvs.find((e) => e.env_id === currentEnv.env_id);
      if (matched) return matched.env_id;
    }
    if (currentEnv === null) {
      return 'globals';
    }
    return safeEnvs[0]?.env_id || 'globals';
  };

  const [selectedTab, setSelectedTab] = useState<'globals' | 'global-params' | 'cookie-manager' | string>(resolveTargetTab);
  const [globalParamSubTab, setGlobalParamSubTab] = useState<'header' | 'body' | 'query' | 'auth' | 'cookie' | 'pre' | 'tests'>('header');
  const [varSearch, setVarSearch] = useState('');
  const [previewEnvId, setPreviewEnvId] = useState<string>(() =>
    currentEnv ? currentEnv.env_id : currentEnv === null ? '' : safeEnvs[0]?.env_id || ''
  );

  const [currentEditEnv, setCurrentEditEnv] = useState<EnvironmentInfo | null>(() => {
    const initialId = resolveTargetTab();
    if (initialId === 'globals' || initialId === 'global-params' || initialId === 'cookie-manager') return null;
    const found = safeEnvs.find((e) => e.env_id === initialId) || safeEnvs[0];
    return found
      ? {
          ...found,
          name: found.name || '',
          pre_url: found.pre_url || '',
          services: normalizeEnvServices(found),
          list: cleanLegacyItems(found.list),
        }
      : null;
  });

  const [currentGlobals, setCurrentGlobals] = useState<GlobalParams>(safeGlobalParams);
  const [showDescription, setShowDescription] = useState(false);

  useEffect(() => {
    setCurrentGlobals(safeGlobalParams);
  }, [safeGlobalParams]);

  const isDraftEnv = Boolean(
    currentEditEnv &&
      selectedTab !== 'globals' &&
      selectedTab !== 'global-params' &&
      selectedTab !== 'cookie-manager' &&
      currentEditEnv.env_id === selectedTab &&
      !safeEnvs.some((e) => e.env_id === selectedTab)
  );

  useEffect(() => {
    if (selectedTab !== 'globals' && selectedTab !== 'global-params' && selectedTab !== 'cookie-manager') {
      const found = safeEnvs.find((e) => e.env_id === selectedTab);
      if (found) {
        if (!currentEditEnv || currentEditEnv.env_id !== found.env_id) {
          setCurrentEditEnv({
            ...found,
            name: found.name || '',
            pre_url: found.pre_url || '',
            services: normalizeEnvServices(found),
            list: cleanLegacyItems(found.list),
          });
        }
      } else if (currentEditEnv && currentEditEnv.env_id === selectedTab) {
        // Keep unsaved draft
      } else if (safeEnvs.length > 0) {
        setSelectedTab(safeEnvs[0].env_id);
        setCurrentEditEnv({
          ...safeEnvs[0],
          name: safeEnvs[0].name || '',
          pre_url: safeEnvs[0].pre_url || '',
          services: normalizeEnvServices(safeEnvs[0]),
          list: cleanLegacyItems(safeEnvs[0].list),
        });
      } else {
        setSelectedTab('globals');
        setCurrentEditEnv(null);
      }
    }
  }, [safeEnvs]);

  useEffect(() => {
    if (isOpen) {
      const targetTab = resolveTargetTab();
      setSelectedTab(targetTab);
      setVarSearch('');

      if (targetTab === 'globals' || targetTab === 'global-params' || targetTab === 'cookie-manager') {
        setCurrentEditEnv(null);
      } else {
        const found = safeEnvs.find((e) => e.env_id === targetTab);
        if (found) {
          setCurrentEditEnv({
            ...found,
            name: found.name || '',
            pre_url: found.pre_url || '',
            services: normalizeEnvServices(found),
            list: cleanLegacyItems(found.list),
          });
        }
      }

      setCurrentGlobals(safeGlobalParams);
      setPreviewEnvId(
        currentEnv ? currentEnv.env_id : currentEnv === null ? '' : safeEnvs[0]?.env_id || ''
      );
    }
  }, [isOpen, currentEnv?.env_id, initialEnvId]);

  const isModalParamChecked = (item: any): boolean => {
    if (!item || typeof item !== 'object') return false;
    return item.is_checked === undefined || item.is_checked === 1 || item.is_checked === true || item.is_checked === '1';
  };

  const activePreviewEnv = React.useMemo(() => {
    if (!previewEnvId) return null;
    if (currentEditEnv && currentEditEnv.env_id === previewEnvId) {
      return currentEditEnv;
    }
    return safeEnvs.find((e) => e.env_id === previewEnvId) || null;
  }, [previewEnvId, currentEditEnv, safeEnvs]);

  const modalAvailableVars = React.useMemo<Record<string, VariableItem>>(() => {
    const map: Record<string, VariableItem> = {};
    for (const v of currentGlobals?.vars || []) {
      if (v && typeof v === 'object' && isModalParamChecked(v) && v.key) {
        map[v.key] = {
          value: typeof v.value === 'string' ? v.value : String(v.value || ''),
          source: 'global',
        };
      }
    }
    for (const v of activePreviewEnv?.list || []) {
      if (v && typeof v === 'object' && isModalParamChecked(v) && v.key) {
        map[v.key] = {
          value: typeof v.value === 'string' ? v.value : String(v.value || ''),
          source: 'env',
        };
      }
    }
    return map;
  }, [currentGlobals?.vars, activePreviewEnv?.list]);

  const isGlobalScopeTab =
    selectedTab === 'globals' || selectedTab === 'global-params' || selectedTab === 'cookie-manager';

  const handleSave = async (closeAfter: boolean = false) => {
    if (isGlobalScopeTab) {
      await onSaveGlobalParams(currentGlobals);
      toast.success('全局配置已保存');
    } else if (currentEditEnv) {
      const trimmedName = currentEditEnv.name?.trim() || '未命名环境';
      const services = normalizeEnvServices(currentEditEnv);
      const defaultSrv = services.find((s) => s.is_default) || services[0];
      const toSave: EnvironmentInfo = {
        ...currentEditEnv,
        name: trimmedName,
        services,
        pre_url: defaultSrv ? defaultSrv.pre_url : currentEditEnv.pre_url || '',
      };
      await onSaveEnv(toSave);
      setCurrentEditEnv(toSave);
      toast.success('环境配置已保存');
    }
    if (closeAfter) onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopPropagation();
        handleSave(false);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, selectedTab, currentGlobals, currentEditEnv]);

  if (!isOpen) return null;

  const handleSelectEnv = (env: EnvironmentInfo) => {
    if (!env) return;
    setSelectedTab(env.env_id);
    setCurrentEditEnv({
      ...env,
      name: env.name || '',
      pre_url: env.pre_url || '',
      services: normalizeEnvServices(env),
      list: cleanLegacyItems(env.list),
    });
  };

  const handleCreateNew = () => {
    const newId = `env-${Date.now().toString(36)}`;
    const newEnv: EnvironmentInfo = {
      env_id: newId,
      name: '新环境',
      pre_url: '',
      services: [{ service_id: '1', name: '默认服务', pre_url: '', is_default: true }],
      list: [],
    };
    setSelectedTab(newId);
    setCurrentEditEnv(newEnv);
  };

  const handleCloneEnv = () => {
    if (!currentEditEnv) return;
    const newId = `env-${Date.now().toString(36)}`;
    const clonedEnv: EnvironmentInfo = {
      ...currentEditEnv,
      env_id: newId,
      name: `${currentEditEnv.name || '环境'} (副本)`,
      pre_url: currentEditEnv.pre_url || '',
      services: normalizeEnvServices(currentEditEnv).map((s) => ({ ...s })),
      list: Array.isArray(currentEditEnv.list) ? [...currentEditEnv.list] : [],
    };
    setSelectedTab(newId);
    setCurrentEditEnv(clonedEnv);
  };

  const handleDelete = async () => {
    if (!currentEditEnv) return;
    const isDraft = !safeEnvs.some((e) => e.env_id === currentEditEnv.env_id);
    if (isDraft) {
      const fallbackTab = safeEnvs[0]?.env_id || 'globals';
      setSelectedTab(fallbackTab);
      setCurrentEditEnv(
        safeEnvs[0]
          ? {
              ...safeEnvs[0],
              name: safeEnvs[0].name || '',
              pre_url: safeEnvs[0].pre_url || '',
              services: normalizeEnvServices(safeEnvs[0]),
              list: cleanLegacyItems(safeEnvs[0].list),
            }
          : null
      );
      toast.info('已取消新建环境');
      return;
    }
    const ok = await confirm({
      title: '删除环境确认',
      message: `确认删除环境 "${currentEditEnv.name}" 吗？此操作无法撤销。`,
      type: 'danger',
      confirmText: '确认删除',
      cancelText: '取消',
    });
    if (ok) {
      await onDeleteEnv(currentEditEnv.env_id);
      setSelectedTab(safeEnvs[0]?.env_id || 'globals');
      setCurrentEditEnv(null);
      toast.success(`已删除环境 "${currentEditEnv.name}"`);
    }
  };

  const envServices = currentEditEnv ? normalizeEnvServices(currentEditEnv) : [];
  const updateEnvService = (idx: number, patch: Partial<EnvironmentService>) => {
    if (!currentEditEnv) return;
    const nextServices = envServices.map((s, i) => {
      if (patch.is_default) {
        return i === idx ? { ...s, ...patch, is_default: true } : { ...s, is_default: false };
      }
      return i === idx ? { ...s, ...patch } : s;
    });
    const defaultSrv = nextServices.find((s) => s.is_default) || nextServices[0];
    setCurrentEditEnv({
      ...currentEditEnv,
      services: nextServices,
      pre_url: defaultSrv?.pre_url || '',
    });
  };

  const addEnvService = () => {
    if (!currentEditEnv) return;
    const nextServices = [
      ...envServices,
      {
        service_id: `srv-${Date.now().toString(36)}`,
        name: `服务 ${envServices.length + 1}`,
        pre_url: '',
        is_default: false,
      },
    ];
    setCurrentEditEnv({ ...currentEditEnv, services: nextServices });
  };

  const removeEnvService = (idx: number) => {
    if (!currentEditEnv || envServices.length <= 1) return;
    const nextServices = envServices.filter((_, i) => i !== idx);
    if (!nextServices.some((s) => s.is_default)) {
      nextServices[0].is_default = true;
    }
    const defaultSrv = nextServices.find((s) => s.is_default) || nextServices[0];
    setCurrentEditEnv({
      ...currentEditEnv,
      services: nextServices,
      pre_url: defaultSrv?.pre_url || '',
    });
  };

  const qSearch = varSearch.trim().toLowerCase();
  const filterVars = (list: KeyValueItem[] = []) => {
    if (!qSearch) return list;
    return list.filter(
      (v) =>
        (v.key || '').toLowerCase().includes(qSearch) ||
        (v.description || '').toLowerCase().includes(qSearch)
    );
  };

  const cookieJar: CookieJarEntry[] = Array.isArray(currentGlobals.cookieManager)
    ? currentGlobals.cookieManager
    : [];

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-[min(920px,94vw)] h-[min(640px,90dvh)] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden text-xs relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-12 px-5 bg-surface border-b border-line flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 font-bold text-sm text-foreground">
            <Globe className="w-4 h-4 text-accent" />
            <span>
              {selectedTab === 'cookie-manager'
                ? 'Cookie管理器'
                : selectedTab === 'global-params'
                ? '全局参数'
                : selectedTab === 'globals'
                ? '全局变量'
                : '环境设置'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-hover text-gray-400 hover:text-foreground transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="adaptive-modal-layout flex-1 flex overflow-hidden min-h-0">
          {/* Left Nav Sidebar */}
          <div className="adaptive-modal-nav border-r border-line bg-sidebar p-3 flex flex-col justify-between shrink-0">
            <div className="space-y-1 overflow-y-auto">
              <div className="text-[10px] text-gray-500 font-semibold px-2 py-1 tracking-wider">
                全局
              </div>

              <button
                type="button"
                onClick={() => setSelectedTab('cookie-manager')}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs transition flex items-center gap-2 ${
                  selectedTab === 'cookie-manager'
                    ? 'bg-subtle text-accent font-bold border border-accent/30 shadow-xs'
                    : 'text-gray-300 hover:bg-hover'
                }`}
              >
                <Cookie className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Cookie管理器</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedTab('global-params')}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs transition flex items-center gap-2 ${
                  selectedTab === 'global-params'
                    ? 'bg-subtle text-accent font-bold border border-accent/30 shadow-xs'
                    : 'text-gray-300 hover:bg-hover'
                }`}
              >
                <Sliders className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span>全局参数</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedTab('globals')}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs transition flex items-center justify-between ${
                  selectedTab === 'globals'
                    ? 'bg-subtle text-accent font-bold border border-accent/30 shadow-xs'
                    : 'text-gray-300 hover:bg-hover'
                }`}
              >
                <div className="flex items-center gap-2 truncate">
                  <Layers className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                  <span className="truncate">全局变量 (Globals)</span>
                </div>
                {!currentEnv && (
                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-blue-500/15 text-blue-400 font-medium shrink-0 border border-blue-500/30">
                    当前
                  </span>
                )}
              </button>

              <div className="h-[1px] bg-line my-2" />

              <div className="text-[10px] text-gray-500 font-semibold px-2 py-1 tracking-wider">
                环境管理
              </div>
              {safeEnvs.map((e) => {
                const isCurrent = currentEnv && currentEnv.env_id === e.env_id;
                const firstChar = (e.name || '环').slice(0, 1);
                return (
                  <button
                    key={e.env_id}
                    type="button"
                    onClick={() => handleSelectEnv(e)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-xs truncate transition flex items-center justify-between ${
                      selectedTab === e.env_id
                        ? 'bg-subtle text-accent font-bold border border-accent/30 shadow-xs'
                        : 'text-gray-300 hover:bg-hover'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate pr-1">
                      <span className="w-5 h-5 rounded bg-blue-500/15 text-blue-400 text-[10px] font-bold flex items-center justify-center shrink-0">
                        {firstChar}
                      </span>
                      <span className="truncate">{typeof e.name === 'string' ? e.name : '未命名环境'}</span>
                      {isCurrent && (
                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-blue-500/15 text-blue-400 font-medium shrink-0 border border-blue-500/30">
                          当前
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-gray-500 font-mono shrink-0">
                      {Array.isArray(e.list) ? e.list.length : 0}
                    </span>
                  </button>
                );
              })}

              {isDraftEnv && currentEditEnv && (
                <button
                  type="button"
                  onClick={() => setSelectedTab(currentEditEnv.env_id)}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs truncate transition flex items-center justify-between bg-subtle text-accent font-bold border border-accent/30 shadow-xs"
                >
                  <span className="truncate flex items-center gap-1.5">
                    <span className="text-amber-400 font-bold">*</span>
                    <span>{currentEditEnv.name || '新环境'}</span>
                  </span>
                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0 font-sans">
                    未保存
                  </span>
                </button>
              )}
            </div>

            <div className="space-y-1.5 pt-2 border-t border-line">
              <button
                type="button"
                onClick={handleCreateNew}
                className="w-full py-1.5 rounded-lg bg-canvas hover:bg-hover border border-dashed border-line text-foreground font-medium flex items-center justify-center gap-1.5 transition text-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-accent" />
                <span>新建环境</span>
              </button>

              {!isGlobalScopeTab && currentEditEnv && (
                <button
                  type="button"
                  onClick={handleCloneEnv}
                  className="w-full py-1.5 rounded-lg bg-canvas hover:bg-hover border border-line text-gray-400 hover:text-foreground font-medium flex items-center justify-center gap-1.5 transition text-xs cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>克隆当前环境</span>
                </button>
              )}
            </div>
          </div>

          {/* Right Panel */}
          <div className="flex-1 p-5 overflow-y-auto flex flex-col justify-between bg-canvas">
            {selectedTab === 'cookie-manager' ? (
              <div className="space-y-3 flex-1 flex flex-col min-h-0">
                <div className="px-3 py-2 rounded bg-subtle/60 border border-line text-[11px] text-amber-500">
                  按域名集中管理自动记录或预设的请求 Cookie（在请求对应域名时自动生效）。
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-foreground">域名 Cookie 记录 ({cookieJar.length})</span>
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentGlobals({
                        ...currentGlobals,
                        cookieManager: [...cookieJar, { domain: '127.0.0.1', cookies: '' }],
                      })
                    }
                    className="px-2.5 py-1 rounded bg-subtle hover:bg-hover border border-line text-accent text-xs font-medium cursor-pointer"
                  >
                    + 添加域名 Cookie
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto space-y-2">
                  {cookieJar.length === 0 ? (
                    <div className="py-12 text-center text-gray-500 border border-dashed border-line rounded-lg">
                      暂无域名 Cookie 记录
                    </div>
                  ) : (
                    cookieJar.map((entry, idx) => (
                      <div key={idx} className="grid grid-cols-[minmax(120px,32%)_1fr_32px] gap-2 items-center p-2 rounded border border-line bg-surface">
                        <input
                          type="text"
                          value={entry.domain}
                          onChange={(e) => {
                            const next = [...cookieJar];
                            next[idx] = { ...next[idx], domain: e.target.value };
                            setCurrentGlobals({ ...currentGlobals, cookieManager: next });
                          }}
                          placeholder="域名 (如 127.0.0.1)"
                          className="bg-subtle border border-line rounded px-2 py-1 text-xs font-mono text-foreground focus:outline-none focus:border-accent"
                        />
                        <input
                          type="text"
                          value={entry.cookies}
                          onChange={(e) => {
                            const next = [...cookieJar];
                            next[idx] = { ...next[idx], cookies: e.target.value };
                            setCurrentGlobals({ ...currentGlobals, cookieManager: next });
                          }}
                          placeholder="session_id=abc; theme=warm"
                          className="bg-subtle border border-line rounded px-2 py-1 text-xs font-mono text-foreground focus:outline-none focus:border-accent"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setCurrentGlobals({
                              ...currentGlobals,
                              cookieManager: cookieJar.filter((_, i) => i !== idx),
                            })
                          }
                          className="p-1 text-gray-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : selectedTab === 'global-params' ? (
              <div className="space-y-3 flex-1 flex flex-col min-h-0">
                <div className="px-3 py-2 rounded bg-subtle/60 border border-line text-[11px] text-amber-500 flex items-center justify-between gap-3 flex-wrap">
                  <span className="flex-1 min-w-[240px]">
                    设置全局请求参数（针对当前项目有效）。支持通过 <code className="font-mono font-semibold">{'{{变量名}}'}</code> 占位格式读取全局变量与当前环境变量（输入 <code className="font-mono font-semibold">{'{{'}</code> 可自动补全），全局 Body 参数仅当格式为 form-data、urlencode 时生效。
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0 text-gray-300">
                    <span className="text-[11px] text-gray-400">参考环境:</span>
                    <select
                      value={previewEnvId}
                      onChange={(e) => setPreviewEnvId(e.target.value)}
                      aria-label="全局参数参考环境"
                      className="bg-surface border border-line rounded px-2 py-0.5 text-[11px] text-foreground focus:outline-none focus:border-accent"
                    >
                      <option value="">无环境 (仅全局变量)</option>
                      {safeEnvs.map((env) => (
                        <option key={env.env_id} value={env.env_id}>
                          {env.name || '未命名环境'}
                          {currentEnv?.env_id === env.env_id ? ' (当前)' : ''}
                        </option>
                      ))}
                      {isDraftEnv && currentEditEnv && (
                        <option value={currentEditEnv.env_id}>
                          {currentEditEnv.name || '新环境'} (未保存)
                        </option>
                      )}
                    </select>
                  </div>
                </div>

                {/* 7 Sub Tabs (Reference Underline Style) */}
                <div
                  role="tablist"
                  aria-label="全局参数配置"
                  className="flex items-center gap-1 border-b border-line h-9 overflow-x-auto no-scrollbar shrink-0"
                >
                  {(
                    [
                      { id: 'header', label: 'Header' },
                      { id: 'body', label: 'Body' },
                      { id: 'query', label: 'Query' },
                      { id: 'auth', label: '认证' },
                      { id: 'cookie', label: 'Cookie' },
                      { id: 'pre', label: '预执行操作' },
                      { id: 'tests', label: '后执行操作' },
                    ] as const
                  ).map((t) => {
                    const isSelected = globalParamSubTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        onClick={() => setGlobalParamSubTab(t.id)}
                        className={`relative px-3 h-full flex items-center text-xs transition shrink-0 cursor-pointer ${
                          isSelected
                            ? 'text-foreground font-medium after:content-[""] after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-accent'
                            : 'text-gray-400 hover:text-foreground'
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex-1 overflow-y-auto min-h-0">
                  {globalParamSubTab === 'header' && (
                    <KeyValueTable
                      items={currentGlobals.header || []}
                      onChange={(header) => setCurrentGlobals({ ...currentGlobals, header })}
                      availableVars={modalAvailableVars}
                      keyPlaceholder="Header 参数名"
                      valuePlaceholder="参数值 (支持 {{环境变量}})"
                      showType={true}
                    />
                  )}
                  {globalParamSubTab === 'body' && (
                    <KeyValueTable
                      items={currentGlobals.body || []}
                      onChange={(body) => setCurrentGlobals({ ...currentGlobals, body })}
                      availableVars={modalAvailableVars}
                      keyPlaceholder="全局 Body 参数名"
                      valuePlaceholder="参数值 (支持 {{环境变量}})"
                    />
                  )}
                  {globalParamSubTab === 'query' && (
                    <KeyValueTable
                      items={currentGlobals.query || []}
                      onChange={(query) => setCurrentGlobals({ ...currentGlobals, query })}
                      availableVars={modalAvailableVars}
                      keyPlaceholder="全局 Query 参数名"
                      valuePlaceholder="参数值 (支持 {{环境变量}})"
                    />
                  )}
                  {globalParamSubTab === 'cookie' && (
                    <KeyValueTable
                      items={currentGlobals.cookie || []}
                      onChange={(cookie) => setCurrentGlobals({ ...currentGlobals, cookie })}
                      availableVars={modalAvailableVars}
                      keyPlaceholder="全局 Cookie 名"
                      valuePlaceholder="Cookie 值 (支持 {{环境变量}})"
                      showType={false}
                    />
                  )}
                  {globalParamSubTab === 'auth' && (
                    <div className="max-w-md space-y-3">
                      <label className="block text-gray-400">项目默认认证方式</label>
                      <select
                        value={currentGlobals.auth?.type || 'none'}
                        onChange={(e) =>
                          setCurrentGlobals({
                            ...currentGlobals,
                            auth: { ...currentGlobals.auth, type: e.target.value as any },
                          })
                        }
                        className="w-full bg-subtle border border-line rounded-lg px-3 py-1.5 text-foreground"
                      >
                        <option value="none">No Auth</option>
                        <option value="bearer">Bearer Token</option>
                        <option value="basic">Basic Auth</option>
                        <option value="apikey">API Key</option>
                      </select>
                      {currentGlobals.auth?.type === 'bearer' && (
                        <div>
                          <label className="block text-gray-400 mb-1">Bearer Token</label>
                          <VariableInput
                            value={currentGlobals.auth.bearer?.token || ''}
                            onChange={(token) =>
                              setCurrentGlobals({
                                ...currentGlobals,
                                auth: { ...currentGlobals.auth, type: 'bearer', bearer: { token } },
                              })
                            }
                            availableVars={modalAvailableVars}
                            placeholder="Bearer Token，支持 {{token}} 引用环境变量"
                          />
                        </div>
                      )}
                      {currentGlobals.auth?.type === 'basic' && (
                        <div className="space-y-2.5">
                          <div>
                            <label className="block text-gray-400 mb-1">Username</label>
                            <VariableInput
                              value={currentGlobals.auth.basic?.username || ''}
                              onChange={(username) =>
                                setCurrentGlobals({
                                  ...currentGlobals,
                                  auth: {
                                    ...currentGlobals.auth,
                                    type: 'basic',
                                    basic: {
                                      username,
                                      password: currentGlobals.auth?.basic?.password || '',
                                    },
                                  },
                                })
                              }
                              availableVars={modalAvailableVars}
                              placeholder="用户名，支持 {{username}}"
                            />
                          </div>
                          <div>
                            <label className="block text-gray-400 mb-1">Password</label>
                            <VariableInput
                              value={currentGlobals.auth.basic?.password || ''}
                              onChange={(password) =>
                                setCurrentGlobals({
                                  ...currentGlobals,
                                  auth: {
                                    ...currentGlobals.auth,
                                    type: 'basic',
                                    basic: {
                                      username: currentGlobals.auth?.basic?.username || '',
                                      password,
                                    },
                                  },
                                })
                              }
                              availableVars={modalAvailableVars}
                              placeholder="密码，支持 {{password}}"
                            />
                          </div>
                        </div>
                      )}
                      {currentGlobals.auth?.type === 'apikey' && (
                        <div className="space-y-2.5">
                          <div>
                            <label className="block text-gray-400 mb-1">Key</label>
                            <VariableInput
                              value={currentGlobals.auth.apikey?.key || ''}
                              onChange={(key) =>
                                setCurrentGlobals({
                                  ...currentGlobals,
                                  auth: {
                                    ...currentGlobals.auth,
                                    type: 'apikey',
                                    apikey: {
                                      key,
                                      value: currentGlobals.auth?.apikey?.value || '',
                                      in: currentGlobals.auth?.apikey?.in || 'header',
                                    },
                                  },
                                })
                              }
                              availableVars={modalAvailableVars}
                              placeholder="例如: X-API-KEY"
                            />
                          </div>
                          <div>
                            <label className="block text-gray-400 mb-1">Value</label>
                            <VariableInput
                              value={currentGlobals.auth.apikey?.value || ''}
                              onChange={(value) =>
                                setCurrentGlobals({
                                  ...currentGlobals,
                                  auth: {
                                    ...currentGlobals.auth,
                                    type: 'apikey',
                                    apikey: {
                                      key: currentGlobals.auth?.apikey?.key || '',
                                      value,
                                      in: currentGlobals.auth?.apikey?.in || 'header',
                                    },
                                  },
                                })
                              }
                              availableVars={modalAvailableVars}
                              placeholder="API Key 值，支持 {{api_key}}"
                            />
                          </div>
                          <div>
                            <label className="block text-gray-400 mb-1">Add to</label>
                            <select
                              value={currentGlobals.auth.apikey?.in || 'header'}
                              onChange={(e) =>
                                setCurrentGlobals({
                                  ...currentGlobals,
                                  auth: {
                                    ...currentGlobals.auth,
                                    type: 'apikey',
                                    apikey: {
                                      key: currentGlobals.auth?.apikey?.key || '',
                                      value: currentGlobals.auth?.apikey?.value || '',
                                      in: e.target.value as 'header' | 'query',
                                    },
                                  },
                                })
                              }
                              className="w-full bg-subtle border border-line rounded-lg px-3 py-1.5 text-foreground"
                            >
                              <option value="header">Header</option>
                              <option value="query">Query Params</option>
                            </select>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                  {globalParamSubTab === 'pre' && (
                    <div className="h-56">
                      <JsonCodeEditor
                        format="javascript"
                        value={currentGlobals.pre_tasks?.[0]?.script || ''}
                        onChange={(newVal) =>
                          setCurrentGlobals({
                            ...currentGlobals,
                            pre_tasks: [{ type: 'script', script: newVal }],
                          })
                        }
                        placeholder="// 全局前置脚本"
                        minHeight="224px"
                        className="h-full"
                      />
                    </div>
                  )}
                  {globalParamSubTab === 'tests' && (
                    <div className="h-56">
                      <JsonCodeEditor
                        format="javascript"
                        value={currentGlobals.post_tasks?.[0]?.script || ''}
                        onChange={(newVal) =>
                          setCurrentGlobals({
                            ...currentGlobals,
                            post_tasks: [{ type: 'script', script: newVal }],
                          })
                        }
                        placeholder="// 全局后置断言脚本"
                        minHeight="224px"
                        className="h-full"
                      />
                    </div>
                  )}
                </div>
              </div>
            ) : selectedTab === 'globals' ? (
              <div className="space-y-3 flex-1 flex flex-col min-h-0">
                <div className="px-3 py-2 rounded bg-subtle/60 border border-line text-[11px] text-amber-500">
                  全局变量跟环境变量作用域不同。全局变量不受当前环境的影响，只要是在同一个项目下，该变量都会生效。环境变量和全局变量的调用方法都是一样的 &#123;&#123;变量名&#125;&#125;
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-gray-500" />
                    <input
                      type="text"
                      value={varSearch}
                      onChange={(e) => setVarSearch(e.target.value)}
                      placeholder="搜索变量名、描述"
                      className="w-full bg-surface border border-line rounded-lg pl-8 pr-3 py-1.5 text-xs text-foreground focus:outline-none focus:border-accent"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowDescription((prev) => !prev)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-subtle hover:bg-hover border border-line text-gray-400 hover:text-foreground text-[11px] transition cursor-pointer shrink-0"
                  >
                    <FileText className="w-3 h-3" />
                    <span>{showDescription ? '隐藏说明' : '显示说明'}</span>
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto">
                  <KeyValueTable
                    items={qSearch ? filterVars(currentGlobals.vars) : (currentGlobals.vars || [])}
                    onChange={(vars) => {
                      if (qSearch) return;
                      setCurrentGlobals({ ...currentGlobals, vars });
                    }}
                    availableVars={modalAvailableVars}
                    keyPlaceholder="变量名"
                    valuePlaceholder="变量值"
                    showType={false}
                    showRequired={false}
                    showDescription={showDescription}
                  />
                </div>
              </div>
            ) : currentEditEnv ? (
              <div className="space-y-3 flex-1 flex flex-col min-h-0">
                <div className="px-3 py-2 rounded bg-subtle/60 border border-line text-[11px] text-amber-500">
                  您可以在请求参数或者接口URL中引用环境变量，引用方法：&#123;&#123; 变量名 &#125;&#125;
                </div>

                <div>
                  <label className="block text-gray-400 font-medium mb-1 text-xs">环境名称</label>
                  <input
                    type="text"
                    value={typeof currentEditEnv.name === 'string' ? currentEditEnv.name : ''}
                    onChange={(e) => setCurrentEditEnv({ ...currentEditEnv, name: e.target.value })}
                    className="w-full bg-surface border border-line rounded-lg px-3 py-1.5 text-foreground focus:outline-none focus:border-accent font-medium text-xs"
                    placeholder="环境名称"
                  />
                </div>

                {/* 服务（前置URL） Table */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-foreground">服务（前置URL）</span>
                    <button
                      type="button"
                      onClick={addEnvService}
                      className="text-emerald-400 hover:underline font-medium flex items-center gap-1 text-xs cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>添加服务</span>
                    </button>
                  </div>
                  <div className="border border-line rounded-lg overflow-hidden bg-surface">
                    <div className="grid grid-cols-[minmax(110px,28%)_1fr_76px] bg-subtle px-3 py-1.5 text-[11px] text-gray-400 font-semibold border-b border-line">
                      <span>服务名</span>
                      <span>前置URL</span>
                      <span className="text-right">操作</span>
                    </div>
                    <div className="divide-y divide-line">
                      {envServices.map((srv, idx) => (
                        <div key={srv.service_id || idx} className="grid grid-cols-[minmax(110px,28%)_1fr_76px] items-center px-3 py-1.5 gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <input
                              type="text"
                              value={srv.name}
                              onChange={(e) => updateEnvService(idx, { name: e.target.value })}
                              className="w-full bg-transparent text-foreground text-xs focus:outline-none"
                            />
                            {srv.is_default && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-subtle text-gray-400 shrink-0">默认</span>
                            )}
                          </div>
                          <input
                            type="text"
                            value={srv.pre_url}
                            onChange={(e) => updateEnvService(idx, { pre_url: e.target.value })}
                            placeholder="http://127.0.0.1:8000"
                            className="w-full bg-transparent text-foreground font-mono text-xs focus:outline-none"
                          />
                          <div className="flex items-center justify-end gap-1">
                            {!srv.is_default && (
                              <button
                                type="button"
                                onClick={() => updateEnvService(idx, { is_default: true })}
                                className="p-1 text-gray-400 hover:text-accent"
                                title="设为默认服务"
                              >
                                <Check className="w-3 h-3" />
                              </button>
                            )}
                            {envServices.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeEnvService(idx)}
                                className="p-1 text-gray-400 hover:text-rose-400"
                                title="删除服务"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Environment Variables */}
                <div className="flex-1 flex flex-col min-h-0">
                  <div className="text-foreground font-semibold mb-1.5 flex items-center justify-between gap-2 text-xs">
                    <span>环境变量</span>
                    <div className="relative flex-1 max-w-[240px]">
                      <Search className="w-3 h-3 absolute left-2.5 top-1.5 text-gray-500" />
                      <input
                        type="text"
                        value={varSearch}
                        onChange={(e) => setVarSearch(e.target.value)}
                        placeholder="搜索变量名、描述"
                        className="w-full bg-surface border border-line rounded pl-7 pr-2 py-1 text-[11px] text-foreground focus:outline-none focus:border-accent"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowDescription((prev) => !prev)}
                      className="flex items-center gap-1 px-2 py-1 rounded bg-subtle hover:bg-hover border border-line text-gray-400 hover:text-foreground text-[11px] transition cursor-pointer shrink-0"
                    >
                      <FileText className="w-3 h-3" />
                      <span>{showDescription ? '隐藏说明' : '显示说明'}</span>
                    </button>
                  </div>
                  <div className="flex-1 overflow-y-auto">
                    <KeyValueTable
                      items={qSearch ? filterVars(currentEditEnv.list) : (currentEditEnv.list || [])}
                      onChange={(list) => {
                        if (qSearch) return;
                        setCurrentEditEnv({ ...currentEditEnv, list });
                      }}
                      availableVars={modalAvailableVars}
                      keyPlaceholder="变量名"
                      valuePlaceholder="变量值"
                      showType={false}
                      showRequired={false}
                      showDescription={showDescription}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-gray-500">
                请在左侧选择或新建环境
              </div>
            )}

            {/* Bottom Actions */}
            <div className="flex items-center justify-between border-t border-line pt-3 mt-3 shrink-0">
              {!isGlobalScopeTab && currentEditEnv ? (
                <button
                  type="button"
                  onClick={handleDelete}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 transition font-medium cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>删除此环境</span>
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSave(true)}
                  className="px-4 py-1.5 rounded-lg border border-line bg-surface hover:bg-hover text-foreground font-semibold transition cursor-pointer"
                >
                  保存并关闭
                </button>
                <button
                  type="button"
                  onClick={() => handleSave(false)}
                  className="flex items-center gap-1.5 px-5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white font-bold transition shadow-xs cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>保存</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
