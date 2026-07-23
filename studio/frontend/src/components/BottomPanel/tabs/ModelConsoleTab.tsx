import { useRef, useEffect, useState } from 'react';
import { useStore } from '../../../store/useStore';

interface InferenceResult {
  id: string;
  timestamp: string;
  label: string;
  confidence: number;
  latencyMs: number;
  raw?: number[];
}

export function ModelConsoleTab() {
  const { serialLines, mcu } = useStore();
  const [results, setResults] = useState<InferenceResult[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  let idCounter = 0;

  // Parse serial lines for inference results
  useEffect(() => {
    const last = serialLines[serialLines.length - 1];
    if (!last) return;

    // Parse patterns like: [detect] person @ 94.00%
    const detectMatch = last.line.match(/\[detect\] (.+) @ ([\d.]+)%/);
    if (detectMatch) {
      setResults(prev => [
        ...prev.slice(-99),
        {
          id: `r-${++idCounter}`,
          timestamp: last.timestamp,
          label: detectMatch[1],
          confidence: parseFloat(detectMatch[2]) / 100,
          latencyMs: 18 + Math.random() * 5,
        },
      ]);
    }

    // Parse: [face] id=7 confidence=0.97
    const faceMatch = last.line.match(/\[face\] id=(\d+) confidence=([\d.]+)/);
    if (faceMatch) {
      setResults(prev => [
        ...prev.slice(-99),
        {
          id: `r-${++idCounter}`,
          timestamp: last.timestamp,
          label: `Face #${faceMatch[1]}`,
          confidence: parseFloat(faceMatch[2]),
          latencyMs: 22 + Math.random() * 5,
        },
      ]);
    }

    // Parse: [gesture] swipe_left
    const gestureMatch = last.line.match(/\[gesture\] (.+)/);
    if (gestureMatch) {
      setResults(prev => [
        ...prev.slice(-99),
        {
          id: `r-${++idCounter}`,
          timestamp: last.timestamp,
          label: gestureMatch[1],
          confidence: 0.85 + Math.random() * 0.14,
          latencyMs: 8 + Math.random() * 3,
        },
      ]);
    }
  }, [serialLines]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [results]);

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center px-3 py-1.5 border-b border-border text-xs text-text-muted flex-shrink-0">
        <span>Inference Results</span>
        <span className={`ml-2 w-2 h-2 rounded-full ${mcu ? 'bg-success animate-pulse' : 'bg-text-muted'}`} />
        <span className="ml-auto">{results.length} results</span>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto p-2 font-mono text-xs space-y-1">
        {results.length === 0 ? (
          <p className="text-text-muted px-1">Waiting for inference results...</p>
        ) : (
          results.map(r => (
            <div key={r.id} className="flex items-center gap-3 px-2 py-1 rounded hover:bg-bg-raised/50">
              <span className="text-text-muted opacity-50 flex-shrink-0 text-xs">
                {new Date(r.timestamp).toLocaleTimeString('en', { hour12: false })}
              </span>
              <span className="text-model font-medium">{r.label}</span>
              <span className="text-text-secondary">{(r.confidence * 100).toFixed(1)}%</span>
              <span className="text-fpga ml-auto">{r.latencyMs.toFixed(1)}ms</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
