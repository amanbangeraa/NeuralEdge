import { Hammer, Zap, Upload, Rocket, Play, Square } from 'lucide-react';
import { clsx } from 'clsx';
import { useStore } from '../../store/useStore';
import type { BuildStep } from '../../store/useStore';
import { buildApi } from '../../api/client';

const STEP_COLORS: Record<string, string> = {
  pending: 'bg-text-muted',
  running: 'bg-accent animate-pulse',
  success: 'bg-success',
  error:   'bg-error',
  skipped: 'bg-border',
};

function PipelineStep({ step }: { step: BuildStep }) {
  return (
    <div className="flex flex-col items-center gap-0.5 min-w-0">
      <div className={clsx('w-2.5 h-2.5 rounded-full flex-shrink-0', STEP_COLORS[step.status])} />
      <span className={clsx(
        'text-xs hidden md:block',
        step.status === 'success' ? 'text-success' :
        step.status === 'error' ? 'text-error' :
        step.status === 'running' ? 'text-accent' :
        'text-text-muted'
      )}>
        {step.label}
      </span>
    </div>
  );
}

function PipelineConnector({ active }: { active: boolean }) {
  return (
    <div className={clsx(
      'h-px w-6 flex-shrink-0 mt-1',
      active ? 'bg-success' : 'bg-border'
    )} />
  );
}

export function BuildToolbar() {
  const { buildState, activeProject, addToast, setBuildState, setActiveBottomTab } = useStore();
  const isBuilding = buildState.status === 'building';

  const handleBuild = async () => {
    if (!activeProject) return addToast('No project open', 'warning');
    setActiveBottomTab('output');
    try {
      await buildApi.build(activeProject.id, 'all');
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleFlash = async () => {
    if (!activeProject) return addToast('No project open', 'warning');
    setActiveBottomTab('deploy-logs');
    try {
      await buildApi.build(activeProject.id, 'firmware');
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleUploadModel = async () => {
    if (!activeProject) return addToast('No project open', 'warning');
    setActiveBottomTab('deploy-logs');
    try {
      await buildApi.build(activeProject.id, 'model');
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleDeploy = async () => {
    if (!activeProject) return addToast('No project open', 'warning');
    setActiveBottomTab('deploy-logs');
    try {
      await buildApi.deploy(activeProject.id);
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleAbort = async () => {
    try {
      await buildApi.abort();
    } catch {}
  };

  return (
    <div className="flex items-center gap-3 h-10 px-3 bg-bg-surface border-t border-border flex-shrink-0">
      {/* Action buttons */}
      <div className="flex items-center gap-1">
        <button
          onClick={handleBuild}
          disabled={isBuilding}
          title="Build (Ctrl+B)"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-bg-raised text-text-secondary hover:text-text-primary hover:bg-border disabled:opacity-40 transition-colors"
        >
          <Hammer size={12} />
          <span className="hidden sm:inline">Build</span>
        </button>

        <button
          onClick={handleFlash}
          disabled={isBuilding}
          title="Flash Firmware"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-bg-raised text-text-secondary hover:text-text-primary hover:bg-border disabled:opacity-40 transition-colors"
        >
          <Zap size={12} />
          <span className="hidden sm:inline">Flash</span>
        </button>

        <button
          onClick={handleUploadModel}
          disabled={isBuilding}
          title="Upload Model"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-bg-raised text-text-secondary hover:text-text-primary hover:bg-border disabled:opacity-40 transition-colors"
        >
          <Upload size={12} />
          <span className="hidden sm:inline">Upload Model</span>
        </button>

        <button
          onClick={handleDeploy}
          disabled={isBuilding}
          title="Deploy All"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-accent/90 text-white hover:bg-accent disabled:opacity-40 transition-colors"
        >
          <Rocket size={12} />
          <span className="hidden sm:inline">Deploy</span>
        </button>

        {isBuilding ? (
          <button
            onClick={handleAbort}
            title="Stop"
            className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-error/20 text-error hover:bg-error/30 transition-colors"
          >
            <Square size={12} />
            <span className="hidden sm:inline">Stop</span>
          </button>
        ) : (
          <button
            disabled
            title="Run"
            className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-bg-raised text-text-muted disabled:opacity-40"
          >
            <Play size={12} />
            <span className="hidden sm:inline">Run</span>
          </button>
        )}
      </div>

      {/* Pipeline steps */}
      {buildState.steps.length > 0 && (
        <div className="flex items-center gap-0 flex-1 overflow-hidden">
          <div className="w-px h-4 bg-border mx-2 flex-shrink-0" />
          <div className="flex items-center gap-0 overflow-hidden">
            {buildState.steps.map((step, i) => (
              <div key={step.id} className="flex items-center">
                <PipelineStep step={step} />
                {i < buildState.steps.length - 1 && (
                  <PipelineConnector active={step.status === 'success'} />
                )}
              </div>
            ))}
          </div>

          {/* Duration */}
          {buildState.totalDurationMs && (
            <span className="text-xs text-text-muted ml-3">
              {(buildState.totalDurationMs / 1000).toFixed(1)}s
            </span>
          )}
        </div>
      )}
    </div>
  );
}
