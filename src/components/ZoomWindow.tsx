import React, { useCallback, useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, CornerDownLeft, Minus, Plus, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  detectPressureVariance,
  hitTestShape,
  hitTestStroke,
  hitTestTape,
  renderShape,
  renderStroke,
  smoothPoint,
  splitStrokeByEraser,
  trimStrokeByEraser,
} from '../lib/inkEngine';
import { renderTemplateToCanvas } from '../lib/templates';
import { getOrLoadPdfFromStorage, renderPdfPageToCanvas } from '../lib/pdfService';
import { makeId } from '../lib/id';
import type { NotebookPage, Stroke, StrokePoint } from '../types';

interface ZoomWindowProps {
  page: NotebookPage;
  pdfAssetKey?: string;
}

export const ZoomWindow: React.FC<ZoomWindowProps> = ({ page, pdfAssetKey }) => {
  const {
    settings,
    tools,
    zoomBox,
    setZoomBox,
    updateSettings,
    addStroke,
    mutateActivePage,
    toast,
  } = useAppStore();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bgCacheRef = useRef<HTMLCanvasElement | null>(null);
  const bgCacheKeyRef = useRef('');
  const liveStrokeRef = useRef<Stroke | null>(null);
  const eraserDirtyRef = useRef(false);
  const isErasingRef = useRef(false);
  const autoAdvanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const boxHeight = 160;
  const viewWidth = Math.max(320, Math.min(760, typeof window !== 'undefined' ? window.innerWidth - 64 : 680));
  const scale = viewWidth / zoomBox.width;
  const targetHeight = Math.round(boxHeight / scale);

  useEffect(() => {
    if (Math.abs(zoomBox.height - targetHeight) > 2) {
      setZoomBox({ height: targetHeight });
    }
  }, [targetHeight, zoomBox.height, setZoomBox]);

  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current) clearTimeout(autoAdvanceTimerRef.current);
    };
  }, []);

  // Cache rendered background (PDF page or template) offscreen so ZoomWindow draws crisply on PDFs too!
  const drawWindow = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(viewWidth * dpr);
    canvas.height = Math.round(boxHeight * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.scale(scale, scale);
    ctx.translate(-zoomBox.x, -zoomBox.y);

    if (bgCacheRef.current) {
      ctx.drawImage(bgCacheRef.current, 0, 0, page.width, page.height);
    } else {
      renderTemplateToCanvas(ctx, page.width, page.height, page.template, page.paperTheme);
    }

    for (const layer of page.layers) {
      if (!layer.visible) continue;
      ctx.save();
      ctx.globalAlpha = layer.opacity;
      for (const s of page.strokes) {
        if (s.layerId === layer.id && s.kind === 'highlighter') renderStroke(ctx, s);
      }
      for (const sh of page.shapes) {
        if (sh.layerId === layer.id) renderShape(ctx, sh);
      }
      for (const s of page.strokes) {
        if (s.layerId === layer.id && s.kind !== 'highlighter') renderStroke(ctx, s);
      }
      ctx.restore();
    }

    if (liveStrokeRef.current) {
      renderStroke(ctx, liveStrokeRef.current, true);
    }

    ctx.restore();

    if (settings.zoomAutoAdvance) {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = 'rgba(47, 90, 240, 0.08)';
      ctx.fillRect(viewWidth * 0.78, 0, viewWidth * 0.22, boxHeight);
      ctx.strokeStyle = 'rgba(47, 90, 240, 0.45)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(viewWidth * 0.78, 0);
      ctx.lineTo(viewWidth * 0.78, boxHeight);
      ctx.stroke();
      ctx.restore();
    }
  }, [boxHeight, page, scale, settings.zoomAutoAdvance, viewWidth, zoomBox.x, zoomBox.y]);

  useEffect(() => {
    if (!settings.showZoomWindow) return;
    const key = `${pdfAssetKey || 'tpl'}|${page.pdfPageNumber || 0}|${page.template}|${page.paperTheme}|${page.width}x${page.height}`;
    if (bgCacheKeyRef.current === key && bgCacheRef.current) {
      drawWindow();
      return;
    }

    let cancelled = false;
    const off = document.createElement('canvas');
    const MAX_CANVAS_PIXELS = 15_000_000;
    const bgDpr = Math.min(2, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, page.width * page.height)));
    off.width = Math.round(page.width * bgDpr);
    off.height = Math.round(page.height * bgDpr);

    const buildBg = async () => {
      if (pdfAssetKey && page.pdfPageNumber) {
        const doc = await getOrLoadPdfFromStorage(pdfAssetKey);
        if (doc && !cancelled) {
          await renderPdfPageToCanvas(doc, page.pdfPageNumber, off, page.width, page.height, bgDpr);
          bgCacheRef.current = off;
          bgCacheKeyRef.current = key;
          drawWindow();
          return;
        }
      }
      if (!cancelled) {
        const octx = off.getContext('2d')!;
        octx.scale(bgDpr, bgDpr);
        renderTemplateToCanvas(octx, page.width, page.height, page.template, page.paperTheme);
        bgCacheRef.current = off;
        bgCacheKeyRef.current = key;
        drawWindow();
      }
    };
    void buildBg();
    return () => {
      cancelled = true;
    };
  }, [settings.showZoomWindow, pdfAssetKey, page.pdfPageNumber, page.template, page.paperTheme, page.width, page.height, drawWindow]);

  useEffect(() => {
    if (settings.showZoomWindow) drawWindow();
  }, [settings.showZoomWindow, drawWindow]);

  if (!settings.showZoomWindow) return null;

  const toPagePoint = (e: React.PointerEvent): StrokePoint => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = zoomBox.x + (e.clientX - rect.left) / scale;
    const y = zoomBox.y + (e.clientY - rect.top) / scale;
    return {
      x,
      y,
      pressure: e.pressure > 0 ? e.pressure : 0.5,
      tiltX: e.tiltX,
      tiltY: e.tiltY,
      time: e.timeStamp || Date.now(),
    };
  };

  const runEraserAt = (px: number, py: number) => {
    const activeLayer = page.layers.find((l) => l.id === page.activeLayerId);
    if (!activeLayer || activeLayer.locked || !activeLayer.visible) return;
    const r = tools.eraserSize / 2;
    const hitsStroke = page.strokes.some(
      (s) =>
        s.layerId === page.activeLayerId &&
        (!tools.eraserHighlightOnly || s.kind === 'highlighter') &&
        hitTestStroke(s, px, py, r)
    );
    const hitsShape =
      tools.eraserEraseShapes &&
      !tools.eraserHighlightOnly &&
      page.shapes.some((sh) => sh.layerId === page.activeLayerId && hitTestShape(sh, px, py, r));
    const hitsTape =
      tools.eraserEraseTapes &&
      !tools.eraserHighlightOnly &&
      page.tapes.some((tp) => tp.layerId === page.activeLayerId && hitTestTape(tp, px, py, r));
    if (!hitsStroke && !hitsShape && !hitsTape) return;

    mutateActivePage((p) => {
      const layerStrokes = p.strokes.filter((s) => s.layerId === p.activeLayerId);
      const canTouch = (s: Stroke) =>
        s.layerId === p.activeLayerId && (!tools.eraserHighlightOnly || s.kind === 'highlighter');
      if (hitsStroke) {
        if (tools.eraserMode === 'stroke') {
          p.strokes = p.strokes.filter((s) => !canTouch(s) || !hitTestStroke(s, px, py, r));
        } else if (tools.eraserMode === 'trim') {
          p.strokes = p.strokes.flatMap((s) => (canTouch(s) ? trimStrokeByEraser(s, layerStrokes, px, py, r) : [s]));
        } else {
          p.strokes = p.strokes.flatMap((s) => (canTouch(s) ? splitStrokeByEraser(s, px, py, r) : [s]));
        }
      }
      if (hitsShape) {
        p.shapes = p.shapes.filter((sh) => sh.layerId !== p.activeLayerId || !hitTestShape(sh, px, py, r));
      }
      if (hitsTape) {
        p.tapes = p.tapes.filter((tp) => tp.layerId !== p.activeLayerId || !hitTestTape(tp, px, py, r));
      }
    }, !eraserDirtyRef.current);
    eraserDirtyRef.current = true;
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (tools.pencilOnlyMode && e.pointerType !== 'pen') return;
    const activeLayer = page.layers.find((l) => l.id === page.activeLayerId);
    if (!activeLayer || activeLayer.locked || !activeLayer.visible) {
      toast('Active layer is locked or hidden', 'info');
      return;
    }
    if (autoAdvanceTimerRef.current) clearTimeout(autoAdvanceTimerRef.current);
    (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
    const pt = toPagePoint(e);

    if (tools.activeTool === 'eraser') {
      isErasingRef.current = true;
      eraserDirtyRef.current = false;
      runEraserAt(pt.x, pt.y);
      return;
    }

    const isHl = tools.activeTool === 'highlighter';
    liveStrokeRef.current = {
      id: makeId('str'),
      layerId: page.activeLayerId,
      kind: isHl ? 'highlighter' : tools.penKind,
      color: isHl ? tools.highlighterColor : tools.penColor,
      size: isHl ? tools.highlighterSize : tools.penSize,
      opacity: isHl ? tools.highlighterOpacity : tools.penOpacity,
      useVelocity: tools.pencilInputMode === 'velocity',
      smoothing: tools.penSmoothing,
      points: [pt],
      createdAt: Date.now(),
    };
    drawWindow();
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (tools.activeTool === 'eraser' && isErasingRef.current) {
      const pt = toPagePoint(e);
      runEraserAt(pt.x, pt.y);
      return;
    }
    const stroke = liveStrokeRef.current;
    if (!stroke) return;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    const rect = canvasRef.current!.getBoundingClientRect();
    for (const ev of events) {
      const raw: StrokePoint = {
        x: zoomBox.x + (ev.clientX - rect.left) / scale,
        y: zoomBox.y + (ev.clientY - rect.top) / scale,
        pressure: ev.pressure > 0 ? ev.pressure : 0.5,
        tiltX: ev.tiltX,
        tiltY: ev.tiltY,
        time: ev.timeStamp || Date.now(),
      };
      const prev = stroke.points[stroke.points.length - 1] ?? null;
      stroke.points.push(smoothPoint(prev, raw, tools.penSmoothing));
    }
    stroke.useVelocity = detectPressureVariance(stroke.points, tools.pencilInputMode);
    drawWindow();
  };

  const handlePointerUp = () => {
    if (isErasingRef.current) {
      isErasingRef.current = false;
      eraserDirtyRef.current = false;
      return;
    }
    const stroke = liveStrokeRef.current;
    if (!stroke) return;
    liveStrokeRef.current = null;
    addStroke(stroke);

    const lastPt = stroke.points[stroke.points.length - 1];
    if (settings.zoomAutoAdvance && lastPt && lastPt.x > zoomBox.x + zoomBox.width * 0.76) {
      autoAdvanceTimerRef.current = setTimeout(() => {
        const nextX = zoomBox.x + zoomBox.width * 0.55;
        if (nextX + zoomBox.width > page.width - 10) {
          setZoomBox({ x: 40, y: Math.min(page.height - zoomBox.height, zoomBox.y + zoomBox.height * 0.85) });
        } else {
          setZoomBox({ x: nextX });
        }
      }, 420);
    }
  };

  const stepLeft = () => setZoomBox({ x: Math.max(0, zoomBox.x - zoomBox.width * 0.55) });
  const stepRight = () => setZoomBox({ x: Math.min(Math.max(0, page.width - zoomBox.width), zoomBox.x + zoomBox.width * 0.55) });
  const carriageReturn = () => setZoomBox({ x: 40, y: Math.min(Math.max(0, page.height - zoomBox.height), zoomBox.y + zoomBox.height * 0.85) });

  return (
    <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-40 rounded-2xl glass-panel border border-black/12 dark:border-white/15 shadow-popover overflow-hidden animate-fade-in-up">
      <div className="px-3 py-1.5 flex items-center justify-between gap-2 border-b border-black/8 dark:border-white/10 text-[11px]">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-studio-accent">Zoom Box</span>
          <button
            onClick={() => setZoomBox({ width: Math.max(180, zoomBox.width - 40) })}
            className="p-1 rounded hover:bg-black/8 dark:hover:bg-white/10"
            title="Magnify more"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setZoomBox({ width: Math.min(620, zoomBox.width + 40) })}
            className="p-1 rounded hover:bg-black/8 dark:hover:bg-white/10"
            title="Magnify less"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button onClick={stepLeft} className="p-1 rounded hover:bg-black/8 dark:hover:bg-white/10" title="Move left">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={carriageReturn}
            className="px-2 py-0.5 rounded bg-ink/6 dark:bg-white/10 hover:bg-ink/12 flex items-center gap-1 font-medium"
            title="Next line"
          >
            <CornerDownLeft className="w-3 h-3" /> Return
          </button>
          <button onClick={stepRight} className="p-1 rounded hover:bg-black/8 dark:hover:bg-white/10" title="Move right">
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            onClick={() => updateSettings({ zoomAutoAdvance: !settings.zoomAutoAdvance })}
            className={`px-2 py-0.5 rounded font-medium ${
              settings.zoomAutoAdvance ? 'bg-studio-accent text-white' : 'bg-black/6 dark:bg-white/10'
            }`}
          >
            Auto
          </button>
          <button
            onClick={() => updateSettings({ showZoomWindow: false })}
            className="p-1 rounded hover:bg-black/8 dark:hover:bg-white/10 ml-1"
            title="Close zoom box"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <canvas
        ref={canvasRef}
        style={{ width: `${viewWidth}px`, height: `${boxHeight}px`, touchAction: 'none' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="block ink-surface cursor-crosshair"
      />
    </div>
  );
};
