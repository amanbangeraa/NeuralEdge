import { useEffect, useCallback } from 'react';
import { useStore } from './store/useStore';
import { useWebSocket } from './hooks/useWebSocket';
import { useResizable } from './hooks/useResizable';

import { TopBar } from './components/TopBar/TopBar';
import { SidebarRail } from './components/Sidebar/SidebarRail';
import { SidebarPanel } from './components/Sidebar/SidebarPanel';
import { EditorArea } from './components/Editor/EditorArea';
import { BottomPanel } from './components/BottomPanel/BottomPanel';
import { RightPanel } from './components/RightPanel/RightPanel';
import { ToastStack } from './components/ui/Toast';
import { NewProjectWizard } from './components/Welcome/NewProjectWizard';
import { CommandPalette } from './components/CommandPalette/CommandPalette';

export default function App() {
  const {
    showNewProjectWizard,
    commandPaletteOpen,
    setCommandPaletteOpen,
    activeSidebarPanel,
    sidebarWidth,
    setSidebarWidth,
    bottomPanelHeight,
    setBottomPanelOpen,
    setActiveBottomTab,
    setActiveSidebarPanel,
    setShowNewProjectWizard,
    activeProject,
  } = useStore();

  // Connect WebSocket
  useWebSocket();

  // Resizable sidebar
  const sidebarResizer = useResizable({
    min: 200,
    max: 500,
    initial: sidebarWidth,
    direction: 'horizontal',
    onResize: setSidebarWidth,
  });

  // Global keyboard shortcuts
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    const ctrl = e.ctrlKey || e.metaKey;

    if (ctrl && e.shiftKey && e.key === 'P') {
      e.preventDefault();
      setCommandPaletteOpen(true);
      return;
    }
    if (ctrl && e.shiftKey && e.key === 'E') {
      e.preventDefault();
      setActiveSidebarPanel('explorer');
      return;
    }
    if (ctrl && e.shiftKey && e.key === 'M') {
      e.preventDefault();
      setActiveSidebarPanel('models');
      return;
    }
    if (ctrl && e.shiftKey && e.key === 'D') {
      e.preventDefault();
      setActiveSidebarPanel('devices');
      return;
    }
    if (ctrl && e.shiftKey && e.key === 'G') {
      e.preventDefault();
      setActiveSidebarPanel('git');
      return;
    }
    if (ctrl && e.key === '`') {
      e.preventDefault();
      setActiveBottomTab('terminal');
      setBottomPanelOpen(true);
      return;
    }
    if (ctrl && e.key === 'n') {
      e.preventDefault();
      setShowNewProjectWizard(true);
      return;
    }
    if (e.key === 'Escape') {
      if (commandPaletteOpen) setCommandPaletteOpen(false);
    }
  }, [commandPaletteOpen, setCommandPaletteOpen, setActiveSidebarPanel,
      setActiveBottomTab, setBottomPanelOpen, setShowNewProjectWizard]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-bg-deep text-text-primary">
      {/* Top Bar */}
      <TopBar />

      {/* Main workspace */}
      <div className="flex flex-1 overflow-hidden min-h-0">

        {/* Sidebar rail (icon strip — fixed 48px) */}
        <SidebarRail />

        {/* Sidebar panel (expandable, resizable) */}
        {activeSidebarPanel && (
          <>
            <SidebarPanel />
            {/* Drag handle */}
            <div
              className="w-1 cursor-col-resize bg-transparent hover:bg-accent/30 active:bg-accent/50 transition-colors flex-shrink-0 z-10"
              onMouseDown={sidebarResizer.onMouseDown}
              title="Drag to resize"
            />
          </>
        )}

        {/* Editor + bottom panel column */}
        <div className="flex flex-col flex-1 overflow-hidden min-w-0">
          {/* Code editor — fills remaining space */}
          <div className="flex-1 overflow-hidden min-h-0">
            <EditorArea />
          </div>

          {/* Bottom panel */}
          <BottomPanel />
        </div>

        {/* Right context panel */}
        <RightPanel />
      </div>

      {/* Modals & Overlays */}
      {showNewProjectWizard && <NewProjectWizard />}
      {commandPaletteOpen && <CommandPalette />}

      {/* Toast notifications */}
      <ToastStack />
    </div>
  );
}
