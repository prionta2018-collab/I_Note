import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Bandage,
  Circle,
  Diamond,
  Eraser,
  Hand,
  Highlighter,
  Image as ImageIcon,
  Lasso,
  Mic,
  Minus,
  MousePointerClick,
  PenTool,
  Pointer,
  Ruler,
  ScanSearch,
  Shapes,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Sticker,
  Triangle,
  Type,
  Volume2,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { makeId } from '../lib/id';
import { storage } from '../lib/storage';
import type { EraserMode, PenKind, ShapeKind, TapeStyle, ToolType } from '../types';

const EXTRA_COLORS = ['#181B22', '#475569', '#2F5AF0', '#0EA5E9', '#059669', '#D97706', '#DC2626', '#E11D48', '#7C3AED', '#FFFFFF'];

export const Toolbar: React.FC = () => {
  const {
    tools,
    settings,
    recording,
    updateTools,
    updateSettings,
    setModal,
    setInspectorTab,
    addImage,
    setAllTapesRevealed,
    clearActiveLayer,
    toast,
  } = useAppStore();

  const imgInputRef = useRef<HTMLInputElement>(null);
  const [eraserPopoverOpen, setEraserPopoverOpen] = useState(false);

  const ERASER_SIZE_PRESETS = [8, 14, 22, 34, 48];

  const renderToggleSwitch = (checked: boolean, onChange: () => void, label: string) => (
    <button
      type="button"
      onClick={onChange}
      className="w-full px-3 py-2 flex items-center justify-between gap-3 text-[12px] font-medium hover:bg-white/5 transition rounded-xl"
    >
      <span className="text-left leading-tight">{label}</span>
      <span
        className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ${
          checked ? 'bg-emerald-500' : 'bg-white/20 dark:bg-white/15'
        }`}
      >
        <span
          className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-4.5 left-0.5' : 'left-0.5'
          }`}
          style={{ transform: checked ? 'translateX(16px)' : 'translateX(0)' }}
        />
      </span>
    </button>
  );

  const mainTools: Array<{ id: ToolType; icon: React.ComponentType<{ className?: string }>; label: string }> = [
    { id: 'lasso', icon: Lasso, label: 'Lasso' },
    { id: 'pen', icon: PenTool, label: 'Pen' },
    { id: 'highlighter', icon: Highlighter, label: 'Highlight' },
    { id: 'eraser', icon: Eraser, label: 'Eraser' },
    { id: 'shape', icon: Shapes, label: 'Shapes' },
    { id: 'tape', icon: Bandage, label: 'Tape' },
    { id: 'text', icon: Type, label: 'Text' },
    { id: 'laser', icon: Pointer, label: 'Laser' },
    { id: 'audio-jump', icon: Volume2, label: 'Audio Sync' },
    { id: 'pan', icon: Hand, label: 'Pan' },
  ];

  const handleImagePicked = async (file: File) => {
    const assetKey = `img:${makeId('pic')}`;
    await storage.saveBlob(assetKey, file, file.type);
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(file);
    });
    const img = new Image();
    img.src = dataUrl;
    await new Promise((r) => {
      img.onload = r;
      img.onerror = r;
    });
    const maxW = 320;
    const ratio = img.naturalWidth > 0 ? img.naturalHeight / img.naturalWidth : 0.75;
    const width = Math.min(maxW, img.naturalWidth || 240);
    const height = Math.round(width * ratio);
    const nb = useAppStore.getState().notebooks.find((n) => n.id === useAppStore.getState().activeNotebookId);
    const pg = nb?.pages.find((p) => p.id === useAppStore.getState().activePageId);
    if (!pg) return;

    addImage({
      id: makeId('img'),
      layerId: pg.activeLayerId,
      assetKey,
      dataUrl: file.size < 250_000 ? dataUrl : undefined,
      x: Math.round((pg.width - width) / 2),
      y: 160,
      width,
      height,
      rotation: 0,
      opacity: 1,
      createdAt: Date.now(),
    });
    toast('Image inserted', 'success');
  };

  const renderContextBar = () => {
    if (tools.activeTool === 'pen') {
      return (
        <div className="flex items-center gap-3 flex-wrap justify-center">
          {/* Pen nib kind */}
          <div className="flex items-center bg-black/5 dark:bg-white/8 p-0.5 rounded-xl">
            {([
              { id: 'fountain', label: 'Fountain' },
              { id: 'ballpoint', label: 'Ballpoint' },
              { id: 'brush', label: 'Brush' },
              { id: 'pencil', label: 'Pencil' },
            ] as Array<{ id: PenKind; label: string }>).map((k) => (
              <button
                key={k.id}
                onClick={() => updateTools({ penKind: k.id })}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                  tools.penKind === k.id
                    ? 'bg-white dark:bg-studio-elevated shadow-sm text-studio-accent'
                    : 'text-ink-muted hover:text-ink dark:hover:text-white'
                }`}
              >
                {k.label}
              </button>
            ))}
          </div>

          <div className="w-px h-5 bg-black/10 dark:bg-white/15" />

          {/* Color presets + picker */}
          <div className="flex items-center gap-1.5">
            {tools.penColorPresets.map((c) => (
              <button
                key={c}
                onClick={() => updateTools({ penColor: c })}
                className={`w-6 h-6 rounded-full border border-black/15 transition-transform ${
                  tools.penColor.toLowerCase() === c.toLowerCase() ? 'ring-2 ring-offset-1 ring-studio-accent scale-110' : 'hover:scale-105'
                }`}
                style={{ backgroundColor: c }}
                aria-label={`Color ${c}`}
              />
            ))}
            <label className="relative w-6 h-6 rounded-full border border-dashed border-black/25 dark:border-white/30 flex items-center justify-center cursor-pointer overflow-hidden" title="Custom color">
              <span className="text-[11px] font-bold text-ink-muted">+</span>
              <input
                type="color"
                value={tools.penColor}
                onChange={(e) => updateTools({ penColor: e.target.value })}
                className="opacity-0 absolute inset-0 cursor-pointer"
              />
            </label>
          </div>

          <div className="w-px h-5 bg-black/10 dark:bg-white/15" />

          {/* Size presets + slider */}
          <div className="flex items-center gap-1.5">
            {tools.penSizePresets.map((sz) => (
              <button
                key={sz}
                onClick={() => updateTools({ penSize: sz })}
                className={`w-7 h-7 rounded-lg flex items-center justify-center transition ${
                  Math.abs(tools.penSize - sz) < 0.2 ? 'bg-studio-accent-soft dark:bg-studio-accent/25 ring-1 ring-studio-accent' : 'hover:bg-black/5 dark:hover:bg-white/10'
                }`}
                title={`${sz}px`}
              >
                <span
                  className="rounded-full bg-ink dark:bg-white"
                  style={{ width: `${Math.min(16, sz * 2 + 2)}px`, height: `${Math.min(16, sz * 2 + 2)}px` }}
                />
              </button>
            ))}
            <input
              type="range"
              min={1}
              max={18}
              step={0.5}
              value={tools.penSize}
              onChange={(e) => updateTools({ penSize: Number(e.target.value) })}
              className="w-16 accent-studio-accent"
              title="Stroke width"
            />
          </div>

          <div className="w-px h-5 bg-black/10 dark:bg-white/15 hidden lg:block" />

          {/* Stabilizer & Hold-to-Snap & Pencil physics */}
          <div className="hidden md:flex items-center gap-2 text-[11px]">
            <label className="flex items-center gap-1 text-ink-muted">
              Smooth
              <input
                type="range"
                min={0}
                max={0.9}
                step={0.05}
                value={tools.penSmoothing}
                onChange={(e) => updateTools({ penSmoothing: Number(e.target.value) })}
                className="w-12 accent-studio-accent"
              />
            </label>
            <button
              onClick={() => updateTools({ holdToSnap: !tools.holdToSnap })}
              className={`px-2 py-1 rounded-lg font-medium flex items-center gap-1 transition ${
                tools.holdToSnap ? 'bg-studio-accent-soft text-studio-accent dark:bg-studio-accent/25 dark:text-blue-300' : 'bg-black/5 dark:bg-white/10 text-ink-muted'
              }`}
              title="Hold still at the end of a stroke to snap into a clean geometric shape"
            >
              <Sparkles className="w-3 h-3" /> Snap
            </button>
            <select
              value={tools.pencilInputMode}
              onChange={(e) => updateTools({ pencilInputMode: e.target.value as 'auto' | 'pressure' | 'velocity' })}
              className="px-2 py-1 rounded-lg bg-black/5 dark:bg-white/10 text-[11px] font-medium outline-none"
              title="Apple Pencil 1st gen uses Pressure; USB-C uses Velocity+Tilt"
            >
              <option value="auto">Pencil: Auto</option>
              <option value="pressure">1st Gen (Pressure)</option>
              <option value="velocity">USB-C (Velocity)</option>
            </select>
          </div>
        </div>
      );
    }

    if (tools.activeTool === 'highlighter') {
      return (
        <div className="flex items-center gap-3 flex-wrap justify-center">
          <div className="flex items-center gap-1.5">
            {tools.highlighterColorPresets.map((c) => (
              <button
                key={c}
                onClick={() => updateTools({ highlighterColor: c })}
                className={`w-6 h-6 rounded-full border border-black/15 ${
                  tools.highlighterColor === c ? 'ring-2 ring-offset-1 ring-studio-accent scale-110' : ''
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-ink-muted">
            Size
            <input
              type="range"
              min={8}
              max={42}
              value={tools.highlighterSize}
              onChange={(e) => updateTools({ highlighterSize: Number(e.target.value) })}
              className="w-20 accent-studio-accent"
            />
          </label>
          <button
            onClick={() => updateTools({ highlighterStraightLine: !tools.highlighterStraightLine })}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
              tools.highlighterStraightLine ? 'bg-studio-accent text-white' : 'bg-black/5 dark:bg-white/10 text-ink-muted'
            }`}
          >
            Straight Line
          </button>
        </div>
      );
    }

    if (tools.activeTool === 'eraser') {
      return (
        <div className="flex items-center gap-2.5 flex-wrap justify-center relative">
          {/* Quick 5 circular size dots (exact radius preview!) */}
          <div className="flex items-center gap-1 bg-black/5 dark:bg-white/8 px-1.5 py-1 rounded-xl">
            {ERASER_SIZE_PRESETS.map((sz) => (
              <button
                key={sz}
                onClick={() => updateTools({ eraserSize: sz })}
                className={`w-7 h-7 rounded-lg flex items-center justify-center transition border ${
                  Math.abs(tools.eraserSize - sz) < 2
                    ? 'border-rt-accent bg-studio-accent-soft dark:bg-rt-accent/20'
                    : 'border-transparent hover:bg-black/5 dark:hover:bg-white/10'
                }`}
                title={`Eraser size ${sz}px`}
              >
                <span
                  className="rounded-full bg-ink dark:bg-white"
                  style={{ width: `${Math.max(4, Math.min(18, sz * 0.36))}px`, height: `${Math.max(4, Math.min(18, sz * 0.36))}px` }}
                />
              </button>
            ))}
          </div>

          {/* Type switcher */}
          <div className="flex items-center bg-black/5 dark:bg-white/8 p-0.5 rounded-xl">
            {([
              { id: 'pixel', label: 'Pixel' },
              { id: 'trim', label: 'Trim' },
              { id: 'stroke', label: 'Stroke' },
            ] as Array<{ id: EraserMode; label: string }>).map((m) => (
              <button
                key={m.id}
                onClick={() => updateTools({ eraserMode: m.id })}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                  tools.eraserMode === m.id
                    ? 'bg-white dark:bg-studio-elevated shadow-sm text-studio-accent dark:text-rt-accent-dark'
                    : 'text-ink-muted'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Full Eraser Options Popover Trigger */}
          <button
            onClick={() => setEraserPopoverOpen((v) => !v)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition ${
              eraserPopoverOpen
                ? 'bg-rt-navy text-white dark:bg-rt-accent-dark dark:text-rt-navy'
                : 'bg-black/5 dark:bg-white/10 hover:bg-black/10'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Options
          </button>

          <button
            onClick={() => {
              if (confirm('Clear everything on the active layer?')) clearActiveLayer();
            }}
            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-500/10 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20"
          >
            Clear Layer
          </button>
        </div>
      );
    }

    if (tools.activeTool === 'shape') {
      const shapes: Array<{ id: ShapeKind; icon: React.ComponentType<{ className?: string }>; label: string }> = [
        { id: 'line', icon: Minus, label: 'Line' },
        { id: 'arrow', icon: ArrowRight, label: 'Arrow' },
        { id: 'double-arrow', icon: ArrowUpRight, label: 'Double Arrow' },
        { id: 'rect', icon: Square, label: 'Rect' },
        { id: 'rounded-rect', icon: Square, label: 'Rounded' },
        { id: 'ellipse', icon: Circle, label: 'Ellipse' },
        { id: 'triangle', icon: Triangle, label: 'Triangle' },
        { id: 'diamond', icon: Diamond, label: 'Diamond' },
        { id: 'star', icon: Star, label: 'Star' },
      ];
      return (
        <div className="flex items-center gap-2.5 flex-wrap justify-center">
          <div className="flex items-center gap-0.5 bg-black/5 dark:bg-white/8 p-0.5 rounded-xl">
            {shapes.map((sh) => {
              const Icon = sh.icon;
              return (
                <button
                  key={sh.id}
                  onClick={() => updateTools({ shapeKind: sh.id })}
                  className={`p-1.5 rounded-lg transition ${
                    tools.shapeKind === sh.id ? 'bg-studio-accent text-white' : 'text-ink-muted hover:bg-black/5'
                  }`}
                  title={sh.label}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1">
            {EXTRA_COLORS.slice(0, 6).map((c) => (
              <button
                key={c}
                onClick={() => updateTools({ shapeColor: c })}
                className={`w-5 h-5 rounded-full border border-black/15 ${
                  tools.shapeColor === c ? 'ring-2 ring-offset-1 ring-studio-accent' : ''
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          <button
            onClick={() => updateTools({ shapeFillColor: tools.shapeFillColor ? null : tools.shapeColor })}
            className={`px-2 py-1 rounded-lg text-[11px] font-semibold ${
              tools.shapeFillColor ? 'bg-studio-accent-soft text-studio-accent' : 'bg-black/5 dark:bg-white/10 text-ink-muted'
            }`}
          >
            {tools.shapeFillColor ? 'Fill: On' : 'Fill: Off'}
          </button>
          <button
            onClick={() => updateTools({ shapeDashed: !tools.shapeDashed })}
            className={`px-2 py-1 rounded-lg text-[11px] font-semibold ${
              tools.shapeDashed ? 'bg-studio-accent-soft text-studio-accent' : 'bg-black/5 dark:bg-white/10 text-ink-muted'
            }`}
          >
            Dashed
          </button>
        </div>
      );
    }

    if (tools.activeTool === 'tape') {
      const styles: Array<{ id: TapeStyle; label: string; bg: string }> = [
        { id: 'striped-indigo', label: 'Indigo', bg: '#3B5CF0' },
        { id: 'striped-mint', label: 'Mint', bg: '#10B981' },
        { id: 'solid-blue', label: 'Blue', bg: '#2563EB' },
        { id: 'solid-amber', label: 'Amber', bg: '#F59E0B' },
        { id: 'solid-rose', label: 'Rose', bg: '#E11D48' },
        { id: 'solid-slate', label: 'Slate', bg: '#475569' },
      ];
      return (
        <div className="flex items-center gap-2.5 flex-wrap justify-center text-[11px]">
          <span className="text-ink-muted">Drag across answers to mask · Tap to peek:</span>
          {styles.map((s) => (
            <button
              key={s.id}
              onClick={() => updateTools({ tapeStyle: s.id })}
              className={`w-6 h-5 rounded border border-black/15 ${
                tools.tapeStyle === s.id ? 'ring-2 ring-offset-1 ring-studio-accent' : ''
              }`}
              style={{ backgroundColor: s.bg }}
              title={s.label}
            />
          ))}
          <button
            onClick={() => setAllTapesRevealed(false)}
            className="px-2 py-1 rounded-lg bg-black/5 dark:bg-white/10 font-semibold hover:bg-black/10"
          >
            Hide All
          </button>
          <button
            onClick={() => setAllTapesRevealed(true)}
            className="px-2 py-1 rounded-lg bg-black/5 dark:bg-white/10 font-semibold hover:bg-black/10"
          >
            Reveal All
          </button>
        </div>
      );
    }

    if (tools.activeTool === 'text') {
      return (
        <div className="flex items-center gap-2.5 text-[11px]">
          <span className="text-ink-muted">Tap anywhere on the page to place a text box</span>
          <select
            value={tools.textFontFamily}
            onChange={(e) => updateTools({ textFontFamily: e.target.value as 'sans' | 'serif' | 'hand' | 'mono' })}
            className="px-2 py-1 rounded-lg bg-black/5 dark:bg-white/10 font-medium"
          >
            <option value="sans">Sans</option>
            <option value="serif">Serif</option>
            <option value="hand">Handwriting</option>
            <option value="mono">Mono</option>
          </select>
          <input
            type="number"
            min={10}
            max={64}
            value={tools.textFontSize}
            onChange={(e) => updateTools({ textFontSize: Number(e.target.value) })}
            className="w-14 px-2 py-1 rounded-lg bg-black/5 dark:bg-white/10"
          />
          <input
            type="color"
            value={tools.textColor}
            onChange={(e) => updateTools({ textColor: e.target.value })}
            className="w-6 h-6 rounded cursor-pointer"
          />
        </div>
      );
    }

    if (tools.activeTool === 'laser') {
      return (
        <div className="flex items-center gap-2.5 text-[11px]">
          <button
            onClick={() => updateTools({ laserMode: 'trail' })}
            className={`px-2.5 py-1 rounded-lg font-semibold ${tools.laserMode === 'trail' ? 'bg-rose-500 text-white' : 'bg-black/5 dark:bg-white/10'}`}
          >
            Fading Trail
          </button>
          <button
            onClick={() => updateTools({ laserMode: 'dot' })}
            className={`px-2.5 py-1 rounded-lg font-semibold ${tools.laserMode === 'dot' ? 'bg-rose-500 text-white' : 'bg-black/5 dark:bg-white/10'}`}
          >
            Presenter Dot
          </button>
          {['#EF4444', '#2F5AF0', '#10B981', '#F59E0B'].map((c) => (
            <button
              key={c}
              onClick={() => updateTools({ laserColor: c })}
              className={`w-5 h-5 rounded-full ${tools.laserColor === c ? 'ring-2 ring-offset-1 ring-ink/40' : ''}`}
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
      );
    }

    if (tools.activeTool === 'audio-jump') {
      return (
        <div className="text-[11px] text-ink-muted">
          Tap any handwritten stroke recorded during a lecture to jump straight to that moment in the audio!
        </div>
      );
    }

    if (tools.activeTool === 'lasso') {
      return (
        <div className="text-[11px] text-ink-muted">
          Circle around ink, shapes, text boxes, stickers, or tape to move, resize, recolor, duplicate, or move across layers.
        </div>
      );
    }

    return null;
  };

  const isVertical = settings.toolbarDock === 'left' || settings.toolbarDock === 'right';
  const contextBar = renderContextBar();

  return (
    <div className={`flex flex-col items-center gap-1.5 z-30 ${isVertical ? 'w-auto' : 'w-full px-3'}`}>
      <input
        ref={imgInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImagePicked(f);
          e.target.value = '';
        }}
      />

      {/* Primary glassmorphic tool bar */}
      <div
        className={`glass-panel border border-black/10 dark:border-white/12 shadow-toolbar rounded-2xl p-1 flex ${
          isVertical ? 'flex-col' : 'flex-row flex-wrap justify-center max-w-full'
        } items-center gap-0.5 thin-scroll`}
      >
        {mainTools.map((t) => {
          const Icon = t.icon;
          const active = tools.activeTool === t.id;
          return (
            <button
              key={t.id}
              onClick={() => {
                if (t.id === 'eraser' && tools.activeTool === 'eraser') {
                  setEraserPopoverOpen((v) => !v);
                } else {
                  updateTools({ activeTool: t.id });
                  setEraserPopoverOpen(false);
                }
              }}
              className={`shrink-0 px-2 py-1.5 rounded-xl flex items-center gap-1.5 text-[11px] font-semibold transition ${
                active
                  ? 'bg-studio-accent text-white dark:bg-rt-accent-dark dark:text-rt-navy shadow-sm'
                  : 'text-ink-muted dark:text-slate-300 hover:bg-black/6 dark:hover:bg-white/10'
              }`}
              title={t.id === 'eraser' ? 'Eraser (tap again for options)' : t.label}
            >
              <Icon className="w-4 h-4" />
              {!isVertical && <span className="hidden 2xl:inline">{t.label}</span>}
            </button>
          );
        })}

        <div className={`${isVertical ? 'w-6 h-px my-0.5' : 'w-px h-6 mx-0.5'} bg-black/10 dark:bg-white/12 shrink-0`} />

        {/* Insert Image */}
        <button
          onClick={() => imgInputRef.current?.click()}
          className="shrink-0 p-2 rounded-xl text-ink-muted dark:text-slate-300 hover:bg-black/6 dark:hover:bg-white/10"
          title="Insert image from Photos or camera"
        >
          <ImageIcon className="w-4 h-4" />
        </button>

        {/* Stickers / Elements */}
        <button
          onClick={() => setModal('stickers')}
          className="shrink-0 p-2 rounded-xl text-ink-muted dark:text-slate-300 hover:bg-black/6 dark:hover:bg-white/10"
          title="Stickers & Elements"
        >
          <Sticker className="w-4 h-4" />
        </button>

        {/* Ruler */}
        <button
          onClick={() => updateSettings({ showRuler: !settings.showRuler })}
          className={`shrink-0 p-2 rounded-xl transition ${
            settings.showRuler
              ? 'bg-studio-accent-soft text-studio-accent dark:bg-studio-accent/25 dark:text-blue-300'
              : 'text-ink-muted dark:text-slate-300 hover:bg-black/6 dark:hover:bg-white/10'
          }`}
          title="Toggle digital ruler"
        >
          <Ruler className="w-4 h-4" />
        </button>

        {/* Zoom Writing Box */}
        <button
          onClick={() => updateSettings({ showZoomWindow: !settings.showZoomWindow })}
          className={`shrink-0 p-2 rounded-xl transition ${
            settings.showZoomWindow
              ? 'bg-studio-accent-soft text-studio-accent dark:bg-studio-accent/25 dark:text-blue-300'
              : 'text-ink-muted dark:text-slate-300 hover:bg-black/6 dark:hover:bg-white/10'
          }`}
          title="Toggle zoom writing window"
        >
          <ScanSearch className="w-4 h-4" />
        </button>

        {/* Audio Recording Quick Button */}
        <button
          onClick={() => setInspectorTab('audio')}
          className={`shrink-0 p-2 rounded-xl transition flex items-center gap-1 ${
            recording.active
              ? 'bg-rose-500 text-white animate-pulse-rec'
              : 'text-ink-muted dark:text-slate-300 hover:bg-black/6 dark:hover:bg-white/10'
          }`}
          title="Lecture audio recording"
        >
          <Mic className="w-4 h-4" />
        </button>

        <div className={`${isVertical ? 'w-6 h-px my-0.5' : 'w-px h-6 mx-0.5'} bg-black/10 dark:bg-white/12 shrink-0`} />

        {/* Apple Pencil Only (Palm Rejection) */}
        <button
          onClick={() => {
            const next = !tools.pencilOnlyMode;
            updateTools({ pencilOnlyMode: next });
            toast(next ? 'Apple Pencil Only ON (fingers scroll & pan)' : 'Touch drawing enabled', 'info');
          }}
          className={`shrink-0 px-2 py-2 rounded-xl flex items-center gap-1 text-[11px] font-semibold transition ${
            tools.pencilOnlyMode
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/40'
              : 'text-ink-muted dark:text-slate-300 hover:bg-black/6 dark:hover:bg-white/10'
          }`}
          title="Palm rejection: draw only with Apple Pencil; fingers pan and zoom"
        >
          <MousePointerClick className="w-4 h-4" />
          {!isVertical && <span className="hidden lg:inline">{tools.pencilOnlyMode ? 'Pencil' : 'Touch'}</span>}
        </button>
      </div>

      {/* Contextual Secondary Strip */}
      {contextBar && !isVertical && (
        <div className="glass-panel border border-black/8 dark:border-white/10 shadow-sm rounded-2xl px-3.5 py-1.5 max-w-full overflow-x-auto thin-scroll animate-fade-in-up">
          {contextBar}
        </div>
      )}

      {/* Rich Eraser Tool Popover (Size Circles + Pixel/Trim/Stroke + Toggles) */}
      {eraserPopoverOpen && tools.activeTool === 'eraser' && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setEraserPopoverOpen(false)} />
          <div
            style={{ backgroundColor: 'rgba(24, 27, 34, 0.96)' }}
            className="fixed top-28 left-1/2 -translate-x-1/2 z-50 w-[308px] rounded-3xl text-white border border-white/15 shadow-popover backdrop-blur-2xl p-4 space-y-4 animate-fade-in-up"
          >
            <div className="flex items-center justify-between">
              <button
                onClick={() =>
                  updateTools({
                    eraserSize: 22,
                    eraserMode: 'pixel',
                    eraserHighlightOnly: false,
                    eraserAutoRevert: false,
                    eraserEraseShapes: true,
                    eraserEraseTapes: false,
                  })
                }
                className="px-3 py-1 rounded-full bg-white/10 hover:bg-white/18 text-xs font-semibold transition"
              >
                Reset
              </button>
              <h4 className="text-sm font-bold tracking-tight">Eraser Tool</h4>
              <button
                onClick={() => setEraserPopoverOpen(false)}
                className="px-2.5 py-1 rounded-full text-xs text-white/70 hover:text-white"
              >
                Done
              </button>
            </div>

            {/* 5 Circular Size Presets */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] text-white/65 font-medium">
                <span>Size</span>
                <span className="font-mono tabular-nums">{tools.eraserSize}px</span>
              </div>
              <div className="grid grid-cols-5 gap-2">
                {ERASER_SIZE_PRESETS.map((sz) => {
                  const active = Math.abs(tools.eraserSize - sz) < 2;
                  return (
                    <button
                      key={sz}
                      onClick={() => updateTools({ eraserSize: sz })}
                      className={`h-11 rounded-xl flex items-center justify-center border-2 transition ${
                        active ? 'border-blue-400 bg-white/10' : 'border-transparent hover:bg-white/8'
                      }`}
                    >
                      <span
                        className="rounded-full bg-white"
                        style={{ width: `${Math.max(5, Math.min(26, sz * 0.54))}px`, height: `${Math.max(5, Math.min(26, sz * 0.54))}px` }}
                      />
                    </button>
                  );
                })}
              </div>
              <input
                type="range"
                min={6}
                max={64}
                value={tools.eraserSize}
                onChange={(e) => updateTools({ eraserSize: Number(e.target.value) })}
                className="w-full accent-blue-400"
              />
            </div>

            {/* 3 Eraser Type Cards */}
            <div className="space-y-2">
              <div className="text-[11px] text-white/65 font-medium">Eraser Type</div>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: 'pixel', label: 'Pixel', icon: '◐' },
                  { id: 'trim', label: 'Trim', icon: '✂' },
                  { id: 'stroke', label: 'Stroke', icon: '╱' },
                ] as Array<{ id: EraserMode; label: string; icon: string }>).map((m) => {
                  const active = tools.eraserMode === m.id;
                  return (
                    <button
                      key={m.id}
                      onClick={() => updateTools({ eraserMode: m.id })}
                      className={`py-3 rounded-2xl border-2 flex flex-col items-center gap-1.5 transition ${
                        active ? 'border-blue-400 bg-white/12' : 'border-white/8 bg-white/5 hover:bg-white/10'
                      }`}
                    >
                      <span className="w-8 h-8 rounded-full border border-dashed border-amber-200/80 bg-amber-100/20 flex items-center justify-center text-sm font-bold">
                        {m.icon}
                      </span>
                      <span className="text-[11px] font-semibold">{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Options Switches */}
            <div className="space-y-1 pt-1 border-t border-white/10">
              <div className="text-[11px] text-white/65 font-medium px-1 mb-1">Options</div>
              <div className="rounded-2xl bg-white/6 divide-y divide-white/8 overflow-hidden">
                {renderToggleSwitch(
                  tools.eraserHighlightOnly,
                  () => updateTools({ eraserHighlightOnly: !tools.eraserHighlightOnly }),
                  'Erase Highlight Only'
                )}
                {renderToggleSwitch(
                  tools.eraserAutoRevert,
                  () => updateTools({ eraserAutoRevert: !tools.eraserAutoRevert }),
                  'Auto-select Previous Tool'
                )}
                {renderToggleSwitch(
                  tools.eraserEraseShapes,
                  () => updateTools({ eraserEraseShapes: !tools.eraserEraseShapes }),
                  'Erase Shapes'
                )}
                {renderToggleSwitch(
                  tools.eraserEraseTapes,
                  () => updateTools({ eraserEraseTapes: !tools.eraserEraseTapes }),
                  'Erase Tapes'
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
