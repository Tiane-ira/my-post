import React from 'react';
import {
  Folder,
  FolderOpen,
  ChevronDown,
  Plus,
  Download,
  FolderPlus,
  RefreshCw,
  Sun,
  Moon,
  Minus,
  Square,
  Copy as RestoreIcon,
  X,
  Check,
  Monitor,
  Layers,
} from 'lucide-react';
import { EnvironmentInfo, ProjectInfo, GlobalParams } from '../../../common/types';
import { useTheme } from '../utils/themeManager';

interface TitleBarProps {
  projects: ProjectInfo[];
  currentProject: ProjectInfo | null;
  onSelectProject: (p: ProjectInfo) => void;
  onOpenCreateProject: () => void;
  onOpenImportProject?: () => void;
  onOpenManageProjects?: () => void;
  onRefreshProject?: () => void;
  envs?: EnvironmentInfo[];
  currentEnv?: EnvironmentInfo | null;
  globalParams?: GlobalParams;
  onSelectEnv?: (e: EnvironmentInfo | null) => void;
  onOpenEnvModal?: (targetEnvId?: string) => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  projects,
  currentProject,
  onSelectProject,
  onOpenCreateProject,
  onOpenImportProject,
  onOpenManageProjects,
  onRefreshProject,
}) => {
  const [newMenuOpen, setNewMenuOpen] = React.useState(false);
  const [projectDropdown, setProjectDropdown] = React.useState(false);
  const [themeDropdown, setThemeDropdown] = React.useState(false);
  const [isMaximized, setIsMaximized] = React.useState(false);
  const [isRefreshing, setIsRefreshing] = React.useState(false);

  const { activeTheme, themeMode, setThemeMode, themePresetId, setThemePreset, presets } = useTheme();
  const isMac = typeof window !== 'undefined' && window.mypostAPI?.platform === 'darwin';

  const newMenuRef = React.useRef<HTMLDivElement>(null);
  const projectDropdownRef = React.useRef<HTMLDivElement>(null);
  const themeDropdownRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    let cleanupMax: (() => void) | undefined;
    if (window.mypostAPI?.isMaximized) {
      window.mypostAPI.isMaximized().then((v) => setIsMaximized(Boolean(v))).catch(() => {});
    }
    if (window.mypostAPI?.onMaximizedChange) {
      cleanupMax = window.mypostAPI.onMaximizedChange((v) => setIsMaximized(v));
    }
    return () => {
      cleanupMax?.();
    };
  }, []);

  React.useEffect(() => {
    if (!newMenuOpen && !projectDropdown && !themeDropdown) return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (newMenuOpen && newMenuRef.current && !newMenuRef.current.contains(target)) {
        setNewMenuOpen(false);
      }
      if (projectDropdown && projectDropdownRef.current && !projectDropdownRef.current.contains(target)) {
        setProjectDropdown(false);
      }
      if (themeDropdown && themeDropdownRef.current && !themeDropdownRef.current.contains(target)) {
        setThemeDropdown(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNewMenuOpen(false);
        setProjectDropdown(false);
        setThemeDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [newMenuOpen, projectDropdown, themeDropdown]);

  const handleOpenPath = () => {
    if (currentProject?.path && window.mypostAPI?.openPath) {
      window.mypostAPI.openPath(currentProject.path);
    }
  };

  const handleRefreshClick = async () => {
    if (!onRefreshProject || isRefreshing) return;
    setIsRefreshing(true);
    try {
      await onRefreshProject();
    } finally {
      setTimeout(() => setIsRefreshing(false), 350);
    }
  };

  const handleQuickToggleTheme = () => {
    if (activeTheme === 'dark') {
      setThemePreset('warm-ivory');
    } else {
      setThemePreset('warm-dark');
    }
  };

  return (
    <div
      data-tauri-drag-region
      className={`h-11 bg-rail border-b border-line flex items-center justify-between gap-2 px-3 select-none text-xs z-50 shrink-0 min-w-0 drag-region ${
        isMac ? 'pl-[68px]' : ''
      }`}
    >
      {/* Left: Brand & + 新建/导入项目 */}
      <div className="flex items-center gap-2.5 min-w-0 shrink-0" data-tauri-drag-region>
        <div className="flex items-center gap-2 shrink-0" title="mypost" data-tauri-drag-region>
          <img src="./icon.svg" alt="mypost" className="w-5 h-5 object-contain pointer-events-none" />
          <span className="font-bold text-[13px] tracking-tight text-foreground pointer-events-none">mypost</span>
        </div>

        {/* + 新建/导入项目 Dropdown */}
        <div className="relative no-drag shrink-0" ref={newMenuRef}>
          <button
            type="button"
            onClick={() => {
              setNewMenuOpen(!newMenuOpen);
              setProjectDropdown(false);
              setThemeDropdown(false);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-subtle hover:bg-hover border border-line text-foreground font-medium transition cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-accent shrink-0" />
            <span>新建/导入项目</span>
            <ChevronDown className="w-3 h-3 text-gray-400 shrink-0" />
          </button>

          {newMenuOpen && (
            <div className="absolute left-0 top-full mt-1.5 w-44 bg-surface border border-line rounded-lg shadow-2xl py-1 z-50 animate-in fade-in duration-100">
              <button
                type="button"
                onClick={() => {
                  setNewMenuOpen(false);
                  onOpenCreateProject();
                }}
                className="w-full text-left px-3 py-2 text-xs hover:bg-hover text-foreground flex items-center gap-2 transition"
              >
                <FolderPlus className="w-3.5 h-3.5 text-accent shrink-0" />
                <span>新建项目</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewMenuOpen(false);
                  onOpenImportProject?.();
                }}
                className="w-full text-left px-3 py-2 text-xs hover:bg-hover text-foreground flex items-center gap-2 transition"
              >
                <Download className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span>导入项目</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Center: Project Selector + 打开位置 + 磁盘刷新 */}
      <div className="flex items-center gap-1.5 no-drag min-w-0 justify-center">
        <div className="relative min-w-0" ref={projectDropdownRef}>
          <button
            type="button"
            onClick={() => {
              setProjectDropdown(!projectDropdown);
              setNewMenuOpen(false);
              setThemeDropdown(false);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded hover:bg-hover text-foreground font-medium transition cursor-pointer min-w-0 max-w-full"
            title={currentProject?.path || '切换项目'}
          >
            <Folder className="w-3.5 h-3.5 text-accent shrink-0" />
            <span className="max-w-[clamp(96px,16vw,240px)] truncate">
              {currentProject ? currentProject.name : '选择项目'}
            </span>
            <ChevronDown className="w-3 h-3 text-gray-400 shrink-0" />
          </button>

          {projectDropdown && (
            <div className="absolute left-0 top-full mt-1.5 w-60 bg-surface border border-line rounded-lg shadow-2xl py-1 z-50">
              <div className="px-3 py-1.5 text-[10px] text-gray-500 font-semibold border-b border-line">
                切换本地项目
              </div>
              <div className="max-h-56 overflow-y-auto py-0.5">
                {(projects || []).map((p) => {
                  const active = currentProject?.project_id === p.project_id;
                  return (
                    <button
                      type="button"
                      key={p.project_id}
                      onClick={() => {
                        onSelectProject(p);
                        setProjectDropdown(false);
                      }}
                      className={`w-full text-left px-3 py-1.5 text-xs hover:bg-hover flex items-center justify-between transition ${
                        active ? 'text-accent font-bold bg-accent/10' : 'text-foreground'
                      }`}
                    >
                      <span className="truncate flex-1 pr-2">{p.name}</span>
                      {active && <Check className="w-3.5 h-3.5 text-accent shrink-0" />}
                    </button>
                  );
                })}
              </div>
              <div className="border-t border-line pt-1 mt-1">
                <button
                  type="button"
                  onClick={() => {
                    setProjectDropdown(false);
                    if (onOpenManageProjects) onOpenManageProjects();
                    else onOpenCreateProject();
                  }}
                  className="w-full text-left px-3 py-1.5 text-xs text-accent hover:bg-accent/10 flex items-center gap-1.5 font-medium"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>管理所有项目</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handleOpenPath}
          disabled={!currentProject?.path}
          className="flex items-center gap-1 px-2.5 py-1 rounded bg-subtle hover:bg-hover border border-line text-foreground font-medium transition disabled:opacity-40 cursor-pointer"
          title={currentProject?.path ? `在资源管理器中打开: ${currentProject.path}` : '打开项目目录'}
        >
          <FolderOpen className="w-3.5 h-3.5 text-accent" />
          <span>打开位置</span>
        </button>

        <button
          type="button"
          onClick={handleRefreshClick}
          className="p-1.5 rounded hover:bg-hover text-gray-400 hover:text-foreground transition cursor-pointer"
          title="从磁盘重新加载当前项目数据"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-accent' : ''}`} />
        </button>
      </div>

      {/* Right: Theme Switcher + Custom Window Controls */}
      <div className="flex items-center gap-1 no-drag">
        <div className="relative flex items-center" ref={themeDropdownRef}>
          <button
            type="button"
            onClick={handleQuickToggleTheme}
            className="flex items-center gap-1 px-2 py-1 rounded-l bg-subtle hover:bg-hover border border-line text-foreground transition cursor-pointer"
            title={activeTheme === 'dark' ? '切换至暖米白浅色模式' : '切换至黑曜暖金深色模式'}
          >
            {activeTheme === 'dark' ? (
              <Moon className="w-3.5 h-3.5 text-accent" />
            ) : (
              <Sun className="w-3.5 h-3.5 text-accent" />
            )}
            <span className="hidden sm:inline text-[11px] font-medium">
              {activeTheme === 'dark' ? '深色' : '浅色'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setThemeDropdown(!themeDropdown);
              setNewMenuOpen(false);
              setProjectDropdown(false);
            }}
            className="px-1 py-1 rounded-r bg-subtle hover:bg-hover border border-l-0 border-line text-gray-400 hover:text-foreground transition cursor-pointer"
            title="选择主题预设"
          >
            <ChevronDown className="w-3 h-3" />
          </button>

          {themeDropdown && (
            <div className="absolute right-0 top-full mt-1.5 w-48 bg-surface border border-line rounded-lg shadow-2xl py-1 z-50 animate-in fade-in duration-100">
              <div className="px-3 py-1 text-[10px] text-gray-500 font-semibold border-b border-line">
                外观模式
              </div>
              <button
                type="button"
                onClick={() => {
                  setThemeMode('light');
                  setThemeDropdown(false);
                }}
                className={`w-full text-left px-3 py-1.5 text-xs hover:bg-hover flex items-center justify-between transition ${
                  themeMode === 'light' ? 'text-accent font-bold bg-accent/10' : 'text-foreground'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span>暖米白 (浅色)</span>
                </div>
                {themeMode === 'light' && <Check className="w-3.5 h-3.5 text-accent" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setThemeMode('dark');
                  setThemeDropdown(false);
                }}
                className={`w-full text-left px-3 py-1.5 text-xs hover:bg-hover flex items-center justify-between transition ${
                  themeMode === 'dark' ? 'text-accent font-bold bg-accent/10' : 'text-foreground'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Moon className="w-3.5 h-3.5 text-purple-400" />
                  <span>黑曜暖金 (深色)</span>
                </div>
                {themeMode === 'dark' && <Check className="w-3.5 h-3.5 text-accent" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setThemeMode('system');
                  setThemeDropdown(false);
                }}
                className={`w-full text-left px-3 py-1.5 text-xs hover:bg-hover flex items-center justify-between transition ${
                  themeMode === 'system' ? 'text-accent font-bold bg-accent/10' : 'text-foreground'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Monitor className="w-3.5 h-3.5 text-blue-400" />
                  <span>跟随系统</span>
                </div>
                {themeMode === 'system' && <Check className="w-3.5 h-3.5 text-accent" />}
              </button>

              <div className="px-3 py-1 mt-1 text-[10px] text-gray-500 font-semibold border-t border-b border-line">
                主题预设
              </div>
              <div className="max-h-48 overflow-y-auto py-0.5">
                {presets.map((preset) => {
                  const isCur = themePresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setThemePreset(preset.id);
                        setThemeDropdown(false);
                      }}
                      className={`w-full text-left px-3 py-1.5 text-xs hover:bg-hover flex items-center justify-between transition ${
                        isCur ? 'text-accent font-bold bg-accent/10' : 'text-foreground'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 border border-line"
                          style={{ backgroundColor: preset.accentColor }}
                        />
                        <span className="truncate">{preset.name}</span>
                      </div>
                      {isCur && <Check className="w-3.5 h-3.5 text-accent shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Win / Linux Window Controls */}
        {!isMac && (
          <div className="flex items-center ml-2 border-l border-line pl-1.5 gap-0.5">
            <button
              type="button"
              onClick={() => window.mypostAPI?.minimize?.()}
              className="w-7 h-7 rounded flex items-center justify-center text-gray-400 hover:bg-hover hover:text-foreground transition cursor-pointer"
              title="最小化"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => window.mypostAPI?.maximize?.()}
              className="w-7 h-7 rounded flex items-center justify-center text-gray-400 hover:bg-hover hover:text-foreground transition cursor-pointer"
              title={isMaximized ? '向下还原' : '最大化'}
            >
              {isMaximized ? <RestoreIcon className="w-3 h-3" /> : <Square className="w-3 h-3" />}
            </button>
            <button
              type="button"
              onClick={() => window.mypostAPI?.close?.()}
              className="w-7 h-7 rounded flex items-center justify-center text-gray-400 hover:bg-rose-500 hover:text-white transition cursor-pointer"
              title="关闭"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
