/**
 * WebSocket hook — connects to backend and dispatches events to store
 */

import { useEffect, useRef, useCallback } from 'react';
import { useStore } from '../store/useStore';

const WS_URL = `ws://${window.location.hostname}:3001/ws`;

function newId(): string {
  return Math.random().toString(36).slice(2, 11);
}

export function useWebSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const {
    setMCU,
    setAccelerator,
    addSerialLine,
    setBuildState,
    addBuildLog,
    addDeployLog,
    setProfilerMetrics,
    setProfilerLive,
    updateModel,
    addToast,
  } = useStore();

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      console.log('[WS] Connected');
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string);
        handleMessage(msg);
      } catch {
        // ignore parse errors
      }
    };

    ws.onclose = () => {
      console.log('[WS] Disconnected — reconnecting in 3s');
      reconnectTimer.current = setTimeout(connect, 3000);
    };

    ws.onerror = () => {
      ws.close();
    };
  }, []);

  const handleMessage = useCallback((msg: { type: string; payload: any }) => {
    const { type, payload } = msg;

    switch (type) {
      case 'device:connected':
      case 'device:status':
        if (payload.mcu) setMCU(payload.mcu);
        if (payload.accelerator) setAccelerator(payload.accelerator);
        if (type === 'device:connected') {
          addToast(`Device connected: ${payload.mcu?.displayName}`, 'success');
          setProfilerLive(true);
        }
        break;

      case 'device:disconnected':
        setMCU(null);
        setAccelerator(null);
        setProfilerLive(false);
        addToast('Device disconnected', 'warning');
        break;

      case 'serial:data':
        addSerialLine({
          id: newId(),
          line: payload.line,
          timestamp: payload.timestamp || new Date().toISOString(),
          isNESDK: payload.isNESDK || false,
          isWarning: payload.isWarning || false,
          isError: payload.isError || false,
        });
        break;

      case 'serial:error':
        addSerialLine({
          id: newId(),
          line: `[ERROR] ${payload.error}`,
          timestamp: new Date().toISOString(),
          isNESDK: false,
          isWarning: false,
          isError: true,
        });
        break;

      case 'build:progress':
      case 'build:complete':
      case 'deploy:progress':
      case 'deploy:complete': {
        // Payload can be:
        //   { step, state }  — from build:step events re-emitted as build:progress
        //   a full BuildState object directly
        const statePayload = payload?.state ?? payload;
        if (statePayload && typeof statePayload.status === 'string') {
          setBuildState(statePayload);
        }
        if (type === 'build:complete') addToast('Build complete', 'success');
        if (type === 'deploy:complete') addToast('Deployment complete ✓', 'success');
        break;
      }

      case 'build:step': {
        // Individual step update — extract the parent state
        const s = payload?.state;
        if (s && typeof s.status === 'string') {
          setBuildState(s);
        }
        // Also log the step entry
        if (payload?.step?.log?.length) {
          const step = payload.step;
          const last = step.log[step.log.length - 1];
          if (last) addBuildLog(`[${step.id}] ${last}`);
        }
        break;
      }

      case 'build:error':
      case 'deploy:error':
        if (payload.state) setBuildState(payload.state);
        addToast(`${type === 'build:error' ? 'Build' : 'Deploy'} failed`, 'error');
        break;

      case 'build:log':
        addBuildLog(`[${payload.stepId}] ${payload.line}`);
        break;

      case 'profiler:metrics':
        setProfilerMetrics(payload);
        break;

      case 'model:compile:progress':
        addBuildLog(`[model] ${payload.message} (${payload.progress}%)`);
        break;

      case 'model:compile:complete':
        updateModel(payload);
        addToast(`Model compiled: ${payload.name}`, 'success');
        break;

      case 'model:compile:error':
        addToast(`Model compile failed: ${payload.error}`, 'error');
        break;

      case 'notification':
        addToast(payload.message, payload.level || 'info');
        break;

      case 'terminal:data':
        // Terminal component subscribes directly via its own listener
        window.dispatchEvent(new CustomEvent('ne:terminal', { detail: payload }));
        break;

      default:
        break;
    }
  }, [setMCU, setAccelerator, addSerialLine, setBuildState, addBuildLog, addDeployLog,
      setProfilerMetrics, setProfilerLive, updateModel, addToast]);

  useEffect(() => {
    connect();
    return () => {
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      wsRef.current?.close();
    };
  }, [connect]);

  const send = useCallback((type: string, payload: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type, ...payload }));
    }
  }, []);

  return { send };
}
