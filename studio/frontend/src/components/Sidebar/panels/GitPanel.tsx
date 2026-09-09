import { useState, useEffect, useCallback } from 'react';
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

/** Parse `git status --porcelain` output into ChangedFile entries. */
function parsePorcelain(raw: string): ChangedFile[] {
  return raw
    .split('\n')
    .filter(l => l.trim().length >= 3)
    .map(line => {
      const xy    = line.slice(0, 2);
      const fpath = line.slice(3).trim().replace(/^"(.*)"$/, '$1'); // strip optional quotes
      const indexCode = xy[0];  // staged area
      const wtCode    = xy[1];  // working tree

      // Determine effective status character and staged flag
      const isStaged  = indexCode !== ' ' && indexCode !== '?';
      const rawStatus = isStaged ? indexCode : wtCode;

      let status: ChangedFile['status'] = '?';
      if (rawStatus === 'M') status = 'M';
      else if (rawStatus === 'A') status = 'A';
      else if (rawStatus === 'D') status = 'D';

      return { path: fpath, status, staged: isStaged };
    });
}

export function GitPanel() {
  const { activeProject, addToast } = useStore();
  const [commitMsg, setCommitMsg]   = useState('');
  const [branch, setBranch]         = useState<string>('');
  const [files, setFiles]           = useState<ChangedFile[]>([]);
  const [staged, setStaged]         = useState<Set<string>>(new Set());
  const [loading, setLoading]       = useState(false);
  const [error, setError]           = useState<string | null>(null);

  const projectPath = activeProject?.path ?? null;

  const refresh = useCallback(async () => {
    if (!projectPath) { setFiles([]); setBranch(''); return; }
    setLoading(true);
    setError(null);
    try {
      // Branch
      const branchRes = await fetch(
        `/api/projects/${activeProject!.id}/git/branch`
      );
      if (branchRes.ok) {
        const b = await branchRes.json();
        setBranch(b.branch ?? '');
      }

      // Status
      const statusRes = await fetch(
        `/api/projects/${activeProject!.id}/git/status`
      );
      if (!statusRes.ok) throw new Error(`git status failed: ${statusRes.status}`);
      const s = await statusRes.json();
      const parsed = parsePorcelain(s.porcelain ?? '');
      setFiles(parsed);
      // Keep staged set in sync — only keep entries that still exist
      setStaged(prev => {
        const paths = new Set(parsed.filter(f => f.staged).map(f => f.path));
        const next = new Set<string>();
        for (const p of prev) if (paths.has(p)) next.add(p);
        return next;
      });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [projectPath, activeProject]);

  useEffect(() => { refresh(); }, [refresh]);

  const toggleStage = async (filePath: string, currentlyStaged: boolean) => {
    if (!activeProject) return;
    try {
      await fetch(`/api/projects/${activeProject.id}/git/stage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: filePath, stage: !currentlyStaged }),
      });
      await refresh();
    } catch (e: any) {
      addToast(e.message, 'error');
    }
  };

  const handleCommit = async () => {
    if (!commitMsg.trim()) return addToast('Enter a commit message', 'warning');
    if (files.filter(f => f.staged).length === 0) return addToast('Stage at least one file', 'warning');
    if (!activeProject) return;
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/git/commit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: commitMsg }),
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error ?? 'Commit failed'); }
      addToast(`Committed: "${commitMsg}"`, 'success');
      setCommitMsg('');
      await refresh();
    } catch (e: any) {
      addToast(e.message, 'error');
    }
  };

  const handlePush = async () => {
    if (!activeProject) return;
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/git/push`, { method: 'POST' });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error ?? 'Push failed'); }
      addToast('Pushed to remote', 'success');
    } catch (e: any) {
      addToast(e.message, 'error');
    }
  };

  const stagedFiles   = files.filter(f => f.staged);
  const unstagedFiles = files.filter(f => !f.staged);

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
          {branch && <><GitBranch size={11} /><span>{branch}</span></>}
          <button
            onClick={refresh}
            title="Refresh git status"
            className="p-0.5 rounded hover:text-text-secondary"
          >
            <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {error && (
          <p className="text-xs text-error bg-error/10 rounded px-2 py-1">{error}</p>
        )}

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
                  onClick={() => toggleStage(f.path, true)}
                  title={STATUS_LABELS[f.status]}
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
                  onClick={() => toggleStage(f.path, false)}
                  title={STATUS_LABELS[f.status]}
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

        {!loading && files.length === 0 && !error && (
          <p className="text-xs text-text-muted text-center py-4">No changes</p>
        )}

        {/* Commit */}
        <div className="space-y-2">
          <textarea
            value={commitMsg}
            onChange={e => setCommitMsg(e.target.value)}
            placeholder="Commit message…"
            rows={3}
            className="ne-input w-full text-xs py-1.5 resize-none font-mono"
          />
          <div className="flex gap-1.5">
            <button
              onClick={handleCommit}
              disabled={!commitMsg.trim() || stagedFiles.length === 0}
              className="ne-btn-primary text-xs flex-1 disabled:opacity-40"
            >
              <GitCommit size={11} />
              Commit ({stagedFiles.length})
            </button>
            <button
              onClick={handlePush}
              className="ne-btn-ghost text-xs px-2.5"
              title="Push to remote"
            >
              <Upload size={11} />
            </button>
            <button
              onClick={refresh}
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
