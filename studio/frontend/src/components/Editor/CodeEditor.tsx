import { useEffect, useRef, useCallback } from 'react';
import { EditorView, basicSetup } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { json } from '@codemirror/lang-json';
import { rust } from '@codemirror/lang-rust';
import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import { keymap } from '@codemirror/view';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';

interface Props {
  content: string;
  language: string;
  onChange?: (content: string) => void;
  readOnly?: boolean;
}

const LANG_MAP: Record<string, () => any> = {
  cpp:      () => cpp(),
  python:   () => python(),
  json:     () => json(),
  rust:     () => rust(),
  markdown: () => markdown(),
};

const NE_THEME = EditorView.theme({
  '&': {
    backgroundColor: '#13161D',
    color: '#E4E8F0',
    height: '100%',
  },
  '.cm-content': {
    fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
    fontSize: '13px',
    caretColor: '#5E9BFF',
    padding: '8px 0',
  },
  '.cm-gutters': {
    backgroundColor: '#13161D',
    color: '#4E5566',
    border: 'none',
    borderRight: '1px solid #1D2230',
  },
  '.cm-activeLineGutter': { backgroundColor: '#1B1F2A' },
  '.cm-activeLine': { backgroundColor: '#1B1F2A' },
  '.cm-selectionBackground': { backgroundColor: '#5E9BFF33 !important' },
  '.cm-cursor': { borderLeftColor: '#5E9BFF' },
  '.cm-lineNumbers': { minWidth: '40px' },
  // SDK hint styling
  '.ne-sdk-hint': {
    color: '#A78BFA',
    fontSize: '11px',
    fontStyle: 'italic',
    opacity: '0.8',
    marginLeft: '8px',
  },
});

export function CodeEditor({ content, language, onChange, readOnly = false }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<EditorView | null>(null);

  const getLangExtension = useCallback(() => {
    const factory = LANG_MAP[language];
    return factory ? factory() : [];
  }, [language]);

  useEffect(() => {
    if (!containerRef.current) return;

    const extensions = [
      basicSetup,
      oneDark,
      NE_THEME,
      getLangExtension(),
      keymap.of([...defaultKeymap, indentWithTab]),
    ];

    if (readOnly) {
      extensions.push(EditorState.readOnly.of(true));
    } else if (onChange) {
      extensions.push(
        EditorView.updateListener.of(update => {
          if (update.docChanged) {
            onChange(update.state.doc.toString());
          }
        })
      );
    }

    const state = EditorState.create({
      doc: content,
      extensions,
    });

    const view = new EditorView({
      state,
      parent: containerRef.current,
    });

    editorRef.current = view;

    return () => {
      view.destroy();
      editorRef.current = null;
    };
  }, [language]); // only re-mount on language change

  // Update content without remounting
  useEffect(() => {
    const view = editorRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === content) return;

    view.dispatch({
      changes: { from: 0, to: current.length, insert: content },
    });
  }, [content]);

  return (
    <div ref={containerRef} className="h-full w-full overflow-hidden" />
  );
}
