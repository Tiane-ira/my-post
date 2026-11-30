import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  Upload,
  RefreshCw,
  Link2,
  CheckCircle2,
  AlertCircle,
  FileText,
  ChevronDown,
  ChevronRight,
  Check,
  Minus,
  FolderOpen,
  Folder,
  Terminal,
  FileCode,
  Info,
  History,
  Clock,
  Trash2,
  Search,
} from 'lucide-react';
import { ApiDetail, ApiTreeNode, ProjectInfo } from '../../../common/types';
import { DataImporters, ParsedApiDocItem, ParsedApiDocResult } from '../../../common/importers';
import { useFeedback } from './FeedbackContext';
import {
  ImportPreviewFolderNode,
  ImportUrlHistoryItem,
  TriStateChecked,
  buildImportPreviewTree,
  clearImportUrlHistory,
  collectAllFolderIds,
  filterImportUrlHistory,
  getIndicesSelectionState,
  loadImportUrlHistory,
  removeImportUrlHistory,
  saveImportUrlHistory,
  toggleIndicesSelection,
  toggleSingleIndexSelection,
} from '../utils/importHelpers';

export type ImportDataSource = 'swagger' | 'swagger_url' | 'curl' | 'postman';

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  initialSource?: ImportDataSource;
  onImportComplete: () => Promise<void>;
  onSelectProject?: (p: ProjectInfo) => void;
  onRefreshProjects?: () => Promise<void>;
}

interface FolderOption {
  id: string;
  name: string;
  path: string;
}

const TriStateCheckbox: React.FC<{
  state: TriStateChecked;
  onToggle: (e: React.MouseEvent) => void;
  ariaLabel: string;
}> = ({ state, onToggle, ariaLabel }) => (
  <button
    type="button"
    role="checkbox"
    aria-label={ariaLabel}
    aria-checked={state === 'indeterminate' ? 'mixed' : state === 'checked'}
    onClick={onToggle}
    className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition cursor-pointer ${
      state === 'unchecked'
        ? 'border-line bg-canvas hover:border-accent'
        : 'border-accent bg-accent text-white'
    }`}
  >
    {state === 'checked' && <Check className="w-3 h-3 stroke-[2.5]" />}
    {state === 'indeterminate' && <Minus className="w-3 h-3 stroke-[2.5]" />}
  </button>
);

const formatHistoryTime = (ts: number): string => {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '';
  }
};

export const ImportModal: React.FC<ImportModalProps> = ({
  isOpen,
  onClose,
  projectId,
  initialSource = 'swagger_url',
  onImportComplete,
  onSelectProject,
  onRefreshProjects,
}) => {
  const { toast } = useFeedback();

  const [source, setSource] = useState<ImportDataSource>(initialSource);
  const [importTargetMode, setImportTargetMode] = useState<'current' | 'new_project'>('current');
  const [newProjName, setNewProjName] = useState('');
  const [newProjPath, setNewProjPath] = useState('');

  // Swagger path switches
  const [includeBasePath, setIncludeBasePath] = useState(true);
  const [includeHost, setIncludeHost] = useState(false);

  // Inputs & URL history
  const [docUrl, setDocUrl] = useState('');
  const [urlHistory, setUrlHistory] = useState<ImportUrlHistoryItem[]>(() => loadImportUrlHistory());
  const [showUrlHistory, setShowUrlHistory] = useState(false);
  const [historyFilterByInput, setHistoryFilterByInput] = useState(false);
  const urlHistoryBoxRef = useRef<HTMLDivElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);

  const [showUrlHelp, setShowUrlHelp] = useState(false);
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [content, setContent] = useState('');
  const [showRawEditor, setShowRawEditor] = useState(false);
  const [curlText, setCurlText] = useState('');

  // Parsed preview & selective import state
  const [parsedDoc, setParsedDoc] = useState<ParsedApiDocResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  const [previewFilter, setPreviewFilter] = useState('');

  // Folders & conflict
  const [folders, setFolders] = useState<FolderOption[]>([]);
  const [targetFolderId, setTargetFolderId] = useState<string>('0');
  const [conflictStrategy, setConflictStrategy] = useState<'replace' | 'skip'>('replace');
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSource(initialSource || 'swagger_url');
      setImportTargetMode('current');
      setNewProjName('');
      setNewProjPath('');
      setParsedDoc(null);
      setParseError(null);
      setSelectedIndices(new Set());
      setCollapsedFolders(new Set());
      setPreviewFilter('');
      setContent('');
      setCurlText('');
      setFileName('');
      setFileSize('');
      setDocUrl('');
      setShowUrlHistory(false);
      setHistoryFilterByInput(false);
      setUrlHistory(loadImportUrlHistory());
      setTargetFolderId('0');
      setConflictStrategy('replace');
      loadFolders();
    }
  }, [isOpen, projectId, initialSource]);

  useEffect(() => {
    if (!showUrlHistory) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (urlHistoryBoxRef.current && !urlHistoryBoxRef.current.contains(e.target as Node)) {
        setShowUrlHistory(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showUrlHistory]);

  const loadFolders = async () => {
    if (!projectId) return;
    try {
      const tree = await window.mypostAPI.getProjectTree(projectId);
      const folderNodes = (tree || []).filter((n) => n.target_type === 'folder');
      const folderMap = new Map<string, ApiTreeNode>();
      for (const f of folderNodes) folderMap.set(f.target_id, f);

      const getFolderPath = (folderId: string): string => {
        const parts: string[] = [];
        const visited = new Set<string>();
        let curr: ApiTreeNode | undefined = folderMap.get(folderId);
        while (curr && !visited.has(curr.target_id)) {
          visited.add(curr.target_id);
          parts.unshift(curr.name);
          curr = curr.parent_id && curr.parent_id !== '0' ? folderMap.get(curr.parent_id) : undefined;
        }
        return parts.join(' / ');
      };

      setFolders(
        folderNodes
          .map((f) => ({ id: f.target_id, name: f.name, path: getFolderPath(f.target_id) }))
          .sort((a, b) => a.path.localeCompare(b.path))
      );
    } catch {}
  };

  const resolveEffectiveUrl = (item: ParsedApiDocItem, doc: ParsedApiDocResult | null): string => {
    if (source === 'curl') return item.url;
    const raw = item.rawUrl || item.url || '/';
    const base = doc?.basePath && includeBasePath ? doc.basePath : '';
    const host = doc?.hostUrl && includeHost ? doc.hostUrl : '';
    let combinedPath = raw;
    if (base && !combinedPath.startsWith(base)) {
      combinedPath = `${base}${combinedPath.startsWith('/') ? '' : '/'}${combinedPath}`;
    }
    if (host && !/^https?:\/\//i.test(combinedPath)) {
      return `${host}${combinedPath.startsWith('/') ? '' : '/'}${combinedPath}`;
    }
    return combinedPath;
  };

  const applyParsedResult = (result: ParsedApiDocResult) => {
    setParsedDoc(result);
    setCollapsedFolders(new Set());
    setPreviewFilter('');
    if (!result.items || result.items.length === 0) {
      setSelectedIndices(new Set());
      setParseError('未能识别到有效接口定义，请检查格式');
      return null;
    }
    setSelectedIndices(new Set(result.items.map((_, idx) => idx)));
    return result;
  };

  const parseDocumentContent = async (
    rawText: string,
    src: ImportDataSource = source
  ): Promise<ParsedApiDocResult | null> => {
    const clean = (rawText || '').trim().replace(/^\uFEFF/, '');
    if (!clean) {
      setParsedDoc(null);
      setParseError(null);
      setSelectedIndices(new Set());
      setCollapsedFolders(new Set());
      setPreviewFilter('');
      return null;
    }
    setParsing(true);
    setParseError(null);
    try {
      let result: ParsedApiDocResult;
      if (src === 'postman') {
        result = DataImporters.parsePostmanCollectionToDoc(clean);
      } else if (src === 'curl') {
        const blocks = clean
          .split(/\n(?=\s*(?:[$>#]\s+)?(?:curl|curl\.exe)\b)/i)
          .map((b) => b.trim())
          .filter(Boolean);
        const curlItems: ParsedApiDocItem[] = [];
        for (const blk of blocks) {
          if (!DataImporters.isCurl(blk)) continue;
          const p = DataImporters.parseCurl(blk);
          curlItems.push({
            name: p.name,
            method: p.method,
            url: p.url,
            rawUrl: p.url,
            headers: p.headers,
            bodyRaw: p.bodyRaw,
            bodyMode: p.bodyMode,
            formData: p.formData,
            folderPath: ['cURL 导入'],
          });
        }
        result = { title: 'cURL 解析结果', version: '1.0', docFormat: 'openapi', items: curlItems };
      } else if (window.mypostAPI?.parseApiDoc) {
        result = await window.mypostAPI.parseApiDoc(clean);
      } else {
        result = await DataImporters.parseApiDocAsync(clean);
      }
      return applyParsedResult(result);
    } catch (e: any) {
      try {
        const fallback =
          src === 'postman'
            ? DataImporters.parsePostmanCollectionToDoc(clean)
            : DataImporters.parseApiDoc(clean);
        return applyParsedResult(fallback);
      } catch (e2: any) {
        setParsedDoc(null);
        setSelectedIndices(new Set());
        setParseError(e2?.message || e?.message || '文档解析失败');
        return null;
      }
    } finally {
      setParsing(false);
    }
  };

  const handleFetchUrl = async () => {
    const trimmedUrl = docUrl.trim();
    if (!trimmedUrl) {
      toast.warning('请输入 OpenAPI/Swagger 数据 URL');
      return;
    }
    setShowUrlHistory(false);
    setFetchingUrl(true);
    setParseError(null);
    try {
      let rawText = '';
      if (window.mypostAPI?.fetchDocUrl) {
        rawText = await window.mypostAPI.fetchDocUrl(trimmedUrl);
      } else {
        const res = await fetch(trimmedUrl);
        rawText = await res.text();
      }
      const clean = (rawText || '').trim().replace(/^\uFEFF/, '');
      setContent(clean);
      const parsed = await parseDocumentContent(clean, 'swagger_url');
      if (parsed && parsed.items.length > 0) {
        setUrlHistory(
          saveImportUrlHistory(trimmedUrl, {
            title: parsed.title,
            apiCount: parsed.items.length,
          })
        );
        toast.success('Swagger 数据拉取并解析成功');
      } else {
        toast.warning('未能从该地址解析出有效接口定义');
      }
    } catch (e: any) {
      setParseError(`拉取失败: ${e.message}`);
      toast.error(`拉取失败: ${e.message}`);
    } finally {
      setFetchingUrl(false);
    }
  };

  const handlePickFile = async () => {
    if (window.mypostAPI?.readDocFile) {
      try {
        const res = await window.mypostAPI.readDocFile();
        if (res && res.content) {
          setFileName(res.fileName);
          setFileSize(`${(new Blob([res.content]).size / 1024).toFixed(1)} KB`);
          setContent(res.content);
          await parseDocumentContent(res.content, source);
          return;
        }
      } catch {}
    }
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const text = (await f.text()).replace(/^\uFEFF/, '');
    setFileName(f.name);
    setFileSize(`${(f.size / 1024).toFixed(1)} KB`);
    setContent(text);
    await parseDocumentContent(text, source);
    e.target.value = '';
  };

  const filteredUrlHistory = useMemo(
    () => (historyFilterByInput ? filterImportUrlHistory(urlHistory, docUrl) : urlHistory),
    [urlHistory, docUrl, historyFilterByInput]
  );

  const previewTree = useMemo(
    () => buildImportPreviewTree(parsedDoc?.items || [], previewFilter),
    [parsedDoc, previewFilter]
  );

  const allFolderIds = useMemo(() => collectAllFolderIds(previewTree.nodes), [previewTree.nodes]);
  const allFoldersCollapsed =
    allFolderIds.length > 0 && allFolderIds.every((id) => collapsedFolders.has(id));
  const selectedCount = selectedIndices.size;
  const visibleSelectionState = getIndicesSelectionState(previewTree.visibleIndices, selectedIndices);

  const handleToggleFolderCollapse = (folderId: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const handleToggleAllFoldersCollapse = () => {
    if (allFoldersCollapsed) {
      setCollapsedFolders(new Set());
    } else {
      setCollapsedFolders(new Set(allFolderIds));
    }
  };

  const handleSelectUrlHistory = (item: ImportUrlHistoryItem) => {
    setDocUrl(item.url);
    setShowUrlHistory(false);
    setHistoryFilterByInput(false);
    urlInputRef.current?.focus();
  };

  const handleDeleteUrlHistory = (e: React.MouseEvent, targetUrl: string) => {
    e.stopPropagation();
    setUrlHistory(removeImportUrlHistory(targetUrl));
  };

  const handleClearUrlHistory = (e: React.MouseEvent) => {
    e.stopPropagation();
    setUrlHistory(clearImportUrlHistory());
    setShowUrlHistory(false);
  };

  const handleExecuteImport = async () => {
    if (source === 'swagger_url' && !parsedDoc && docUrl.trim()) {
      await handleFetchUrl();
      return;
    }

    let doc = parsedDoc;
    let freshSelection: Set<number> | null = null;
    if (source === 'curl' && !doc && curlText.trim()) {
      doc = await parseDocumentContent(curlText, 'curl');
      if (doc?.items?.length) {
        freshSelection = new Set(doc.items.map((_, idx) => idx));
      }
    }

    if (!doc || !doc.items?.length) {
      toast.warning('请先解析出至少一个有效接口');
      return;
    }

    const activeSelection = freshSelection || selectedIndices;
    const itemsToImport = doc.items.filter((_, idx) => activeSelection.has(idx));
    if (itemsToImport.length === 0) {
      toast.warning('请至少选择一个要导入的目录或接口');
      return;
    }

    setImporting(true);
    try {
      let targetProjectId = projectId;
      let createdProject: ProjectInfo | null = null;
      if (importTargetMode === 'new_project') {
        const pName = newProjName.trim() || doc.title || '导入项目';
        createdProject = await window.mypostAPI.createProject(pName, '', newProjPath.trim() || undefined);
        targetProjectId = createdProject.project_id;
      }

      const tree = await window.mypostAPI.getProjectTree(targetProjectId);
      const baseParentId = importTargetMode === 'new_project' ? '0' : (targetFolderId || '0');
      const folderCache = new Map<string, string>();
      let createdFolders = 0;

      const resolveDestinationFolder = (folderPath?: string[]): string => {
        if (!folderPath || folderPath.length === 0) return baseParentId;
        let currentParentId = baseParentId;
        let acc = '';
        for (const seg of folderPath) {
          acc = acc ? `${acc}/${seg}` : seg;
          if (folderCache.has(acc)) {
            currentParentId = folderCache.get(acc)!;
            continue;
          }
          const existing = tree.find(
            (n) => n.target_type === 'folder' && (n.parent_id || '0') === currentParentId && n.name === seg
          );
          if (existing) {
            currentParentId = existing.target_id;
            folderCache.set(acc, currentParentId);
          } else {
            const fid = `folder-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
            tree.push({
              target_id: fid,
              parent_id: currentParentId,
              target_type: 'folder',
              name: seg,
              method: '',
              url: '',
              sort: tree.length * 1000 + 1000,
              status: 1,
            });
            currentParentId = fid;
            folderCache.set(acc, fid);
            createdFolders++;
          }
        }
        return currentParentId;
      };

      let added = 0;
      let replaced = 0;
      let skipped = 0;
      const detailsToSave: ApiDetail[] = [];

      for (const rawItem of itemsToImport) {
        const effectiveUrl = resolveEffectiveUrl(rawItem, doc);
        const item = { ...rawItem, url: effectiveUrl };
        const destFolder = resolveDestinationFolder(item.folderPath);
        const existingNode = tree.find(
          (n) =>
            n.target_type === 'api' &&
            (n.parent_id || '0') === destFolder &&
            n.method.toUpperCase() === item.method.toUpperCase() &&
            n.url.trim() === item.url.trim()
        );

        if (existingNode) {
          if (conflictStrategy === 'skip') {
            skipped++;
            continue;
          }
          detailsToSave.push(DataImporters.apiDocItemToApiDetail(item, existingNode.target_id, targetProjectId, destFolder));
          existingNode.name = item.name;
          existingNode.url = item.url;
          replaced++;
        } else {
          const aid = `api-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
          detailsToSave.push(DataImporters.apiDocItemToApiDetail(item, aid, targetProjectId, destFolder));
          tree.push({
            target_id: aid,
            parent_id: destFolder,
            target_type: 'api',
            name: item.name,
            method: item.method,
            url: item.url,
            sort: tree.length * 1000 + 1000,
            status: 1,
          });
          added++;
        }
      }

      if (window.mypostAPI?.batchImportApis) {
        await window.mypostAPI.batchImportApis(targetProjectId, detailsToSave, tree);
      } else {
        for (const d of detailsToSave) await window.mypostAPI.saveApiDetail(targetProjectId, d.target_id, d);
        await window.mypostAPI.saveProjectTree(targetProjectId, tree);
      }

      toast.success(`导入完成：目录 +${createdFolders}，新增 ${added}，替换 ${replaced}，跳过 ${skipped}`);
      if (createdProject) {
        await onRefreshProjects?.();
        onSelectProject?.(createdProject);
      } else {
        await onImportComplete();
      }
      onClose();
    } catch (e: any) {
      toast.error(`导入失败: ${e?.message || e}`);
    } finally {
      setImporting(false);
    }
  };

  if (!isOpen) return null;

  const sourceCards: Array<{ id: ImportDataSource; label: string; desc: string; icon: React.ReactNode }> = [
    { id: 'swagger_url', label: 'Swagger URL', desc: '在线地址拉取', icon: <Link2 className="w-4 h-4 text-emerald-500" /> },
    { id: 'swagger', label: 'Swagger', desc: '.json / .yaml', icon: <FileCode className="w-4 h-4 text-emerald-500" /> },
    { id: 'curl', label: 'cURL导入', desc: '命令行解析', icon: <Terminal className="w-4 h-4 text-blue-500" /> },
    { id: 'postman', label: 'Postman', desc: 'Collection v2.1', icon: <Upload className="w-4 h-4 text-amber-500" /> },
  ];

  const curlLines = curlText.split(/\r?\n/);

  const renderFolderNode = (folder: ImportPreviewFolderNode): React.ReactNode => {
    const isCollapsed = collapsedFolders.has(folder.id);
    const folderState = getIndicesSelectionState(folder.allApiIndices, selectedIndices);
    const selectedInFolder = folder.allApiIndices.reduce(
      (acc, idx) => acc + (selectedIndices.has(idx) ? 1 : 0),
      0
    );

    return (
      <div
        key={folder.id}
        className={`border border-line rounded-lg overflow-hidden ${folder.depth > 0 ? 'ml-3 border-line/70' : ''}`}
      >
        <div
          onClick={() => handleToggleFolderCollapse(folder.id)}
          className="px-2.5 py-1.5 bg-subtle/50 font-semibold text-amber-500 flex items-center gap-2 border-b border-line cursor-pointer hover:bg-subtle/80 select-none"
        >
          <span className="text-gray-400 shrink-0">
            {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </span>
          <TriStateCheckbox
            state={folderState}
            ariaLabel={`选择目录 ${folder.name}`}
            onToggle={(e) => {
              e.stopPropagation();
              setSelectedIndices((prev) => toggleIndicesSelection(folder.allApiIndices, prev));
            }}
          />
          {isCollapsed ? <Folder className="w-3.5 h-3.5 shrink-0" /> : <FolderOpen className="w-3.5 h-3.5 shrink-0" />}
          <span className="truncate">{folder.name}</span>
          <span className="ml-auto text-[10px] text-gray-500 font-mono shrink-0">
            {selectedInFolder}/{folder.allApiIndices.length}
          </span>
        </div>

        {!isCollapsed && (
          <div className="bg-canvas">
            {folder.children.length > 0 && (
              <div className="p-1.5 space-y-1.5 border-b border-line/40 last:border-b-0">
                {folder.children.map((child) => renderFolderNode(child))}
              </div>
            )}
            {folder.apis.length > 0 && (
              <div className="divide-y divide-line/40">
                {folder.apis.map(({ index, item }) => {
                  const checked = selectedIndices.has(index);
                  return (
                    <div
                      key={index}
                      onClick={() => setSelectedIndices((prev) => toggleSingleIndexSelection(index, prev))}
                      className={`px-3 py-1.5 flex items-center gap-2 hover:bg-hover/40 cursor-pointer transition ${
                        checked ? '' : 'opacity-60'
                      }`}
                    >
                      <TriStateCheckbox
                        state={checked ? 'checked' : 'unchecked'}
                        ariaLabel={`选择接口 ${item.name}`}
                        onToggle={(e) => {
                          e.stopPropagation();
                          setSelectedIndices((prev) => toggleSingleIndexSelection(index, prev));
                        }}
                      />
                      <span className="font-mono font-bold text-[10px] px-1.5 py-0.5 rounded bg-subtle text-accent shrink-0">
                        {item.method}
                      </span>
                      <span className="font-mono text-foreground truncate">{resolveEffectiveUrl(item, parsedDoc)}</span>
                      <span className="text-gray-400 truncate ml-auto text-[11px]">{item.name}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-[900px] max-w-[95vw] h-[720px] max-h-[92vh] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden text-xs text-foreground"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-12 px-5 bg-surface border-b border-line flex items-center justify-between shrink-0">
          <div className="font-bold text-sm text-foreground flex items-center gap-2">
            <Upload className="w-4 h-4 text-accent" />
            <span>导入项目（手动）</span>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-hover text-gray-400 hover:text-foreground">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* 1. 数据来源 Grid */}
          <div className="space-y-2">
            <div className="font-semibold text-foreground">数据来源</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {sourceCards.map((card) => {
                const active = source === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      setSource(card.id);
                      setParsedDoc(null);
                      setParseError(null);
                      setSelectedIndices(new Set());
                      setCollapsedFolders(new Set());
                      setPreviewFilter('');
                    }}
                    className={`p-2.5 rounded-lg border flex items-center justify-between transition text-left cursor-pointer ${
                      active ? 'border-accent bg-accent/10 shadow-xs' : 'border-line bg-canvas hover:bg-hover'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {card.icon}
                      <div className="min-w-0">
                        <div className={`font-semibold truncate ${active ? 'text-accent' : 'text-foreground'}`}>{card.label}</div>
                        <div className="text-[10px] text-gray-500 truncate">{card.desc}</div>
                      </div>
                    </div>
                    <span
                      className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                        active ? 'border-accent' : 'border-line'
                      }`}
                    >
                      {active && <span className="w-2 h-2 rounded-full bg-accent" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. 导入位置 & 路径处理开关 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 rounded-xl bg-subtle/40 border border-line">
            <div className="space-y-2">
              <div className="font-semibold text-foreground">导入位置</div>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={importTargetMode === 'current'}
                    onChange={() => setImportTargetMode('current')}
                    className="accent-accent"
                  />
                  <span>导入当前项目</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={importTargetMode === 'new_project'}
                    onChange={() => setImportTargetMode('new_project')}
                    className="accent-accent"
                  />
                  <span>作为新项目</span>
                </label>
              </div>
              {importTargetMode === 'current' ? (
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <select
                      value={targetFolderId}
                      onChange={(e) => setTargetFolderId(e.target.value)}
                      className="w-full appearance-none bg-canvas border border-line rounded-md pl-2.5 pr-7 py-1.5 text-xs text-foreground"
                    >
                      <option value="0">📁 根目录 (/)</option>
                      {folders.map((f) => (
                        <option key={f.id} value={f.id}>
                          📁 {f.path}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-3 h-3 text-gray-400 absolute right-2 top-2.5 pointer-events-none" />
                  </div>
                  <select
                    value={conflictStrategy}
                    onChange={(e) => setConflictStrategy(e.target.value as 'replace' | 'skip')}
                    className="bg-canvas border border-line rounded-md px-2 py-1.5 text-xs text-foreground"
                    title="冲突策略"
                  >
                    <option value="replace">覆盖已有接口</option>
                    <option value="skip">跳过重复接口</option>
                  </select>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newProjName}
                    onChange={(e) => setNewProjName(e.target.value)}
                    placeholder="新项目名称"
                    className="flex-1 bg-canvas border border-line rounded-md px-2.5 py-1.5 text-xs text-foreground"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const dir = await window.mypostAPI.selectDirectory();
                      if (dir) setNewProjPath(dir);
                    }}
                    className="px-2.5 py-1.5 rounded-md border border-line bg-canvas hover:bg-hover text-xs shrink-0"
                  >
                    {newProjPath ? '已选位置' : '选择目录'}
                  </button>
                </div>
              )}
            </div>

            {(source === 'swagger' || source === 'swagger_url' || source === 'postman') && (
              <div className="space-y-2">
                <div className="font-semibold text-foreground">路径处理方式</div>
                <div className="flex items-center gap-5 pt-1 flex-wrap">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeBasePath}
                      onChange={(e) => setIncludeBasePath(e.target.checked)}
                      className="accent-accent"
                    />
                    <span>接口路径加上 basePath</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeHost}
                      onChange={(e) => setIncludeHost(e.target.checked)}
                      className="accent-accent"
                    />
                    <span>接口路径加上 host</span>
                  </label>
                </div>
                <div className="text-[11px] text-gray-500">
                  {parsedDoc?.basePath || parsedDoc?.hostUrl
                    ? `检测到 host: ${parsedDoc.hostUrl || '无'} · basePath: ${parsedDoc.basePath || '无'}`
                    : '解析后可按环境前置 URL 需要动态控制是否拼入路径'}
                </div>
              </div>
            )}
          </div>

          {/* 3. Dynamic Input per Source */}
          {source === 'swagger_url' && (
            <div className="space-y-2 p-3.5 rounded-xl bg-subtle/40 border border-line">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground">输入swagger地址</span>
                <div className="flex items-center gap-3">
                  {urlHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setHistoryFilterByInput(false);
                        setShowUrlHistory((v) => !v);
                      }}
                      className="text-accent hover:underline flex items-center gap-1 text-[11px] cursor-pointer"
                    >
                      <History className="w-3 h-3" />
                      <span>历史记录 ({urlHistory.length})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowUrlHelp((v) => !v)}
                    className="text-accent hover:underline flex items-center gap-1 text-[11px] cursor-pointer"
                  >
                    <Info className="w-3 h-3" />
                    <span>查看详细说明</span>
                  </button>
                </div>
              </div>
              {showUrlHelp && (
                <div className="p-2.5 rounded bg-canvas border border-line text-[11px] text-gray-400">
                  支持标准 OpenAPI 3.0/3.1 与 Swagger 2.0 的 JSON / YAML 接口地址（如 <code>/v2/api-docs</code>、<code>/v3/api-docs</code>、<code>swagger.json</code> 或 Swagger UI HTML 地址自动探测）。
                </div>
              )}
              <div className="flex items-center gap-2">
                <div ref={urlHistoryBoxRef} className="relative flex-1">
                  <input
                    ref={urlInputRef}
                    type="text"
                    value={docUrl}
                    onFocus={() => {
                      if (urlHistory.length > 0) {
                        const trimmed = docUrl.trim();
                        const exactMatch = trimmed && urlHistory.some((h) => h.url === trimmed);
                        setHistoryFilterByInput(!exactMatch && Boolean(trimmed));
                        setShowUrlHistory(true);
                      }
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDocUrl(val);
                      setHistoryFilterByInput(true);
                      if (urlHistory.length > 0) setShowUrlHistory(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        setShowUrlHistory(false);
                        handleFetchUrl();
                      } else if (e.key === 'Escape' && showUrlHistory) {
                        e.stopPropagation();
                        setShowUrlHistory(false);
                      }
                    }}
                    placeholder="输入 OpenAPI/Swagger 数据 URL（输入关键字可筛选历史记录）"
                    className={`w-full bg-canvas border border-line rounded-lg pl-3 ${
                      urlHistory.length > 0 ? 'pr-8' : 'pr-3'
                    } py-2 font-mono text-xs text-foreground focus:outline-none focus:border-accent`}
                  />
                  {urlHistory.length > 0 && (
                    <button
                      type="button"
                      aria-label="展开历史 URL 列表"
                      onClick={() => {
                        setHistoryFilterByInput(false);
                        setShowUrlHistory((v) => !v);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-gray-400 hover:text-foreground hover:bg-hover cursor-pointer"
                      title="选择历史 URL"
                    >
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showUrlHistory ? 'rotate-180' : ''}`} />
                    </button>
                  )}

                  {showUrlHistory && urlHistory.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-surface border border-line rounded-xl shadow-2xl overflow-hidden">
                      <div className="px-3 py-1.5 bg-subtle/60 border-b border-line flex items-center justify-between text-[11px] text-gray-400">
                        <span>
                          历史解析地址 ({filteredUrlHistory.length}/{urlHistory.length})
                        </span>
                        <div className="flex items-center gap-2">
                          {historyFilterByInput && filteredUrlHistory.length < urlHistory.length && (
                            <button
                              type="button"
                              onClick={() => setHistoryFilterByInput(false)}
                              className="text-accent hover:underline cursor-pointer"
                            >
                              显示全部
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={handleClearUrlHistory}
                            className="text-rose-400 hover:underline cursor-pointer"
                          >
                            清空历史
                          </button>
                        </div>
                      </div>
                      <div className="max-h-52 overflow-y-auto divide-y divide-line/40">
                        {filteredUrlHistory.length === 0 ? (
                          <div className="px-3 py-3 text-center text-gray-500 text-[11px]">
                            未匹配到包含 “{docUrl.trim()}” 的历史地址
                          </div>
                        ) : (
                          filteredUrlHistory.map((item) => (
                            <div
                              key={item.url}
                              onClick={() => handleSelectUrlHistory(item)}
                              className="px-3 py-2 flex items-center gap-2 hover:bg-hover cursor-pointer group transition"
                            >
                              <Clock className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                              <div className="min-w-0 flex-1">
                                <div className="font-mono text-xs text-foreground truncate" title={item.url}>
                                  {item.url}
                                </div>
                                <div className="text-[10px] text-gray-500 flex items-center gap-2 truncate">
                                  {item.title && <span className="truncate">{item.title}</span>}
                                  {typeof item.apiCount === 'number' && <span>{item.apiCount} 个接口</span>}
                                  {item.lastUsedAt > 0 && <span>{formatHistoryTime(item.lastUsedAt)}</span>}
                                </div>
                              </div>
                              <button
                                type="button"
                                aria-label={`删除历史地址 ${item.url}`}
                                onClick={(e) => handleDeleteUrlHistory(e, item.url)}
                                className="p-1 rounded text-gray-400 hover:text-rose-400 hover:bg-canvas opacity-70 group-hover:opacity-100 cursor-pointer shrink-0"
                                title="删除此历史记录"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleFetchUrl}
                  disabled={fetchingUrl || !docUrl.trim()}
                  className="px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${fetchingUrl ? 'animate-spin' : ''}`} />
                  <span>{fetchingUrl ? '拉取中...' : '继续'}</span>
                </button>
              </div>
            </div>
          )}

          {(source === 'swagger' || source === 'postman') && (
            <div className="space-y-2">
              <input ref={fileInputRef} type="file" accept=".json,.yaml,.yml,.txt" onChange={handleFileChange} className="hidden" />
              <div
                onClick={handlePickFile}
                onDragOver={(e) => e.preventDefault()}
                onDrop={async (e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (!f) return;
                  const txt = (await f.text()).replace(/^\uFEFF/, '');
                  setFileName(f.name);
                  setFileSize(`${(f.size / 1024).toFixed(1)} KB`);
                  setContent(txt);
                  await parseDocumentContent(txt, source);
                }}
                className="border-2 border-dashed border-line hover:border-accent bg-canvas rounded-xl p-5 text-center cursor-pointer transition"
              >
                {fileName ? (
                  <div className="flex items-center justify-center gap-2 text-accent font-mono font-semibold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>{fileName} ({fileSize})</span>
                  </div>
                ) : (
                  <div className="text-gray-400">
                    点击或拖拽上传 {source === 'postman' ? 'Postman Collection (.json)' : 'Swagger / OpenAPI (.json / .yaml / .yml)'} 文件
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowRawEditor((v) => !v)}
                className="text-[11px] text-gray-400 hover:text-accent underline"
              >
                {showRawEditor ? '收起文本源码粘贴框' : '或直接粘贴 JSON / YAML 源码'}
              </button>
              {showRawEditor && (
                <textarea
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value);
                    parseDocumentContent(e.target.value, source);
                  }}
                  rows={5}
                  placeholder="粘贴完整 JSON / YAML 内容..."
                  className="w-full bg-canvas border border-line rounded-lg p-3 font-mono text-[11px] text-foreground focus:outline-none focus:border-accent"
                />
              )}
            </div>
          )}

          {source === 'curl' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground">输入 cURL 命令（支持多条连续粘贴）</span>
                <button
                  type="button"
                  onClick={() => parseDocumentContent(curlText, 'curl')}
                  disabled={!curlText.trim()}
                  className="px-3 py-1 rounded bg-accent text-white font-semibold disabled:opacity-50"
                >
                  解析预览
                </button>
              </div>
              <div className="flex border border-line rounded-lg overflow-hidden bg-canvas h-44">
                <div className="w-9 py-2 bg-subtle/60 border-r border-line text-right pr-2 font-mono text-[11px] text-gray-500 select-none overflow-hidden">
                  {Array.from({ length: Math.max(8, curlLines.length) }, (_, idx) => (
                    <div key={idx} className="leading-5">{idx + 1}</div>
                  ))}
                </div>
                <textarea
                  value={curlText}
                  onChange={(e) => {
                    setCurlText(e.target.value);
                    parseDocumentContent(e.target.value, 'curl');
                  }}
                  placeholder={`curl -X GET "https://api.example.com/users?page=1"`}
                  className="flex-1 p-2 bg-transparent font-mono text-xs text-foreground focus:outline-none resize-none leading-5"
                />
              </div>
            </div>
          )}

          {/* 4. Preview & Selective Import Tree */}
          <div className="border border-line rounded-xl overflow-hidden bg-canvas min-h-[180px] flex flex-col">
            <div className="px-3.5 py-2 bg-subtle/60 border-b border-line flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                {parsedDoc?.items?.length ? (
                  <TriStateCheckbox
                    state={visibleSelectionState}
                    ariaLabel="全选或取消全选当前可见接口"
                    onToggle={() =>
                      setSelectedIndices((prev) => toggleIndicesSelection(previewTree.visibleIndices, prev))
                    }
                  />
                ) : null}
                <span className="font-semibold text-foreground shrink-0">解析预览</span>
                {parsedDoc && parsedDoc.items.length > 0 && (
                  <span className="text-[11px] text-accent font-mono font-bold truncate">
                    {parsedDoc.title} · 已选 {selectedCount} / {parsedDoc.items.length} 个接口
                  </span>
                )}
              </div>

              {parsedDoc && parsedDoc.items.length > 0 && (
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3 h-3 text-gray-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={previewFilter}
                      onChange={(e) => setPreviewFilter(e.target.value)}
                      placeholder="筛选目录或接口..."
                      className="bg-canvas border border-line rounded-md pl-6 pr-6 py-1 text-[11px] text-foreground w-44 focus:outline-none focus:border-accent"
                    />
                    {previewFilter && (
                      <button
                        type="button"
                        aria-label="清除预览筛选"
                        onClick={() => setPreviewFilter('')}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-foreground cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  {allFolderIds.length > 0 && (
                    <button
                      type="button"
                      onClick={handleToggleAllFoldersCollapse}
                      className="px-2 py-1 rounded border border-line bg-canvas hover:bg-hover text-[11px] text-gray-400 hover:text-foreground cursor-pointer shrink-0"
                    >
                      {allFoldersCollapsed ? '全部展开' : '全部收起'}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex-1 max-h-64 overflow-y-auto p-2 space-y-2">
              {parsing ? (
                <div className="py-6 text-center text-accent">正在解析文档...</div>
              ) : parseError ? (
                <div className="py-6 text-center text-rose-400 flex items-center justify-center gap-1.5">
                  <AlertCircle className="w-4 h-4" />
                  <span>{parseError}</span>
                </div>
              ) : !parsedDoc?.items?.length ? (
                <div className="py-6 text-center text-gray-500 flex flex-col items-center gap-1">
                  <FileText className="w-5 h-5 opacity-40" />
                  <span>输入地址、上传文件或粘贴 cURL 后显示接口预览</span>
                </div>
              ) : previewTree.nodes.length === 0 ? (
                <div className="py-6 text-center text-gray-500">
                  未匹配到符合 “{previewFilter.trim()}” 的目录或接口
                </div>
              ) : (
                previewTree.nodes.map((node) => renderFolderNode(node))
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="h-14 px-5 bg-surface border-t border-line flex items-center justify-between shrink-0">
          <div className="text-gray-400">
            {parsedDoc?.items?.length ? (
              <span className={`${selectedCount > 0 ? 'text-accent' : 'text-amber-400'} font-medium flex items-center gap-1`}>
                <Check className="w-3.5 h-3.5" />
                <span>
                  已选 {selectedCount} / {parsedDoc.items.length} 个接口
                </span>
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="px-4 py-1.5 rounded-lg border border-line bg-canvas hover:bg-hover text-foreground font-medium">
              取消
            </button>
            <button
              type="button"
              onClick={handleExecuteImport}
              disabled={importing || (Boolean(parsedDoc?.items?.length) && selectedCount === 0)}
              className="px-5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {importing
                ? '导入中...'
                : parsedDoc?.items?.length
                  ? `确认导入 (${selectedCount})`
                  : '确认导入'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
