import { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { clsx } from 'clsx';
import { terminalApi } from '../../../api/client';
import { useStore } from '../../../store/useStore';

interface TerminalSession {
  id: string;
  name: string;
  buffer: string;
}

let wsRef: WebSocket | null = null;

export function TerminalTab() {
  const [sessions, setSessions] = useState<TerminalSession[]>([]);
  const [activeSession, setActiveSession] = useState<string | null>(null);
  const { activeProject, addToast } = useStore();
  const outputRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [inputValue, setInputValue] = useState('');
  const [buffers, setBuffers] = useState<Record<string, string>>({});

  useEffect(() => {
    // Listen for terminal data from WebSocket
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail.sessionId && detail.data) {
        setBuffers(prev => ({
          ...prev,
          [detail.sessionId]: (prev[detail.sessionId] || '') + detail.data,
        }));
      }
    };
    window.addEventListener('ne:terminal', handler);
    return () => window.removeEventListener('ne:terminal', handler);
  }, []);

  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [buffers, activeSession]);

  const createSession = async () => {
    try {
      const session = await terminalApi.create(
        `Terminal ${sessions.length + 1}`,
        activeProject?.path
      );
      const newSession: TerminalSession = {
        id: session.id,
        name: session.name,
        buffer: '',
      };
      setSessions(prev => [...prev, newSession]);
      setActiveSession(session.id);
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const killSession = async (id: string) => {
    try {
      await terminalApi.kill(id);
      setSessions(prev => prev.filter(s => s.id !== id));
      setBuffers(prev => { const n = { ...prev }; delete n[id]; return n; });
      if (activeSession === id) {
        const remaining = sessions.filter(s => s.id !== id);
        setActiveSession(remaining[0]?.id || null);
      }
    } catch {}
  };

  const handleInput = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && activeSession) {
      const data = inputValue + '\n';
      setInputValue('');
      try {
        await terminalApi.write(activeSession, data);
      } catch (err: any) {
        addToast(err.message, 'error');
      }
    }
  };

  const currentBuffer = activeSession ? (buffers[activeSession] || '') : '';

  return (
    <div className="flex flex-col h-full bg-bg-deep">
      {/* Session tabs */}
      <div className="flex items-center gap-0 border-b border-border bg-bg-surface flex-shrink-0">
        {sessions.map(session => (
          <div
            key={session.id}
            className={clsx(
              'flex items-center gap-1.5 px-3 py-1.5 cursor-pointer border-r border-border text-xs group',
              activeSession === session.id ? 'bg-bg-deep text-text-primary' : 'text-text-muted hover:text-text-secondary'
            )}
            onClick={() => setActiveSession(session.id)}
          >
            <span>{session.name}</span>
            <button
              onClick={(e) => { e.stopPropagation(); killSession(session.id); }}
              className="opacity-0 group-hover:opacity-100 transition-opacity hover:text-error"
            >
              <X size={10} />
            </button>
          </div>
        ))}
        <button
          onClick={createSession}
          className="px-2 py-1.5 text-text-muted hover:text-text-secondary hover:bg-bg-raised transition-colors"
          title="New Terminal"
        >
          <Plus size={12} />
        </button>
      </div>

      {/* Output */}
      <div
        ref={outputRef}
        className="flex-1 overflow-y-auto p-2 font-mono text-xs text-text-secondary whitespace-pre-wrap break-all"
        onClick={() => inputRef.current?.focus()}
      >
        {sessions.length === 0 ? (
          <div className="text-text-muted text-xs p-2">
            <p>Click <span className="text-accent">+</span> to create a terminal session.</p>
          </div>
        ) : (
          currentBuffer || <span className="text-text-muted">No output yet</span>
        )}
      </div>

      {/* Input line (simple, xterm.js in production) */}
      {activeSession && (
        <div className="flex items-center gap-2 px-3 py-1.5 border-t border-border flex-shrink-0">
          <span className="text-model text-xs font-mono flex-shrink-0">$</span>
          <input
            ref={inputRef}
            value={inputValue}
            onChange={e => setInputValue(e.target.value)}
            onKeyDown={handleInput}
            className="flex-1 bg-transparent text-xs font-mono text-text-primary outline-none"
            placeholder="Type command..."
            autoFocus
          />
        </div>
      )}
    </div>
  );
}
