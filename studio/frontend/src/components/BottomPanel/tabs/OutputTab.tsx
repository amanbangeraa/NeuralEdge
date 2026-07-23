import { useRef, useEffect } from 'react';
import { Trash2 } from 'lucide-react';
import { clsx } from 'clsx';
import { useStore } from '../../../store/useStore';

interface Props {
  type: 'build' | 'problems' | 'runtime' | 'deploy';
}

export function OutputTab({ type }: Props) {
  const { buildLogs, deployLogs, clearBuildLogs } = useStore();
  const scrollRef = useRef<HTMLDivElement>(null);

  const lines = type === 'deploy' ? deployLogs : buildLogs;

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [lines]);

  const getLineClass = (line: string) => {
    if (line.includes('[err]') || line.toLowerCase().includes('error')) return 'text-error';
    if (line.toLowerCase().includes('warn')) return 'text-warning';
    if (line.startsWith('[model]')) return 'text-model';
    if (line.startsWith('[flash]') || line.startsWith('[upload]') || line.startsWith('[verify]')) return 'text-fpga';
    if (line.includes('✓')) return 'text-success';
    if (line.startsWith('$')) return 'text-accent';
    return 'text-text-secondary';
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 py-1 border-b border-border flex-shrink-0">
        <span className="text-xs text-text-muted capitalize">{type} output</span>
        <button
          onClick={clearBuildLogs}
          className="p-1 rounded text-text-muted hover:text-text-secondary hover:bg-bg-raised"
        >
          <Trash2 size={11} />
        </button>
      </div>
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-2 font-mono text-xs space-y-px">
        {lines.length === 0 ? (
          <p className="text-text-muted px-1">No output yet</p>
        ) : (
          lines.map((line, i) => (
            <div key={i} className={clsx('px-1 py-px', getLineClass(line))}>
              {line}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
