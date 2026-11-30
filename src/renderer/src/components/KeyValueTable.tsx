import React from 'react';
import {
  Plus,
  Trash2,
  CheckSquare,
  Square,
  CheckCheck,
  XSquare,
  Upload,
  FileCode,
  X,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
} from 'lucide-react';
import { KeyValueItem, ParamDataType } from '../../../common/types';
import { InheritedParamItem, ParamUtils } from '../../../common/paramUtils';
import { getHeaderKeySuggestions, getHeaderValueSuggestions } from '../../../common/headerConstants';
import { VariableInput, VariableItem } from './VariableInput';

interface KeyValueTableProps {
  items: KeyValueItem[];
  onChange: (items: KeyValueItem[]) => void;
  inheritedItems?: InheritedParamItem[];
  inheritedTitle?: string;
  defaultShowInherited?: boolean;
  onToggleInherited?: (item: InheritedParamItem) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  availableVars?: Record<string, VariableItem>;
  allowFile?: boolean;
  showType?: boolean;
  showContentType?: boolean;
  showRequired?: boolean;
  isFormData?: boolean;
  showDescription?: boolean;
  http2Warning?: boolean;
  wsWarning?: boolean;
  toolbarExtra?: React.ReactNode;
}

export const KeyValueTable: React.FC<KeyValueTableProps> = ({
  items,
  onChange,
  inheritedItems,
  inheritedTitle,
  defaultShowInherited = false,
  onToggleInherited,
  keyPlaceholder = '参数名',
  valuePlaceholder = '参数值',
  availableVars = {},
  allowFile = false,
  showType,
  showContentType = false,
  showRequired = true,
  isFormData = false,
  showDescription = true,
  http2Warning = false,
  wsWarning = false,
  toolbarExtra,
}) => {
  const isHeaderTable =
    keyPlaceholder.toLowerCase().includes('header') ||
    keyPlaceholder.includes('请求头');
  const defaultShowType = showType !== undefined ? showType : true;
  const resolvedInheritedTitle = inheritedTitle || (isHeaderTable ? '公共参数 (Header)' : '公共参数');

  const isFormMode = Boolean(isFormData || allowFile);
  const [showInherited, setShowInherited] = React.useState<boolean>(defaultShowInherited);
  const [batchModalOpen, setBatchModalOpen] = React.useState(false);
  const [batchMode, setBatchMode] = React.useState<'kv' | 'json'>('kv');
  const [batchText, setBatchText] = React.useState('');
  const [colsMenuOpen, setColsMenuOpen] = React.useState(false);
  const [colTypeVisible, setColTypeVisible] = React.useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('mypost:kv:colType');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [colDescVisible, setColDescVisible] = React.useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('mypost:kv:colDesc');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  const actualShowType = defaultShowType && colTypeVisible;
  const actualShowDesc = showDescription && colDescVisible;

  const formDataOptions = [
    { value: 'text', label: 'Text' },
    { value: 'file', label: 'File' },
  ];

  const standardTypeOptions: { value: ParamDataType; label: string }[] = [
    { value: 'string', label: 'string' },
    { value: 'integer', label: 'integer' },
    { value: 'number', label: 'number' },
    { value: 'boolean', label: 'boolean' },
    { value: 'array', label: 'array' },
    { value: 'object', label: 'object' },
  ];

  const safeItems = React.useMemo(() => {
    return (Array.isArray(items) ? items : [])
      .filter((i): i is KeyValueItem => Boolean(i && typeof i === 'object'))
      .map((item, idx) => ({
        ...item,
        param_id: item.param_id || `param-${idx}`,
        key: typeof item.key === 'string' ? item.key : String(item.key || ''),
        value: typeof item.value === 'string' ? item.value : String(item.value || ''),
        description: typeof item.description === 'string' ? item.description : String(item.description || ''),
        is_checked: item.is_checked !== undefined ? item.is_checked : 1,
        data_type: item.data_type || (item.type === 'file' ? 'file' : 'string'),
        type: item.type || (item.data_type === 'file' ? 'file' : 'text'),
        is_required: item.is_required || 0,
      }));
  }, [items]);

  const safeInherited = React.useMemo(() => {
    return (Array.isArray(inheritedItems) ? inheritedItems : []).filter(
      (inh): inh is InheritedParamItem => Boolean(inh && typeof inh === 'object' && inh.key)
    );
  }, [inheritedItems]);

  const resolveInheritedValue = (val: string): { resolved: string; hasPlaceholder: boolean; hasUnresolved: boolean } => {
    if (!val || typeof val !== 'string') return { resolved: val || '', hasPlaceholder: false, hasUnresolved: false };
    let hasPlaceholder = false;
    let resolved = val;
    for (let i = 0; i < 5; i++) {
      let replaced = false;
      const next = resolved.replace(/\{\{([^{}]+)\}\}/g, (match, rawKey) => {
        hasPlaceholder = true;
        const k = rawKey.trim();
        if (availableVars[k]?.value !== undefined) {
          replaced = true;
          return availableVars[k].value;
        }
        return match;
      });
      resolved = next;
      if (!replaced) break;
    }
    const hasUnresolved = /\{\{([^{}]+)\}\}/.test(resolved);
    return { resolved, hasPlaceholder, hasUnresolved };
  };

  const overriddenInheritedCount = React.useMemo(
    () => safeInherited.filter((i) => i.overridden).length,
    [safeInherited]
  );

  const disabledInheritedCount = React.useMemo(
    () => safeInherited.filter((i) => !i.overridden && i.is_checked === -1).length,
    [safeInherited]
  );

  const headerKeySuggestions = React.useMemo(() => {
    return isHeaderTable ? getHeaderKeySuggestions() : [];
  }, [isHeaderTable]);

  const handleToggle = (index: number) => {
    const next = [...safeItems];
    if (!next[index]) return;
    next[index] = {
      ...next[index],
      is_checked: next[index].is_checked === 1 ? -1 : 1,
    };
    onChange(next);
  };

  const handleFieldChange = (index: number, field: keyof KeyValueItem, val: any) => {
    const next = [...safeItems];
    if (!next[index]) return;
    next[index] = { ...next[index], [field]: val };
    onChange(next);
  };

  const handleTypeChange = (index: number, newType: string) => {
    const next = [...safeItems];
    if (!next[index]) return;
    const isFile = newType === 'file';
    next[index] = {
      ...next[index],
      data_type: (isFile ? 'file' : newType === 'text' ? 'string' : newType) as ParamDataType,
      type: isFile ? 'file' : 'text',
      // If switching away from file, reset file attributes
      ...(isFile ? {} : { file_path: '', file_name: '', value: next[index].file_path ? '' : next[index].value }),
    };
    onChange(next);
  };

  const handleClearFile = (index: number) => {
    const next = [...safeItems];
    if (!next[index]) return;
    next[index] = {
      ...next[index],
      file_path: '',
      file_name: '',
      value: '',
    };
    onChange(next);
  };

  const handleDelete = (index: number) => {
    const next = safeItems.filter((_, i) => i !== index);
    onChange(next);
  };

  const handleAdd = () => {
    const next: KeyValueItem[] = [
      ...safeItems,
      {
        param_id: Math.random().toString(36).substring(2, 9),
        key: '',
        value: '',
        description: '',
        is_checked: 1,
        data_type: 'string',
        type: 'text',
        is_required: 0,
      },
    ];
    onChange(next);
  };

  const handleSelectFile = async (index: number) => {
    try {
      if (window.mypostAPI?.openFileDialog) {
        const res = await window.mypostAPI.openFileDialog();
        if (res && res.filePath) {
          const next = [...safeItems];
          if (!next[index]) return;
          next[index] = {
            ...next[index],
            type: 'file',
            data_type: 'file',
            file_path: res.filePath,
            file_name: res.fileName,
            value: res.filePath,
          };
          onChange(next);
          return;
        }
      }
    } catch (e) {
      console.warn('Native openFileDialog failed, falling back to input:', e);
    }

    // Web fallback
    const input = document.createElement('input');
    input.type = 'file';
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) {
        const filePath = (file as any).path || file.name;
        const next = [...safeItems];
        if (!next[index]) return;
        next[index] = {
          ...next[index],
          type: 'file',
          data_type: 'file',
          file_path: filePath,
          file_name: file.name,
          value: filePath,
        };
        onChange(next);
      }
    };
    input.click();
  };

  const handleCheckAll = () => {
    onChange(safeItems.map((i) => ({ ...i, is_checked: 1 })));
  };

  const handleUncheckAll = () => {
    onChange(safeItems.map((i) => ({ ...i, is_checked: -1 })));
  };

  const handleClearAll = () => {
    onChange([]);
  };

  const openBatchModal = () => {
    const lines = safeItems
      .filter((i) => i.key || i.value)
      .map((i) => `${i.key}:${i.value}`)
      .join('\n');
    setBatchText(lines);
    setBatchMode('kv');
    setBatchModalOpen(true);
  };

  const applyBatchEdit = () => {
    const raw = batchText.trim();
    let nextItems: KeyValueItem[] = [];
    if (batchMode === 'json') {
      try {
        const parsed = JSON.parse(raw || '{}');
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          nextItems = Object.entries(parsed).map(([k, v]) => ({
            param_id: Math.random().toString(36).substring(2, 9),
            key: k,
            value: typeof v === 'string' ? v : JSON.stringify(v),
            description: '',
            is_checked: 1,
            data_type: 'string',
            type: 'text',
            is_required: 0,
          }));
        }
      } catch {
        return;
      }
    } else {
      nextItems = raw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => {
          const colonIdx = line.indexOf(':');
          const eqIdx = line.indexOf('=');
          const sepIdx = colonIdx > -1 ? colonIdx : eqIdx;
          return {
            param_id: Math.random().toString(36).substring(2, 9),
            key: sepIdx > -1 ? line.slice(0, sepIdx).trim() : line,
            value: sepIdx > -1 ? line.slice(sepIdx + 1).trim() : '',
            description: '',
            is_checked: 1,
            data_type: 'string',
            type: 'text',
            is_required: 0,
          };
        });
    }
    onChange(nextItems);
    setBatchModalOpen(false);
  };

  const toggleColType = () => {
    const next = !colTypeVisible;
    setColTypeVisible(next);
    try { localStorage.setItem('mypost:kv:colType', String(next)); } catch {}
  };

  const toggleColDesc = () => {
    const next = !colDescVisible;
    setColDescVisible(next);
    try { localStorage.setItem('mypost:kv:colDesc', String(next)); } catch {}
  };

  const formatInheritedType = (dt?: string): string => {
    const raw = (dt || 'string').trim();
    return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'String';
  };

  const allItemsChecked = safeItems.length > 0 && safeItems.every((i) => i.is_checked === 1);

  return (
    <div className="w-full text-xs space-y-3">
      {/* Common / Inherited Parameters Section (Reference UI Style) */}
      {safeInherited.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowInherited(!showInherited)}
              aria-expanded={showInherited}
              className="flex items-center gap-1.5 text-xs text-gray-400 hover:text-foreground transition cursor-pointer select-none py-0.5 group"
            >
              {showInherited ? (
                <Eye className="w-3.5 h-3.5 text-gray-400 group-hover:text-accent shrink-0 transition-colors" />
              ) : (
                <EyeOff className="w-3.5 h-3.5 text-gray-500 group-hover:text-accent shrink-0 transition-colors" />
              )}
              <span className="font-medium text-gray-400 group-hover:text-foreground transition-colors">
                {resolvedInheritedTitle}
              </span>
              <span className="text-[11px] text-gray-500 font-mono">({safeInherited.length})</span>
              {overriddenInheritedCount > 0 && (
                <span className="text-[10px] text-amber-400/90 bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.2 rounded font-sans ml-1">
                  {`${overriddenInheritedCount} 项已覆盖`}
                </span>
              )}
              {disabledInheritedCount > 0 && (
                <span className="text-[10px] text-gray-400 bg-subtle border border-line px-1.5 py-0.2 rounded font-sans ml-1">
                  {`${disabledInheritedCount} 项已禁用`}
                </span>
              )}
            </button>
          </div>

          {showInherited && (
            <div
              tabIndex={0}
              role="region"
              aria-label={resolvedInheritedTitle}
              className="adaptive-table-wrap border border-line rounded-md bg-surface overflow-hidden"
            >
              <div className="min-w-[520px] divide-y divide-line max-h-64 overflow-y-auto">
                {safeInherited.map((inh, iIdx) => {
                  const { resolved: resolvedVal, hasPlaceholder: hasValVar, hasUnresolved: hasUnresolvedVal } = resolveInheritedValue(inh.value || '');
                  const { resolved: resolvedKey, hasPlaceholder: hasKeyVar } = resolveInheritedValue(inh.key || '');
                  const isDisabled = !inh.overridden && inh.is_checked === -1;
                  const canToggle = Boolean(onToggleInherited && !inh.overridden);
                  const badgeStyle =
                    inh.source === 'global'
                      ? 'bg-blue-500/12 text-blue-500 border border-blue-500/20'
                      : inh.source === 'folder'
                      ? 'bg-amber-500/12 text-amber-500 border border-amber-500/20'
                      : inh.source === 'auth'
                      ? 'bg-purple-500/12 text-purple-400 border border-purple-500/20'
                      : 'bg-sky-500/12 text-sky-400 border border-sky-500/20';
                  const badgeLabel =
                    inh.source === 'global' ? '全局' : inh.source === 'folder' ? '目录' : inh.source === 'auth' ? '认证' : '系统';

                  return (
                    <div
                      key={`inh-${inh.source}-${inh.sourceId || ''}-${inh.key}-${iIdx}`}
                      className={`grid grid-cols-[24px_minmax(130px,27%)_92px_1fr_auto] items-center gap-3 px-3 py-2 min-h-[34px] text-xs transition ${
                        inh.overridden || isDisabled
                          ? 'opacity-50 bg-subtle/20'
                          : 'hover:bg-hover/40'
                      }`}
                    >
                      {/* Inherited Check State */}
                      {canToggle ? (
                        <button
                          type="button"
                          onClick={() => onToggleInherited?.(inh)}
                          aria-pressed={!isDisabled}
                          aria-label={`${isDisabled ? '启用' : '禁用'}公共参数 ${inh.key}`}
                          className="flex items-center justify-center text-gray-400 hover:text-accent cursor-pointer transition-colors"
                          title={isDisabled ? `点击启用（继承自 ${inh.sourceName}）` : `点击禁用（继承自 ${inh.sourceName}）`}
                        >
                          {isDisabled ? (
                            <Square className="w-3.5 h-3.5 text-gray-500" />
                          ) : (
                            <CheckSquare className="w-3.5 h-3.5 text-accent" />
                          )}
                        </button>
                      ) : (
                        <div className="flex items-center justify-center" title={inh.overridden ? '已被当前配置覆盖' : `继承自 ${inh.sourceName}`}>
                          {inh.overridden || isDisabled ? (
                            <Square className="w-3.5 h-3.5 text-gray-500" />
                          ) : (
                            <CheckSquare className="w-3.5 h-3.5 text-accent" />
                          )}
                        </div>
                      )}

                      {/* Key */}
                      <div
                        className={`truncate font-normal ${
                          inh.overridden ? 'line-through text-gray-400' : isDisabled ? 'text-gray-400' : 'text-foreground'
                        }`}
                        title={hasKeyVar ? `原始参数名: ${inh.key}\n解析参数名: ${resolvedKey}` : inh.key}
                      >
                        {resolvedKey}
                      </div>

                      {/* Type & Required */}
                      <div className="flex items-center justify-between gap-2 shrink-0">
                        <span className="text-gray-400 text-xs truncate">
                          {formatInheritedType(inh.data_type)}
                        </span>
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center text-[11px] leading-none shrink-0 ${
                            inh.is_required === 1
                              ? 'border-amber-500/35 bg-amber-500/10 text-amber-500 font-bold'
                              : 'border-line bg-subtle/60 text-gray-400'
                          }`}
                          title={inh.is_required === 1 ? '必填' : '非必填'}
                        >
                          *
                        </span>
                      </div>

                      {/* Value */}
                      <div className="min-w-0 flex items-center gap-1.5">
                        {hasValVar ? (
                          <span
                            className={`font-mono text-xs truncate ${
                              hasUnresolvedVal ? 'text-amber-500' : 'text-emerald-500'
                            }`}
                            title={
                              hasUnresolvedVal
                                ? `原始占位变量: ${inh.value}\n当前环境部分变量未定义: ${resolvedVal}`
                                : `原始占位变量: ${inh.value}\n变量已解析: ${resolvedVal}`
                            }
                          >
                            {resolvedVal}
                            <span className="ml-1.5 text-[11px] text-gray-400 font-sans">
                              ({inh.value})
                            </span>
                          </span>
                        ) : (
                          <span
                            className="text-gray-300 text-xs truncate"
                            title={inh.value}
                          >
                            {inh.value || '<空>'}
                          </span>
                        )}
                      </div>

                      {/* Right Source & Override Badges */}
                      <div className="flex items-center gap-1.5 shrink-0 justify-end">
                        {inh.overridden && (
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-400 border border-rose-500/20 font-sans"
                            title="当前配置已定义同名参数，已覆盖此继承参数"
                          >
                            已覆盖
                          </span>
                        )}
                        {isDisabled && (
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded bg-subtle text-gray-400 border border-line font-sans"
                            title="已取消勾选，本次请求不携带此公共参数"
                          >
                            已禁用
                          </span>
                        )}
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded font-medium leading-tight ${badgeStyle}`}
                          title={inh.description ? `${inh.sourceName} · ${inh.description}` : inh.sourceName}
                        >
                          {badgeLabel}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Top Toolbar: Quick Actions + 批量编辑 / 展示列 */}
      <div className="flex items-center justify-between text-gray-400 flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-gray-400">
            参数列表 ({safeItems.length})
          </span>
          {toolbarExtra}
        </div>

        <div className="flex items-center gap-1.5 text-[11px] relative">
          <button
            type="button"
            onClick={openBatchModal}
            className="px-2 py-0.5 rounded bg-subtle hover:bg-hover border border-line text-gray-300 hover:text-foreground transition cursor-pointer"
            title="批量编辑参数 (Key-Value / Raw-Json)"
          >
            批量编辑
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setColsMenuOpen((prev) => !prev)}
              className="px-2 py-0.5 rounded bg-subtle hover:bg-hover border border-line text-gray-300 hover:text-foreground transition cursor-pointer"
              title="自定义显示列"
            >
              展示列
            </button>
            {colsMenuOpen && (
              <div className="absolute right-0 top-full mt-1 w-40 bg-surface border border-line rounded-lg shadow-2xl p-2 z-40 space-y-1.5 text-xs">
                {defaultShowType && (
                  <label className="flex items-center gap-2 cursor-pointer text-foreground">
                    <input type="checkbox" checked={colTypeVisible} onChange={toggleColType} />
                    <span>显示类型</span>
                  </label>
                )}
                {showDescription && (
                  <label className="flex items-center gap-2 cursor-pointer text-foreground">
                    <input type="checkbox" checked={colDescVisible} onChange={toggleColDesc} />
                    <span>显示说明/描述</span>
                  </label>
                )}
              </div>
            )}
          </div>

          {safeItems.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleCheckAll}
                className="px-2 py-0.5 rounded bg-subtle hover:bg-hover border border-line text-gray-300 hover:text-foreground transition flex items-center gap-1"
                title="全部启用"
              >
                <CheckCheck className="w-3 h-3 text-emerald-400" />
                <span>全选</span>
              </button>
              <button
                type="button"
                onClick={handleUncheckAll}
                className="px-2 py-0.5 rounded bg-subtle hover:bg-hover border border-line text-gray-300 hover:text-foreground transition flex items-center gap-1"
                title="全部禁用"
              >
                <XSquare className="w-3 h-3 text-gray-400" />
                <span>全不选</span>
              </button>
              <button
                type="button"
                onClick={handleClearAll}
                className="px-2 py-0.5 rounded bg-subtle hover:bg-rose-500/20 border border-line hover:border-rose-500/30 text-gray-400 hover:text-rose-400 transition"
                title="清空所有参数"
              >
                清空
              </button>
            </>
          )}
        </div>
      </div>

      {/* Parameter Table */}
      <div className="adaptive-table-wrap border border-line rounded-md bg-surface">
        <div className="min-w-[520px]">
        {/* Table Header */}
        <div
          className={`grid ${
            showContentType
              ? actualShowDesc
                ? 'grid-cols-[36px_1.5fr_1.5fr_1fr_1fr_36px]'
                : 'grid-cols-[36px_1.8fr_2fr_1.2fr_36px]'
              : actualShowDesc
              ? 'grid-cols-[36px_1.5fr_1.7fr_1.2fr_36px]'
              : 'grid-cols-[36px_1.5fr_2fr_36px]'
          } bg-subtle/40 border-b border-line text-gray-400 font-medium py-2 px-2 items-center`}
        >
          <button
            type="button"
            onClick={allItemsChecked ? handleUncheckAll : handleCheckAll}
            className="flex items-center justify-center text-gray-400 hover:text-accent cursor-pointer"
            title={allItemsChecked ? '取消全选' : '全部启用'}
          >
            {allItemsChecked ? (
              <CheckSquare className="w-4 h-4 text-accent" />
            ) : (
              <Square className="w-4 h-4 text-gray-500" />
            )}
          </button>
          <div className="flex items-center gap-1 pl-1">
            <span>{keyPlaceholder}</span>
            {showRequired && (
              <span className="text-[10px] font-normal text-gray-500">(*必填)</span>
            )}
          </div>
          <div className="border-l border-line/60 pl-2">{valuePlaceholder}</div>
          {showContentType && <div className="border-l border-line/60 pl-2">内容类型</div>}
          {actualShowDesc && <div className="border-l border-line/60 pl-2">描述</div>}
          <div className="text-center">操作</div>
        </div>

        {/* Rows */}
        <div className="divide-y divide-line">
          {safeItems.map((item, index) => {
            const currentType: ParamDataType =
              item.data_type || (item.type === 'file' ? 'file' : 'string');
            const isFileType = currentType === 'file' || item.type === 'file';
            const isH2Warn = Boolean(http2Warning && item.key && ParamUtils.isHttp2HopByHopHeader(item.key));
            const isWsWarn = Boolean(wsWarning && item.key && ParamUtils.isWsProtectedHeader(item.key));

            return (
              <div
                key={`${item.param_id || 'item'}-${index}`}
                className={`grid ${
                  showContentType
                    ? actualShowDesc
                      ? 'grid-cols-[36px_1.5fr_1.5fr_1fr_1fr_36px]'
                      : 'grid-cols-[36px_1.8fr_2fr_1.2fr_36px]'
                    : actualShowDesc
                    ? 'grid-cols-[36px_1.5fr_1.7fr_1.2fr_36px]'
                    : 'grid-cols-[36px_1.5fr_2fr_36px]'
                } items-center px-2 py-1 gap-2 hover:bg-hover transition ${
                  item.is_checked !== 1 ? 'opacity-50' : ''
                }`}
              >
                {/* Checkbox */}
                <button
                  type="button"
                  onClick={() => handleToggle(index)}
                  className="flex items-center justify-center text-gray-400 hover:text-accent"
                >
                  {item.is_checked === 1 ? (
                    <CheckSquare className="w-4 h-4 text-accent" />
                  ) : (
                    <Square className="w-4 h-4 text-gray-500" />
                  )}
                </button>

                {/* Key with Type & Required Mark */}
                <div className="flex items-center gap-1.5 min-w-0 bg-surface/60 rounded px-1 border border-transparent focus-within:border-accent/50">
                  <VariableInput
                    placeholder={keyPlaceholder}
                    value={item.key}
                    onChange={(val) => handleFieldChange(index, 'key', val)}
                    availableVars={availableVars}
                    suggestions={headerKeySuggestions}
                    className="flex-1 min-w-0 bg-transparent border-none text-gray-200 focus:outline-none rounded py-0.5"
                  />

                  {isH2Warn && (
                    <span
                      className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0"
                      title="RFC 9113 HTTP/2 禁止逐跳头，发送时自动过滤忽略"
                    >
                      HTTP/2 自动忽略
                    </span>
                  )}

                  {isWsWarn && (
                    <span
                      className="text-[10px] px-1.5 py-0.2 rounded bg-rose-500/15 text-rose-400 border border-rose-500/30 shrink-0"
                      title="RFC 6455 握手保留头，不可手动覆盖"
                    >
                      握手保留头
                    </span>
                  )}

                  {/* Subtle, clean Type Selector (warm amber type + * square) */}
                  {actualShowType && (
                    <div className="relative shrink-0 flex items-center group/type">
                      <select
                        value={isFormMode ? (isFileType ? 'file' : 'text') : currentType}
                        onChange={(e) => handleTypeChange(index, e.target.value)}
                        className="appearance-none bg-transparent hover:bg-hover text-amber-500 hover:text-amber-400 text-[11px] font-medium pl-1.5 pr-4 py-0.5 rounded cursor-pointer focus:outline-none focus:bg-subtle transition select-none"
                        title="设置参数类型"
                      >
                        {isFormMode
                          ? formDataOptions.map((opt) => (
                              <option
                                key={opt.value}
                                value={opt.value}
                                className="bg-surface text-gray-200 py-1 text-xs"
                              >
                                {opt.label}
                              </option>
                            ))
                          : standardTypeOptions.map((opt) => (
                              <option
                                key={opt.value}
                                value={opt.value}
                                className="bg-surface text-gray-200 py-1 font-mono text-xs"
                              >
                                {opt.label}
                              </option>
                            ))}
                      </select>
                      <ChevronDown className="w-2.5 h-2.5 text-amber-500/70 group-hover/type:text-amber-400 absolute right-1 pointer-events-none transition-colors" />
                    </div>
                  )}

                  {/* Required * button */}
                  {showRequired && (
                    <button
                      type="button"
                      onClick={() =>
                        handleFieldChange(
                          index,
                          'is_required',
                          item.is_required === 1 ? 0 : 1
                        )
                      }
                      className={`w-4 h-4 flex items-center justify-center rounded border text-[11px] leading-none shrink-0 transition select-none cursor-pointer ${
                        item.is_required === 1
                          ? 'text-rose-500 border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 font-bold'
                          : 'text-gray-400/70 border-line bg-subtle/50 hover:text-amber-500 hover:border-amber-500/40'
                      }`}
                      title={
                        item.is_required === 1
                          ? '必填参数 (已开启，点击设为非必填)'
                          : '非必填 (点击设为必填)'
                      }
                    >
                      *
                    </button>
                  )}
                </div>

                {/* Value (Text input or File picker) */}
                {isFileType ? (
                  <div className="flex items-center gap-1.5 min-w-0">
                    {item.file_path || item.value ? (
                      <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-subtle border border-line text-gray-200 text-xs flex-1 min-w-0">
                        <FileCode className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <span
                          className="truncate flex-1 font-mono text-[11px]"
                          title={item.file_path || item.value}
                        >
                          {item.file_name ||
                            (item.file_path ? item.file_path.split(/[/\\]/).pop() : '') ||
                            item.value}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleSelectFile(index)}
                          className="px-1.5 py-0.5 rounded bg-subtle hover:bg-hover text-gray-300 text-[10px] shrink-0 transition"
                          title="重新选择其他文件"
                        >
                          更换
                        </button>
                        <button
                          type="button"
                          onClick={() => handleClearFile(index)}
                          className="text-gray-400 hover:text-rose-400 shrink-0 p-0.5 transition"
                          title="删除所选文件"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSelectFile(index)}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-subtle hover:bg-hover border border-line text-gray-300 hover:text-foreground transition text-[11px]"
                      >
                        <Upload className="w-3.5 h-3.5 text-amber-400" />
                        <span>选择文件</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <VariableInput
                    placeholder={valuePlaceholder}
                    value={item.value}
                    onChange={(val) => handleFieldChange(index, 'value', val)}
                    availableVars={availableVars}
                    suggestions={isHeaderTable ? getHeaderValueSuggestions(item.key) : undefined}
                    className="w-full bg-surface/60 border border-transparent focus-within:border-accent/50 text-gray-200 rounded px-1.5 py-0.5"
                  />
                )}

                {/* Content Type (for Form-Data) */}
                {showContentType && (
                  <input
                    type="text"
                    placeholder="自动 (content-type)"
                    value={item.content_type || ''}
                    onChange={(e) =>
                      handleFieldChange(index, 'content_type', e.target.value)
                    }
                    className="w-full bg-surface/60 border border-transparent focus:border-accent/50 text-gray-300 placeholder-gray-600 rounded px-1.5 py-0.5 text-[11px] font-mono focus:outline-none"
                  />
                )}

                {/* Description */}
                {actualShowDesc && (
                  <input
                    type="text"
                    placeholder="说明 / 备注..."
                    value={item.description || ''}
                    onChange={(e) =>
                      handleFieldChange(index, 'description', e.target.value)
                    }
                    className="w-full bg-surface/60 border border-transparent focus:border-accent/50 text-gray-400 placeholder-gray-600 rounded px-1.5 py-0.5 focus:outline-none"
                  />
                )}

                {/* Delete Row */}
                <button
                  type="button"
                  onClick={() => handleDelete(index)}
                  className="flex items-center justify-center text-gray-500 hover:text-rose-400 transition"
                  title="删除此行参数"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}

          {safeItems.length === 0 && (
            <div className="py-6 text-center text-gray-500 text-xs">
              暂无参数，点击下方添加一行参数
            </div>
          )}
        </div>
        </div>
      </div>

      <button
        type="button"
        onClick={handleAdd}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-subtle hover:bg-hover border border-line text-gray-300 font-medium transition"
      >
        <Plus className="w-3.5 h-3.5 text-accent" />
        添加一行参数
      </button>

      {/* Batch Edit Modal */}
      {batchModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" onClick={() => setBatchModalOpen(false)}>
          <div className="w-full max-w-lg bg-surface border border-line rounded-xl shadow-2xl overflow-hidden text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="px-4 py-3 border-b border-line flex items-center justify-between">
              <span className="font-bold text-foreground">批量编辑参数</span>
              <button type="button" onClick={() => setBatchModalOpen(false)} className="text-gray-400 hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBatchMode('kv')}
                  className={`px-2.5 py-1 rounded border text-xs ${
                    batchMode === 'kv' ? 'bg-accent/15 border-accent text-accent font-semibold' : 'border-line text-gray-400'
                  }`}
                >
                  Key-Value (key:value 逐行)
                </button>
                <button
                  type="button"
                  onClick={() => setBatchMode('json')}
                  className={`px-2.5 py-1 rounded border text-xs ${
                    batchMode === 'json' ? 'bg-accent/15 border-accent text-accent font-semibold' : 'border-line text-gray-400'
                  }`}
                >
                  Raw-Json
                </button>
              </div>
              <textarea
                value={batchText}
                onChange={(e) => setBatchText(e.target.value)}
                rows={8}
                placeholder={batchMode === 'kv' ? 'Authorization: Bearer {{token}}\nAccept: application/json' : '{\n  "page": "1",\n  "size": "20"\n}'}
                className="w-full bg-canvas border border-line rounded-lg p-3 font-mono text-xs text-foreground focus:outline-none focus:border-accent"
              />
            </div>
            <div className="px-4 py-3 border-t border-line flex justify-end gap-2 bg-subtle/40">
              <button type="button" onClick={() => setBatchModalOpen(false)} className="px-3 py-1.5 rounded border border-line text-gray-300 hover:bg-hover">
                取消
              </button>
              <button type="button" onClick={applyBatchEdit} className="px-3 py-1.5 rounded bg-accent hover:bg-accent-hover text-white font-semibold">
                导入并覆盖
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
