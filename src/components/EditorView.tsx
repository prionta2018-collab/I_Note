import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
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
    selectionClipboard,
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
    pasteClipboardAt,
    clearSelectionClipboard,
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
  const editorZoomRef = useRef(editorZoom);
  editorZoomRef.current = editorZoom;
  const [goToOpen, setGoToOpen] = useState(false);
  const [goToValue, setGoToValue] = useState('');

  const pendingZoomScrollRef = useRef<{
    contentX: number;
    contentY: number;
    clientX: number;
    clientY: number;
  } | null>(null);

  // Apply focal-point scroll AFTER React commits the new zoomed page dimensions
  useLayoutEffect(() => {
    const target = pendingZoomScrollRef.current;
    const el = scrollContainerRef.current;
    if (!target || !el) return;
    pendingZoomScrollRef.current = null;
    const rect = el.getBoundingClientRect();
    el.scrollLeft = Math.max(0, target.contentX * editorZoom - (target.clientX - rect.left));
    el.scrollTop = Math.max(0, target.contentY * editorZoom - (target.clientY - rect.top));
  }, [editorZoom]);

  // Unified 2-finger pinch-to-zoom + desktop Ctrl/Cmd+Wheel zoom anchored to the pointer midpoint
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const hasStylus = (e: TouchEvent) =>
      Array.from(e.touches).some(
        (t) => (t as Touch & { touchType?: string }).touchType === 'stylus'
      );

    let pinch: {
      dist: number;
      zoom: number;
      contentX: number;
      contentY: number;
      rafId: number | null;
      pendingZoom: number;
      midX: number;
      midY: number;
    } | null = null;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2 && !hasStylus(e)) {
        e.preventDefault();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
        if (dist < 24) return;
        const midX = (t0.clientX + t1.clientX) / 2;
        const midY = (t0.clientY + t1.clientY) / 2;
        const rect = el.getBoundingClientRect();
        const z = editorZoomRef.current;
        pinch = {
          dist,
          zoom: z,
          contentX: (el.scrollLeft + midX - rect.left) / z,
          contentY: (el.scrollTop + midY - rect.top) / z,
          rafId: null,
          pendingZoom: z,
          midX,
          midY,
        };
      } else if (hasStylus(e)) {
        pinch = null;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !pinch || hasStylus(e)) return;
      e.preventDefault();
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      // Smooth damped pinch curve prevents sudden 97% -> 187% spikes
      const ratio = Math.pow(Math.max(0.2, dist / pinch.dist), 0.72);
      pinch.pendingZoom = pinch.zoom * ratio;
      pinch.midX = (t0.clientX + t1.clientX) / 2;
      pinch.midY = (t0.clientY + t1.clientY) / 2;
      if (pinch.rafId === null) {
        pinch.rafId = requestAnimationFrame(() => {
          if (!pinch) return;
          pinch.rafId = null;
          const clamped = Math.max(0.35, Math.min(6, Number(pinch.pendingZoom.toFixed(2))));
          if (clamped === editorZoomRef.current) return;
          pendingZoomScrollRef.current = {
            contentX: pinch.contentX,
            contentY: pinch.contentY,
            clientX: pinch.midX,
            clientY: pinch.midY,
          };
          setEditorZoom(clamped);
        });
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        if (pinch?.rafId !== null && pinch?.rafId !== undefined) cancelAnimationFrame(pinch.rafId);
        pinch = null;
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const z = editorZoomRef.current;
      const clamped = Math.max(0.35, Math.min(6, Number((z * Math.exp(-e.deltaY * 0.002)).toFixed(2))));
      if (clamped === z) return;
      pendingZoomScrollRef.current = {
        contentX: (el.scrollLeft + e.clientX - rect.left) / z,
        contentY: (el.scrollTop + e.clientY - rect.top) / z,
        clientX: e.clientX,
        clientY: e.clientY,
      };
      setEditorZoom(clamped);
    };

    const preventGesture = (e: Event) => e.preventDefault();
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', preventGesture, { passive: false });
    el.addEventListener('gesturechange', preventGesture, { passive: false });
    return () => {
      if (pinch?.rafId !== null && pinch?.rafId !== undefined) cancelAnimationFrame(pinch.rafId);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', preventGesture);
      el.removeEventListener('gesturechange', preventGesture);
    };
  }, [setEditorZoom]);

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

  // Track which page crosses the viewport midpoint (fires ONCE per page instead of 4x mid-scroll!)
  useEffect(() => {
    const root = scrollContainerRef.current;
    if (!root || !notebook || notebook.type === 'whiteboard') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (programmaticScrollRef.current) return;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const id = (entry.target as HTMLElement).dataset.pageId ?? null;
            if (id && id !== useAppStore.getState().activePageId) {
              setActivePage(id);
            }
            break;
          }
        }
      },
      {
        root,
        rootMargin: '-45% 0px -45% 0px',
        threshold: 0,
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

  const scrollToPage = (targetPageId: string, preserveSelection = false) => {
    const targetIdx = notebook.pages.findIndex((p) => p.id === targetPageId);
    const farJump = targetIdx >= 0 && Math.abs(targetIdx - pageIndex) > 3;
    if (!preserveSelection) {
      setActivePage(targetPageId);
    }
    const el = pageRefs.current.get(targetPageId);
    if (!el) return;
    programmaticScrollRef.current = true;
    // Instant scroll for long PDF jumps avoids rendering dozens of intermediate pages!
    el.scrollIntoView({ behavior: farJump ? 'auto' : 'smooth', block: 'start' });
    setTimeout(() => {
      programmaticScrollRef.current = false;
    }, farJump ? 180 : 650);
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
              className="flex flex-col items-center gap-6 w-fit min-w-full"
              style={{
                paddingBottom: settings.showZoomWindow ? '210px' : '96px',
              }}
            >
              {notebook.pages.map((p, idx) => {
                const isActive = p.id === page.id;
                const swapRot = p.rotation === 90 || p.rotation === 270;
                const boxW = (swapRot ? p.height : p.width) * editorZoom;
                const boxH = (swapRot ? p.width : p.height) * editorZoom;
                // Tighter window for PDFs (±1 = max 3 pages in GPU RAM) keeps scrolling silky smooth on iPad!
                const mountRadius = notebook.type === 'pdf' ? 1 : 2;
                const shouldMountCanvas =
                  notebook.type === 'whiteboard' ||
                  notebook.pages.length <= 4 ||
                  Math.abs(idx - pageIndex) <= mountRadius;

                return (
                  <div
                    key={p.id}
                    data-page-id={p.id}
                    style={{ contain: 'layout style' }}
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
                      className={`relative ${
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
                          onJumpToPage={scrollToPage}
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

          {/* Quick Floating Paste Pill whenever clipboard has copied/cut items (paste across ANY page in 1 tap!) */}
          {!presentationMode && selectionClipboard && (
            <div className="absolute bottom-14 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-2 py-1 rounded-full bg-studio-accent text-white shadow-popover text-xs font-semibold animate-popover-content">
              <button
                type="button"
                onClick={() => void pasteClipboardAt(page.width / 2, Math.min(page.height - 120, 260))}
                className="flex items-center gap-1.5 px-2 py-0.5 rounded-full hover:bg-white/15 transition"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>
                  Paste ({selectionClipboard.strokes.length + selectionClipboard.shapes.length + selectionClipboard.texts.length + selectionClipboard.images.length + selectionClipboard.tapes.length})
                </span>
              </button>
              <button
                type="button"
                onClick={clearSelectionClipboard}
                className="p-1 rounded-full hover:bg-white/15 transition"
                title="Clear clipboard"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Quiet Floating Bottom Status Pill with Go to Page popover */}
          {!presentationMode && settings.showStatusPill && !settings.showZoomWindow && (
            <div className={`absolute bottom-3 left-1/2 -translate-x-1/2 ${goToOpen ? 'z-[70]' : 'z-20'}`}>
              {goToOpen && notebook.type !== 'whiteboard' && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setGoToOpen(false)} />
                  <div className="relative z-20 mb-2 mx-auto w-56 p-2.5 rounded-2xl glass-panel border border-black/12 dark:border-white/15 shadow-popover space-y-2 animate-popover-content">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const num = Number.parseInt(goToValue, 10);
                        if (Number.isFinite(num) && num >= 1 && num <= notebook.pages.length) {
                          scrollToPage(notebook.pages[num - 1].id);
                          setGoToOpen(false);
                          setGoToValue('');
                        }
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        autoFocus
                        type="number"
                        min={1}
                        max={notebook.pages.length}
                        value={goToValue}
                        onChange={(e) => setGoToValue(e.target.value)}
                        placeholder={`Page 1–${notebook.pages.length}`}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white dark:bg-studio-elevated border border-black/12 dark:border-white/15 text-xs outline-none focus:ring-2 focus:ring-studio-accent"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg bg-studio-accent text-white text-xs font-semibold"
                      >
                        Go
                      </button>
                    </form>
                    <button
                      type="button"
                      onClick={() => {
                        setGoToOpen(false);
                        setInspectorTab('pages');
                      }}
                      className="w-full py-1 rounded-lg text-[11px] font-medium text-ink-muted hover:bg-black/6 dark:hover:bg-white/10"
                    >
                      Open Page Thumbnails
                    </button>
                  </div>
                </>
              )}
              <div className="glass-panel border border-black/10 dark:border-white/12 rounded-full px-2 py-1 shadow-toolbar flex items-center gap-1.5 text-xs">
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
                  onClick={() => {
                    if (notebook.type === 'whiteboard') return;
                    setGoToValue(String(pageIndex + 1));
                    setGoToOpen((v) => !v);
                  }}
                  className="px-2 font-semibold tabular-nums hover:text-studio-accent"
                  title="Tap to go to a specific page"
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
