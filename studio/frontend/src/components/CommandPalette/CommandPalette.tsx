import { useState, useEffect, useRef, useCallback } from 'react';
import { Search, Hammer, Rocket, Zap, Upload, Brain, Cpu, FolderOpen, Plus, Settings, GitBranch } from 'lucide-react';
import { clsx } from 'clsx';
import { useStore } from '../../store/useStore';
import { buildApi, devicesApi } from '../../api/client';

interface Command {
  id: string;
  label: string;
  description?: string;
  icon: React.ReactNode;
  category: string;
  keybind?: string;
  action: () => void;
}

export function CommandPalette() {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const {
    setCommandPaletteOpen,
    activeProject,
    setShowNewProjectWizard,
    setActiveSidebarPanel,
    setActiveBottomTab,
    addToast,
    setBuildState,
    setMCU,
    setAccelerator,
  } = useStore();

  const close = useCallback(() => {
    setCommandPaletteOpen(false);
    setQuery('');
  }, [setCommandPaletteOpen]);

  const COMMANDS: Command[] = [
    {
      id: 'new-project',
      label: 'New Project',
      description: 'Create a new NeuralEdge project',
      icon: <Plus size={14} />,
      category: 'Project',
      keybind: 'Ctrl+N',
      action: () => { setShowNewProjectWizard(true); close(); },
    },
    {
      id: 'open-explorer',
      label: 'Open Explorer',
      description: 'Show file explorer',
      icon: <FolderOpen size={14} />,
      category: 'View',
      keybind: 'Ctrl+Shift+E',
      action: () => { setActiveSidebarPanel('explorer'); close(); },
    },
    {
      id: 'open-models',
      label: 'Open Model Manager',
      description: 'Manage AI models',
      icon: <Brain size={14} />,
      category: 'View',
      keybind: 'Ctrl+Shift+M',
      action: () => { setActiveSidebarPanel('models'); close(); },
    },
    {
      id: 'open-devices',
      label: 'Open Device Manager',
      description: 'View connected devices',
      icon: <Cpu size={14} />,
      category: 'View',
      keybind: 'Ctrl+Shift+D',
      action: () => { setActiveSidebarPanel('devices'); close(); },
    },
    {
      id: 'open-profiler',
      label: 'Open Profiler',
      description: 'Live performance metrics',
      icon: <Zap size={14} />,
      category: 'View',
      action: () => { setActiveSidebarPanel('profiler'); close(); },
    },
    {
      id: 'build',
      label: 'Build Project',
      description: 'Build firmware and model',
      icon: <Hammer size={14} />,
      category: 'Build',
      keybind: 'Ctrl+B',
      action: async () => {
        close();
        if (!activeProject) return addToast('No project open', 'warning');
        try { await buildApi.build(activeProject.id); } catch (e: any) { addToast(e.message, 'error'); }
      },
    },
    {
      id: 'deploy',
      label: 'Deploy All',
      description: 'Build, flash, and upload model',
      icon: <Rocket size={14} />,
      category: 'Build',
      keybind: 'Ctrl+Shift+R',
      action: async () => {
        close();
        if (!activeProject) return addToast('No project open', 'warning');
        try { await buildApi.deploy(activeProject.id); } catch (e: any) { addToast(e.message, 'error'); }
      },
    },
    {
      id: 'flash',
      label: 'Flash Firmware',
      description: 'Flash only firmware to device',
      icon: <Zap size={14} />,
      category: 'Build',
      keybind: 'Ctrl+Shift+F',
      action: async () => {
        close();
        if (!activeProject) return addToast('No project open', 'warning');
        try { await buildApi.build(activeProject.id, 'firmware'); } catch (e: any) { addToast(e.message, 'error'); }
      },
    },
    {
      id: 'upload-model',
      label: 'Upload Model',
      description: 'Upload compiled model to accelerator',
      icon: <Upload size={14} />,
      category: 'Build',
      keybind: 'Ctrl+Shift+U',
      action: async () => {
        close();
        if (!activeProject) return addToast('No project open', 'warning');
        try { await buildApi.build(activeProject.id, 'model'); } catch (e: any) { addToast(e.message, 'error'); }
      },
    },
    {
      id: 'mock-device',
      label: 'Connect Mock Device',
      description: 'Start a simulated device for development',
      icon: <Cpu size={14} />,
      category: 'Device',
      action: async () => {
        close();
        try {
          const data = await devicesApi.startMock();
          if (data.mcu) setMCU(data.mcu);
          if (data.accelerator) setAccelerator(data.accelerator);
          addToast('Mock device connected', 'success');
        } catch (e: any) { addToast(e.message, 'error'); }
      },
    },
    {
      id: 'open-terminal',
      label: 'Open Terminal',
      icon: <Settings size={14} />,
      category: 'View',
      keybind: 'Ctrl+`',
      action: () => { setActiveBottomTab('terminal'); close(); },
    },
    {
      id: 'open-serial',
      label: 'Open Serial Monitor',
      icon: <Cpu size={14} />,
      category: 'View',
      action: () => { setActiveBottomTab('serial'); close(); },
    },
    {
      id: 'open-git',
      label: 'Open Git',
      icon: <GitBranch size={14} />,
      category: 'View',
      action: () => { setActiveSidebarPanel('git'); close(); },
    },
    {
      id: 'open-settings',
      label: 'Open Settings',
      icon: <Settings size={14} />,
      category: 'Preferences',
      keybind: 'Ctrl+,',
      action: () => { setActiveSidebarPanel('settings'); close(); },
    },
  ];

  const filtered = COMMANDS.filter(cmd => {
    if (!query) return true;
    const q = query.toLowerCase();
    return (
      cmd.label.toLowerCase().includes(q) ||
      cmd.description?.toLowerCase().includes(q) ||
      cmd.category.toLowerCase().includes(q)
    );
  });

  useEffect(() => {
    setSelected(0);
  }, [query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { close(); return; }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelected(s => Math.min(s + 1, filtered.length - 1));
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelected(s => Math.max(s - 1, 0));
    }
    if (e.key === 'Enter') {
      filtered[selected]?.action();
    }
  };

  // Scroll selected into view
  useEffect(() => {
    const el = listRef.current?.children[selected] as HTMLElement;
    el?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  // Group by category
  const groups = filtered.reduce<Record<string, Command[]>>((acc, cmd) => {
    if (!acc[cmd.category]) acc[cmd.category] = [];
    acc[cmd.category].push(cmd);
    return acc;
  }, {});

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 bg-black/50 backdrop-blur-sm"
      onClick={close}
    >
      <div
        className="w-full max-w-lg bg-bg-surface border border-border rounded-xl shadow-2xl overflow-hidden animate-fade-in"
        onClick={e => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search input */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border">
          <Search size={15} className="text-text-muted flex-shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search commands..."
            className="flex-1 bg-transparent text-sm text-text-primary placeholder:text-text-muted outline-none"
          />
          <kbd className="text-xs text-text-muted bg-bg-raised border border-border rounded px-1.5 py-0.5">Esc</kbd>
        </div>

        {/* Results */}
        <div ref={listRef} className="max-h-96 overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <p className="text-sm text-text-muted text-center py-8">No commands found</p>
          ) : (
            Object.entries(groups).map(([category, cmds]) => (
              <div key={category}>
                <div className="px-4 py-1.5 text-xs text-text-muted font-medium uppercase tracking-wide">
                  {category}
                </div>
                {cmds.map(cmd => {
                  const globalIdx = filtered.indexOf(cmd);
                  return (
                    <button
                      key={cmd.id}
                      onClick={cmd.action}
                      className={clsx(
                        'flex items-center gap-3 w-full px-4 py-2.5 text-left transition-colors',
                        globalIdx === selected ? 'bg-bg-raised' : 'hover:bg-bg-raised/50'
                      )}
                    >
                      <span className={clsx('flex-shrink-0', globalIdx === selected ? 'text-accent' : 'text-text-muted')}>
                        {cmd.icon}
                      </span>
                      <div className="flex-1 min-w-0">
                        <span className="text-sm text-text-primary">{cmd.label}</span>
                        {cmd.description && (
                          <span className="text-xs text-text-muted ml-2">{cmd.description}</span>
                        )}
                      </div>
                      {cmd.keybind && (
                        <kbd className="text-xs text-text-muted bg-bg-deep border border-border rounded px-1.5 py-0.5 flex-shrink-0">
                          {cmd.keybind}
                        </kbd>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
