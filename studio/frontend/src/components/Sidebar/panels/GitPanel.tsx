import { useState } from 'react';
import { GitBranch, GitCommit, Plus, Minus, RefreshCw, Upload } from 'lucide-react';
import { clsx } from 'clsx';
import { useStore } from '../../../store/useStore';

interface ChangedFile {
  path: string;
  status: 'M' | 'A' | 'D' | '?';
  staged: boolean;
}

const STATUS_COLORS: Record<string, string> = {
  M: 'text-warning',
  A: 'text-success',
  D: 'text-error',
  '?': 'text-text-muted',
};

const STATUS_LABELS: Record<string, string> = {
  M: 'Modified',
  A: 'Added',
  D: 'Deleted',
  '?': 'Untracked',
};

export function GitPanel() {
  const { activeProject, addToast } = useStore();
  const [commitMsg, setCommitMsg] = useState('');
  const [branch] = useState('main');

  // Mock changed files derived from project
  const [files] = useState<ChangedFile[]>([
    { path: 'src/main.cpp', status: 'M', staged: false },
    { path: 'neuraledge.json', status: 'M', staged: true },
    { path: 'models/yolo_nano_compiled.ne', status: 'A', staged: false },
  ]);

  const [staged, setStaged] = useState<Set<string>>(new Set(['neuraledge.json']));

  const toggleStage = (path: string) => {
    setStaged(prev => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleCommit = () => {
    if (!commitMsg.trim()) return addToast('Enter a commit message', 'warning');
    if (staged.size === 0) return addToast('Stage at least one file', 'warning');
    addToast(`Committed: "${commitMsg}"`, 'success');
    setCommitMsg('');
  };

  const stagedFiles = files.filter(f => staged.has(f.path));
  const unstagedFiles = files.filter(f => !staged.has(f.path));

  if (!activeProject) {
    return (
      <div className="flex flex-col h-full">
        <div className="px-3 py-2 border-b border-border">
          <span className="ne-label">Git</span>
        </div>
        <div className="flex-1 flex items-center justify-center">
          <p className="text-xs text-text-muted">Open a project to use Git</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 py-2 border-b border-border">
        <span className="ne-label">Git</span>
        <div className="flex items-center gap-1.5 text-xs text-text-muted">
          <GitBranch size={11} />
          <span>{branch}</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* Staged */}
        {stagedFiles.length > 0 && (
          <div>
            <p className="text-xs text-text-muted mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-success inline-block" />
              Staged ({stagedFiles.length})
            </p>
            <div className="space-y-0.5">
              {stagedFiles.map(f => (
                <div
                  key={f.path}
                  className="flex items-center gap-2 py-1 px-2 rounded hover:bg-bg-raised group cursor-pointer"
                  onClick={() => toggleStage(f.path)}
                >
                  <span className={clsx('text-xs font-mono font-bold w-3 flex-shrink-0', STATUS_COLORS[f.status])}>
                    {f.status}
                  </span>
                  <span className="text-xs text-text-secondary truncate flex-1">{f.path}</span>
                  <button className="opacity-0 group-hover:opacity-100 transition-opacity">
                    <Minus size={10} className="text-text-muted hover:text-error" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Unstaged */}
        {unstagedFiles.length > 0 && (
          <div>
            <p className="text-xs text-text-muted mb-1.5 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-warning inline-block" />
              Changes ({unstagedFiles.length})
            </p>
            <div className="space-y-0.5">
              {unstagedFiles.map(f => (
                <div
                  key={f.path}
                  className="flex items-center gap-2 py-1 px-2 rounded hover:bg-bg-raised group cursor-pointer"
                  onClick={() => toggleStage(f.path)}
                >
                  <span className={clsx('text-xs font-mono font-bold w-3 flex-shrink-0', STATUS_COLORS[f.status])}>
                    {f.status}
                  </span>
                  <span className="text-xs text-text-secondary truncate flex-1">{f.path}</span>
                  <button className="opacity-0 group-hover:opacity-100 transition-opacity">
                    <Plus size={10} className="text-text-muted hover:text-success" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Commit */}
        <div className="space-y-2">
          <textarea
            value={commitMsg}
            onChange={e => setCommitMsg(e.target.value)}
            placeholder="Commit message..."
            rows={3}
            className="ne-input w-full text-xs py-1.5 resize-none font-mono"
          />
          <div className="flex gap-1.5">
            <button
              onClick={handleCommit}
              disabled={!commitMsg.trim() || staged.size === 0}
              className="ne-btn-primary text-xs flex-1 disabled:opacity-40"
            >
              <GitCommit size={11} />
              Commit ({staged.size})
            </button>
            <button
              className="ne-btn-ghost text-xs px-2.5"
              title="Push"
            >
              <Upload size={11} />
            </button>
            <button
              className="ne-btn-ghost text-xs px-2.5"
              title="Refresh"
            >
              <RefreshCw size={11} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
