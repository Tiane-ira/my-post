import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Plug,
  Unplug,
  Send,
  Save,
  Trash2,
  Copy,
  Check,
  Search,
  ArrowDownToLine,
  Zap,
  Share2,
  Clock,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Filter,
  CheckCircle2,
  AlertCircle,
  Download,
  ArrowUpRight,
  ArrowDownLeft,
  Info,
  Radio,
  Code2,
  ListTree,
  X,
  BookmarkPlus,
  Globe,
  Activity,
  HardDrive,
  FileText,
  Folder,
} from 'lucide-react';
import { ApiDetail, ApiTreeNode, GlobalParams, KeyValueItem, WebSocketConfig } from '../../../common/types';
import { InheritedParamItem, ParamUtils } from '../../../common/paramUtils';
import { UrlUtils } from '../../../common/urlUtils';
import { DataImporters } from '../../../common/importers';
import { VariableItem, VariableInput } from './VariableInput';
import { KeyValueTable } from './KeyValueTable';
import { Tooltip } from './Tooltip';
import { useFeedback } from './FeedbackContext';
import { JsonCodeEditor } from './JsonCodeEditor';
import { CodeDrawer } from './CodeDrawer';
import { MoveToModal } from './MoveToModal';
import { formatResponseText } from '../../../common/responseFormatter';
import { encodeUtf8ToBase64 } from '../../../common/responseUtils';

export interface WsMessageItem {
  id: string;
  seq?: number;
  direction: 'send' | 'receive' | 'system';
  data: string;
  timestamp: number;
  timeStr: string;
  size: number;
  isJson: boolean;
  systemType?: 'connect' | 'disconnect' | 'error' | 'info';
}

/**
 * Format bytes into human-readable size string
 */
const formatSize = (bytes: number): string => {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

/**
 * Text highlighter for search query matches
 */
const renderHighlightedText = (text: string, query: string): React.ReactNode => {
  if (!query || !query.trim() || !text) return text;
  const q = query.trim();
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    const regex = new RegExp(`(${escaped})`, 'gi');
    const parts = text.split(regex);
    if (parts.length === 1) return text;
    return parts.map((part, i) =>
      part.toLowerCase() === q.toLowerCase() ? (
        <mark key={i} className="bg-amber-400/35 text-amber-200 px-0.5 rounded font-medium">
          {part}
        </mark>
      ) : (
        part
      )
    );
  } catch {
    return text;
  }
};

interface WebSocketWorkbenchProps {
  api: ApiDetail;
  availableVars?: Record<string, VariableItem>;
  onChange: (updated: ApiDetail) => void;
  onSave: () => void;
  onSaveAs?: () => void;
  onOpenShare?: () => void;
  isDirty?: boolean;
  preUrl?: string;
  envVars?: Record<string, string>;
  globalVars?: Record<string, string>;
  treeItems?: ApiTreeNode[];
  folderDetails?: Record<string, any>;
  globalParams?: GlobalParams;
  onMoveApi?: (targetId: string, newParentId: string) => Promise<void> | void;
  upperHeightPercent?: number;
  onUpperHeightPercentChange?: (percent: number) => void;
  leftWidthPercent?: number;
  onLeftWidthPercentChange?: (percent: number) => void;
}

export const WebSocketWorkbench: React.FC<WebSocketWorkbenchProps> = ({
  api,
  availableVars = {},
  onChange,
  onSave,
  onSaveAs,
  onOpenShare,
  isDirty = false,
  preUrl = '',
  envVars = {},
  globalVars = {},
  treeItems = [],
  folderDetails = {},
  globalParams,
  onMoveApi,
  upperHeightPercent: upperHeightPercentProp,
  onUpperHeightPercentChange,
  leftWidthPercent: leftWidthPercentProp,
  onLeftWidthPercentChange,
}) => {
  const { toast } = useFeedback();
  const [isMoveModalOpen, setIsMoveModalOpen] = useState(false);

  const isItemChecked = (item: any): boolean => {
    if (!item || typeof item !== 'object') return false;
    return item.is_checked === undefined || item.is_checked === 1 || (item.is_checked as any) === true || (item.is_checked as any) === '1';
  };

  // Compute all implicit / inherited parameters from global params, parent folders, Auth, and system defaults
  const { headers: inheritedHeaders, query: inheritedQuery } = React.useMemo(() => {
    return ParamUtils.computeImplicitParams(api, treeItems, folderDetails, { isWs: true, globalParams });
  }, [api, treeItems, folderDetails, globalParams]);

  const handleToggleInherited = (kind: 'header' | 'query', item: InheritedParamItem) => {
    onChange({
      ...api,
      request: {
        ...api.request,
        disabled_inherited: ParamUtils.toggleDisabledInherited(api.request?.disabled_inherited, kind, item),
      },
    });
  };

  // Current folder name lookup
  const currentFolderName = React.useMemo(() => {
    const treeNode = (treeItems || []).find((t) => t.target_id === api.target_id);
    const parentId = (treeNode && treeNode.parent_id !== undefined) ? treeNode.parent_id : (api.parent_id || '0');
    if (!parentId || parentId === '0') return '根目录';
    const parentNode = (treeItems || []).find((t) => t.target_id === parentId);
    return parentNode?.name || '指定目录';
  }, [api.target_id, api.parent_id, treeItems]);

  // Connection State
  const [status, setStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');
  const [messages, setMessages] = useState<WsMessageItem[]>([]);
  const [cumulativeStats, setCumulativeStats] = useState({ sent: 0, recv: 0, total: 0 });
  const [connectedTime, setConnectedTime] = useState<number | null>(null);
  const [elapsedDuration, setElapsedDuration] = useState('00:00');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isCodeDrawerOpen, setIsCodeDrawerOpen] = useState(false);

  // Protocols & Heartbeat configuration (persisted to api.websocket)
  const [protocolsInput, setProtocolsInput] = useState<string>(api.websocket?.protocols || '');
  const [heartbeatEnabled, setHeartbeatEnabled] = useState<boolean>(api.websocket?.heartbeat?.enabled ?? false);
  const [heartbeatInterval, setHeartbeatInterval] = useState<number>(api.websocket?.heartbeat?.interval ?? 30);
  const [heartbeatMsg, setHeartbeatMsg] = useState<string>(api.websocket?.heartbeat?.message ?? 'ping');

  // Draft Message State (persisted to api.websocket)
  const [inputMessage, setInputMessage] = useState<string>(
    api.websocket?.messageDraft ?? '{\n  "action": "ping"\n}'
  );
  const [messageMode, setMessageMode] = useState<'json' | 'text'>(api.websocket?.messageMode ?? 'json');
  const [expandedJsonIds, setExpandedJsonIds] = useState<Record<string, boolean>>({});

  // Synchronize state when switching APIs
  useEffect(() => {
    setProtocolsInput(api.websocket?.protocols || '');
    setHeartbeatEnabled(api.websocket?.heartbeat?.enabled ?? false);
    setHeartbeatInterval(api.websocket?.heartbeat?.interval ?? 30);
    setHeartbeatMsg(api.websocket?.heartbeat?.message ?? 'ping');
    if (api.websocket?.messageDraft !== undefined) {
      setInputMessage(api.websocket.messageDraft);
    }
    if (api.websocket?.messageMode) {
      setMessageMode(api.websocket.messageMode);
    }
  }, [api.target_id]);

  // Helper to persist websocket config to api
  const updateWsConfig = (updates: Partial<WebSocketConfig>) => {
    const nextWs: WebSocketConfig = {
      protocols: protocolsInput,
      heartbeat: {
        enabled: heartbeatEnabled,
        interval: heartbeatInterval,
        message: heartbeatMsg,
      },
      messageDraft: inputMessage,
      messageMode,
      ...updates,
    };
    onChange({
      ...api,
      websocket: nextWs,
    });
  };

  const handleProtocolsChange = (val: string) => {
    setProtocolsInput(val);
    updateWsConfig({ protocols: val });
  };

  const handleHeartbeatToggle = (checked: boolean) => {
    setHeartbeatEnabled(checked);
    updateWsConfig({
      heartbeat: {
        enabled: checked,
        interval: heartbeatInterval,
        message: heartbeatMsg,
      },
    });
  };

  const handleHeartbeatIntervalChange = (val: number) => {
    setHeartbeatInterval(val);
    updateWsConfig({
      heartbeat: {
        enabled: heartbeatEnabled,
        interval: val,
        message: heartbeatMsg,
      },
    });
  };

  const handleHeartbeatMsgChange = (val: string) => {
    setHeartbeatMsg(val);
    updateWsConfig({
      heartbeat: {
        enabled: heartbeatEnabled,
        interval: heartbeatInterval,
        message: val,
      },
    });
  };

  const handleInputMessageChange = (val: string) => {
    setInputMessage(val);
    updateWsConfig({ messageDraft: val });
  };

  const handleMessageModeChange = (mode: 'json' | 'text') => {
    setMessageMode(mode);
    updateWsConfig({ messageMode: mode });
  };

  const handleSave = () => {
    updateWsConfig({
      protocols: protocolsInput,
      heartbeat: {
        enabled: heartbeatEnabled,
        interval: heartbeatInterval,
        message: heartbeatMsg,
      },
      messageDraft: inputMessage,
      messageMode,
    });
    onSave();
  };

  // UI & Filters
  const [activeTab, setActiveTab] = useState<'headers' | 'params' | 'path' | 'protocols' | 'heartbeat' | 'auth'>('headers');
  const [activeResponseTab, setActiveResponseTab] = useState<'messages' | 'connection'>('messages');
  const [filterText, setFilterText] = useState('');
  const [filterOnly, setFilterOnly] = useState(false);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [directionFilter, setDirectionFilter] = useState<'all' | 'send' | 'receive' | 'system'>('all');
  const [autoScroll, setAutoScroll] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Top/Bottom Vertical Split Resizer State (Upper Config & Sender vs Lower Response Stream)
  const [internalUpperHeightPercent, setInternalUpperHeightPercent] = useState<number>(
    upperHeightPercentProp ?? 45
  );
  const upperHeightPercent = upperHeightPercentProp ?? internalUpperHeightPercent;
  const updateUpperHeightPercent = React.useCallback(
    (percent: number) => {
      setInternalUpperHeightPercent(percent);
      onUpperHeightPercentChange?.(percent);
    },
    [onUpperHeightPercentChange]
  );
  const [isDraggingRow, setIsDraggingRow] = useState<boolean>(false);
  const mainContainerRef = useRef<HTMLDivElement>(null);

  // Upper Area Horizontal Split Resizer State (Left Params vs Right Sender)
  const [internalLeftWidthPercent, setInternalLeftWidthPercent] = useState<number>(
    leftWidthPercentProp ?? 50
  );
  const leftWidthPercent = leftWidthPercentProp ?? internalLeftWidthPercent;
  const updateLeftWidthPercent = React.useCallback(
    (percent: number) => {
      setInternalLeftWidthPercent(percent);
      onLeftWidthPercentChange?.(percent);
    },
    [onLeftWidthPercentChange]
  );
  const [isDraggingCol, setIsDraggingCol] = useState<boolean>(false);
  const upperContainerRef = useRef<HTMLDivElement>(null);

  // Handle Vertical (Row) drag between upper and lower sections
  useEffect(() => {
    if (!isDraggingRow) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!mainContainerRef.current) return;
      const rect = mainContainerRef.current.getBoundingClientRect();
      const relativeY = e.clientY - rect.top;
      const totalH = rect.height;
      if (totalH > 0) {
        const percent = Math.round(Math.min(Math.max((relativeY / totalH) * 100, 15), 85) * 10) / 10;
        updateUpperHeightPercent(percent);
      }
    };

    const handleMouseUp = () => {
      setIsDraggingRow(false);
    };

    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('blur', handleMouseUp);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('blur', handleMouseUp);
    };
  }, [isDraggingRow, updateUpperHeightPercent]);

  // Handle Horizontal (Column) drag between left params and right sender in upper section
  useEffect(() => {
    if (!isDraggingCol) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!upperContainerRef.current) return;
      const rect = upperContainerRef.current.getBoundingClientRect();
      const relativeX = e.clientX - rect.left;
      const totalW = rect.width;
      if (totalW > 0) {
        const percent = Math.round(Math.min(Math.max((relativeX / totalW) * 100, 20), 80) * 10) / 10;
        updateLeftWidthPercent(percent);
      }
    };

    const handleMouseUp = () => {
      setIsDraggingCol(false);
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('blur', handleMouseUp);
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('blur', handleMouseUp);
    };
  }, [isDraggingCol, updateLeftWidthPercent]);

  // Parameter counts for tab badges
  const paramsCount = useMemo(
    () => (api.request?.query?.parameter || []).filter((p) => p.is_checked === 1 && p.key).length,
    [api.request?.query?.parameter]
  );
  const pathCount = useMemo(
    () => (api.request?.path?.parameter || []).filter((p) => isItemChecked(p) && p.key).length,
    [api.request?.path?.parameter]
  );
  const headersCount = useMemo(
    () => (api.request?.header?.parameter || []).filter((h) => h.is_checked === 1 && h.key).length,
    [api.request?.header?.parameter]
  );

  // Bi-directional synchronizers between URL and parameters
  const handleUrlChange = (newUrl: string) => {
    if (DataImporters.isCurl(newUrl)) {
      try {
        const parsedApi = DataImporters.curlToApiDetail(newUrl, api, wsPreUrl);
        onChange({
          ...parsedApi,
          target_type: 'websocket',
        });
        return;
      } catch (err: any) {
        console.error('Failed to parse curl from input in websocket:', err);
      }
    }

    const currentQuery = api.request?.query?.parameter || [];
    const currentPath = api.request?.path?.parameter || [];
    const { cleanUrl, queryParams } = UrlUtils.syncUrlToParams(newUrl, currentQuery);
    const pathParams = UrlUtils.extractPathParams(cleanUrl, currentPath);

    onChange({
      ...api,
      url: cleanUrl,
      request: {
        ...api.request,
        query: { ...api.request?.query, parameter: queryParams },
        path: { ...api.request?.path, parameter: pathParams },
      },
    });
  };

  const handleUrlPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pastedText = e.clipboardData.getData('text');
    if (DataImporters.isCurl(pastedText)) {
      e.preventDefault();
      try {
        const parsedApi = DataImporters.curlToApiDetail(pastedText, api, wsPreUrl);
        onChange({
          ...parsedApi,
          target_type: 'websocket',
        });
      } catch (err: any) {
        console.error('Failed to parse pasted curl in websocket:', err);
      }
    }
  };

  const handleQueryParamsChange = (items: KeyValueItem[]) => {
    const cleanUrl = (api.url || '').split('?')[0];
    onChange({
      ...api,
      url: cleanUrl,
      request: {
        ...api.request,
        query: { ...api.request?.query, parameter: items },
      },
    });
  };

  const handlePathParamsChange = (items: KeyValueItem[]) => {
    const newUrl = UrlUtils.syncPathParamsToUrl(api.url || '', items, api.request?.path?.parameter || []);
    onChange({
      ...api,
      url: newUrl,
      request: {
        ...api.request,
        path: { ...api.request?.path, parameter: items },
      },
    });
  };

  const wsRef = useRef<WebSocket | null>(null);
  const wsConnIdRef = useRef<string | null>(null);
  const wsCleanupsRef = useRef<Array<() => void>>([]);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<any>(null);
  const heartbeatTimerRef = useRef<any>(null);

  const cleanupWsListeners = () => {
    for (const fn of wsCleanupsRef.current) {
      try {
        fn();
      } catch {}
    }
    wsCleanupsRef.current = [];
  };

  const closeActiveWs = (code = 1000, reason = 'Closed') => {
    cleanupWsListeners();
    if (wsConnIdRef.current && window.mypostAPI?.wsDisconnect) {
      const id = wsConnIdRef.current;
      wsConnIdRef.current = null;
      window.mypostAPI.wsDisconnect(id, code, reason).catch(() => {});
    }
    if (wsRef.current) {
      wsRef.current.close(code, reason);
      wsRef.current = null;
    }
  };

  const sendActiveWs = async (msg: string) => {
    if (wsConnIdRef.current && window.mypostAPI?.wsSend) {
      await window.mypostAPI.wsSend(wsConnIdRef.current, msg);
      return;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(msg);
      return;
    }
    throw new Error('WebSocket 未连接');
  };

  // Performance & Capacity Refs
  const msgSeqRef = useRef<number>(0);
  const incomingQueueRef = useRef<WsMessageItem[]>([]);
  const rafIdRef = useRef<number | null>(null);


  // Clean up RAF on unmount
  useEffect(() => {
    return () => {
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  // Auto scroll
  useEffect(() => {
    if (autoScroll && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
  }, [messages, autoScroll]);

  // Elapsed duration timer
  useEffect(() => {
    if (status === 'connected' && connectedTime) {
      timerRef.current = setInterval(() => {
        const diff = Math.floor((Date.now() - connectedTime) / 1000);
        const mins = String(Math.floor(diff / 60)).padStart(2, '0');
        const secs = String(diff % 60).padStart(2, '0');
        setElapsedDuration(`${mins}:${secs}`);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [status, connectedTime]);

  // Heartbeat loop
  useEffect(() => {
    if (status === 'connected' && heartbeatEnabled && heartbeatInterval > 0) {
      heartbeatTimerRef.current = setInterval(() => {
        if (wsConnIdRef.current || (wsRef.current && wsRef.current.readyState === WebSocket.OPEN)) {
          sendActiveWs(heartbeatMsg)
            .then(() => {
              appendMessage('send', heartbeatMsg);
            })
            .catch((e) => {
              console.error('Heartbeat send failed:', e);
            });
        }
      }, heartbeatInterval * 1000);
    } else {
      if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
    }
    return () => {
      if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
    };
  }, [status, heartbeatEnabled, heartbeatInterval, heartbeatMsg]);

  // Clean up on unmount or api change: disconnect and clear messages to avoid data crosstalk
  useEffect(() => {
    closeActiveWs(1000, 'API switched');
    if (timerRef.current) clearInterval(timerRef.current);
    if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
    setMessages([]);
    incomingQueueRef.current = [];
    setStatus('disconnected');
    setCumulativeStats({ sent: 0, recv: 0, total: 0 });

    if (api?.url && api.url.includes('?')) {
      const currentQuery = api.request?.query?.parameter || [];
      const currentPath = api.request?.path?.parameter || [];
      const { cleanUrl, queryParams } = UrlUtils.syncUrlToParams(api.url, currentQuery);
      const pathParams = UrlUtils.extractPathParams(cleanUrl, currentPath);
      onChange({
        ...api,
        url: cleanUrl,
        request: {
          ...api.request,
          query: { ...api.request?.query, parameter: queryParams },
          path: { ...api.request?.path, parameter: pathParams },
        },
      });
      return;
    }

    if (api?.url) {
      const currentPath = api.request?.path?.parameter || [];
      const extracted = UrlUtils.extractPathParams(api.url, currentPath);
      const keysExtracted = extracted.map((p) => p.key).sort().join(',');
      const keysCurrent = currentPath.map((p) => p.key).sort().join(',');
      if (keysExtracted !== keysCurrent) {
        onChange({
          ...api,
          request: {
            ...api.request,
            path: { ...api.request?.path, parameter: extracted },
          },
        });
      }
    }

    return () => {
      closeActiveWs(1000, 'Component unmounted');
      if (timerRef.current) clearInterval(timerRef.current);
      if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
    };
  }, [api.target_id]);

  const wsPreUrl = useMemo(() => {
    if (!preUrl) return '';
    let base = preUrl.trim().replace(/\/+$/, '');
    if (base.startsWith('http://')) return 'ws://' + base.slice(7);
    if (base.startsWith('https://')) return 'wss://' + base.slice(8);
    if (!base.startsWith('ws://') && !base.startsWith('wss://')) return 'ws://' + base;
    return base;
  }, [preUrl]);

  const allVars = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const [k, v] of Object.entries(globalVars || {})) {
      if (k) {
        map[k] = v;
        map[k.trim()] = v;
      }
    }
    for (const [k, v] of Object.entries(availableVars || {})) {
      if (k && v?.value !== undefined) {
        map[k] = v.value;
        map[k.trim()] = v.value;
      }
    }
    for (const [k, v] of Object.entries(envVars || {})) {
      if (k) {
        map[k] = v;
        map[k.trim()] = v;
      }
    }
    return map;
  }, [availableVars, globalVars, envVars]);

  const interpolate = React.useCallback(
    (val: string): string => {
      if (!val || typeof val !== 'string') return val;
      return val.replace(/\{\{([^{}]+)\}\}/g, (match, key) => {
        const k = key.trim();
        if (allVars[k] !== undefined) return allVars[k];
        if (allVars[key] !== undefined) return allVars[key];
        return match;
      });
    },
    [allVars]
  );

  const resolveWsUrl = (rawUrl: string): string => {
    let finalUrl = (rawUrl || '').trim();
    if (!finalUrl) return '';
    const { url: pathApplied } = UrlUtils.applyPathParams(finalUrl, api.request?.path?.parameter, interpolate);
    return UrlUtils.buildWsRequestUrl(pathApplied, wsPreUrl);
  };

  /**
   * Constructs the full WebSocket connection URL including all path, inherited and direct query parameters,
   * with optional placeholder variable interpolation.
   */
  const buildFullWsUrl = React.useCallback(
    (withInterpolation = true): string => {
      const rawUrl = (api.url || '').trim();
      if (!rawUrl) return '';

      const interpFn = withInterpolation ? interpolate : (v: string) => v;
      const { url: pathApplied } = UrlUtils.applyPathParams(
        rawUrl,
        api.request?.path?.parameter,
        interpFn
      );

      let baseResolved = UrlUtils.buildWsRequestUrl(pathApplied, wsPreUrl);

      if (baseResolved && !baseResolved.startsWith('ws://') && !baseResolved.startsWith('wss://')) {
        if (baseResolved.startsWith('http://')) baseResolved = 'ws://' + baseResolved.slice(7);
        else if (baseResolved.startsWith('https://')) baseResolved = 'wss://' + baseResolved.slice(8);
        else baseResolved = 'ws://' + baseResolved.replace(/^\/+/, '');
      }

      try {
        const [cleanBaseWs, existingQuery] = baseResolved.split('?', 2);
        const urlObj = new URL(cleanBaseWs);

        const directQueryParams = api.request?.query?.parameter || [];

        // If base URL had query string, retain any query params not already present with exact key & val in direct or inherited params
        if (existingQuery) {
          const sp = new URLSearchParams(existingQuery);
          sp.forEach((val, key) => {
            const hasInDirect = directQueryParams.some(
              (p) => isItemChecked(p) && p.key === key && (p.value || '') === val
            );
            const hasInInherited = inheritedQuery.some(
              (p) => !p.overridden && p.is_checked !== -1 && p.key === key && (p.value || '') === val
            );
            if (!hasInDirect && !hasInInherited) {
              urlObj.searchParams.append(key, val);
            }
          });
        }

        // Append inherited query params first (if not overridden or disabled)
        for (const inh of inheritedQuery) {
          if (!inh.overridden && inh.is_checked !== -1 && inh.key) {
            const k = withInterpolation ? interpolate(inh.key) : inh.key;
            const v = withInterpolation ? interpolate(inh.value || '') : (inh.value || '');
            urlObj.searchParams.append(k, v);
          }
        }

        // Direct query params (supports multi-value array params)
        for (const p of directQueryParams) {
          if (isItemChecked(p) && p.key) {
            const k = withInterpolation ? interpolate(p.key) : p.key;
            const v = withInterpolation ? interpolate(p.value || '') : (p.value || '');

            if ((p.data_type === 'array' || p.type === 'array') && v.startsWith('[') && v.endsWith(']')) {
              try {
                const parsed = JSON.parse(v);
                if (Array.isArray(parsed)) {
                  for (const elem of parsed) {
                    urlObj.searchParams.append(k, String(elem));
                  }
                  continue;
                }
              } catch {}
            }

            urlObj.searchParams.append(k, v);
          }
        }

        // Auth ApiKey in query (supports 'inherit' -> globalParams.auth)
        const mergedWsApi = ParamUtils.mergeApiWithFolderParams(api, treeItems, folderDetails, globalParams);
        const auth = mergedWsApi.request?.auth;
        if (auth?.type === 'apikey' && auth.apikey?.key && auth.apikey?.value) {
          if (auth.apikey.in === 'query') {
            const k = withInterpolation ? interpolate(auth.apikey.key) : auth.apikey.key;
            const v = withInterpolation ? interpolate(auth.apikey.value) : auth.apikey.value;
            urlObj.searchParams.append(k, v);
          }
        }

        return urlObj.toString();
      } catch {
        const [cleanFallback] = baseResolved.split('?', 2);
        let fallback = cleanFallback;
        const extraPairs: string[] = [];
        for (const inh of inheritedQuery) {
          if (!inh.overridden && inh.is_checked !== -1 && inh.key) {
            const k = withInterpolation ? interpolate(inh.key) : inh.key;
            const v = withInterpolation ? interpolate(inh.value || '') : (inh.value || '');
            extraPairs.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
          }
        }
        for (const p of (api.request?.query?.parameter || [])) {
          if (isItemChecked(p) && p.key) {
            const k = withInterpolation ? interpolate(p.key) : p.key;
            const v = withInterpolation ? interpolate(p.value || '') : (p.value || '');
            if ((p.data_type === 'array' || p.type === 'array') && v.startsWith('[') && v.endsWith(']')) {
              try {
                const parsed = JSON.parse(v);
                if (Array.isArray(parsed)) {
                  for (const elem of parsed) {
                    extraPairs.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(elem))}`);
                  }
                  continue;
                }
              } catch {}
            }
            extraPairs.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
          }
        }
        if (extraPairs.length > 0) {
          fallback += '?' + extraPairs.join('&');
        }
        return fallback;
      }
    },
    [api.url, api.request?.path?.parameter, api.request?.query?.parameter, api.request?.auth, wsPreUrl, inheritedQuery, interpolate, globalParams]
  );

  // Merged API representation with inherited parameters for accurate code generation
  const mergedApiForCode = React.useMemo(() => {
    return ParamUtils.mergeApiWithFolderParams(api, treeItems, folderDetails, globalParams);
  }, [api, treeItems, folderDetails, globalParams]);

  // Flush queued incoming messages into React state in a high-efficiency RAF batch without frame limit
  const flushIncomingQueue = () => {
    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (incomingQueueRef.current.length === 0) return;

    const batch = incomingQueueRef.current;
    incomingQueueRef.current = [];

    setMessages((prev) => [...prev, ...batch]);
  };

  const appendMessage = (
    direction: 'send' | 'receive' | 'system',
    data: string,
    systemType?: 'connect' | 'disconnect' | 'error' | 'info'
  ) => {
    let isJson = false;
    try {
      JSON.parse(data);
      isJson = true;
    } catch {
      isJson = false;
    }

    const now = new Date();
    const timeStr = now.toTimeString().split(' ')[0] + '.' + String(now.getMilliseconds()).padStart(3, '0');

    let seq: number | undefined = undefined;
    if (direction !== 'system') {
      msgSeqRef.current += 1;
      seq = msgSeqRef.current;
      setCumulativeStats((prev) => ({
        sent: direction === 'send' ? prev.sent + 1 : prev.sent,
        recv: direction === 'receive' ? prev.recv + 1 : prev.recv,
        total: prev.total + 1,
      }));
    }

    const msg: WsMessageItem = {
      id: `ws-msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      seq,
      direction,
      data,
      timestamp: Date.now(),
      timeStr,
      size: new TextEncoder().encode(data).length,
      isJson,
      systemType,
    };

    if (direction === 'send') {
      // Immediate flush for user-initiated sends
      flushIncomingQueue();
      setMessages((prev) => [...prev, msg]);
    } else {
      // High-throughput incoming & system notices: batched via RAF
      incomingQueueRef.current.push(msg);
      if (!rafIdRef.current) {
        rafIdRef.current = requestAnimationFrame(flushIncomingQueue);
      }
    }
  };

  const buildWsHeaders = (): Record<string, string> => {
    const merged = ParamUtils.mergeApiWithFolderParams(api, treeItems, folderDetails, globalParams);
    const headers: Record<string, string> = {};
    const headerLookup: Record<string, string> = {};

    for (const h of merged.request?.header?.parameter || []) {
      if (isItemChecked(h) && h.key) {
        const rk = interpolate(h.key).trim();
        const rv = interpolate(h.value || '');
        const lower = rk.toLowerCase();
        if (headerLookup[lower] && headerLookup[lower] !== rk) {
          delete headers[headerLookup[lower]];
        }
        headers[rk] = rv;
        headerLookup[lower] = rk;
      }
    }

    const cookies = merged.request?.cookie?.parameter || [];
    if (cookies.length > 0) {
      const shouldEncode = merged.request?.cookie?.cookie_url_encode === 1;
      const parts: string[] = [];
      for (const c of cookies) {
        if (isItemChecked(c) && c.key) {
          const ck = interpolate(c.key);
          const rawCv = interpolate(c.value || '');
          parts.push(`${ck}=${shouldEncode ? encodeURIComponent(rawCv) : rawCv}`);
        }
      }
      if (parts.length > 0) {
        headers['Cookie'] = headers['Cookie'] ? `${headers['Cookie']}; ${parts.join('; ')}` : parts.join('; ');
      }
    }

    const auth = merged.request?.auth;
    if (auth) {
      if (auth.type === 'bearer' && auth.bearer?.token) {
        headers['Authorization'] = `Bearer ${interpolate(auth.bearer.token)}`;
      } else if (auth.type === 'basic' && auth.basic) {
        const u = interpolate(auth.basic.username || '');
        const p = interpolate(auth.basic.password || '');
        headers['Authorization'] = `Basic ${encodeUtf8ToBase64(`${u}:${p}`)}`;
      } else if (auth.type === 'apikey' && auth.apikey?.in === 'header' && auth.apikey?.key) {
        headers[interpolate(auth.apikey.key)] = interpolate(auth.apikey.value || '');
      }
    }

    return headers;
  };

  const handleConnect = async () => {
    if (status === 'connected' || status === 'connecting') {
      closeActiveWs(1000, 'User clicked disconnect');
      setStatus('disconnected');
      return;
    }

    setErrorMessage(null);
    const resolved = buildFullWsUrl(true);
    if (!resolved || (!resolved.startsWith('ws://') && !resolved.startsWith('wss://'))) {
      toast.error('请输入有效的 WebSocket 地址 (ws:// 或 wss://)');
      return;
    }

    // Reset previous connection state cleanly so only current session data is displayed
    setMessages([]);
    incomingQueueRef.current = [];
    msgSeqRef.current = 0;
    setCumulativeStats({ sent: 0, recv: 0, total: 0 });
    setFilterText('');
    setActiveMatchIndex(0);
    setDirectionFilter('all');

    setStatus('connecting');
    appendMessage('system', `正在尝试连接至 ${resolved}...`, 'info');

    try {
      const protocols = interpolate(protocolsInput)
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);

      if (window.mypostAPI?.wsConnect) {
        cleanupWsListeners();
        const connId = `ws-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        wsConnIdRef.current = connId;

        const headers = buildWsHeaders();
        const rejectUnauthorized = localStorage.getItem('mypost:ssl:rejectUnauthorized') === 'true';

        wsCleanupsRef.current.push(
          window.mypostAPI.onWsOpen(connId, () => {
            if (wsConnIdRef.current !== connId) return;
            setStatus('connected');
            setConnectedTime(Date.now());
            appendMessage('system', `WebSocket 连接建立成功: ${resolved}`, 'connect');
            toast.success('WebSocket 已连接');
          }),
          window.mypostAPI.onWsMessage(connId, (data) => {
            if (wsConnIdRef.current !== connId) return;
            appendMessage('receive', typeof data === 'string' ? data : String(data));
          }),
          window.mypostAPI.onWsError(connId, (errMsg) => {
            if (wsConnIdRef.current !== connId) return;
            setStatus('error');
            setErrorMessage(errMsg || '连接出现异常');
            appendMessage('system', `WebSocket 连接发生错误${errMsg ? `: ${errMsg}` : ''}`, 'error');
            toast.error('WebSocket 连接异常');
          }),
          window.mypostAPI.onWsClose(connId, (info) => {
            if (wsConnIdRef.current !== connId) return;
            cleanupWsListeners();
            wsConnIdRef.current = null;
            setStatus('disconnected');
            appendMessage(
              'system',
              `WebSocket 连接已关闭 (代码: ${info?.code ?? 1000}${info?.reason ? `, 原因: ${info.reason}` : ''})`,
              'disconnect'
            );
          })
        );

        await window.mypostAPI.wsConnect(connId, {
          url: resolved,
          protocols,
          headers,
          rejectUnauthorized,
        });
        return;
      }

      const ws = protocols.length > 0 ? new WebSocket(resolved, protocols) : new WebSocket(resolved);
      wsRef.current = ws;

      ws.onopen = () => {
        setStatus('connected');
        setConnectedTime(Date.now());
        appendMessage('system', `WebSocket 连接建立成功: ${resolved}`, 'connect');
        toast.success('WebSocket 已连接');
      };

      ws.onmessage = (event) => {
        const text = typeof event.data === 'string' ? event.data : String(event.data);
        appendMessage('receive', text);
      };

      ws.onerror = () => {
        setStatus('error');
        setErrorMessage('连接出现异常');
        appendMessage('system', 'WebSocket 连接发生错误', 'error');
        toast.error('WebSocket 连接异常');
      };

      ws.onclose = (event) => {
        setStatus('disconnected');
        appendMessage(
          'system',
          `WebSocket 连接已关闭 (代码: ${event.code}${event.reason ? `, 原因: ${event.reason}` : ''})`,
          'disconnect'
        );
        wsRef.current = null;
      };
    } catch (err: any) {
      wsConnIdRef.current = null;
      cleanupWsListeners();
      setStatus('error');
      setErrorMessage(err.message || '连接失败');
      appendMessage('system', `初始化连接失败: ${err.message || err}`, 'error');
      toast.error(`连接失败: ${err.message || err}`);
    }
  };

  const handleSendMessage = async () => {
    const isConnected =
      status === 'connected' &&
      (Boolean(wsConnIdRef.current) || (wsRef.current && wsRef.current.readyState === WebSocket.OPEN));
    if (!isConnected) {
      toast.error('当前 WebSocket 未连接，无法发送消息');
      return;
    }
    if (!inputMessage.trim()) {
      toast.error('发送内容不能为空');
      return;
    }

    try {
      const msgToSend = interpolate(inputMessage);
      await sendActiveWs(msgToSend);
      appendMessage('send', msgToSend);
    } catch (err: any) {
      toast.error(`发送失败: ${err.message || err}`);
    }
  };

  const handleClearMessages = () => {
    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    incomingQueueRef.current = [];
    setMessages([]);
    setCumulativeStats({ sent: 0, recv: 0, total: 0 });
    msgSeqRef.current = 0;
    toast.success('已清空所有消息与统计');
  };

  const handleCopyMessage = (msg: WsMessageItem) => {
    navigator.clipboard.writeText(msg.data);
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId(null), 1500);
    toast.success('已复制消息');
  };

  const handleExportMessages = () => {
    const exportData = {
      exportedAt: new Date().toISOString(),
      url: api.url,
      stats: {
        retainedCount: messages.length,
        cumulativeSent: cumulativeStats.sent,
        cumulativeRecv: cumulativeStats.recv,
        cumulativeTotal: cumulativeStats.total,
      },
      messages,
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `websocket-messages-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('已导出消息记录');
  };

  // Metrics (Data stream only: send and receive)
  const sentCount = useMemo(() => messages.filter((m) => m.direction === 'send').length, [messages]);
  const recvCount = useMemo(() => messages.filter((m) => m.direction === 'receive').length, [messages]);
  const totalDataCount = sentCount + recvCount;
  const systemCount = useMemo(() => messages.filter((m) => m.direction === 'system').length, [messages]);

  // Chronological frame numbering map fallback (starts at #1)
  const dataMessageIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    let count = 0;
    for (const m of messages) {
      if (m.direction !== 'system') {
        count++;
        map.set(m.id, count);
      }
    }
    return map;
  }, [messages]);

  // Search matching predicate covering all message content (data payload, seq, timestamp, type, direction)
  const messageMatchesQuery = (m: WsMessageItem, query: string): boolean => {
    if (!query) return false;
    const q = query.toLowerCase();
    if (m.data && m.data.toLowerCase().includes(q)) return true;
    if (m.timeStr && m.timeStr.toLowerCase().includes(q)) return true;
    if (m.seq !== undefined && String(m.seq).includes(q)) return true;
    if (m.systemType && m.systemType.toLowerCase().includes(q)) return true;
    if (m.direction && m.direction.toLowerCase().includes(q)) return true;
    return false;
  };

  // Visible messages depending on direction filter and filterOnly mode
  const visibleMessages = useMemo(() => {
    const trimmed = filterText.trim();
    return messages.filter((m) => {
      if (directionFilter !== 'all' && m.direction !== directionFilter) {
        return false;
      }
      if (filterOnly && trimmed) {
        return messageMatchesQuery(m, trimmed);
      }
      return true;
    });
  }, [messages, directionFilter, filterOnly, filterText]);

  // Matching message IDs within currently visible messages
  const matchedMessageIds = useMemo(() => {
    const trimmed = filterText.trim();
    if (!trimmed) return [];
    return visibleMessages.filter((m) => messageMatchesQuery(m, trimmed)).map((m) => m.id);
  }, [visibleMessages, filterText]);

  const currentMatchId = matchedMessageIds[activeMatchIndex] || null;

  // Scroll to targeted message element
  const scrollToMsg = (msgId: string) => {
    const el = document.getElementById(`ws-msg-${msgId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const handleNextMatch = () => {
    if (matchedMessageIds.length === 0) return;
    const nextIdx = (activeMatchIndex + 1) % matchedMessageIds.length;
    setActiveMatchIndex(nextIdx);
    scrollToMsg(matchedMessageIds[nextIdx]);
  };

  const handlePrevMatch = () => {
    if (matchedMessageIds.length === 0) return;
    const prevIdx = (activeMatchIndex - 1 + matchedMessageIds.length) % matchedMessageIds.length;
    setActiveMatchIndex(prevIdx);
    scrollToMsg(matchedMessageIds[prevIdx]);
  };

  return (
    <div className="app-page-shell bg-canvas select-none">
      {/* Top Bar: Name & Actions */}
      <div className="app-page-header border-b border-line bg-subtle">
        <div className="flex items-center gap-2.5 flex-1 min-w-[180px]">
          <input
            type="text"
            value={api.name || ''}
            onChange={(e) => onChange({ ...api, name: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                (e.target as HTMLInputElement).blur();
                handleSave();
              }
            }}
            placeholder="WebSocket 接口名称"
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

        {/* Right Action Icons (Save As, Share, Code Drawer) */}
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

      {/* URL & Connect Bar (Layout & styling unified with HTTP ApiWorkbench) */}
      <div className="px-3 py-2 bg-surface border-b border-line flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 min-w-0">
        {/* Protocol Badge */}
        <div className="h-10 w-[86px] rounded font-bold font-mono text-xs border flex items-center justify-center gap-1 shrink-0 select-none bg-teal-500/10 border-teal-500/30 text-teal-400">
          <Radio className="w-3.5 h-3.5" />
          <span>WS</span>
        </div>

        {/* URL Input with preUrl, VariableInput and Enter shortcut */}
        <div className="flex-1 flex items-center bg-canvas border border-line focus-within:border-accent rounded px-3 h-10 transition min-w-[200px]">
          {wsPreUrl && (
            <span
              className="text-gray-500 text-xs font-mono select-none mr-1.5 max-w-[40%] truncate shrink-0"
              title={wsPreUrl}
            >
              {wsPreUrl}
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
                handleConnect();
              }
            }}
            placeholder="/ws 或 wss://echo.websocket.events"
            className="w-full bg-transparent border-none text-xs text-foreground placeholder-gray-500 font-mono focus:outline-none"
          />
        </div>

        {/* Connect / Disconnect Button */}
        <button
          type="button"
          onClick={handleConnect}
          className={`h-10 px-4 rounded font-bold text-xs flex items-center gap-2 transition shrink-0 select-none ${
            status === 'connected'
              ? 'bg-rose-500 hover:bg-rose-600 text-white'
              : status === 'connecting'
              ? 'bg-accent hover:bg-accent-hover text-white'
              : 'bg-accent hover:bg-accent-hover text-white shadow-xs'
          }`}
          title="连接 WebSocket"
        >
          {status === 'connecting' ? (
            <>
              <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              <span>连接中...</span>
            </>
          ) : status === 'connected' ? (
            <>
              <Unplug className="w-3.5 h-3.5" />
              <span>断开连接</span>
            </>
          ) : (
            <>
              <Plug className="w-3.5 h-3.5" />
              <span>连接</span>
            </>
          )}
        </button>

        {/* Save Button */}
        <button
          type="button"
          onClick={handleSave}
          className={`h-10 px-3.5 rounded border bg-canvas hover:bg-hover font-bold text-xs flex items-center gap-1.5 transition shrink-0 select-none ${
            isDirty
              ? 'border-accent text-accent shadow-xs'
              : 'border-line text-foreground'
          }`}
          title="保存接口修改 (Ctrl+S)"
          aria-label="保存修改"
        >
          <Save className="w-3.5 h-3.5" />
          <span>保存</span>
          {isDirty && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse ml-0.5"
              title="有未保存修改"
            />
          )}
        </button>

      </div>

      {/* Resizable Upper (Params & Send) & Lower (Response Stream) Split Workspace */}
      <div
        ref={mainContainerRef}
        className={`flex-1 flex flex-col overflow-hidden min-h-0 relative ${
          isDraggingRow || isDraggingCol ? 'select-none' : ''
        }`}
      >
        {/* Upper Area: Parameters (Left) and Message Composer (Right) */}
        <div
          ref={upperContainerRef}
          style={{ height: `${upperHeightPercent}%` }}
          className="ws-upper-split flex border-b border-line bg-surface overflow-hidden min-h-[140px]"
        >
          {/* Top-Left: Parameters Editing Area */}
          <div
            style={{ width: `${leftWidthPercent}%` }}
            className="ws-split-pane flex flex-col min-w-0 border-r border-line overflow-hidden bg-surface"
          >
            {/* Tabs Header */}
            <div className="h-9 px-3 bg-subtle border-b border-line flex items-center gap-1 text-xs select-none overflow-x-auto shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('headers')}
                className={`px-3 py-1 rounded-md transition font-medium flex items-center gap-1 ${
                  activeTab === 'headers'
                    ? 'bg-accent/20 text-accent font-semibold'
                    : 'text-gray-400 hover:text-foreground'
                }`}
              >
                <span>Headers</span>
                {headersCount > 0 && (
                  <span className="ml-1 px-1 rounded-full text-[10px] bg-subtle text-accent">
                    {headersCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('params')}
                className={`px-3 py-1 rounded-md transition font-medium flex items-center gap-1 ${
                  activeTab === 'params'
                    ? 'bg-accent/20 text-accent font-semibold'
                    : 'text-gray-400 hover:text-foreground'
                }`}
              >
                <span>Params</span>
                {paramsCount > 0 && (
                  <span className="ml-1 px-1 rounded-full text-[10px] bg-subtle text-accent">
                    {paramsCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('path')}
                className={`px-3 py-1 rounded-md transition font-medium flex items-center gap-1 ${
                  activeTab === 'path'
                    ? 'bg-accent/20 text-accent font-semibold'
                    : 'text-gray-400 hover:text-foreground'
                }`}
              >
                <span>Path</span>
                {pathCount > 0 && (
                  <span className="ml-1 px-1 rounded-full text-[10px] bg-subtle text-accent">
                    {pathCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('protocols')}
                className={`px-3 py-1 rounded-md transition font-medium flex items-center gap-1 ${
                  activeTab === 'protocols'
                    ? 'bg-accent/20 text-accent font-semibold'
                    : 'text-gray-400 hover:text-foreground'
                }`}
              >
                <span>Protocols</span>
                {protocolsInput.trim().length > 0 && (
                  <span className="w-1.5 h-1.5 rounded-full bg-accent ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('heartbeat')}
                className={`px-3 py-1 rounded-md transition font-medium flex items-center gap-1 ${
                  activeTab === 'heartbeat'
                    ? 'bg-accent/20 text-accent font-semibold'
                    : 'text-gray-400 hover:text-foreground'
                }`}
              >
                <span>心跳保活</span>
                {heartbeatEnabled && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('auth')}
                className={`px-3 py-1 rounded-md transition font-medium flex items-center gap-1 ${
                  activeTab === 'auth'
                    ? 'bg-accent/20 text-accent font-semibold'
                    : 'text-gray-400 hover:text-foreground'
                }`}
              >
                <span>认证</span>
                {api.request?.auth?.type && api.request.auth.type !== 'none' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-accent ml-0.5" />
                )}
              </button>
            </div>

            {/* Config Tab Body */}
            <div className="flex-1 p-3 overflow-y-auto min-h-0">
              {activeTab === 'headers' && (
                <KeyValueTable
                  items={api.request?.header?.parameter || []}
                  onChange={(items) =>
                    onChange({
                      ...api,
                      request: {
                        ...api.request,
                        header: { ...api.request?.header, parameter: items },
                      },
                    })
                  }
                  inheritedItems={inheritedHeaders}
                  inheritedTitle="公共参数 (Header)"
                  onToggleInherited={(item) => handleToggleInherited('header', item)}
                  keyPlaceholder="请求头 (Header)"
                  valuePlaceholder="值 (Value)"
                  availableVars={availableVars}
                  wsWarning={true}
                  showType={true}
                />
              )}

              {activeTab === 'params' && (
                <KeyValueTable
                  items={api.request?.query?.parameter || []}
                  onChange={handleQueryParamsChange}
                  inheritedItems={inheritedQuery}
                  inheritedTitle="公共参数 (Query)"
                  onToggleInherited={(item) => handleToggleInherited('query', item)}
                  keyPlaceholder="参数名 (Key)"
                  valuePlaceholder="参数值 (Value)"
                  availableVars={availableVars}
                />
              )}

              {activeTab === 'path' && (
                <KeyValueTable
                  items={api.request?.path?.parameter || []}
                  onChange={handlePathParamsChange}
                  keyPlaceholder="参数名 (:id 或 {id})"
                  valuePlaceholder="参数值 (Value)"
                  availableVars={availableVars}
                  showType={false}
                />
              )}

              {activeTab === 'protocols' && (
                <div className="space-y-2 p-1">
                  <span className="text-xs text-gray-400">
                    Sec-WebSocket-Protocol 子协议列表（多个子协议请用英文逗号分隔）：
                  </span>
                  <input
                    type="text"
                    value={protocolsInput}
                    onChange={(e) => handleProtocolsChange(e.target.value)}
                    placeholder="graphql-transport-ws, v1.proto"
                    className="w-full bg-subtle border border-line rounded px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:border-accent font-mono"
                  />
                </div>
              )}

              {activeTab === 'heartbeat' && (
                <div className="space-y-3 p-2 text-xs bg-canvas/30 rounded border border-line/40">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={heartbeatEnabled}
                      onChange={(e) => handleHeartbeatToggle(e.target.checked)}
                      className="rounded border-line text-accent focus:ring-0"
                    />
                    <span className="text-gray-200 font-medium">启用定时心跳保活包 (Heartbeat Ping)</span>
                  </label>

                  {heartbeatEnabled && (
                    <div className="space-y-2.5 pl-6 pt-1">
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400 w-24 shrink-0">发送间隔 (秒):</span>
                        <input
                          type="number"
                          min="1"
                          max="3600"
                          value={heartbeatInterval}
                          onChange={(e) => handleHeartbeatIntervalChange(Number(e.target.value) || 1)}
                          className="w-24 bg-subtle border border-line rounded px-2.5 py-1 text-xs text-foreground focus:outline-none focus:border-accent"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400 w-24 shrink-0">心跳载荷:</span>
                        <input
                          type="text"
                          value={heartbeatMsg}
                          onChange={(e) => handleHeartbeatMsgChange(e.target.value)}
                          placeholder="ping 或 {type: 'ping'}"
                          className="flex-1 bg-subtle border border-line rounded px-2.5 py-1 text-xs text-foreground focus:outline-none focus:border-accent font-mono"
                        />
                      </div>
                      <div className="text-[11px] text-accent/80 bg-accent/10 border border-accent/20 rounded p-2 flex items-center gap-1.5">
                        <Info className="w-3.5 h-3.5 shrink-0" />
                        <span>心跳保活配置会自动保存，连接成功后将按指定周期定时发送。</span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'auth' && (
                <div className="w-full max-w-2xl space-y-3 text-xs text-gray-300">
                  <div>
                    <label className="block text-gray-400 mb-1">握手认证类型 (Auth Type)</label>
                    <select
                      value={api.request?.auth?.type || 'none'}
                      onChange={(e) =>
                        onChange({
                          ...api,
                          request: {
                            ...api.request,
                            auth: { ...api.request?.auth, type: e.target.value as any },
                          },
                        })
                      }
                      className="w-full bg-subtle border border-line rounded-lg px-3 py-1.5 text-foreground focus:outline-none focus:border-accent"
                    >
                      <option value="none">No Auth (无需认证)</option>
                      <option value="bearer">Bearer Token (Query / Header)</option>
                      <option value="apikey">API Key</option>
                    </select>
                  </div>
                  {api.request?.auth?.type === 'bearer' && (
                    <div>
                      <label className="block text-gray-400 mb-1">Bearer Token</label>
                      <VariableInput
                        value={api.request.auth.bearer?.token || ''}
                        onChange={(token) =>
                          onChange({
                            ...api,
                            request: {
                              ...api.request,
                              auth: { ...api.request?.auth, type: 'bearer', bearer: { token } },
                            },
                          })
                        }
                        availableVars={availableVars}
                        placeholder="输入 Token，支持 {{token}}"
                        className="w-full bg-subtle border border-line rounded-lg px-2.5 py-1.5 text-foreground font-mono"
                      />
                    </div>
                  )}
                  {api.request?.auth?.type === 'apikey' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <VariableInput
                        value={api.request.auth.apikey?.key || ''}
                        onChange={(key) =>
                          onChange({
                            ...api,
                            request: {
                              ...api.request,
                              auth: {
                                ...api.request?.auth,
                                type: 'apikey',
                                apikey: { key, value: api.request?.auth?.apikey?.value || '', in: 'query' },
                              },
                            },
                          })
                        }
                        availableVars={availableVars}
                        placeholder="Key (如 token)"
                        className="w-full bg-subtle border border-line rounded-lg px-2.5 py-1.5 text-foreground"
                      />
                      <VariableInput
                        value={api.request.auth.apikey?.value || ''}
                        onChange={(value) =>
                          onChange({
                            ...api,
                            request: {
                              ...api.request,
                              auth: {
                                ...api.request?.auth,
                                type: 'apikey',
                                apikey: { key: api.request?.auth?.apikey?.key || '', value, in: 'query' },
                              },
                            },
                          })
                        }
                        availableVars={availableVars}
                        placeholder="Value ({{token}})"
                        className="w-full bg-subtle border border-line rounded-lg px-2.5 py-1.5 text-foreground"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Horizontal Drag Resizer Bar between Params (Left) and Sender (Right) */}
          <div
            onMouseDown={(e) => {
              e.preventDefault();
              setIsDraggingCol(true);
            }}
            onDoubleClick={() => updateLeftWidthPercent(50)}
            className={`ws-col-resizer w-1.5 hover:w-2 bg-subtle hover:bg-accent/40 border-x border-line cursor-col-resize transition-all flex items-center justify-center select-none group z-10 shrink-0 ${
              isDraggingCol ? 'bg-accent/50 w-2' : ''
            }`}
            title="左右拖动调整参数编辑区与消息发送区宽度 (双击恢复 50%)"
          >
            <div className="w-0.5 h-8 rounded-full bg-gray-400/40 group-hover:bg-accent transition" />
          </div>

          {/* Top-Right: Message Composer Section */}
          <div
            style={{ width: `calc(${100 - leftWidthPercent}% - 6px)` }}
            className="ws-split-pane flex-1 flex flex-col min-w-0 bg-surface overflow-hidden"
          >
            {/* Composer Header Bar */}
            <div className="h-9 px-3 bg-subtle border-b border-line flex items-center justify-between text-xs select-none shrink-0">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-foreground flex items-center gap-1.5">
                  <Send className="w-3.5 h-3.5 text-accent" />
                  <span>消息发送</span>
                </span>

                {/* Mode Select Dropdown */}
                <div className="relative shrink-0 flex items-center">
                  <select
                    value={messageMode}
                    onChange={(e) => handleMessageModeChange(e.target.value as 'json' | 'text')}
                    className="appearance-none bg-surface hover:bg-hover border border-line text-foreground font-mono text-[11px] font-semibold pl-2 pr-5 py-0.5 rounded cursor-pointer focus:outline-none focus:border-accent transition shadow-sm"
                    title="选择消息格式 (JSON / Text)"
                  >
                    <option value="json" className="bg-surface text-foreground font-mono">
                      JSON
                    </option>
                    <option value="text" className="bg-surface text-foreground font-mono">
                      Text
                    </option>
                  </select>
                  <ChevronDown className="w-3 h-3 text-gray-400 absolute right-1 pointer-events-none" />
                </div>
              </div>
            </div>


            {/* Composer Editor Area */}
            <div className="flex-1 min-h-0 p-2.5 overflow-hidden flex flex-col">
              <div className="flex-1 min-h-[100px] border border-line rounded-lg overflow-hidden flex flex-col">
                <JsonCodeEditor
                  format={messageMode === 'json' ? 'json' : 'text'}
                  autoFormat={messageMode === 'json'}
                  value={inputMessage}
                  onChange={handleInputMessageChange}
                  placeholder={
                    messageMode === 'json'
                      ? '{\n  "action": "ping"\n}'
                      : '输入要发送的 WebSocket 文本或 JSON 内容...'
                  }
                  minHeight="100px"
                  className="h-full border-none rounded-none"
                />
              </div>
            </div>

            {/* Composer Footer Bar */}
            <div className="px-3 py-1.5 border-t border-line/60 bg-subtle/30 flex items-center justify-between shrink-0 select-none">
              <span className="text-[11px] text-gray-500 font-mono">
                {inputMessage.length > 0 ? `${inputMessage.length} 字符` : '就绪'}
              </span>

              <button
                type="button"
                onClick={handleSendMessage}
                disabled={status !== 'connected'}
                className="h-7 px-3.5 rounded-md bg-accent hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold flex items-center gap-1.5 transition shadow-sm shadow-accent/10"
              >
                <Send className="w-3.5 h-3.5" />
                <span>发送消息</span>
              </button>
            </div>
          </div>
        </div>

        {/* Vertical Drag Resizer Bar between Upper (Params/Sender) and Lower (Response Area) */}
        <div
          onMouseDown={(e) => {
            e.preventDefault();
            setIsDraggingRow(true);
          }}
          onDoubleClick={() => updateUpperHeightPercent(45)}
          className={`h-1.5 hover:h-2 bg-subtle hover:bg-accent/40 border-y border-line cursor-row-resize transition-all flex items-center justify-center select-none group z-10 shrink-0 ${
            isDraggingRow ? 'bg-accent/50 h-2' : ''
          }`}
          title="上下拖动调整参数与响应区域高度 (双击恢复 45%)"
        >
          <div className="w-8 h-1 rounded-full bg-gray-400/40 group-hover:bg-accent transition" />
        </div>

        {/* Lower Area: Response Stream (Full Width, Styled like HTTP ResponseViewer) */}
        <div
          style={{ height: `calc(${100 - upperHeightPercent}% - 6px)` }}
          className="flex-1 flex flex-col min-h-[140px] bg-canvas overflow-hidden"
        >
          {/* Primary Response Header Bar (Matches HTTP interface ResponseViewer header) */}
          <div className="min-h-10 px-3 py-1 bg-surface border-b border-line flex flex-wrap items-center justify-between gap-2 text-xs select-none shrink-0 min-w-0">
            {/* Left Tabs (实时消息, 握手与连接) */}
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0">
              <button
                type="button"
                onClick={() => setActiveResponseTab('messages')}
                className={`px-3 py-1.5 rounded-md transition font-medium text-xs whitespace-nowrap flex items-center gap-1.5 ${
                  activeResponseTab === 'messages'
                    ? 'bg-accent/15 text-accent font-semibold'
                    : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                <span>实时消息</span>
                {messages.length > 0 && (
                  <span className="text-[10px] text-gray-400">({messages.length})</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveResponseTab('connection')}
                className={`px-3 py-1.5 rounded-md transition font-medium text-xs whitespace-nowrap flex items-center gap-1.5 ${
                  activeResponseTab === 'connection'
                    ? 'bg-accent/15 text-accent font-semibold'
                    : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>握手与连接</span>
                {status === 'connected' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                )}
              </button>
            </div>

            {/* Right Status Badge & Summary Metrics (Consistent with HTTP interface) */}
            <div className="flex items-center gap-3 text-xs">
              {/* Traffic Counts */}
              <div className="hidden sm:flex items-center gap-2 text-gray-400 text-xs">
                <span className="flex items-center gap-1 font-mono text-[11px]" title="发送消息帧数">
                  <ArrowUpRight className="w-3 h-3 text-emerald-400" />
                  <span>{sentCount}</span>
                </span>
                <span className="flex items-center gap-1 font-mono text-[11px]" title="接收消息帧数">
                  <ArrowDownLeft className="w-3 h-3 text-sky-400" />
                  <span>{recvCount}</span>
                </span>
                <span className="flex items-center gap-1 font-mono text-[11px]" title="累计传输字节数">
                  <HardDrive className="w-3 h-3 text-gray-500" />
                  <span>{formatSize(cumulativeStats.total > 0 ? messages.reduce((acc, m) => acc + (m.size || 0), 0) : 0)}</span>
                </span>
              </div>

              {/* Status Badge */}
              {status === 'connected' ? (
                <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-bold border border-emerald-500/30 text-xs">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>已连接 ({elapsedDuration || '00:00'})</span>
                </span>
              ) : status === 'connecting' ? (
                <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 font-bold border border-amber-500/30 text-xs">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping" />
                  <span>连接中...</span>
                </span>
              ) : status === 'error' ? (
                <span
                  className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-bold border border-rose-500/30 text-xs"
                  title={errorMessage || '连接异常'}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                  <span>{errorMessage ? (errorMessage.length > 15 ? errorMessage.slice(0, 15) + '...' : errorMessage) : '连接异常'}</span>
                </span>
              ) : (
                <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-subtle text-gray-400 border border-line text-xs">
                  <span className="w-1.5 h-1.5 rounded-full bg-gray-500" />
                  <span>未连接</span>
                </span>
              )}
            </div>
          </div>

          {/* Tab 1: 实时消息 (Messages Timeline) */}
          {activeResponseTab === 'messages' && (
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
              {/* Message Filter Toolbar */}
              <div className="min-h-9 px-3 py-1 border-b border-line bg-subtle/30 flex flex-wrap items-center justify-between gap-2 shrink-0 select-none min-w-0">
                <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                  {/* Search Box */}
                  <div className="relative flex items-center flex-1 sm:flex-initial min-w-[140px] max-w-[240px]">
                    <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2 pointer-events-none" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={filterText}
                      onChange={(e) => {
                        setFilterText(e.target.value);
                        setActiveMatchIndex(0);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (e.shiftKey) {
                            handlePrevMatch();
                          } else {
                            handleNextMatch();
                          }
                        } else if (e.key === 'Escape') {
                          setFilterText('');
                          setActiveMatchIndex(0);
                        }
                      }}
                      placeholder="搜索消息内容..."
                      className="w-full bg-surface border border-line focus:border-accent rounded-md pl-7 pr-16 py-1 text-xs text-foreground placeholder-gray-500 focus:outline-none transition shadow-inner font-sans h-7"
                    />

                    {/* Match counter & navigation controls */}
                    {filterText.trim() && (
                      <div className="absolute right-1 flex items-center gap-0.5">
                        <span className="text-[10px] font-mono text-gray-400 px-0.5 select-none">
                          {matchedMessageIds.length > 0 ? `${activeMatchIndex + 1}/${matchedMessageIds.length}` : '0/0'}
                        </span>
                        <button
                          type="button"
                          onClick={handlePrevMatch}
                          disabled={matchedMessageIds.length === 0}
                          className="p-0.5 hover:bg-hover rounded text-gray-400 hover:text-white disabled:opacity-30 transition"
                          title="上一个匹配"
                        >
                          <ChevronUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={handleNextMatch}
                          disabled={matchedMessageIds.length === 0}
                          className="p-0.5 hover:bg-hover rounded text-gray-400 hover:text-white disabled:opacity-30 transition"
                          title="下一个匹配"
                        >
                          <ChevronDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFilterText('');
                            setActiveMatchIndex(0);
                          }}
                          className="p-0.5 hover:bg-hover rounded text-gray-400 hover:text-white transition"
                          title="清空搜索"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Filter Only Toggle */}
                  <button
                    type="button"
                    onClick={() => setFilterOnly(!filterOnly)}
                    className={`h-7 px-2 rounded border text-xs flex items-center gap-1 transition shrink-0 select-none ${
                      filterOnly
                        ? 'bg-accent/20 border-accent/40 text-accent font-medium'
                        : 'bg-surface hover:bg-hover border-line text-gray-400 hover:text-gray-200'
                    }`}
                    title={filterOnly ? "当前为仅展示匹配项模式" : "仅展示匹配项"}
                  >
                    <Filter className="w-3 h-3" />
                    <span className="hidden sm:inline">仅匹配</span>
                  </button>

                  {/* Compact Direction Segmented Buttons */}
                  <div className="flex items-center bg-surface border border-line rounded-md p-0.5 shrink-0 text-xs select-none">
                    <button
                      type="button"
                      onClick={() => setDirectionFilter('all')}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium transition whitespace-nowrap ${
                        directionFilter === 'all'
                          ? 'bg-subtle text-foreground shadow-sm'
                          : 'text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      全部 ({totalDataCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDirectionFilter('send')}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium transition whitespace-nowrap ${
                        directionFilter === 'send'
                          ? 'bg-emerald-500/20 text-emerald-300 font-semibold shadow-sm'
                          : 'text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      发送 ({sentCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDirectionFilter('receive')}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium transition whitespace-nowrap ${
                        directionFilter === 'receive'
                          ? 'bg-sky-500/20 text-sky-300 font-semibold shadow-sm'
                          : 'text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      接收 ({recvCount})
                    </button>
                    {systemCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setDirectionFilter('system')}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium transition whitespace-nowrap ${
                          directionFilter === 'system'
                            ? 'bg-subtle text-gray-200 shadow-sm'
                            : 'text-gray-500 hover:text-gray-300'
                        }`}
                      >
                        系统 ({systemCount})
                      </button>
                    )}
                  </div>
                </div>

                {/* Right Action Tools */}
                <div className="flex items-center gap-1 shrink-0">
                  <Tooltip content={autoScroll ? "已开启自动滚动" : "已暂停自动滚动"}>
                    <button
                      type="button"
                      onClick={() => setAutoScroll(!autoScroll)}
                      className={`h-7 px-2 rounded border text-xs flex items-center gap-1 transition ${
                        autoScroll
                          ? 'bg-accent/15 border-accent/30 text-accent hover:bg-accent/25'
                          : 'bg-surface border-line text-gray-400 hover:text-white'
                      }`}
                    >
                      <ArrowDownToLine className="w-3.5 h-3.5" />
                      <span className="hidden md:inline text-[11px]">滚动</span>
                    </button>
                  </Tooltip>

                  <Tooltip content="导出消息记录 (JSON)">
                    <button
                      type="button"
                      onClick={handleExportMessages}
                      disabled={messages.length === 0}
                      className="h-7 px-2 rounded bg-surface hover:bg-hover border border-line text-gray-300 hover:text-white text-xs flex items-center gap-1 disabled:opacity-40 transition"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span className="hidden md:inline text-[11px]">导出</span>
                    </button>
                  </Tooltip>

                  <Tooltip content="清空当前消息">
                    <button
                      type="button"
                      onClick={handleClearMessages}
                      disabled={messages.length === 0}
                      className="h-7 px-2 rounded bg-surface hover:bg-rose-500/20 border border-line text-gray-300 hover:text-rose-400 text-xs flex items-center gap-1 disabled:opacity-40 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span className="hidden md:inline text-[11px]">清空</span>
                    </button>
                  </Tooltip>
                </div>
              </div>

              {/* Timeline Message Feed */}
              <div ref={scrollContainerRef} className="flex-1 overflow-y-auto p-3 space-y-2.5 min-h-0">
                {visibleMessages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-gray-500 gap-2.5 py-12">
                    <Zap className="w-10 h-10 text-gray-600 stroke-1" />
                    <div className="text-xs font-medium text-gray-400">
                      {filterText.trim() && filterOnly
                        ? '没有找到匹配搜索条件的消息'
                        : status === 'connected'
                        ? '已建立 WebSocket 连接，可以在上方右侧编写并发送消息'
                        : '暂无消息记录，请在顶部输入 ws:// 或 wss:// 地址并点击“连接”'}
                    </div>
                    <div className="text-[11px] text-gray-600">
                      支持实时全双工通信、心跳保活、JSON/Text 消息高亮解析与全文字段搜索
                    </div>
                  </div>
                ) : (
                  visibleMessages.map((m, index) => {
                    const isMatch = matchedMessageIds.includes(m.id);
                    const isCurrentMatch = m.id === currentMatchId;

                    if (m.direction === 'system') {
                      return (
                        <div
                          id={`ws-msg-${m.id}`}
                          key={m.id}
                          className={`stream-item-perf flex items-center justify-center gap-2 py-1 text-[11px] text-gray-500 font-mono rounded px-2 transition ${
                            isCurrentMatch
                              ? 'bg-accent/20 text-accent ring-1 ring-accent/80 font-bold'
                              : isMatch
                              ? 'bg-subtle/80 text-gray-300'
                              : ''
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-gray-500" />
                          <span>{renderHighlightedText(m.data, filterText)}</span>
                          <span className="text-gray-600 text-[10px]">({m.timeStr})</span>
                        </div>
                      );
                    }

                    const isSend = m.direction === 'send';

                    return (
                      <div
                        id={`ws-msg-${m.id}`}
                        key={m.id}
                        className={`stream-item-perf rounded-lg border transition-all duration-150 overflow-hidden text-xs ${
                          isCurrentMatch
                            ? 'ring-2 ring-accent/90 shadow-lg shadow-accent/10'
                            : isMatch
                            ? 'ring-1 ring-accent/40'
                            : ''
                        } ${
                          isSend
                            ? 'border-emerald-500/20 bg-emerald-500/5 hover:bg-emerald-500/10'
                            : 'border-sky-500/20 bg-sky-500/5 hover:bg-sky-500/10'
                        }`}
                      >
                        {/* Message Header */}
                        <div className="px-3 py-1.5 flex items-center justify-between gap-2 border-b border-line/30 bg-subtle/40">
                          <div className="flex items-center gap-2">
                            {isSend ? (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-400 flex items-center gap-1 font-mono">
                                <ArrowUpRight className="w-3 h-3" />
                                <span>发送</span>
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-500/20 text-sky-400 flex items-center gap-1 font-mono">
                                <ArrowDownLeft className="w-3 h-3" />
                                <span>接收</span>
                              </span>
                            )}

                            <span className="text-[11px] text-gray-500 font-mono">
                              #{m.seq ?? dataMessageIndexMap.get(m.id) ?? index + 1}
                            </span>

                            {m.isJson && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedJsonIds((prev) => ({
                                    ...prev,
                                    [m.id]: !prev[m.id],
                                  }))
                                }
                                className={`p-1 rounded transition flex items-center justify-center ${
                                  expandedJsonIds[m.id]
                                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                    : 'bg-subtle hover:bg-hover text-gray-400 hover:text-gray-200 border border-line'
                                }`}
                                title={expandedJsonIds[m.id] ? "切换回纯文本视图" : "结构化格式化视图"}
                                aria-label={expandedJsonIds[m.id] ? "文本视图" : "结构化视图"}
                              >
                                {expandedJsonIds[m.id] ? (
                                  <Code2 className="w-3 h-3 text-amber-400" />
                                ) : (
                                  <ListTree className="w-3 h-3 text-amber-400" />
                                )}
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-3">
                            <span className="text-[11px] text-gray-500 font-mono">{m.timeStr}</span>
                            <span className="text-[11px] text-gray-500 font-mono">{m.size} B</span>

                            <Tooltip content={copiedId === m.id ? "已复制" : "复制"}>
                              <button
                                type="button"
                                onClick={() => handleCopyMessage(m)}
                                className="p-1 hover:bg-hover rounded text-gray-400 hover:text-white transition"
                              >
                                {copiedId === m.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </Tooltip>
                          </div>
                        </div>

                        {/* Message Body */}
                        <div className="p-3 bg-canvas/30">
                          {m.isJson && expandedJsonIds[m.id] ? (
                            <div className="rounded border border-line/60 bg-surface/50 overflow-hidden max-h-96">
                              <JsonCodeEditor
                                value={formatResponseText(m.data, 'json')}
                                readOnly={true}
                                format="json"
                                showToolbar={false}
                                minHeight="80px"
                                className="border-none rounded-none max-h-96"
                              />
                            </div>
                          ) : (
                            <pre className="font-mono text-xs text-gray-200 whitespace-pre-wrap break-all leading-relaxed max-h-80 overflow-y-auto">
                              {renderHighlightedText(m.data, filterText)}
                            </pre>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Tab 2: 握手与连接 (Connection Overview) */}
          {activeResponseTab === 'connection' && (
            <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-0 bg-canvas select-text">
              {/* Connection Summary Card */}
              <div className="p-4 rounded-lg border border-line bg-surface/40 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-xs text-foreground flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-accent" />
                    <span>WebSocket 连接概览</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const resolved = buildFullWsUrl(true);
                        navigator.clipboard.writeText(resolved);
                        setCopiedUrl(true);
                        setTimeout(() => setCopiedUrl(false), 2000);
                        toast.success('已复制完整连接地址');
                      }}
                      className="px-2 py-1 rounded bg-subtle hover:bg-hover border border-line text-xs text-gray-300 hover:text-white flex items-center gap-1 transition"
                    >
                      {copiedUrl ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span>已复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>复制地址</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="space-y-1">
                    <span className="text-gray-500 text-[11px]">实际连接 URL:</span>
                    <div className="font-mono text-accent bg-subtle p-2 rounded border border-line/50 break-all select-all">
                      {buildFullWsUrl(true) || '未指定地址'}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="text-gray-500 text-[11px]">连接状态与时长:</span>
                    <div className="bg-subtle p-2 rounded border border-line/50 flex items-center justify-between">
                      <span className="font-medium">
                        {status === 'connected' ? '已连接' : status === 'connecting' ? '正在连接' : status === 'error' ? '异常' : '未连接'}
                      </span>
                      <span className="font-mono text-gray-400">{elapsedDuration}</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="text-gray-500 text-[11px]">Sec-WebSocket-Protocol:</span>
                    <div className="bg-subtle p-2 rounded border border-line/50 font-mono text-gray-300">
                      {protocolsInput.trim() || '无子协议'}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="text-gray-500 text-[11px]">心跳保活状态:</span>
                    <div className="bg-subtle p-2 rounded border border-line/50 flex items-center justify-between">
                      <span>{heartbeatEnabled ? '已启用' : '未启用'}</span>
                      {heartbeatEnabled && (
                        <span className="font-mono text-accent">
                          {heartbeatInterval}s / &quot;{heartbeatMsg}&quot;
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Handshake Parameters (Query & Headers) */}
              <div className="p-4 rounded-lg border border-line bg-surface/40 space-y-3">
                <span className="font-semibold text-xs text-foreground flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-accent" />
                  <span>握手请求参数</span>
                </span>

                <div className="space-y-2">
                  <span className="text-xs text-gray-400 font-medium">URL 查询参数 (Query):</span>
                  {(api.request?.query?.parameter || []).filter((p) => isItemChecked(p) && p.key).length === 0 &&
                  inheritedQuery.filter((q) => !q.overridden && q.is_checked !== -1 && q.key).length === 0 ? (
                    <div className="text-xs text-gray-500 italic p-2 bg-subtle/50 rounded">无查询参数</div>
                  ) : (
                    <div className="rounded border border-line overflow-hidden">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-subtle text-gray-400 border-b border-line">
                          <tr>
                            <th className="px-3 py-1.5 font-medium">参数名 (Key)</th>
                            <th className="px-3 py-1.5 font-medium">参数值 (Value)</th>
                            <th className="px-3 py-1.5 font-medium w-28">来源</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line/40">
                          {inheritedQuery
                            .filter((q) => !q.overridden && q.is_checked !== -1 && q.key)
                            .map((q, i) => {
                              const resolvedKey = interpolate(q.key);
                              const resolvedVal = interpolate(q.value || '');
                              const hasVar = resolvedVal !== q.value || resolvedKey !== q.key;

                              return (
                                <tr key={`inh-q-${i}`} className="hover:bg-hover/40 font-mono text-[11px]">
                                  <td className="px-3 py-1.5 text-accent">{resolvedKey}</td>
                                  <td className="px-3 py-1.5 text-gray-300">
                                    {hasVar ? (
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-gray-400 font-sans text-[10px] bg-subtle px-1.5 py-0.5 rounded border border-line">
                                          {q.value}
                                        </span>
                                        <span className="text-gray-500">→</span>
                                        <span className="text-emerald-400 font-semibold">{resolvedVal}</span>
                                      </div>
                                    ) : (
                                      resolvedVal || '<空>'
                                    )}
                                  </td>
                                  <td className="px-3 py-1.5 text-amber-400/80 font-sans text-[10px]">
                                    {q.sourceName || '继承自父目录'}
                                  </td>
                                </tr>
                              );
                            })}
                          {(api.request?.query?.parameter || [])
                            .filter((p) => isItemChecked(p) && p.key)
                            .map((p, i) => {
                              const resolvedKey = interpolate(p.key);
                              const resolvedVal = interpolate(p.value || '');
                              const hasVar = resolvedVal !== p.value || resolvedKey !== p.key;

                              return (
                                <tr key={`dir-q-${i}`} className="hover:bg-hover/40 font-mono text-[11px]">
                                  <td className="px-3 py-1.5 text-accent">{resolvedKey}</td>
                                  <td className="px-3 py-1.5 text-gray-300">
                                    {hasVar ? (
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-gray-400 font-sans text-[10px] bg-subtle px-1.5 py-0.5 rounded border border-line">
                                          {p.value}
                                        </span>
                                        <span className="text-gray-500">→</span>
                                        <span className="text-emerald-400 font-semibold">{resolvedVal}</span>
                                      </div>
                                    ) : (
                                      resolvedVal || '<空>'
                                    )}
                                  </td>
                                  <td className="px-3 py-1.5 text-gray-500 font-sans text-[10px]">接口直接指定</td>
                                </tr>
                              );
                            })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="space-y-2 pt-2">
                  <span className="text-xs text-gray-400 font-medium">请求头 (Headers):</span>
                  {(api.request?.header?.parameter || []).filter((h) => isItemChecked(h) && h.key).length === 0 &&
                  inheritedHeaders.filter((h) => !h.overridden && h.is_checked !== -1 && h.key).length === 0 ? (
                    <div className="text-xs text-gray-500 italic p-2 bg-subtle/50 rounded">无自定义请求头</div>
                  ) : (
                    <div className="rounded border border-line overflow-hidden">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-subtle text-gray-400 border-b border-line">
                          <tr>
                            <th className="px-3 py-1.5 font-medium">Header 名</th>
                            <th className="px-3 py-1.5 font-medium">Header 值</th>
                            <th className="px-3 py-1.5 font-medium w-28">来源</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line/40">
                          {inheritedHeaders
                            .filter((h) => !h.overridden && h.is_checked !== -1 && h.key)
                            .map((h, i) => {
                              const resolvedKey = interpolate(h.key);
                              const resolvedVal = interpolate(h.value || '');
                              const hasVar = resolvedVal !== h.value || resolvedKey !== h.key;

                              return (
                                <tr key={`inh-h-${i}`} className="hover:bg-hover/40 font-mono text-[11px]">
                                  <td className="px-3 py-1.5 text-accent">{resolvedKey}</td>
                                  <td className="px-3 py-1.5 text-gray-300">
                                    {hasVar ? (
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-gray-400 font-sans text-[10px] bg-subtle px-1.5 py-0.5 rounded border border-line">
                                          {h.value}
                                        </span>
                                        <span className="text-gray-500">→</span>
                                        <span className="text-emerald-400 font-semibold">{resolvedVal}</span>
                                      </div>
                                    ) : (
                                      resolvedVal || '<空>'
                                    )}
                                  </td>
                                  <td className="px-3 py-1.5 text-amber-400/80 font-sans text-[10px]">
                                    {h.sourceName || '继承自父目录'}
                                  </td>
                                </tr>
                              );
                            })}
                          {(api.request?.header?.parameter || [])
                            .filter((h) => isItemChecked(h) && h.key)
                            .map((h, i) => {
                              const resolvedKey = interpolate(h.key);
                              const resolvedVal = interpolate(h.value || '');
                              const hasVar = resolvedVal !== h.value || resolvedKey !== h.key;

                              return (
                                <tr key={`dir-h-${i}`} className="hover:bg-hover/40 font-mono text-[11px]">
                                  <td className="px-3 py-1.5 text-accent">{resolvedKey}</td>
                                  <td className="px-3 py-1.5 text-gray-300">
                                    {hasVar ? (
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-gray-400 font-sans text-[10px] bg-subtle px-1.5 py-0.5 rounded border border-line">
                                          {h.value}
                                        </span>
                                        <span className="text-gray-500">→</span>
                                        <span className="text-emerald-400 font-semibold">{resolvedVal}</span>
                                      </div>
                                    ) : (
                                      resolvedVal || '<空>'
                                    )}
                                  </td>
                                  <td className="px-3 py-1.5 text-gray-500 font-sans text-[10px]">接口直接指定</td>
                                </tr>
                              );
                            })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Multi-language Code Generator Drawer */}
      <CodeDrawer
        isOpen={isCodeDrawerOpen}
        onClose={() => setIsCodeDrawerOpen(false)}
        api={mergedApiForCode}
        preUrl={wsPreUrl}
        availableVars={allVars}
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
  );
};
