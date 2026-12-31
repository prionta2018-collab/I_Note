import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Bandage,
  Brush,
  Circle,
  Diamond,
  Eraser,
  Feather,
  GripHorizontal,
  GripVertical,
  Hand,
  Highlighter,
  Image as ImageIcon,
  Lasso,
  Mic,
  Minus,
  MousePointerClick,
  Pen,
  Pencil,
  PenTool,
  Pointer,
  Ruler,
  ScanSearch,
  Shapes,
  SlidersHorizontal,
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
import type { EraserMode, PenKind, ShapeKind, TapeStyle, ToolbarDock, ToolType } from '../types';

const PEN_SIZE_PRESETS = [
  { px: 1.5, label: '1.5px' },
  { px: 2.5, label: '2.5px' },
  { px: 4, label: '4px' },
  { px: 6.5, label: '6.5px' },
  { px: 10, label: '10px' },
];

const HIGHLIGHT_SIZE_PRESETS = [
  { px: 10, label: 'Thin' },
  { px: 16, label: 'Med' },
  { px: 22, label: 'Bold' },
  { px: 30, label: 'Wide' },
  { px: 40, label: 'XL' },
];

const ERASER_SIZE_PRESETS = [8, 14, 22, 34, 48];
const EXTRA_COLORS = ['#181B22', '#475569', '#2F5AF0', '#0EA5E9', '#059669', '#D97706', '#DC2626', '#E11D48', '#7C3AED', '#FFFFFF'];

const POPOVER_TOOLS: ToolType[] = ['pen', 'highlighter', 'eraser', 'shape', 'tape', 'text', 'laser'];
const DOCK_LABELS: Record<ToolbarDock, string> = {
  top: 'Top',
  bottom: 'Bottom',
  left: 'Left',
  right: 'Right',
};

function formatPx(value: number): string {
  return `${value % 1 === 0 ? value : value.toFixed(1)}px`;
}

function resolveDropEdge(
  clientX: number,
  clientY: number,
  startX: number,
  startY: number,
  currentDock: ToolbarDock
): ToolbarDock {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const dx = clientX - startX;
  const dy = clientY - startY;
  const dist = Math.hypot(dx, dy);

  const edgeDistances: Array<{ edge: ToolbarDock; d: number }> = [
    { edge: 'top', d: Math.max(0, clientY - 52) },
    { edge: 'bottom', d: Math.max(0, vh - clientY) },
    { edge: 'left', d: Math.max(0, clientX) },
    { edge: 'right', d: Math.max(0, vw - clientX) },
  ];
  edgeDistances.sort((a, b) => a.d - b.d);
  const nearest = edgeDistances[0];

  // Snap right into an outer edge zone once near it (unless staying on same dock after a purposeful swipe away)
  if (nearest.d < 105 && (nearest.edge !== currentDock || dist < 48)) {
    return nearest.edge;
  }
  // Quick short swipe/flick toward any direction from the current dock
  if (dist >= 32) {
    if (Math.abs(dx) >= Math.abs(dy)) {
      return dx < 0 ? 'left' : 'right';
    }
    return dy < 0 ? 'top' : 'bottom';
  }
  return currentDock;
}

interface DragDockState {
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
  targetEdge: ToolbarDock;
}

interface PopoverCoords {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
  transformOrigin: string;
  closedTransform: string;
  openTransform: string;
}

function computePopoverCoords(dock: ToolbarDock, railRect: DOMRect | null): PopoverCoords {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const popW = Math.min(308, vw - 24);

  if (dock === 'left') {
    const left = Math.min(vw - popW - 12, (railRect?.right ?? 64) + 12);
    const top = Math.max(58, Math.min(vh - 380, railRect?.top ?? 68));
    return {
      left,
      top,
      transformOrigin: 'left top',
      closedTransform: 'translate3d(-14px, 0, 0) scale(0.94)',
      openTransform: 'translate3d(0, 0, 0) scale(1)',
    };
  }
  if (dock === 'right') {
    const right = Math.min(vw - popW - 12, vw - (railRect?.left ?? vw - 64) + 12);
    const top = Math.max(58, Math.min(vh - 380, railRect?.top ?? 68));
    return {
      right,
      top,
      transformOrigin: 'right top',
      closedTransform: 'translate3d(14px, 0, 0) scale(0.94)',
      openTransform: 'translate3d(0, 0, 0) scale(1)',
    };
  }
  if (dock === 'bottom') {
    const bottom = Math.max(72, vh - (railRect?.top ?? vh - 64) + 12);
    return {
      left: vw / 2,
      bottom,
      transformOrigin: 'center bottom',
      closedTransform: 'translate(-50%, 14px) scale(0.94)',
      openTransform: 'translate(-50%, 0) scale(1)',
    };
  }
  const top = Math.max(66, Math.min(vh - 340, (railRect?.bottom ?? 108) + 12));
  return {
    left: vw / 2,
    top,
    transformOrigin: 'center top',
    closedTransform: 'translate(-50%, -14px) scale(0.94)',
    openTransform: 'translate(-50%, 0) scale(1)',
  };
}

export const Toolbar: React.FC<{ dock?: ToolbarDock }> = ({ dock }) => {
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
  const railRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const [popoverOpen, setPopoverOpen] = useState(false);
  const [renderedTool, setRenderedTool] = useState<ToolType | null>(null);
  const [popoverShown, setPopoverShown] = useState(false);
  const [popoverCoords, setPopoverCoords] = useState<PopoverCoords | null>(null);
  const [penTab, setPenTab] = useState<'tip' | 'settings'>('tip');
  const [dragDock, setDragDock] = useState<DragDockState | null>(null);
  const [settling, setSettling] = useState(false);

  const effectiveDock = dock ?? settings.toolbarDock;
  const isVertical = effectiveDock === 'left' || effectiveDock === 'right';
  const prevDockRef = useRef<ToolbarDock>(effectiveDock);

  // Brief settle spring when toolbar switches dock edge
  useEffect(() => {
    if (prevDockRef.current !== effectiveDock) {
      prevDockRef.current = effectiveDock;
      setSettling(true);
      const t = window.setTimeout(() => setSettling(false), 280);
      return () => window.clearTimeout(t);
    }
  }, [effectiveDock]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const openPopoverFor = (tool: ToolType) => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const rect = railRef.current?.getBoundingClientRect() ?? null;
    setPopoverCoords(computePopoverCoords(effectiveDock, rect));
    setRenderedTool(tool);
    setPopoverOpen(true);
    setPopoverShown(false);
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = window.requestAnimationFrame(() => {
        setPopoverShown(true);
        rafRef.current = null;
      });
    });
  };

  const closePopover = () => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setPopoverOpen(false);
    setPopoverShown(false);
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      setRenderedTool(null);
      closeTimerRef.current = null;
    }, 240);
  };

  const handleDockPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if browser declines capture
    }
    setDragDock({
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      active: false,
      targetEdge: effectiveDock,
    });
  };

  const handleDockPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragDock || dragDock.pointerId !== e.pointerId) return;
    e.preventDefault();
    const dist = Math.hypot(e.clientX - dragDock.startX, e.clientY - dragDock.startY);
    const active = dragDock.active || dist > 16;
    if (active && popoverOpen) closePopover();
    const targetEdge = active
      ? resolveDropEdge(e.clientX, e.clientY, dragDock.startX, dragDock.startY, effectiveDock)
      : effectiveDock;
    setDragDock({
      ...dragDock,
      x: e.clientX,
      y: e.clientY,
      active,
      targetEdge,
    });
  };

  const handleDockPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragDock || dragDock.pointerId !== e.pointerId) return;
    e.preventDefault();
    const finalState = dragDock;
    setDragDock(null);
    if (finalState.active && finalState.targetEdge !== effectiveDock) {
      updateSettings({ toolbarDock: finalState.targetEdge, toolbarDockPinned: true });
      toast(`Toolbar moved to ${DOCK_LABELS[finalState.targetEdge]}`, 'info');
    } else if (!finalState.active) {
      toast('Drag handle toward any edge to move toolbar', 'info');
    }
  };

  const handleDockPointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragDock && dragDock.pointerId === e.pointerId) {
      setDragDock(null);
    }
  };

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

  const renderToggleSwitch = (checked: boolean, onChange: () => void, label: string) => (
    <button
      type="button"
      onClick={onChange}
      className="w-full px-3 py-2.5 flex items-center justify-between gap-3 text-[12px] font-medium hover:bg-white/6 transition"
    >
      <span className="text-left leading-tight text-white/90">{label}</span>
      <span
        className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ${
          checked ? 'bg-emerald-500' : 'bg-white/20'
        }`}
      >
        <span
          className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform"
          style={{ transform: checked ? 'translateX(16px)' : 'translateX(0)' }}
        />
      </span>
    </button>
  );

  // Real pixel readout matching I_Note's stroke slider 1-to-1
  const penPxLabel = formatPx(tools.penSize);

  // Keep very dark ink colors (like #181B22) clearly visible as crisp white inside the dark preview card
  const previewStrokeColor = (() => {
    const hex = tools.penColor.replace('#', '');
    if (hex.length !== 6) return tools.penColor;
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum < 0.22 ? '#F8FAFC' : tools.penColor;
  })();

  const renderPopoverBody = (popoverTool: ToolType) => {
    /* ---------- PEN TOOL POPOVER ---------- */
    if (popoverTool === 'pen') {
      const nibs: Array<{ id: PenKind; label: string; icon: React.ComponentType<{ className?: string }> }> = [
        { id: 'ballpoint', label: 'Ballpoint', icon: Pen },
        { id: 'fountain', label: 'Fountain', icon: Feather },
        { id: 'brush', label: 'Brush', icon: Brush },
        { id: 'pencil', label: 'Pencil', icon: Pencil },
      ];
      return (
        <div key="pop-pen" className="space-y-4 animate-popover-content">
          <div className="flex items-center justify-between">
            <span className="w-10" />
            <h4 className="text-sm font-bold tracking-tight">Pen Tool</h4>
            <button
              onClick={closePopover}
              className="px-2 py-0.5 rounded-full text-xs text-white/65 hover:text-white transition"
            >
              Done
            </button>
          </div>

          {penTab === 'tip' ? (
            <div key="pen-tip" className="space-y-4 animate-popover-content">
              {/* Live Wavy Stroke Preview (reflects exact px width & ink density!) */}
              <div className="h-16 rounded-2xl bg-white/8 border border-white/10 flex items-center justify-center px-6">
                <svg viewBox="0 0 220 50" className="w-full h-11 overflow-visible">
                  <path
                    d="M16 32 C 46 6, 76 44, 118 28 C 150 15, 178 36, 204 16"
                    fill="none"
                    stroke={previewStrokeColor}
                    strokeWidth={Math.max(1.2, Math.min(18, tools.penSize))}
                    strokeOpacity={tools.penKind === 'pencil' ? tools.penOpacity * 0.78 : tools.penOpacity}
                    strokeLinecap="round"
                    strokeDasharray={tools.penKind === 'pencil' ? '1 0.4' : undefined}
                  />
                </svg>
              </div>

              {/* Circular Nib Selector */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-white/65">Pen</span>
                  <button
                    onClick={() => setPenTab('settings')}
                    className="p-1 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition"
                    title="Pen settings"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-2.5">
                  {nibs.map((n) => {
                    const Icon = n.icon;
                    const active = tools.penKind === n.id;
                    return (
                      <button
                        key={n.id}
                        onClick={() => updateTools({ penKind: n.id })}
                        title={n.label}
                        className={`w-12 h-12 rounded-full flex items-center justify-center border-2 transition ${
                          active
                            ? 'border-blue-400 bg-white text-[#181B22] shadow-lg'
                            : 'border-white/15 bg-white/12 text-white/85 hover:bg-white/20'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quick Colors */}
              <div className="flex items-center justify-between gap-1.5">
                {tools.penColorPresets.map((c) => (
                  <button
                    key={c}
                    onClick={() => updateTools({ penColor: c })}
                    className={`w-7 h-7 rounded-full border border-white/25 transition-transform ${
                      tools.penColor.toLowerCase() === c.toLowerCase() ? 'ring-2 ring-offset-2 ring-offset-[#1C1F26] ring-blue-400 scale-110' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <label
                  className="relative w-7 h-7 rounded-full border border-dashed border-white/40 flex items-center justify-center cursor-pointer text-xs font-bold text-white/75"
                  title="Custom color"
                >
                  +
                  <input
                    type="color"
                    value={tools.penColor}
                    onChange={(e) => updateTools({ penColor: e.target.value })}
                    className="opacity-0 absolute inset-0 cursor-pointer"
                  />
                </label>
              </div>

              {/* 5 Real Pixel Size Presets matching slider 1-to-1 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-medium text-white/65">
                  <span>Thickness</span>
                  <span className="font-mono tabular-nums text-white/85">{penPxLabel}</span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {PEN_SIZE_PRESETS.map((p) => {
                    const active = Math.abs(tools.penSize - p.px) < 0.25;
                    return (
                      <button
                        key={p.label}
                        onClick={() => updateTools({ penSize: p.px })}
                        className={`py-2 px-0.5 rounded-xl border-2 flex flex-col items-center justify-end gap-1.5 transition ${
                          active ? 'border-blue-400 bg-white/10' : 'border-transparent hover:bg-white/6'
                        }`}
                      >
                        <span
                          className="rounded-full bg-white"
                          style={{
                            width: `${Math.max(3, Math.min(18, p.px * 1.6))}px`,
                            height: `${Math.max(3, Math.min(18, p.px * 1.6))}px`,
                          }}
                        />
                        <span className="text-[9.5px] font-medium text-white/80 tabular-nums">{p.label}</span>
                      </button>
                    );
                  })}
                </div>
                <input
                  type="range"
                  min={1}
                  max={18}
                  step={0.5}
                  value={tools.penSize}
                  onChange={(e) => updateTools({ penSize: Number(e.target.value) })}
                  className="w-full accent-blue-500"
                />
              </div>

              {/* Ink Density / Opacity Slider directly on the main Pen panel */}
              <div className="space-y-1.5 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between text-[11px] font-medium text-white/65">
                  <span>Ink Density</span>
                  <span className="font-mono tabular-nums text-white/85">{Math.round(tools.penOpacity * 100)}%</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-4 h-4 rounded-full border border-white/25 shrink-0"
                    style={{ backgroundColor: previewStrokeColor, opacity: 0.2 }}
                  />
                  <input
                    type="range"
                    min={0.15}
                    max={1}
                    step={0.05}
                    value={tools.penOpacity}
                    onChange={(e) => updateTools({ penOpacity: Number(e.target.value) })}
                    className="flex-1 accent-blue-500"
                  />
                  <span
                    className="w-4 h-4 rounded-full border border-white/25 shrink-0"
                    style={{ backgroundColor: previewStrokeColor, opacity: 1 }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div key="pen-settings" className="space-y-3 py-1 animate-popover-content">
              <div className="space-y-1.5 px-1">
                <div className="flex justify-between text-[11px] text-white/70">
                  <span>Stabilization (Smoothing)</span>
                  <span className="font-mono">{Math.round(tools.penSmoothing * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.9}
                  step={0.05}
                  value={tools.penSmoothing}
                  onChange={(e) => updateTools({ penSmoothing: Number(e.target.value) })}
                  className="w-full accent-blue-500"
                />
              </div>
              <div className="rounded-2xl bg-white/6 divide-y divide-white/8 overflow-hidden">
                {renderToggleSwitch(
                  tools.holdToSnap,
                  () => updateTools({ holdToSnap: !tools.holdToSnap }),
                  'Hold-to-Snap Shapes'
                )}
                {renderToggleSwitch(
                  tools.pencilOnlyMode,
                  () => updateTools({ pencilOnlyMode: !tools.pencilOnlyMode }),
                  'Pencil Mode (Fingers Scroll)'
                )}
              </div>
              <div className="px-1 space-y-1.5">
                <span className="text-[11px] text-white/65 block">Apple Pencil Dynamics</span>
                <select
                  value={tools.pencilInputMode}
                  onChange={(e) => updateTools({ pencilInputMode: e.target.value as 'auto' | 'pressure' | 'velocity' })}
                  className="w-full px-3 py-2 rounded-xl bg-white/10 text-white text-xs font-medium outline-none border border-white/15"
                >
                  <option value="auto" className="text-ink">Auto-Detect (Recommended)</option>
                  <option value="pressure" className="text-ink">1st Gen (Pressure)</option>
                  <option value="velocity" className="text-ink">USB-C (Velocity + Tilt)</option>
                </select>
              </div>
            </div>
          )}

          {/* Bottom 2-tab bar */}
          <div className="grid grid-cols-2 p-1 rounded-xl bg-white/10 gap-1">
            <button
              onClick={() => setPenTab('tip')}
              className={`py-1.5 rounded-lg flex items-center justify-center transition ${
                penTab === 'tip' ? 'bg-white/25 text-white' : 'text-white/55 hover:text-white'
              }`}
              title="Tip, Thickness & Ink Density"
            >
              <PenTool className="w-4 h-4" />
            </button>
            <button
              onClick={() => setPenTab('settings')}
              className={`py-1.5 rounded-lg flex items-center justify-center transition ${
                penTab === 'settings' ? 'bg-white/25 text-white' : 'text-white/55 hover:text-white'
              }`}
              title="Settings"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>
      );
    }

    /* ---------- ERASER TOOL POPOVER ---------- */
    if (popoverTool === 'eraser') {
      return (
        <div key="pop-eraser" className="space-y-4 animate-popover-content">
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
              onClick={closePopover}
              className="px-2 py-0.5 rounded-full text-xs text-white/65 hover:text-white transition"
            >
              Done
            </button>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] text-white/65 font-medium">
              <span>Size</span>
              <span className="font-mono tabular-nums">{tools.eraserSize}px</span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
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
              className="w-full accent-blue-500"
            />
          </div>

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
                      active ? 'border-blue-400 bg-white/12' : 'border-white/8 bg-white/6 hover:bg-white/10'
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

          <div className="space-y-1 pt-1 border-t border-white/10">
            <div className="text-[11px] text-white/65 font-medium px-1 mb-1">Options</div>
            <div className="rounded-2xl bg-white/6 divide-y divide-white/8 overflow-hidden">
              {renderToggleSwitch(tools.eraserHighlightOnly, () => updateTools({ eraserHighlightOnly: !tools.eraserHighlightOnly }), 'Erase Highlight Only')}
              {renderToggleSwitch(tools.eraserAutoRevert, () => updateTools({ eraserAutoRevert: !tools.eraserAutoRevert }), 'Auto-select Previous Tool')}
              {renderToggleSwitch(tools.eraserEraseShapes, () => updateTools({ eraserEraseShapes: !tools.eraserEraseShapes }), 'Erase Shapes')}
              {renderToggleSwitch(tools.eraserEraseTapes, () => updateTools({ eraserEraseTapes: !tools.eraserEraseTapes }), 'Erase Tapes')}
            </div>
          </div>

          <button
            onClick={() => {
              if (confirm('Clear everything on the active layer?')) {
                clearActiveLayer();
                closePopover();
              }
            }}
            className="w-full py-2 rounded-xl text-xs font-semibold bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 transition"
          >
            Clear Active Layer
          </button>
        </div>
      );
    }

    /* ---------- HIGHLIGHTER POPOVER ---------- */
    if (popoverTool === 'highlighter') {
      return (
        <div key="pop-hl" className="space-y-4 animate-popover-content">
          <div className="flex items-center justify-between">
            <span className="w-10" />
            <h4 className="text-sm font-bold">Highlighter</h4>
            <button onClick={closePopover} className="px-2 py-0.5 text-xs text-white/65 hover:text-white transition">
              Done
            </button>
          </div>
          <div className="h-14 rounded-2xl bg-white/8 border border-white/10 flex items-center justify-center px-6">
            <div
              className="w-full rounded"
              style={{
                backgroundColor: tools.highlighterColor,
                opacity: tools.highlighterOpacity,
                height: `${Math.max(8, Math.min(34, tools.highlighterSize))}px`,
              }}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            {tools.highlighterColorPresets.map((c) => (
              <button
                key={c}
                onClick={() => updateTools({ highlighterColor: c })}
                className={`w-8 h-8 rounded-full border border-white/25 transition-transform ${
                  tools.highlighterColor === c ? 'ring-2 ring-offset-2 ring-offset-[#1C1F26] ring-blue-400 scale-110' : ''
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          <div className="grid grid-cols-5 gap-1">
            {HIGHLIGHT_SIZE_PRESETS.map((p) => (
              <button
                key={p.label}
                onClick={() => updateTools({ highlighterSize: p.px })}
                className={`py-2 rounded-xl border-2 text-[10px] font-semibold transition ${
                  Math.abs(tools.highlighterSize - p.px) <= 3 ? 'border-blue-400 bg-white/10' : 'border-transparent hover:bg-white/6'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <input
            type="range"
            min={8}
            max={44}
            value={tools.highlighterSize}
            onChange={(e) => updateTools({ highlighterSize: Number(e.target.value) })}
            className="w-full accent-blue-500"
          />
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-white/65">
              <span>Opacity</span>
              <span className="font-mono tabular-nums">{Math.round(tools.highlighterOpacity * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.15}
              max={0.8}
              step={0.05}
              value={tools.highlighterOpacity}
              onChange={(e) => updateTools({ highlighterOpacity: Number(e.target.value) })}
              className="w-full accent-blue-500"
            />
          </div>
          <div className="rounded-2xl bg-white/6 overflow-hidden">
            {renderToggleSwitch(
              tools.highlighterStraightLine,
              () => updateTools({ highlighterStraightLine: !tools.highlighterStraightLine }),
              'Draw Straight Lines'
            )}
          </div>
        </div>
      );
    }

    /* ---------- SHAPES POPOVER ---------- */
    if (popoverTool === 'shape') {
      const shapes: Array<{ id: ShapeKind; icon: React.ComponentType<{ className?: string }>; label: string }> = [
        { id: 'line', icon: Minus, label: 'Line' },
        { id: 'arrow', icon: ArrowRight, label: 'Arrow' },
        { id: 'double-arrow', icon: ArrowUpRight, label: 'Double' },
        { id: 'rect', icon: Square, label: 'Rect' },
        { id: 'rounded-rect', icon: Square, label: 'Round' },
        { id: 'ellipse', icon: Circle, label: 'Ellipse' },
        { id: 'triangle', icon: Triangle, label: 'Tri' },
        { id: 'diamond', icon: Diamond, label: 'Diamond' },
        { id: 'star', icon: Star, label: 'Star' },
      ];
      return (
        <div key="pop-shape" className="space-y-4 animate-popover-content">
          <div className="flex items-center justify-between">
            <span className="w-10" />
            <h4 className="text-sm font-bold">Shapes Tool</h4>
            <button onClick={closePopover} className="px-2 py-0.5 text-xs text-white/65 hover:text-white transition">
              Done
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {shapes.map((sh) => {
              const Icon = sh.icon;
              return (
                <button
                  key={sh.id}
                  onClick={() => updateTools({ shapeKind: sh.id })}
                  className={`py-2.5 rounded-xl border-2 flex flex-col items-center gap-1 text-[10.5px] font-semibold transition ${
                    tools.shapeKind === sh.id ? 'border-blue-400 bg-white/12' : 'border-white/8 bg-white/6 hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {sh.label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-1.5">
            {EXTRA_COLORS.slice(0, 6).map((c) => (
              <button
                key={c}
                onClick={() => updateTools({ shapeColor: c })}
                className={`w-7 h-7 rounded-full border border-white/25 ${
                  tools.shapeColor === c ? 'ring-2 ring-offset-2 ring-offset-[#1C1F26] ring-blue-400' : ''
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          <div className="rounded-2xl bg-white/6 divide-y divide-white/8 overflow-hidden">
            {renderToggleSwitch(
              Boolean(tools.shapeFillColor),
              () => updateTools({ shapeFillColor: tools.shapeFillColor ? null : tools.shapeColor }),
              'Fill Shape'
            )}
            {renderToggleSwitch(
              tools.shapeDashed,
              () => updateTools({ shapeDashed: !tools.shapeDashed }),
              'Dashed Border'
            )}
          </div>
        </div>
      );
    }

    /* ---------- TAPE POPOVER ---------- */
    if (popoverTool === 'tape') {
      const styles: Array<{ id: TapeStyle; label: string; bg: string }> = [
        { id: 'striped-indigo', label: 'Indigo', bg: '#3B5CF0' },
        { id: 'striped-mint', label: 'Mint', bg: '#10B981' },
        { id: 'solid-blue', label: 'Blue', bg: '#2563EB' },
        { id: 'solid-amber', label: 'Amber', bg: '#F59E0B' },
        { id: 'solid-rose', label: 'Rose', bg: '#E11D48' },
        { id: 'solid-slate', label: 'Slate', bg: '#475569' },
      ];
      return (
        <div key="pop-tape" className="space-y-4 animate-popover-content">
          <div className="flex items-center justify-between">
            <span className="w-10" />
            <h4 className="text-sm font-bold">Study Tape</h4>
            <button onClick={closePopover} className="px-2 py-0.5 text-xs text-white/65 hover:text-white transition">
              Done
            </button>
          </div>
          <p className="text-[11px] text-white/65">Drag across answers to mask them. Tap a strip anytime to peek.</p>
          <div className="grid grid-cols-3 gap-2">
            {styles.map((s) => (
              <button
                key={s.id}
                onClick={() => updateTools({ tapeStyle: s.id })}
                className={`h-10 rounded-xl border-2 text-[11px] font-semibold transition-transform ${
                  tools.tapeStyle === s.id ? 'border-blue-400 scale-105' : 'border-white/15'
                }`}
                style={{ backgroundColor: s.bg }}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setAllTapesRevealed(false)} className="py-2 rounded-xl bg-white/10 hover:bg-white/18 text-xs font-semibold transition">
              Hide All
            </button>
            <button onClick={() => setAllTapesRevealed(true)} className="py-2 rounded-xl bg-white/10 hover:bg-white/18 text-xs font-semibold transition">
              Reveal All
            </button>
          </div>
        </div>
      );
    }

    /* ---------- TEXT POPOVER ---------- */
    if (popoverTool === 'text') {
      return (
        <div key="pop-text" className="space-y-4 animate-popover-content">
          <div className="flex items-center justify-between">
            <span className="w-10" />
            <h4 className="text-sm font-bold">Text Tool</h4>
            <button onClick={closePopover} className="px-2 py-0.5 text-xs text-white/65 hover:text-white transition">
              Done
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(['sans', 'serif', 'hand', 'mono'] as const).map((fam) => (
              <button
                key={fam}
                onClick={() => updateTools({ textFontFamily: fam })}
                className={`py-2 rounded-xl border-2 text-xs font-semibold capitalize transition ${
                  tools.textFontFamily === fam ? 'border-blue-400 bg-white/12' : 'border-white/10 bg-white/6'
                }`}
              >
                {fam}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={10}
              max={56}
              value={tools.textFontSize}
              onChange={(e) => updateTools({ textFontSize: Number(e.target.value) })}
              className="flex-1 accent-blue-500"
            />
            <span className="font-mono text-xs tabular-nums">{tools.textFontSize}px</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            {['#181B22', '#2F5AF0', '#DC2626', '#059669', '#D97706', '#FFFFFF'].map((c) => (
              <button
                key={c}
                onClick={() => updateTools({ textColor: c })}
                className={`w-7 h-7 rounded-full border border-white/25 transition-transform ${
                  tools.textColor === c ? 'ring-2 ring-blue-400 scale-110' : ''
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>
      );
    }

    /* ---------- LASER POPOVER ---------- */
    if (popoverTool === 'laser') {
      return (
        <div key="pop-laser" className="space-y-4 animate-popover-content">
          <div className="flex items-center justify-between">
            <span className="w-10" />
            <h4 className="text-sm font-bold">Laser Pointer</h4>
            <button onClick={closePopover} className="px-2 py-0.5 text-xs text-white/65 hover:text-white transition">
              Done
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => updateTools({ laserMode: 'trail' })}
              className={`py-2 rounded-xl border-2 text-xs font-semibold transition ${tools.laserMode === 'trail' ? 'border-rose-400 bg-rose-500/25' : 'border-white/10 bg-white/6'}`}
            >
              Fading Trail
            </button>
            <button
              onClick={() => updateTools({ laserMode: 'dot' })}
              className={`py-2 rounded-xl border-2 text-xs font-semibold transition ${tools.laserMode === 'dot' ? 'border-rose-400 bg-rose-500/25' : 'border-white/10 bg-white/6'}`}
            >
              Presenter Dot
            </button>
          </div>
          <div className="flex items-center justify-around">
            {['#EF4444', '#2F5AF0', '#10B981', '#F59E0B'].map((c) => (
              <button
                key={c}
                onClick={() => updateTools({ laserColor: c })}
                className={`w-8 h-8 rounded-full border border-white/30 transition-transform ${tools.laserColor === c ? 'ring-2 ring-offset-2 ring-offset-[#1C1F26] ring-white scale-110' : ''}`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>
      );
    }

    return null;
  };

  // Quick 3 favorite color dots on the rail (matching user's screenshot!)
  const quickRailColors = tools.penColorPresets.slice(0, 3);

  return (
    <div className={`relative flex flex-col items-center z-30 ${isVertical ? 'w-auto' : 'w-full px-3'}`}>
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

      {/* Single Ultra-Compact Glassmorphic Tool Rail (drag grip handle to swipe to any edge!) */}
      <div
        ref={railRef}
        className={`glass-panel border border-black/10 dark:border-white/12 shadow-toolbar rounded-2xl p-1.5 flex ${
          isVertical ? 'flex-col' : 'flex-row overflow-x-auto max-w-full'
        } items-center gap-0.5 thin-scroll ${settling ? 'animate-toolbar-settle' : ''} ${
          dragDock?.active ? 'opacity-50 scale-[0.98] transition-all duration-150' : 'transition-opacity duration-150'
        }`}
      >
        {/* Swipe / Drag Dock Handle */}
        <button
          type="button"
          onPointerDown={handleDockPointerDown}
          onPointerMove={handleDockPointerMove}
          onPointerUp={handleDockPointerUp}
          onPointerCancel={handleDockPointerCancel}
          style={{ touchAction: 'none' }}
          aria-label="Drag or swipe toolbar to dock on Top, Bottom, Left, or Right"
          title="Drag or swipe to move toolbar to any side"
          className={`shrink-0 ${
            isVertical ? 'w-10 h-6' : 'w-6 h-8'
          } rounded-xl flex items-center justify-center text-ink-subtle/70 hover:text-ink dark:text-slate-400 hover:bg-black/6 dark:hover:bg-white/10 cursor-grab active:cursor-grabbing transition`}
        >
          {isVertical ? <GripHorizontal className="w-4 h-4" /> : <GripVertical className="w-4 h-4" />}
        </button>

        <div className={`${isVertical ? 'w-6 h-px mb-0.5' : 'w-px h-5 mr-0.5'} bg-black/10 dark:bg-white/12 shrink-0`} />

        {mainTools.map((t) => {
          const Icon = t.icon;
          const active = tools.activeTool === t.id;
          const hasPopover = POPOVER_TOOLS.includes(t.id);
          return (
            <button
              key={t.id}
              onClick={() => {
                if (active && hasPopover) {
                  if (popoverOpen) closePopover();
                  else openPopoverFor(t.id);
                } else {
                  updateTools({ activeTool: t.id });
                  if (popoverOpen) {
                    if (hasPopover) openPopoverFor(t.id);
                    else closePopover();
                  }
                }
              }}
              className={`relative shrink-0 ${isVertical ? 'w-10 h-10 justify-center' : 'px-2.5 py-2'} rounded-xl flex items-center gap-1.5 text-[11px] font-semibold transition ${
                active
                  ? 'bg-studio-accent text-white shadow-sm'
                  : 'text-ink-muted dark:text-slate-300 hover:bg-black/6 dark:hover:bg-white/10'
              }`}
              title={hasPopover ? `${t.label} (tap again to customize)` : t.label}
            >
              <Icon className="w-4 h-4" />
              {!isVertical && <span className="hidden xl:inline">{t.label}</span>}
              {active && hasPopover && (
                <span className="w-1.5 h-1.5 rounded-full bg-white/90 absolute bottom-1 right-1" />
              )}
            </button>
          );
        })}

        <div className={`${isVertical ? 'w-6 h-px my-1' : 'w-px h-6 mx-0.5'} bg-black/10 dark:bg-white/12 shrink-0`} />

        {/* Insert Image */}
        <button
          onClick={() => imgInputRef.current?.click()}
          className={`shrink-0 ${isVertical ? 'w-10 h-9 flex items-center justify-center' : 'p-2'} rounded-xl text-ink-muted dark:text-slate-300 hover:bg-black/6 dark:hover:bg-white/10`}
          title="Insert image from Photos or camera"
        >
          <ImageIcon className="w-4 h-4" />
        </button>

        {/* Stickers / Elements */}
        <button
          onClick={() => setModal('stickers')}
          className={`shrink-0 ${isVertical ? 'w-10 h-9 flex items-center justify-center' : 'p-2'} rounded-xl text-ink-muted dark:text-slate-300 hover:bg-black/6 dark:hover:bg-white/10`}
          title="Stickers & Elements"
        >
          <Sticker className="w-4 h-4" />
        </button>

        {/* Ruler */}
        <button
          onClick={() => updateSettings({ showRuler: !settings.showRuler })}
          className={`shrink-0 ${isVertical ? 'w-10 h-9 flex items-center justify-center' : 'p-2'} rounded-xl transition ${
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
          className={`shrink-0 ${isVertical ? 'w-10 h-9 flex items-center justify-center' : 'p-2'} rounded-xl transition ${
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
          className={`shrink-0 ${isVertical ? 'w-10 h-9 flex items-center justify-center' : 'p-2'} rounded-xl transition flex items-center gap-1 ${
            recording.active
              ? 'bg-rose-500 text-white animate-pulse-rec'
              : 'text-ink-muted dark:text-slate-300 hover:bg-black/6 dark:hover:bg-white/10'
          }`}
          title="Lecture audio recording"
        >
          <Mic className="w-4 h-4" />
        </button>

        <div className={`${isVertical ? 'w-6 h-px my-1' : 'w-px h-6 mx-0.5'} bg-black/10 dark:bg-white/12 shrink-0`} />

        {/* 3 Quick Favorite Ink Color Dots (one-tap switch right on rail!) */}
        <div className={`flex ${isVertical ? 'flex-col gap-2 py-1' : 'flex-row gap-1.5 px-1'} items-center shrink-0`}>
          {quickRailColors.map((c) => {
            const active = tools.penColor.toLowerCase() === c.toLowerCase();
            return (
              <button
                key={c}
                onClick={() => {
                  updateTools({ penColor: c, activeTool: tools.activeTool === 'eraser' ? 'pen' : tools.activeTool });
                  if (popoverOpen) closePopover();
                }}
                className={`w-6 h-6 rounded-full border border-black/20 dark:border-white/25 transition-transform ${
                  active ? 'ring-2 ring-offset-1 ring-studio-accent scale-110' : 'hover:scale-105'
                }`}
                style={{ backgroundColor: c }}
                aria-label={`Select color ${c}`}
              />
            );
          })}
        </div>

        <div className={`${isVertical ? 'w-6 h-px my-1' : 'w-px h-6 mx-0.5'} bg-black/10 dark:bg-white/12 shrink-0`} />

        {/* Apple Pencil Only Toggle (fingers scroll smoothly up & down when ON!) */}
        <button
          onClick={() => {
            const next = !tools.pencilOnlyMode;
            updateTools({ pencilOnlyMode: next });
            toast(next ? 'Pencil Mode ON (fingers scroll & zoom)' : 'Touch drawing enabled', 'info');
          }}
          className={`shrink-0 ${isVertical ? 'w-10 h-10 justify-center' : 'px-2 py-2'} rounded-xl flex items-center gap-1 text-[11px] font-semibold transition ${
            tools.pencilOnlyMode
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/40'
              : 'text-ink-muted dark:text-slate-300 hover:bg-black/6 dark:hover:bg-white/10'
          }`}
          title="Pencil Mode: Apple Pencil draws; fingers scroll up/down & zoom"
        >
          <MousePointerClick className="w-4 h-4" />
          {!isVertical && <span className="hidden lg:inline">{tools.pencilOnlyMode ? 'Pencil' : 'Touch'}</span>}
        </button>
      </div>

      {/* Smooth Spring Floating Popover Panel (rendered in portal for crisp positioning & exit animation) */}
      {renderedTool && popoverCoords && POPOVER_TOOLS.includes(renderedTool) && createPortal(
        <>
          <div
            onClick={closePopover}
            className={`fixed inset-0 z-40 transition-opacity duration-200 ${
              popoverShown ? 'bg-black/12 opacity-100' : 'bg-black/12 opacity-0 pointer-events-none'
            }`}
          />
          <div
            role="dialog"
            aria-label={`${renderedTool} options`}
            style={{
              backgroundColor: 'rgba(28, 31, 38, 0.96)',
              top: popoverCoords.top,
              bottom: popoverCoords.bottom,
              left: popoverCoords.left,
              right: popoverCoords.right,
              transformOrigin: popoverCoords.transformOrigin,
              transform: popoverShown ? popoverCoords.openTransform : popoverCoords.closedTransform,
              opacity: popoverShown ? 1 : 0,
            }}
            className={`fixed z-50 w-[308px] max-w-[calc(100vw-24px)] max-h-[calc(100vh-110px)] overflow-y-auto thin-scroll rounded-3xl text-white border border-white/15 shadow-popover backdrop-blur-2xl p-4 popover-spring ${
              popoverShown ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
          >
            {renderPopoverBody(renderedTool)}
          </div>
        </>,
        document.body
      )}

      {/* Edge Drop-Zone Indicators & Drag Ghost while swiping toolbar to a new side */}
      {dragDock?.active && createPortal(
        <div className="fixed inset-0 z-[70] pointer-events-none bg-black/8 backdrop-blur-[1px] transition-opacity duration-150">
          {(['top', 'bottom', 'left', 'right'] as ToolbarDock[]).map((edge) => {
            const active = dragDock.targetEdge === edge;
            const posClass =
              edge === 'top'
                ? 'top-16 left-1/2 -translate-x-1/2 w-56 h-11'
                : edge === 'bottom'
                  ? 'bottom-5 left-1/2 -translate-x-1/2 w-56 h-11'
                  : edge === 'left'
                    ? 'left-4 top-1/2 -translate-y-1/2 w-12 h-52'
                    : 'right-4 top-1/2 -translate-y-1/2 w-12 h-52';
            return (
              <div
                key={edge}
                className={`fixed ${posClass} rounded-2xl border-2 border-dashed flex items-center justify-center drop-zone-pill ${
                  active
                    ? 'bg-studio-accent/30 border-studio-accent shadow-lg shadow-studio-accent/25 scale-105 text-white'
                    : 'bg-white/65 dark:bg-slate-900/55 border-black/25 dark:border-white/30 text-ink-muted dark:text-white/75'
                }`}
              >
                <span
                  className={`text-[11px] font-bold uppercase tracking-wider ${
                    edge === 'left' || edge === 'right' ? '[writing-mode:vertical-rl] rotate-180' : ''
                  }`}
                >
                  {DOCK_LABELS[edge]}
                </span>
              </div>
            );
          })}

          <div
            style={{
              left: dragDock.x,
              top: dragDock.y,
              transform: 'translate(-50%, -50%)',
            }}
            className="fixed px-3.5 py-2 rounded-full bg-[#1C1F26]/95 text-white text-xs font-semibold shadow-popover border border-white/15 flex items-center gap-2 whitespace-nowrap"
          >
            <GripHorizontal className="w-3.5 h-3.5 text-blue-400" />
            <span>Dock {DOCK_LABELS[dragDock.targetEdge]}</span>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
