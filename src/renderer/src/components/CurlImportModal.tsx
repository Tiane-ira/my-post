import React, { useState, useEffect } from 'react';
import { X, Terminal, Folder, ChevronDown } from 'lucide-react';
import { ApiTreeNode } from '../../../common/types';
import { DataImporters } from '../../../common/importers';
import { useFeedback } from './FeedbackContext';

interface CurlImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  treeItems: ApiTreeNode[];
  onImported: (newApiId: string) => void;
}

export const CurlImportModal: React.FC<CurlImportModalProps> = ({
  isOpen,
  onClose,
  projectId,
  treeItems,
  onImported,
}) => {
  const { toast } = useFeedback();
  const [curlText, setCurlText] = useState('');
  const [targetFolderId, setTargetFolderId] = useState('0');
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setCurlText('');
      setTargetFolderId('0');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const folders = (treeItems || []).filter((n) => n.target_type === 'folder');
  const lines = curlText.split(/\r?\n/);
  const lineCount = Math.max(12, lines.length);

  const handleImport = async () => {
    const trimmed = curlText.trim();
    if (!trimmed) {
      toast.warning('请先粘贴 cURL 命令');
      return;
    }
    if (!DataImporters.isCurl(trimmed)) {
      toast.warning('未检测到有效的 curl 命令，请检查输入格式');
      return;
    }

    setImporting(true);
    try {
      const newId = `api-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
      const baseApi: any = {
        target_id: newId,
        parent_id: targetFolderId || '0',
        project_id: projectId,
        target_type: 'api',
        name: 'cURL 导入接口',
        method: 'GET',
        protocol: 'http/1.1',
        url: '',
        sort: (treeItems?.length || 0) * 1000 + 1000,
        status: 1,
        request: {
          query: { parameter: [] },
          header: { parameter: [] },
          cookie: { parameter: [] },
          path: { parameter: [] },
          body: { mode: 'none' },
          auth: { type: 'none' },
        },
      };
      const detail = DataImporters.curlToApiDetail(trimmed, baseApi);
      detail.parent_id = targetFolderId || '0';
      await window.mypostAPI.saveApiDetail(projectId, newId, detail);
      toast.success(`已成功从 cURL 导入接口「${detail.name}」`);
      onImported(newId);
      onClose();
    } catch (e: any) {
      toast.error(`cURL 解析导入失败: ${e?.message || e}`);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-[680px] max-w-[95vw] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-12 px-5 border-b border-line bg-subtle/50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 font-bold text-sm text-foreground">
            <Terminal className="w-4 h-4 text-accent" />
            <span>从CURL导入接口</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-hover text-gray-400 hover:text-foreground transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {/* Code Editor with Line Numbers */}
          <div className="flex border border-line rounded-lg overflow-hidden bg-canvas h-72 focus-within:border-accent">
            <div className="w-10 py-2.5 bg-subtle/60 border-r border-line text-right pr-2 font-mono text-[11px] text-gray-500 select-none overflow-hidden">
              {Array.from({ length: lineCount }, (_, idx) => (
                <div key={idx} className="leading-5">
                  {idx + 1}
                </div>
              ))}
            </div>
            <textarea
              value={curlText}
              onChange={(e) => setCurlText(e.target.value)}
              placeholder={`在此粘贴 bash / CMD / PowerShell 格式 cURL 命令，例如：\ncurl -X POST "https://api.example.com/v1/users" \\\n  -H "Content-Type: application/json" \\\n  -d '{"name": "mypost"}'`}
              className="flex-1 p-2.5 bg-transparent font-mono text-xs text-foreground placeholder-gray-500 focus:outline-none resize-none leading-5 overflow-auto"
              autoFocus
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-gray-400 flex items-center gap-1 shrink-0">
                <Folder className="w-3.5 h-3.5 text-amber-400" />
                <span>导入至目录：</span>
              </span>
              <div className="relative">
                <select
                  value={targetFolderId}
                  onChange={(e) => setTargetFolderId(e.target.value)}
                  className="appearance-none bg-subtle border border-line rounded-md pl-2.5 pr-7 py-1 text-xs text-foreground focus:outline-none focus:border-accent"
                >
                  <option value="0">根目录 (/)</option>
                  {folders.map((f) => (
                    <option key={f.target_id} value={f.target_id}>
                      {f.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3 h-3 text-gray-400 absolute right-2 top-2 pointer-events-none" />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded-lg border border-line bg-surface hover:bg-hover text-foreground font-medium cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleImport}
                disabled={importing || !curlText.trim()}
                className="px-5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {importing ? '导入中...' : '导入'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
