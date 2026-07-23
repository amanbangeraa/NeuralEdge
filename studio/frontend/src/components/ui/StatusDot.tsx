import { clsx } from 'clsx';

type Status = 'connected' | 'disconnected' | 'warning' | 'error' | 'fpga' | 'building' | 'idle';

const STATUS_CLASSES: Record<Status, string> = {
  connected:    'bg-success',
  disconnected: 'bg-text-muted',
  warning:      'bg-warning',
  error:        'bg-error',
  fpga:         'bg-fpga',
  building:     'bg-accent animate-pulse',
  idle:         'bg-text-muted',
};

interface Props {
  status: Status;
  className?: string;
}

export function StatusDot({ status, className }: Props) {
  return (
    <span
      className={clsx('inline-block w-2 h-2 rounded-full flex-shrink-0', STATUS_CLASSES[status], className)}
    />
  );
}
