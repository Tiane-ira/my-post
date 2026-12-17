import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Play,
  Square,
  Save,
  Trash2,
  Copy,
  Check,
  Search,
  ArrowDownToLine,
  Activity,
  Share2,
  Sparkles,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Filter,
  AlertCircle,
  Download,
  Code2,
  FileText,
  WrapText,
  ListTree,
  X,
  BookmarkPlus,
  Folder,
} from 'lucide-react';
import { ApiDetail, ApiTreeNode, GlobalParams, HttpMethod, HttpResponseResult, KeyValueItem, SseEventItem } from '../../../common/types';
import { ParamUtils } from '../../../common/paramUtils';
import { UrlUtils } from '../../../common/urlUtils';
import { DataImporters } from '../../../common/importers';
import { VariableItem, VariableInput } from './VariableInput';
import { RequestEditor } from './RequestEditor';
import { ResponseViewer } from './ResponseViewer';
import { Tooltip } from './Tooltip';
import { useFeedback } from './FeedbackContext';
import { JsonCodeEditor } from './JsonCodeEditor';
import { CodeDrawer } from './CodeDrawer';
import { MoveToModal } from './MoveToModal';
import { formatResponseText } from '../../../common/responseFormatter';
import { encodeUtf8ToBase64 } from '../../../common/responseUtils';

export type { SseEventItem };

/**
 * Format an SSE event into standard wire protocol block format:
 * event: <name>
 * data: <payload>
 * id: <id>
 */
export const formatEventRawBlock = (ev: SseEventItem): string => {
  if (ev.raw && ev.raw.trim()) {
    return ev.raw.trim().replace(/\r\n/g, '\n');
  }
  const lines: string[] = [];
  if (ev.event) {
    lines.push(`event: ${ev.event}`);
  }
  if (ev.data !== undefined) {
    const dLines = ev.data.split(/\r?\n/);
    for (const dl of dLines) {
      lines.push(`data: ${dl}`);
    }
  }
  if (ev.eventId) {
    lines.push(`id: ${ev.eventId}`);
  }
  return lines.join('\n');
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

/**
 * Lightweight JSON syntax colorizer that returns React nodes
 */
const highlightJson = (json: string): React.ReactNode => {
  if (!json) return null;

  const tokenRegex =
    /("(?:\\u[\da-fA-F]{4}|\\[^u]|[^\\"])*"(?:\s*:)?)|(\b(?:true|false|null)\b)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],])/g;

  const elements: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(json)) !== null) {
    if (match.index > lastIndex) {
      elements.push(json.substring(lastIndex, match.index));
    }
    const token = match[0];
    const keyMatch = match[1];
    const boolNullMatch = match[2];
    const numMatch = match[3];
    const punctMatch = match[4];

    if (keyMatch) {
      if (token.endsWith(':')) {
        const colonIdx = token.lastIndexOf(':');
        const keyPart = token.substring(0, colonIdx);
        const colonPart = token.substring(colonIdx);
        elements.push(
          <span key={`k-${match.index}`} className="text-sky-300 font-semibold">
            {keyPart}
          </span>,
          <span key={`c-${match.index}`} className="text-gray-400">
            {colonPart}
          </span>
        );
      } else {
        elements.push(
          <span key={`s-${match.index}`} className="text-emerald-300">
            {token}
          </span>
        );
      }
    } else if (boolNullMatch) {
      if (token === 'null') {
        elements.push(
          <span key={`nl-${match.index}`} className="text-rose-400 font-medium">
            {token}
          </span>
        );
      } else {
        elements.push(
          <span key={`b-${match.index}`} className="text-purple-400 font-medium">
            {token}
          </span>
        );
      }
    } else if (numMatch) {
      elements.push(
        <span key={`n-${match.index}`} className="text-amber-300 font-medium">
          {token}
        </span>
      );
    } else if (punctMatch) {
      elements.push(
        <span key={`p-${match.index}`} className="text-gray-400 font-bold">
          {token}
        </span>
      );
    } else {
      elements.push(token);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < json.length) {
    elements.push(json.substring(lastIndex));
  }

  return elements;
};

/**
 * Render a single line in SSE wire protocol format with keyword highlighting
 */
const renderHighlightedRawLine = (line: string, lineIdx: number, query?: string): React.ReactNode => {
  if (line.startsWith('event:')) {
    const val = line.slice(6);
    return (
      <div key={lineIdx} className="leading-5">
        <span className="text-sky-400 font-semibold">event:</span>
        <span className="text-sky-200">{renderHighlightedText(val, query || '')}</span>
      </div>
    );
  }
  if (line.startsWith('data:')) {
    const val = line.slice(5);
    const trimmed = val.trim();
    return (
      <div key={lineIdx} className="leading-5">
        <span className="text-emerald-400 font-semibold">data:</span>
        {trimmed === '[DONE]' ? (
          <span className="text-amber-400 font-bold ml-1.5 px-1 py-0.2 rounded bg-amber-500/15 border border-amber-500/25 text-[10px]">
            [DONE]
          </span>
        ) : (
          <span className="text-gray-200">{renderHighlightedText(val, query || '')}</span>
        )}
      </div>
    );
  }
  if (line.startsWith('id:')) {
    const val = line.slice(3);
    return (
      <div key={lineIdx} className="leading-5">
        <span className="text-amber-400 font-semibold">id:</span>
        <span className="text-amber-200">{renderHighlightedText(val, query || '')}</span>
      </div>
    );
  }
  if (line.startsWith('retry:')) {
    const val = line.slice(6);
    return (
      <div key={lineIdx} className="leading-5">
        <span className="text-purple-400 font-semibold">retry:</span>
        <span className="text-purple-200">{renderHighlightedText(val, query || '')}</span>
      </div>
    );
  }
  if (line.startsWith(':')) {
    return (
      <div key={lineIdx} className="leading-5 text-gray-500 italic">
        {renderHighlightedText(line, query || '')}
      </div>
    );
  }
  return (
    <div key={lineIdx} className="leading-5 text-gray-300">
      {renderHighlightedText(line, query || '')}
    </div>
  );
};

const methodColors: Record<string, string> = {
  GET: 'text-emerald-400',
  POST: 'text-amber-400',
  PUT: 'text-blue-400',
  DELETE: 'text-rose-400',
  PATCH: 'text-purple-400',
  HEAD: 'text-teal-400',
  OPTIONS: 'text-pink-400',
};

interface SseWorkbenchProps {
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
  onSseSnapshot?: (targetId: string, response: HttpResponseResult | null, events: SseEventItem[]) => void;
  reqHeightPercent?: number;
  onReqHeightPercentChange?: (percent: number) => void;
}

export const SseWorkbench: React.FC<SseWorkbenchProps> = ({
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
  onSseSnapshot,
  reqHeightPercent: reqHeightPercentProp,
  onReqHeightPercentChange,
}) => {
  const { toast } = useFeedback();
  const [isMoveModalOpen, setIsMoveModalOpen] = useState(false);

  const allVars = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const [k, v] of Object.entries(availableVars || {})) {
      map[k] = v.value;
    }
    for (const [k, v] of Object.entries(globalVars || {})) {
      map[k] = v;
    }
    for (const [k, v] of Object.entries(envVars || {})) {
      map[k] = v;
    }
    return map;
  }, [availableVars, globalVars, envVars]);

  const interpolate = (val: string): string => {
    if (!val || typeof val !== 'string') return val;
    return val.replace(/\{\{([^{}]+)\}\}/g, (_, key) => {
      const k = key.trim();
      return allVars[k] !== undefined ? allVars[k] : `{{${key}}}`;
    });
  };

  // Connection & Stream State
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [events, setEvents] = useState<SseEventItem[]>(() => api.response?.savedSseEvents || []);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [connectedTime, setConnectedTime] = useState<number | null>(null);
  const [elapsedDuration, setElapsedDuration] = useState('00:00');
  const [totalBytes, setTotalBytes] = useState(() => api.response?.savedResponse?.sizeBytes || 0);
  const [cumulativeEventsCount, setCumulativeEventsCount] = useState<number>(() => (api.response?.savedSseEvents || []).length);

  // Response snapshot for unified ResponseViewer tabs (headers, actual, console, examples)
  const [sseResponse, setSseResponse] = useState<HttpResponseResult | null>(() => api.response?.savedResponse || null);
  const [isCodeDrawerOpen, setIsCodeDrawerOpen] = useState(false);

  const savedSnapshotRef = useRef({
    response: api.response?.savedResponse || null,
    events: api.response?.savedSseEvents || [],
  });
  savedSnapshotRef.current = {
    response: api.response?.savedResponse || null,
    events: api.response?.savedSseEvents || [],
  };

  useEffect(() => {
    onSseSnapshot?.(api.target_id, sseResponse, events);
  }, [api.target_id, sseResponse, events, onSseSnapshot]);

  // Compute all implicit / inherited parameters from global params, parent folders, Auth, and SSE system defaults
  const { headers: inheritedHeaders, query: inheritedQuery } = React.useMemo(() => {
    return ParamUtils.computeImplicitParams(api, treeItems, folderDetails, { isSse: true, globalParams });
  }, [api, treeItems, folderDetails, globalParams]);

  // Current folder name lookup
  const currentFolderName = React.useMemo(() => {
    const treeNode = (treeItems || []).find((t) => t.target_id === api.target_id);
    const parentId = (treeNode && treeNode.parent_id !== undefined) ? treeNode.parent_id : (api.parent_id || '0');
    if (!parentId || parentId === '0') return '根目录';
    const parentNode = (treeItems || []).find((t) => t.target_id === parentId);
    return parentNode?.name || '指定目录';
  }, [api.target_id, api.parent_id, treeItems]);

  // Streaming real-time area UI state
  const [filterText, setFilterText] = useState('');
  const [filterOnly, setFilterOnly] = useState(false);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const sseSearchInputRef = useRef<HTMLInputElement>(null);
  const [selectedEventType, setSelectedEventType] = useState<string>('all');
  const [autoScroll, setAutoScroll] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedEvents, setExpandedEvents] = useState<Record<string, boolean>>({});
  const [treeEventIds, setTreeEventIds] = useState<Record<string, boolean>>({});

  // View mode inside streaming response body: 'pretty' (美化响应) vs 'raw' (原始报文)
  const [responseViewMode, setResponseViewMode] = useState<'pretty' | 'raw'>('pretty');
  const [wrapRawLines, setWrapRawLines] = useState<boolean>(true);
  const [allExpanded, setAllExpanded] = useState<boolean>(true);

  // Vertical split resizer state between RequestEditor and ResponseViewer
  const [internalReqHeightPercent, setInternalReqHeightPercent] = useState<number>(
    reqHeightPercentProp ?? 42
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
  const splitContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      const relativeY = e.clientY - rect.top;
      const totalH = rect.height;
      if (totalH > 0) {
        const percent = Math.round(Math.min(Math.max((relativeY / totalH) * 100, 15), 85) * 10) / 10;
        updateReqHeightPercent(percent);
      }
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'row-resize';

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('blur', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('blur', handleMouseUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
  }, [isDragging, updateReqHeightPercent]);

  const abortControllerRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<any>(null);
  const currentStreamIdRef = useRef<string | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  // Performance & Capacity Refs
  const sseSeqRef = useRef<number>(0);
  const pendingEventsRef = useRef<SseEventItem[]>([]);
  const sseRafIdRef = useRef<number | null>(null);

  // Flush queued events into React state in a high-efficiency RAF batch without frame limit
  const flushPendingSseEvents = () => {
    if (sseRafIdRef.current) {
      cancelAnimationFrame(sseRafIdRef.current);
      sseRafIdRef.current = null;
    }
    if (pendingEventsRef.current.length === 0) return;

    const batch = pendingEventsRef.current;
    pendingEventsRef.current = [];

    setEvents((prev) => [...prev, ...batch]);
  };

  // Clean up RAF on unmount
  useEffect(() => {
    return () => {
      if (sseRafIdRef.current) {
        cancelAnimationFrame(sseRafIdRef.current);
      }
    };
  }, []);

  // Auto scroll effect
  useEffect(() => {
    if (autoScroll && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
  }, [events, autoScroll]);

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

  // Clean up on unmount or api change
  // Clean up and reset stream state on unmount or api change: avoids cross-talk
  useEffect(() => {
    if (currentStreamIdRef.current && window.mypostAPI?.stopSseStream) {
      window.mypostAPI.stopSseStream(currentStreamIdRef.current);
      currentStreamIdRef.current = null;
    }
    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
    }
    sseSeqRef.current++;
    const initialEvents = savedSnapshotRef.current.events || [];
    const initialResp = savedSnapshotRef.current.response || null;
    setEvents(initialEvents);
    setCumulativeEventsCount(initialEvents.length);
    pendingEventsRef.current = [];
    setSseResponse(initialResp);
    setStatus('idle');
    setTotalBytes(initialResp?.sizeBytes || 0);
    setFilterText('');
    setActiveMatchIndex(0);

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
          query: { parameter: queryParams },
          path: { parameter: pathParams },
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
            path: { parameter: extracted },
          },
        });
      }
    }

    return () => {
      if (currentStreamIdRef.current && window.mypostAPI?.stopSseStream) {
        window.mypostAPI.stopSseStream(currentStreamIdRef.current);
      }
      if (cleanupListenersRef.current) {
        cleanupListenersRef.current();
        cleanupListenersRef.current = null;
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [api.target_id]);

  const methodColors: Record<HttpMethod, string> = {
    GET: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
    POST: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
    PUT: 'text-blue-400 bg-blue-500/10 border-blue-500/30',
    DELETE: 'text-rose-400 bg-rose-500/10 border-rose-500/30',
    PATCH: 'text-purple-400 bg-purple-500/10 border-purple-500/30',
    HEAD: 'text-teal-400 bg-teal-500/10 border-teal-500/30',
    OPTIONS: 'text-gray-400 bg-gray-500/10 border-gray-500/30',
  };


  // Interpolate URL with variables, apply path parameters, and ensure valid protocol
  const resolveUrl = (
    rawUrl: string,
    pathParams?: KeyValueItem[]
  ): { fullUrl: string; appliedPathParams: Record<string, string> } => {
    let finalUrl = (rawUrl || '').trim();
    if (!finalUrl) return { fullUrl: '', appliedPathParams: {} };
    const { url: pathApplied, appliedParams } = UrlUtils.applyPathParams(
      finalUrl,
      pathParams ?? api.request?.path?.parameter,
      interpolate
    );
    const fullUrl = UrlUtils.buildRequestUrl(pathApplied, preUrl);
    return { fullUrl, appliedPathParams: appliedParams };
  };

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

    const currentQuery = api.request?.query?.parameter || [];
    const currentPath = api.request?.path?.parameter || [];
    const { cleanUrl, queryParams } = UrlUtils.syncUrlToParams(newUrl, currentQuery);
    const pathParams = UrlUtils.extractPathParams(cleanUrl, currentPath);

    onChange({
      ...api,
      url: cleanUrl,
      request: {
        ...api.request,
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

  const processSseChunk = (
    chunk: string,
    state: { buffer: string }
  ): SseEventItem[] => {
    state.buffer += chunk;
    const messages = state.buffer.split(/\r?\n\r?\n/);
    state.buffer = messages.pop() || '';

    const newItems: SseEventItem[] = [];
    for (const msg of messages) {
      if (!msg.trim()) continue;

      let currentEvent = 'message';
      let currentId: string | undefined = undefined;
      const dataLines: string[] = [];

      const lines = msg.split(/\r?\n/);
      for (const line of lines) {
        if (line.startsWith(':')) {
          continue;
        } else if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        } else if (line.startsWith('id:')) {
          currentId = line.slice(3).trim();
        }
      }

      // Skip pure heartbeat / comment frames (e.g. :ok)
      if (dataLines.length === 0 && !currentId && currentEvent === 'message') {
        continue;
      }

      const rawData = dataLines.join('\n');
      let isJson = false;
      let prettyData = rawData;
      try {
        const parsed = JSON.parse(rawData);
        isJson = true;
        prettyData = JSON.stringify(parsed, null, 2);
      } catch {
        isJson = false;
        prettyData = rawData;
      }

      const now = new Date();
      const timeStr =
        now.toTimeString().split(' ')[0] +
        '.' +
        String(now.getMilliseconds()).padStart(3, '0');

      sseSeqRef.current += 1;

      newItems.push({
        id: `sse-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        seq: sseSeqRef.current,
        eventId: currentId,
        event: currentEvent,
        data: rawData,
        prettyData,
        timestamp: Date.now(),
        timeStr,
        size: new TextEncoder().encode(msg).length,
        raw: msg,
        isJson,
      });
    }
    return newItems;
  };

  const handleDisconnect = () => {
    flushPendingSseEvents();
    if (currentStreamIdRef.current && window.mypostAPI?.stopSseStream) {
      window.mypostAPI.stopSseStream(currentStreamIdRef.current);
      currentStreamIdRef.current = null;
    }
    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setStatus('idle');
    setSseResponse((prev) =>
      prev
        ? {
            ...prev,
            logs: [...(prev.logs || []), `[${new Date().toLocaleTimeString()}] 已断开 SSE 连接`],
          }
        : prev
    );
    toast.info('已主动断开 SSE 连接');
  };

  const handleStartStream = async () => {
    if (status === 'connecting' || status === 'connected') {
      handleDisconnect();
      return;
    }

    setErrorMessage(null);
    const { fullUrl: resolvedUrl, appliedPathParams: pathRecord } = resolveUrl(
      api.url,
      api.request?.path?.parameter
    );
    if (!resolvedUrl) {
      toast.error('请输入有效的 SSE 请求 URL 地址');
      return;
    }

    // Reset previous connection state cleanly so only current request data is shown
    setEvents([]);
    setSseResponse(null);
    pendingEventsRef.current = [];
    sseSeqRef.current = 0;
    setTotalBytes(0);
    setCumulativeEventsCount(0);
    setFilterText('');
    setActiveMatchIndex(0);
    setSelectedEventType('all');

    setStatus('connecting');

    try {
      // Construct URL with query parameters (including inherited query params)
      const [cleanResolvedUrl, existingQuery] = resolvedUrl.split('?', 2);
      const urlObj = new URL(cleanResolvedUrl);
      const queryParams = api.request?.query?.parameter || [];
      const queryRecord: Record<string, string | string[]> = {};

      if (existingQuery) {
        const sp = new URLSearchParams(existingQuery);
        sp.forEach((val, key) => {
          const hasInDirect = queryParams.some(
            (p) => p.is_checked === 1 && p.key === key && (p.value || '') === val
          );
          const hasInInherited = inheritedQuery.some(
            (p) => !p.overridden && p.is_checked !== -1 && p.key === key && (p.value || '') === val
          );
          if (!hasInDirect && !hasInInherited) {
            urlObj.searchParams.append(key, val);
            queryRecord[key] = val;
          }
        });
      }

      for (const inh of inheritedQuery) {
        if (!inh.overridden && inh.is_checked !== -1 && inh.key) {
          const interpKey = interpolate(inh.key);
          const interpVal = interpolate(inh.value || '');
          urlObj.searchParams.append(interpKey, interpVal);
          if (queryRecord[interpKey] !== undefined) {
            queryRecord[interpKey] = Array.isArray(queryRecord[interpKey])
              ? [...(queryRecord[interpKey] as string[]), interpVal]
              : [queryRecord[interpKey] as string, interpVal];
          } else {
            queryRecord[interpKey] = interpVal;
          }
        }
      }

      for (const p of queryParams) {
        if (p.is_checked === 1 && p.key) {
          const interpKey = interpolate(p.key);
          const interpVal = interpolate(p.value || '');

          if ((p.data_type === 'array' || p.type === 'array') && interpVal.startsWith('[') && interpVal.endsWith(']')) {
            try {
              const parsed = JSON.parse(interpVal);
              if (Array.isArray(parsed)) {
                for (const elem of parsed) {
                  const elemStr = String(elem);
                  urlObj.searchParams.append(interpKey, elemStr);
                  if (queryRecord[interpKey] !== undefined) {
                    queryRecord[interpKey] = Array.isArray(queryRecord[interpKey])
                      ? [...(queryRecord[interpKey] as string[]), elemStr]
                      : [queryRecord[interpKey] as string, elemStr];
                  } else {
                    queryRecord[interpKey] = [elemStr];
                  }
                }
                continue;
              }
            } catch {}
          }

          urlObj.searchParams.append(interpKey, interpVal);
          if (queryRecord[interpKey] !== undefined) {
            queryRecord[interpKey] = Array.isArray(queryRecord[interpKey])
              ? [...(queryRecord[interpKey] as string[]), interpVal]
              : [queryRecord[interpKey] as string, interpVal];
          } else {
            queryRecord[interpKey] = interpVal;
          }
        }
      }

      // Construct headers (including inherited headers) with case-insensitive deduplication
      const headerKeyLookup = new Map<string, string>();
      const headers: Record<string, string> = {};

      const setHeader = (k: string, v: string) => {
        if (!k) return;
        const lower = k.trim().toLowerCase();
        const existingKey = headerKeyLookup.get(lower);
        if (existingKey && existingKey !== k) {
          delete headers[existingKey];
        }
        headerKeyLookup.set(lower, k);
        headers[k] = v;
      };

      for (const inh of inheritedHeaders) {
        if (!inh.overridden && inh.is_checked !== -1 && inh.key) {
          setHeader(interpolate(inh.key), interpolate(inh.value || ''));
        }
      }
      const isAcceptDisabled = inheritedHeaders.some(
        (h) => h.source === 'system' && h.key === 'Accept' && h.is_checked === -1
      );
      const isCacheControlDisabled = inheritedHeaders.some(
        (h) => h.source === 'system' && h.key === 'Cache-Control' && h.is_checked === -1
      );
      if (!isAcceptDisabled) {
        setHeader('Accept', headers['Accept'] || 'text/event-stream, text/*, */*');
      }
      if (!isCacheControlDisabled) {
        setHeader('Cache-Control', headers['Cache-Control'] || 'no-cache');
      }

      const headerParams = api.request?.header?.parameter || [];
      for (const h of headerParams) {
        if (h.is_checked === 1 && h.key) {
          setHeader(interpolate(h.key), interpolate(h.value || ''));
        }
      }

      // Cookies (global cookies < API cookies, respecting disabled_inherited)
      const mergedSseApi = ParamUtils.mergeApiWithFolderParams(api, treeItems, folderDetails, globalParams);
      const isCheckedSseItem = (c: any) =>
        c && (c.is_checked === undefined || c.is_checked === 1 || c.is_checked === true || c.is_checked === '1');
      const shouldEncodeSseCookie = api.request?.cookie?.cookie_url_encode !== 0;
      const cookieStrings = (mergedSseApi.request?.cookie?.parameter || [])
        .filter((c) => isCheckedSseItem(c) && c.key)
        .map((c) => {
          const ck = interpolate(c.key);
          const cv = interpolate(c.value || '');
          return `${ck}=${shouldEncodeSseCookie ? encodeURIComponent(cv) : cv}`;
        });
      if (cookieStrings.length > 0) {
        setHeader('Cookie', cookieStrings.join('; '));
      }

      // Auth headers (supports 'inherit' -> folder/global auth, respecting disabled_inherited)
      const auth = mergedSseApi.request?.auth;
      if (auth?.type === 'bearer' && auth.bearer?.token) {
        setHeader('Authorization', `Bearer ${interpolate(auth.bearer.token)}`);
      } else if (auth?.type === 'basic' && auth.basic?.username) {
        const creds = encodeUtf8ToBase64(`${interpolate(auth.basic.username)}:${interpolate(auth.basic.password || '')}`);
        setHeader('Authorization', `Basic ${creds}`);
      } else if (auth?.type === 'apikey' && auth.apikey?.key && auth.apikey?.value) {
        const k = interpolate(auth.apikey.key);
        const v = interpolate(auth.apikey.value);
        if (auth.apikey.in === 'header') {
          setHeader(k, v);
        } else {
          urlObj.searchParams.append(k, v);
        }
      }

      // Request Body (for POST/PUT/PATCH/DELETE)
      const method = api.method || 'GET';
      let body: string | undefined = undefined;
      const bodyMode = api.request?.body?.mode || 'none';
      if (method !== 'GET' && method !== 'HEAD') {
        if (bodyMode === 'raw') {
          body = interpolate(api.request?.body?.raw || '');
          if (!headers['Content-Type']) {
            const rawType = api.request?.body?.raw_type || 'json';
            setHeader(
              'Content-Type',
              rawType === 'json'
                ? 'application/json'
                : rawType === 'xml'
                ? 'application/xml'
                : 'text/plain'
            );
          }
        } else if (bodyMode === 'urlencoded') {
          const mergedItems = (mergedSseApi.request?.body?.urlencoded?.length
            ? mergedSseApi.request.body.urlencoded
            : mergedSseApi.request?.body?.parameter) || [];
          const searchParams = new URLSearchParams();
          for (const item of mergedItems.filter((i) => isCheckedSseItem(i) && i.key)) {
            searchParams.append(interpolate(item.key), interpolate(item.value || ''));
          }
          body = searchParams.toString();
          if (!headers['Content-Type']) {
            setHeader('Content-Type', 'application/x-www-form-urlencoded');
          }
        } else if (bodyMode === 'form-data') {
          const mergedItems = mergedSseApi.request?.body?.parameter || [];
          const searchParams = new URLSearchParams();
          for (const item of mergedItems.filter((i) => isCheckedSseItem(i) && i.key)) {
            searchParams.append(interpolate(item.key), interpolate(item.value || ''));
          }
          body = searchParams.toString();
        }
      }

      const reqTimeStr = new Date().toLocaleTimeString();
      const initialLogs: string[] = [
        `[${reqTimeStr}] [REQ] 发起 SSE 连接: ${method} ${urlObj.toString()}`,
      ];
      if (Object.keys(headers).length > 0) {
        initialLogs.push(`[${reqTimeStr}] [REQ-HEADER] ${JSON.stringify(headers)}`);
      }
      if (Object.keys(queryRecord).length > 0) {
        initialLogs.push(`[${reqTimeStr}] [REQ-QUERY] ${JSON.stringify(queryRecord)}`);
      }
      if (Object.keys(pathRecord).length > 0) {
        initialLogs.push(`[${reqTimeStr}] [REQ-PATH] ${JSON.stringify(pathRecord)}`);
      }
      if (bodyMode !== 'none' && body) {
        initialLogs.push(`[${reqTimeStr}] [REQ-BODY] (mode: ${bodyMode}) ${body}`);
      }

      // Initial response state with actual request snapshot
      const initialResponse: HttpResponseResult = {
        statusCode: 0,
        statusText: 'Connecting...',
        timeMs: 0,
        sizeBytes: 0,
        headers: {},
        cookies: [],
        data: null,
        rawText: '',
        actualRequest: {
          url: api.url,
          fullUrl: urlObj.toString(),
          method,
          headers,
          queryParams: queryRecord,
          pathParams: pathRecord,
          bodyMode,
          bodyData: body,
        },
        logs: initialLogs,
      };
      setSseResponse(initialResponse);

      // Prefer Node.js native streaming IPC bridge (bypasses CORS, preflight & browser limits)
      if (window.mypostAPI?.startSseStream) {
        const streamId = `sse-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        currentStreamIdRef.current = streamId;
        const parserState = { buffer: '' };

        const unsubs: Array<() => void> = [];

        unsubs.push(
          window.mypostAPI.onSseConnected(streamId, (info: { statusCode: number; headers: any }) => {
            const resTime = new Date().toLocaleTimeString();
            setStatus('connected');
            setConnectedTime(Date.now());
            setSseResponse((prev) => ({
              ...(prev || initialResponse),
              statusCode: info?.statusCode || 200,
              statusText: 'OK (EventStream)',
              headers: info?.headers || {},
              logs: [
                ...(prev?.logs || []),
                `[${resTime}] [RES] SSE 连接成功建立 (HTTP ${info?.statusCode || 200})`,
                ...(info?.headers && Object.keys(info.headers).length > 0
                  ? [`[${resTime}] [RES-HEADER] ${JSON.stringify(info.headers)}`]
                  : []),
              ],
            }));
            toast.success('已成功连接 SSE 事件流');
          })
        );

        unsubs.push(
          window.mypostAPI.onSseChunk(streamId, (chunk: string) => {
            const chunkBytes = new TextEncoder().encode(chunk).length;
            setTotalBytes((prev) => {
              const next = prev + chunkBytes;
              setSseResponse((r) => (r ? { ...r, sizeBytes: next } : r));
              return next;
            });
            const newEvents = processSseChunk(chunk, parserState);
            if (newEvents.length > 0) {
              setCumulativeEventsCount((prev) => prev + newEvents.length);
              pendingEventsRef.current.push(...newEvents);
              if (!sseRafIdRef.current) {
                sseRafIdRef.current = requestAnimationFrame(flushPendingSseEvents);
              }
            }
          })
        );

        unsubs.push(
          window.mypostAPI.onSseEnd(streamId, () => {
            flushPendingSseEvents();
            if (cleanupListenersRef.current) {
              cleanupListenersRef.current();
              cleanupListenersRef.current = null;
            }
            currentStreamIdRef.current = null;
            setStatus('idle');
            setSseResponse((prev) =>
              prev
                ? {
                    ...prev,
                    logs: [...(prev.logs || []), `[${new Date().toLocaleTimeString()}] SSE 事件流已结束`],
                  }
                : prev
            );
            toast.info('SSE 事件流已结束');
          })
        );

        unsubs.push(
          window.mypostAPI.onSseError(streamId, (err: string) => {
            flushPendingSseEvents();
            if (cleanupListenersRef.current) {
              cleanupListenersRef.current();
              cleanupListenersRef.current = null;
            }
            currentStreamIdRef.current = null;
            const errTime = new Date().toLocaleTimeString();
            setStatus('error');
            setErrorMessage(err);
            setSseResponse((prev) =>
              prev
                ? {
                    ...prev,
                    statusCode: prev.statusCode || 500,
                    statusText: 'Error',
                    error: err,
                    logs: [...(prev.logs || []), `[${errTime}] [ERROR] SSE 连接异常: ${err}`],
                  }
                : prev
            );
            toast.error(`SSE 连接失败: ${err}`);
          })
        );

        cleanupListenersRef.current = () => {
          unsubs.forEach((fn) => fn());
        };

        const started = await window.mypostAPI.startSseStream(streamId, {
          url: urlObj.toString(),
          method,
          headers,
          body,
        });

        if (!started) {
          throw new Error('启动 SSE 连接失败');
        }
      } else {
        // Fallback for non-Electron / web environments
        const abortController = new AbortController();
        abortControllerRef.current = abortController;

        const response = await fetch(urlObj.toString(), {
          method,
          headers,
          body,
          signal: abortController.signal,
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status} ${response.statusText}`);
        }

        if (!response.body) {
          throw new Error('服务器未返回可读取的流式响应体 (response.body is null)');
        }

        setStatus('connected');
        setConnectedTime(Date.now());
        const resHeaders: Record<string, string> = {};
        response.headers.forEach((v, k) => {
          resHeaders[k] = v;
        });

        const resTime = new Date().toLocaleTimeString();
        setSseResponse((prev) => ({
          ...(prev || initialResponse),
          statusCode: response.status,
          statusText: response.statusText || 'OK',
          headers: resHeaders,
          logs: [
            ...(prev?.logs || []),
            `[${resTime}] [RES] SSE 连接成功建立 (HTTP ${response.status})`,
            ...(Object.keys(resHeaders).length > 0
              ? [`[${resTime}] [RES-HEADER] ${JSON.stringify(resHeaders)}`]
              : []),
          ],
        }));
        toast.success('已成功连接 SSE 事件流');

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        const parserState = { buffer: '' };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          const chunk = decoder.decode(value, { stream: true });
          const chunkBytes = value.length;
          setTotalBytes((prev) => {
            const next = prev + chunkBytes;
            setSseResponse((r) => (r ? { ...r, sizeBytes: next } : r));
            return next;
          });

          const newEvents = processSseChunk(chunk, parserState);
          if (newEvents.length > 0) {
            setCumulativeEventsCount((prev) => prev + newEvents.length);
            pendingEventsRef.current.push(...newEvents);
            if (!sseRafIdRef.current) {
              sseRafIdRef.current = requestAnimationFrame(flushPendingSseEvents);
            }
          }
        }

        flushPendingSseEvents();
        setStatus('idle');
        setSseResponse((prev) =>
          prev
            ? {
                ...prev,
                logs: [...(prev.logs || []), `[${new Date().toLocaleTimeString()}] SSE 事件流已结束`],
              }
            : prev
        );
        toast.info('SSE 事件流已正常结束');
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        setStatus('idle');
      } else {
        const errTime = new Date().toLocaleTimeString();
        setStatus('error');
        setErrorMessage(err.message || '连接失败');
        setSseResponse((prev) =>
          prev
            ? {
                ...prev,
                statusCode: prev.statusCode || 500,
                statusText: 'Error',
                error: err.message || '连接失败',
                logs: [...(prev.logs || []), `[${errTime}] [ERROR] SSE 连接失败: ${err.message || err}`],
              }
            : prev
        );
        toast.error(`SSE 连接失败: ${err.message || err}`);
      }
    } finally {
      abortControllerRef.current = null;
    }
  };

  const toggleAllExpanded = () => {
    const nextState = !allExpanded;
    setAllExpanded(nextState);
    const newMap: Record<string, boolean> = {};
    for (const ev of events) {
      newMap[ev.id] = nextState;
    }
    setExpandedEvents(newMap);
  };

  const handleClearEvents = () => {
    if (sseRafIdRef.current) {
      cancelAnimationFrame(sseRafIdRef.current);
      sseRafIdRef.current = null;
    }
    pendingEventsRef.current = [];
    setEvents([]);
    setTotalBytes(0);
    setCumulativeEventsCount(0);
    sseSeqRef.current = 0;
    setExpandedEvents({});
    setSseResponse((prev) => (prev ? { ...prev, sizeBytes: 0 } : null));
    toast.success('已清空事件列表与统计');
  };

  const handleCopyEvent = (ev: SseEventItem) => {
    const textToCopy = ev.prettyData || ev.data;
    navigator.clipboard.writeText(textToCopy);
    setCopiedId(ev.id);
    setTimeout(() => setCopiedId(null), 1500);
    toast.success('已复制事件数据');
  };

  const toggleExpand = (id: string) => {
    setExpandedEvents((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Distinct event types
  const distinctEventTypes = useMemo(() => {
    const set = new Set<string>();
    for (const e of events) set.add(e.event);
    return Array.from(set);
  }, [events]);

  // Search matching predicate covering all SSE event content (event name, event ID, data, timeStr, seq, raw)
  const sseEventMatchesQuery = (ev: SseEventItem, query: string): boolean => {
    if (!query) return false;
    const q = query.toLowerCase();
    if (ev.data && ev.data.toLowerCase().includes(q)) return true;
    if (ev.event && ev.event.toLowerCase().includes(q)) return true;
    if (ev.eventId && ev.eventId.toLowerCase().includes(q)) return true;
    if (ev.timeStr && ev.timeStr.toLowerCase().includes(q)) return true;
    if (ev.seq !== undefined && String(ev.seq).includes(q)) return true;
    if (ev.raw && ev.raw.toLowerCase().includes(q)) return true;
    return false;
  };

  // Visible events depending on event type filter and filterOnly mode
  const visibleEvents = useMemo(() => {
    const trimmed = filterText.trim();
    return events.filter((ev) => {
      if (selectedEventType !== 'all' && ev.event !== selectedEventType) {
        return false;
      }
      if (filterOnly && trimmed) {
        return sseEventMatchesQuery(ev, trimmed);
      }
      return true;
    });
  }, [events, selectedEventType, filterOnly, filterText]);

  // Matching event IDs within currently visible events
  const matchedEventIds = useMemo(() => {
    const trimmed = filterText.trim();
    if (!trimmed) return [];
    return visibleEvents.filter((ev) => sseEventMatchesQuery(ev, trimmed)).map((ev) => ev.id);
  }, [visibleEvents, filterText]);

  const currentMatchEventId = matchedEventIds[activeMatchIndex] || null;

  const scrollToEvent = (evId: string) => {
    const el = document.getElementById(`sse-ev-${evId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const handleNextSseMatch = () => {
    if (matchedEventIds.length === 0) return;
    const nextIdx = (activeMatchIndex + 1) % matchedEventIds.length;
    setActiveMatchIndex(nextIdx);
    scrollToEvent(matchedEventIds[nextIdx]);
  };

  const handlePrevSseMatch = () => {
    if (matchedEventIds.length === 0) return;
    const prevIdx = (activeMatchIndex - 1 + matchedEventIds.length) % matchedEventIds.length;
    setActiveMatchIndex(prevIdx);
    scrollToEvent(matchedEventIds[prevIdx]);
  };

  // Full raw text representation in standard SSE format (event / data / id)
  const fullRawText = useMemo(() => {
    return visibleEvents.map((ev) => formatEventRawBlock(ev)).join('\n\n');
  }, [visibleEvents]);

  const handleCopyAll = () => {
    if (responseViewMode === 'raw') {
      navigator.clipboard.writeText(fullRawText);
      toast.success('已复制全部原始流式报文');
    } else {
      const all = visibleEvents
        .map((e) => `[${e.timeStr}] event: ${e.event}\ndata: ${e.prettyData || e.data}`)
        .join('\n\n');
      navigator.clipboard.writeText(all);
      toast.success('已复制全部美化事件流');
    }
  };

  const handleExportJson = () => {
    const exportData = {
      exportedAt: new Date().toISOString(),
      url: api.url,
      stats: {
        retainedCount: events.length,
        cumulativeEventsCount,
        totalBytes,
      },
      events,
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sse-events-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('已导出事件数据');
  };

  // Customized Real-time Streaming Body Component (for ResponseViewer's streamingBodySlot)
  const streamingBodySlot = (
    <div className="h-full flex flex-col min-h-0 bg-canvas overflow-hidden">
      {/* Stream Sub-Toolbar */}
      <div className="min-h-10 border-b border-line px-3 py-1 flex flex-wrap items-center justify-between gap-2 bg-subtle/30 shrink-0 min-w-0">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          {/* Response Display Mode Switch: 美化响应 vs 原始报文 */}
          <div className="flex items-center bg-subtle border border-line rounded-md p-0.5 shrink-0 text-xs select-none">
            <button
              type="button"
              onClick={() => setResponseViewMode('pretty')}
              className={`px-2 py-0.5 rounded text-[11px] font-medium flex items-center gap-1 transition ${
                responseViewMode === 'pretty'
                  ? 'bg-surface text-accent font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
              title="美化结构展示"
            >
              <Code2 className="w-3 h-3" />
              <span>美化</span>
            </button>
            <button
              type="button"
              onClick={() => setResponseViewMode('raw')}
              className={`px-2 py-0.5 rounded text-[11px] font-medium flex items-center gap-1 transition ${
                responseViewMode === 'raw'
                  ? 'bg-surface text-accent font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
              title="原始网络报文"
            >
              <FileText className="w-3 h-3" />
              <span>原始</span>
            </button>
          </div>

          {/* Search Box with match navigation & clear */}
          <div className="relative flex items-center flex-1 sm:flex-initial min-w-[140px] max-w-[260px]">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 pointer-events-none" />
            <input
              ref={sseSearchInputRef}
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
                    handlePrevSseMatch();
                  } else {
                    handleNextSseMatch();
                  }
                } else if (e.key === 'Escape') {
                  setFilterText('');
                  setActiveMatchIndex(0);
                }
              }}
              placeholder="搜索事件、数据、ID..."
              className="w-full bg-subtle border border-line focus:border-accent rounded-lg pl-8 pr-16 py-1 text-xs text-foreground placeholder-gray-500 focus:outline-none transition shadow-inner font-sans"
            />

            {/* Match counter & navigation controls inside search box */}
            {filterText.trim() && (
              <div className="absolute right-1.5 flex items-center gap-0.5">
                <span className="text-[10px] font-mono text-gray-400 px-1 select-none">
                  {matchedEventIds.length > 0 ? `${activeMatchIndex + 1}/${matchedEventIds.length}` : '0/0'}
                </span>
                <button
                  type="button"
                  onClick={handlePrevSseMatch}
                  disabled={matchedEventIds.length === 0}
                  className="p-0.5 hover:bg-hover rounded text-gray-400 hover:text-white disabled:opacity-30 transition"
                  title="上一个匹配"
                >
                  <ChevronUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={handleNextSseMatch}
                  disabled={matchedEventIds.length === 0}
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
            className={`h-7 px-2 rounded-md border text-xs flex items-center gap-1 transition shrink-0 select-none ${
              filterOnly
                ? 'bg-accent/20 border-accent/40 text-accent font-medium'
                : 'bg-subtle hover:bg-hover border-line text-gray-400 hover:text-gray-200'
            }`}
            title={filterOnly ? "当前为仅展示匹配项模式，点击切换回全量展示" : "点击仅展示匹配项"}
          >
            <Filter className="w-3 h-3" />
            <span>仅匹配</span>
          </button>

          {/* Filter by Event Type */}
          {distinctEventTypes.length > 1 && (
            <div className="relative shrink-0 flex items-center">
              <select
                value={selectedEventType}
                onChange={(e) => setSelectedEventType(e.target.value)}
                className="appearance-none bg-subtle hover:bg-hover border border-line text-gray-300 text-xs pl-2.5 pr-6 py-1 rounded cursor-pointer focus:outline-none focus:border-accent transition shadow-sm"
                title="筛选事件类型"
              >
                <option value="all" className="bg-surface text-gray-200">
                  所有事件 ({distinctEventTypes.length})
                </option>
                {distinctEventTypes.map((t) => (
                  <option key={t} value={t} className="bg-surface text-gray-200">
                    {t}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3 h-3 text-gray-400 absolute right-1.5 pointer-events-none" />
            </div>
          )}

          <span className="text-[11px] text-gray-500 font-mono shrink-0 hidden lg:inline">
            {events.length} 个事件
          </span>
        </div>

        {/* Right Action Buttons */}
        <div className="flex items-center gap-1.5 shrink-0">
          {responseViewMode === 'pretty' ? (
            <Tooltip content={allExpanded ? '折叠全部' : '展开全部'} placement="bottom">
              <button
                type="button"
                onClick={toggleAllExpanded}
                disabled={events.length === 0}
                className="w-7 h-7 rounded bg-subtle hover:bg-hover border border-line text-gray-400 hover:text-white flex items-center justify-center disabled:opacity-40 transition"
              >
                {allExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </Tooltip>
          ) : (
            <Tooltip content={wrapRawLines ? '关闭换行' : '自动换行'} placement="bottom">
              <button
                type="button"
                onClick={() => setWrapRawLines(!wrapRawLines)}
                className={`w-7 h-7 rounded flex items-center justify-center border transition ${
                  wrapRawLines
                    ? 'bg-accent/20 border-accent/40 text-accent shadow-sm'
                    : 'bg-subtle hover:bg-hover border-line text-gray-400 hover:text-white'
                }`}
              >
                <WrapText className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
          )}

          {/* Auto Scroll */}
          <Tooltip content={autoScroll ? '暂停滚动' : '自动滚动'} placement="bottom">
            <button
              type="button"
              onClick={() => setAutoScroll(!autoScroll)}
              className={`w-7 h-7 rounded flex items-center justify-center border transition ${
                autoScroll
                  ? 'bg-accent/15 border-accent/30 text-accent shadow-sm'
                  : 'bg-subtle hover:bg-hover border-line text-gray-400 hover:text-white'
              }`}
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <div className="w-[1px] h-3.5 bg-line mx-0.5 shrink-0" />

          {/* Copy All */}
          <Tooltip content={responseViewMode === 'raw' ? '复制报文' : '复制全部'} placement="bottom">
            <button
              type="button"
              onClick={handleCopyAll}
              disabled={events.length === 0}
              className="w-7 h-7 rounded bg-subtle hover:bg-hover border border-line text-gray-400 hover:text-white flex items-center justify-center disabled:opacity-40 transition"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          {/* Export JSON */}
          <Tooltip content="导出 JSON" placement="bottom">
            <button
              type="button"
              onClick={handleExportJson}
              disabled={events.length === 0}
              className="w-7 h-7 rounded bg-subtle hover:bg-hover border border-line text-gray-400 hover:text-white flex items-center justify-center disabled:opacity-40 transition"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          {/* Clear */}
          <Tooltip content="清空" placement="bottom">
            <button
              type="button"
              onClick={handleClearEvents}
              disabled={events.length === 0}
              className="w-7 h-7 rounded bg-subtle hover:bg-rose-500/20 border border-line text-gray-400 hover:text-rose-400 flex items-center justify-center disabled:opacity-40 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Response Display Box (Cards Timeline or Raw Wire Protocol Stream) */}
      {responseViewMode === 'pretty' ? (
        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto p-3 space-y-2">
          {errorMessage && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center gap-2 text-rose-400 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {visibleEvents.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-500 gap-2 py-12">
              <Activity className="w-10 h-10 text-gray-600 stroke-1" />
              <div className="text-xs font-medium text-gray-400">
                {filterText.trim() && filterOnly
                  ? '没有找到匹配搜索条件的 SSE 事件'
                  : status === 'connecting'
                  ? '正在连接 SSE 服务器，请稍候...'
                  : status === 'connected'
                  ? '已建立连接，等待服务器推送事件流...'
                  : '暂无事件流，请在顶部配置 URL 并点击“发起流式请求”'}
              </div>
              <div className="text-[11px] text-gray-600">
                支持各类符合 Server-Sent Events (SSE) 协议规范的流式服务与全文字段搜索
              </div>
            </div>
          ) : (
            visibleEvents.map((ev, index) => {
              const isExpanded = expandedEvents[ev.id] ?? true;
              const isDone = ev.data.trim() === '[DONE]';
              const isMatch = matchedEventIds.includes(ev.id);
              const isCurrentMatch = ev.id === currentMatchEventId;

              return (
                <div
                  id={`sse-ev-${ev.id}`}
                  key={ev.id}
                  className={`stream-item-perf rounded-lg border transition-all duration-150 overflow-hidden text-xs ${
                    isCurrentMatch
                      ? 'ring-2 ring-accent/90 shadow-lg shadow-accent/10 border-accent/50'
                      : isMatch
                      ? 'ring-1 ring-accent/40 border-accent/30'
                      : 'border-line'
                  } bg-subtle/40 hover:bg-subtle/70`}
                >
                  {/* Event Header */}
                  <div
                    onClick={() => toggleExpand(ev.id)}
                    className="px-3 py-1.5 flex items-center justify-between gap-2 bg-subtle/60 border-b border-line/40 cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                      )}

                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-accent/15 text-accent border border-accent/20 font-mono">
                        {renderHighlightedText(ev.event, filterText)}
                      </span>

                      {ev.eventId && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono text-amber-300 bg-amber-500/10 border border-amber-500/20">
                          id: {renderHighlightedText(ev.eventId, filterText)}
                        </span>
                      )}

                      {isDone && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold text-amber-400 bg-amber-500/15 border border-amber-500/30 flex items-center gap-1">
                          <Sparkles className="w-2.5 h-2.5" />
                          [DONE]
                        </span>
                      )}

                      {ev.isJson && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTreeEventIds((prev) => ({
                              ...prev,
                              [ev.id]: !prev[ev.id],
                            }));
                          }}
                          className={`p-1 rounded transition flex items-center justify-center ${
                            treeEventIds[ev.id]
                              ? 'text-amber-300 bg-amber-500/20 border border-amber-500/30'
                              : 'text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 hover:bg-emerald-500/20'
                          }`}
                          title={treeEventIds[ev.id] ? "切换回代码文本视图" : "结构化折叠视图"}
                          aria-label={treeEventIds[ev.id] ? "代码视图" : "结构化视图"}
                        >
                          {treeEventIds[ev.id] ? (
                            <Code2 className="w-3 h-3 text-amber-400" />
                          ) : (
                            <ListTree className="w-3 h-3 text-emerald-400" />
                          )}
                        </button>
                      )}

                      <span className="text-[11px] text-gray-500 font-mono">#{ev.seq ?? index + 1}</span>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[11px] text-gray-500 font-mono">{ev.timeStr}</span>
                      <span className="text-[11px] text-gray-500 font-mono">{ev.size} B</span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopyEvent(ev);
                        }}
                        className="p-1 hover:bg-hover rounded text-gray-400 hover:text-white transition"
                        title="复制"
                      >
                        {copiedId === ev.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Event Body */}
                  {isExpanded && (
                    <div className="p-3 bg-canvas/40">
                      {isDone ? (
                        <div className="flex items-center gap-2 py-1 px-2.5 rounded bg-amber-500/10 border border-amber-500/20 text-amber-400 font-mono text-xs w-fit">
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          <span>[DONE] 流式响应传输结束</span>
                        </div>
                      ) : ev.isJson && treeEventIds[ev.id] ? (
                        <div className="rounded border border-line/60 bg-surface/50 overflow-hidden max-h-96">
                          <JsonCodeEditor
                            value={ev.prettyData || formatResponseText(ev.data, 'json')}
                            readOnly={true}
                            format="json"
                            showToolbar={false}
                            minHeight="80px"
                            className="border-none rounded-none max-h-96"
                          />
                        </div>
                      ) : ev.isJson && ev.prettyData ? (
                        filterText.trim() ? (
                          <pre className="font-mono text-xs leading-relaxed max-h-96 overflow-y-auto select-text whitespace-pre-wrap break-all text-gray-200">
                            {renderHighlightedText(ev.prettyData, filterText)}
                          </pre>
                        ) : (
                          <pre className="font-mono text-xs leading-relaxed max-h-96 overflow-y-auto select-text whitespace-pre-wrap break-all">
                            {highlightJson(ev.prettyData)}
                          </pre>
                        )
                      ) : (
                        <pre className="font-mono text-xs text-gray-200 whitespace-pre-wrap break-all leading-relaxed max-h-96 overflow-y-auto select-text">
                          {renderHighlightedText(ev.data, filterText)}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* Raw Wire Protocol Stream */
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto bg-canvas/60 font-mono text-xs select-text"
        >
          {errorMessage && (
            <div className="m-3 p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center gap-2 text-rose-400 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {visibleEvents.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-500 gap-2 py-12">
              <Activity className="w-10 h-10 text-gray-600 stroke-1" />
              <div className="text-xs font-medium text-gray-400">
                {filterText.trim() && filterOnly
                  ? '没有找到匹配搜索条件的 SSE 报文'
                  : status === 'connecting'
                  ? '正在连接 SSE 服务器，请稍候...'
                  : status === 'connected'
                  ? '已建立连接，等待服务器推送事件流...'
                  : '暂无事件流，请在顶部配置 URL 并点击“发起流式请求”'}
              </div>
              <div className="text-[11px] text-gray-600">
                原始报文模式将直接展示 event: / data: / id: 协议数据与匹配高亮
              </div>
            </div>
          ) : (
            <div className="p-3 space-y-3">
              {visibleEvents.map((ev, index) => {
                const rawBlock = formatEventRawBlock(ev);
                const isMatch = matchedEventIds.includes(ev.id);
                const isCurrentMatch = ev.id === currentMatchEventId;

                return (
                  <div
                    id={`sse-ev-${ev.id}`}
                    key={ev.id}
                    className={`stream-item-perf p-3 rounded-lg bg-subtle/25 border transition-all duration-150 group relative ${
                      isCurrentMatch
                        ? 'ring-2 ring-accent/90 shadow-lg shadow-accent/10 border-accent/50 bg-subtle/50'
                        : isMatch
                        ? 'ring-1 ring-accent/40 border-accent/30'
                        : 'border-line/50 hover:border-accent/40 hover:bg-subtle/40'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] text-gray-500 mb-2 pb-1.5 border-b border-line/30 select-none">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-gray-400 font-medium">#{ev.seq ?? index + 1}</span>
                        <span className="text-gray-600">•</span>
                        <span className="font-mono text-gray-400">{ev.timeStr}</span>
                        <span className="text-gray-600">•</span>
                        <span className="font-mono text-gray-500">{ev.size} B</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(rawBlock);
                          setCopiedId(ev.id);
                          setTimeout(() => setCopiedId(null), 1500);
                          toast.success(`已复制第 #${ev.seq ?? index + 1} 条原始报文`);
                        }}
                        className="opacity-0 group-hover:opacity-100 px-2 py-0.5 rounded bg-subtle hover:bg-hover border border-line text-gray-300 hover:text-white flex items-center gap-1 transition text-[11px]"
                        title="复制"
                      >
                        {copiedId === ev.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span className="text-emerald-400">已复制</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>复制</span>
                          </>
                        )}
                      </button>
                    </div>
                    <div
                      className={`font-mono text-xs select-text ${
                        wrapRawLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre overflow-x-auto'
                      }`}
                    >
                      {rawBlock.split('\n').map((line, idx) => renderHighlightedRawLine(line, idx, filterText))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );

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
                onSave();
              }
            }}
            placeholder="SSE 接口名称"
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

        {/* Right side: Save As, Share, and Code Drawer buttons */}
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
        {/* SSE HTTP Method selector (GET / POST per SSE spec) */}
        <select
          value={api.method === 'POST' ? 'POST' : 'GET'}
          onChange={(e) => onChange({ ...api, method: e.target.value as HttpMethod })}
          className={`h-10 w-[86px] px-1 rounded font-bold font-mono text-xs border appearance-none text-center focus:outline-none focus:ring-1 focus:ring-accent transition cursor-pointer shrink-0 select-none ${
            methodColors[api.method === 'POST' ? 'POST' : 'GET'] || 'text-gray-300 bg-subtle border-line'
          }`}
          title="切换 SSE 请求方法 (GET / POST)"
        >
          {(['GET', 'POST'] as const).map((m) => (
            <option
              key={m}
              value={m}
              className="bg-surface text-foreground font-mono font-bold text-xs py-1"
            >
              {m}
            </option>
          ))}
        </select>

        {/* URL Input with preUrl, VariableInput, Enter key shortcut */}
        <div className="flex-1 flex items-center bg-canvas border border-line focus-within:border-accent rounded px-3 h-10 transition min-w-[200px]">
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
                handleStartStream();
              }
            }}
            placeholder="/api/stream 或 {{baseUrl}}/stream"
            className="w-full bg-transparent border-none text-xs text-foreground placeholder-gray-500 font-mono focus:outline-none"
          />
        </div>

        {/* Send / Stop Button */}
        <button
          type="button"
          onClick={handleStartStream}
          className={`h-10 px-4 rounded font-bold text-xs flex items-center gap-2 transition shrink-0 select-none ${
            status === 'connected'
              ? 'bg-rose-500 hover:bg-rose-600 text-white'
              : status === 'connecting'
              ? 'bg-accent hover:bg-accent-hover text-white'
              : 'bg-accent hover:bg-accent-hover text-white shadow-xs'
          }`}
          title="发起流式请求"
        >
          {status === 'connecting' ? (
            <>
              <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              <span>连接中...</span>
            </>
          ) : status === 'connected' ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>停止连接</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>发起流式请求</span>
            </>
          )}
        </button>

        {/* Save Button (Identical to HTTP) */}
        <button
          type="button"
          onClick={onSave}
          className={`h-10 px-3.5 rounded border bg-canvas hover:bg-hover font-bold text-xs flex items-center gap-1.5 transition shrink-0 select-none ${
            isDirty
              ? 'border-accent text-accent shadow-xs'
              : 'border-line text-foreground'
          }`}
          title="保存当前配置 (Ctrl+S)"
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

      {/* Main Split Area: Request Configuration (top) & Response Viewer (bottom) */}
      <div ref={splitContainerRef} className="flex-1 flex flex-col min-h-0 overflow-hidden relative">
        {/* Upper Area: Reusable HTTP Request Editor */}
        <div
          style={{ height: `${reqHeightPercent}%` }}
          className="flex flex-col bg-surface shrink-0 min-h-[90px] overflow-hidden"
        >
          <RequestEditor
            api={api}
            onChange={onChange}
            availableVars={availableVars}
            accentColor="accent"
            showScripts={false}
            treeItems={treeItems}
            folderDetails={folderDetails}
            globalParams={globalParams}
            isSse={true}
          />
        </div>

        {/* Vertical Drag Resizer Bar */}
        <div
          onMouseDown={() => setIsDragging(true)}
          onDoubleClick={() => updateReqHeightPercent(42)}
          className={`h-1.5 hover:h-2 bg-subtle hover:bg-accent/40 border-y border-line cursor-row-resize transition-all flex items-center justify-center select-none group z-10 shrink-0 ${
            isDragging ? 'bg-accent/50 h-2' : ''
          }`}
          title="上下拖动调整请求配置与响应展示区域大小 (双击恢复默认 42%)"
        >
          <div className="w-8 h-1 rounded-full bg-gray-400/40 group-hover:bg-accent transition" />
        </div>

        {/* Lower Area: Reusable ResponseViewer with customized real-time streaming body slot */}
        <div
          style={{ height: `calc(${100 - reqHeightPercent}% - 6px)` }}
          className="flex-1 flex flex-col min-h-[120px] bg-canvas overflow-hidden"
        >
          <ResponseViewer
            response={sseResponse}
            loading={false}
            isStreaming={true}
            streamStats={{
              status,
              elapsedDuration,
              totalBytes,
              eventsCount: events.length,
              errorMessage,
            }}
            activeApi={api}
            streamingBodySlot={streamingBodySlot}
          />
        </div>
      </div>

      {/* Multi-language Code Generator Drawer */}
      <CodeDrawer
        isOpen={isCodeDrawerOpen}
        onClose={() => setIsCodeDrawerOpen(false)}
        api={React.useMemo(() => ParamUtils.mergeApiWithFolderParams(api, treeItems, folderDetails, globalParams), [api, treeItems, folderDetails, globalParams])}
        preUrl={preUrl}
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
