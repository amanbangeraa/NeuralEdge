import { useState } from 'react';
import { X, ChevronRight, Cpu, Brain, BookOpen, MessageSquare, Send, Zap } from 'lucide-react';
import { clsx } from 'clsx';
import { useStore } from '../../store/useStore';
import { UsageBar } from '../ui/UsageBar';
import { StatusDot } from '../ui/StatusDot';

// ─── AI Assistant ─────────────────────────────────────────────────────────────

interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

let msgId = 0;

const QUICK_REPLIES = [
  'How does nn.run() work?',
  'What is INT8 quantization?',
  'How do I read a camera frame?',
  'Explain FPGA offload',
];

const CANNED_RESPONSES: Record<string, string> = {
  'how does nn.run() work': `\`nn.run(frame)\` sends the camera frame to the NeuralEdge accelerator over SPI. The SDK quantizes the input to INT8, transmits it via the UART/SPI transport layer, the FPGA NPU runs inference, and the result is returned as a \`Result\` struct — all in ~18ms. Your ESP32 code never touches the FPGA registers directly.`,
  'what is int8 quantization': `INT8 quantization converts model weights and activations from 32-bit floats to 8-bit integers. This reduces model size by 4× and inference latency by 2–4×, with minimal accuracy loss. The NeuralEdge compiler handles this automatically when you select INT8 during model compilation.`,
  'how do i read a camera frame': `Use the Camera SDK:\n\`\`\`cpp\nCamera cam;\ncam.begin(QVGA); // 320×240\nFrame f = cam.capture();\n\`\`\`\nFrames are buffered in ESP32 PSRAM and referenced by pointer — no copy until nn.run() is called.`,
  'explain fpga offload': `When you call \`nn.run()\`, the SDK:\n1. Quantizes input tensor (ESP32)\n2. Sends 64-byte command packet over UART\n3. Transfers weights over SPI\n4. Streams activations layer-by-layer\n5. FPGA computes GEMM/DWCONV/Pool\n6. Returns output bytes over UART\n\nYour code sees none of this — just a Result struct.`,
};

function AIAssistant() {
  const [messages, setMessages] = useState<Message[]>([
    { id: `m${++msgId}`, role: 'assistant', text: "Hi! I'm the NeuralEdge assistant. Ask me anything about the SDK, models, or your device." },
  ]);
  const [input, setInput] = useState('');

  const send = (text: string) => {
    if (!text.trim()) return;

    const userMsg: Message = { id: `m${++msgId}`, role: 'user', text };
    setMessages(m => [...m, userMsg]);
    setInput('');

    // Find canned response
    const key = text.toLowerCase().trim();
    const match = Object.keys(CANNED_RESPONSES).find(k => key.includes(k) || k.includes(key.split(' ').slice(0, 3).join(' ')));
    const reply = match
      ? CANNED_RESPONSES[match]
      : `That's a great question about "${text}". In a production build this connects to the NeuralEdge documentation AI. For now, try asking about \`nn.run()\`, quantization, or camera frames.`;

    setTimeout(() => {
      setMessages(m => [...m, { id: `m${++msgId}`, role: 'assistant', text: reply }]);
    }, 400);
  };

  return (
    <div className="flex flex-col h-48 border-t border-border">
      <div className="flex items-center gap-1.5 px-3 py-1.5 border-b border-border flex-shrink-0">
        <MessageSquare size={12} className="text-accent" />
        <span className="text-xs text-text-secondary font-medium">AI Assistant</span>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {messages.slice(-6).map(msg => (
          <div
            key={msg.id}
            className={clsx(
              'text-xs rounded px-2 py-1.5 leading-relaxed whitespace-pre-wrap',
              msg.role === 'assistant'
                ? 'bg-bg-deep text-text-secondary'
                : 'bg-accent/10 text-text-primary ml-3'
            )}
          >
            {msg.text}
          </div>
        ))}
      </div>

      {/* Quick replies */}
      <div className="flex gap-1 px-2 pb-1 overflow-x-auto flex-shrink-0">
        {QUICK_REPLIES.map(q => (
          <button
            key={q}
            onClick={() => send(q)}
            className="flex-shrink-0 px-2 py-0.5 text-xs bg-bg-raised border border-border rounded text-text-muted hover:text-text-secondary hover:border-accent/40 transition-colors"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Input */}
      <div className="flex items-center gap-1.5 px-2 pb-2 flex-shrink-0">
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && send(input)}
          placeholder="Ask anything..."
          className="ne-input flex-1 text-xs py-1"
        />
        <button
          onClick={() => send(input)}
          disabled={!input.trim()}
          className="p-1.5 rounded bg-accent/20 text-accent hover:bg-accent/30 disabled:opacity-40"
        >
          <Send size={11} />
        </button>
      </div>
    </div>
  );
}

// ─── SDK Docs Block ───────────────────────────────────────────────────────────

const SDK_DOCS: Record<string, { title: string; signature: string; desc: string; returns: string; fpga: boolean }> = {
  'nn.begin': {
    title: 'nn.begin()',
    signature: 'void NeuralEdge::begin()',
    desc: 'Initialises the NeuralEdge SDK. Sets up SPI/UART transport, probes the accelerator, and loads any pre-deployed model from flash.',
    returns: 'void',
    fpga: false,
  },
  'nn.run': {
    title: 'nn.run(frame)',
    signature: 'Result NeuralEdge::run(Frame& frame)',
    desc: 'Runs inference on a captured frame. Quantises input, streams to FPGA over SPI, collects output bytes, and returns a structured Result. All FPGA communication is hidden.',
    returns: 'Result { label, confidence, latencyMs, boxes[] }',
    fpga: true,
  },
  'cam.capture': {
    title: 'cam.capture()',
    signature: 'Frame Camera::capture()',
    desc: 'Captures a single frame from the camera sensor and stores it in PSRAM. Returns a lightweight Frame reference.',
    returns: 'Frame { data, width, height, format }',
    fpga: false,
  },
};

function ContextDocs({ activeTab }: { activeTab: EditorTab | undefined }) {
  if (!activeTab) return null;

  // Find SDK calls in content
  const content = activeTab.content || '';
  const matchedDocs = Object.entries(SDK_DOCS).filter(([key]) => content.includes(key));

  if (matchedDocs.length === 0) return null;

  return (
    <div className="border-b border-border">
      <div className="flex items-center gap-1.5 px-3 py-1.5 border-b border-border">
        <BookOpen size={12} className="text-text-muted" />
        <span className="text-xs text-text-secondary font-medium">SDK Reference</span>
      </div>
      <div className="p-3 space-y-3">
        {matchedDocs.slice(0, 2).map(([key, doc]) => (
          <div key={key} className="space-y-1">
            <div className="flex items-center gap-1.5">
              <code className="text-xs text-accent font-mono">{doc.title}</code>
              {doc.fpga && (
                <span className="flex items-center gap-0.5 text-xs text-fpga">
                  <Zap size={9} /> FPGA
                </span>
              )}
            </div>
            <code className="text-xs text-text-muted font-mono block">{doc.signature}</code>
            <p className="text-xs text-text-secondary leading-relaxed">{doc.desc}</p>
            <p className="text-xs text-text-muted">→ {doc.returns}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Device Info Block ────────────────────────────────────────────────────────

function DeviceInfoBlock() {
  const { mcu, accelerator } = useStore();
  if (!mcu && !accelerator) return null;

  return (
    <div className="border-b border-border p-3 space-y-2">
      <div className="flex items-center gap-1.5 mb-2">
        <Cpu size={12} className="text-text-muted" />
        <span className="text-xs text-text-secondary font-medium">Device</span>
      </div>
      {mcu && (
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <StatusDot status="connected" />
            <span className="text-xs text-text-primary">{mcu.displayName}</span>
          </div>
          <UsageBar used={mcu.ramUsed} total={mcu.ramTotal} label="RAM" showBytes />
          <UsageBar used={mcu.flashUsed} total={mcu.flashTotal} label="Flash" showBytes color="model" />
        </div>
      )}
      {accelerator && (
        <div className="space-y-1 pt-1">
          <div className="flex items-center gap-1.5">
            <StatusDot status="fpga" />
            <span className="text-xs text-text-primary">{accelerator.displayName}</span>
          </div>
          <UsageBar used={accelerator.dspUsage} total={100} label="DSP" color="fpga" />
          <UsageBar used={accelerator.bramUsage} total={100} label="BRAM" color="fpga" />
        </div>
      )}
    </div>
  );
}

// ─── Model Info Block ─────────────────────────────────────────────────────────

function ModelInfoBlock() {
  const { models } = useStore();
  const deployed = models.find(m => m.deployed) || models[0];
  if (!deployed) return null;

  return (
    <div className="border-b border-border p-3 space-y-1.5">
      <div className="flex items-center gap-1.5 mb-1">
        <Brain size={12} className="text-text-muted" />
        <span className="text-xs text-text-secondary font-medium">Active Model</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="text-xs text-text-primary">{deployed.name}</span>
        {deployed.deployed && (
          <span className="text-xs text-model bg-model/10 px-1 rounded">deployed</span>
        )}
      </div>
      {deployed.inputTensors[0] && (
        <p className="text-xs text-text-muted">
          In: {deployed.inputTensors[0].shape.join('×')}
        </p>
      )}
      {deployed.estimatedLatencyMs && (
        <p className="text-xs text-text-muted">
          Latency: <span className="text-text-secondary">{deployed.estimatedLatencyMs}ms</span>
          {deployed.estimatedFps && <span> · ~{deployed.estimatedFps} FPS</span>}
        </p>
      )}
      {deployed.estimatedFpgaUtil && (
        <UsageBar used={deployed.estimatedFpgaUtil} total={100} label="FPGA Util" color="fpga" />
      )}
    </div>
  );
}

// ─── Type import for EditorTab ────────────────────────────────────────────────

import { EditorTab } from '../../store/useStore';

// ─── Right Panel Root ─────────────────────────────────────────────────────────

export function RightPanel() {
  const { rightPanelOpen, setRightPanelOpen, rightPanelWidth, editorTabs, activeTabId } = useStore();
  const activeTab = editorTabs.find(t => t.id === activeTabId);

  if (!rightPanelOpen) {
    return (
      <button
        onClick={() => setRightPanelOpen(true)}
        className="w-6 flex items-center justify-center bg-bg-surface border-l border-border text-text-muted hover:text-text-secondary transition-colors"
        title="Open context panel"
      >
        <ChevronRight size={14} />
      </button>
    );
  }

  return (
    <div
      className="flex flex-col bg-bg-surface border-l border-border flex-shrink-0 overflow-hidden"
      style={{ width: rightPanelWidth }}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border flex-shrink-0">
        <span className="text-xs text-text-muted font-medium uppercase tracking-wide">
          {activeTab ? activeTab.name : 'Context'}
        </span>
        <button
          onClick={() => setRightPanelOpen(false)}
          className="p-0.5 rounded text-text-muted hover:text-text-secondary hover:bg-bg-raised"
        >
          <X size={13} />
        </button>
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto">
        <ContextDocs activeTab={activeTab} />
        <DeviceInfoBlock />
        <ModelInfoBlock />
      </div>

      {/* AI Assistant — always visible at bottom */}
      <AIAssistant />
    </div>
  );
}
