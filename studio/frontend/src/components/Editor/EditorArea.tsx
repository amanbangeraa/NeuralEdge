import { X, Circle } from 'lucide-react';
import { clsx } from 'clsx';
import { useStore } from '../../store/useStore';
import type { EditorTab } from '../../store/useStore';
import { CodeEditor } from './CodeEditor';
import { BuildToolbar } from './BuildToolbar';
import { WelcomeScreen } from '../Welcome/WelcomeScreen';
import { projectsApi } from '../../api/client';

const LANG_ICONS: Record<string, string> = {
  cpp: '🔵', python: '🟡', rust: '🟠', json: '🟢',
  markdown: '📄', text: '📄', ini: '⚙️',
};

function TabItem({ tab }: { tab: EditorTab }) {
  const { activeTabId, setActiveTab, closeEditorTab } = useStore();
  const isActive = tab.id === activeTabId;

  return (
    <div
      onClick={() => setActiveTab(tab.id)}
      className={clsx(
        'flex items-center gap-1.5 px-3 h-full cursor-pointer select-none group border-r border-border',
        'text-sm transition-colors duration-100 min-w-0 flex-shrink-0',
        isActive
          ? 'bg-bg-deep text-text-primary border-b-2 border-b-accent'
          : 'text-text-secondary hover:text-text-primary hover:bg-bg-deep/50'
      )}
    >
      <span className="text-xs">{LANG_ICONS[tab.language] || '📄'}</span>
      <span className="truncate max-w-32">{tab.name}</span>
      {tab.isDirty ? (
        <Circle size={6} className="text-warning fill-warning flex-shrink-0" />
      ) : (
        <button
          onClick={(e) => { e.stopPropagation(); closeEditorTab(tab.id); }}
          className="opacity-0 group-hover:opacity-100 transition-opacity hover:text-text-primary flex-shrink-0"
        >
          <X size={12} />
        </button>
      )}
    </div>
  );
}

export function EditorArea() {
  const { editorTabs, activeTabId, updateTabContent, markTabClean, addToast } = useStore();
  const activeTab = editorTabs.find(t => t.id === activeTabId);

  const handleChange = (content: string) => {
    if (activeTabId) updateTabContent(activeTabId, content);
  };

  const handleSave = async () => {
    if (!activeTab) return;
    const { activeProject } = useStore.getState();
    if (!activeProject) return;
    try {
      await projectsApi.writeFile(activeProject.id, activeTab.path, activeTab.content);
      markTabClean(activeTab.id);
      addToast(`Saved: ${activeTab.name}`, 'success');
    } catch (err: any) {
      addToast(`Save failed: ${err.message}`, 'error');
    }
  };

  // Ctrl+S
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
      e.preventDefault();
      handleSave();
    }
  };

  return (
    <div className="flex flex-col h-full bg-bg-deep" onKeyDown={handleKeyDown}>
      {/* Tab bar */}
      {editorTabs.length > 0 && (
        <div className="flex items-stretch h-9 bg-bg-surface border-b border-border overflow-x-auto flex-shrink-0 scrollbar-hide">
          {editorTabs.map(tab => (
            <TabItem key={tab.id} tab={tab} />
          ))}
        </div>
      )}

      {/* Editor content */}
      <div className="flex-1 overflow-hidden">
        {!activeTab ? (
          <WelcomeScreen />
        ) : (
          <CodeEditor
            key={activeTab.id}
            content={activeTab.content}
            language={activeTab.language}
            onChange={handleChange}
          />
        )}
      </div>

      {/* Build toolbar */}
      <BuildToolbar />
    </div>
  );
}
