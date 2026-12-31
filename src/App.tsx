import React, { useEffect } from 'react';
import { useAppStore } from './store/useAppStore';
import { LibraryView } from './components/LibraryView';
import { EditorView } from './components/EditorView';
import { NewNotebookModal } from './components/NewNotebookModal';
import { SettingsModal } from './components/SettingsModal';
import { ExportModal } from './components/ExportModal';
import { StickerPicker } from './components/StickerPicker';
import { ConflictModal } from './components/ConflictModal';
import { ErrorBoundary } from './components/ErrorBoundary';

export const App: React.FC = () => {
  const {
    hydrated,
    hydrate,
    view,
    settings,
    toasts,
    dismissToast,
    undo,
    redo,
    updateTools,
    selection,
    selectionClipboard,
    copySelection,
    cutSelection,
    pasteClipboardAt,
    deleteSelection,
    clearSelection,
    activeModal,
    setModal,
    setView,
  } = useAppStore();

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Apply light/dark/system theme class
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

  // Global keyboard shortcuts (helpful with iPad Magic Keyboard / desktop)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        if (view !== 'editor') return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (view === 'editor' && mod && e.key.toLowerCase() === 'c' && selection.bounds) {
        e.preventDefault();
        copySelection();
        return;
      }
      if (view === 'editor' && mod && e.key.toLowerCase() === 'x' && selection.bounds) {
        e.preventDefault();
        cutSelection();
        return;
      }
      if (view === 'editor' && mod && e.key.toLowerCase() === 'v' && selectionClipboard) {
        e.preventDefault();
        const cx = selection.bounds ? selection.bounds.x + selection.bounds.width / 2 + 28 : 340;
        const cy = selection.bounds ? selection.bounds.y + selection.bounds.height / 2 + 28 : 320;
        void pasteClipboardAt(cx, cy);
        return;
      }
      if (e.key === 'Escape') {
        if (activeModal) {
          setModal(null);
        } else if (selection.bounds) {
          clearSelection();
        }
        return;
      }
      if (view !== 'editor' || mod) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection.bounds) {
        e.preventDefault();
        deleteSelection();
        return;
      }
      switch (e.key.toLowerCase()) {
        case 'p': updateTools({ activeTool: 'pen' }); break;
        case 'h': updateTools({ activeTool: 'highlighter' }); break;
        case 'e': updateTools({ activeTool: 'eraser' }); break;
        case 'l': updateTools({ activeTool: 'lasso' }); break;
        case 's': updateTools({ activeTool: 'shape' }); break;
        case 't': updateTools({ activeTool: 'text' }); break;
        case ' ': updateTools({ activeTool: 'pan' }); break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, undo, redo, updateTools, activeModal, setModal, selection.bounds, selectionClipboard, copySelection, cutSelection, pasteClipboardAt, clearSelection, deleteSelection]);

  if (!hydrated) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center bg-paper-100 dark:bg-studio-dark gap-3">
        <div className="w-10 h-10 rounded-2xl bg-studio-accent animate-pulse" />
        <p className="text-xs font-semibold text-ink-subtle tracking-wide">Opening I_Note…</p>
      </div>
    );
  }

  return (
    <div className="h-full w-full relative overflow-hidden">
      <ErrorBoundary onReset={() => setView('library')}>
        {view === 'library' ? <LibraryView /> : <EditorView />}
      </ErrorBoundary>

      {/* Modals */}
      <NewNotebookModal />
      <SettingsModal />
      <ExportModal />
      <StickerPicker />
      <ConflictModal />

      {/* Toast stack */}
      <div className="fixed bottom-16 right-4 z-[60] flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <button
            key={t.id}
            onClick={() => dismissToast(t.id)}
            className={`pointer-events-auto px-4 py-2 rounded-full text-xs font-semibold shadow-popover animate-fade-in-up ${
              t.kind === 'error'
                ? 'bg-rose-600 text-white'
                : t.kind === 'success'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-ink text-white'
            }`}
          >
            {t.text}
          </button>
        ))}
      </div>
    </div>
  );
};
export default App;
