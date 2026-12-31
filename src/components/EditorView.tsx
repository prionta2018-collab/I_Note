import React, { useEffect, useRef, useState } from 'react';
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
  Pause,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  Settings,
  Square,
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
import { PAPER_THEMES } from '../lib/templates';
import { formatDuration } from '../lib/id';
import { stopLectureRecording, togglePauseLectureRecording } from '../lib/audioRecorder';

function useIsPortrait(): boolean {
  const [portrait, setPortrait] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );
  useEffect(() => {
    const mq = window.matchMedia('(orientation: portrait)');
    const update = () => setPortrait(mq.matches || window.innerHeight > window.innerWidth);
    update();
    mq.addEventListener('change', update);
    window.addEventListener('resize', update);
    return () => {
      mq.removeEventListener('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return portrait;
}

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
    recording,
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

  const isPortrait = useIsPortrait();
  // Respect user's manual swipe/drag dock choice; otherwise auto-dock LEFT in portrait for maximum writing space
  const effectiveDock = settings.toolbarDockPinned
    ? settings.toolbarDock
    : isPortrait
      ? 'left'
      : settings.toolbarDock;
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const programmaticScrollRef = useRef(false);

  const notebook = notebooks.find((n) => n.id === activeNotebookId) ?? null;
  const pageIndex = notebook ? Math.max(0, notebook.pages.findIndex((p) => p.id === activePageId)) : 0;
  const page = notebook?.pages[pageIndex] ?? null;

  // Auto-fit page width cleanly beside the toolbar rail when entering Portrait orientation on iPad
  useEffect(() => {
    if (!notebook || !page || notebook.type === 'whiteboard') return;
    if (isPortrait) {
      const sidePad = effectiveDock === 'left' || effectiveDock === 'right' ? 96 : 24;
      const availW = Math.max(280, window.innerWidth - sidePad);
      if (page.width * editorZoom > availW + 4) {
        setEditorZoom(Math.max(0.5, Number((availW / page.width).toFixed(2))));
      }
    }
  }, [isPortrait, effectiveDock, notebook?.id]);

  // Track which page is centered in view while scrolling continuously up & down
  useEffect(() => {
    const root = scrollContainerRef.current;
    if (!root || !notebook || notebook.type === 'whiteboard') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (programmaticScrollRef.current) return;
        let bestId: string | null = null;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            bestRatio = entry.intersectionRatio;
            bestId = (entry.target as HTMLElement).dataset.pageId ?? null;
          }
        }
        if (bestId && bestId !== useAppStore.getState().activePageId) {
          setActivePage(bestId);
        }
      },
      {
        root,
        threshold: [0.2, 0.4, 0.6, 0.8],
      }
    );

    notebook.pages.forEach((p) => {
      const el = pageRefs.current.get(p.id);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [notebook?.id, notebook?.pages.length, setActivePage]);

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

  const undoEnabled = historyVersion >= 0 && canUndo();
  const redoEnabled = historyVersion >= 0 && canRedo();

  const scrollToPage = (targetPageId: string) => {
    setActivePage(targetPageId);
    const el = pageRefs.current.get(targetPageId);
    if (!el) return;
    programmaticScrollRef.current = true;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => {
      programmaticScrollRef.current = false;
    }, 650);
  };

  const jumpToPdfPage = (pdfPageNumber: number) => {
    const target = notebook.pages.find((p) => p.pdfPageNumber === pdfPageNumber);
    if (target) scrollToPage(target.id);
  };

  const isVerticalDock = effectiveDock === 'left' || effectiveDock === 'right';

  return (
    <div className="h-full w-full flex flex-col bg-[#E8E4DA] dark:bg-[#0D0F14] overflow-hidden safe-top safe-bottom editor-no-select">
      {/* Compact Glassmorphic Top Tab & Action Bar */}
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

            {/* Center: Open Document Tabs */}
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

            {/* Right: Persistent Recording Pill, Zoom, Sync, Export, Layers, Inspector, Present, Settings */}
            <div className="flex items-center gap-1 shrink-0">
              {recording.active && (
                <div className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-600 dark:text-rose-300 text-[11px] font-semibold mr-1">
                  <span className={`w-2 h-2 rounded-full bg-rose-500 ${recording.paused ? '' : 'animate-pulse-rec'}`} />
                  <span className="font-mono tabular-nums">{formatDuration(recording.elapsedMs)}</span>
                  <button
                    onClick={() => togglePauseLectureRecording()}
                    className="p-0.5 rounded hover:bg-rose-500/20"
                    title={recording.paused ? 'Resume recording' : 'Pause recording'}
                  >
                    {recording.paused ? <Play className="w-3 h-3 fill-current" /> : <Pause className="w-3 h-3 fill-current" />}
                  </button>
                  <button
                    onClick={() => stopLectureRecording()}
                    className="p-0.5 rounded hover:bg-rose-500/20"
                    title="Stop recording"
                  >
                    <Square className="w-3 h-3 fill-current" />
                  </button>
                </div>
              )}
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
            effectiveDock === 'left'
              ? 'flex-row'
              : effectiveDock === 'right'
                ? 'flex-row-reverse'
                : effectiveDock === 'bottom'
                  ? 'flex-col-reverse'
                  : 'flex-col'
          }`}
        >
          {/* Floating / Dockable Single-Rail Toolbar (swipe grip handle to dock on any side!) */}
          {!presentationMode && (
            <div
              className={`shrink-0 z-30 transition-all duration-200 ease-out ${
                isVerticalDock
                  ? 'p-1.5 sm:p-2 flex items-start justify-center overflow-y-auto thin-scroll'
                  : effectiveDock === 'bottom'
                    ? 'pb-2 pt-1'
                    : 'pt-2 pb-1'
              }`}
            >
              <Toolbar dock={effectiveDock} />
            </div>
          )}

          {/* Continuous Vertically Scrollable Pages Viewport (smooth iOS finger scroll in Pencil mode!) */}
          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-auto thin-scroll ios-scroll relative p-3 sm:p-6"
          >
            <div
              className="mx-auto flex flex-col items-center gap-6"
              style={{
                paddingBottom: settings.showZoomWindow ? '210px' : '96px',
                minWidth: `${page.width * editorZoom}px`,
              }}
            >
              {notebook.pages.map((p, idx) => {
                const isActive = p.id === page.id;
                const swapRot = p.rotation === 90 || p.rotation === 270;
                const boxW = (swapRot ? p.height : p.width) * editorZoom;
                const boxH = (swapRot ? p.width : p.height) * editorZoom;
                // Keep heavy multi-canvas stages mounted within ±3 pages of the active page so huge PDFs stay silky fast on iPad
                const shouldMountCanvas =
                  notebook.type === 'whiteboard' ||
                  notebook.pages.length <= 10 ||
                  Math.abs(idx - pageIndex) <= 3;

                return (
                  <div
                    key={p.id}
                    data-page-id={p.id}
                    ref={(el) => {
                      if (el) pageRefs.current.set(p.id, el);
                      else pageRefs.current.delete(p.id);
                    }}
                    className="relative flex flex-col items-center scroll-mt-4"
                  >
                    {/* Scaled & rotation-aware page box */}
                    <div
                      style={{
                        width: `${boxW}px`,
                        height: `${boxH}px`,
                      }}
                      className={`relative transition-shadow ${
                        isActive ? 'ring-2 ring-studio-accent/25 rounded-sm' : ''
                      }`}
                    >
                      {shouldMountCanvas ? (
                        <CanvasStage
                          notebook={notebook}
                          page={p}
                          isActivePage={isActive}
                          zoom={editorZoom}
                          onActivatePage={() => setActivePage(p.id)}
                          onJumpToPdfPage={jumpToPdfPage}
                        />
                      ) : (
                        <div
                          onClick={() => scrollToPage(p.id)}
                          style={{
                            width: `${boxW}px`,
                            height: `${boxH}px`,
                            backgroundColor: PAPER_THEMES[p.paperTheme]?.bg ?? '#FFFFFF',
                          }}
                          className="shadow-paper rounded-sm flex items-center justify-center text-sm text-ink-subtle cursor-pointer"
                        >
                          Page {idx + 1}
                        </div>
                      )}
                    </div>

                    {/* Subtle page divider label */}
                    {notebook.type !== 'whiteboard' && (
                      <div className="mt-2 px-2.5 py-0.5 rounded-full bg-black/6 dark:bg-white/8 text-[10.5px] font-medium text-ink-subtle tabular-nums">
                        {p.title ? `${idx + 1} · ${p.title}` : `Page ${idx + 1} of ${notebook.pages.length}`}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Quick Add Page Card right at the bottom of the vertical scroll! */}
              {notebook.type !== 'whiteboard' && (
                <button
                  onClick={() => {
                    const last = notebook.pages[notebook.pages.length - 1];
                    addPage(last?.id);
                    setTimeout(() => {
                      const updatedNb = useAppStore.getState().notebooks.find((n) => n.id === notebook.id);
                      const created = updatedNb?.pages[updatedNb.pages.length - 1];
                      if (created) scrollToPage(created.id);
                    }, 80);
                  }}
                  className="px-5 py-2.5 rounded-full border border-dashed border-black/20 dark:border-white/20 bg-white/60 dark:bg-studio-surface/60 hover:bg-white dark:hover:bg-studio-surface text-xs font-semibold text-ink-muted hover:text-studio-accent flex items-center gap-1.5 transition"
                >
                  <FilePlus2 className="w-4 h-4" /> Add Page {notebook.pages.length + 1}
                </button>
              )}
            </div>
          </div>

          {/* Close-up Zoom Writing Window */}
          {!presentationMode && <ZoomWindow page={page} pdfAssetKey={notebook.pdfAssetKey} />}

          {/* Quiet Floating Bottom Status Pill */}
          {!presentationMode && settings.showStatusPill && !settings.showZoomWindow && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 glass-panel border border-black/10 dark:border-white/12 rounded-full px-2 py-1 shadow-toolbar flex items-center gap-1.5 text-xs">
              <button
                onClick={() => {
                  if (pageIndex > 0) scrollToPage(notebook.pages[pageIndex - 1].id);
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
                  if (pageIndex < notebook.pages.length - 1) scrollToPage(notebook.pages[pageIndex + 1].id);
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
                    onClick={() => {
                      addPage(page.id);
                      setTimeout(() => {
                        const updatedNb = useAppStore.getState().notebooks.find((n) => n.id === notebook.id);
                        const activeId = useAppStore.getState().activePageId;
                        if (updatedNb && activeId) scrollToPage(activeId);
                      }, 80);
                    }}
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
        {!presentationMode && (
          <InspectorDrawer notebook={notebook} page={page} onJumpToPage={scrollToPage} />
        )}
      </div>
    </div>
  );
};
