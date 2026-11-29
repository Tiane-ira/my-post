import React from 'react';
import { FileCode, BookOpen, Settings } from 'lucide-react';

interface ActivityBarProps {
  activeTab: 'apis' | 'shares';
  onSelectTab: (tab: 'apis' | 'shares') => void;
  onOpenSettings: () => void;
  isSidebarCollapsed?: boolean;
}

export const ActivityBar: React.FC<ActivityBarProps> = ({
  activeTab,
  onSelectTab,
  onOpenSettings,
  isSidebarCollapsed = false,
}) => {
  return (
    <div className="w-12 bg-rail border-r border-line flex flex-col justify-between items-center py-3 shrink-0 select-none z-10">
      {/* Top Primary Tabs: only APIs & 文档 per v2.0 */}
      <div className="flex flex-col items-center gap-2.5 w-full px-1">
        {/* APIs Management Tab */}
        <button
          type="button"
          onClick={() => onSelectTab('apis')}
          className={`w-full py-2 px-1 rounded-lg transition relative flex flex-col items-center gap-0.5 group ${
            activeTab === 'apis' && !isSidebarCollapsed
              ? 'bg-accent/15 text-accent font-semibold'
              : activeTab === 'apis' && isSidebarCollapsed
              ? 'text-foreground hover:text-accent hover:bg-hover'
              : 'text-gray-400 hover:text-foreground hover:bg-hover'
          }`}
          title={
            activeTab === 'apis'
              ? isSidebarCollapsed
                ? 'APIs 接口调试 (点击展开目录栏)'
                : 'APIs 接口调试 (点击收起目录栏)'
              : 'APIs 接口调试'
          }
        >
          <FileCode className="w-4 h-4 transition group-hover:scale-105" />
          <span className="text-[10px] font-medium leading-tight">APIs</span>
          {activeTab === 'apis' && !isSidebarCollapsed && (
            <span className="absolute left-0 top-2 bottom-2 w-[3px] bg-accent rounded-r" />
          )}
        </button>

        {/* Docs & LAN Share Management Tab */}
        <button
          type="button"
          onClick={() => onSelectTab('shares')}
          className={`w-full py-2 px-1 rounded-lg transition relative flex flex-col items-center gap-0.5 group ${
            activeTab === 'shares'
              ? 'bg-accent/15 text-accent font-semibold'
              : 'text-gray-400 hover:text-foreground hover:bg-hover'
          }`}
          title="文档与局域网分享管理"
        >
          <BookOpen className="w-4 h-4 transition group-hover:scale-105" />
          <span className="text-[10px] font-medium leading-tight">文档</span>
          {activeTab === 'shares' && (
            <span className="absolute left-0 top-2 bottom-2 w-[3px] bg-accent rounded-r" />
          )}
        </button>
      </div>

      {/* Bottom Actions: Settings */}
      <div className="flex flex-col items-center gap-2 w-full px-1">
        <button
          type="button"
          onClick={onOpenSettings}
          className="w-full py-2 px-1 rounded-lg text-gray-400 hover:text-accent hover:bg-hover transition flex flex-col items-center gap-0.5 group"
          title="应用与项目设置 (Ctrl+,)"
        >
          <Settings className="w-4 h-4 transition group-hover:rotate-45 duration-300" />
          <span className="text-[10px] font-medium leading-tight">设置</span>
        </button>
      </div>
    </div>
  );
};
