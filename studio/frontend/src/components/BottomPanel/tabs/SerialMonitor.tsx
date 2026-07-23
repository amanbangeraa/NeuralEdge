import { useState, useRef, useEffect } from 'react';
import { Send, Trash2, Pause, Play } from 'lucide-react';
import { clsx } from 'clsx';
import { useStore } from '../../../store/useStore';
import { devicesApi } from '../../../api/client';

export function SerialMonitor() {
  const { serialLines, clearSerial, mcu, addToast } = useStore();
  const [input, setInput] = useState('');
  const [paused, setPaused] = useState(false);
  const [baudRate, setBaudRate] = useState('115200');
  const [lineEnding, setLineEnding] = useState('\\n');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!paused && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [serialLines, paused]);

  const handleSend = async () => {
    if (!input.trim()) return;
    if (!mcu) return addToast('No device connected', 'warning');
    try {
      await devicesApi.sendSerial(input);
      setInput('');
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') handleSend();
  };

  return (
    <div className="flex flex-col h-full">
      {/* Controls */}
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-border bg-bg-surface flex-shrink-0">
        <select
          value={baudRate}
          onChange={e => setBaudRate(e.target.value)}
          className="ne-input py-0.5 text-xs w-24"
        >
          {['9600','19200','38400','57600','115200','230400','921600'].map(b => (
            <option key={b} value={b}>{b}</option>
          ))}
        </select>
        <select
          value={lineEnding}
          onChange={e => setLineEnding(e.target.value)}
          className="ne-input py-0.5 text-xs w-28"
        >
          <option value="">No ending</option>
          <option value="\\n">Newline</option>
          <option value="\\r">CR</option>
          <option value="\\r\\n">CR + LF</option>
        </select>
        <div className="flex items-center gap-1 ml-auto">
          <button
            onClick={() => setPaused(p => !p)}
            className="p-1 rounded text-text-muted hover:text-text-secondary hover:bg-bg-raised"
            title={paused ? 'Resume' : 'Pause'}
          >
            {paused ? <Play size={12} /> : <Pause size={12} />}
          </button>
          <button
            onClick={clearSerial}
            className="p-1 rounded text-text-muted hover:text-text-secondary hover:bg-bg-raised"
            title="Clear"
          >
            <Trash2 size={12} />
          </button>
          <div className={clsx(
            'w-2 h-2 rounded-full ml-1',
            mcu ? 'bg-success animate-pulse' : 'bg-text-muted'
          )} />
        </div>
      </div>

      {/* Output */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-2 font-mono text-xs space-y-px"
      >
        {serialLines.length === 0 ? (
          <p className="text-text-muted px-1">
            {mcu ? 'Waiting for serial data...' : 'Connect a device to start monitoring'}
          </p>
        ) : (
          serialLines.map(line => (
            <div
              key={line.id}
              className={clsx(
                'flex items-start gap-2 px-1 py-px rounded-sm hover:bg-bg-raised/50',
                line.isError ? 'text-error' :
                line.isWarning ? 'text-warning' :
                line.isNESDK ? 'text-info' :
                'text-text-secondary'
              )}
            >
              <span className="text-text-muted flex-shrink-0 text-xs opacity-50">
                {new Date(line.timestamp).toLocaleTimeString('en', { hour12: false })}
              </span>
              <span className="break-all">{line.line}</span>
            </div>
          ))
        )}
      </div>

      {/* Input */}
      <div className="flex items-center gap-2 px-3 py-1.5 border-t border-border flex-shrink-0">
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={mcu ? 'Send to device...' : 'No device connected'}
          disabled={!mcu}
          className="ne-input flex-1 text-xs py-1 font-mono"
        />
        <button
          onClick={handleSend}
          disabled={!mcu || !input.trim()}
          className="ne-btn-primary py-1 px-2 text-xs disabled:opacity-40"
        >
          <Send size={11} />
        </button>
      </div>
    </div>
  );
}
