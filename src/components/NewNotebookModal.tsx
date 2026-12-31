import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Layers, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  COVER_STYLES,
  PAGE_SIZES,
  PAPER_TEMPLATES,
  PAPER_THEMES,
  renderTemplateToCanvas,
} from '../lib/templates';
import type { CoverStyle, DocumentType, PageSizePreset, PaperTemplate, PaperTheme } from '../types';
import { parseTagInput } from '../lib/id';

const TemplateThumb: React.FC<{ template: PaperTemplate; theme: PaperTheme }> = ({ template, theme }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(c.width / 410, c.height / 547);
    renderTemplateToCanvas(ctx, 410, 547, template, theme);
    ctx.restore();
  }, [template, theme]);
  return <canvas ref={ref} width={160} height={214} className="w-full h-full object-cover rounded-lg" />;
};

export const NewNotebookModal: React.FC = () => {
  const { activeModal, setModal, createNotebook, folders, libraryFilter } = useAppStore();
  const [title, setTitle] = useState('Untitled Note');
  const [type, setType] = useState<DocumentType>('notebook');
  const [coverStyle, setCoverStyle] = useState<CoverStyle>('indigo');
  const [template, setTemplate] = useState<PaperTemplate>('ruled-college');
  const [paperTheme, setPaperTheme] = useState<PaperTheme>('white');
  const [pageSize, setPageSize] = useState<PageSizePreset>('ipad');
  const [folderId, setFolderId] = useState<string | null>(
    libraryFilter.kind === 'folder' ? libraryFilter.folderId : null
  );
  const [tagInput, setTagInput] = useState('');

  // Reset folder & defaults whenever the New Document modal opens so notes created inside a folder land there!
  useEffect(() => {
    if (activeModal === 'new-notebook') {
      setFolderId(libraryFilter.kind === 'folder' ? libraryFilter.folderId : null);
    }
  }, [activeModal, libraryFilter]);

  if (activeModal !== 'new-notebook') return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const tags = tagInput
      .split(',')
      .map(parseTagInput)
      .filter(Boolean);
    await createNotebook({
      title: title.trim() || 'Untitled Note',
      type,
      folderId,
      tags,
      coverStyle,
      template,
      paperTheme,
      pageSize,
    });
    setTitle('Untitled Note');
    setTagInput('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm animate-fade-in-up">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-paper-50 dark:bg-studio-surface rounded-3xl shadow-popover border border-black/10 dark:border-white/10 overflow-hidden">
        <div className="px-6 py-4 flex items-center justify-between border-b border-black/8 dark:border-white/8">
          <h2 className="text-lg font-bold tracking-tight">Create New Document</h2>
          <button
            onClick={() => setModal(null)}
            className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto thin-scroll p-6 space-y-6">
          {/* Document type */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setType('notebook')}
              className={`p-3.5 rounded-2xl border flex items-center gap-3 text-left transition ${
                type === 'notebook'
                  ? 'border-studio-accent bg-studio-accent-soft dark:bg-studio-accent/20'
                  : 'border-black/10 dark:border-white/10 hover:bg-black/3'
              }`}
            >
              <BookOpen className="w-5 h-5 text-studio-accent" />
              <div>
                <div className="text-sm font-semibold">Notebook</div>
                <div className="text-[11px] text-ink-subtle">Paginated paper for lectures & planners</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setType('whiteboard')}
              className={`p-3.5 rounded-2xl border flex items-center gap-3 text-left transition ${
                type === 'whiteboard'
                  ? 'border-studio-accent bg-studio-accent-soft dark:bg-studio-accent/20'
                  : 'border-black/10 dark:border-white/10 hover:bg-black/3'
              }`}
            >
              <Layers className="w-5 h-5 text-studio-accent" />
              <div>
                <div className="text-sm font-semibold">Infinite Whiteboard</div>
                <div className="text-[11px] text-ink-subtle">Wide canvas for mind maps & brainstorming</div>
              </div>
            </button>
          </div>

          {/* Title, folder, tags */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold text-ink-muted block mb-1.5">Title</label>
              <input
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-studio-elevated border border-black/10 dark:border-white/10 text-sm outline-none focus:ring-2 focus:ring-studio-accent"
                placeholder="e.g. Organic Chemistry — Week 4"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-ink-muted block mb-1.5">Folder</label>
              <select
                value={folderId ?? ''}
                onChange={(e) => setFolderId(e.target.value || null)}
                className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-studio-elevated border border-black/10 dark:border-white/10 text-sm outline-none focus:ring-2 focus:ring-studio-accent"
              >
                <option value="">No Folder</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-ink-muted block mb-1.5">Tags (comma separated, supports nested #a/b)</label>
              <input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                placeholder="physics/optics, exam"
                className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-studio-elevated border border-black/10 dark:border-white/10 text-sm outline-none focus:ring-2 focus:ring-studio-accent"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-ink-muted block mb-1.5">Page Size</label>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(PAGE_SIZES) as PageSizePreset[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setPageSize(sz)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                      pageSize === sz
                        ? 'bg-studio-accent text-white border-studio-accent'
                        : 'bg-white dark:bg-studio-elevated border-black/10 dark:border-white/10'
                    }`}
                  >
                    {PAGE_SIZES[sz].label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Cover & Paper Color */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div>
              <label className="text-xs font-semibold text-ink-muted block mb-2">Notebook Cover</label>
              <div className="flex flex-wrap gap-2.5">
                {(Object.keys(COVER_STYLES) as CoverStyle[]).map((ck) => (
                  <button
                    key={ck}
                    type="button"
                    onClick={() => setCoverStyle(ck)}
                    title={COVER_STYLES[ck].label}
                    className={`w-10 h-12 rounded-lg shadow-sm transition-transform ${
                      coverStyle === ck ? 'ring-2 ring-offset-2 ring-studio-accent scale-105' : 'hover:scale-105'
                    }`}
                    style={{ background: COVER_STYLES[ck].bg }}
                  />
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-ink-muted block mb-2">Paper Color</label>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(PAPER_THEMES) as PaperTheme[]).map((tk) => (
                  <button
                    key={tk}
                    type="button"
                    onClick={() => setPaperTheme(tk)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-2 transition ${
                      paperTheme === tk
                        ? 'border-studio-accent ring-2 ring-studio-accent/25'
                        : 'border-black/10 dark:border-white/10'
                    }`}
                  >
                    <span
                      className="w-4 h-4 rounded-full border border-black/15"
                      style={{ backgroundColor: PAPER_THEMES[tk].bg }}
                    />
                    {PAPER_THEMES[tk].label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Template Grid */}
          <div>
            <label className="text-xs font-semibold text-ink-muted block mb-2.5">Paper Template</label>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
              {PAPER_TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTemplate(t.id)}
                  className={`flex flex-col items-center gap-1.5 p-1.5 rounded-xl border transition ${
                    template === t.id
                      ? 'border-studio-accent bg-studio-accent-soft dark:bg-studio-accent/20 ring-2 ring-studio-accent/20'
                      : 'border-black/8 dark:border-white/8 hover:bg-black/3'
                  }`}
                >
                  <div className="w-full aspect-[3/4] rounded-lg overflow-hidden border border-black/10 bg-white">
                    <TemplateThumb template={t.id} theme={paperTheme} />
                  </div>
                  <span className="text-[11px] font-medium truncate w-full text-center">{t.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setModal(null)}
              className="px-4 py-2 rounded-full text-sm font-medium hover:bg-black/5 dark:hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-6 py-2 rounded-full text-sm font-semibold bg-studio-accent hover:bg-studio-accent-hover text-white shadow-sm"
            >
              Create {type === 'whiteboard' ? 'Whiteboard' : 'Notebook'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
