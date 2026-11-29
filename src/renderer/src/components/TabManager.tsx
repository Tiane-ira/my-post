import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Plus,
  Folder,
  Save,
  XCircle,
  ArrowRight,
  ArrowLeft,
  Trash2,
  Radio,
  Zap,
  PanelLeftOpen,
  MoreHorizontal,
  Globe,
  Eye,
  ChevronDown,
  Edit3,
  Check,
  Copy,
  FolderOpen,
} from 'lucide-react';
import { EnvironmentInfo, GlobalParams, HttpMethod } from '../../../common/types';

export interface TabItem {
  id: string;
  name: string;
  method?: HttpMethod | '';
  type?: 'api' | 'folder' | 'sse' | 'websocket';
  isDirty?: boolean;
}

interface TabManagerProps {
  tabs: TabItem[];
  activeTabId: string | null;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string, e: React.MouseEvent) => void;
  onNewTab: (type?: 'api' | 'sse' | 'websocket') => void;
  onSaveAll?: () => void;
  onCloseOthers?: (id: string) => void;
  onCloseRight?: (id: string) => void;
  onCloseLeft?: (id: string) => void;
  onCloseAll?: () => void;
  isSidebarCollapsed?: boolean;
  onExpandSidebar?: () => void;
  envs?: EnvironmentInfo[];
  currentEnv?: EnvironmentInfo | null;
  globalParams?: GlobalParams;
  onSelectEnv?: (e: EnvironmentInfo | null) => void;
  onOpenEnvModal?: (targetEnvId?: string) => void;
}

interface TabContextMenuState {
  x: number;
  y: number;
  tabId: string | null;
}

export const TabManager: React.FC<TabManagerProps> = ({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onNewTab,
  onSaveAll,
  onCloseOthers,
  onCloseRight,
  onCloseLeft,
  onCloseAll,
  isSidebarCollapsed = false,
  onExpandSidebar,
  envs = [],
  currentEnv = null,
  globalParams,
  onSelectEnv,
  onOpenEnvModal,
}) => {
  const [contextMenu, setContextMenu] = useState<TabContextMenuState | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [envDropdown, setEnvDropdown] = useState(false);
  const [quickLookOpen, setQuickLookOpen] = useState(false);
  const [copiedVarKey, setCopiedVarKey] = useState<string | null>(null);

  const tabScrollRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const envDropdownRef = useRef<HTMLDivElement>(null);
  const quickLookRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      setContextMenu(null);
      const target = e.target as Node | null;
      if (moreMenuRef.current && target && !moreMenuRef.current.contains(target)) {
        setMoreMenuOpen(false);
      }
      if (envDropdownRef.current && target && !envDropdownRef.current.contains(target)) {
        setEnvDropdown(false);
      }
      if (quickLookRef.current && target && !quickLookRef.current.contains(target)) {
        setQuickLookOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
        setMoreMenuOpen(false);
        setEnvDropdown(false);
        setQuickLookOpen(false);
      }
    };
    window.addEventListener('click', handleGlobalClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('click', handleGlobalClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleCopyVar = (key: string) => {
    navigator.clipboard?.writeText(`{{${key}}}`);
    setCopiedVarKey(key);
    setTimeout(() => setCopiedVarKey(null), 1500);
  };

  const handleTabContextMenu = (e: React.MouseEvent, tabId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 175;
    const menuHeight = 230;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 8);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 8);
    setContextMenu({ x, y, tabId });
  };

  const handleEmptyBarContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const menuWidth = 175;
    const menuHeight = 130;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 8);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 8);
    setContextMenu({ x, y, tabId: null });
  };

  const getMethodColor = (m?: HttpMethod | '') => {
    switch (m) {
      case 'GET': return 'text-emerald-400';
      case 'POST': return 'text-amber-400';
      case 'PUT': return 'text-blue-400';
      case 'DELETE': return 'text-rose-400';
      case 'PATCH': return 'text-purple-400';
      default: return 'text-gray-400';
    }
  };

  const currentTabIdx = contextMenu?.tabId ? tabs.findIndex((t) => t.id === contextMenu.tabId) : -1;
  const isFirstTab = currentTabIdx === 0;
  const isLastTab = currentTabIdx === tabs.length - 1;
  const isSingleTab = tabs.length <= 1;

  return (
    <div
      onContextMenu={handleEmptyBarContextMenu}
      className="h-9 bg-subtle border-b border-line flex items-center justify-between px-1.5 select-none relative shrink-0"
    >
      {/* Left: Tab Strip (mouse-wheel horizontal scroll) */}
      <div
        ref={tabScrollRef}
        onWheel={(e) => {
          if (tabScrollRef.current && Math.abs(e.deltaY) > 0) {
            tabScrollRef.current.scrollLeft += e.deltaY;
          }
        }}
        className="flex items-center gap-1 flex-1 min-w-0 overflow-x-auto no-scrollbar pr-2"
      >
        {isSidebarCollapsed && onExpandSidebar && (
          <button
            type="button"
            onClick={onExpandSidebar}
            className="p-1.5 mr-0.5 rounded hover:bg-hover border border-line text-gray-400 hover:text-accent transition shrink-0 flex items-center justify-center group"
            title="展开接口列表栏 (Ctrl+B)"
          >
            <PanelLeftOpen className="w-3.5 h-3.5 text-accent group-hover:scale-110 transition-transform" />
          </button>
        )}
        {tabs.map((tab, index) => {
          const isActive = tab.id === activeTabId;
          return (
            <div
              key={`${tab.id}-${index}`}
              onClick={() => onSelectTab(tab.id)}
              onContextMenu={(e) => handleTabContextMenu(e, tab.id)}
              className={`group flex items-center gap-2 px-3 py-1.5 rounded-t-md text-xs cursor-pointer border-t-2 transition max-w-[190px] shrink-0 ${
                isActive
                  ? 'bg-surface border-accent text-foreground font-medium shadow-xs'
                  : 'border-transparent text-gray-400 hover:text-foreground hover:bg-hover'
              }`}
            >
              {tab.type === 'folder' ? (
                <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : tab.type === 'sse' ? (
                <span className="text-[10px] font-bold text-blue-400 bg-blue-400/10 px-1 rounded shrink-0 font-mono">
                  SSE
                </span>
              ) : tab.type === 'websocket' ? (
                <span className="text-[10px] font-bold text-teal-400 bg-teal-400/10 px-1 rounded shrink-0 font-mono">
                  WS
                </span>
              ) : !tab.method ? (
                <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : (
                <span className={`text-[10px] font-bold shrink-0 ${getMethodColor(tab.method)} font-mono`}>
                  {tab.method}
                </span>
              )}
              <span className="truncate flex-1" title={tab.name}>
                {tab.name || '未命名'}
              </span>

              {/* Dirty indicator or Close button */}
              <div className="flex items-center justify-center w-4 h-4 shrink-0">
                {tab.isDirty ? (
                  <span
                    onClick={(e) => onCloseTab(tab.id, e)}
                    className="w-2 h-2 rounded-full bg-rose-400 group-hover:hidden"
                    title="有未保存修改"
                  />
                ) : null}
                <button
                  type="button"
                  onClick={(e) => onCloseTab(tab.id, e)}
                  className={`p-0.5 rounded-full hover:bg-hover text-gray-400 hover:text-foreground ${
                    tab.isDirty ? 'hidden group-hover:flex' : 'flex'
                  }`}
                  title="关闭标签"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => onNewTab('api')}
          className="p-1.5 ml-0.5 rounded hover:bg-hover text-gray-400 hover:text-foreground transition shrink-0"
          title="新建空白请求标签 (Ctrl+T)"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        {/* More actions menu (⋯) */}
        {tabs.length > 0 && (
          <div className="relative shrink-0" ref={moreMenuRef}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMoreMenuOpen(!moreMenuOpen);
                setEnvDropdown(false);
                setQuickLookOpen(false);
              }}
              className="p-1.5 rounded hover:bg-hover text-gray-400 hover:text-foreground transition"
              title="更多标签操作"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>

            {moreMenuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute left-0 top-full mt-1 w-44 bg-surface border border-line rounded-lg shadow-2xl py-1 text-xs text-foreground z-50"
              >
                {onSaveAll && (
                  <button
                    type="button"
                    onClick={() => {
                      onSaveAll();
                      setMoreMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-hover flex items-center gap-2 transition"
                  >
                    <Save className="w-3.5 h-3.5 text-emerald-400" />
                    <span>全部保存</span>
                  </button>
                )}
                {activeTabId && onCloseOthers && (
                  <button
                    type="button"
                    disabled={tabs.length <= 1}
                    onClick={() => {
                      onCloseOthers(activeTabId);
                      setMoreMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-hover disabled:opacity-40 flex items-center gap-2 transition"
                  >
                    <XCircle className="w-3.5 h-3.5 text-amber-400" />
                    <span>关闭其他</span>
                  </button>
                )}
                {activeTabId && onCloseRight && (
                  <button
                    type="button"
                    disabled={tabs.findIndex((t) => t.id === activeTabId) === tabs.length - 1}
                    onClick={() => {
                      onCloseRight(activeTabId);
                      setMoreMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-hover disabled:opacity-40 flex items-center gap-2 transition"
                  >
                    <ArrowRight className="w-3.5 h-3.5 text-blue-400" />
                    <span>关闭右侧</span>
                  </button>
                )}
                {activeTabId && onCloseLeft && (
                  <button
                    type="button"
                    disabled={tabs.findIndex((t) => t.id === activeTabId) <= 0}
                    onClick={() => {
                      onCloseLeft(activeTabId);
                      setMoreMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-hover disabled:opacity-40 flex items-center gap-2 transition"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 text-purple-400" />
                    <span>关闭左侧</span>
                  </button>
                )}
                {onCloseAll && (
                  <>
                    <div className="h-[1px] bg-line my-1" />
                    <button
                      type="button"
                      onClick={() => {
                        onCloseAll();
                        setMoreMenuOpen(false);
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-rose-500/15 text-rose-400 flex items-center gap-2 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>关闭全部</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right: Environment Selector + Quick Look (👁) */}
      {(onSelectEnv || onOpenEnvModal) && (
        <div className="flex items-center gap-1 pl-2 border-l border-line shrink-0">
          <div className="relative" ref={envDropdownRef}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setEnvDropdown(!envDropdown);
                setQuickLookOpen(false);
                setMoreMenuOpen(false);
              }}
              className="flex items-center gap-1.5 px-2 py-1 rounded bg-surface hover:bg-hover border border-line text-foreground text-xs transition cursor-pointer"
              title="切换当前运行环境"
            >
              <span className="w-4 h-4 rounded bg-blue-400/15 text-blue-400 text-[10px] font-bold flex items-center justify-center shrink-0">
                {currentEnv?.name ? currentEnv.name.slice(0, 1) : '无'}
              </span>
              <span className="max-w-[110px] truncate font-medium">
                {currentEnv ? currentEnv.name : '无环境'}
              </span>
              <ChevronDown className="w-3 h-3 text-gray-400" />
            </button>

            {envDropdown && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-full mt-1.5 w-56 bg-surface border border-line rounded-lg shadow-2xl py-1 z-50"
              >
                <div className="px-3 py-1.5 text-[10px] text-gray-500 font-semibold border-b border-line">
                  选择当前运行环境
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectEnv?.(null);
                    setEnvDropdown(false);
                  }}
                  className={`w-full text-left px-3 py-1.5 text-xs hover:bg-hover flex items-center justify-between ${
                    !currentEnv ? 'text-accent font-bold bg-accent/10' : 'text-foreground'
                  }`}
                >
                  <span>无环境</span>
                  {!currentEnv && <Check className="w-3.5 h-3.5 text-accent" />}
                </button>
                {(envs || []).map((env) => (
                  <div
                    key={env.env_id}
                    onClick={() => {
                      onSelectEnv?.(env);
                      setEnvDropdown(false);
                    }}
                    className={`w-full px-3 py-1.5 text-xs hover:bg-hover flex items-center justify-between group cursor-pointer transition ${
                      currentEnv?.env_id === env.env_id
                        ? 'text-accent font-bold bg-accent/10'
                        : 'text-foreground'
                    }`}
                  >
                    <span className="truncate flex-1 pr-2">{env.name}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onOpenEnvModal && (
                        <button
                          type="button"
                          title="编辑此环境"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEnvDropdown(false);
                            onOpenEnvModal(env.env_id);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-hover text-gray-400 hover:text-accent transition"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                      )}
                      {currentEnv?.env_id === env.env_id && (
                        <Check className="w-3.5 h-3.5 text-accent" />
                      )}
                    </div>
                  </div>
                ))}
                {onOpenEnvModal && (
                  <div className="border-t border-line pt-1 mt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEnvDropdown(false);
                        onOpenEnvModal(currentEnv?.env_id);
                      }}
                      className="w-full text-left px-3 py-1.5 text-xs text-accent hover:bg-accent/10 flex items-center gap-1.5 font-medium"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>环境与全局变量配置</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="relative" ref={quickLookRef}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setQuickLookOpen(!quickLookOpen);
                setEnvDropdown(false);
                setMoreMenuOpen(false);
              }}
              className={`p-1.5 rounded bg-surface hover:bg-hover border border-line transition cursor-pointer ${
                quickLookOpen ? 'text-accent border-accent bg-accent/10' : 'text-gray-400 hover:text-foreground'
              }`}
              title="快速查看环境变量与全局变量"
            >
              <Eye className="w-3.5 h-3.5" />
            </button>

            {quickLookOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-full mt-1.5 w-72 bg-surface border border-line rounded-xl shadow-2xl p-3 z-50 text-xs animate-in fade-in duration-150"
              >
                <div className="flex items-center justify-between border-b border-line pb-2 mb-2">
                  <div className="font-bold text-foreground flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-accent" />
                    <span>当前变量清单 (Quick Look)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuickLookOpen(false)}
                    className="text-gray-400 hover:text-foreground"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>

                <div className="space-y-3 max-h-72 overflow-y-auto">
                  <div>
                    <div className="text-[10px] text-gray-400 font-semibold mb-1">
                      当前环境：<span className="text-blue-400">{currentEnv?.name || '未选择环境'}</span>
                    </div>
                    {currentEnv?.pre_url && (
                      <div className="text-[11px] font-mono bg-subtle px-2 py-1 rounded text-emerald-400 truncate border border-line">
                        baseUrl: {currentEnv.pre_url}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="text-[10px] text-gray-400 font-semibold mb-1 flex items-center justify-between">
                      <span>环境变量 ({currentEnv?.list?.length || 0})</span>
                      <span className="text-[9px] text-gray-500">点击复制 &#123;&#123;key&#125;&#125;</span>
                    </div>
                    {Array.isArray(currentEnv?.list) && currentEnv.list.filter(Boolean).length > 0 ? (
                      <div className="space-y-1">
                        {currentEnv.list.filter(Boolean).map((v, idx) => (
                          <div
                            key={v.param_id || v.key || `env-var-${idx}`}
                            onClick={() => v.key && handleCopyVar(String(v.key))}
                            className="flex items-center justify-between px-2 py-1 rounded bg-subtle hover:bg-hover cursor-pointer transition border border-line"
                          >
                            <span className="font-mono text-amber-400 truncate max-w-[100px]">{String(v.key || '-')}</span>
                            <span className="font-mono text-gray-400 truncate max-w-[120px] text-[11px]">
                              {String(v.value || '(空)')}
                            </span>
                            {copiedVarKey === v.key ? (
                              <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                            ) : (
                              <Copy className="w-3 h-3 text-gray-500 shrink-0" />
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[10px] text-gray-500 py-0.5">无环境变量</div>
                    )}
                  </div>

                  <div>
                    <div className="text-[10px] text-gray-400 font-semibold mb-1 flex items-center justify-between">
                      <span>全局变量 ({Array.isArray(globalParams?.vars) ? globalParams.vars.filter(Boolean).length : 0})</span>
                    </div>
                    {Array.isArray(globalParams?.vars) && globalParams.vars.filter(Boolean).length > 0 ? (
                      <div className="space-y-1">
                        {globalParams.vars.filter(Boolean).map((v, idx) => (
                          <div
                            key={v.param_id || v.key || `global-var-${idx}`}
                            onClick={() => v.key && handleCopyVar(String(v.key))}
                            className="flex items-center justify-between px-2 py-1 rounded bg-subtle hover:bg-hover cursor-pointer transition border border-line"
                          >
                            <span className="font-mono text-blue-400 truncate max-w-[100px]">{String(v.key || '-')}</span>
                            <span className="font-mono text-gray-400 truncate max-w-[120px] text-[11px]">
                              {String(v.value || '(空)')}
                            </span>
                            {copiedVarKey === v.key ? (
                              <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                            ) : (
                              <Copy className="w-3 h-3 text-gray-500 shrink-0" />
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[10px] text-gray-500 py-0.5">无全局变量</div>
                    )}
                  </div>
                </div>

                {onOpenEnvModal && (
                  <div className="pt-2 mt-2 border-t border-line">
                    <button
                      type="button"
                      onClick={() => {
                        setQuickLookOpen(false);
                        onOpenEnvModal(currentEnv?.env_id);
                      }}
                      className="w-full py-1 text-center text-accent hover:underline font-medium text-[11px]"
                    >
                      打开环境与变量配置...
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab Context Menu */}
      {contextMenu &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              top: `${contextMenu.y}px`,
              left: `${contextMenu.x}px`,
              zIndex: 9999,
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-48 bg-surface border border-line rounded-lg shadow-2xl py-1 text-xs text-gray-200 animate-in fade-in zoom-in-95 duration-100 select-none"
          >
            {contextMenu.tabId ? (
              <>
                {onSaveAll && (
                  <button
                    type="button"
                    onClick={() => {
                      onSaveAll();
                      setContextMenu(null);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-hover flex items-center justify-between text-gray-200 transition"
                  >
                    <div className="flex items-center gap-2">
                      <Save className="w-3.5 h-3.5 text-emerald-400" />
                      <span>全部保存</span>
                    </div>
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    if (contextMenu.tabId) {
                      onCloseTab(contextMenu.tabId, e);
                    }
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-hover flex items-center gap-2 text-gray-200 transition"
                >
                  <X className="w-3.5 h-3.5 text-gray-400" />
                  <span>关闭</span>
                </button>
                <button
                  type="button"
                  disabled={isSingleTab}
                  onClick={() => {
                    if (contextMenu.tabId && onCloseOthers) {
                      onCloseOthers(contextMenu.tabId);
                    }
                    setContextMenu(null);
                  }}
                  className={`w-full text-left px-3 py-1.5 flex items-center gap-2 transition ${
                    isSingleTab
                      ? 'text-gray-600 cursor-not-allowed'
                      : 'hover:bg-hover text-gray-200'
                  }`}
                >
                  <XCircle className="w-3.5 h-3.5 text-amber-400" />
                  <span>关闭其他标签</span>
                </button>
                <button
                  type="button"
                  disabled={isLastTab}
                  onClick={() => {
                    if (contextMenu.tabId && onCloseRight) {
                      onCloseRight(contextMenu.tabId);
                    }
                    setContextMenu(null);
                  }}
                  className={`w-full text-left px-3 py-1.5 flex items-center gap-2 transition ${
                    isLastTab
                      ? 'text-gray-600 cursor-not-allowed'
                      : 'hover:bg-hover text-gray-200'
                  }`}
                >
                  <ArrowRight className="w-3.5 h-3.5 text-blue-400" />
                  <span>关闭右侧标签</span>
                </button>
                <button
                  type="button"
                  disabled={isFirstTab}
                  onClick={() => {
                    if (contextMenu.tabId && onCloseLeft) {
                      onCloseLeft(contextMenu.tabId);
                    }
                    setContextMenu(null);
                  }}
                  className={`w-full text-left px-3 py-1.5 flex items-center gap-2 transition ${
                    isFirstTab
                      ? 'text-gray-600 cursor-not-allowed'
                      : 'hover:bg-hover text-gray-200'
                  }`}
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-purple-400" />
                  <span>关闭左侧标签</span>
                </button>
                <div className="h-[1px] bg-line my-1" />
                {onCloseAll && (
                  <button
                    type="button"
                    onClick={() => {
                      onCloseAll();
                      setContextMenu(null);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-rose-500/20 flex items-center gap-2 text-rose-400 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>关闭全部</span>
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onNewTab('api');
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-hover flex items-center gap-2 text-gray-200 transition"
                >
                  <Plus className="w-3.5 h-3.5 text-accent" />
                  <span>新建 HTTP 请求</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onNewTab('sse');
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-hover flex items-center gap-2 text-gray-200 transition"
                >
                  <Radio className="w-3.5 h-3.5 text-sky-400" />
                  <span>新建 SSE 请求</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onNewTab('websocket');
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-hover flex items-center gap-2 text-gray-200 transition"
                >
                  <Zap className="w-3.5 h-3.5 text-teal-400" />
                  <span>新建 WebSocket</span>
                </button>
                {onSaveAll && (
                  <button
                    type="button"
                    onClick={() => {
                      onSaveAll();
                      setContextMenu(null);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-hover flex items-center gap-2 text-gray-200 transition"
                  >
                    <Save className="w-3.5 h-3.5 text-emerald-400" />
                    <span>全部保存</span>
                  </button>
                )}
                {onCloseAll && tabs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onCloseAll();
                      setContextMenu(null);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-rose-500/20 flex items-center gap-2 text-rose-400 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>关闭全部</span>
                  </button>
                )}
              </>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
