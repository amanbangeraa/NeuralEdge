import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Copy, GitBranch, Maximize2, Minus, Palette, Plus, Search, SplitSquareHorizontal, Terminal as TerminalIcon, X } from 'lucide-react';
import { clsx } from 'clsx';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { SearchAddon } from '@xterm/addon-search';
import '@xterm/xterm/css/xterm.css';
import { terminalApi } from '../../../api/client';
import { useStore } from '../../../store/useStore';

interface TerminalSession {
  id: string;
  name: string;
  cwd?: string;
  projectId?: string;
  splitGroup?: string;
}

interface TerminalPaneProps {
  session: TerminalSession;
  active: boolean;
  theme: TerminalThemeName;
  searchQuery: string;
  onFocus: (id: string) => void;
  onClose: (id: string) => void;
  onCopy: (terminal?: Terminal | null) => void;
}

type TerminalThemeName = 'vscode-dark' | 'neuraledge' | 'high-contrast';

type TerminalPalette = NonNullable<ConstructorParameters<typeof Terminal>[0]>['theme'];

const TERMINAL_THEMES: Record<TerminalThemeName, { label: string; terminal: TerminalPalette }> = {
  'vscode-dark': {
    label: 'VS Code Dark',
    terminal: {
      background: '#1E1E1E',
      foreground: '#CCCCCC',
      cursor: '#AEAFAD',
      cursorAccent: '#1E1E1E',
      selectionBackground: '#264F78AA',
      black: '#000000',
      red: '#CD3131',
      green: '#0DBC79',
      yellow: '#E5E510',
      blue: '#2472C8',
      magenta: '#BC3FBC',
      cyan: '#11A8CD',
      white: '#E5E5E5',
      brightBlack: '#666666',
      brightRed: '#F14C4C',
      brightGreen: '#23D18B',
      brightYellow: '#F5F543',
      brightBlue: '#3B8EEA',
      brightMagenta: '#D670D6',
      brightCyan: '#29B8DB',
      brightWhite: '#E5E5E5',
    },
  },
  neuraledge: {
    label: 'NeuralEdge',
    terminal: {
      background: '#0D0F14',
      foreground: '#E4E8F0',
      cursor: '#5E9BFF',
      cursorAccent: '#0D0F14',
      selectionBackground: '#5E9BFF40',
      black: '#0D0F14',
      red: '#F87171',
      green: '#34D399',
      yellow: '#FBBF24',
      blue: '#5E9BFF',
      magenta: '#A78BFA',
      cyan: '#22D3EE',
      white: '#E4E8F0',
      brightBlack: '#4E5566',
      brightRed: '#FCA5A5',
      brightGreen: '#86EFAC',
      brightYellow: '#FDE68A',
      brightBlue: '#93C5FD',
      brightMagenta: '#C4B5FD',
      brightCyan: '#67E8F9',
      brightWhite: '#FFFFFF',
    },
  },
  'high-contrast': {
    label: 'High Contrast',
    terminal: {
      background: '#000000',
      foreground: '#FFFFFF',
      cursor: '#FFFFFF',
      cursorAccent: '#000000',
      selectionBackground: '#FFFFFF40',
      black: '#000000',
      red: '#FF5F5F',
      green: '#5FFF87',
      yellow: '#FFFF5F',
      blue: '#5F87FF',
      magenta: '#FF5FFF',
      cyan: '#5FFFFF',
      white: '#FFFFFF',
      brightBlack: '#808080',
      brightRed: '#FF8787',
      brightGreen: '#87FFAF',
      brightYellow: '#FFFF87',
      brightBlue: '#87AFFF',
      brightMagenta: '#FF87FF',
      brightCyan: '#87FFFF',
      brightWhite: '#FFFFFF',
    },
  },
};

const terminalInstances = new Map<string, Terminal>();
const searchAddons = new Map<string, SearchAddon>();

function TerminalPane({ session, active, theme, searchQuery, onFocus, onClose, onCopy }: TerminalPaneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const { addToast } = useStore();

  const fitAndResize = useCallback(() => {
    const term = terminalRef.current;
    const fit = fitAddonRef.current;
    if (!term || !fit || !hostRef.current) return;

    try {
      fit.fit();
      terminalApi.resize(session.id, term.cols, term.rows).catch(() => undefined);
    } catch {
      // xterm can throw while hidden; retry on next resize/focus.
    }
  }, [session.id]);

  useEffect(() => {
    if (!hostRef.current) return;

    const term = new Terminal({
      allowProposedApi: true,
      allowTransparency: true,
      convertEol: false,
      cursorBlink: true,
      cursorStyle: 'bar',
      disableStdin: false,
      fontFamily: 'Cascadia Code, JetBrains Mono, Fira Code, Consolas, monospace',
      fontSize: 13,
      lineHeight: 1.45,
      letterSpacing: 0,
      macOptionIsMeta: true,
      minimumContrastRatio: 4.5,
      scrollback: 20000,
      tabStopWidth: 4,
      theme: TERMINAL_THEMES[theme].terminal,
    });

    const fitAddon = new FitAddon();
    const searchAddon = new SearchAddon();
    const webLinksAddon = new WebLinksAddon((event: MouseEvent, uri: string) => {
      event.preventDefault();
      window.open(uri, '_blank', 'noopener,noreferrer');
    });

    term.loadAddon(fitAddon);
    term.loadAddon(searchAddon);
    term.loadAddon(webLinksAddon);
    term.open(hostRef.current);

    terminalRef.current = term;
    fitAddonRef.current = fitAddon;
    searchAddonRef.current = searchAddon;
    terminalInstances.set(session.id, term);
    searchAddons.set(session.id, searchAddon);

    const dataDisposable = term.onData((data: string) => {
      terminalApi.write(session.id, data).catch((err: Error) => addToast(err.message, 'error'));
    });

    const binaryDisposable = term.onBinary((data: string) => {
      terminalApi.write(session.id, data).catch((err: Error) => addToast(err.message, 'error'));
    });

    const keyDisposable = term.onKey(({ domEvent }: { domEvent: KeyboardEvent }) => {
      if ((domEvent.ctrlKey || domEvent.metaKey) && domEvent.key.toLowerCase() === 'f') {
        domEvent.preventDefault();
        window.dispatchEvent(new CustomEvent('ne:terminal:open-search'));
      }
    });

    const resizeObserver = new ResizeObserver(() => requestAnimationFrame(fitAndResize));
    resizeObserver.observe(hostRef.current);
    requestAnimationFrame(fitAndResize);

    return () => {
      resizeObserver.disconnect();
      dataDisposable.dispose();
      binaryDisposable.dispose();
      keyDisposable.dispose();
      terminalInstances.delete(session.id);
      searchAddons.delete(session.id);
      term.dispose();
    };
  }, [addToast, fitAndResize, session.id]);

  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.options.theme = TERMINAL_THEMES[theme].terminal;
    }
  }, [theme]);

  useEffect(() => {
    if (!active) return;
    requestAnimationFrame(() => {
      fitAndResize();
      terminalRef.current?.focus();
    });
  }, [active, fitAndResize]);

  useEffect(() => {
    if (!searchQuery) return;
    searchAddonRef.current?.findNext(searchQuery, {
      incremental: true,
      decorations: {
        activeMatchColorOverviewRuler: '#5E9BFF',
        matchBackground: '#5E9BFF55',
        matchOverviewRuler: '#5E9BFF99',
      },
    });
  }, [searchQuery]);

  return (
    <div
      className={clsx('min-w-0 flex-1 overflow-hidden bg-[#1E1E1E]', !active && 'hidden')}
      onMouseDown={() => onFocus(session.id)}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const paths = Array.from(event.dataTransfer.files).map(file => file.name).filter(Boolean);
        const text = paths.length > 0 ? paths.map(path => `"${path}"`).join(' ') : event.dataTransfer.getData('text/plain');
        if (text) terminalRef.current?.paste(text);
      }}
    >
      <div ref={hostRef} className="ne-xterm-host h-full overflow-hidden px-3 py-2" />
      <button className="sr-only" title="Copy selection" onClick={() => onCopy(terminalRef.current)} />
      <button className="sr-only" title="Close terminal" onClick={() => onClose(session.id)} />
    </div>
  );
}

export function TerminalTab() {
  const [sessions, setSessions] = useState<TerminalSession[]>([]);
  const [activeSession, setActiveSession] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [theme, setTheme] = useState<TerminalThemeName>('vscode-dark');
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const { activeProject, addToast } = useStore();

  useEffect(() => {
    terminalApi.getSessions()
      .then((existing: TerminalSession[]) => {
        if (existing.length > 0) {
          setSessions(existing.map((session, index) => ({
            ...session,
            splitGroup: session.splitGroup || session.id,
            name: session.name || `Terminal ${index + 1}`,
            cwd: session.cwd || '.',
          })));
          setActiveSession(existing[0].id);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail.sessionId && typeof detail.data === 'string') {
        terminalInstances.get(detail.sessionId)?.write(detail.data);
      }
    };
    window.addEventListener('ne:terminal', handler);
    return () => window.removeEventListener('ne:terminal', handler);
  }, []);

  useEffect(() => {
    const handler = () => setSearchOpen(true);
    window.addEventListener('ne:terminal:open-search', handler);
    return () => window.removeEventListener('ne:terminal:open-search', handler);
  }, []);

  const activeTerminal = activeSession ? terminalInstances.get(activeSession) : null;
  const activeGroup = useMemo(() => {
    const active = sessions.find(session => session.id === activeSession);
    return active?.splitGroup || active?.id || null;
  }, [activeSession, sessions]);

  const visibleSessions = useMemo(() => {
    if (!activeGroup) return [];
    return sessions.filter(session => (session.splitGroup || session.id) === activeGroup);
  }, [activeGroup, sessions]);

  const createSession = async (splitFrom?: TerminalSession | null) => {
    if (!activeProject) {
      addToast('Open a project first to use the terminal', 'warning');
      return;
    }

    try {
      const session = await terminalApi.create(
        `Terminal ${sessions.length + 1}`,
        activeProject.id
      );
      const splitGroup = splitFrom?.splitGroup || splitFrom?.id || session.id;
      const newSession: TerminalSession = {
        id: session.id,
        name: splitFrom ? `${splitFrom.name} Split` : session.name,
        cwd: session.cwd || '.',
        projectId: session.projectId || activeProject.id,
        splitGroup,
      };
      setSessions(prev => [...prev, newSession]);
      setActiveSession(session.id);
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const killSession = async (id: string) => {
    try {
      await terminalApi.kill(id);
      setSessions(prev => {
        const remaining = prev.filter(session => session.id !== id);
        if (activeSession === id) setActiveSession(remaining[0]?.id || null);
        return remaining;
      });
    } catch (err: any) {
      addToast(err.message || 'Failed to close terminal', 'error');
    }
  };

  const splitActiveSession = () => {
    const active = sessions.find(session => session.id === activeSession);
    createSession(active || null);
  };

  const copySelection = async (terminal?: Terminal | null) => {
    const text = terminal?.getSelection();
    if (!text) return;
    await navigator.clipboard.writeText(text);
    addToast('Copied terminal selection', 'success');
  };

  const pasteClipboard = async () => {
    const text = await navigator.clipboard.readText();
    activeTerminal?.paste(text);
  };

  const findNext = () => {
    if (activeSession && searchQuery) searchAddons.get(activeSession)?.findNext(searchQuery);
  };

  const findPrevious = () => {
    if (activeSession && searchQuery) searchAddons.get(activeSession)?.findPrevious(searchQuery);
  };

  return (
    <div className="flex h-full flex-col bg-[#1E1E1E] text-[#CCCCCC]">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#2D2D30] bg-[#252526] pl-3 pr-2">
        <div className="flex h-full min-w-0 flex-1 items-center overflow-x-auto">
          {sessions.map(session => (
            <button
              key={session.id}
              className={clsx(
                'group flex h-full max-w-[220px] items-center gap-2 border-b px-3 text-[11px] uppercase tracking-[0.08em] transition-colors',
                activeSession === session.id
                  ? 'border-[#007ACC] bg-[#1E1E1E] text-white'
                  : 'border-transparent text-[#969696] hover:bg-[#2A2D2E] hover:text-[#CCCCCC]'
              )}
              onClick={() => setActiveSession(session.id)}
              title={session.cwd || session.name}
            >
              <TerminalIcon size={13} className={activeSession === session.id ? 'text-[#CCCCCC]' : 'text-[#858585]'} />
              <span className="truncate">{session.name}</span>
              <X
                size={12}
                className="opacity-0 transition-opacity hover:text-[#F87171] group-hover:opacity-100"
                onClick={(event) => { event.stopPropagation(); killSession(session.id); }}
              />
            </button>
          ))}
          <button
            onClick={() => createSession()}
            disabled={!activeProject}
            className="ml-1 rounded p-1 text-[#A7A7A7] hover:bg-[#2A2D2E] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            title={activeProject ? 'New terminal' : 'Open a project first'}
          >
            <Plus size={14} />
          </button>
        </div>

        <div className="flex items-center gap-1 text-[#A7A7A7]">
          <span className="hidden max-w-[220px] truncate pr-2 text-[11px] text-[#858585] md:inline">{activeProject?.name || 'No project'}</span>
          <button onClick={splitActiveSession} disabled={!activeSession} className="rounded p-1.5 hover:bg-[#2A2D2E] hover:text-white disabled:opacity-40" title="Split terminal">
            <SplitSquareHorizontal size={14} />
          </button>
          <button onClick={() => setSearchOpen(value => !value)} className="rounded p-1.5 hover:bg-[#2A2D2E] hover:text-white" title="Search terminal">
            <Search size={14} />
          </button>
          <button onClick={() => copySelection(activeTerminal)} className="rounded p-1.5 hover:bg-[#2A2D2E] hover:text-white" title="Copy selection">
            <Copy size={14} />
          </button>
          <button onClick={pasteClipboard} className="rounded px-2 py-1 text-[11px] hover:bg-[#2A2D2E] hover:text-white" title="Paste clipboard">
            Paste
          </button>
          <div className="relative">
            <button onClick={() => setThemeMenuOpen(value => !value)} className="flex items-center gap-1 rounded px-2 py-1 text-[11px] hover:bg-[#2A2D2E] hover:text-white" title="Terminal theme">
              <Palette size={13} /> {TERMINAL_THEMES[theme].label} <ChevronDown size={12} />
            </button>
            {themeMenuOpen && (
              <div className="absolute right-0 top-7 z-20 min-w-40 rounded-md border border-[#3C3C3C] bg-[#252526] p-1 shadow-xl">
                {(Object.keys(TERMINAL_THEMES) as TerminalThemeName[]).map(name => (
                  <button
                    key={name}
                    className={clsx('block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-[#37373D]', theme === name && 'text-[#5E9BFF]')}
                    onClick={() => { setTheme(name); setThemeMenuOpen(false); }}
                  >
                    {TERMINAL_THEMES[name].label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {searchOpen && (
        <div className="mb-2 flex shrink-0 items-center gap-2 rounded-md border border-[#2D2D30] bg-[#252526] px-2 py-1.5 text-xs">
          <Search size={14} className="text-[#858585]" />
          <input
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.shiftKey ? findPrevious() : findNext();
              if (event.key === 'Escape') setSearchOpen(false);
            }}
            className="flex-1 bg-transparent font-mono text-[#CCCCCC] outline-none placeholder:text-[#6A6A6A]"
            placeholder="Search terminal output"
            autoFocus
          />
          <button onClick={findPrevious} className="rounded px-2 py-1 hover:bg-[#37373D]">Previous</button>
          <button onClick={findNext} className="rounded px-2 py-1 hover:bg-[#37373D]">Next</button>
          <button onClick={() => setSearchOpen(false)} className="rounded p-1 hover:bg-[#37373D]"><X size={13} /></button>
        </div>
      )}

      <div className="min-h-0 flex-1 bg-[#1E1E1E]">
        {sessions.length === 0 ? (
          <div className="flex h-full items-center justify-center bg-[#1E1E1E] text-center text-xs text-[#858585]">
            <div>
              <TerminalIcon className="mx-auto mb-3 text-[#5E9BFF]" size={28} />
              <p className="mb-2 text-[#CCCCCC]">No terminal sessions are running.</p>
              <p className="mb-3">{activeProject ? 'Create a project-scoped workspace terminal.' : 'Open a project to enable the workspace terminal.'}</p>
              <button
                onClick={() => createSession()}
                disabled={!activeProject}
                className="rounded bg-[#0E639C] px-3 py-1.5 text-white hover:bg-[#1177BB] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Create Terminal
              </button>
            </div>
          </div>
        ) : (
          <div className="flex h-full min-h-0">
            {visibleSessions.map(session => (
              <TerminalPane
                key={session.id}
                session={session}
                active={activeSession === session.id}
                theme={theme}
                searchQuery={searchQuery}
                onFocus={setActiveSession}
                onClose={killSession}
                onCopy={copySelection}
              />
            ))}
          </div>
        )}
      </div>

      <div className="flex h-6 shrink-0 items-center justify-between border-t border-[#2D2D30] bg-[#007ACC] px-2 text-[10px] text-white">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex items-center gap-1"><GitBranch size={11} /> project workspace only · no host shell</span>
          <span className="truncate">Commands: help, pwd, ls, tree, cd, cat, touch, mkdir, write, append, rm, clear</span>
        </div>
        <div className="flex items-center gap-2">
          <span>Ctrl+F search</span>
          <span>Ctrl+Shift+C/V copy/paste</span>
          <Maximize2 size={10} />
          <Minus size={10} />
        </div>
      </div>
    </div>
  );
}
