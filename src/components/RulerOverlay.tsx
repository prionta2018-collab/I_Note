import React, { useEffect, useRef } from 'react';
import { RotateCw, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export const RulerOverlay: React.FC<{
  zoom: number;
  rotation?: number;
  pageWidth: number;
  pageHeight: number;
}> = ({ zoom, rotation = 0, pageWidth, pageHeight }) => {
  const { settings, ruler, setRuler, updateSettings } = useAppStore();
  const rulerElRef = useRef<HTMLDivElement>(null);
  // Span the full page diagonal so the ruler reaches edge-to-edge at any angle (0°, 45°, 90°)
  const fullLength = Math.ceil(Math.hypot(pageWidth, pageHeight)) + 160;

  useEffect(() => {
    if (ruler.length !== fullLength) {
      setRuler({ length: fullLength });
    }
  }, [fullLength, ruler.length, setRuler]);

  const dragRef = useRef<{
    mode: 'move' | 'rotate';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origAngle: number;
    cx: number;
    cy: number;
    startPtrAngle: number;
  } | null>(null);

  if (!settings.showRuler) return null;

  const handlePointerDown = (e: React.PointerEvent, mode: 'move' | 'rotate') => {
    e.stopPropagation();
    e.preventDefault();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const rect = rulerElRef.current?.getBoundingClientRect();
    const cx = rect ? rect.left + rect.width / 2 : e.clientX;
    const cy = rect ? rect.top + rect.height / 2 : e.clientY;
    const startPtrAngle = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
    dragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origX: ruler.x,
      origY: ruler.y,
      origAngle: ruler.angleDeg,
      cx,
      cy,
      startPtrAngle,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    if (d.mode === 'move') {
      const rad = (-rotation * Math.PI) / 180;
      const dx = (e.clientX - d.startX) / zoom;
      const dy = (e.clientY - d.startY) / zoom;
      setRuler({
        x: Math.max(40, Math.min(pageWidth - 40, d.origX + dx * Math.cos(rad) - dy * Math.sin(rad))),
        y: Math.max(40, Math.min(pageHeight - 40, d.origY + dx * Math.sin(rad) + dy * Math.cos(rad))),
      });
    } else {
      const curAngle = (Math.atan2(e.clientY - d.cy, e.clientX - d.cx) * 180) / Math.PI;
      let delta = curAngle - d.startPtrAngle;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      let next = Math.round(d.origAngle + delta) % 360;
      if (next > 180) next -= 360;
      if (next < -180) next += 360;
      // Gentle magnetic snap near 0°, ±45°, ±90°, ±180°
      for (const snap of [-90, -45, 0, 45, 90, 180, -180]) {
        if (Math.abs(next - snap) <= 2) {
          next = snap;
          break;
        }
      }
      setRuler({ angleDeg: next });
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const ticks = [];
  for (let i = 0; i <= fullLength; i += 10) {
    const isMajor = i % 50 === 0;
    const isMid = i % 20 === 0 && !isMajor;
    ticks.push(
      <div
        key={i}
        className="absolute top-0 bg-ink/55 dark:bg-white/65"
        style={{ left: `${i}px`, width: isMajor ? '1.5px' : '1px', height: isMajor ? '14px' : isMid ? '9px' : '6px' }}
      />
    );
    ticks.push(
      <div
        key={`b-${i}`}
        className="absolute bottom-0 bg-ink/55 dark:bg-white/65"
        style={{ left: `${i}px`, width: isMajor ? '1.5px' : '1px', height: isMajor ? '14px' : isMid ? '9px' : '6px' }}
      />
    );
  }

  return (
    <div
      ref={rulerElRef}
      style={{
        left: `${ruler.x - fullLength / 2}px`,
        top: `${ruler.y - 30}px`,
        width: `${fullLength}px`,
        height: '60px',
        transform: `rotate(${ruler.angleDeg}deg)`,
        transformOrigin: 'center center',
        touchAction: 'none',
      }}
      onPointerDown={(e) => handlePointerDown(e, 'move')}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className="absolute z-30 rounded-lg border border-black/20 dark:border-white/25 bg-white/68 dark:bg-slate-800/72 backdrop-blur-md shadow-lg cursor-grab active:cursor-grabbing ink-surface select-none"
    >
      {ticks}
      {/* Keep angle readout, rotate handle, and close button centered so they always stay reachable inside the page */}
      <div className="absolute inset-0 flex items-center justify-center gap-2.5 pointer-events-none">
        <span className="px-2 py-0.5 rounded-full bg-ink/80 text-white text-[10px] font-mono font-semibold tabular-nums">
          {ruler.angleDeg}°
        </span>
        <button
          type="button"
          onPointerDown={(e) => handlePointerDown(e, 'rotate')}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-7 h-7 rounded-full bg-studio-accent text-white flex items-center justify-center shadow pointer-events-auto cursor-grab active:cursor-grabbing"
          title="Drag to rotate ruler"
        >
          <RotateCw className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => updateSettings({ showRuler: false })}
          className="w-6 h-6 rounded-full bg-black/15 hover:bg-black/25 text-ink dark:text-white flex items-center justify-center pointer-events-auto"
          title="Hide ruler"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
