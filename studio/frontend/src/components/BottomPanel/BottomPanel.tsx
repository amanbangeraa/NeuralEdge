import { X, ChevronDown } from 'lucide-react';
import { clsx } from 'clsx';
import { useStore, BottomTab } from '../../store/useStore';
import { SerialMonitor } from './tabs/SerialMonitor';
import { OutputTab } from './tabs/OutputTab';
import { TerminalTab } from './tabs/TerminalTab';
import { ProfilerTab } from './tabs/ProfilerTab';
import { FPGAMonitorTab } from './tabs/FPGAMonitorTab';
import { ModelConsoleTab } from './tabs/ModelConsoleTab';

const TABS: { id: BottomTab; label: string }[] = [
  { id: 'terminal',      label: 'Terminal' },
  { id: 'serial',        label: 'Serial Monitor' },
  { id: 'output',        label: 'Output' },
  { id: 'problems',      label: 'Problems' },
  { id: 'runtime-logs',  label: 'Runtime Logs' },
  { id: 'deploy-logs',   label: 'Deploy Logs' },
  { id: 'profiler',      label: 'Profiler' },
  { id: 'fpga-monitor',  label: 'FPGA Monitor' },
  { id: 'model-console', label: 'Model Console' },
];

export function BottomPanel() {
  const { activeBottomTab, setActiveBottomTab, bottomPanelOpen, setBottomPanelOpen, bottomPanelHeight } = useStore();

  const content: Record<BottomTab, React.ReactNode> = {
    terminal:       <TerminalTab />,
    serial:         <SerialMonitor />,
    output:         <OutputTab type="build" />,
    problems:       <OutputTab type="problems" />,
    'runtime-logs': <OutputTab type="runtime" />,
    'deploy-logs':  <OutputTab type="deploy" />,
    profiler:       <ProfilerTab />,
    'fpga-monitor': <FPGAMonitorTab />,
    'model-console':<ModelConsoleTab />,
  };

  return (
    <div
      className="flex flex-col bg-bg-surface border-t border-border flex-shrink-0"
      style={{ height: bottomPanelOpen ? bottomPanelHeight : 36 }}
    >
      {/* Tab bar */}
      <div className="flex items-stretch h-9 border-b border-border overflow-x-auto flex-shrink-0 scrollbar-hide">
        {TABS.map(tab => (
          <button
            key={tab.id}
            onClick={() => {
              if (activeBottomTab === tab.id && bottomPanelOpen) {
                setBottomPanelOpen(false);
              } else {
                setActiveBottomTab(tab.id);
                setBottomPanelOpen(true);
              }
            }}
            className={clsx(
              'ne-tab px-3 h-full flex-shrink-0 text-xs',
              activeBottomTab === tab.id && bottomPanelOpen ? 'ne-tab-active' : ''
            )}
          >
            {tab.label}
          </button>
        ))}

        <div className="flex-1" />

        <button
          onClick={() => setBottomPanelOpen(!bottomPanelOpen)}
          className="px-2 text-text-muted hover:text-text-secondary"
          title={bottomPanelOpen ? 'Collapse' : 'Expand'}
        >
          <ChevronDown size={14} className={clsx('transition-transform', bottomPanelOpen ? '' : 'rotate-180')} />
        </button>
      </div>

      {/* Content */}
      {bottomPanelOpen && (
        <div className="flex-1 overflow-hidden">
          {content[activeBottomTab]}
        </div>
      )}
    </div>
  );
}
