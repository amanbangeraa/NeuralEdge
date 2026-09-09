import { Brain, FolderOpen, Plus, BookOpen, Clock } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { projectsApi } from '../../api/client';
import { useEffect } from 'react';

const TEMPLATES = [
  { id: 'object_detection',    label: 'Object Detection',    color: 'text-accent',   bg: 'bg-accent/10',   icon: '🎯' },
  { id: 'face_recognition',    label: 'Face Recognition',    color: 'text-model',    bg: 'bg-model/10',    icon: '👤' },
  { id: 'gesture_recognition', label: 'Gesture Recognition', color: 'text-fpga',     bg: 'bg-fpga/10',     icon: '✋' },
  { id: 'keyword_spotting',    label: 'Keyword Spotting',    color: 'text-warning',  bg: 'bg-warning/10',  icon: '🎙️' },
  { id: 'industrial_monitoring', label: 'Industrial',        color: 'text-info',     bg: 'bg-info/10',     icon: '🏭' },
  { id: 'thermal_webui',       label: 'Thermal Web UI',      color: 'text-danger',   bg: 'bg-danger/10',   icon: '🔥' },
  { id: 'blank',               label: 'Blank Project',       color: 'text-text-secondary', bg: 'bg-bg-raised', icon: '📄' },
];

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function WelcomeScreen() {
  const { setShowNewProjectWizard, recentProjects, setRecentProjects, setActiveProject, setFileTree, addToast } = useStore();

  useEffect(() => {
    projectsApi.list()
      .then(setRecentProjects)
      .catch(() => {});
  }, []);

  const openRecent = async (path: string) => {
    try {
      const project = await projectsApi.open(path);
      setActiveProject(project);
      const tree = await projectsApi.getFileTree(project.id);
      setFileTree(tree);
      addToast(`Opened: ${project.name}`, 'success');
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  return (
    <div className="flex items-center justify-center h-full bg-bg-deep overflow-auto">
      <div className="w-full max-w-2xl px-6 py-8">
        {/* Logo */}
        <div className="flex items-center gap-3 mb-8">
          <div className="w-10 h-10 rounded-xl bg-accent flex items-center justify-center">
            <Brain size={22} className="text-white" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-text-primary">NeuralEdge Studio</h1>
            <p className="text-xs text-text-muted">Embedded AI Development Environment</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Start */}
          <div className="space-y-3">
            <h2 className="text-xs font-medium text-text-secondary uppercase tracking-wide">Start</h2>

            <button
              onClick={() => setShowNewProjectWizard(true)}
              className="flex items-center gap-3 w-full p-3 rounded-lg bg-bg-raised border border-border hover:border-accent/50 hover:bg-bg-raised/80 transition-all group"
            >
              <div className="w-8 h-8 rounded bg-accent/20 flex items-center justify-center flex-shrink-0">
                <Plus size={16} className="text-accent" />
              </div>
              <div className="text-left">
                <div className="text-sm text-text-primary group-hover:text-accent transition-colors">New Project</div>
                <div className="text-xs text-text-muted">Create from template</div>
              </div>
            </button>

            <button className="flex items-center gap-3 w-full p-3 rounded-lg bg-bg-raised border border-border hover:border-accent/50 transition-all group">
              <div className="w-8 h-8 rounded bg-bg-surface flex items-center justify-center flex-shrink-0">
                <FolderOpen size={16} className="text-text-secondary" />
              </div>
              <div className="text-left">
                <div className="text-sm text-text-primary">Open Project</div>
                <div className="text-xs text-text-muted">Open existing folder</div>
              </div>
            </button>
          </div>

          {/* Templates */}
          <div className="space-y-3">
            <h2 className="text-xs font-medium text-text-secondary uppercase tracking-wide">Templates</h2>
            <div className="grid grid-cols-2 gap-2">
              {TEMPLATES.map(t => (
                <button
                  key={t.id}
                  onClick={() => setShowNewProjectWizard(true)}
                  className={`flex items-center gap-2 p-2 rounded-lg ${t.bg} border border-transparent hover:border-border transition-all text-left`}
                >
                  <span className="text-base">{t.icon}</span>
                  <span className={`text-xs font-medium ${t.color}`}>{t.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Recent */}
          {recentProjects.length > 0 && (
            <div className="col-span-full space-y-3">
              <h2 className="text-xs font-medium text-text-secondary uppercase tracking-wide">Recent</h2>
              <div className="space-y-1">
                {recentProjects.slice(0, 5).map(p => (
                  <button
                    key={p.id}
                    onClick={() => openRecent(p.path)}
                    className="flex items-center gap-3 w-full p-2.5 rounded-lg hover:bg-bg-raised transition-colors group"
                  >
                    <Clock size={13} className="text-text-muted flex-shrink-0" />
                    <div className="flex-1 text-left min-w-0">
                      <div className="text-sm text-text-secondary group-hover:text-text-primary truncate">{p.name}</div>
                      <div className="text-xs text-text-muted truncate">{p.path}</div>
                    </div>
                    <span className="text-xs text-text-muted flex-shrink-0">{timeAgo(p.lastOpened)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Learn */}
          <div className="col-span-full space-y-2">
            <h2 className="text-xs font-medium text-text-secondary uppercase tracking-wide">Learn</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              {['Getting Started', 'Firmware Guide', 'Model Import', 'Deployment Guide'].map(d => (
                <button key={d} className="flex items-center gap-1.5 p-2 rounded-lg bg-bg-raised hover:bg-border transition-colors">
                  <BookOpen size={11} className="text-text-muted" />
                  <span className="text-xs text-text-secondary">{d}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
