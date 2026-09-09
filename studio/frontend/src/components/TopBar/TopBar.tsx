import {
  Cpu, Zap, Brain, CheckCircle, AlertCircle, Loader2,
  Bell, Settings, Play, Square
} from 'lucide-react';
import { clsx } from 'clsx';
import { useStore } from '../../store/useStore';
import { buildApi } from '../../api/client';

export function TopBar() {
  const {
    activeProject, mcu, accelerator, buildState,
    models, addToast,
    setShowNewProjectWizard,
    setActiveSidebarPanel,
  } = useStore();

  const deployedModel = models.find(m => m.deployed);
  const buildStatus   = buildState.status;

  const handleDeploy = async () => {
    if (!activeProject) return addToast('No project open', 'warning');
    try {
      await buildApi.deploy(activeProject.id);
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleAbort = async () => {
    try { await buildApi.abort(); } catch {}
  };

  const BuildStatusPill = () => {
    const configs = {
      idle:     { icon: <CheckCircle size={12} />, label: 'Ready',    cls: 'text-text-secondary' },
      building: { icon: <Loader2 size={12} className="animate-spin" />, label: 'Building', cls: 'text-accent' },
      success:  { icon: <CheckCircle size={12} />, label: 'Success',  cls: 'text-success' },
      error:    { icon: <AlertCircle size={12} />, label: 'Error',    cls: 'text-error' },
    };
    const cfg = configs[buildStatus] ?? configs.idle;
    return (
      <div className={clsx('flex items-center gap-1.5 text-xs font-medium', cfg.cls)}>
        {cfg.icon}
        {cfg.label}
      </div>
    );
  };

  return (
    <header className="flex items-center justify-between h-10 px-3 bg-bg-surface border-b border-border flex-shrink-0 select-none">
      {/* Left: Logo + menu */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5">
          <div className="w-6 h-6 rounded bg-accent flex items-center justify-center">
            <Brain size={14} className="text-white" />
          </div>
          <span className="text-sm font-semibold text-text-primary">NeuralEdge Studio</span>
        </div>

        <nav className="hidden md:flex items-center gap-0">
          {['File','Edit','View','Project','AI','Device','Build','Deploy','Tools','Git','Help'].map(item => (
            <button
              key={item}
              className="px-2 py-1 text-xs text-text-secondary hover:text-text-primary hover:bg-bg-raised rounded transition-colors"
            >
              {item}
            </button>
          ))}
        </nav>
      </div>

      {/* Center: Status trinity */}
      <div className="flex items-center gap-1 absolute left-1/2 -translate-x-1/2">
        {/* Project badge */}
        <button
          className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-bg-raised transition-colors"
          onClick={() => !activeProject && setShowNewProjectWizard(true)}
        >
          <span className="text-xs text-text-secondary">
            {activeProject ? activeProject.name : 'No Project'}
          </span>
        </button>

        <span className="text-text-muted text-xs">·</span>

        {/* Device badge — click opens Devices panel to connect a real device */}
        <button
          className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-bg-raised transition-colors"
          onClick={() => setActiveSidebarPanel('devices')}
          title={mcu ? `${mcu.port}` : 'Open Devices panel to connect'}
        >
          <Cpu size={12} className={mcu ? 'text-success' : 'text-text-muted'} />
          <span className={clsx('text-xs', mcu ? 'text-text-primary' : 'text-text-muted')}>
            {mcu ? mcu.displayName : 'No Device'}
          </span>
          <span className={clsx('w-1.5 h-1.5 rounded-full', mcu ? 'bg-success' : 'bg-text-muted')} />
        </button>

        <span className="text-text-muted text-xs">·</span>

        {/* Model badge */}
        <button
          className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-bg-raised transition-colors"
          onClick={() => setActiveSidebarPanel('models')}
        >
          <Zap size={12} className={deployedModel ? 'text-model' : 'text-text-muted'} />
          <span className={clsx('text-xs', deployedModel ? 'text-text-primary' : 'text-text-muted')}>
            {deployedModel ? deployedModel.name : 'No Model'}
          </span>
        </button>
      </div>

      {/* Right: Build status + actions */}
      <div className="flex items-center gap-2">
        <BuildStatusPill />

        {accelerator && (
          <div className="flex items-center gap-1 px-2 py-0.5 rounded bg-fpga/10 border border-fpga/20">
            <Cpu size={10} className="text-fpga" />
            <span className="text-xs text-fpga">{accelerator.displayName}</span>
            <span className="text-xs text-fpga">{accelerator.dspUsage.toFixed(0)}%</span>
          </div>
        )}

        {buildStatus === 'building' ? (
          <button
            onClick={handleAbort}
            className="flex items-center gap-1 px-2 py-1 rounded text-xs bg-error/20 text-error hover:bg-error/30"
          >
            <Square size={11} />
            Stop
          </button>
        ) : (
          <button
            onClick={handleDeploy}
            disabled={!activeProject}
            className="flex items-center gap-1 px-2 py-1 rounded text-xs bg-accent text-white hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Play size={11} />
            Deploy
          </button>
        )}

        <button className="p-1.5 rounded text-text-muted hover:text-text-secondary hover:bg-bg-raised">
          <Bell size={14} />
        </button>
        <button className="p-1.5 rounded text-text-muted hover:text-text-secondary hover:bg-bg-raised">
          <Settings size={14} />
        </button>
      </div>
    </header>
  );
}
