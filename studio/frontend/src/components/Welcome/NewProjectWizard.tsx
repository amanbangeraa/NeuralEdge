import { useState } from 'react';
import { X, ChevronRight, ChevronLeft, Brain, Check } from 'lucide-react';
import { clsx } from 'clsx';
import { useStore } from '../../store/useStore';
import { projectsApi } from '../../api/client';

const STEPS = ['Project', 'Board', 'AI Setup', 'Summary'];

const TEMPLATES = [
  { id: 'object_detection',      label: 'Object Detection',      icon: '🎯', desc: 'YOLO-style detection with bounding boxes' },
  { id: 'face_recognition',      label: 'Face Recognition',      icon: '👤', desc: 'Detect and identify faces' },
  { id: 'gesture_recognition',   label: 'Gesture Recognition',   icon: '✋', desc: 'IMU-based gesture classification' },
  { id: 'keyword_spotting',      label: 'Keyword Spotting',      icon: '🎙️', desc: 'Wake word and command detection' },
  { id: 'industrial_monitoring', label: 'Industrial Monitoring', icon: '🏭', desc: 'Anomaly detection for machinery' },
  { id: 'vision',                label: 'Vision Pipeline',       icon: '👁️', desc: 'Custom vision classification' },
  { id: 'thermal_webui',         label: 'Thermal Detection UI',   icon: '🔥', desc: 'Flask Web UI for thermal image FPGA offload' },
  { id: 'blank',                 label: 'Blank Project',         icon: '📄', desc: 'Start from scratch' },
];

const BOARDS = [
  { id: 'esp32dev',    label: 'ESP32 DevKit V1',   vendor: 'Espressif', features: 'WiFi, BT, SPI, UART' },
  { id: 'esp32s3',     label: 'ESP32-S3',           vendor: 'Espressif', features: 'WiFi, USB, PSRAM' },
  { id: 'esp32cam',    label: 'ESP32-CAM',          vendor: 'AI-Thinker', features: 'WiFi, Camera' },
  { id: 'stm32f4',     label: 'STM32F4 Discovery',  vendor: 'ST', features: 'FPU, SPI, UART' },
  { id: 'stm32h7',     label: 'STM32H7 Nucleo',     vendor: 'ST', features: 'FPU, ETH, SPI' },
];

interface WizardState {
  name: string;
  location: string;
  type: string;
  boardId: string;
  framework: string;
  language: string;
  acceleratorId: string;
  backend: string;
}

export function NewProjectWizard() {
  const { setShowNewProjectWizard, setActiveProject, setFileTree, addToast } = useStore();
  const [step, setStep] = useState(0);
  const [creating, setCreating] = useState(false);

  const [form, setForm] = useState<WizardState>({
    name: '',
    location: '',
    type: 'object_detection',
    boardId: 'esp32dev',
    framework: 'arduino',
    language: 'cpp',
    acceleratorId: 'neuraledge-x1',
    backend: 'fpga_offload',
  });

  const update = (key: keyof WizardState, value: string) =>
    setForm(f => ({ ...f, [key]: value }));

  const canNext = () => {
    if (step === 0) return form.name.trim().length > 0;
    return true;
  };

  const handleCreate = async () => {
    setCreating(true);
    try {
      const project = await projectsApi.create(form);
      setActiveProject(project);
      const tree = await projectsApi.getFileTree(project.id);
      setFileTree(tree);
      setShowNewProjectWizard(false);
      addToast(`Project created: ${project.name}`, 'success');
    } catch (err: any) {
      addToast(err.message, 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-bg-surface border border-border rounded-xl shadow-2xl w-full max-w-lg mx-4 animate-fade-in">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div className="flex items-center gap-2">
            <Brain size={18} className="text-accent" />
            <h2 className="text-md font-semibold text-text-primary">New Project</h2>
          </div>
          <button
            onClick={() => setShowNewProjectWizard(false)}
            className="p-1 rounded text-text-muted hover:text-text-secondary hover:bg-bg-raised"
          >
            <X size={16} />
          </button>
        </div>

        {/* Step indicators */}
        <div className="flex items-center gap-0 px-5 py-3 border-b border-border">
          {STEPS.map((s, i) => (
            <div key={s} className="flex items-center">
              <div className={clsx(
                'flex items-center justify-center w-6 h-6 rounded-full text-xs font-medium',
                i < step ? 'bg-success text-white' :
                i === step ? 'bg-accent text-white' :
                'bg-bg-raised text-text-muted'
              )}>
                {i < step ? <Check size={12} /> : i + 1}
              </div>
              <span className={clsx(
                'text-xs ml-1.5',
                i === step ? 'text-text-primary' : 'text-text-muted'
              )}>
                {s}
              </span>
              {i < STEPS.length - 1 && (
                <div className={clsx('w-8 h-px mx-2', i < step ? 'bg-success' : 'bg-border')} />
              )}
            </div>
          ))}
        </div>

        {/* Step content */}
        <div className="px-5 py-4 min-h-64">
          {step === 0 && (
            <div className="space-y-4">
              <div>
                <label className="ne-label block mb-1.5">Project Name *</label>
                <input
                  autoFocus
                  value={form.name}
                  onChange={e => update('name', e.target.value)}
                  placeholder="my_object_detector"
                  className="ne-input w-full"
                />
              </div>
              <div>
                <label className="ne-label block mb-1.5">Location</label>
                <input
                  value={form.location}
                  onChange={e => update('location', e.target.value)}
                  placeholder="~/NeuralEdgeProjects"
                  className="ne-input w-full"
                />
              </div>
              <div>
                <label className="ne-label block mb-2">Template</label>
                <div className="grid grid-cols-2 gap-2">
                  {TEMPLATES.map(t => (
                    <button
                      key={t.id}
                      onClick={() => update('type', t.id)}
                      className={clsx(
                        'flex items-start gap-2 p-2.5 rounded-lg border text-left transition-all',
                        form.type === t.id
                          ? 'border-accent bg-accent/10'
                          : 'border-border bg-bg-raised hover:border-border/80'
                      )}
                    >
                      <span className="text-lg flex-shrink-0">{t.icon}</span>
                      <div>
                        <div className={clsx('text-xs font-medium', form.type === t.id ? 'text-accent' : 'text-text-secondary')}>
                          {t.label}
                        </div>
                        <div className="text-xs text-text-muted leading-snug">{t.desc}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div>
                <label className="ne-label block mb-2">Board</label>
                <div className="space-y-1.5">
                  {BOARDS.map(b => (
                    <button
                      key={b.id}
                      onClick={() => update('boardId', b.id)}
                      className={clsx(
                        'flex items-center gap-3 w-full p-2.5 rounded-lg border text-left transition-all',
                        form.boardId === b.id
                          ? 'border-accent bg-accent/10'
                          : 'border-border bg-bg-raised hover:border-border/80'
                      )}
                    >
                      <div className={clsx(
                        'w-2.5 h-2.5 rounded-full flex-shrink-0',
                        form.boardId === b.id ? 'bg-accent' : 'bg-text-muted'
                      )} />
                      <div className="flex-1">
                        <span className={clsx('text-sm', form.boardId === b.id ? 'text-accent' : 'text-text-primary')}>{b.label}</span>
                        <span className="text-xs text-text-muted ml-2">{b.vendor}</span>
                      </div>
                      <span className="text-xs text-text-muted">{b.features}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="ne-label block mb-1.5">Framework</label>
                  <select
                    value={form.framework}
                    onChange={e => update('framework', e.target.value)}
                    className="ne-input w-full"
                  >
                    <option value="arduino">Arduino</option>
                    <option value="esp-idf">ESP-IDF</option>
                    <option value="bare-metal">Bare Metal</option>
                  </select>
                </div>
                <div>
                  <label className="ne-label block mb-1.5">Language</label>
                  <select
                    value={form.language}
                    onChange={e => update('language', e.target.value)}
                    className="ne-input w-full"
                  >
                    <option value="cpp">C++</option>
                    <option value="rust">Rust</option>
                    <option value="python">Python</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <label className="ne-label block mb-1.5">AI Accelerator</label>
                <select
                  value={form.acceleratorId}
                  onChange={e => update('acceleratorId', e.target.value)}
                  className="ne-input w-full"
                >
                  <option value="neuraledge-x1">NeuralEdge-X1 (Basys3 FPGA)</option>
                  <option value="none">None (MCU only)</option>
                </select>
              </div>
              <div>
                <label className="ne-label block mb-1.5">Inference Backend</label>
                <select
                  value={form.backend}
                  onChange={e => update('backend', e.target.value)}
                  className="ne-input w-full"
                >
                  <option value="fpga_offload">FPGA Offload (recommended)</option>
                  <option value="tflite_micro">TFLite Micro (MCU fallback)</option>
                  <option value="onnx_runtime">ONNX Runtime</option>
                </select>
              </div>
              <div className="ne-card bg-fpga/5 border-fpga/20">
                <p className="text-xs text-text-secondary">
                  <span className="text-fpga font-medium">FPGA Offload</span> sends inference workloads to the
                  NeuralEdge accelerator over SPI, keeping your ESP32 free for sensor and I/O tasks.
                  Your firmware calls <code className="text-accent">nn.run()</code> — the SDK handles everything else.
                </p>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <h3 className="text-sm font-medium text-text-primary">Project Summary</h3>
              <div className="ne-card space-y-2 text-sm">
                {[
                  ['Name', form.name],
                  ['Template', TEMPLATES.find(t => t.id === form.type)?.label],
                  ['Board', BOARDS.find(b => b.id === form.boardId)?.label],
                  ['Framework', form.framework],
                  ['Language', form.language.toUpperCase()],
                  ['Accelerator', form.acceleratorId],
                  ['Backend', form.backend],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between">
                    <span className="text-text-muted text-xs">{k}</span>
                    <span className="text-text-primary text-xs">{v}</span>
                  </div>
                ))}
              </div>
              <p className="text-xs text-text-muted">
                A complete project structure will be generated with starter firmware matching your template.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-4 border-t border-border">
          <button
            onClick={() => step > 0 ? setStep(s => s - 1) : setShowNewProjectWizard(false)}
            className="ne-btn-ghost text-sm"
          >
            <ChevronLeft size={14} />
            {step === 0 ? 'Cancel' : 'Back'}
          </button>

          {step < STEPS.length - 1 ? (
            <button
              onClick={() => setStep(s => s + 1)}
              disabled={!canNext()}
              className="ne-btn-primary text-sm disabled:opacity-40"
            >
              Next
              <ChevronRight size={14} />
            </button>
          ) : (
            <button
              onClick={handleCreate}
              disabled={creating}
              className="ne-btn-primary text-sm disabled:opacity-40"
            >
              {creating ? 'Creating...' : 'Create Project'}
              {!creating && <Check size={14} />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
