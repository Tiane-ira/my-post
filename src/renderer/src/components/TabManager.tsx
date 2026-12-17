import React, { useState, useEffect, useRef, useCallback } from 'react';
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
  Eye,
  ChevronDown,
  Edit3,
  Check,
  Copy,
  FolderOpen,
} from 'lucide-react';
import { EnvironmentInfo, GlobalParams, HttpMethod, KeyValueItem } from '../../../common/types';

export interface TabItem {
  id: string;
  name: string;
  method?: HttpMethod | '';
  type?: 'api' | 'folder' | 'sse' | 'websocket';
  isDirty?: boolean;
}

export interface HiddenTabEntry {
  tab: TabItem;
  side: 'left' | 'right';
}

export interface TabRectSnapshot {
  id: string;
  left: number;
  right: number;
}

export function computeHiddenTabs(
  tabs: TabItem[],
  containerRect: { left: number; right: number },
  tabRects: TabRectSnapshot[],
  tolerancePx: number = 2
): HiddenTabEntry[] {
  if (tabs.length === 0 || tabRects.length === 0) return [];
  const rectMap = new Map<string, TabRectSnapshot>();
  for (const rect of tabRects) {
    rectMap.set(rect.id, rect);
  }

  const hidden: HiddenTabEntry[] = [];
  for (const tab of tabs) {
    const rect = rectMap.get(tab.id);
    if (!rect) continue;
    if (rect.left < containerRect.left - tolerancePx) {
      hidden.push({ tab, side: 'left' });
    } else if (rect.right > containerRect.right + tolerancePx) {
      hidden.push({ tab, side: 'right' });
    }
  }
  return hidden;
}

function areHiddenTabListsEqual(a: HiddenTabEntry[], b: HiddenTabEntry[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].tab.id !== b[i].tab.id || a[i].side !== b[i].side || a[i].tab !== b[i].tab) {
      return false;
    }
  }
  return true;
}

export function updateVariableValue(
  list: KeyValueItem[] | undefined,
  index: number,
  nextValue: string
): KeyValueItem[] | null {
  if (!Array.isArray(list) || index < 0 || index >= list.length || !list[index]) {
    return null;
  }
  const current = String(list[index].value ?? '');
  if (current === nextValue) {
    return null;
  }
  return list.map((item, idx) => (idx === index ? { ...item, value: nextValue } : item));
}

interface TabManagerProps {
  tabs: TabItem[];
  activeTabId: string | null;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string, e: React.MouseEvent) => void;
  onNewTab?: (type?: 'api' | 'sse' | 'websocket') => void;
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
  onSaveEnv?: (env: EnvironmentInfo) => void | Promise<void>;
  onSaveGlobalParams?: (params: GlobalParams) => void | Promise<void>;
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
  onSaveEnv,
  onSaveGlobalParams,
  onOpenEnvModal,
}) => {
  const [contextMenu, setContextMenu] = useState<TabContextMenuState | null>(null);
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const [hiddenTabs, setHiddenTabs] = useState<HiddenTabEntry[]>([]);
  const [envDropdown, setEnvDropdown] = useState(false);
  const [quickLookOpen, setQuickLookOpen] = useState(false);
  const [copiedVarKey, setCopiedVarKey] = useState<string | null>(null);
  const [varDrafts, setVarDrafts] = useState<Record<string, string>>({});
  const [savedVarField, setSavedVarField] = useState<string | null>(null);
  const cancelledVarFieldRef = useRef<string | null>(null);
  const savedVarTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const tabScrollRef = useRef<HTMLDivElement>(null);
  const tabItemRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const overflowMenuRef = useRef<HTMLDivElement>(null);
  const envDropdownRef = useRef<HTMLDivElement>(null);
  const quickLookRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  const updateHiddenTabs = useCallback(() => {
    const container = tabScrollRef.current;
    if (!container) return;

    const currentTabs = tabsRef.current;
    if (currentTabs.length === 0 || container.scrollWidth <= container.clientWidth + 1) {
      setHiddenTabs((prev) => (prev.length === 0 ? prev : []));
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const snapshots: TabRectSnapshot[] = [];
    for (const tab of currentTabs) {
      const node = tabItemRefs.current.get(tab.id);
      if (!node) continue;
      const rect = node.getBoundingClientRect();
      snapshots.push({ id: tab.id, left: rect.left, right: rect.right });
    }

    const next = computeHiddenTabs(
      currentTabs,
      { left: containerRect.left, right: containerRect.right },
      snapshots
    );
    setHiddenTabs((prev) => (areHiddenTabListsEqual(prev, next) ? prev : next));
  }, []);

  const scrollTabIntoView = useCallback((tabId: string, behavior: ScrollBehavior = 'smooth') => {
    const container = tabScrollRef.current;
    const node = tabItemRefs.current.get(tabId);
    if (!container || !node) return;

    const containerRect = container.getBoundingClientRect();
    const nodeRect = node.getBoundingClientRect();
    if (nodeRect.left < containerRect.left || nodeRect.right > containerRect.right) {
      node.scrollIntoView({ behavior, block: 'nearest', inline: 'nearest' });
    }
  }, []);

  // Recompute overflowed tabs on resize (window or sidebar resize) and wheel scroll
  useEffect(() => {
    const container = tabScrollRef.current;
    if (!container) return;

    const handleWheel = (e: WheelEvent) => {
      if (container.scrollWidth <= container.clientWidth + 1) return;
      if (Math.abs(e.deltaY) >= Math.abs(e.deltaX) && e.deltaY !== 0) {
        e.preventDefault();
        container.scrollLeft += e.deltaY;
        updateHiddenTabs();
      }
    };

    container.addEventListener('wheel', handleWheel, { passive: false });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        updateHiddenTabs();
      });
      resizeObserver.observe(container);
    }

    window.addEventListener('resize', updateHiddenTabs);
    return () => {
      container.removeEventListener('wheel', handleWheel);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', updateHiddenTabs);
    };
  }, [updateHiddenTabs]);

  // Keep hidden tabs synchronized when tabs or sidebar state changes
  useEffect(() => {
    updateHiddenTabs();
    const rafId =
      typeof requestAnimationFrame !== 'undefined'
        ? requestAnimationFrame(() => updateHiddenTabs())
        : null;
    return () => {
      if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafId);
      }
    };
  }, [tabs, activeTabId, isSidebarCollapsed, updateHiddenTabs]);

  // Keep the active tab scrolled into view when switching active tab
  useEffect(() => {
    if (!activeTabId) return;
    scrollTabIntoView(activeTabId, 'smooth');
  }, [activeTabId, scrollTabIntoView]);

  // Auto-close overflow menu when all tabs fit again
  useEffect(() => {
    if (hiddenTabs.length === 0 && overflowMenuOpen) {
      setOverflowMenuOpen(false);
    }
  }, [hiddenTabs.length, overflowMenuOpen]);

  useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      setContextMenu(null);
      const target = e.target as Node | null;
      if (overflowMenuRef.current && target && !overflowMenuRef.current.contains(target)) {
        setOverflowMenuOpen(false);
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
        const activeEl = document.activeElement;
        if (activeEl instanceof HTMLInputElement && quickLookRef.current?.contains(activeEl)) {
          return;
        }
        setContextMenu(null);
        setOverflowMenuOpen(false);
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

  useEffect(() => {
    setVarDrafts({});
  }, [currentEnv?.env_id, quickLookOpen]);

  useEffect(() => {
    return () => {
      if (savedVarTimerRef.current) {
        clearTimeout(savedVarTimerRef.current);
      }
    };
  }, []);

  const flashSavedVar = (fieldKey: string) => {
    setSavedVarField(fieldKey);
    if (savedVarTimerRef.current) {
      clearTimeout(savedVarTimerRef.current);
    }
    savedVarTimerRef.current = setTimeout(() => {
      setSavedVarField((prev) => (prev === fieldKey ? null : prev));
    }, 1200);
  };

  const clearDraftIfUnchanged = (fieldKey: string, expectedValue?: string) => {
    setVarDrafts((prev) => {
      if (!(fieldKey in prev)) return prev;
      if (expectedValue !== undefined && prev[fieldKey] !== expectedValue) return prev;
      const next = { ...prev };
      delete next[fieldKey];
      return next;
    });
  };

  const commitQuickLookVar = async (scope: 'env' | 'global', index: number, rawValue: string) => {
    const fieldKey = `${scope}:${index}`;
    if (cancelledVarFieldRef.current === fieldKey) {
      cancelledVarFieldRef.current = null;
      clearDraftIfUnchanged(fieldKey);
      return;
    }

    if (scope === 'env' && currentEnv && onSaveEnv) {
      const nextList = updateVariableValue(currentEnv.list, index, rawValue);
      if (nextList) {
        try {
          await onSaveEnv({ ...currentEnv, list: nextList });
          flashSavedVar(fieldKey);
        } finally {
          clearDraftIfUnchanged(fieldKey, rawValue);
        }
        return;
      }
    } else if (scope === 'global' && globalParams && onSaveGlobalParams) {
      const nextVars = updateVariableValue(globalParams.vars, index, rawValue);
      if (nextVars) {
        try {
          await onSaveGlobalParams({ ...globalParams, vars: nextVars });
          flashSavedVar(fieldKey);
        } finally {
          clearDraftIfUnchanged(fieldKey, rawValue);
        }
        return;
      }
    }

    clearDraftIfUnchanged(fieldKey, rawValue);
  };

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

  const renderTabBadge = (tab: TabItem) => {
    if (tab.type === 'folder' || (!tab.method && tab.type !== 'sse' && tab.type !== 'websocket')) {
      return <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
    }
    if (tab.type === 'sse') {
      return (
        <span className="text-[10px] font-bold text-blue-400 bg-blue-400/10 px-1 rounded shrink-0 font-mono">
          SSE
        </span>
      );
    }
    if (tab.type === 'websocket') {
      return (
        <span className="text-[10px] font-bold text-teal-400 bg-teal-400/10 px-1 rounded shrink-0 font-mono">
          WS
        </span>
      );
    }
    return (
      <span className={`text-[10px] font-bold shrink-0 ${getMethodColor(tab.method)} font-mono`}>
        {tab.method}
      </span>
    );
  };

  const leftHiddenTabs = hiddenTabs.filter((entry) => entry.side === 'left');
  const rightHiddenTabs = hiddenTabs.filter((entry) => entry.side === 'right');
  const hasHiddenLeft = leftHiddenTabs.length > 0;
  const hasHiddenRight = rightHiddenTabs.length > 0;
  const showSideHeaders = hasHiddenLeft && hasHiddenRight;

  const renderHiddenTabRow = ({ tab, side }: HiddenTabEntry) => {
    const isActive = tab.id === activeTabId;
    return (
      <div
        key={`${side}-${tab.id}`}
        role="menuitem"
        tabIndex={0}
        onClick={() => {
          onSelectTab(tab.id);
          scrollTabIntoView(tab.id, 'smooth');
          setOverflowMenuOpen(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectTab(tab.id);
            scrollTabIntoView(tab.id, 'smooth');
            setOverflowMenuOpen(false);
          }
        }}
        className={`group flex items-center gap-2 px-2.5 py-1.5 mx-1 rounded-md text-xs cursor-pointer transition ${
          isActive
            ? 'bg-accent/12 text-accent font-medium'
            : 'text-foreground hover:bg-hover'
        }`}
      >
        {renderTabBadge(tab)}
        <span className="truncate flex-1 min-w-0" title={tab.name}>
          {tab.name || '未命名'}
        </span>
        <div className="flex items-center justify-center w-4 h-4 shrink-0">
          {tab.isDirty && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-rose-400 group-hover:hidden"
              title="有未保存修改"
            />
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCloseTab(tab.id, e);
            }}
            className={`p-0.5 rounded hover:bg-hover text-gray-400 hover:text-foreground transition ${
              tab.isDirty ? 'hidden group-hover:flex' : 'opacity-0 group-hover:opacity-100 flex'
            }`}
            title="关闭标签"
            aria-label={`关闭 ${tab.name || '未命名'}`}
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  const currentTabIdx = contextMenu?.tabId ? tabs.findIndex((t) => t.id === contextMenu.tabId) : -1;
  const isFirstTab = currentTabIdx === 0;
  const isLastTab = currentTabIdx === tabs.length - 1;
  const isSingleTab = tabs.length <= 1;

  return (
    <div
      onContextMenu={handleEmptyBarContextMenu}
      className="h-9 bg-subtle border-b border-line flex items-stretch justify-between px-1.5 select-none relative shrink-0"
    >
      {/* Collapsed Sidebar Expand Button (Pinned outside scrollable tab strip) */}
      {isSidebarCollapsed && onExpandSidebar && (
        <div className="flex items-center pr-1.5 shrink-0">
          <button
            type="button"
            onClick={onExpandSidebar}
            className="p-1.5 rounded-md hover:bg-hover border border-line text-gray-400 hover:text-accent transition flex items-center justify-center group cursor-pointer"
            title="展开接口列表栏 (Ctrl+B)"
            aria-label="展开接口列表栏"
          >
            <PanelLeftOpen className="w-3.5 h-3.5 text-accent group-hover:scale-110 transition-transform" />
          </button>
        </div>
      )}

      {/* Left: Scrollable Single-Row Tab Strip */}
      <div
        ref={tabScrollRef}
        role="tablist"
        aria-label="已打开的接口标签"
        onScroll={updateHiddenTabs}
        data-fade-start={hasHiddenLeft ? 'true' : 'false'}
        data-fade-end={hasHiddenRight ? 'true' : 'false'}
        className="tab-strip-scroller flex items-end gap-0.5 flex-1 min-w-0 overflow-x-auto no-scrollbar pt-1"
      >
        {tabs.map((tab, index) => {
          const isActive = tab.id === activeTabId;
          const nextTab = tabs[index + 1];
          const showDivider = !isActive && nextTab && nextTab.id !== activeTabId;
          return (
            <div
              key={tab.id}
              ref={(el) => {
                if (el) {
                  tabItemRefs.current.set(tab.id, el);
                } else {
                  tabItemRefs.current.delete(tab.id);
                }
              }}
              role="tab"
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              data-tab-id={tab.id}
              onClick={() => onSelectTab(tab.id)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onCloseTab(tab.id, e);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectTab(tab.id);
                }
              }}
              onContextMenu={(e) => handleTabContextMenu(e, tab.id)}
              className={`group relative flex items-center gap-1.5 h-[31px] px-2.5 rounded-t-md text-xs font-medium cursor-pointer border-t-2 border-x transition-colors min-w-[96px] max-w-[184px] shrink-0 focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2 ${
                isActive
                  ? 'bg-surface border-t-accent border-x-line text-foreground -mb-px z-10'
                  : 'bg-transparent border-transparent text-gray-400 hover:text-foreground hover:bg-hover/70'
              }`}
            >
              {renderTabBadge(tab)}
              <span className="truncate flex-1 min-w-0" title={tab.name}>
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
                  className={`p-0.5 rounded hover:bg-hover text-gray-400 hover:text-foreground transition ${
                    tab.isDirty
                      ? 'hidden group-hover:flex'
                      : isActive
                        ? 'flex'
                        : 'opacity-0 group-hover:opacity-100 flex'
                  }`}
                  title="关闭标签"
                  aria-label={`关闭 ${tab.name || '未命名'}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>

              {showDivider && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-0.5 top-2 bottom-2 w-px bg-line group-hover:opacity-0"
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Overflow Hidden Tabs Dropdown (auto-appears when tabs exceed single row, synced with wheel scroll) */}
      {hiddenTabs.length > 0 && (
        <div className="relative flex items-center pl-1.5 pr-0.5 shrink-0" ref={overflowMenuRef}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              updateHiddenTabs();
              setOverflowMenuOpen((prev) => !prev);
              setEnvDropdown(false);
              setQuickLookOpen(false);
            }}
            aria-label="展开被隐藏的标签"
            aria-haspopup="menu"
            aria-expanded={overflowMenuOpen}
            title="展开被隐藏的标签"
            className={`w-7 h-6 rounded-md border flex items-center justify-center transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-accent ${
              overflowMenuOpen
                ? 'bg-accent/15 border-accent text-accent shadow-inner translate-y-px'
                : 'bg-gradient-to-b from-surface to-subtle hover:from-hover hover:to-surface border-line-strong text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.14)] hover:border-accent/70 hover:text-accent active:translate-y-px active:shadow-inner'
            }`}
          >
            <ChevronDown
              strokeWidth={2.5}
              className={`w-4 h-4 transition-transform duration-150 ${
                overflowMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {overflowMenuOpen && (
            <div
              role="menu"
              aria-label="当前被隐藏的标签"
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 top-full mt-1 w-64 bg-surface border border-line rounded-lg shadow-2xl py-1 text-xs text-foreground z-50 flex flex-col overflow-hidden"
            >
              <div className="max-h-72 overflow-y-auto py-0.5 space-y-0.5">
                {showSideHeaders ? (
                  <>
                    {leftHiddenTabs.map(renderHiddenTabRow)}
                    <div className="h-px bg-line my-1 mx-2" />
                    {rightHiddenTabs.map(renderHiddenTabRow)}
                  </>
                ) : (
                  hiddenTabs.map(renderHiddenTabRow)
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Right: Environment Selector + Quick Look (👁) */}
      {(onSelectEnv || onOpenEnvModal) && (
        <div className="flex items-center gap-1 pl-2 ml-1 border-l border-line shrink-0">
          <div className="relative" ref={envDropdownRef}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setEnvDropdown(!envDropdown);
                setQuickLookOpen(false);
                setOverflowMenuOpen(false);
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
                setOverflowMenuOpen(false);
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
                className="absolute right-0 top-full mt-1.5 w-80 bg-surface border border-line rounded-xl shadow-2xl p-3 z-50 text-xs animate-in fade-in duration-150"
              >
                <div className="flex items-center justify-between border-b border-line pb-2 mb-2">
                  <div className="font-bold text-foreground flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-accent" />
                    <span>当前变量清单 (Quick Look)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuickLookOpen(false)}
                    className="text-gray-400 hover:text-foreground cursor-pointer"
                    aria-label="关闭变量清单"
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
                      <span>环境变量 ({Array.isArray(currentEnv?.list) ? currentEnv.list.filter(Boolean).length : 0})</span>
                      <span className="text-[9px] text-gray-500">失焦自动保存 · 点变量名复制</span>
                    </div>
                    {Array.isArray(currentEnv?.list) && currentEnv.list.filter(Boolean).length > 0 ? (
                      <div className="space-y-1">
                        {currentEnv.list
                          .map((v, realIdx) => ({ v, realIdx }))
                          .filter(({ v }) => Boolean(v))
                          .map(({ v, realIdx }) => {
                            const fieldKey = `env:${realIdx}`;
                            const displayVal =
                              fieldKey in varDrafts ? varDrafts[fieldKey] : String(v.value ?? '');
                            return (
                              <div
                                key={v.param_id || `${v.key || 'env-var'}-${realIdx}`}
                                className="flex items-center gap-1.5 px-2 py-1 rounded bg-subtle border border-line focus-within:border-accent/60 transition"
                              >
                                <button
                                  type="button"
                                  onClick={() => v.key && handleCopyVar(String(v.key))}
                                  className="font-mono text-amber-400 hover:underline truncate max-w-[96px] text-left shrink-0 cursor-pointer"
                                  title={v.key ? `点击复制 {{${v.key}}}` : undefined}
                                >
                                  {String(v.key || '-')}
                                </button>
                                {onSaveEnv ? (
                                  <input
                                    type="text"
                                    value={displayVal}
                                    placeholder="(空)"
                                    aria-label={`编辑环境变量 ${v.key || realIdx + 1}`}
                                    onChange={(e) => {
                                      const nextVal = e.target.value;
                                      setVarDrafts((prev) => ({ ...prev, [fieldKey]: nextVal }));
                                    }}
                                    onBlur={(e) => commitQuickLookVar('env', realIdx, e.currentTarget.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                        e.currentTarget.blur();
                                      } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        cancelledVarFieldRef.current = fieldKey;
                                        e.currentTarget.blur();
                                      }
                                    }}
                                    className="font-mono text-[11px] text-foreground placeholder-gray-500 bg-transparent hover:bg-canvas/70 focus:bg-canvas border border-transparent focus:border-accent rounded px-1.5 py-0.5 flex-1 min-w-0 focus:outline-none transition"
                                  />
                                ) : (
                                  <span className="font-mono text-gray-400 truncate flex-1 min-w-0 text-[11px]">
                                    {String(v.value || '(空)')}
                                  </span>
                                )}
                                {savedVarField === fieldKey ? (
                                  <span className="text-[10px] text-emerald-400 shrink-0 font-medium">
                                    已保存
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => v.key && handleCopyVar(String(v.key))}
                                    className="p-0.5 rounded hover:bg-hover text-gray-500 hover:text-foreground shrink-0 cursor-pointer transition"
                                    title={v.key ? `复制 {{${v.key}}}` : '复制变量'}
                                    aria-label={`复制环境变量 ${v.key || ''}`}
                                  >
                                    {copiedVarKey === v.key ? (
                                      <Check className="w-3 h-3 text-emerald-400" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                )}
                              </div>
                            );
                          })}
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
                        {globalParams.vars
                          .map((v, realIdx) => ({ v, realIdx }))
                          .filter(({ v }) => Boolean(v))
                          .map(({ v, realIdx }) => {
                            const fieldKey = `global:${realIdx}`;
                            const displayVal =
                              fieldKey in varDrafts ? varDrafts[fieldKey] : String(v.value ?? '');
                            return (
                              <div
                                key={v.param_id || `${v.key || 'global-var'}-${realIdx}`}
                                className="flex items-center gap-1.5 px-2 py-1 rounded bg-subtle border border-line focus-within:border-accent/60 transition"
                              >
                                <button
                                  type="button"
                                  onClick={() => v.key && handleCopyVar(String(v.key))}
                                  className="font-mono text-blue-400 hover:underline truncate max-w-[96px] text-left shrink-0 cursor-pointer"
                                  title={v.key ? `点击复制 {{${v.key}}}` : undefined}
                                >
                                  {String(v.key || '-')}
                                </button>
                                {onSaveGlobalParams ? (
                                  <input
                                    type="text"
                                    value={displayVal}
                                    placeholder="(空)"
                                    aria-label={`编辑全局变量 ${v.key || realIdx + 1}`}
                                    onChange={(e) => {
                                      const nextVal = e.target.value;
                                      setVarDrafts((prev) => ({ ...prev, [fieldKey]: nextVal }));
                                    }}
                                    onBlur={(e) => commitQuickLookVar('global', realIdx, e.currentTarget.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                        e.currentTarget.blur();
                                      } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        cancelledVarFieldRef.current = fieldKey;
                                        e.currentTarget.blur();
                                      }
                                    }}
                                    className="font-mono text-[11px] text-foreground placeholder-gray-500 bg-transparent hover:bg-canvas/70 focus:bg-canvas border border-transparent focus:border-accent rounded px-1.5 py-0.5 flex-1 min-w-0 focus:outline-none transition"
                                  />
                                ) : (
                                  <span className="font-mono text-gray-400 truncate flex-1 min-w-0 text-[11px]">
                                    {String(v.value || '(空)')}
                                  </span>
                                )}
                                {savedVarField === fieldKey ? (
                                  <span className="text-[10px] text-emerald-400 shrink-0 font-medium">
                                    已保存
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => v.key && handleCopyVar(String(v.key))}
                                    className="p-0.5 rounded hover:bg-hover text-gray-500 hover:text-foreground shrink-0 cursor-pointer transition"
                                    title={v.key ? `复制 {{${v.key}}}` : '复制变量'}
                                    aria-label={`复制全局变量 ${v.key || ''}`}
                                  >
                                    {copiedVarKey === v.key ? (
                                      <Check className="w-3 h-3 text-emerald-400" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                )}
                              </div>
                            );
                          })}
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
                {onNewTab && (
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
                  </>
                )}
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
