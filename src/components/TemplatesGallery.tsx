import React, { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { PAPER_TEMPLATES, PAPER_THEMES, renderTemplateToCanvas } from '../lib/templates';
import { useAppStore } from '../store/useAppStore';
import type { PaperTemplate, PaperTheme } from '../types';

const PreviewCanvas: React.FC<{ template: PaperTemplate; theme: PaperTheme }> = ({ template, theme }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(c.width / 820, c.height / 1094);
    renderTemplateToCanvas(ctx, 820, 1094, template, theme);
    ctx.restore();
  }, [template, theme]);
  return <canvas ref={ref} width={280} height={374} className="w-full h-full object-cover" />;
};

export const TemplatesGallery: React.FC = () => {
  const createNotebook = useAppStore((s) => s.createNotebook);
  const [paperTheme, setPaperTheme] = useState<PaperTheme>('cream');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold">Paper Templates & Planners</h3>
          <p className="text-xs text-ink-subtle mt-0.5">
            Tap any template to start a new notebook immediately.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(PAPER_THEMES) as PaperTheme[]).map((t) => (
            <button
              key={t}
              onClick={() => setPaperTheme(t)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border flex items-center gap-1.5 transition ${
                paperTheme === t
                  ? 'border-studio-accent bg-studio-accent-soft dark:bg-studio-accent/20 text-studio-accent'
                  : 'border-black/10 dark:border-white/10 bg-white dark:bg-studio-surface'
              }`}
            >
              <span
                className="w-3.5 h-3.5 rounded-full border border-black/15"
                style={{ backgroundColor: PAPER_THEMES[t].bg }}
              />
              {PAPER_THEMES[t].label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4">
        {PAPER_TEMPLATES.map((tpl) => (
          <button
            key={tpl.id}
            onClick={() =>
              void createNotebook({
                title: tpl.label,
                type: 'notebook',
                folderId: null,
                tags: [tpl.category.toLowerCase()],
                coverStyle: paperTheme === 'midnight' || paperTheme === 'slate' ? 'charcoal' : 'indigo',
                template: tpl.id,
                paperTheme,
                pageSize: 'ipad',
              })
            }
            className="group text-left bg-white dark:bg-studio-surface rounded-2xl p-2.5 border border-black/8 dark:border-white/8 shadow-sm hover:shadow-paper transition"
          >
            <div className="relative aspect-[3/4] rounded-xl overflow-hidden border border-black/8">
              <PreviewCanvas template={tpl.id} theme={paperTheme} />
              <div className="absolute inset-0 bg-studio-accent/0 group-hover:bg-studio-accent/10 transition flex items-center justify-center">
                <span className="opacity-0 group-hover:opacity-100 px-3 py-1.5 rounded-full bg-studio-accent text-white text-xs font-semibold flex items-center gap-1 shadow-md transition">
                  <Plus className="w-3.5 h-3.5" /> Use Template
                </span>
              </div>
            </div>
            <div className="pt-2.5 px-1">
              <div className="text-xs font-semibold">{tpl.label}</div>
              <div className="text-[11px] text-ink-subtle line-clamp-2 mt-0.5">{tpl.description}</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};
