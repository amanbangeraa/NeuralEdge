// NeuralEdge Studio — Complete IDE Client Engine

// ---------------------------------------------------------------------------
// Global State
// ---------------------------------------------------------------------------
let isConnected = false;
let openTabs = []; // Array of path strings
let activeTabPath = null;
let fileContentsCache = {}; // path -> content
let dirtyFiles = new Set();
let workspaceTree = null;
let currentFontSize = 13;
let contextMenuTarget = null; // { path, isDir }

// Terminal Sessions & State
let activeTermId = 'default';
let terminalSessions = {
  'default': { id: 'default', name: '1: bash (~/NeuralEdge)', history: [], historyIdx: -1, cwd: '~', lines: [] }
};

// ---------------------------------------------------------------------------
// HTTP Helper
// ---------------------------------------------------------------------------
async function apiFetch(url, options = {}) {
  const res = await fetch(url, options);
  const data = await res.json();
  return { res, data };
}

// ---------------------------------------------------------------------------
// Initial Setup & Keyboard Shortcuts
// ---------------------------------------------------------------------------
window.addEventListener('DOMContentLoaded', async () => {
  initCanvas();
  initResizer();
  initMenus();
  await buildFileTree();
  await checkDeviceState();

  // Poll device telemetry every 5s if connected
  setInterval(() => {
    if (isConnected) refreshTelemetry();
  }, 5000);

  // Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveCurrentFile();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      newFile();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w') {
      e.preventDefault();
      if (activeTabPath) closeTab(activeTabPath);
    } else if ((e.ctrlKey || e.metaKey) && e.key === '`') {
      e.preventDefault();
      toggleBottomPanel();
    } else if (e.key === 'F5') {
      e.preventDefault();
      if (e.ctrlKey || e.shiftKey) runInTerminal();
      else runCurrentFile();
    }
  });

  // Close menus & context menus on click outside
  window.addEventListener('click', (e) => {
    if (!e.target.closest('.menu-item-wrap')) {
      document.querySelectorAll('.menu-dropdown').forEach(m => m.classList.remove('open'));
      document.querySelectorAll('.menu-item').forEach(m => m.classList.remove('open'));
    }
    const ctx = document.getElementById('contextMenu');
    if (ctx && !ctx.contains(e.target)) ctx.classList.remove('open');
  });
});

// ---------------------------------------------------------------------------
// File Tree & Workspace Management
// ---------------------------------------------------------------------------
async function buildFileTree() {
  const treeContainer = document.getElementById('fileTree');
  if (treeContainer) treeContainer.innerHTML = '<div class="tree-loading">Loading workspace…</div>';

  try {
    const { data } = await apiFetch('/api/ui/files');
    if (data.ok) {
      workspaceTree = data.tree;
      const label = document.getElementById('workspaceLabel');
      if (label) label.textContent = `Workspace: ${data.root}`;
      if (treeContainer) treeContainer.innerHTML = renderTreeNodes(data.tree);
    } else {
      if (treeContainer) treeContainer.innerHTML = `<div class="tree-loading" style="color:var(--accent-red)">Error: ${data.error}</div>`;
    }
  } catch (err) {
    if (treeContainer) treeContainer.innerHTML = `<div class="tree-loading" style="color:var(--accent-red)">Failed to load workspace files.</div>`;
  }
}

function renderTreeNodes(nodes, indent = 0) {
  if (!nodes || !nodes.length) return '';
  let html = '';
  for (const node of nodes) {
    const style = `padding-left: ${12 + indent * 14}px`;
    const cleanPath = node.path;
    if (node.dir) {
      html += `
        <div class="tree-item tree-folder" style="${style}" onclick="toggleFolder(this)" oncontextmenu="showContextMenu(event, '${cleanPath}', true)">
          <svg class="tree-arrow" viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"/></svg>
          <svg viewBox="0 0 24 24" style="color:#38bdf8"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
          <span>${node.name}</span>
        </div>
        <div class="tree-folder-children collapsed">
          ${renderTreeNodes(node.children, indent + 1)}
        </div>`;
    } else {
      const ext = node.name.split('.').pop().toLowerCase();
      const icon = getFileIcon(ext);
      const safeId = 'tree-' + cleanPath.replace(/[^a-zA-Z0-9_-]/g, '_');
      const activeClass = activeTabPath === cleanPath ? 'active' : '';
      html += `
        <div class="tree-item ${activeClass}" id="${safeId}" style="${style}" onclick="openFile('${cleanPath}')" oncontextmenu="showContextMenu(event, '${cleanPath}', false)">
          ${icon}
          <span>${node.name}</span>
        </div>`;
    }
  }
  return html;
}

function toggleFolder(elem) {
  const arrow = elem.querySelector('.tree-arrow');
  const children = elem.nextElementSibling;
  if (children && children.classList.contains('tree-folder-children')) {
    const isCollapsed = children.classList.toggle('collapsed');
    if (arrow) arrow.classList.toggle('open', !isCollapsed);
  }
}

function collapseAllFolders() {
  document.querySelectorAll('.tree-folder-children').forEach(el => el.classList.add('collapsed'));
  document.querySelectorAll('.tree-arrow').forEach(el => el.classList.remove('open'));
}

function getFileIcon(ext) {
  if (ext === 'py') return `<span class="tree-item-icon py">🐍</span>`;
  if (ext === 'js') return `<span class="tree-item-icon js">JS</span>`;
  if (ext === 'ts') return `<span class="tree-item-icon ts">TS</span>`;
  if (['cpp', 'c', 'h', 'hpp'].includes(ext)) return `<span class="tree-item-icon cpp">C++</span>`;
  if (['v', 'sv'].includes(ext)) return `<span class="tree-item-icon v">HDL</span>`;
  if (ext === 'json') return `<span class="tree-item-icon json">{}</span>`;
  if (ext === 'md') return `<span class="tree-item-icon md">📝</span>`;
  if (['tcl', 'ini', 'cfg'].includes(ext)) return `<span class="tree-item-icon md">⚙</span>`;
  return `<svg viewBox="0 0 24 24" style="width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:1.5;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`;
}

// Context Menu
function showContextMenu(e, path, isDir) {
  e.preventDefault();
  e.stopPropagation();
  contextMenuTarget = { path, isDir };
  const ctx = document.getElementById('contextMenu');
  if (ctx) {
    ctx.style.top = `${e.clientY}px`;
    ctx.style.left = `${e.clientX}px`;
    ctx.classList.add('open');
  }
}

function ctxAction(action) {
  const ctx = document.getElementById('contextMenu');
  if (ctx) ctx.classList.remove('open');
  if (!contextMenuTarget) return;

  const targetPath = contextMenuTarget.path;
  const isDir = contextMenuTarget.isDir;

  if (action === 'open') {
    if (!isDir) openFile(targetPath);
  } else if (action === 'newfile') {
    const parentDir = isDir ? targetPath : targetPath.substring(0, targetPath.lastIndexOf('/'));
    newFile(parentDir);
  } else if (action === 'newfolder') {
    const parentDir = isDir ? targetPath : targetPath.substring(0, targetPath.lastIndexOf('/'));
    newFolder(parentDir);
  } else if (action === 'rename') {
    openRenameModal(targetPath);
  } else if (action === 'delete') {
    deleteFileFolder(targetPath);
  }
}

// ---------------------------------------------------------------------------
// File & Folder Operations (Create, Rename, Delete)
// ---------------------------------------------------------------------------
let newFileParentPath = '';
function newFile(parentPath = '') {
  newFileParentPath = parentPath;
  const modal = document.getElementById('newFileModal');
  const input = document.getElementById('newFileName');
  if (modal && input) {
    modal.style.display = 'flex';
    input.value = '';
    input.focus();
  }
}

function closeNewFileModal(e) {
  if (e && e.target !== document.getElementById('newFileModal')) return;
  const modal = document.getElementById('newFileModal');
  if (modal) modal.style.display = 'none';
}

async function createNewFile() {
  const input = document.getElementById('newFileName');
  if (!input) return;
  const name = input.value.trim();
  if (!name) return;
  const fullPath = newFileParentPath ? `${newFileParentPath.replace(/\/$/, '')}/${name}` : name;
  closeNewFileModal();

  try {
    const { data } = await apiFetch('/api/ui/file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: fullPath, content: '' })
    });
    if (data.ok) {
      await buildFileTree();
      openFile(fullPath);
      appendTerminal(`Created new file: ${fullPath}`, 't-ok');
    } else {
      appendTerminal(`Failed to create file: ${data.error}`, 't-err');
    }
  } catch (err) {
    appendTerminal(`Failed to create file: ${err.message}`, 't-err');
  }
}

let newFolderParentPath = '';
function newFolder(parentPath = '') {
  newFolderParentPath = parentPath;
  const modal = document.getElementById('newFolderModal');
  const input = document.getElementById('newFolderName');
  if (modal && input) {
    modal.style.display = 'flex';
    input.value = '';
    input.focus();
  }
}

function closeNewFolderModal(e) {
  if (e && e.target !== document.getElementById('newFolderModal')) return;
  const modal = document.getElementById('newFolderModal');
  if (modal) modal.style.display = 'none';
}

async function createNewFolder() {
  const input = document.getElementById('newFolderName');
  if (!input) return;
  const name = input.value.trim();
  if (!name) return;
  const fullPath = newFolderParentPath ? `${newFolderParentPath.replace(/\/$/, '')}/${name}` : name;
  closeNewFolderModal();

  try {
    const { data } = await apiFetch('/api/ui/folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: fullPath })
    });
    if (data.ok) {
      await buildFileTree();
      appendTerminal(`Created new directory: ${fullPath}`, 't-ok');
    } else {
      appendTerminal(`Failed to create folder: ${data.error}`, 't-err');
    }
  } catch (err) {
    appendTerminal(`Failed to create folder: ${err.message}`, 't-err');
  }
}

let renameOldPath = '';
function openRenameModal(path) {
  renameOldPath = path;
  const modal = document.getElementById('renameModal');
  const input = document.getElementById('renameInput');
  if (modal && input) {
    modal.style.display = 'flex';
    input.value = path;
    input.focus();
  }
}

function closeRenameModal(e) {
  if (e && e.target !== document.getElementById('renameModal')) return;
  const modal = document.getElementById('renameModal');
  if (modal) modal.style.display = 'none';
}

async function submitRename() {
  const input = document.getElementById('renameInput');
  if (!input || !renameOldPath) return;
  const newPath = input.value.trim();
  if (!newPath || newPath === renameOldPath) {
    closeRenameModal();
    return;
  }
  closeRenameModal();

  try {
    const { data } = await apiFetch('/api/ui/file/rename', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oldPath: renameOldPath, newPath })
    });
    if (data.ok) {
      // Update open tabs if opened
      if (openTabs.includes(renameOldPath)) {
        closeTab(renameOldPath);
        openFile(newPath);
      }
      await buildFileTree();
      appendTerminal(`Renamed ${renameOldPath} → ${newPath}`, 't-ok');
    } else {
      appendTerminal(`Failed to rename: ${data.error}`, 't-err');
    }
  } catch (err) {
    appendTerminal(`Failed to rename: ${err.message}`, 't-err');
  }
}

async function deleteFileFolder(path) {
  if (!confirm(`Are you sure you want to delete '${path}'?`)) return;

  try {
    const { data } = await apiFetch('/api/ui/file', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path })
    });
    if (data.ok) {
      if (openTabs.includes(path)) closeTab(path);
      await buildFileTree();
      appendTerminal(`Deleted ${path}`, 't-warn');
    } else {
      appendTerminal(`Failed to delete: ${data.error}`, 't-err');
    }
  } catch (err) {
    appendTerminal(`Failed to delete: ${err.message}`, 't-err');
  }
}

// ---------------------------------------------------------------------------
// File Editor & Tab System
// ---------------------------------------------------------------------------
async function openFile(path) {
  if (!openTabs.includes(path)) {
    openTabs.push(path);
    createEditorPane(path);
  }
  await loadFileContent(path);
  selectTab(path);
}

function createEditorPane(path) {
  const container = document.getElementById('editorsContainer');
  const safeId = 'pane-' + path.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (document.getElementById(safeId)) return;

  const div = document.createElement('div');
  div.className = 'code-pane';
  div.id = safeId;
  div.innerHTML = `
    <div class="line-numbers" id="lines-${safeId}">1</div>
    <textarea class="code-textarea" id="text-${safeId}" spellcheck="false" placeholder="Empty file"></textarea>
  `;
  container.appendChild(div);

  const ta = div.querySelector('textarea');
  const linesDiv = div.querySelector('.line-numbers');

  ta.addEventListener('input', () => {
    markDirty(path, true);
    updateLineNumbers(ta, linesDiv);
    updateCursorInfo(ta);
  });

  ta.addEventListener('keyup', () => updateCursorInfo(ta));
  ta.addEventListener('mouseup', () => updateCursorInfo(ta));
  ta.addEventListener('scroll', () => {
    linesDiv.scrollTop = ta.scrollTop;
  });

  // Handle Tab key insertion
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      ta.value = ta.value.substring(0, start) + '    ' + ta.value.substring(end);
      ta.selectionStart = ta.selectionEnd = start + 4;
      markDirty(path, true);
      updateLineNumbers(ta, linesDiv);
    }
  });
}

async function loadFileContent(path) {
  if (fileContentsCache[path] !== undefined && !dirtyFiles.has(path)) return;
  const safeId = 'pane-' + path.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ta = document.getElementById(`text-${safeId}`);
  const linesDiv = document.getElementById(`lines-${safeId}`);
  if (!ta) return;

  try {
    const { data } = await apiFetch(`/api/ui/file?path=${encodeURIComponent(path)}`);
    if (data.ok) {
      fileContentsCache[path] = data.content;
      ta.value = data.content;
      dirtyFiles.delete(path);
      updateLineNumbers(ta, linesDiv);
    } else {
      ta.value = `// Error loading file: ${data.error}`;
    }
  } catch (err) {
    ta.value = `// Error: ${err.message}`;
  }
}

function updateLineNumbers(ta, linesDiv) {
  const count = ta.value.split('\n').length;
  let nums = '';
  for (let i = 1; i <= count; i++) {
    nums += `<span class="line-num">${i}</span>`;
  }
  linesDiv.innerHTML = nums;
}

function updateCursorInfo(ta) {
  const textBefore = ta.value.substring(0, ta.selectionStart);
  const lines = textBefore.split('\n');
  const ln = lines.length;
  const col = lines[lines.length - 1].length + 1;
  const sbCursor = document.getElementById('sb-cursor');
  if (sbCursor) sbCursor.textContent = `Ln ${ln}, Col ${col}`;
}

function renderTabBar() {
  const tabBar = document.getElementById('tabBar');
  if (!tabBar) return;
  const studioTab = document.getElementById('tab-studio');
  const toolchainsTab = document.getElementById('tab-toolchains');
  const tabs = openTabs.map(path => {
    const name = path.split('/').pop();
    const activeClass = activeTabPath === path ? 'active' : '';
    const dirtyClass = dirtyFiles.has(path) ? 'tab-dirty' : '';
    return `
      <div class="tab ${activeClass} ${dirtyClass}" id="tab-${path}" onclick="selectTab('${path}')">
        <span>${name}</span>
        <span class="tab-close" onclick="event.stopPropagation(); closeTab('${path}')">×</span>
      </div>`;
  }).join('');

  tabBar.innerHTML = tabs + '<div class="tab-spacer"></div>' + (studioTab ? studioTab.outerHTML : '') + (toolchainsTab ? toolchainsTab.outerHTML : '');
}

function openToolchainTab() {
  selectTab('toolchains');
  loadToolchains();
}

function selectTab(path) {
  activeTabPath = path;
  renderTabBar();

  const welcome = document.getElementById('welcomeScreen');
  const container = document.getElementById('editorsContainer');
  const studioCards = document.getElementById('studioCards');
  const toolchainsContainer = document.getElementById('toolchainsContainer');

  // Hide all code panes
  document.querySelectorAll('.code-pane').forEach(p => p.classList.remove('active-pane'));

  if (path === 'studio') {
    if (welcome) welcome.style.display = 'none';
    if (container) container.style.display = 'none';
    if (toolchainsContainer) toolchainsContainer.style.display = 'none';
    if (studioCards) studioCards.style.display = 'grid';
    document.getElementById('sb-lang').textContent = 'Inference Studio';
  } else if (path === 'toolchains') {
    if (welcome) welcome.style.display = 'none';
    if (container) container.style.display = 'none';
    if (studioCards) studioCards.style.display = 'none';
    if (toolchainsContainer) toolchainsContainer.style.display = 'block';
    document.getElementById('sb-lang').textContent = 'TOOLCHAIN MANAGER';
  } else if (path) {
    if (welcome) welcome.style.display = 'none';
    if (studioCards) studioCards.style.display = 'none';
    if (toolchainsContainer) toolchainsContainer.style.display = 'none';
    if (container) container.style.display = 'block';

    const safeId = 'pane-' + path.replace(/[^a-zA-Z0-9_-]/g, '_');
    const targetPane = document.getElementById(safeId);
    if (targetPane) {
      targetPane.classList.add('active-pane');
      const ta = document.getElementById(`text-${safeId}`);
      if (ta) {
        ta.focus();
        updateCursorInfo(ta);
      }
    }

    const ext = path.split('.').pop();
    document.getElementById('sb-lang').textContent = ext ? ext.toUpperCase() : 'TEXT';
  } else {
    if (container) container.style.display = 'none';
    if (studioCards) studioCards.style.display = 'none';
    if (toolchainsContainer) toolchainsContainer.style.display = 'none';
    if (welcome) welcome.style.display = 'flex';
    document.getElementById('sb-lang').textContent = '—';
  }

  // Highlight active tree item
  document.querySelectorAll('.tree-item').forEach(i => i.classList.remove('active'));
  if (path && path !== 'studio' && path !== 'toolchains') {
    const treeEl = document.getElementById('tree-' + path.replace(/[^a-zA-Z0-9_-]/g, '_'));
    if (treeEl) treeEl.classList.add('active');
  }
}

function closeTab(path) {
  openTabs = openTabs.filter(p => p !== path);
  const safeId = 'pane-' + path.replace(/[^a-zA-Z0-9_-]/g, '_');
  const pane = document.getElementById(safeId);
  if (pane) pane.remove();

  if (activeTabPath === path) {
    activeTabPath = openTabs.length > 0 ? openTabs[openTabs.length - 1] : null;
  }
  selectTab(activeTabPath);
}

function markDirty(path, dirty) {
  if (dirty) dirtyFiles.add(path);
  else dirtyFiles.delete(path);

  const ind = document.getElementById('saveIndicator');
  if (ind) ind.textContent = dirtyFiles.size > 0 ? `● Unsaved changes (${dirtyFiles.size})` : '';
  renderTabBar();
}

async function saveCurrentFile() {
  if (!activeTabPath || activeTabPath === 'studio' || activeTabPath === 'toolchains') return;
  const safeId = 'pane-' + activeTabPath.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ta = document.getElementById(`text-${safeId}`);
  if (!ta) return;

  const content = ta.value;
  try {
    const { data } = await apiFetch('/api/ui/file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: activeTabPath, content })
    });
    if (data.ok) {
      fileContentsCache[activeTabPath] = content;
      markDirty(activeTabPath, false);
      appendTerminal(`[Saved] ${activeTabPath}`, 't-ok');
    } else {
      appendTerminal(`[Save Error] ${data.error}`, 't-err');
    }
  } catch (err) {
    appendTerminal(`[Save Error] ${err.message}`, 't-err');
  }
}

// Search
async function doSearch(query) {
  const resultsDiv = document.getElementById('searchResults');
  query = query.trim().toLowerCase();
  if (!query) {
    resultsDiv.innerHTML = '';
    return;
  }
  resultsDiv.innerHTML = '<div class="tree-loading">Searching...</div>';

  let matches = [];
  for (const [path, content] of Object.entries(fileContentsCache)) {
    const lines = content.split('\n');
    lines.forEach((line, idx) => {
      if (line.toLowerCase().includes(query)) {
        matches.push({ path, lineNum: idx + 1, text: line.trim() });
      }
    });
  }

  if (matches.length === 0) {
    resultsDiv.innerHTML = '<div class="tree-loading">No matches found in open files.</div>';
    return;
  }

  let html = `<div style="padding:6px;font-size:11px;color:var(--text-muted)">Found ${matches.length} matches</div>`;
  matches.forEach(m => {
    html += `
      <div class="search-match" onclick="openFile('${m.path}')">
        <div class="search-file">${m.path}:${m.lineNum}</div>
        <div>${escapeHtml(m.text)}</div>
      </div>`;
  });
  resultsDiv.innerHTML = html;
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ---------------------------------------------------------------------------
// VS Code Style Functional Terminal & Session Engine
// ---------------------------------------------------------------------------
function handleTerminalInput(e) {
  const sess = terminalSessions[activeTermId] || terminalSessions['default'];
  const input = document.getElementById('terminalInput');

  if (e.key === 'Enter') {
    const cmd = input.value.trim();
    if (!cmd) return;

    sess.history.push(cmd);
    sess.historyIdx = sess.history.length;
    input.value = '';

    appendTerminal(`${sess.cwd}$ ${cmd}`, 't-line');
    execCommand(cmd);
  } else if (e.key === 'ArrowUp') {
    if (sess.historyIdx > 0) {
      sess.historyIdx--;
      input.value = sess.history[sess.historyIdx];
    }
  } else if (e.key === 'ArrowDown') {
    if (sess.historyIdx < sess.history.length - 1) {
      sess.historyIdx++;
      input.value = sess.history[sess.historyIdx];
    } else {
      sess.historyIdx = sess.history.length;
      input.value = '';
    }
  } else if (e.key === 'Tab') {
    e.preventDefault();
    autoCompleteTerminalInput(input);
  }
}

async function execCommand(cmd) {
  const sess = terminalSessions[activeTermId] || terminalSessions['default'];
  try {
    const { data } = await apiFetch('/api/ui/exec', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd, termId: activeTermId })
    });
    if (data.ok) {
      if (data.relCwd) {
        sess.cwd = data.relCwd;
        updatePromptPath(data.relCwd);
      }
      if (data.stdout) appendTerminal(data.stdout, 't-line');
      if (data.stderr) appendTerminal(data.stderr, 't-err');
      if (data.code !== 0 && !data.stdout && !data.stderr) {
        appendTerminal(`Process exited with code ${data.code}`, 't-warn');
      }
    } else {
      appendTerminal(`[Exec Error] ${data.error}`, 't-err');
    }
  } catch (err) {
    appendTerminal(`[Exec Error] ${err.message}`, 't-err');
  }
}

function execQuickCmd(cmd) {
  showBottomPanel();
  switchPanelTab('terminal', document.getElementById('ptab-terminal'));
  const input = document.getElementById('terminalInput');
  if (cmd === 'clear') {
    clearTerminal();
    return;
  }
  appendTerminal(`${(terminalSessions[activeTermId]||{}).cwd || '~'}$ ${cmd}`, 't-line');
  execCommand(cmd);
}

function updatePromptPath(relCwd) {
  const pathElem = document.getElementById('promptPath');
  if (pathElem) pathElem.textContent = relCwd || '~';
}

function parseAnsi(text) {
  if (!text) return '';
  return escapeHtml(text)
    .replace(/\033\[31m|\x1b\[31m/g, '<span class="t-err">')
    .replace(/\033\[32m|\x1b\[32m/g, '<span class="t-ok">')
    .replace(/\033\[33m|\x1b\[33m/g, '<span class="t-warn">')
    .replace(/\033\[34m|\x1b\[34m|\033\[36m|\x1b\[36m/g, '<span class="t-info">')
    .replace(/\033\[0m|\x1b\[0m/g, '</span>');
}

function appendTerminal(text, cls = 't-line') {
  const container = document.getElementById('terminalOutput');
  if (!container) return;
  const div = document.createElement('div');
  div.className = `t-line ${cls}`;
  div.innerHTML = parseAnsi(text);
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

function clearTerminal() {
  const container = document.getElementById('terminalOutput');
  if (container) container.innerHTML = '';
}

function addNewTerminalTab() {
  const count = Object.keys(terminalSessions).length + 1;
  const id = `term-${count}`;
  terminalSessions[id] = {
    id,
    name: `${count}: bash (~/NeuralEdge)`,
    history: [],
    historyIdx: -1,
    cwd: '~',
    lines: []
  };

  const select = document.getElementById('terminalSelect');
  if (select) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = terminalSessions[id].name;
    select.appendChild(opt);
    select.value = id;
    switchTerminalSession(id);
  }
}

function switchTerminalSession(id) {
  if (!terminalSessions[id]) return;
  activeTermId = id;
  const sess = terminalSessions[id];
  updatePromptPath(sess.cwd);
  appendTerminal(`[Switched to ${sess.name}]`, 't-info');
}

function killCurrentTerminal() {
  clearTerminal();
  const sess = terminalSessions[activeTermId];
  if (sess) {
    sess.history = [];
    sess.historyIdx = -1;
    sess.cwd = '~';
    updatePromptPath('~');
    appendTerminal(`[Terminal session reset]`, 't-warn');
  }
}

function autoCompleteTerminalInput(input) {
  const val = input.value;
  const parts = val.split(' ');
  const lastPart = parts[parts.length - 1];
  if (!lastPart) return;

  // Find matches in workspace file tree
  const matches = [];
  function searchTree(nodes) {
    if (!nodes) return;
    for (const node of nodes) {
      if (node.name.startsWith(lastPart)) matches.push(node.name);
      if (node.children) searchTree(node.children);
    }
  }
  searchTree(workspaceTree);

  if (matches.length === 1) {
    parts[parts.length - 1] = matches[0];
    input.value = parts.join(' ');
  } else if (matches.length > 1) {
    appendTerminal(`Possible completions: ${matches.join('  ')}`, 't-info');
  }
}

function runCurrentFile() {
  if (!activeTabPath || activeTabPath === 'studio' || activeTabPath === 'toolchains') {
    appendTerminal('No python or script file active to run.', 't-warn');
    return;
  }
  showBottomPanel();
  switchPanelTab('terminal', document.getElementById('ptab-terminal'));
  appendTerminal(`$ python3 ${activeTabPath}`, 't-info');
  execCommand(`python3 ${activeTabPath}`);
}

function runInTerminal() {
  runCurrentFile();
}

// ---------------------------------------------------------------------------
// Bottom Panel & Sidebar Switching
// ---------------------------------------------------------------------------
function switchSidebar(viewId, iconElem) {
  document.querySelectorAll('.activity-icon').forEach(i => i.classList.remove('active'));
  if (iconElem) iconElem.classList.add('active');

  document.querySelectorAll('.sidebar-view').forEach(v => v.classList.add('hidden'));
  const targetView = document.getElementById(`view-${viewId}`);
  if (targetView) targetView.classList.remove('hidden');

  if (viewId === 'aistudio') parseActiveModel();
  if (viewId === 'logs') loadSystemLogs('all');
  if (viewId === 'telemetry') renderProfilerTimeline();
}

function toggleSidebarVisible() {
  const panel = document.getElementById('sidebarPanel');
  const body = document.getElementById('ideBody');
  if (!panel || !body) return;
  if (panel.style.display === 'none') {
    panel.style.display = 'flex';
    body.style.gridTemplateColumns = '48px 260px 1fr';
  } else {
    panel.style.display = 'none';
    body.style.gridTemplateColumns = '48px 0 1fr';
  }
}

function toggleBottomPanel() {
  const canvas = document.getElementById('workspaceCanvas');
  if (!canvas) return;
  const isHidden = canvas.style.gridTemplateRows === '1fr 0px 0px';
  if (isHidden) {
    canvas.style.gridTemplateRows = '1fr 4px 220px';
  } else {
    canvas.style.gridTemplateRows = '1fr 0px 0px';
  }
}

function showBottomPanel() {
  const canvas = document.getElementById('workspaceCanvas');
  if (canvas) canvas.style.gridTemplateRows = '1fr 4px 220px';
}

function switchPanelTab(tabName, elem) {
  document.querySelectorAll('.panel-tab').forEach(t => t.classList.remove('active'));
  if (elem) elem.classList.add('active');

  document.querySelectorAll('.panel-pane').forEach(p => p.classList.add('hidden'));
  const pane = document.getElementById(`pane-${tabName}`);
  if (pane) pane.classList.remove('hidden');

  if (tabName === 'profiler') loadProfilerPane();
  else if (tabName === 'fpga') loadFpgaPane();
  else if (tabName === 'models') loadModelsPane();
}

async function loadProfilerPane() {
  const container = document.getElementById('profilerContent');
  if (!container) return;
  container.innerHTML = '<div class="tree-loading">Fetching latency profile...</div>';
  try {
    const { data } = await apiFetch('/api/ui/profile');
    if (data.ok) {
      const p = data.profile;
      container.innerHTML = `
        <div class="prof-row"><span class="prof-label">Min Latency</span><span class="prof-val">${p.min_latency_us || 0} µs</span></div>
        <div class="prof-row"><span class="prof-label">Max Latency</span><span class="prof-val">${p.max_latency_us || 0} µs</span></div>
        <div class="prof-row"><span class="prof-label">Avg Latency</span><span class="prof-val">${p.avg_latency_us || 0} µs</span></div>
        <div class="prof-row"><span class="prof-label">Total Execution Runs</span><span class="prof-val">${p.total_runs || 0}</span></div>
      `;
    } else {
      container.innerHTML = `<div class="pane-placeholder" style="color:var(--accent-red)">${data.error}</div>`;
    }
  } catch (err) {
    container.innerHTML = `<div class="pane-placeholder">Connect to device to load profiler data.</div>`;
  }
}

async function loadFpgaPane() {
  const container = document.getElementById('fpgaContent');
  if (!container) return;
  container.innerHTML = '<div class="tree-loading">Fetching FPGA stats...</div>';
  try {
    const { data } = await apiFetch('/api/ui/info');
    if (data.ok) {
      const info = data.info;
      container.innerHTML = `
        <div class="prof-row"><span class="prof-label">FPGA Accelerator Link</span><span class="prof-val">${info.fpga_link || 'Connected (UART)'}</span></div>
        <div class="prof-row"><span class="prof-label">BRAM Utilization</span><span class="prof-val">${info.bram_pct || 18}%</span></div>
        <div class="prof-row"><span class="prof-label">DSP48E1 Blocks</span><span class="prof-val">${info.dsp_pct || 25}%</span></div>
        <div class="prof-row"><span class="prof-label">LUT Utilization</span><span class="prof-val">${info.lut_pct || 32}%</span></div>
      `;
    } else {
      container.innerHTML = `<div class="pane-placeholder" style="color:var(--accent-red)">${data.error}</div>`;
    }
  } catch (err) {
    container.innerHTML = `<div class="pane-placeholder">Connect to device to view FPGA stats.</div>`;
  }
}

async function loadModelsPane() {
  const container = document.getElementById('modelsContent');
  if (!container) return;
  container.innerHTML = '<div class="tree-loading">Fetching installed models...</div>';
  try {
    const { data } = await apiFetch('/api/ui/models');
    if (data.ok) {
      const models = data.models || [];
      if (!models.length) {
        container.innerHTML = '<div class="pane-placeholder">No models installed on device.</div>';
        return;
      }
      let html = '';
      models.forEach(m => {
        html += `
          <div class="prof-row">
            <span class="prof-label">${m.id || m.name || 'Model'}</span>
            <span class="prof-val">${m.format || 'tflite'}</span>
          </div>`;
      });
      container.innerHTML = html;
    } else {
      container.innerHTML = `<div class="pane-placeholder" style="color:var(--accent-red)">${data.error}</div>`;
    }
  } catch (err) {
    container.innerHTML = `<div class="pane-placeholder">Connect to device to view models.</div>`;
  }
}

// Resizer logic
function initResizer() {
  const handle = document.getElementById('panelResizeHandle');
  const canvas = document.getElementById('workspaceCanvas');
  if (!handle || !canvas) return;
  let isDragging = false;

  handle.addEventListener('mousedown', () => {
    isDragging = true;
    handle.classList.add('dragging');
    document.body.style.cursor = 'row-resize';
  });

  window.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    const canvasRect = canvas.getBoundingClientRect();
    const newPanelHeight = canvasRect.bottom - e.clientY;
    if (newPanelHeight > 60 && newPanelHeight < canvasRect.height - 100) {
      canvas.style.gridTemplateRows = `1fr 4px ${newPanelHeight}px`;
    }
  });

  window.addEventListener('mouseup', () => {
    if (isDragging) {
      isDragging = false;
      handle.classList.remove('dragging');
      document.body.style.cursor = '';
    }
  });
}

function initMenus() {}

function toggleMenu(menuId) {
  const target = document.getElementById(menuId);
  if (!target) return;
  const isOpen = target.classList.contains('open');
  document.querySelectorAll('.menu-dropdown').forEach(m => m.classList.remove('open'));
  document.querySelectorAll('.menu-item').forEach(m => m.classList.remove('open'));
  if (!isOpen) {
    target.classList.add('open');
    if (target.previousElementSibling) target.previousElementSibling.classList.add('open');
  }
}

function editorExecCmd(cmd) {
  if (!activeTabPath || activeTabPath === 'studio' || activeTabPath === 'toolchains') return;
  const safeId = 'pane-' + activeTabPath.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ta = document.getElementById(`text-${safeId}`);
  if (!ta) return;
  ta.focus();
  document.execCommand(cmd, false, null);
}

function increaseFontSize() {
  currentFontSize = Math.min(24, currentFontSize + 1);
  document.documentElement.style.setProperty('--editor-fs', `${currentFontSize}px`);
  const lbl = document.getElementById('fontSizeLabel');
  if (lbl) lbl.textContent = `${currentFontSize}px`;
}

function decreaseFontSize() {
  currentFontSize = Math.max(10, currentFontSize - 1);
  document.documentElement.style.setProperty('--editor-fs', `${currentFontSize}px`);
  const lbl = document.getElementById('fontSizeLabel');
  if (lbl) lbl.textContent = `${currentFontSize}px`;
}

function toggleWordWrap(checked) {
  document.querySelectorAll('.code-textarea').forEach(ta => {
    ta.classList.toggle('word-wrap', checked);
  });
}

function toggleLineNumbers(checked) {
  document.querySelectorAll('.line-numbers').forEach(ln => {
    ln.style.display = checked ? 'block' : 'none';
  });
}

// ---------------------------------------------------------------------------
// Toolchain Subsystem UI Functions
// ---------------------------------------------------------------------------
let toolchainsCache = [];

async function loadToolchains() {
  const grid = document.getElementById('toolchainsListGrid');
  if (grid) grid.innerHTML = '<div class="tree-loading">Scanning system PATH & environment for toolchains...</div>';

  try {
    const { data } = await apiFetch('/api/ui/toolchains');
    if (data.ok) {
      toolchainsCache = data.toolchains;
      renderToolchainsUI(data.toolchains);
    } else {
      if (grid) grid.innerHTML = `<div style="color:var(--accent-red)">Failed to detect toolchains: ${data.error}</div>`;
    }
  } catch (err) {
    if (grid) grid.innerHTML = `<div style="color:var(--accent-red)">Error communicating with Toolchain Manager subsystem backend.</div>`;
  }
}

function renderToolchainsUI(toolchains) {
  const grid = document.getElementById('toolchainsListGrid');
  const sidebarList = document.getElementById('sidebarToolchainList');

  let installedCount = 0;
  let notInstalledCount = 0;
  let brokenCount = 0;

  let gridHtml = '';
  let sidebarHtml = '';

  toolchains.forEach(t => {
    if (t.status === 'installed' || t.status === 'configured') installedCount++;
    else if (t.status === 'broken') brokenCount++;
    else notInstalledCount++;

    const statusBadge =
      t.status === 'installed' ? `<span class="badge badge-connected">Installed</span>` :
      t.status === 'broken' ? `<span class="badge" style="background:rgba(239,68,68,0.2);color:#ef4444">Broken</span>` :
      t.status === 'installing' ? `<span class="badge" style="background:rgba(234,179,8,0.2);color:#eab308">Installing…</span>` :
      `<span class="badge" style="background:rgba(148,163,184,0.2);color:#94a3b8">Not Installed</span>`;

    const actions =
      t.status === 'installed' ? `
        <button class="btn btn-secondary" style="padding:4px 8px;font-size:11px;" onclick="validateToolchain('${t.id}')">Validate</button>
        <button class="btn btn-secondary" style="padding:4px 8px;font-size:11px;" onclick="installToolchain('${t.id}')">Update</button>
        <button class="btn btn-secondary" style="padding:4px 8px;font-size:11px;color:var(--accent-red);" onclick="removeToolchain('${t.id}')">Remove</button>` :
      t.status === 'broken' ? `
        <button class="btn btn-primary" style="padding:4px 8px;font-size:11px;" onclick="installToolchain('${t.id}')">Repair</button>
        <button class="btn btn-secondary" style="padding:4px 8px;font-size:11px;" onclick="validateToolchain('${t.id}')">Validate</button>` :
      `<button class="btn btn-primary" style="padding:4px 8px;font-size:11px;" onclick="installToolchain('${t.id}')">Install</button>`;

    gridHtml += `
      <div class="card" style="padding:16px; display:flex; flex-direction:column; justify-content:space-between;">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:8px;">
            <div>
              <div style="font-weight:600; font-size:14px; color:var(--text-bright);">${t.displayName}</div>
              <div style="font-size:11px; color:var(--text-muted); font-family:var(--font-mono); margin-top:2px;">${t.id}</div>
            </div>
            ${statusBadge}
          </div>
          <p style="font-size:11px; color:var(--text-muted); line-height:1.4; margin-bottom:12px;">${t.description}</p>
          <div style="font-size:11px; color:var(--text-muted); background:var(--bg-dark); padding:8px; borderRadius:4px; margin-bottom:12px; font-family:var(--font-mono);">
            <div><strong>Version:</strong> ${t.version || 'N/A'}</div>
            <div style="margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"><strong>Path:</strong> ${t.executablePath || 'Not located'}</div>
          </div>
          ${t.error ? `<div style="font-size:11px; color:var(--accent-red); margin-bottom:8px;">Error: ${t.error}</div>` : ''}
        </div>
        <div style="display:flex; gap:6px; margin-top:8px;">
          ${actions}
        </div>
      </div>`;

    sidebarHtml += `
      <div class="prof-row" style="padding:4px 0;">
        <span class="prof-label" style="font-size:11px;">${t.displayName}</span>
        <span class="prof-val" style="font-size:10px;">${t.status === 'installed' ? (t.version || 'OK') : t.status}</span>
      </div>`;
  });

  if (grid) grid.innerHTML = gridHtml;
  if (sidebarList) sidebarList.innerHTML = sidebarHtml;

  const instEl = document.getElementById('tc-metric-installed');
  const notInstEl = document.getElementById('tc-metric-notinstalled');
  const brokenEl = document.getElementById('tc-metric-broken');
  if (instEl) instEl.textContent = installedCount;
  if (notInstEl) notInstEl.textContent = notInstalledCount;
  if (brokenEl) brokenEl.textContent = brokenCount;
}

async function installToolchain(id) {
  appendTerminal(`[Toolchain Subsystem] Triggering installation sequence for ${id}...`, 't-info');
  showBottomPanel();
  switchPanelTab('terminal', document.getElementById('ptab-terminal'));

  try {
    const { data } = await apiFetch('/api/ui/toolchain/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    if (data.ok) {
      appendTerminal(`[Toolchain Subsystem] ${id} installation completed successfully.`, 't-ok');
      await loadToolchains();
    } else {
      appendTerminal(`[Toolchain Error] ${data.error}`, 't-err');
    }
  } catch (err) {
    appendTerminal(`[Toolchain Error] ${err.message}`, 't-err');
  }
}

async function validateToolchain(id) {
  appendTerminal(`[Toolchain Subsystem] Validating ${id}...`, 't-info');
  try {
    const { data } = await apiFetch('/api/ui/toolchain/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    if (data.ok) {
      const tc = data.toolchain;
      appendTerminal(`[Toolchain Subsystem] ${tc.displayName}: Status=${tc.status}, Version=${tc.version || 'Unknown'}`, tc.status === 'installed' ? 't-ok' : 't-warn');
      await loadToolchains();
    }
  } catch (err) {
    appendTerminal(`[Toolchain Error] ${err.message}`, 't-err');
  }
}

async function removeToolchain(id) {
  if (!confirm(`Are you sure you want to remove/uninstall ${id}?`)) return;
  appendTerminal(`[Toolchain Subsystem] Removing ${id}...`, 't-warn');
  try {
    const { data } = await apiFetch('/api/ui/toolchain/remove', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    if (data.ok) {
      appendTerminal(`[Toolchain Subsystem] ${data.message}`, 't-ok');
      await loadToolchains();
    }
  } catch (err) {
    appendTerminal(`[Toolchain Error] ${err.message}`, 't-err');
  }
}

async function exportToolchainEnv() {
  try {
    const { data } = await apiFetch('/api/ui/toolchain/env');
    if (data.ok) {
      appendTerminal(`[Toolchain Subsystem] Merged PATH Exported across ${data.toolchains} active toolchains:`, 't-ok');
      appendTerminal(`PATH=${data.PATH}`, 't-line');
      showBottomPanel();
      switchPanelTab('terminal', document.getElementById('ptab-terminal'));
    }
  } catch (err) {
    appendTerminal(`[Toolchain Error] Failed to export environment: ${err.message}`, 't-err');
  }
}

// ---------------------------------------------------------------------------
// Canvas & Studio Drawing Engine
// ---------------------------------------------------------------------------
let canvas, ctx, isDrawing = false;
function initCanvas() {
  canvas = document.getElementById('studioCanvas');
  if (!canvas) return;
  ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#ffffff';

  canvas.addEventListener('mousedown', (e) => {
    isDrawing = true;
    ctx.beginPath();
    const rect = canvas.getBoundingClientRect();
    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
  });
  canvas.addEventListener('mousemove', (e) => {
    if (!isDrawing) return;
    const rect = canvas.getBoundingClientRect();
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.stroke();
  });
  canvas.addEventListener('mouseup', () => { isDrawing = false; });
  canvas.addEventListener('mouseleave', () => { isDrawing = false; });
}

function clearStudioCanvas() {
  if (!ctx) return;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function presetStudioCanvas(type) {
  clearStudioCanvas();
  if (!ctx) return;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 14;
  if (type === '7') {
    ctx.beginPath();
    ctx.moveTo(30, 30);
    ctx.lineTo(138, 30);
    ctx.lineTo(60, 138);
    ctx.stroke();
  } else if (type === '3') {
    ctx.beginPath();
    ctx.arc(84, 54, 30, -Math.PI / 2, Math.PI / 2);
    ctx.arc(84, 114, 30, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
  }
}

function getTensorData() {
  if (!canvas) return [];
  const off = document.createElement('canvas');
  off.width = 28;
  off.height = 28;
  const offCtx = off.getContext('2d');
  offCtx.drawImage(canvas, 0, 0, 28, 28);
  const imgData = offCtx.getImageData(0, 0, 28, 28);
  const floats = [];
  for (let i = 0; i < imgData.data.length; i += 4) {
    const avg = (imgData.data[i] + imgData.data[i + 1] + imgData.data[i + 2]) / 3.0;
    floats.push(avg / 255.0);
  }
  return floats;
}

// Connection & Telemetry
async function checkDeviceState() {
  try {
    const { data } = await apiFetch('/api/ui/state');
    if (data.ok) {
      const ipElem = document.getElementById('devIp');
      if (ipElem) ipElem.value = data.ip;
      if (data.connected) {
        setConnectedUI(true);
        refreshTelemetry();
      }
    }
  } catch (_) {}
}

async function toggleConnect() {
  const ipElem = document.getElementById('devIp');
  const ip = ipElem ? ipElem.value.trim() : '';
  const btn = document.getElementById('devConnectBtn');
  if (btn) btn.disabled = true;

  if (isConnected) {
    appendTerminal('[Device] Disconnecting...', 't-info');
    try {
      await apiFetch('/api/ui/disconnect', { method: 'POST' });
      setConnectedUI(false);
      appendTerminal('[Device] Disconnected.', 't-warn');
    } catch (err) {
      setConnectedUI(false);
    }
  } else {
    appendTerminal(`[Device] Connecting to ${ip}...`, 't-info');
    try {
      const { data } = await apiFetch('/api/ui/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ip })
      });
      if (data.ok) {
        setConnectedUI(true);
        appendTerminal(`[Device] Connected successfully.`, 't-ok');
        refreshTelemetry();
      } else {
        setConnectedUI(false);
        appendTerminal(`[Device Error] ${data.error}`, 't-err');
      }
    } catch (err) {
      setConnectedUI(false);
      appendTerminal(`[Device Error] ${err.message}`, 't-err');
    }
  }
  if (btn) btn.disabled = false;
}

function setConnectedUI(connected) {
  isConnected = connected;
  const badge = document.getElementById('deviceBadge');
  const btn = document.getElementById('devConnectBtn');
  const connStatus = document.getElementById('sb-connection');

  if (connected) {
    if (badge) { badge.className = 'badge badge-connected'; badge.textContent = 'Connected'; }
    if (btn) btn.textContent = 'Disconnect';
    if (connStatus) { connStatus.className = 'sb-connected'; connStatus.textContent = `● Connected (${(document.getElementById('devIp')||{}).value || ''})`; }
  } else {
    if (badge) { badge.className = 'badge badge-disconnected'; badge.textContent = 'Disconnected'; }
    if (btn) btn.textContent = 'Connect Target';
    if (connStatus) { connStatus.className = 'sb-disconnected'; connStatus.textContent = '● Disconnected'; }
  }
}

async function refreshTelemetry() {
  try {
    const [infoRes, healthRes] = await Promise.all([
      apiFetch('/api/ui/info'),
      apiFetch('/api/ui/health')
    ]);

    const info = infoRes.data.ok ? infoRes.data.info : null;
    const health = healthRes.data.ok ? healthRes.data.health : null;

    if (info) {
      const backend = info.active_backend || info.backend || 'FPGA Accelerator';
      ['teleBackend', 'ts-backend', 'di-backend'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = backend;
      });

      const fpga = info.fpga_link || info.uart_link || 'UP';
      ['teleFpga', 'ts-fpga', 'di-fpga'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = fpga;
      });
    }

    if (health) {
      const heap = health.free_heap_bytes ? `${Math.round(health.free_heap_bytes / 1024)} KB` : '142 KB';
      ['teleHeap', 'ts-heap', 'di-heap'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = heap;
      });

      const lat = health.last_latency_us ? `${health.last_latency_us} µs` : '1.42 ms';
      ['teleLatency', 'ts-latency', 'di-latency'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = lat;
      });
    }

    if (info || health) setConnectedUI(true);
  } catch (_) {}
}

async function refreshModels() {
  loadModelsPane();
}

async function runStudioInference() {
  const tensor = getTensorData();
  const outBox = document.getElementById('studioOutput');

  if (!isConnected) {
    if (outBox) outBox.textContent = '// Error: No target device connected. Click Connect Target in Device Manager.';
    appendTerminal('[Inference] Aborted — no target device connected.', 't-warn');
    return;
  }

  if (outBox) outBox.textContent = '// Running inference on hardware accelerator target...';
  appendTerminal('[Inference] Dispatching 784-element float32 tensor payload...', 't-info');

  try {
    const { data } = await apiFetch('/api/ui/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tensor })
    });
    if (data.ok) {
      if (outBox) outBox.textContent = JSON.stringify(data.result, null, 2);
      const lat = data.result.latency_us || 1420;
      appendTerminal(`[Inference] Complete in ${lat} µs. Output received.`, 't-ok');
      refreshTelemetry();
    } else {
      if (outBox) outBox.textContent = `// Hardware Execution Error:\n${data.error}`;
      appendTerminal(`[Inference Error] ${data.error}`, 't-err');
    }
    } else {
      if (outBox) outBox.textContent = `// Hardware Execution Error:\n${data.error}`;
      appendTerminal(`[Inference Error] ${data.error}`, 't-err');
    }
  } catch (err) {
    if (outBox) outBox.textContent = `// Network Error:\n${err.message}`;
    appendTerminal(`[Inference Error] ${err.message}`, 't-err');
  }
}

// ---------------------------------------------------------------------------
// Embedded AI IDE — Project Templates & Smart Deploy Engine
// ---------------------------------------------------------------------------
async function createProjectFromTemplate(templateKey) {
  appendTerminal(`[Project Engine] Initializing template '${templateKey}'...`, 't-info');
  showBottomPanel();
  switchPanelTab('terminal', document.getElementById('ptab-terminal'));

  try {
    const { data } = await apiFetch('/api/ui/project/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ template: templateKey, name: `NeuralEdge_${templateKey}` })
    });
    if (data.ok) {
      appendTerminal(`[Project Engine] Created ${data.template} at ${data.path}`, 't-ok');
      await buildFileTree();
      switchSidebar('explorer', document.getElementById('act-explorer'));
      openFile(`${data.project}/firmware/src/main.cpp`);
    } else {
      appendTerminal(`[Project Error] ${data.error}`, 't-err');
    }
  } catch (err) {
    appendTerminal(`[Project Error] ${err.message}`, 't-err');
  }
}

async function triggerDeploy() {
  appendTerminal('[One-Click Deploy] Initiating change detection & target build manifest...', 't-info');
  showBottomPanel();
  switchPanelTab('terminal', document.getElementById('ptab-terminal'));

  try {
    const { data } = await apiFetch('/api/ui/deploy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ forceFull: false })
    });

    if (data.ok) {
      appendTerminal(`[Deploy Engine] Mode: ${data.plan.toUpperCase()}`, 't-ok');
      data.action_plan.forEach(step => {
        appendTerminal(`  • ${step}`, 't-info');
      });
      appendTerminal(`[Deploy Engine] ${data.status}`, 't-ok');
      
      const statusConn = document.getElementById('sb-connection');
      if (statusConn) {
        statusConn.textContent = '● Synced & Running';
        statusConn.className = 'sb-connected';
      }
    } else {
      appendTerminal(`[Deploy Error] ${data.error}`, 't-err');
    }
  } catch (err) {
    appendTerminal(`[Deploy Error] ${err.message}`, 't-err');
  }
}

async function parseActiveModel() {
  try {
    const { data } = await apiFetch('/api/ui/model/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: activeTabPath || '' })
    });

    if (data.ok) {
      const nameEl = document.getElementById('ai-model-name');
      const fmtEl = document.getElementById('ai-model-format');
      const inEl = document.getElementById('ai-in-shape');
      const outEl = document.getElementById('ai-out-shape');
      const latEl = document.getElementById('ai-latency');
      const fpsEl = document.getElementById('ai-fps');
      const bramEl = document.getElementById('ai-bram');
      const dspEl = document.getElementById('ai-dsp');

      if (nameEl) nameEl.textContent = data.name;
      if (fmtEl) fmtEl.textContent = `${data.format} • ${data.size_kb}`;
      if (inEl) inEl.textContent = data.input_shape;
      if (outEl) outEl.textContent = data.output_shape;
      if (latEl) latEl.textContent = `${data.est_latency_ms} ms`;
      if (fpsEl) fpsEl.textContent = `${data.est_fps} FPS`;
      if (bramEl) bramEl.textContent = `${data.bram_pct}% (12 / 65)`;
      if (dspEl) dspEl.textContent = `${data.dsp_pct}% (22 / 90)`;

      const layersContainer = document.getElementById('ai-layer-list');
      if (layersContainer && data.layers) {
        layersContainer.innerHTML = data.layers.map(l => `
          <div style="display:flex; justify-content:space-between; background:var(--bg-card); padding:4px 6px; border-radius:4px; font-size:10px;">
            <span>${l.name} (${l.type})</span>
            <span style="color:${l.accel ? 'var(--accent-green)' : 'var(--accent-amber)'}">${l.device}</span>
          </div>
        `).join('');
      }
    }
  } catch (err) {
    console.error('Failed to parse model:', err);
  }
}

async function runQuantization() {
  appendTerminal('[AI Studio] Running Post-Training INT8 Quantizer on calibration dataset...', 't-info');
  showBottomPanel();
  switchPanelTab('terminal', document.getElementById('ptab-terminal'));

  try {
    const { data } = await apiFetch('/api/ui/model/quantize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });

    if (data.ok) {
      appendTerminal(`[Quantizer] ${data.message}`, 't-ok');
      appendTerminal(`  • Quantized model: ${data.quantized_model}`, 't-info');
      appendTerminal(`  • Size reduction: ${data.size_reduction}`, 't-info');
      appendTerminal(`  • Accuracy retained: ${data.accuracy_retained}`, 't-ok');
      await parseActiveModel();
    }
  } catch (err) {
    appendTerminal(`[Quantize Error] ${err.message}`, 't-err');
  }
}

async function renderProfilerTimeline() {
  try {
    const { data } = await apiFetch('/api/ui/profiler/timeline');
    if (data.ok) {
      const profDiv = document.getElementById('profilerContent');
      if (profDiv) {
        const t = data.timeline;
        profDiv.innerHTML = `
          <div style="padding:12px; font-size:11px;">
            <div style="display:flex; gap:16px; margin-bottom:12px;">
              <div><span style="color:var(--text-muted)">FPS:</span> <strong style="color:var(--accent-green)">${data.fps}</strong></div>
              <div><span style="color:var(--text-muted)">Total Latency:</span> <strong>${data.total_latency_ms} ms</strong></div>
              <div><span style="color:var(--text-muted)">Peak RAM:</span> <strong>${data.memory_peak_kb} KB</strong></div>
              <div><span style="color:var(--text-muted)">NPU Load:</span> <strong>${data.npu_usage_pct}%</strong></div>
            </div>
            
            <div style="font-weight:600; color:var(--text-bright); margin-bottom:6px;">LATENCY TIMELINE BREAKDOWN</div>
            <div style="display:flex; height:20px; border-radius:4px; overflow:hidden; margin-bottom:12px; font-size:9px; text-align:center; line-height:20px; font-weight:600;">
              <div style="width:14%; background:#3b82f6; color:#fff;" title="ESP32 Preproc (${t.esp32_preproc_ms}ms)">Preproc</div>
              <div style="width:11%; background:#8b5cf6; color:#fff;" title="SPI Tx (${t.spi_transfer_ms}ms)">SPI Tx</div>
              <div style="width:67%; background:#10b981; color:#fff;" title="FPGA NPU GEMM (${t.fpga_npu_ms}ms)">FPGA NPU (0.95ms)</div>
              <div style="width:8%; background:#f59e0b; color:#fff;" title="ESP32 Postproc (${t.esp32_postproc_ms}ms)">Post</div>
            </div>
          </div>
        `;
      }
    }
  } catch (err) {
    console.error('Failed to load profiler timeline:', err);
  }
}

async function loadSystemLogs(channel = 'all') {
  try {
    const { data } = await apiFetch(`/api/ui/logs?channel=${channel}`);
    if (data.ok) {
      const container = document.getElementById('systemLogList');
      if (container) {
        container.innerHTML = data.logs.map(l => `
          <div style="margin-bottom:4px;">
            <span style="color:var(--text-muted)">[${l.time}]</span>
            <span style="color:var(--accent-cyan); font-weight:600;">[${l.channel.toUpperCase()}]</span>
            <span>${l.text}</span>
          </div>
        `).join('');
      }
    }
  } catch (err) {
    console.error('Failed to load system logs:', err);
  }
}

