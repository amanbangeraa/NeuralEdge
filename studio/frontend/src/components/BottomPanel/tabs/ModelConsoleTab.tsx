import { useRef, useEffect, useState } from 'react';
import { useStore, SerialLine } from '../../../store/useStore';

interface InferenceResult {
  id: string;
  timestamp: string;
  label: string;
  confidence: number;
  latencyMs: number;
  raw?: number[];
}

function parseInferenceResult(line: SerialLine, id: string): InferenceResult | null {
  const text = line.line.trim();

  // Firmware/runtime result format:
  // [NE:INFER] ok=1 label=person class=0 confidence=0.94 latency_us=18400
  const neMatch = text.match(/^\[(?:NE:INFER|INF:RESULT|INFER)\]\s+(.+)$/i);
  if (neMatch) {
    const fields: Record<string, string> = {};
    for (const match of neMatch[1].matchAll(/(\w+)=((?:"[^"]+")|[^\s]+)/g)) {
      fields[match[1].toLowerCase()] = match[2].replace(/^"|"$/g, '');
    }

    if (fields.ok === '0' || fields.ok === 'false') return null;

    const latencyUs = parseFloat(fields.latency_us || fields.latencyus || '0');
    const latencyMs = parseFloat(fields.latency_ms || fields.latencyms || '0') || latencyUs / 1000;
    const confidence = parseFloat(fields.confidence || fields.conf || '0');

    return {
      id,
      timestamp: line.timestamp,
      label: fields.label || fields.class || fields.class_id || 'Inference',
      confidence: Number.isFinite(confidence) && confidence > 0 ? confidence : 1,
      latencyMs: Number.isFinite(latencyMs) && latencyMs > 0 ? latencyMs : 0,
    };
  }

  // JSON result copied to serial/logs, e.g. {"ok":true,"label":"7","confidence":0.9,"latency_us":18000}
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const payload = JSON.parse(text);
      if (payload?.ok === true && (payload.label !== undefined || payload.class_id !== undefined)) {
        return {
          id,
          timestamp: line.timestamp,
          label: String(payload.label ?? payload.class_id),
          confidence: Number(payload.confidence ?? 1),
          latencyMs: Number(payload.latency_ms ?? (payload.latency_us ? payload.latency_us / 1000 : 0)),
          raw: Array.isArray(payload.raw_outputs) ? payload.raw_outputs : undefined,
        };
      }
    } catch {
      // Ignore non-JSON serial lines.
    }
  }

  // Demo/application patterns — parse label/confidence from the real log line.
  // Latency is unknown for these legacy formats; report 0 rather than a fake number.
  const detectMatch = text.match(/\[detect\]\s+(.+?)\s+@\s+([\d.]+)%/i);
  if (detectMatch) {
    return {
      id,
      timestamp: line.timestamp,
      label: detectMatch[1],
      confidence: parseFloat(detectMatch[2]) / 100,
      latencyMs: 0,
    };
  }

  const faceMatch = text.match(/\[face\]\s+id=(\d+)\s+confidence=([\d.]+)/i);
  if (faceMatch) {
    return {
      id,
      timestamp: line.timestamp,
      label: `Face #${faceMatch[1]}`,
      confidence: parseFloat(faceMatch[2]),
      latencyMs: 0,
    };
  }

  const gestureMatch = text.match(/\[gesture\]\s+(.+)/i);
  if (gestureMatch) {
    return {
      id,
      timestamp: line.timestamp,
      label: gestureMatch[1],
      confidence: 0,
      latencyMs: 0,
    };
  }

  return null;
}

export function ModelConsoleTab() {
  const { serialLines, mcu } = useStore();
  const [results, setResults] = useState<InferenceResult[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const idCounter = useRef(0);
  const processedSerialIds = useRef(new Set<string>());

  // Parse all newly received serial lines for inference results. Processing only
  // the final line can miss outputs when several websocket messages arrive in a
  // single React render batch.
  useEffect(() => {
    const parsed: InferenceResult[] = [];

    for (const line of serialLines) {
      if (processedSerialIds.current.has(line.id)) continue;
      processedSerialIds.current.add(line.id);

      const result = parseInferenceResult(line, `r-${++idCounter.current}`);
      if (result) parsed.push(result);
    }

    if (parsed.length > 0) {
      setResults(prev => [...prev, ...parsed].slice(-100));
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
          <p className="text-text-muted px-1">Waiting for inference results from [NE:INFER] or application serial output...</p>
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
