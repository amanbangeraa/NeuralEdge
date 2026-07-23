import { useEffect, useState } from 'react';
import { CheckCircle, XCircle, AlertTriangle, RefreshCw, Download, Wrench } from 'lucide-react';
import { clsx } from 'clsx';
import { toolchainsApi } from '../../../api/client';
import { useStore } from '../../../store/useStore';

interface Toolchain {
  id: string;
  displayName: string;
  status: 'installed' | 'not_installed' | 'broken' | 'update_available';
  version: string | null;
}

const STATUS_CONFIG = {
  installed:         { icon: <CheckCircle size={12} />, color: 'text-success',   label: 'Installed' },
  not_installed:     { icon: <XCircle size={12} />,     color: 'text-text-muted', label: 'Not installed' },
  broken:            { icon: <AlertTriangle size={12} />, color: 'text-error',    label: 'Broken' },
  update_available:  { icon: <AlertTriangle size={12} />, color: 'text-warning',  label: 'Update available' },
};

export function ToolchainsPanel() {
  const [toolchains, setToolchains] = useState<Toolchain[]>([]);
  const [loading, setLoading] = useState(false);
  const { addToast } = useStore();

  const load = async () => {
    setLoading(true);
    try {
      const data = await toolchainsApi.list();
      setToolchains(data);
    } catch (err: any) {
      addToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 py-2 border-b border-border">
        <span className="ne-label">Toolchains</span>
        <button
          onClick={load}
          className="p-1 rounded text-text-muted hover:text-text-secondary hover:bg-bg-raised"
          title="Refresh"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
        {toolchains.map(tc => {
          const sc = STATUS_CONFIG[tc.status] || STATUS_CONFIG.not_installed;
          return (
            <div key={tc.id} className="flex items-center gap-2 p-2 rounded-lg bg-bg-raised border border-border group">
              <Wrench size={12} className="text-text-muted flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-xs text-text-primary">{tc.displayName}</p>
                {tc.version && (
                  <p className="text-xs text-text-muted">{tc.version}</p>
                )}
              </div>
              <span className={clsx('flex items-center gap-1 text-xs flex-shrink-0', sc.color)}>
                {sc.icon}
                <span className="hidden group-hover:inline">{sc.label}</span>
              </span>
              {tc.status === 'not_installed' && (
                <button
                  className="p-1 rounded text-text-muted hover:text-accent hover:bg-accent/10 transition-colors"
                  title={`Install ${tc.displayName}`}
                >
                  <Download size={11} />
                </button>
              )}
            </div>
          );
        })}

        {toolchains.length === 0 && !loading && (
          <p className="text-xs text-text-muted text-center py-6">No toolchains detected</p>
        )}
      </div>
    </div>
  );
}
