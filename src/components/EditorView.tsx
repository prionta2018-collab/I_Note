import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Cloud,
  Download,
  FilePlus2,
  Home,
  Layers,
  Maximize2,
  Minimize2,
  PanelRight,
  Plus,
  Redo2,
  RefreshCw,
  Settings,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { CanvasStage } from './CanvasStage';
import { Toolbar } from './Toolbar';
import { InspectorDrawer } from './InspectorDrawer';
import { ZoomWindow } from './ZoomWindow';

export const EditorView: React.FC = () => {
  const {
    notebooks,
    openTabIds,
    activeNotebookId,
    activePageId,
    editorZoom,
    inspectorOpen,
    presentationMode,
    settings,
    syncStatus,
    driveAccessToken,
    historyVersion,
    setView,
    openNotebook,
    closeTab,
    setActivePage,
    setEditorZoom,
    setInspectorOpen,
    setInspectorTab,
    setPresentationMode,
    setModal,
    addPage,
    undo,
    redo,
    canUndo,
    canRedo,
    syncAllWithDrive,
  } = useAppStore();

  const notebook = notebooks.find((n) => n.id === activeNotebookId) ?? null;
  const pageIndex = notebook ? Math.max(0, notebook.pages.findIndex((p) => p.id === activePageId)) : 0;
  const page = notebook?.pages[pageIndex] ?? null;

  if (!notebook || !page) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center gap-4 bg-paper-100 dark:bg-studio-dark">
        <p className="text-sm text-ink-subtle">No document open</p>
        <button
          onClick={() => setView('library')}
          className="px-4 py-2 rounded-full bg-studio-accent text-white text-sm font-semibold"
        >
          Back to Library
        </button>
      </div>
    );
  }

  // Depend on historyVersion so undo/redo disabled state stays reactive
  const undoEnabled = historyVersion >= 0 && canUndo();
  const redoEnabled = historyVersion >= 0 && canRedo();

  const jumpToPdfPage = (pdfPageNumber: number) => {
    const target = notebook.pages.find((p) => p.pdfPageNumber === pdfPageNumber);
    if (target) setActivePage(target.id);
  };

  const isVerticalDock = settings.toolbarDock === 'left' || settings.toolbarDock === 'right';

  return (
    <div className="h-full w-full flex flex-col bg-[#E8E4DA] dark:bg-[#0D0F14] overflow-hidden safe-top safe-bottom">
      {/* Compact Top Tab & Action Bar */}
      {!presentationMode && (
        <header className="shrink-0 glass-panel border-b border-black/10 dark:border-white/10 z-40">
          <div className="px-2.5 sm:px-3 py-1.5 flex items-center justify-between gap-2">
            {/* Left: Library + Undo/Redo */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={() => setView('library')}
                className="px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 text-xs font-semibold hover:bg-black/6 dark:hover:bg-white/10 transition"
                title="Back to Library"
              >
                <Home className="w-4 h-4" />
                <span className="hidden sm:inline">Library</span>
              </button>
              <div className="w-px h-5 bg-black/10 dark:bg-white/12 mx-0.5" />
              <button
                onClick={undo}
                disabled={!undoEnabled}
                className="p-1.5 rounded-lg hover:bg-black/6 dark:hover:bg-white/10 disabled:opacity-30 transition"
                title="Undo (2-finger tap / Ctrl+Z)"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                onClick={redo}
                disabled={!redoEnabled}
                className="p-1.5 rounded-lg hover:bg-black/6 dark:hover:bg-white/10 disabled:opacity-30 transition"
                title="Redo (3-finger tap / Ctrl+Shift+Z)"
              >
                <Redo2 className="w-4 h-4" />
              </button>
            </div>

            {/* Center: Open Document Tabs (Goodnotes / Noteful multi-tab flow) */}
            <div className="flex-1 flex items-center gap-1 overflow-x-auto thin-scroll px-1">
              {openTabIds.map((tid) => {
                const nb = notebooks.find((n) => n.id === tid);
                if (!nb) return null;
                const active = tid === notebook.id;
                return (
                  <div
                    key={tid}
                    onClick={() => openNotebook(tid)}
                    className={`group shrink-0 max-w-[180px] pl-3 pr-1.5 py-1 rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer transition border ${
                      active
                        ? 'bg-white dark:bg-studio-elevated border-black/10 dark:border-white/15 shadow-sm text-ink dark:text-white'
                        : 'border-transparent text-ink-muted hover:bg-black/5 dark:hover:bg-white/8'
                    }`}
                  >
                    <span className="truncate">{nb.title}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tid);
                      }}
                      className="p-0.5 rounded-full hover:bg-black/10 dark:hover:bg-white/15 opacity-60 hover:opacity-100"
                      aria-label="Close tab"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
              <button
                onClick={() => setModal('new-notebook')}
                className="shrink-0 p-1.5 rounded-lg text-ink-muted hover:bg-black/6 dark:hover:bg-white/10"
                title="New document tab"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Right: Zoom, Sync, Export, Layers, Inspector, Present, Settings */}
            <div className="flex items-center gap-1 shrink-0">
              <div className="hidden md:flex items-center bg-black/5 dark:bg-white/8 rounded-xl px-1">
                <button
                  onClick={() => setEditorZoom(editorZoom - 0.15)}
                  className="p-1.5 rounded-lg hover:bg-black/6"
                  title="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setEditorZoom(1)}
                  className="px-1.5 text-[11px] font-semibold tabular-nums"
                  title="Reset zoom to 100%"
                >
                  {Math.round(editorZoom * 100)}%
                </button>
                <button
                  onClick={() => setEditorZoom(editorZoom + 0.15)}
                  className="p-1.5 rounded-lg hover:bg-black/6"
                  title="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                onClick={() => (driveAccessToken ? void syncAllWithDrive(false) : setModal('settings'))}
                className={`p-1.5 rounded-lg transition ${
                  driveAccessToken
                    ? 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10'
                    : 'text-ink-muted hover:bg-black/6 dark:hover:bg-white/10'
                }`}
                title={driveAccessToken ? `Drive: ${syncStatus}` : 'Connect Google Drive'}
              >
                {syncStatus === 'syncing' ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Cloud className="w-4 h-4" />
                )}
              </button>

              <button
                onClick={() => setInspectorTab('layers')}
                className="p-1.5 rounded-lg text-ink-muted hover:bg-black/6 dark:hover:bg-white/10"
                title="Layers"
              >
                <Layers className="w-4 h-4" />
              </button>

              <button
                onClick={() => setModal('export')}
                className="p-1.5 rounded-lg text-ink-muted hover:bg-black/6 dark:hover:bg-white/10"
                title="Export PDF / PNG / Backup"
              >
                <Download className="w-4 h-4" />
              </button>

              <button
                onClick={() => setPresentationMode(true)}
                className="hidden sm:block p-1.5 rounded-lg text-ink-muted hover:bg-black/6 dark:hover:bg-white/10"
                title="Presentation / Fullscreen mode"
              >
                <Maximize2 className="w-4 h-4" />
              </button>

              <button
                onClick={() => setInspectorOpen(!inspectorOpen)}
                className={`p-1.5 rounded-lg transition ${
                  inspectorOpen ? 'bg-studio-accent text-white' : 'text-ink-muted hover:bg-black/6 dark:hover:bg-white/10'
                }`}
                title="Toggle side drawer"
              >
                <PanelRight className="w-4 h-4" />
              </button>

              <button
                onClick={() => setModal('settings')}
                className="p-1.5 rounded-lg text-ink-muted hover:bg-black/6 dark:hover:bg-white/10"
                title="Settings"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Presentation Mode Floating Exit Pill */}
      {presentationMode && (
        <button
          onClick={() => setPresentationMode(false)}
          className="fixed top-3 right-3 z-50 px-3 py-1.5 rounded-full bg-ink/80 text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg backdrop-blur-md"
        >
          <Minimize2 className="w-3.5 h-3.5" /> Exit Presentation
        </button>
      )}

      {/* Main Workspace Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div
          className={`flex-1 relative flex min-w-0 min-h-0 ${
            settings.toolbarDock === 'left'
              ? 'flex-row'
              : settings.toolbarDock === 'right'
                ? 'flex-row-reverse'
                : settings.toolbarDock === 'bottom'
                  ? 'flex-col-reverse'
                  : 'flex-col'
          }`}
        >
          {/* Floating / Dockable Toolbar */}
          {!presentationMode && (
            <div className={`shrink-0 ${isVerticalDock ? 'p-2 flex items-center' : 'pt-2 pb-1'}`}>
              <Toolbar />
            </div>
          )}

          {/* Scrollable / Zoomable Canvas Viewport */}
          <div className="flex-1 overflow-auto thin-scroll relative p-4 sm:p-6">
            <div
              style={{
                width: `${page.width * editorZoom}px`,
                height: `${page.height * editorZoom + (settings.showZoomWindow ? 200 : 80)}px`,
              }}
              className="mx-auto relative"
            >
              <CanvasStage
                notebook={notebook}
                page={page}
                zoom={editorZoom}
                onJumpToPdfPage={jumpToPdfPage}
              />
            </div>
          </div>

          {/* Close-up Zoom Writing Window */}
          {!presentationMode && <ZoomWindow page={page} />}

          {/* Quiet Floating Bottom Status Pill (Page switcher & quick add page) */}
          {!presentationMode && settings.showStatusPill && !settings.showZoomWindow && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 glass-panel border border-black/10 dark:border-white/12 rounded-full px-2 py-1 shadow-toolbar flex items-center gap-1.5 text-xs">
              <button
                onClick={() => {
                  if (pageIndex > 0) setActivePage(notebook.pages[pageIndex - 1].id);
                }}
                disabled={pageIndex === 0}
                className="p-1 rounded-full hover:bg-black/6 dark:hover:bg-white/10 disabled:opacity-30"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setInspectorTab('pages')}
                className="px-2 font-semibold tabular-nums hover:text-studio-accent"
                title="View page thumbnails"
              >
                {notebook.type === 'whiteboard'
                  ? 'Infinite Board'
                  : `Page ${pageIndex + 1} / ${notebook.pages.length}`}
              </button>
              <button
                onClick={() => {
                  if (pageIndex < notebook.pages.length - 1) setActivePage(notebook.pages[pageIndex + 1].id);
                }}
                disabled={pageIndex >= notebook.pages.length - 1}
                className="p-1 rounded-full hover:bg-black/6 dark:hover:bg-white/10 disabled:opacity-30"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              {notebook.type !== 'whiteboard' && (
                <>
                  <div className="w-px h-4 bg-black/10 dark:bg-white/12" />
                  <button
                    onClick={() => addPage(page.id)}
                    className="px-2 py-0.5 rounded-full hover:bg-black/6 dark:hover:bg-white/10 font-semibold flex items-center gap-1 text-studio-accent"
                    title="Add page after current"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" /> Add
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Collapsible Right Inspector Drawer */}
        {!presentationMode && <InspectorDrawer notebook={notebook} page={page} />}
      </div>
    </div>
  );
};
