import { clsx } from 'clsx';

interface Props {
  used: number;
  total: number;
  label?: string;
  color?: 'accent' | 'fpga' | 'model' | 'warning' | 'error';
  showBytes?: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

const COLOR_CLASSES: Record<string, string> = {
  accent:  'bg-accent',
  fpga:    'bg-fpga',
  model:   'bg-model',
  warning: 'bg-warning',
  error:   'bg-error',
};

export function UsageBar({ used, total, label, color = 'accent', showBytes = false }: Props) {
  const pct = total > 0 ? Math.round((used / total) * 100) : 0;
  const warnColor = pct > 85 ? 'error' : pct > 70 ? 'warning' : color;

  return (
    <div className="space-y-0.5">
      {label && (
        <div className="flex justify-between items-center">
          <span className="text-xs text-text-secondary">{label}</span>
          <span className="text-xs text-text-muted">
            {showBytes ? `${formatBytes(used)} / ${formatBytes(total)}` : `${pct}%`}
          </span>
        </div>
      )}
      <div className="h-1.5 bg-bg-deep rounded-full overflow-hidden">
        <div
          className={clsx('h-full rounded-full transition-all duration-500', COLOR_CLASSES[warnColor])}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
