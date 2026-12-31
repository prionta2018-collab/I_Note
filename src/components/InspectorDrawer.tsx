import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  BookOpen,
  Calculator,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Hash,
  Layers,
  Lock,
  Merge,
  Mic,
  Pause,
  Play,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Square,
  Star,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { PAPER_TEMPLATES, PAPER_THEMES } from '../lib/templates';
import { formatDuration, makeId, parseTagInput } from '../lib/id';
import { evaluateExpression } from '../lib/safeCalc';
import { storage } from '../lib/storage';
import {
  extractPdfOutline,
  extractPdfPageText,
  getOrLoadPdfFromStorage,
  renderFullPageToCanvas,
} from '../lib/pdfService';
import { callGemini } from '../lib/aiService';
import { downloadDriveFileBlob } from '../lib/googleDrive';
import {
  startLectureRecording,
  stopLectureRecording,
  togglePauseLectureRecording,
} from '../lib/audioRecorder';
import type { InspectorTab, Notebook, NotebookPage, PaperTemplate, PaperTheme, PdfOutlineItem } from '../types';

export const InspectorDrawer: React.FC<{
  notebook: Notebook;
  page: NotebookPage;
  onJumpToPage?: (pageId: string) => void;
}> = ({ notebook, page, onJumpToPage }) => {
  const {
    inspectorOpen,
    inspectorTab,
    setInspectorOpen,
    setInspectorTab,
  } = useAppStore();

  if (!inspectorOpen) return null;

  const tabs: Array<{ id: InspectorTab; icon: React.ComponentType<{ className?: string }>; label: string }> = [
    { id: 'pages', icon: FileText, label: 'Pages' },
    { id: 'outline', icon: Bookmark, label: 'Outline' },
    { id: 'layers', icon: Layers, label: 'Layers' },
    { id: 'audio', icon: Mic, label: 'Audio' },
    { id: 'research', icon: Globe, label: 'Tools' },
    { id: 'ai', icon: Sparkles, label: 'AI' },
  ];

  return (
    <aside className="w-80 shrink-0 h-full border-l border-black/10 dark:border-white/10 bg-paper-50/95 dark:bg-studio-surface/95 backdrop-blur-xl flex flex-col z-40 shadow-xl animate-fade-in-up">
      {/* Header tabs */}
      <div className="px-2 pt-2 pb-1.5 border-b border-black/8 dark:border-white/8 flex items-center justify-between gap-1">
        <div className="flex items-center gap-0.5 overflow-x-auto thin-scroll">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = inspectorTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setInspectorTab(t.id)}
                className={`px-2 py-1.5 rounded-lg flex flex-col items-center gap-0.5 text-[10px] font-semibold transition ${
                  active
                    ? 'bg-studio-accent text-white'
                    : 'text-ink-muted hover:bg-black/5 dark:hover:bg-white/10'
                }`}
                title={t.label}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
        <button
          onClick={() => setInspectorOpen(false)}
          className="p-1.5 rounded-lg text-ink-muted hover:bg-black/6 dark:hover:bg-white/10 shrink-0"
          aria-label="Close drawer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto thin-scroll p-3.5">
        {inspectorTab === 'pages' && <PagesTab notebook={notebook} page={page} onJumpToPage={onJumpToPage} />}
        {inspectorTab === 'outline' && <OutlineTab notebook={notebook} page={page} onJumpToPage={onJumpToPage} />}
        {inspectorTab === 'layers' && <LayersTab page={page} />}
        {inspectorTab === 'audio' && <AudioTab notebook={notebook} page={page} />}
        {inspectorTab === 'research' && <ResearchTab page={page} />}
        {inspectorTab === 'ai' && <AITab notebook={notebook} page={page} />}
      </div>
    </aside>
  );
};

/* ---------------- PAGES TAB ---------------- */
const PagesTab: React.FC<{
  notebook: Notebook;
  page: NotebookPage;
  onJumpToPage?: (pageId: string) => void;
}> = ({ notebook, page, onJumpToPage }) => {
  const {
    setActivePage,
    addPage,
    duplicatePage,
    deletePage,
    movePage,
    rotatePage,
    togglePageStar,
    updatePageStyle,
  } = useAppStore();

  const [jumpInput, setJumpInput] = useState('');

  const handleGoToPage = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number.parseInt(jumpInput, 10);
    if (!Number.isFinite(num) || num < 1 || num > notebook.pages.length) return;
    const target = notebook.pages[num - 1];
    if (target) {
      if (onJumpToPage) onJumpToPage(target.id);
      else setActivePage(target.id);
    }
    setJumpInput('');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
          Pages ({notebook.pages.length})
        </h4>
        <button
          onClick={() => addPage(page.id)}
          className="px-2.5 py-1 rounded-full bg-studio-accent text-white text-[11px] font-semibold flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" /> Add Page
        </button>
      </div>

      {notebook.pages.length > 1 && (
        <form onSubmit={handleGoToPage} className="flex items-center gap-1.5">
          <input
            type="number"
            min={1}
            max={notebook.pages.length}
            value={jumpInput}
            onChange={(e) => setJumpInput(e.target.value)}
            placeholder={`Go to page (1–${notebook.pages.length})…`}
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-studio-elevated border border-black/10 dark:border-white/10 outline-none focus:ring-2 focus:ring-studio-accent"
          />
          <button
            type="submit"
            className="px-3 py-1.5 rounded-lg bg-studio-accent text-white text-xs font-semibold shrink-0"
          >
            Go
          </button>
        </form>
      )}

      {/* Current Page Template & Color */}
      <div className="p-3 rounded-xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 space-y-2.5">
        <div className="text-[11px] font-semibold text-ink-muted">Current Page Style</div>
        <select
          value={page.template}
          onChange={(e) => updatePageStyle(page.id, e.target.value as PaperTemplate, page.paperTheme)}
          className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-paper-50 dark:bg-studio-surface border border-black/10 dark:border-white/10"
        >
          {PAPER_TEMPLATES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        <div className="flex gap-1.5 flex-wrap">
          {(Object.keys(PAPER_THEMES) as PaperTheme[]).map((th) => (
            <button
              key={th}
              onClick={() => updatePageStyle(page.id, page.template, th)}
              className={`w-6 h-6 rounded-full border border-black/20 ${
                page.paperTheme === th ? 'ring-2 ring-offset-1 ring-studio-accent' : ''
              }`}
              style={{ backgroundColor: PAPER_THEMES[th].bg }}
              title={PAPER_THEMES[th].label}
            />
          ))}
        </div>
      </div>

      <div className="space-y-2">
        {notebook.pages.map((p, idx) => {
          const active = p.id === page.id;
          return (
            <div
              key={p.id}
              onClick={() => (onJumpToPage ? onJumpToPage(p.id) : setActivePage(p.id))}
              className={`p-2.5 rounded-xl border cursor-pointer transition flex items-center gap-3 ${
                active
                  ? 'border-studio-accent bg-studio-accent-soft dark:bg-studio-accent/20'
                  : 'border-black/8 dark:border-white/8 bg-white dark:bg-studio-elevated hover:bg-black/3'
              }`}
            >
              <div
                className="w-10 h-14 rounded-md border border-black/12 shrink-0 flex items-center justify-center text-[11px] font-bold shadow-sm"
                style={{ backgroundColor: PAPER_THEMES[p.paperTheme]?.bg ?? '#FFF', color: PAPER_THEMES[p.paperTheme]?.text ?? '#111' }}
              >
                {idx + 1}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold truncate">{p.title || `Page ${idx + 1}`}</span>
                  {p.starred && <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />}
                </div>
                <div className="text-[10px] text-ink-subtle mt-0.5">
                  {p.strokes.length} strokes · {p.layers.length} layer{p.layers.length === 1 ? '' : 's'}
                </div>
                <div className="flex items-center gap-0.5 mt-1.5" onClick={(e) => e.stopPropagation()}>
                  <button onClick={() => togglePageStar(p.id)} className="p-1 rounded hover:bg-black/8" title="Star">
                    <Star className={`w-3 h-3 ${p.starred ? 'fill-amber-400 text-amber-400' : ''}`} />
                  </button>
                  <button onClick={() => rotatePage(p.id)} className="p-1 rounded hover:bg-black/8" title="Rotate 90°">
                    <RotateCw className="w-3 h-3" />
                  </button>
                  <button onClick={() => duplicatePage(p.id)} className="p-1 rounded hover:bg-black/8" title="Duplicate">
                    <Copy className="w-3 h-3" />
                  </button>
                  <button onClick={() => movePage(p.id, -1)} className="p-1 rounded hover:bg-black/8" title="Move up">
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button onClick={() => movePage(p.id, 1)} className="p-1 rounded hover:bg-black/8" title="Move down">
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  {notebook.pages.length > 1 && (
                    <button onClick={() => deletePage(p.id)} className="p-1 rounded hover:bg-rose-500/15 text-rose-500" title="Delete">
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ---------------- OUTLINE / BOOKMARKS / TAGS TAB ---------------- */
const OutlineTab: React.FC<{
  notebook: Notebook;
  page: NotebookPage;
  onJumpToPage?: (pageId: string) => void;
}> = ({ notebook, page, onJumpToPage }) => {
  const { addBookmark, removeBookmark, setActivePage, updateNotebookMeta } = useAppStore();
  const [bmTitle, setBmTitle] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [pdfOutline, setPdfOutline] = useState<PdfOutlineItem[]>([]);

  useEffect(() => {
    let alive = true;
    if (!notebook.pdfAssetKey) {
      setPdfOutline([]);
      return;
    }
    void getOrLoadPdfFromStorage(notebook.pdfAssetKey).then(async (doc) => {
      if (!doc || !alive) return;
      const items = await extractPdfOutline(doc);
      if (alive) setPdfOutline(items);
    });
    return () => {
      alive = false;
    };
  }, [notebook.pdfAssetKey]);

  const jumpPdfPage = (pageNum: number | null) => {
    if (!pageNum) return;
    const found = notebook.pages.find((p) => p.pdfPageNumber === pageNum);
    if (found) {
      if (onJumpToPage) onJumpToPage(found.id);
      else setActivePage(found.id);
    }
  };

  const renderOutlineItems = (items: PdfOutlineItem[], depth = 0) => (
    <div className="space-y-0.5">
      {items.map((item, i) => (
        <div key={`${depth}-${i}`}>
          <button
            onClick={() => jumpPdfPage(item.pageNumber)}
            style={{ paddingLeft: `${8 + depth * 12}px` }}
            className="w-full pr-2 py-1.5 rounded-lg text-left text-xs hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-between gap-2"
          >
            <span className="truncate">{item.title}</span>
            {item.pageNumber && <span className="text-[10px] text-ink-subtle tabular-nums">{item.pageNumber}</span>}
          </button>
          {item.children.length > 0 && renderOutlineItems(item.children, depth + 1)}
        </div>
      ))}
    </div>
  );

  const pageIdx = notebook.pages.findIndex((p) => p.id === page.id) + 1;

  return (
    <div className="space-y-5">
      {/* Notebook Tags */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-ink-subtle">Notebook Tags</h4>
        <div className="flex flex-wrap gap-1.5">
          {notebook.tags.map((t) => (
            <span
              key={t}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-studio-accent-soft dark:bg-studio-accent/20 text-studio-accent dark:text-blue-300"
            >
              <Hash className="w-3 h-3" />
              {t}
              <button
                onClick={() =>
                  void updateNotebookMeta(notebook.id, { tags: notebook.tags.filter((x) => x !== t) })
                }
                className="hover:text-rose-500"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = parseTagInput(tagDraft);
            if (parsed && !notebook.tags.includes(parsed)) {
              void updateNotebookMeta(notebook.id, { tags: [...notebook.tags, parsed] });
            }
            setTagDraft('');
          }}
          className="flex gap-1.5"
        >
          <input
            value={tagDraft}
            onChange={(e) => setTagDraft(e.target.value)}
            placeholder="subject/topic…"
            className="flex-1 px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-studio-elevated border border-black/10 dark:border-white/10"
          />
          <button type="submit" className="px-2.5 py-1.5 rounded-lg bg-studio-accent text-white text-xs font-semibold">
            Add
          </button>
        </form>
      </div>

      {/* Custom Bookmarks */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-ink-subtle">Bookmarks</h4>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addBookmark(page.id, bmTitle || `Page ${pageIdx}`);
            setBmTitle('');
          }}
          className="flex gap-1.5"
        >
          <input
            value={bmTitle}
            onChange={(e) => setBmTitle(e.target.value)}
            placeholder={`Bookmark page ${pageIdx}…`}
            className="flex-1 px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-studio-elevated border border-black/10 dark:border-white/10"
          />
          <button type="submit" className="p-1.5 rounded-lg bg-studio-accent text-white">
            <Plus className="w-4 h-4" />
          </button>
        </form>
        {notebook.bookmarks.length === 0 ? (
          <p className="text-xs text-ink-subtle">No bookmarks yet.</p>
        ) : (
          <div className="space-y-1">
            {notebook.bookmarks.map((bm) => {
              const pn = notebook.pages.findIndex((p) => p.id === bm.pageId) + 1;
              return (
                <div
                  key={bm.id}
                  onClick={() => (onJumpToPage ? onJumpToPage(bm.pageId) : setActivePage(bm.pageId))}
                  className="px-2.5 py-2 rounded-xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 flex items-center justify-between cursor-pointer hover:ring-1 hover:ring-studio-accent"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{bm.title}</div>
                    <div className="text-[10px] text-ink-subtle">Page {pn}</div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      removeBookmark(bm.id);
                    }}
                    className="p-1 text-ink-subtle hover:text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Embedded PDF Outline */}
      {pdfOutline.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-ink-subtle flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5" /> PDF Table of Contents
          </h4>
          <div className="p-2 rounded-xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8">
            {renderOutlineItems(pdfOutline)}
          </div>
        </div>
      )}
    </div>
  );
};

/* ---------------- LAYERS TAB ---------------- */
const LayersTab: React.FC<{ page: NotebookPage }> = ({ page }) => {
  const {
    addLayer,
    setActiveLayer,
    updateLayer,
    deleteLayer,
    duplicateLayer,
    moveLayer,
    mergeLayerDown,
  } = useAppStore();

  const reversed = [...page.layers].reverse();

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
          Layers ({page.layers.length})
        </h4>
        <button
          onClick={() => addLayer()}
          className="px-2.5 py-1 rounded-full bg-studio-accent text-white text-[11px] font-semibold flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" /> New Layer
        </button>
      </div>
      <p className="text-[11px] text-ink-subtle">
        Write, highlight, or add Study Tape on separate layers without disturbing layers below.
      </p>

      <div className="space-y-2">
        {reversed.map((layer) => {
          const isActive = layer.id === page.activeLayerId;
          const origIndex = page.layers.findIndex((l) => l.id === layer.id);
          return (
            <div
              key={layer.id}
              onClick={() => setActiveLayer(layer.id)}
              className={`p-3 rounded-xl border transition cursor-pointer space-y-2 ${
                isActive
                  ? 'border-studio-accent bg-studio-accent-soft dark:bg-studio-accent/20'
                  : 'border-black/8 dark:border-white/8 bg-white dark:bg-studio-elevated'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <input
                  value={layer.name}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => updateLayer(layer.id, { name: e.target.value })}
                  className="text-xs font-semibold bg-transparent outline-none flex-1 min-w-0"
                />
                <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                  <button
                    onClick={() => updateLayer(layer.id, { visible: !layer.visible })}
                    className="p-1 rounded hover:bg-black/8"
                    title={layer.visible ? 'Hide layer' : 'Show layer'}
                  >
                    {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-ink-subtle" />}
                  </button>
                  <button
                    onClick={() => updateLayer(layer.id, { locked: !layer.locked })}
                    className="p-1 rounded hover:bg-black/8"
                    title={layer.locked ? 'Unlock' : 'Lock'}
                  >
                    {layer.locked ? <Lock className="w-3.5 h-3.5 text-amber-500" /> : <Unlock className="w-3.5 h-3.5 text-ink-subtle" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 text-[10px] text-ink-subtle" onClick={(e) => e.stopPropagation()}>
                <span>Opacity</span>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={layer.opacity}
                  onChange={(e) => updateLayer(layer.id, { opacity: Number(e.target.value) })}
                  className="flex-1 accent-studio-accent"
                />
                <span className="tabular-nums w-7 text-right">{Math.round(layer.opacity * 100)}%</span>
              </div>

              <div className="flex items-center justify-between text-[10px]" onClick={(e) => e.stopPropagation()}>
                <label className="flex items-center gap-1 text-ink-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={layer.includeInExport}
                    onChange={(e) => updateLayer(layer.id, { includeInExport: e.target.checked })}
                    className="accent-studio-accent"
                  />
                  Export PDF
                </label>
                <div className="flex items-center gap-0.5">
                  <button onClick={() => moveLayer(layer.id, 1)} className="p-1 rounded hover:bg-black/8" title="Bring forward">
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button onClick={() => moveLayer(layer.id, -1)} className="p-1 rounded hover:bg-black/8" title="Send backward">
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button onClick={() => duplicateLayer(layer.id)} className="p-1 rounded hover:bg-black/8" title="Duplicate">
                    <Copy className="w-3 h-3" />
                  </button>
                  {origIndex > 0 && (
                    <button onClick={() => mergeLayerDown(layer.id)} className="p-1 rounded hover:bg-black/8" title="Merge down">
                      <Merge className="w-3 h-3" />
                    </button>
                  )}
                  {page.layers.length > 1 && (
                    <button
                      onClick={() => deleteLayer(layer.id)}
                      className="p-1 rounded hover:bg-rose-500/15 text-rose-500"
                      title="Delete layer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ---------------- AUDIO SYNC TAB ---------------- */
const AudioTab: React.FC<{ notebook: Notebook; page: NotebookPage }> = ({ notebook, page }) => {
  const {
    recording,
    audioSeekRequest,
    driveAccessToken,
    deleteRecordingRecord,
    renameRecordingRecord,
    updateTools,
    toast,
  } = useAppStore();

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1);

  // Revoke only the previous audio object URL without ever touching the recording timer!
  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const loadAudioBlob = async (recId: string): Promise<Blob | null> => {
    let blob = await storage.getBlob(`audio:${recId}`);
    if (!blob && driveAccessToken) {
      const meta = notebook.recordings.find((r) => r.id === recId);
      if (meta?.driveFileId) {
        toast('Downloading audio from Google Drive…', 'info');
        try {
          blob = await downloadDriveFileBlob(driveAccessToken, meta.driveFileId);
          await storage.saveBlob(`audio:${recId}`, blob, meta.mimeType || blob.type || 'audio/webm');
        } catch {
          return null;
        }
      }
    }
    return blob;
  };

  // Honor Jump-to-Audio seek requests from tapped handwriting strokes!
  useEffect(() => {
    if (!audioSeekRequest) return;
    void (async () => {
      const blob = await loadAudioBlob(audioSeekRequest.recordingId);
      if (!blob) {
        toast('Audio file not found locally or in Drive', 'error');
        return;
      }
      const url = URL.createObjectURL(blob);
      setAudioUrl(url);
      setPlayingId(audioSeekRequest.recordingId);
      setTimeout(() => {
        if (audioElRef.current) {
          audioElRef.current.playbackRate = speed;
          audioElRef.current.currentTime = Math.max(0, audioSeekRequest.offsetMs / 1000);
          void audioElRef.current.play().catch(() => {});
        }
      }, 120);
    })();
  }, [audioSeekRequest?.nonce]);

  const startRecording = async () => {
    try {
      await startLectureRecording(notebook.id, page.id, notebook.recordings.length);
    } catch (err) {
      toast(`Microphone error: ${err instanceof Error ? err.message : 'Permission denied'}`, 'error');
    }
  };

  const stopRecording = () => {
    stopLectureRecording();
  };

  const togglePause = () => {
    togglePauseLectureRecording();
  };

  const playRecording = async (recId: string) => {
    const blob = await loadAudioBlob(recId);
    if (!blob) {
      toast('Recording not found locally or in Drive', 'error');
      return;
    }
    const url = URL.createObjectURL(blob);
    setAudioUrl(url);
    setPlayingId(recId);
  };

  const downloadRecording = async (recId: string, name: string, mime: string) => {
    const blob = await loadAudioBlob(recId);
    if (!blob) {
      toast('Audio file unavailable', 'error');
      return;
    }
    const ext = mime.includes('mp4') ? 'm4a' : 'webm';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-4">
      <div>
        <h4 className="text-xs font-bold uppercase tracking-wider text-ink-subtle">Audio Sync Notes</h4>
        <p className="text-[11px] text-ink-subtle mt-1">
          Every stroke written while recording links to the exact audio timestamp. Use the Audio Sync tool to tap handwriting and jump back!
        </p>
      </div>

      {/* Recorder control card */}
      <div className="p-4 rounded-2xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 flex flex-col items-center gap-3">
        <div className="font-mono text-2xl font-bold tabular-nums tracking-tight">
          {formatDuration(recording.elapsedMs)}
        </div>
        {!recording.active ? (
          <button
            onClick={() => void startRecording()}
            className="px-5 py-2.5 rounded-full bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold flex items-center gap-2 shadow-sm"
          >
            <Mic className="w-4 h-4" /> Start Recording
          </button>
        ) : (
          <div className="flex items-center gap-2.5">
            <button
              onClick={togglePause}
              className="px-4 py-2 rounded-full bg-amber-500 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              {recording.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              {recording.paused ? 'Resume' : 'Pause'}
            </button>
            <button
              onClick={stopRecording}
              className="px-4 py-2 rounded-full bg-ink text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5 fill-current" /> Stop
            </button>
          </div>
        )}
      </div>

      <button
        onClick={() => updateTools({ activeTool: 'audio-jump' })}
        className="w-full py-2 rounded-xl text-xs font-semibold bg-studio-accent-soft dark:bg-studio-accent/20 text-studio-accent dark:text-blue-300"
      >
        Activate Tap-Stroke-to-Seek Tool
      </button>

      {audioUrl && (
        <div className="p-3 rounded-xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 space-y-2">
          <audio
            ref={audioElRef}
            src={audioUrl}
            controls
            autoPlay
            className="w-full h-9"
            onPlay={(e) => { (e.currentTarget as HTMLAudioElement).playbackRate = speed; }}
          />
          <div className="flex items-center justify-between text-[10px] text-ink-subtle">
            <span>Speed</span>
            <div className="flex gap-1">
              {[0.75, 1, 1.25, 1.5, 2].map((sp) => (
                <button
                  key={sp}
                  onClick={() => {
                    setSpeed(sp);
                    if (audioElRef.current) audioElRef.current.playbackRate = sp;
                  }}
                  className={`px-1.5 py-0.5 rounded ${speed === sp ? 'bg-studio-accent text-white' : 'bg-black/6 dark:bg-white/10'}`}
                >
                  {sp}×
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="space-y-2">
        {notebook.recordings.map((rec) => (
          <div
            key={rec.id}
            className={`p-3 rounded-xl border bg-white dark:bg-studio-elevated ${
              playingId === rec.id ? 'border-studio-accent' : 'border-black/8 dark:border-white/8'
            } space-y-1.5`}
          >
            <input
              value={rec.name}
              onChange={(e) => renameRecordingRecord(rec.id, e.target.value)}
              className="text-xs font-semibold bg-transparent outline-none w-full"
            />
            <div className="flex items-center justify-between text-[10px] text-ink-subtle">
              <span className="tabular-nums">{formatDuration(rec.durationMs)}</span>
              <div className="flex items-center gap-1">
                <button onClick={() => void playRecording(rec.id)} className="px-2 py-1 rounded bg-studio-accent text-white font-semibold">
                  Play
                </button>
                <button onClick={() => void downloadRecording(rec.id, rec.name, rec.mimeType)} className="p-1 rounded hover:bg-black/8">
                  <Download className="w-3.5 h-3.5" />
                </button>
                <button onClick={() => void deleteRecordingRecord(rec.id)} className="p-1 rounded hover:bg-rose-500/15 text-rose-500">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

/* ---------------- RESEARCH & CALC TAB ---------------- */
const ResearchTab: React.FC<{ page: NotebookPage }> = ({ page }) => {
  const { addText, toast } = useAppStore();
  const [expr, setExpr] = useState('sqrt(144) + 3^2');
  const [wikiQuery, setWikiQuery] = useState('');
  const [wikiResult, setWikiResult] = useState<{ title: string; extract: string; url?: string } | null>(null);
  const [wikiLoading, setWikiLoading] = useState(false);

  const calcResult = evaluateExpression(expr);

  const searchWiki = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wikiQuery.trim()) return;
    setWikiLoading(true);
    try {
      const res = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wikiQuery.trim())}`
      );
      if (!res.ok) throw new Error('No Wikipedia article found for that topic.');
      const data = await res.json();
      setWikiResult({
        title: data.title,
        extract: data.extract || 'No summary available.',
        url: data.content_urls?.desktop?.page,
      });
    } catch (err) {
      setWikiResult(null);
      toast(err instanceof Error ? err.message : 'Lookup failed', 'error');
    } finally {
      setWikiLoading(false);
    }
  };

  const clipToPage = (text: string) => {
    addText({
      id: makeId('txt'),
      layerId: page.activeLayerId,
      x: 80,
      y: 120,
      width: 340,
      height: 110,
      text,
      fontFamily: 'sans',
      fontSize: 13,
      color: '#1E2430',
      backgroundColor: '#EEF2FF',
      borderColor: '#C7D2FE',
      bold: false,
      italic: false,
      underline: false,
      align: 'left',
      createdAt: Date.now(),
    });
    toast('Clipped to active page', 'success');
  };

  return (
    <div className="space-y-5">
      {/* Safe Calculator */}
      <div className="p-3.5 rounded-2xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <Calculator className="w-4 h-4 text-studio-accent" /> Quick Calculator
        </div>
        <input
          value={expr}
          onChange={(e) => setExpr(e.target.value)}
          placeholder="e.g. (45 * pi) / 180"
          className="w-full px-3 py-2 rounded-xl font-mono text-xs bg-paper-50 dark:bg-studio-surface border border-black/10 dark:border-white/10 outline-none focus:ring-2 focus:ring-studio-accent"
        />
        <div className="flex items-center justify-between">
          <span className="font-mono text-lg font-bold text-studio-accent tabular-nums">
            {calcResult !== null ? Number(calcResult.toFixed(6)) : '—'}
          </span>
          {calcResult !== null && (
            <button
              onClick={() => clipToPage(`${expr} = ${Number(calcResult.toFixed(6))}`)}
              className="px-2.5 py-1 rounded-lg bg-studio-accent-soft text-studio-accent text-[11px] font-semibold"
            >
              Insert
            </button>
          )}
        </div>
        <p className="text-[10px] text-ink-subtle">Supports + − × ÷ ^ % ( ) pi e sin cos tan sqrt ln log</p>
      </div>

      {/* Wikipedia Research & Clipper */}
      <div className="p-3.5 rounded-2xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <Globe className="w-4 h-4 text-studio-accent" /> Research & Clip (Wikipedia)
        </div>
        <form onSubmit={searchWiki} className="flex gap-1.5">
          <input
            value={wikiQuery}
            onChange={(e) => setWikiQuery(e.target.value)}
            placeholder="Lookup a concept…"
            className="flex-1 px-2.5 py-1.5 rounded-lg text-xs bg-paper-50 dark:bg-studio-surface border border-black/10 dark:border-white/10"
          />
          <button type="submit" className="p-1.5 rounded-lg bg-studio-accent text-white">
            <Search className="w-4 h-4" />
          </button>
        </form>
        {wikiLoading && <p className="text-xs text-ink-subtle">Searching…</p>}
        {wikiResult && (
          <div className="space-y-2 text-xs">
            <div className="font-bold">{wikiResult.title}</div>
            <p className="text-ink-muted dark:text-slate-300 leading-relaxed">{wikiResult.extract}</p>
            <div className="flex gap-2">
              <button
                onClick={() => clipToPage(`${wikiResult.title}\n${wikiResult.extract}`)}
                className="px-2.5 py-1 rounded-lg bg-studio-accent text-white font-semibold"
              >
                Clip to Page
              </button>
              {wikiResult.url && (
                <a
                  href={wikiResult.url}
                  target="_blank"
                  rel="noreferrer"
                  className="px-2.5 py-1 rounded-lg bg-black/6 dark:bg-white/10 font-medium"
                >
                  Open Full
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* ---------------- OPTIONAL GEMINI AI ASSISTANT TAB ---------------- */
const AITab: React.FC<{ notebook: Notebook; page: NotebookPage }> = ({ notebook, page }) => {
  const { settings, setModal, addText, saveStudySet, toast } = useAppStore();
  const [question, setQuestion] = useState('');
  const [response, setResponse] = useState('');
  const [loading, setLoading] = useState(false);

  const runAction = async (mode: 'ocr' | 'summary' | 'math' | 'flashcards' | 'ask') => {
    if (!settings.geminiApiKey.trim()) {
      toast('Add your Gemini API key in Settings first', 'info');
      setModal('settings');
      return;
    }
    setLoading(true);
    setResponse('');
    try {
      const rendered = await renderFullPageToCanvas(notebook, page, { scale: 1.5, tapeMode: 'hide-all' });
      const base64 = rendered.toDataURL('image/png');
      let pdfText = '';
      if (notebook.pdfAssetKey && page.pdfPageNumber) {
        const doc = await getOrLoadPdfFromStorage(notebook.pdfAssetKey);
        if (doc) pdfText = await extractPdfPageText(doc, page.pdfPageNumber);
      }

      const promptMap = {
        ocr: 'Transcribe all handwritten and printed text from this page cleanly, preserving bullets and equations.',
        summary: `Summarize the key concepts and action items on this note page concisely.${pdfText ? `\n\nPDF text:\n${pdfText.slice(0, 3000)}` : ''}`,
        math: 'Identify any math equations or problems on this page and solve them step-by-step clearly.',
        flashcards: 'Generate 5 concise study flashcards from this page. Return ONLY valid JSON array: [{"front":"...","back":"..."}]',
        ask: `${question.trim() || 'Explain the main idea on this page.'}${pdfText ? `\n\nPDF context:\n${pdfText.slice(0, 3000)}` : ''}`,
      };

      const result = await callGemini({
        apiKey: settings.geminiApiKey,
        prompt: promptMap[mode],
        imagePngBase64: base64,
      });

      if (mode === 'flashcards') {
        const jsonMatch = result.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]) as Array<{ front: string; back: string }>;
          const newSet = {
            id: makeId('ss'),
            title: `${notebook.title} — AI Cards`,
            description: 'Generated from your note page',
            tags: notebook.tags,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            cards: parsed.map((c) => ({
              id: makeId('crd'),
              front: c.front,
              back: c.back,
              intervalDays: 0,
              easeFactor: 2.5,
              repetitions: 0,
              dueAt: Date.now() - 1000,
              createdAt: Date.now(),
            })),
          };
          await saveStudySet(newSet);
          setResponse(`Created Study Set "${newSet.title}" with ${newSet.cards.length} flashcards! Find it under Study Sets in the Library.`);
          toast('AI Flashcards saved to Study Sets', 'success');
          return;
        }
      }

      setResponse(result);
    } catch (err) {
      setResponse(`Error: ${err instanceof Error ? err.message : 'Request failed'}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold uppercase tracking-wider text-ink-subtle flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-studio-accent" /> AI Study Companion
        </h4>
        <button onClick={() => setModal('settings')} className="text-[11px] font-semibold text-studio-accent hover:underline">
          {settings.geminiApiKey ? 'Key Set' : 'Configure Key'}
        </button>
      </div>

      {!settings.geminiApiKey && (
        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-xs space-y-2">
          <p className="font-semibold text-amber-800 dark:text-amber-200">Optional Gemini API Key</p>
          <p className="text-ink-muted dark:text-slate-300 leading-relaxed">
            Bring your own Gemini key (stored locally in your browser only) to enable Handwriting → Text OCR, Summaries, Math Solver, and AI Flashcards.
          </p>
          <button
            onClick={() => setModal('settings')}
            className="px-3 py-1.5 rounded-lg bg-amber-500 text-white font-semibold"
          >
            Add API Key
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => void runAction('ocr')} disabled={loading} className="p-2.5 rounded-xl text-xs font-semibold bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 hover:border-studio-accent text-left">
          Handwriting → Text
        </button>
        <button onClick={() => void runAction('summary')} disabled={loading} className="p-2.5 rounded-xl text-xs font-semibold bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 hover:border-studio-accent text-left">
          Summarize Page
        </button>
        <button onClick={() => void runAction('math')} disabled={loading} className="p-2.5 rounded-xl text-xs font-semibold bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 hover:border-studio-accent text-left">
          Solve Math
        </button>
        <button onClick={() => void runAction('flashcards')} disabled={loading} className="p-2.5 rounded-xl text-xs font-semibold bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 hover:border-studio-accent text-left">
          Make Flashcards
        </button>
      </div>

      <div className="space-y-2">
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          rows={2}
          placeholder="Ask a question about this page…"
          className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-studio-elevated border border-black/10 dark:border-white/10 outline-none focus:ring-2 focus:ring-studio-accent resize-none"
        />
        <button
          onClick={() => void runAction('ask')}
          disabled={loading}
          className="w-full py-2 rounded-xl bg-studio-accent text-white text-xs font-semibold disabled:opacity-50"
        >
          {loading ? 'Thinking…' : 'Ask My Note'}
        </button>
      </div>

      {response && (
        <div className="p-3.5 rounded-2xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 space-y-2.5 text-xs">
          <div className="whitespace-pre-wrap leading-relaxed">{response}</div>
          <button
            onClick={() => {
              addText({
                id: makeId('txt'),
                layerId: page.activeLayerId,
                x: 80,
                y: 120,
                width: 360,
                height: 140,
                text: response,
                fontFamily: 'sans',
                fontSize: 13,
                color: '#181B22',
                backgroundColor: '#F0F9FF',
                borderColor: '#BAE6FD',
                bold: false,
                italic: false,
                underline: false,
                align: 'left',
                createdAt: Date.now(),
              });
              toast('Inserted AI response as text box', 'success');
            }}
            className="px-2.5 py-1 rounded-lg bg-studio-accent-soft text-studio-accent font-semibold"
          >
            Insert onto Page
          </button>
        </div>
      )}
    </div>
  );
};
