import { useState, useRef } from 'react';
import { clsx } from 'clsx';

interface Props {
  content: string;
  children: React.ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
}

export function Tooltip({ content, children, side = 'right', className }: Props) {
  const [visible, setVisible] = useState(false);

  const POSITION: Record<string, string> = {
    top:    'bottom-full left-1/2 -translate-x-1/2 mb-1',
    bottom: 'top-full left-1/2 -translate-x-1/2 mt-1',
    left:   'right-full top-1/2 -translate-y-1/2 mr-1',
    right:  'left-full top-1/2 -translate-y-1/2 ml-1',
  };

  return (
    <div
      className={clsx('relative inline-flex', className)}
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
    >
      {children}
      {visible && (
        <div className={clsx(
          'absolute z-50 pointer-events-none px-2 py-1 rounded bg-bg-raised border border-border',
          'text-xs text-text-primary whitespace-nowrap shadow-lg animate-fade-in',
          POSITION[side]
        )}>
          {content}
        </div>
      )}
    </div>
  );
}
