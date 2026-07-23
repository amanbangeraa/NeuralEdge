import {
  FolderOpen, Brain, Cpu, Rocket, BarChart2,
  GraduationCap, Database, Wrench, GitBranch, Settings
} from 'lucide-react';
import { clsx } from 'clsx';
import { useStore, SidebarPanel } from '../../store/useStore';

interface RailItem {
  id: SidebarPanel;
  icon: React.ReactNode;
  label: string;
  badge?: number;
}

const ITEMS: RailItem[] = [
  { id: 'explorer',   icon: <FolderOpen size={18} />,     label: 'Explorer' },
  { id: 'models',     icon: <Brain size={18} />,           label: 'AI Models' },
  { id: 'devices',    icon: <Cpu size={18} />,             label: 'Devices' },
  { id: 'deploy',     icon: <Rocket size={18} />,          label: 'Deploy' },
  { id: 'profiler',   icon: <BarChart2 size={18} />,       label: 'Profiler' },
  { id: 'training',   icon: <GraduationCap size={18} />,   label: 'Training' },
  { id: 'datasets',   icon: <Database size={18} />,        label: 'Datasets' },
  { id: 'toolchains', icon: <Wrench size={18} />,          label: 'Toolchains' },
  { id: 'git',        icon: <GitBranch size={18} />,       label: 'Git' },
];

export function SidebarRail() {
  const { activeSidebarPanel, setActiveSidebarPanel } = useStore();

  return (
    <div className="flex flex-col items-center w-12 bg-bg-surface border-r border-border py-2 gap-0.5 flex-shrink-0">
      {ITEMS.map(item => (
        <button
          key={item.id}
          onClick={() => setActiveSidebarPanel(item.id)}
          title={item.label}
          className={clsx(
            'relative w-10 h-10 flex items-center justify-center rounded transition-all duration-100',
            activeSidebarPanel === item.id
              ? 'text-accent bg-accent/10'
              : 'text-text-muted hover:text-text-secondary hover:bg-bg-raised'
          )}
        >
          {item.icon}
          {activeSidebarPanel === item.id && (
            <span className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 bg-accent rounded-r" />
          )}
          {item.badge && (
            <span className="absolute top-1 right-1 w-3.5 h-3.5 text-[9px] bg-error rounded-full flex items-center justify-center text-white">
              {item.badge}
            </span>
          )}
        </button>
      ))}

      {/* Settings pinned to bottom */}
      <div className="flex-1" />
      <button
        onClick={() => setActiveSidebarPanel('settings')}
        title="Settings"
        className={clsx(
          'w-10 h-10 flex items-center justify-center rounded transition-all duration-100',
          activeSidebarPanel === 'settings'
            ? 'text-accent bg-accent/10'
            : 'text-text-muted hover:text-text-secondary hover:bg-bg-raised'
        )}
      >
        <Settings size={18} />
      </button>
    </div>
  );
}
