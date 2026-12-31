import React, { useRef, useState } from 'react';
import { Trash2, Upload, X } from 'lucide-react';
import { BUILTIN_STICKERS, stickerToDataUrl } from '../lib/stickers';
import { useAppStore } from '../store/useAppStore';
import { makeId } from '../lib/id';

export const StickerPicker: React.FC = () => {
  const {
    activeModal,
    setModal,
    customStickers,
    addCustomSticker,
    deleteCustomSticker,
    addImage,
    notebooks,
    activeNotebookId,
    activePageId,
    toast,
  } = useAppStore();

  const [category, setCategory] = useState<string>('All');
  const fileRef = useRef<HTMLInputElement>(null);

  if (activeModal !== 'stickers') return null;

  const categories = ['All', 'Badges', 'Notes', 'Arrows', 'Study', 'Washi', 'My Elements'];
  const nb = notebooks.find((n) => n.id === activeNotebookId);
  const pg = nb?.pages.find((p) => p.id === activePageId);

  const insertSticker = (dataUrl: string, width: number, height: number) => {
    if (!pg) return;
    addImage({
      id: makeId('stk'),
      layerId: pg.activeLayerId,
      assetKey: `sticker:${makeId('s')}`,
      dataUrl,
      isSticker: true,
      x: Math.round((pg.width - width) / 2),
      y: 220,
      width,
      height,
      rotation: 0,
      opacity: 1,
      createdAt: Date.now(),
    });
    setModal(null);
    toast('Sticker added to page', 'success');
  };

  const handleUploadCustom = async (file: File) => {
    const dataUrl = await new Promise<string>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.readAsDataURL(file);
    });
    const img = new Image();
    img.src = dataUrl;
    await new Promise((r) => {
      img.onload = r;
      img.onerror = r;
    });
    const w = Math.min(180, img.naturalWidth || 120);
    const h = Math.round(w * ((img.naturalHeight || 120) / (img.naturalWidth || 120)));
    await addCustomSticker({
      id: makeId('cst'),
      name: file.name.replace(/\.[^.]+$/, ''),
      dataUrl,
      width: w,
      height: h,
      createdAt: Date.now(),
    });
    setCategory('My Elements');
    toast('Saved to My Elements', 'success');
  };

  const filteredBuiltin =
    category === 'My Elements'
      ? []
      : BUILTIN_STICKERS.filter((s) => category === 'All' || s.category === category);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-fade-in-up">
      <div className="w-full max-w-2xl max-h-[82vh] flex flex-col bg-paper-50 dark:bg-studio-surface rounded-3xl border border-black/10 dark:border-white/10 shadow-popover overflow-hidden">
        <div className="px-5 py-4 flex items-center justify-between border-b border-black/8 dark:border-white/8">
          <h3 className="text-base font-bold">Stickers & Elements</h3>
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/svg+xml,image/webp,image/jpeg"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadCustom(f);
                e.target.value = '';
              }}
            />
            <button
              onClick={() => fileRef.current?.click()}
              className="px-3 py-1.5 rounded-full text-xs font-semibold bg-studio-accent text-white flex items-center gap-1"
            >
              <Upload className="w-3.5 h-3.5" /> Add Custom
            </button>
            <button onClick={() => setModal(null)} className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-5 pt-3 flex gap-1.5 overflow-x-auto thin-scroll">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setCategory(cat)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition ${
                category === cat
                  ? 'bg-studio-accent text-white'
                  : 'bg-black/5 dark:bg-white/8 text-ink-muted hover:bg-black/10'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll p-5 grid grid-cols-3 sm:grid-cols-4 gap-3">
          {(category === 'All' || category === 'My Elements') &&
            customStickers.map((cs) => (
              <div
                key={cs.id}
                className="group relative p-3 rounded-2xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 flex flex-col items-center gap-1.5 cursor-pointer hover:ring-2 hover:ring-studio-accent transition"
                onClick={() => insertSticker(cs.dataUrl, cs.width, cs.height)}
              >
                <img src={cs.dataUrl} alt={cs.name} className="h-16 object-contain" />
                <span className="text-[11px] font-medium truncate w-full text-center">{cs.name}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    void deleteCustomSticker(cs.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 absolute top-1.5 right-1.5 p-1 rounded-full bg-rose-500 text-white"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}

          {filteredBuiltin.map((s) => {
            const url = stickerToDataUrl(s.svg);
            return (
              <button
                key={s.id}
                onClick={() => insertSticker(url, s.width, s.height)}
                className="p-3 rounded-2xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 flex flex-col items-center gap-1.5 hover:ring-2 hover:ring-studio-accent transition"
              >
                <img src={url} alt={s.name} className="h-16 object-contain" />
                <span className="text-[11px] font-medium truncate w-full text-center">{s.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
