import { useState, useCallback } from 'react';
import {
  FolderOpen, Folder, File, ChevronRight, ChevronDown,
  Plus, RefreshCw, FilePlus, FolderPlus
} from 'lucide-react';
import { clsx } from 'clsx';
import { useStore, FileNode } from '../../../store/useStore';
import { projectsApi } from '../../../api/client';

const FILE_COLORS: Record<string, string> = {
  cpp:    'text-blue-400',
  h:      'text-blue-300',
  py:     'text-yellow-400',
  rs:     'text-orange-400',
  json:   'text-green-400',
  md:     'text-text-secondary',
  tflite: 'text-model',
  onnx:   'text-fpga',
  ne:     'text-fpga',
  ini:    'text-text-muted',
  txt:    'text-text-muted',
};

function getFileColor(ext?: string): string {
  return FILE_COLORS[ext || ''] || 'text-text-secondary';
}

interface FileNodeProps {
  node: FileNode;
  depth: number;
  projectId: string;
}

function FileNodeItem({ node, depth, projectId }: FileNodeProps) {
  const [expanded, setExpanded] = useState(depth === 0 || ['src', 'include', 'models'].includes(node.name));
  const { openEditorTab, activeProject, addToast } = useStore();

  const handleClick = async () => {
    if (node.type === 'directory') {
      setExpanded(e => !e);
      return;
    }

    // Open file in editor
    try {
      const data = await projectsApi.readFile(projectId, node.path);
      const langMap: Record<string, string> = {
        cpp: 'cpp', h: 'cpp', c: 'cpp',
        py: 'python', rs: 'rust',
        json: 'json', md: 'markdown',
        ini: 'ini', txt: 'text',
      };
      openEditorTab({
        path: node.path,
        name: node.name,
        language: langMap[node.extension || ''] || 'text',
        content: data.content,
        isDirty: false,
      });
    } catch (err: any) {
      addToast(`Cannot open file: ${err.message}`, 'error');
    }
  };

  const paddingLeft = depth * 12 + 4;

  if (node.type === 'directory') {
    return (
      <div>
        <button
          onClick={handleClick}
          className="flex items-center gap-1.5 w-full py-0.5 hover:bg-bg-raised text-text-secondary hover:text-text-primary transition-colors text-sm"
          style={{ paddingLeft }}
        >
          {expanded ? <ChevronDown size={12} className="flex-shrink-0" /> : <ChevronRight size={12} className="flex-shrink-0" />}
          {expanded
            ? <FolderOpen size={13} className="text-accent/70 flex-shrink-0" />
            : <Folder size={13} className="text-text-muted flex-shrink-0" />
          }
          <span className="truncate">{node.name}</span>
        </button>
        {expanded && node.children && (
          <div>
            {node.children.map(child => (
              <FileNodeItem key={child.path} node={child} depth={depth + 1} projectId={projectId} />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <button
      onClick={handleClick}
      className="flex items-center gap-1.5 w-full py-0.5 hover:bg-bg-raised transition-colors text-sm group"
      style={{ paddingLeft: paddingLeft + 16 }}
    >
      <File size={12} className={clsx('flex-shrink-0', getFileColor(node.extension))} />
      <span className="truncate text-text-secondary group-hover:text-text-primary">{node.name}</span>
    </button>
  );
}

export function ExplorerPanel() {
  const { activeProject, fileTree, setFileTree, addToast, setShowNewProjectWizard } = useStore();

  const refresh = useCallback(async () => {
    if (!activeProject) return;
    try {
      const tree = await projectsApi.getFileTree(activeProject.id);
      setFileTree(tree);
    } catch (err: any) {
      addToast(`Refresh failed: ${err.message}`, 'error');
    }
  }, [activeProject]);

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border">
        <span className="ne-label">Explorer</span>
        <div className="flex items-center gap-1">
          <button onClick={refresh} title="Refresh" className="p-1 rounded text-text-muted hover:text-text-secondary hover:bg-bg-raised">
            <RefreshCw size={12} />
          </button>
          <button title="New File" className="p-1 rounded text-text-muted hover:text-text-secondary hover:bg-bg-raised">
            <FilePlus size={12} />
          </button>
          <button title="New Folder" className="p-1 rounded text-text-muted hover:text-text-secondary hover:bg-bg-raised">
            <FolderPlus size={12} />
          </button>
        </div>
      </div>

      {/* Tree */}
      <div className="flex-1 overflow-y-auto py-1">
        {!activeProject ? (
          <div className="px-4 py-6 text-center">
            <FolderOpen size={28} className="text-text-muted mx-auto mb-2" />
            <p className="text-xs text-text-muted mb-3">No project open</p>
            <button
              onClick={() => setShowNewProjectWizard(true)}
              className="ne-btn-primary text-xs px-3 py-1.5"
            >
              <Plus size={12} />
              New Project
            </button>
          </div>
        ) : fileTree.length === 0 ? (
          <div className="px-4 py-6 text-center">
            <p className="text-xs text-text-muted">Empty project</p>
          </div>
        ) : (
          fileTree.map(node => (
            <FileNodeItem
              key={node.path}
              node={node}
              depth={0}
              projectId={activeProject.id}
            />
          ))
        )}
      </div>
    </div>
  );
}
