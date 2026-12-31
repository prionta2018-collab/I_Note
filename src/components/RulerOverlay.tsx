import React, { useRef } from 'react';
import { RotateCw, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export const RulerOverlay: React.FC<{ zoom: number; rotation?: number }> = ({ zoom, rotation = 0 }) => {
  const { settings, ruler, setRuler, updateSettings } = useAppStore();
  const dragRef = useRef<{
    mode: 'move' | 'rotate';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origAngle: number;
  } | null>(null);

  if (!settings.showRuler) return null;

  const handlePointerDown = (e: React.PointerEvent, mode: 'move' | 'rotate') => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origX: ruler.x,
      origY: ruler.y,
      origAngle: ruler.angleDeg,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    const d = dragRef.current;
    if (d.mode === 'move') {
      const rad = (-rotation * Math.PI) / 180;
      const dx = (e.clientX - d.startX) / zoom;
      const dy = (e.clientY - d.startY) / zoom;
      setRuler({
        x: d.origX + dx * Math.cos(rad) - dy * Math.sin(rad),
        y: d.origY + dx * Math.sin(rad) + dy * Math.cos(rad),
      });
    } else {
      const delta = (e.clientY - d.startY) * 0.45 + (e.clientX - d.startX) * 0.25;
      let next = Math.round(d.origAngle + delta) % 360;
      if (next > 180) next -= 360;
      if (next < -180) next += 360;
      // Gentle magnetic snap near 0°, ±45°, ±90°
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
  for (let i = 0; i <= ruler.length; i += 10) {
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
      style={{
        left: `${ruler.x - ruler.length / 2}px`,
        top: `${ruler.y - 30}px`,
        width: `${ruler.length}px`,
        height: '60px',
        transform: `rotate(${ruler.angleDeg}deg)`,
        transformOrigin: 'center center',
        touchAction: 'none',
      }}
      onPointerDown={(e) => handlePointerDown(e, 'move')}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className="absolute z-30 rounded-lg border border-black/20 dark:border-white/25 bg-white/68 dark:bg-slate-800/72 backdrop-blur-md shadow-lg cursor-grab active:cursor-grabbing ink-surface select-none"
    >
      {ticks}
      <div className="absolute inset-0 flex items-center justify-center gap-3 pointer-events-none">
        <span className="px-2 py-0.5 rounded-full bg-ink/80 text-white text-[10px] font-mono font-semibold tabular-nums">
          {ruler.angleDeg}°
        </span>
      </div>
      {/* Rotate handle */}
      <button
        type="button"
        onPointerDown={(e) => handlePointerDown(e, 'rotate')}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="absolute right-8 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-studio-accent text-white flex items-center justify-center shadow pointer-events-auto cursor-ew-resize"
        title="Drag to rotate ruler"
      >
        <RotateCw className="w-3.5 h-3.5" />
      </button>
      {/* Close */}
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => updateSettings({ showRuler: false })}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-black/15 hover:bg-black/25 text-ink dark:text-white flex items-center justify-center pointer-events-auto"
        title="Hide ruler"
      >
        <X className="w-3 h-3" />
      </button>
    </div>
  );
};
