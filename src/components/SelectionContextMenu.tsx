import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  ClipboardPaste,
  Copy,
  CopyPlus,
  FileInput,
  Group,
  Layers,
  Maximize2,
  Paintbrush,
  Scan,
  Scissors,
  Star,
  Trash2,
  Type,
  BoxSelect,
} from 'lucide-react';
import type { Layer } from '../types';

const STYLE_COLORS = ['#181B22', '#2F5AF0', '#DC2626', '#059669', '#D97706', '#7C3AED', '#0EA5E9', '#FFFFFF'];

interface SelectionContextMenuProps {
  anchorRect: DOMRect | null;
  hidden: boolean;
  layers: Layer[];
  activeLayerId: string;
  pages: Array<{ id: string; label: string }>;
  currentPageId: string;
  isGrouped: boolean;
  resizeMode: boolean;
  onCut: () => void;
  onCopy: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onToggleResize: () => void;
  onApplyStyle: (patch: { color?: string; size?: number; opacity?: number; dashed?: boolean }, recordHistory?: boolean) => void;
  onBeforeStyleDrag: () => void;
  onRotate: (deltaDeg: number) => void;
  onTakeScreenshot: () => void;
  onSaveSticker: () => void;
  onMoveToLayer: (layerId: string) => void;
  onMoveToPage: (pageId: string) => void;
  onToggleGroup: () => void;
  onBringToFront: () => void;
  onSendToBack: () => void;
  onMinimize: () => void;
}

export const SelectionContextMenu: React.FC<SelectionContextMenuProps> = ({
  anchorRect,
  hidden,
  layers,
  activeLayerId,
  pages,
  currentPageId,
  isGrouped,
  resizeMode,
  onCut,
  onCopy,
  onDuplicate,
  onDelete,
  onToggleResize,
  onApplyStyle,
  onBeforeStyleDrag,
  onRotate,
  onTakeScreenshot,
  onSaveSticker,
  onMoveToLayer,
  onMoveToPage,
  onToggleGroup,
  onBringToFront,
  onSendToBack,
  onMinimize,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [submenu, setSubmenu] = useState<'none' | 'layers' | 'pages' | 'style'>('none');
  const [styleSize, setStyleSize] = useState(3.5);
  const [styleOpacity, setStyleOpacity] = useState(1);
  const [targetPageNum, setTargetPageNum] = useState('');

  useEffect(() => {
    setSubmenu('none');
  }, [anchorRect?.left, anchorRect?.top, hidden]);

  // Tapping anywhere outside the menu minimizes open submenu first, then minimizes the menu cleanly!
  useEffect(() => {
    if (!anchorRect || hidden) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target)) return;
      if ((target as HTMLElement).closest?.('[data-selection-box="1"]')) return;
      if (submenu !== 'none') {
        setSubmenu('none');
      } else {
        onMinimize();
      }
    };
    document.addEventListener('pointerdown', handleOutside, true);
    return () => document.removeEventListener('pointerdown', handleOutside, true);
  }, [anchorRect, hidden, submenu, onMinimize]);

  if (!anchorRect || hidden) return null;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const menuW = 236;
  const estH = 500;
  let left = anchorRect.left + anchorRect.width * 0.55;
  if (left + menuW + 12 > vw) left = Math.max(12, anchorRect.left - menuW - 8);
  if (left + menuW + 12 > vw) left = vw - menuW - 12;
  left = Math.max(12, left);

  let top = anchorRect.bottom + 8;
  if (top + estH + 12 > vh) {
    top = Math.max(58, vh - estH - 12);
  }

  const openLeftSide = left > 210;

  const rowCls =
    'w-full px-4 py-2 flex items-center gap-3 text-[13.5px] font-medium text-white/95 hover:bg-white/10 active:bg-white/16 transition text-left';

  return createPortal(
    <div
      ref={menuRef}
      style={{
        left: `${Math.round(left)}px`,
        top: `${Math.round(top)}px`,
        width: `${menuW}px`,
        backgroundColor: 'rgba(46, 46, 44, 0.94)',
        touchAction: 'none',
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed z-[65] rounded-[22px] border border-white/15 shadow-popover backdrop-blur-2xl text-white select-none animate-popover-content"
      role="menu"
      aria-label="Selection actions"
    >
      {/* Group 1: Clipboard & Delete */}
      <div className="py-1.5">
        <button type="button" onClick={onCut} className={rowCls}>
          <Scissors className="w-[17px] h-[17px] text-white/85 shrink-0" />
          <span>Cut</span>
        </button>
        <button type="button" onClick={onCopy} className={rowCls}>
          <Copy className="w-[17px] h-[17px] text-white/85 shrink-0" />
          <span>Copy</span>
        </button>
        <button type="button" onClick={onDuplicate} className={rowCls}>
          <CopyPlus className="w-[17px] h-[17px] text-white/85 shrink-0" />
          <span>Duplicate</span>
        </button>
        <button type="button" onClick={onDelete} className={`${rowCls} !text-[#FF6961]`}>
          <Trash2 className="w-[17px] h-[17px] text-[#FF6961] shrink-0" />
          <span>Delete</span>
        </button>
      </div>

      <div className="mx-3.5 h-px bg-white/12" />

      {/* Group 2: Resize & Style */}
      <div className="py-1.5 relative">
        <button
          type="button"
          onClick={onToggleResize}
          className={`${rowCls} ${resizeMode ? 'bg-blue-500/25 !text-blue-200' : ''}`}
        >
          <Maximize2 className="w-[17px] h-[17px] text-white/85 shrink-0" />
          <span>{resizeMode ? 'Done Resizing' : 'Resize'}</span>
        </button>
        <button
          type="button"
          onClick={() => setSubmenu((v) => (v === 'style' ? 'none' : 'style'))}
          className={`${rowCls} justify-between ${submenu === 'style' ? 'bg-white/12' : ''}`}
        >
          <span className="flex items-center gap-3">
            <Paintbrush className="w-[17px] h-[17px] text-white/85 shrink-0" />
            <span>Style</span>
          </span>
          {openLeftSide ? (
            <ChevronLeft className="w-4 h-4 text-white/55" />
          ) : (
            <ChevronRight className="w-4 h-4 text-white/55" />
          )}
        </button>

        {submenu === 'style' && (
          <div
            style={{
              backgroundColor: 'rgba(46, 46, 44, 0.96)',
              [openLeftSide ? 'right' : 'left']: `${menuW + 8}px`,
            }}
            className="absolute top-2 w-[212px] rounded-2xl border border-white/15 shadow-popover backdrop-blur-2xl p-3 space-y-3 animate-popover-content"
          >
            <div className="grid grid-cols-4 gap-2">
              {STYLE_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onApplyStyle({ color: c })}
                  className="w-8 h-8 rounded-full border border-white/30 hover:scale-110 transition-transform"
                  style={{ backgroundColor: c }}
                  aria-label={`Set color ${c}`}
                />
              ))}
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-white/70">
                <span>Thickness</span>
                <span className="font-mono tabular-nums">{styleSize}px</span>
              </div>
              <input
                type="range"
                min={1}
                max={16}
                step={0.5}
                value={styleSize}
                onPointerDown={onBeforeStyleDrag}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setStyleSize(v);
                  onApplyStyle({ size: v }, false);
                }}
                className="w-full accent-blue-500"
              />
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-white/70">
                <span>Density</span>
                <span className="font-mono tabular-nums">{Math.round(styleOpacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.15}
                max={1}
                step={0.05}
                value={styleOpacity}
                onPointerDown={onBeforeStyleDrag}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setStyleOpacity(v);
                  onApplyStyle({ opacity: v }, false);
                }}
                className="w-full accent-blue-500"
              />
            </div>
            <div className="space-y-1.5 pt-2 border-t border-white/12">
              <div className="text-[11px] text-white/70">Rotate</div>
              <div className="grid grid-cols-4 gap-1">
                {[-45, -15, 15, 45].map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    onClick={() => onRotate(deg)}
                    className="py-1 rounded-lg bg-white/10 hover:bg-white/18 text-[10.5px] font-semibold tabular-nums transition"
                  >
                    {deg > 0 ? `+${deg}°` : `${deg}°`}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="mx-3.5 h-px bg-white/12" />

      {/* Group 3: Take Screenshot & Save as Sticker */}
      <div className="py-1.5">
        <button type="button" onClick={onTakeScreenshot} className={rowCls}>
          <Scan className="w-[17px] h-[17px] text-white/85 shrink-0" />
          <span>Take Screenshot</span>
        </button>
        <button type="button" onClick={onSaveSticker} className={rowCls}>
          <Star className="w-[17px] h-[17px] text-white/85 shrink-0" />
          <span>Save</span>
        </button>
      </div>

      <div className="mx-3.5 h-px bg-white/12" />

      {/* Group 4: Move to Layer & Move to Page submenus */}
      <div className="py-1.5 relative">
        <button
          type="button"
          onClick={() => setSubmenu((v) => (v === 'layers' ? 'none' : 'layers'))}
          className={`w-full px-4 py-2 flex items-center justify-between text-[13.5px] font-medium hover:bg-white/10 transition rounded-xl ${
            submenu === 'layers' ? 'bg-white/12' : ''
          }`}
        >
          <span className="flex items-center gap-3">
            <Layers className="w-[17px] h-[17px] text-white/85 shrink-0" />
            <span>Move to Layer…</span>
          </span>
          <ChevronRight className="w-4 h-4 text-white/60 shrink-0" />
        </button>

        {pages.length > 1 && (
          <button
            type="button"
            onClick={() => setSubmenu((v) => (v === 'pages' ? 'none' : 'pages'))}
            className={`w-full px-4 py-2 flex items-center justify-between text-[13.5px] font-medium hover:bg-white/10 transition rounded-xl ${
              submenu === 'pages' ? 'bg-white/12' : ''
            }`}
          >
            <span className="flex items-center gap-3">
              <FileInput className="w-[17px] h-[17px] text-white/85 shrink-0" />
              <span>Move to Page…</span>
            </span>
            <ChevronRight className="w-4 h-4 text-white/60 shrink-0" />
          </button>
        )}

        {submenu === 'layers' && (
          <div
            style={{
              backgroundColor: 'rgba(54, 54, 52, 0.96)',
              [openLeftSide ? 'right' : 'left']: `${menuW + 8}px`,
            }}
            className="absolute bottom-0 min-w-[168px] max-h-52 overflow-y-auto thin-scroll rounded-2xl border border-white/15 shadow-popover backdrop-blur-2xl py-1.5 animate-popover-content"
          >
            {layers.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => {
                  onMoveToLayer(l.id);
                  setSubmenu('none');
                }}
                className={`w-full px-3.5 py-2 flex items-center gap-2.5 text-[13px] font-medium hover:bg-white/12 transition text-left ${
                  l.id === activeLayerId ? 'text-blue-300' : 'text-white/95'
                }`}
              >
                <Layers className="w-4 h-4 shrink-0 opacity-80" />
                <span className="truncate">{l.name}</span>
              </button>
            ))}
          </div>
        )}

        {submenu === 'pages' && (
          <div
            style={{
              backgroundColor: 'rgba(54, 54, 52, 0.96)',
              [openLeftSide ? 'right' : 'left']: `${menuW + 8}px`,
            }}
            className="absolute bottom-0 w-[192px] max-h-60 overflow-y-auto thin-scroll rounded-2xl border border-white/15 shadow-popover backdrop-blur-2xl p-2 space-y-1.5 animate-popover-content"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const n = Number.parseInt(targetPageNum, 10);
                if (Number.isFinite(n) && n >= 1 && n <= pages.length) {
                  const dest = pages[n - 1];
                  if (dest && dest.id !== currentPageId) {
                    onMoveToPage(dest.id);
                  }
                  setTargetPageNum('');
                  setSubmenu('none');
                }
              }}
              className="flex gap-1"
            >
              <input
                type="number"
                min={1}
                max={pages.length}
                value={targetPageNum}
                onChange={(e) => setTargetPageNum(e.target.value)}
                placeholder={`1–${pages.length}`}
                className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-white/10 border border-white/15 text-xs text-white placeholder-white/45 outline-none focus:border-blue-400"
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded-lg bg-studio-accent text-white text-[11px] font-semibold"
              >
                Go
              </button>
            </form>
            <div className="space-y-0.5 max-h-40 overflow-y-auto thin-scroll">
              {pages.map((p, idx) => {
                const isCurrent = p.id === currentPageId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={isCurrent}
                    onClick={() => {
                      onMoveToPage(p.id);
                      setSubmenu('none');
                    }}
                    className={`w-full px-2.5 py-1.5 flex items-center justify-between text-[12.5px] font-medium rounded-lg transition text-left ${
                      isCurrent ? 'text-white/35 cursor-default' : 'text-white/95 hover:bg-white/12'
                    }`}
                  >
                    <span className="truncate">{p.label}</span>
                    <span className="text-[10px] opacity-60 tabular-nums">{isCurrent ? 'here' : idx + 1}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="mx-3.5 h-px bg-white/12" />

      {/* Bottom 3-action bar: Group | Front | Back */}
      <div className="grid grid-cols-3 py-2 px-1">
        <button
          type="button"
          onClick={onToggleGroup}
          className="flex flex-col items-center gap-1 py-1.5 rounded-xl hover:bg-white/10 transition text-[11px] font-medium text-white/90"
        >
          <Group className="w-[18px] h-[18px]" />
          <span>{isGrouped ? 'Ungroup' : 'Group'}</span>
        </button>
        <button
          type="button"
          onClick={onBringToFront}
          className="flex flex-col items-center gap-1 py-1.5 rounded-xl hover:bg-white/10 transition text-[11px] font-medium text-white/90"
        >
          <ChevronsUp className="w-[18px] h-[18px]" />
          <span>Front</span>
        </button>
        <button
          type="button"
          onClick={onSendToBack}
          className="flex flex-col items-center gap-1 py-1.5 rounded-xl hover:bg-white/10 transition text-[11px] font-medium text-white/90"
        >
          <ChevronsDown className="w-[18px] h-[18px]" />
          <span>Back</span>
        </button>
      </div>
    </div>,
    document.body
  );
};

interface PasteContextMenuProps {
  menu: { clientX: number; clientY: number; pageX: number; pageY: number } | null;
  hasClipboard: boolean;
  onPaste: () => void;
  onPasteSystem: () => void;
  onAddText: () => void;
  onSelectAll: () => void;
  onClose: () => void;
}

export const PasteContextMenu: React.FC<PasteContextMenuProps> = ({
  menu,
  hasClipboard,
  onPaste,
  onPasteSystem,
  onAddText,
  onSelectAll,
  onClose,
}) => {
  if (!menu) return null;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const menuW = 204;
  const estH = 190;
  const left = Math.max(12, Math.min(vw - menuW - 12, menu.clientX));
  const top = Math.max(58, Math.min(vh - estH - 12, menu.clientY + 6));

  const rowCls =
    'w-full px-4 py-2.5 flex items-center gap-2.5 text-[13px] font-medium text-white/95 hover:bg-white/12 transition text-left disabled:opacity-35 disabled:pointer-events-none';

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[64]"
        onPointerDown={(e) => {
          e.stopPropagation();
          onClose();
        }}
      />
      <div
        style={{
          left: `${Math.round(left)}px`,
          top: `${Math.round(top)}px`,
          width: `${menuW}px`,
          backgroundColor: 'rgba(46, 46, 44, 0.95)',
        }}
        onPointerDown={(e) => e.stopPropagation()}
        className="fixed z-[65] rounded-[18px] border border-white/15 shadow-popover backdrop-blur-2xl text-white py-1.5 select-none animate-popover-content"
        role="menu"
        aria-label="Paste menu"
      >
        <button type="button" disabled={!hasClipboard} onClick={onPaste} className={rowCls}>
          <ClipboardPaste className="w-4 h-4 text-blue-300 shrink-0" />
          <span>Paste</span>
        </button>
        <button type="button" onClick={onPasteSystem} className={rowCls}>
          <Copy className="w-4 h-4 text-white/80 shrink-0" />
          <span>Paste Text / Image</span>
        </button>
        <div className="mx-3 my-1 h-px bg-white/12" />
        <button type="button" onClick={onAddText} className={rowCls}>
          <Type className="w-4 h-4 text-white/80 shrink-0" />
          <span>Add Text Here</span>
        </button>
        <button type="button" onClick={onSelectAll} className={rowCls}>
          <BoxSelect className="w-4 h-4 text-white/80 shrink-0" />
          <span>Select All on Layer</span>
        </button>
      </div>
    </>,
    document.body
  );
};
