import { useStore } from '../../store/useStore';
import { ExplorerPanel } from './panels/ExplorerPanel';
import { DevicesPanel } from './panels/DevicesPanel';
import { ModelsPanel } from './panels/ModelsPanel';
import { ProfilerPanel } from './panels/ProfilerPanel';
import { ToolchainsPanel } from './panels/ToolchainsPanel';
import { TrainingPanel } from './panels/TrainingPanel';
import { GitPanel } from './panels/GitPanel';

export function SidebarPanel() {
  const { activeSidebarPanel, sidebarWidth } = useStore();

  if (!activeSidebarPanel) return null;

  const PANELS: Record<string, React.ReactNode> = {
    explorer:   <ExplorerPanel />,
    models:     <ModelsPanel />,
    devices:    <DevicesPanel />,
    profiler:   <ProfilerPanel />,
    deploy:     <DeployPanel />,
    training:   <TrainingPanel />,
    datasets:   <DatasetsPanel />,
    toolchains: <ToolchainsPanel />,
    git:        <GitPanel />,
    settings:   <SettingsPanel />,
  };

  return (
    <div
      className="flex flex-col h-full bg-bg-surface border-r border-border flex-shrink-0"
      style={{ width: sidebarWidth, minWidth: 220, maxWidth: 480 }}
    >
      {PANELS[activeSidebarPanel] || null}
    </div>
  );
}

// ─── Placeholder panels ───────────────────────────────────────────────────────

function PlaceholderPanel({ title, description, icon }: { title: string; description: string; icon?: string }) {
  return (
    <div className="flex flex-col h-full">
      <div className="px-3 py-2 border-b border-border">
        <span className="ne-label">{title}</span>
      </div>
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-2">
        {icon && <span className="text-2xl">{icon}</span>}
        <p className="text-xs text-text-muted">{description}</p>
      </div>
    </div>
  );
}

const DeployPanel = () => (
  <PlaceholderPanel
    title="Deploy"
    icon="🚀"
    description="One-click deployment pipeline. Build, flash, upload model, and verify — all in sequence."
  />
);

const DatasetsPanel = () => (
  <PlaceholderPanel
    title="Datasets"
    icon="🗄️"
    description="Browse and manage training datasets. Import images, labels, and annotation files."
  />
);

const SettingsPanel = () => (
  <PlaceholderPanel
    title="Settings"
    icon="⚙️"
    description="Editor preferences, theme, keyboard shortcuts, and workspace configuration."
  />
);
