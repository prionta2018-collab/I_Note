import React, { useEffect, useState } from 'react';
import { Download, FileJson, FileText, Image as ImageIcon, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { exportNotebookToPdf, renderFullPageToCanvas } from '../lib/pdfService';

export const ExportModal: React.FC = () => {
  const { activeModal, setModal, notebooks, activeNotebookId, activePageId, toast } = useAppStore();
  const notebook = notebooks.find((n) => n.id === activeNotebookId);
  const activePage = notebook?.pages.find((p) => p.id === activePageId);

  const [tapeMode, setTapeMode] = useState<'respect' | 'show-all' | 'hide-all'>('respect');
  const [pageScope, setPageScope] = useState<'all' | 'current'>('all');
  const [selectedLayers, setSelectedLayers] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);

  // Reset stale layer selection whenever modal opens or target notebook/page changes
  useEffect(() => {
    if (activeModal === 'export') {
      setSelectedLayers(null);
    }
  }, [activeModal, activeNotebookId, activePageId]);

  if (activeModal !== 'export' || !notebook || !activePage) return null;

  const layersSet =
    selectedLayers ?? new Set(activePage.layers.filter((l) => l.visible && l.includeInExport).map((l) => l.id));

  const toggleLayer = (id: string) => {
    const next = new Set(layersSet);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedLayers(next);
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportPdf = async () => {
    setBusy(true);
    try {
      // Only filter by current page's layer IDs when exporting the current page;
      // multi-page exports use each page's own visible + includeInExport flags!
      const blob = await exportNotebookToPdf(notebook, {
        pageIds: pageScope === 'current' ? [activePage.id] : undefined,
        layerFilter: pageScope === 'current' && selectedLayers ? layersSet : undefined,
        tapeMode,
        scale: 2,
      });
      triggerDownload(blob, `${notebook.title.replace(/[^\w\-]+/g, '_')}.pdf`);
      toast('PDF exported successfully', 'success');
      setModal(null);
    } catch (err) {
      toast(`PDF export failed: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExportPng = async () => {
    setBusy(true);
    try {
      const canvas = await renderFullPageToCanvas(notebook, activePage, {
        scale: 2.5,
        layerFilter: selectedLayers ? layersSet : undefined,
        tapeMode,
      });
      canvas.toBlob((blob) => {
        if (blob) {
          triggerDownload(blob, `${notebook.title.replace(/[^\w\-]+/g, '_')}_page.png`);
          toast('PNG image exported', 'success');
        }
        setBusy(false);
        setModal(null);
      }, 'image/png');
    } catch {
      setBusy(false);
      toast('PNG export failed', 'error');
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(notebook, null, 2)], { type: 'application/json' });
    triggerDownload(blob, `${notebook.title.replace(/[^\w\-]+/g, '_')}.inote.json`);
    toast('Editable .inote.json backup saved', 'success');
    setModal(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm animate-fade-in-up">
      <div className="w-full max-w-md bg-paper-50 dark:bg-studio-surface rounded-3xl border border-black/10 dark:border-white/10 shadow-popover overflow-hidden">
        <div className="px-5 py-4 flex items-center justify-between border-b border-black/8 dark:border-white/8">
          <h3 className="text-base font-bold">Export "{notebook.title}"</h3>
          <button onClick={() => setModal(null)} className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-xs">
          {/* Page scope */}
          <div>
            <label className="font-semibold text-ink-muted block mb-2">Pages</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setPageScope('all')}
                className={`py-2 rounded-xl border font-semibold ${pageScope === 'all' ? 'border-studio-accent bg-studio-accent-soft text-studio-accent' : 'border-black/10 dark:border-white/10'}`}
              >
                All Pages ({notebook.pages.length})
              </button>
              <button
                onClick={() => setPageScope('current')}
                className={`py-2 rounded-xl border font-semibold ${pageScope === 'current' ? 'border-studio-accent bg-studio-accent-soft text-studio-accent' : 'border-black/10 dark:border-white/10'}`}
              >
                Current Page Only
              </button>
            </div>
          </div>

          {/* Study Tape handling */}
          <div>
            <label className="font-semibold text-ink-muted block mb-2">Study Tape Strips</label>
            <div className="grid grid-cols-3 gap-1.5">
              {([
                { id: 'respect', label: 'Current' },
                { id: 'show-all', label: 'Cover All' },
                { id: 'hide-all', label: 'Remove All' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => setTapeMode(opt.id)}
                  className={`py-2 rounded-xl border font-medium ${tapeMode === opt.id ? 'border-studio-accent bg-studio-accent-soft text-studio-accent' : 'border-black/10 dark:border-white/10'}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Layer Selection */}
          <div>
            <label className="font-semibold text-ink-muted block mb-2">
              {pageScope === 'current' ? 'Layers on Current Page' : 'Layers (uses each page’s Export PDF setting)'}
            </label>
            <div className={`space-y-1.5 max-h-32 overflow-y-auto thin-scroll ${pageScope === 'all' ? 'opacity-55 pointer-events-none' : ''}`}>
              {activePage.layers.map((l) => (
                <label key={l.id} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={layersSet.has(l.id)}
                    onChange={() => toggleLayer(l.id)}
                    className="accent-studio-accent"
                  />
                  <span className="font-medium">{l.name}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Export Format Buttons */}
          <div className="space-y-2 pt-1">
            <button
              disabled={busy}
              onClick={() => void handleExportPdf()}
              className="w-full py-2.5 rounded-xl bg-studio-accent hover:bg-studio-accent-hover text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <FileText className="w-4 h-4" />
              {busy ? 'Rendering PDF…' : 'Export Flattened PDF'}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                disabled={busy}
                onClick={() => void handleExportPng()}
                className="py-2 rounded-xl bg-white dark:bg-studio-elevated border border-black/10 dark:border-white/10 font-semibold flex items-center justify-center gap-1.5"
              >
                <ImageIcon className="w-3.5 h-3.5" /> Current PNG
              </button>
              <button
                onClick={handleExportJson}
                className="py-2 rounded-xl bg-white dark:bg-studio-elevated border border-black/10 dark:border-white/10 font-semibold flex items-center justify-center gap-1.5"
              >
                <FileJson className="w-3.5 h-3.5" /> Backup .json
              </button>
            </div>
            <p className="text-[10px] text-ink-subtle text-center flex items-center justify-center gap-1 pt-1">
              <Download className="w-3 h-3" /> Everything renders directly on-device with zero uploads.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
