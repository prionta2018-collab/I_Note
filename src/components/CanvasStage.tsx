import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Layers,
  Trash2,
  X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  detectPressureVariance,
  getStrokeBounds,
  hitTestShape,
  hitTestStroke,
  hitTestTape,
  pointInPolygon,
  recognizeShape,
  renderShape,
  renderStroke,
  smoothPoint,
  snapToRuler,
  splitStrokeByEraser,
  trimStrokeByEraser,
} from '../lib/inkEngine';
import { renderTemplateToCanvas } from '../lib/templates';
import { extractPdfPageLinks, getOrLoadPdfFromStorage, renderPdfPageToCanvas } from '../lib/pdfService';
import { storage } from '../lib/storage';
import { makeId } from '../lib/id';
import type {
  ImageObject,
  Notebook,
  NotebookPage,
  PdfLinkRect,
  SelectionState,
  ShapeObject,
  Stroke,
  StrokePoint,
  TapeObject,
  TapeStyle,
} from '../types';
import { RulerOverlay } from './RulerOverlay';

interface CanvasStageProps {
  notebook: Notebook;
  page: NotebookPage;
  isActivePage: boolean;
  zoom: number;
  onActivatePage: () => void;
  onJumpToPdfPage: (pageNumber: number) => void;
}

interface LaserDot {
  x: number;
  y: number;
  time: number;
}

const ResolvedImage: React.FC<{
  img: ImageObject;
  opacity: number;
  selected: boolean;
  onDragStart: (e: React.PointerEvent) => void;
  onResizeStart: (e: React.PointerEvent) => void;
}> = ({ img, opacity, selected, onDragStart, onResizeStart }) => {
  const [src, setSrc] = useState(img.dataUrl || '');
  useEffect(() => {
    if (img.dataUrl) {
      setSrc(img.dataUrl);
      return;
    }
    let alive = true;
    let objUrl = '';
    void storage.getBlob(img.assetKey).then((blob) => {
      if (!alive || !blob) return;
      objUrl = URL.createObjectURL(blob);
      setSrc(objUrl);
    });
    return () => {
      alive = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [img.assetKey, img.dataUrl]);

  if (!src) return null;
  return (
    <div
      style={{
        left: `${img.x}px`,
        top: `${img.y}px`,
        width: `${img.width}px`,
        height: `${img.height}px`,
        opacity: opacity * img.opacity,
        transform: `rotate(${img.rotation}deg)`,
      }}
      onPointerDown={onDragStart}
      className={`absolute select-none ${selected ? 'ring-2 ring-studio-accent rounded' : ''}`}
    >
      <img src={src} alt="" draggable={false} className="w-full h-full object-contain pointer-events-none" />
      {selected && (
        <div
          onPointerDown={onResizeStart}
          className="absolute -bottom-2 -right-2 w-4 h-4 rounded-full bg-studio-accent border-2 border-white shadow cursor-nwse-resize"
        />
      )}
    </div>
  );
};

export const CanvasStage: React.FC<CanvasStageProps> = ({
  notebook,
  page,
  isActivePage,
  zoom,
  onActivatePage,
  onJumpToPdfPage,
}) => {
  const {
    tools,
    settings,
    ruler,
    zoomBox,
    setZoomBox,
    selection,
    setSelection,
    clearSelection,
    updateTools,
    addStroke,
    addShape,
    addText,
    updateText,
    updateImage,
    addTape,
    toggleTapeReveal,
    mutateActivePage,
    pushActiveHistorySnapshot,
    deleteSelection,
    recolorSelection,
    duplicateSelection,
    moveSelectionToLayer,
    moveSelectionBy,
    scaleSelection,
    requestAudioSeek,
    undo,
    redo,
    setEditorZoom,
    toast,
  } = useAppStore();

  const bgCanvasRef = useRef<HTMLCanvasElement>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const [pdfLinks, setPdfLinks] = useState<PdfLinkRect[]>([]);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [moveLayerMenu, setMoveLayerMenu] = useState(false);

  // Active gesture / drawing refs (kept out of React state for crisp 60fps Apple Pencil latency!)
  const liveStrokeRef = useRef<Stroke | null>(null);
  const shapeStartRef = useRef<{ x: number; y: number } | null>(null);
  const liveShapeRef = useRef<ShapeObject | null>(null);
  const lassoPolyRef = useRef<Array<{ x: number; y: number }>>([]);
  const tapeDraftRef = useRef<{ startX: number; startY: number; curX: number; curY: number } | null>(null);
  const snapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const snappedShapeRef = useRef<ShapeObject | null>(null);
  const laserTrailRef = useRef<LaserDot[]>([]);
  const laserRafRef = useRef<number | null>(null);
  const eraserDirtyRef = useRef(false);
  const eraserCursorRef = useRef<{ x: number; y: number; down: boolean } | null>(null);
  const eraserCircleElRef = useRef<HTMLDivElement>(null);
  const isPenDownRef = useRef(false);
  const activeDrawingPointerIdRef = useRef<number | null>(null);
  const lastPenTimeRef = useRef(0);
  const detectedNoPressureRef = useRef<boolean | null>(null);
  const selDragRef = useRef<{ mode: 'move' | 'scale'; lastX: number; lastY: number } | null>(null);

  // Multi-touch gesture tracking (2-finger tap undo, 3-finger tap redo, pinch zoom)
  const activeTouchesRef = useRef<Map<number, { x: number; y: number; startTime: number }>>(new Map());
  const touchPeakCountRef = useRef(0);
  const touchMovedRef = useRef(false);
  const touchCancelledRef = useRef(false);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  // Cap backing canvas area safely under iPadOS Safari's ~16.7M pixel limit so large whiteboards never render blank!
  const MAX_CANVAS_PIXELS = 15_000_000;
  const rawDpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const pageArea = Math.max(1, page.width * page.height);
  const dpr = Math.min(rawDpr, Math.sqrt(MAX_CANVAS_PIXELS / pageArea));
  const canvasW = Math.round(page.width * dpr);
  const canvasH = Math.round(page.height * dpr);

  // 1. Render Background Layer (Template OR PDF Page)
  useEffect(() => {
    let cancelled = false;
    const canvas = bgCanvasRef.current;
    if (!canvas) return;
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const renderBg = async () => {
      if (notebook.pdfAssetKey && page.pdfPageNumber) {
        const doc = await getOrLoadPdfFromStorage(notebook.pdfAssetKey);
        if (doc && !cancelled) {
          await renderPdfPageToCanvas(doc, page.pdfPageNumber, canvas, page.width, page.height, dpr);
          const links = await extractPdfPageLinks(doc, page.pdfPageNumber);
          if (!cancelled) setPdfLinks(links);
          return;
        }
      }
      if (!cancelled) {
        setPdfLinks([]);
        ctx.save();
        ctx.scale(dpr, dpr);
        renderTemplateToCanvas(ctx, page.width, page.height, page.template, page.paperTheme);
        ctx.restore();
      }
    };
    void renderBg();
    return () => {
      cancelled = true;
    };
  }, [notebook.pdfAssetKey, page.pdfPageNumber, page.template, page.paperTheme, page.width, page.height, canvasW, canvasH, dpr]);

  // 2. Render Committed Ink & Shapes Layer
  useEffect(() => {
    const canvas = inkCanvasRef.current;
    if (!canvas) return;
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.save();
    ctx.scale(dpr, dpr);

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

    ctx.restore();
  }, [page.layers, page.strokes, page.shapes, canvasW, canvasH, dpr]);

  // Keep live canvas sized
  useEffect(() => {
    const c = liveCanvasRef.current;
    if (!c) return;
    c.width = canvasW;
    c.height = canvasH;
  }, [canvasW, canvasH]);

  const drawLiveOverlay = () => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.save();
    ctx.scale(dpr, dpr);

    if (snappedShapeRef.current) {
      renderShape(ctx, snappedShapeRef.current);
    } else if (liveStrokeRef.current) {
      renderStroke(ctx, liveStrokeRef.current, true);
    }

    if (liveShapeRef.current) {
      renderShape(ctx, liveShapeRef.current);
    }

    // Freehand Lasso loop
    if (lassoPolyRef.current.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#2F5AF0';
      ctx.fillStyle = 'rgba(47, 90, 240, 0.08)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(lassoPolyRef.current[0].x, lassoPolyRef.current[0].y);
      for (let i = 1; i < lassoPolyRef.current.length; i++) {
        ctx.lineTo(lassoPolyRef.current[i].x, lassoPolyRef.current[i].y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Tape draft preview
    if (tapeDraftRef.current) {
      const td = tapeDraftRef.current;
      const dx = td.curX - td.startX;
      const dy = td.curY - td.startY;
      const len = Math.max(20, Math.hypot(dx, dy));
      const ang = Math.atan2(dy, dx);
      ctx.save();
      ctx.translate(td.startX, td.startY);
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(59, 92, 240, 0.65)';
      ctx.beginPath();
      ctx.roundRect(0, -tools.tapeHeight / 2, len, tools.tapeHeight, 4);
      ctx.fill();
      ctx.restore();
    }

    // Laser pointer glowing trail / dot
    const now = performance.now();
    laserTrailRef.current = laserTrailRef.current.filter((pt) =>
      tools.laserMode === 'dot' ? now - pt.time < 220 : now - pt.time < 1300
    );
    if (laserTrailRef.current.length > 0) {
      ctx.save();
      if (tools.laserMode === 'dot') {
        const last = laserTrailRef.current[laserTrailRef.current.length - 1];
        ctx.shadowColor = tools.laserColor;
        ctx.shadowBlur = 18;
        ctx.fillStyle = tools.laserColor;
        ctx.beginPath();
        ctx.arc(last.x, last.y, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(last.x, last.y, 4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        for (let i = 1; i < laserTrailRef.current.length; i++) {
          const p0 = laserTrailRef.current[i - 1];
          const p1 = laserTrailRef.current[i];
          const age = (now - p1.time) / 1300;
          const alpha = Math.max(0, 1 - age);
          ctx.strokeStyle = tools.laserColor;
          ctx.shadowColor = tools.laserColor;
          ctx.shadowBlur = 12;
          ctx.globalAlpha = alpha;
          ctx.lineCap = 'round';
          ctx.lineWidth = Math.max(2, 8 * alpha);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    ctx.restore();
  };

  const kickLaserLoop = () => {
    if (laserRafRef.current !== null) return;
    const tick = () => {
      drawLiveOverlay();
      if (laserTrailRef.current.length > 0) {
        laserRafRef.current = requestAnimationFrame(tick);
      } else {
        laserRafRef.current = null;
      }
    };
    laserRafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    return () => {
      if (laserRafRef.current !== null) cancelAnimationFrame(laserRafRef.current);
      if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
    };
  }, []);

  // Hard-block iPadOS Safari native text selection & Copy/LookUp/Translate callout on Apple Pencil,
  // while letting DIRECT FINGER touches scroll smoothly up & down when Pencil-Only mode is ON!
  useEffect(() => {
    const canvas = liveCanvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const hasStylusTouch = (e: TouchEvent) => {
      for (let i = 0; i < e.touches.length; i++) {
        const touch = e.touches[i] as Touch & { touchType?: string };
        if (touch.touchType === 'stylus') return true;
      }
      return false;
    };

    const blockSelection = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) return;
      e.preventDefault();
    };

    const onTouchStart = (e: TouchEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) return;
      if (hasStylusTouch(e) || isPenDownRef.current) {
        e.preventDefault();
        return;
      }
      // In Pencil-Only mode (or Pan tool), single-finger scrolls natively, while 2-finger pinch drives app zoom!
      if (tools.pencilOnlyMode || tools.activeTool === 'pan') {
        if (e.touches.length === 2) {
          e.preventDefault();
          const d = Math.hypot(
            e.touches[1].clientX - e.touches[0].clientX,
            e.touches[1].clientY - e.touches[0].clientY
          );
          pinchStartRef.current = { dist: d, zoom: zoomRef.current };
          touchMovedRef.current = true;
        }
        return;
      }
      e.preventDefault();
    };

    const onTouchMove = (e: TouchEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) return;
      if (hasStylusTouch(e) || isPenDownRef.current) {
        e.preventDefault();
        return;
      }
      if (tools.pencilOnlyMode || tools.activeTool === 'pan') {
        if (e.touches.length === 2 && pinchStartRef.current && pinchStartRef.current.dist > 10) {
          e.preventDefault();
          touchMovedRef.current = true;
          const d = Math.hypot(
            e.touches[1].clientX - e.touches[0].clientX,
            e.touches[1].clientY - e.touches[0].clientY
          );
          setEditorZoom(pinchStartRef.current.zoom * (d / pinchStartRef.current.dist));
        }
        return;
      }
      e.preventDefault();
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchStartRef.current = null;
      }
    };

    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd, { passive: true });
    canvas.addEventListener('touchcancel', onTouchEnd, { passive: true });
    canvas.addEventListener('contextmenu', blockSelection, { passive: false });
    stage.addEventListener('selectstart', blockSelection, { passive: false });
    stage.addEventListener('contextmenu', blockSelection, { passive: false });

    return () => {
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
      canvas.removeEventListener('touchcancel', onTouchEnd);
      canvas.removeEventListener('contextmenu', blockSelection);
      stage.removeEventListener('selectstart', blockSelection);
      stage.removeEventListener('contextmenu', blockSelection);
    };
  }, [tools.activeTool, tools.pencilOnlyMode, setEditorZoom]);

  // Update live circular Eraser cursor directly on DOM (zero React re-render overhead = silky 60fps!)
  const updateEraserCursor = (pos: { x: number; y: number; down: boolean } | null) => {
    eraserCursorRef.current = pos;
    const el = eraserCircleElRef.current;
    if (!el) return;
    if (!pos || tools.activeTool !== 'eraser') {
      el.style.opacity = '0';
      return;
    }
    const d = tools.eraserSize;
    el.style.width = `${d}px`;
    el.style.height = `${d}px`;
    el.style.transform = `translate(${pos.x - d / 2}px, ${pos.y - d / 2}px)`;
    el.style.opacity = '1';
    el.style.backgroundColor = pos.down ? 'rgba(46, 79, 168, 0.16)' : 'rgba(255, 255, 255, 0.22)';
  };

  useEffect(() => {
    if (tools.activeTool !== 'eraser') {
      updateEraserCursor(null);
    }
  }, [tools.activeTool, tools.eraserSize]);

  const toPagePoint = (clientX: number, clientY: number, pressure = 0.5, tiltX = 0, tiltY = 0, time = Date.now()): StrokePoint => {
    const rect = stageRef.current!.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    // Invert page rotation (0 / 90 / 180 / 270) and scale around the page center!
    const rad = (-(page.rotation || 0) * Math.PI) / 180;
    const dx = (clientX - cx) / zoom;
    const dy = (clientY - cy) / zoom;
    const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
    return {
      x: rx + page.width / 2,
      y: ry + page.height / 2,
      pressure: pressure > 0 ? pressure : 0.5,
      tiltX,
      tiltY,
      time,
    };
  };

  const toPageDelta = (clientDx: number, clientDy: number) => {
    const rad = (-(page.rotation || 0) * Math.PI) / 180;
    const dx = clientDx / zoom;
    const dy = clientDy / zoom;
    return {
      dx: dx * Math.cos(rad) - dy * Math.sin(rad),
      dy: dx * Math.sin(rad) + dy * Math.cos(rad),
    };
  };

  /** Hit-test visible Study Tape strips so users can tap-to-reveal even while Pen/Highlighter is active */
  const findTapeAt = (px: number, py: number): TapeObject | null => {
    for (let i = page.tapes.length - 1; i >= 0; i--) {
      const tp = page.tapes[i];
      const layer = page.layers.find((l) => l.id === tp.layerId);
      if (!layer?.visible) continue;
      const cx = tp.x + tp.width / 2;
      const cy = tp.y + tp.height / 2;
      const rad = (-tp.angle * Math.PI) / 180;
      const dx = px - cx;
      const dy = py - cy;
      const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
      if (Math.abs(lx) <= tp.width / 2 + 4 && Math.abs(ly) <= tp.height / 2 + 4) {
        return tp;
      }
    }
    return null;
  };

  const isActiveLayerLocked = () => {
    const layer = page.layers.find((l) => l.id === page.activeLayerId);
    return layer?.locked || !layer?.visible;
  };

  const runEraserAt = (px: number, py: number) => {
    const r = tools.eraserSize / 2;
    const activeLayer = page.layers.find((l) => l.id === page.activeLayerId);
    if (activeLayer?.locked) return;

    // Fast read-only hit-test BEFORE calling mutateActivePage so empty-space swipes do zero cloning & zero IndexedDB writes!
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

    let changed = false;
    mutateActivePage((p) => {
      const layerStrokes = p.strokes.filter((s) => s.layerId === p.activeLayerId);
      const canTouchStroke = (s: Stroke) =>
        s.layerId === p.activeLayerId && (!tools.eraserHighlightOnly || s.kind === 'highlighter');

      if (hitsStroke) {
        if (tools.eraserMode === 'stroke') {
          const beforeS = p.strokes.length;
          p.strokes = p.strokes.filter((s) => !canTouchStroke(s) || !hitTestStroke(s, px, py, r));
          if (p.strokes.length !== beforeS) changed = true;
        } else if (tools.eraserMode === 'trim') {
          const next: Stroke[] = [];
          for (const s of p.strokes) {
            if (!canTouchStroke(s)) {
              next.push(s);
              continue;
            }
            const trimmed = trimStrokeByEraser(s, layerStrokes, px, py, r);
            if (trimmed.length !== 1 || trimmed[0] !== s) changed = true;
            next.push(...trimmed);
          }
          p.strokes = next;
        } else {
          const next: Stroke[] = [];
          for (const s of p.strokes) {
            if (!canTouchStroke(s)) {
              next.push(s);
              continue;
            }
            const split = splitStrokeByEraser(s, px, py, r);
            if (split.length !== 1 || split[0] !== s) changed = true;
            next.push(...split);
          }
          p.strokes = next;
        }
      }

      if (hitsShape) {
        const bSh = p.shapes.length;
        p.shapes = p.shapes.filter((sh) => sh.layerId !== p.activeLayerId || !hitTestShape(sh, px, py, r));
        if (p.shapes.length !== bSh) changed = true;
      }

      if (hitsTape) {
        const bTp = p.tapes.length;
        p.tapes = p.tapes.filter((tp) => tp.layerId !== p.activeLayerId || !hitTestTape(tp, px, py, r));
        if (p.tapes.length !== bTp) changed = true;
      }
    }, !eraserDirtyRef.current);
    if (changed) eraserDirtyRef.current = true;
  };

  const finishLasso = () => {
    const poly = lassoPolyRef.current;
    lassoPolyRef.current = [];
    drawLiveOverlay();
    if (poly.length < 3) return;

    const strokeIds: string[] = [];
    const shapeIds: string[] = [];
    const textIds: string[] = [];
    const imageIds: string[] = [];
    const tapeIds: string[] = [];

    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    const expand = (x1: number, y1: number, x2: number, y2: number) => {
      minX = Math.min(minX, x1);
      minY = Math.min(minY, y1);
      maxX = Math.max(maxX, x2);
      maxY = Math.max(maxY, y2);
    };

    const visibleIds = new Set(page.layers.filter((l) => l.visible && !l.locked).map((l) => l.id));

    for (const s of page.strokes) {
      if (!visibleIds.has(s.layerId)) continue;
      if (s.points.some((pt) => pointInPolygon(pt.x, pt.y, poly))) {
        strokeIds.push(s.id);
        const b = getStrokeBounds(s);
        expand(b.minX, b.minY, b.maxX, b.maxY);
      }
    }
    for (const sh of page.shapes) {
      if (!visibleIds.has(sh.layerId)) continue;
      const cx = (sh.x1 + sh.x2) / 2;
      const cy = (sh.y1 + sh.y2) / 2;
      if (pointInPolygon(cx, cy, poly)) {
        shapeIds.push(sh.id);
        expand(Math.min(sh.x1, sh.x2), Math.min(sh.y1, sh.y2), Math.max(sh.x1, sh.x2), Math.max(sh.y1, sh.y2));
      }
    }
    for (const t of page.texts) {
      if (!visibleIds.has(t.layerId)) continue;
      if (pointInPolygon(t.x + t.width / 2, t.y + t.height / 2, poly)) {
        textIds.push(t.id);
        expand(t.x, t.y, t.x + t.width, t.y + t.height);
      }
    }
    for (const im of page.images) {
      if (!visibleIds.has(im.layerId)) continue;
      if (pointInPolygon(im.x + im.width / 2, im.y + im.height / 2, poly)) {
        imageIds.push(im.id);
        expand(im.x, im.y, im.x + im.width, im.y + im.height);
      }
    }
    for (const tp of page.tapes) {
      if (!visibleIds.has(tp.layerId)) continue;
      if (pointInPolygon(tp.x + tp.width / 2, tp.y + tp.height / 2, poly)) {
        tapeIds.push(tp.id);
        expand(tp.x, tp.y, tp.x + tp.width, tp.y + tp.height);
      }
    }

    const total = strokeIds.length + shapeIds.length + textIds.length + imageIds.length + tapeIds.length;
    if (total === 0) {
      clearSelection();
      return;
    }

    const nextSel: SelectionState = {
      strokeIds,
      shapeIds,
      textIds,
      imageIds,
      tapeIds,
      bounds: { x: minX - 8, y: minY - 8, width: maxX - minX + 16, height: maxY - minY + 16 },
    };
    setSelection(nextSel);
  };

  // Pointer handlers on the active canvas surface
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    setSelectedObjectId(null);
    // Clear any accidental native WebKit text selection immediately
    if (typeof window !== 'undefined') {
      window.getSelection()?.removeAllRanges();
    }

    if (e.pointerType === 'pen') {
      isPenDownRef.current = true;
      lastPenTimeRef.current = Date.now();
    }

    // Multi-touch tracking: in Pencil-Only mode, fingers natively scroll/pinch (except quick tap on Study Tape or 2/3-finger tap Undo/Redo).
    if (e.pointerType === 'touch') {
      if (isPenDownRef.current || activeDrawingPointerIdRef.current !== null || Date.now() - lastPenTimeRef.current < 450) {
        return;
      }
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY, startTime: Date.now() });
      const count = activeTouchesRef.current.size;
      if (count > touchPeakCountRef.current) touchPeakCountRef.current = count;
      if (count === 1) {
        touchMovedRef.current = false;
        touchCancelledRef.current = false;
      }
      if (count === 2 && !tools.pencilOnlyMode) {
        const pts = Array.from(activeTouchesRef.current.values());
        pinchStartRef.current = {
          dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
          zoom,
        };
        liveStrokeRef.current = null;
        activeDrawingPointerIdRef.current = null;
        drawLiveOverlay();
        return;
      }
      if (count >= 2) return;
      if (tools.pencilOnlyMode) {
        const touchPt = toPagePoint(e.clientX, e.clientY);
        const hitTape = findTapeAt(touchPt.x, touchPt.y);
        if (hitTape) {
          toggleTapeReveal(hitTape.id);
        }
        return;
      }
    }

    // Track single active drawing pointer so accidental palm touches never hijack or terminate the current stroke!
    if (activeDrawingPointerIdRef.current !== null && activeDrawingPointerIdRef.current !== e.pointerId) {
      return;
    }

    if (tools.activeTool === 'pan') return;
    if (!isActivePage) {
      onActivatePage();
    }
    e.preventDefault();

    const rawPt = toPagePoint(e.clientX, e.clientY, e.pressure, e.tiltX, e.tiltY, e.timeStamp || Date.now());

    // Audio Sync Jump mode: tap stroke to seek lecture audio
    if (tools.activeTool === 'audio-jump') {
      const hit = page.strokes.find((s) => s.audioRef && hitTestStroke(s, rawPt.x, rawPt.y, 16));
      if (hit?.audioRef) {
        requestAudioSeek(hit.audioRef.recordingId, hit.audioRef.offsetMs);
        toast('Jumping to linked lecture audio…', 'success');
      } else {
        toast('No audio-linked stroke at this spot', 'info');
      }
      return;
    }

    if (tools.activeTool === 'laser') {
      activeDrawingPointerIdRef.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      laserTrailRef.current.push({ x: rawPt.x, y: rawPt.y, time: performance.now() });
      kickLaserLoop();
      return;
    }

    if (isActiveLayerLocked()) {
      toast('Active layer is locked or hidden', 'info');
      return;
    }

    activeDrawingPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);

    if (tools.activeTool === 'text') {
      const id = makeId('txt');
      addText({
        id,
        layerId: page.activeLayerId,
        x: Math.max(12, rawPt.x - 10),
        y: Math.max(12, rawPt.y - 12),
        width: 240,
        height: 44,
        text: '',
        fontFamily: tools.textFontFamily,
        fontSize: tools.textFontSize,
        color: tools.textColor,
        backgroundColor: null,
        borderColor: null,
        bold: false,
        italic: false,
        underline: false,
        align: 'left',
        createdAt: Date.now(),
      });
      setEditingTextId(id);
      return;
    }

    if (tools.activeTool === 'eraser') {
      eraserDirtyRef.current = false;
      updateEraserCursor({ x: rawPt.x, y: rawPt.y, down: true });
      runEraserAt(rawPt.x, rawPt.y);
      return;
    }

    if (tools.activeTool === 'lasso') {
      clearSelection();
      lassoPolyRef.current = [{ x: rawPt.x, y: rawPt.y }];
      drawLiveOverlay();
      return;
    }

    if (tools.activeTool === 'shape') {
      shapeStartRef.current = { x: rawPt.x, y: rawPt.y };
      liveShapeRef.current = {
        id: makeId('shp'),
        layerId: page.activeLayerId,
        kind: tools.shapeKind,
        x1: rawPt.x,
        y1: rawPt.y,
        x2: rawPt.x,
        y2: rawPt.y,
        color: tools.shapeColor,
        fillColor: tools.shapeFillColor,
        strokeWidth: tools.shapeWidth,
        dashed: tools.shapeDashed,
        opacity: 1,
        createdAt: Date.now(),
      };
      drawLiveOverlay();
      return;
    }

    if (tools.activeTool === 'tape') {
      tapeDraftRef.current = { startX: rawPt.x, startY: rawPt.y, curX: rawPt.x, curY: rawPt.y };
      drawLiveOverlay();
      return;
    }

    // Pen or Highlighter stroke start (with optional digital ruler edge snapping!)
    let startPt = rawPt;
    if (settings.showRuler) {
      const snapped = snapToRuler(rawPt, ruler);
      if (snapped.snapped) startPt = { ...rawPt, x: snapped.x, y: snapped.y };
    }

    const isHl = tools.activeTool === 'highlighter';
    const initialUseVelocity =
      tools.pencilInputMode === 'velocity'
        ? true
        : tools.pencilInputMode === 'pressure'
          ? false
          : detectedNoPressureRef.current ?? false;
    snappedShapeRef.current = null;
    snapAnchorRef.current = { x: startPt.x, y: startPt.y };
    liveStrokeRef.current = {
      id: makeId('str'),
      layerId: page.activeLayerId,
      kind: isHl ? 'highlighter' : tools.penKind,
      color: isHl ? tools.highlighterColor : tools.penColor,
      size: isHl ? tools.highlighterSize : tools.penSize,
      opacity: isHl ? tools.highlighterOpacity : tools.penOpacity,
      useVelocity: initialUseVelocity,
      smoothing: tools.penSmoothing,
      points: [startPt],
      createdAt: Date.now(),
    };
    drawLiveOverlay();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'pen') {
      lastPenTimeRef.current = Date.now();
    }

    if (e.pointerType === 'touch' && activeTouchesRef.current.has(e.pointerId)) {
      if (isPenDownRef.current || activeDrawingPointerIdRef.current !== null || Date.now() - lastPenTimeRef.current < 700) {
        return;
      }
      const prev = activeTouchesRef.current.get(e.pointerId)!;
      if (Math.hypot(e.clientX - prev.x, e.clientY - prev.y) > 10) touchMovedRef.current = true;
      activeTouchesRef.current.set(e.pointerId, { ...prev, x: e.clientX, y: e.clientY });

      if (activeTouchesRef.current.size === 2 && pinchStartRef.current && !tools.pencilOnlyMode) {
        const pts = Array.from(activeTouchesRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (pinchStartRef.current.dist > 10) {
          setEditorZoom(pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist));
        }
        return;
      }
      if (tools.pencilOnlyMode) return;
    }

    // Ignore secondary/palm pointers while another pointer owns the active stroke
    if (activeDrawingPointerIdRef.current !== null && e.pointerId !== activeDrawingPointerIdRef.current) {
      return;
    }

    const pt = toPagePoint(e.clientX, e.clientY, e.pressure, e.tiltX, e.tiltY, e.timeStamp || Date.now());

    if (tools.activeTool === 'eraser') {
      const isDown = e.buttons > 0 || e.pointerType === 'touch' || (e.pointerType === 'pen' && e.pressure > 0);
      updateEraserCursor({ x: pt.x, y: pt.y, down: isDown });
      if (isDown) {
        runEraserAt(pt.x, pt.y);
      }
      return;
    }

    if (tools.activeTool === 'laser') {
      if (e.buttons > 0 || e.pointerType === 'pen' || e.pointerType === 'touch') {
        laserTrailRef.current.push({ x: pt.x, y: pt.y, time: performance.now() });
        kickLaserLoop();
      }
      return;
    }

    if (tools.activeTool === 'lasso' && lassoPolyRef.current.length > 0) {
      lassoPolyRef.current.push({ x: pt.x, y: pt.y });
      drawLiveOverlay();
      return;
    }

    if (tools.activeTool === 'shape' && liveShapeRef.current && shapeStartRef.current) {
      liveShapeRef.current = { ...liveShapeRef.current, x2: pt.x, y2: pt.y };
      drawLiveOverlay();
      return;
    }

    if (tools.activeTool === 'tape' && tapeDraftRef.current) {
      tapeDraftRef.current.curX = pt.x;
      tapeDraftRef.current.curY = pt.y;
      drawLiveOverlay();
      return;
    }

    const stroke = liveStrokeRef.current;
    if (!stroke) return;

    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    for (const ev of events) {
      let next = toPagePoint(ev.clientX, ev.clientY, ev.pressure, ev.tiltX, ev.tiltY, ev.timeStamp || Date.now());
      if (settings.showRuler) {
        const snapped = snapToRuler(next, ruler);
        if (snapped.snapped) next = { ...next, x: snapped.x, y: snapped.y };
      }
      if (stroke.kind === 'highlighter' && tools.highlighterStraightLine && stroke.points.length >= 1) {
        stroke.points = [stroke.points[0], { ...next, y: stroke.points[0].y }];
      } else {
        const last = stroke.points[stroke.points.length - 1] ?? null;
        stroke.points.push(smoothPoint(last, next, tools.penSmoothing));
      }
    }

    // Auto-detect Apple Pencil USB-C flat pressure only ONCE after enough samples so thickness never jumps mid-stroke!
    if (
      stroke.kind !== 'highlighter' &&
      tools.pencilInputMode === 'auto' &&
      detectedNoPressureRef.current === null &&
      stroke.points.length >= 10
    ) {
      const noPressure = detectPressureVariance(stroke.points, 'auto');
      detectedNoPressureRef.current = noPressure;
      stroke.useVelocity = noPressure;
    }

    // Hold-to-Snap Smart Shape Recognizer — only triggers when stylus holds dead still (< 4px drift) for 750ms!
    if (tools.holdToSnap && stroke.kind !== 'highlighter' && !settings.showRuler && stroke.points.length > 8) {
      const anchor = snapAnchorRef.current;
      const movedFromAnchor = !anchor || Math.hypot(pt.x - anchor.x, pt.y - anchor.y) > 4;
      if (movedFromAnchor) {
        snapAnchorRef.current = { x: pt.x, y: pt.y };
        snappedShapeRef.current = null;
        if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
        snapTimerRef.current = setTimeout(() => {
          if (liveStrokeRef.current) {
            const shape = recognizeShape(
              liveStrokeRef.current.points,
              page.activeLayerId,
              liveStrokeRef.current.color,
              Math.max(1.8, liveStrokeRef.current.size * 0.75),
              liveStrokeRef.current.opacity
            );
            if (shape) {
              snappedShapeRef.current = shape;
              drawLiveOverlay();
            }
          }
        }, 750);
      }
    }

    drawLiveOverlay();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>, cancelled = false) => {
    if (e.pointerType === 'pen' && (activeDrawingPointerIdRef.current === null || activeDrawingPointerIdRef.current === e.pointerId)) {
      isPenDownRef.current = false;
      lastPenTimeRef.current = Date.now();
    }

    if (e.pointerType === 'touch') {
      if (cancelled) touchCancelledRef.current = true;
      const rec = activeTouchesRef.current.get(e.pointerId);
      activeTouchesRef.current.delete(e.pointerId);
      if (activeTouchesRef.current.size < 2) pinchStartRef.current = null;
      if (activeTouchesRef.current.size === 0 && rec && Date.now() - lastPenTimeRef.current > 800) {
        const elapsed = Date.now() - rec.startTime;
        // Never treat a cancelled touch (scroll/pinch gesture handoff on iPadOS) as a 2/3-finger tap Undo/Redo!
        if (!cancelled && !touchCancelledRef.current && !touchMovedRef.current && elapsed < 260) {
          if (touchPeakCountRef.current === 2) {
            undo();
            touchPeakCountRef.current = 0;
            touchCancelledRef.current = false;
            return;
          }
          if (touchPeakCountRef.current === 3) {
            redo();
            touchPeakCountRef.current = 0;
            touchCancelledRef.current = false;
            return;
          }
        }
        touchPeakCountRef.current = 0;
        touchCancelledRef.current = false;
      }
    }

    // Ignore pointerup/cancel from secondary palm touches while the active drawing pointer is still down!
    if (activeDrawingPointerIdRef.current !== null && e.pointerId !== activeDrawingPointerIdRef.current) {
      return;
    }
    activeDrawingPointerIdRef.current = null;

    if (snapTimerRef.current) {
      clearTimeout(snapTimerRef.current);
      snapTimerRef.current = null;
    }
    snapAnchorRef.current = null;

    if (tools.activeTool === 'eraser') {
      const wasErasing = eraserDirtyRef.current;
      eraserDirtyRef.current = false;
      updateEraserCursor(e.pointerType === 'mouse' ? { x: toPagePoint(e.clientX, e.clientY).x, y: toPagePoint(e.clientX, e.clientY).y, down: false } : null);
      if (tools.eraserAutoRevert && wasErasing) {
        updateTools({ activeTool: tools.previousDrawTool || 'pen' });
      }
      return;
    }

    if (tools.activeTool === 'lasso' && lassoPolyRef.current.length > 0) {
      finishLasso();
      return;
    }

    if (tools.activeTool === 'shape' && liveShapeRef.current) {
      const sh = liveShapeRef.current;
      liveShapeRef.current = null;
      shapeStartRef.current = null;
      if (Math.hypot(sh.x2 - sh.x1, sh.y2 - sh.y1) > 8) addShape(sh);
      drawLiveOverlay();
      return;
    }

    if (tools.activeTool === 'tape' && tapeDraftRef.current) {
      const td = tapeDraftRef.current;
      tapeDraftRef.current = null;
      const dx = td.curX - td.startX;
      const dy = td.curY - td.startY;
      const len = Math.max(48, Math.hypot(dx, dy));
      const angDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      const cx = (td.startX + td.curX) / 2;
      const cy = (td.startY + td.curY) / 2;
      const tape: TapeObject = {
        id: makeId('tap'),
        layerId: page.activeLayerId,
        x: Math.abs(len - 48) < 1 ? td.startX - 40 : cx - len / 2,
        y: cy - tools.tapeHeight / 2,
        width: len,
        height: tools.tapeHeight,
        angle: Math.abs(angDeg) < 6 ? 0 : angDeg,
        style: tools.tapeStyle,
        revealed: false,
        createdAt: Date.now(),
      };
      addTape(tape);
      drawLiveOverlay();
      return;
    }

    if (snappedShapeRef.current) {
      addShape(snappedShapeRef.current);
      snappedShapeRef.current = null;
      liveStrokeRef.current = null;
      drawLiveOverlay();
      return;
    }

    if (liveStrokeRef.current) {
      const stroke = liveStrokeRef.current;
      liveStrokeRef.current = null;

      // Quick crisp tap directly on a Study Tape strip toggles reveal/hide instead of leaving a stray dot!
      const p0 = stroke.points[0];
      const pLast = stroke.points[stroke.points.length - 1];
      const moveDist = p0 && pLast ? Math.hypot(pLast.x - p0.x, pLast.y - p0.y) : 99;
      if (p0 && moveDist < 5 && (pLast.time - p0.time < 220)) {
        const hitTape = findTapeAt(p0.x, p0.y);
        if (hitTape) {
          toggleTapeReveal(hitTape.id);
          drawLiveOverlay();
          return;
        }
      }

      addStroke(stroke);
      drawLiveOverlay();
    }
  };

  // Dragging lasso selection box (snapshots history once on drag start for clean Undo!)
  const onSelectionPointerDown = (e: React.PointerEvent, mode: 'move' | 'scale') => {
    e.stopPropagation();
    pushActiveHistorySnapshot();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    selDragRef.current = { mode, lastX: e.clientX, lastY: e.clientY };
  };

  const onSelectionPointerMove = (e: React.PointerEvent) => {
    if (!selDragRef.current || !selection.bounds) return;
    e.stopPropagation();
    const { dx, dy } = toPageDelta(
      e.clientX - selDragRef.current.lastX,
      e.clientY - selDragRef.current.lastY
    );
    selDragRef.current.lastX = e.clientX;
    selDragRef.current.lastY = e.clientY;
    if (selDragRef.current.mode === 'move') {
      moveSelectionBy(dx, dy);
    } else {
      const sx = (selection.bounds.width + dx) / Math.max(20, selection.bounds.width);
      const sy = (selection.bounds.height + dy) / Math.max(20, selection.bounds.height);
      scaleSelection(sx, sy);
    }
  };

  const onSelectionPointerUp = () => {
    selDragRef.current = null;
  };

  const visibleLayerMap = new Map(page.layers.map((l) => [l.id, l]));
  const canClickLinks =
    tools.activeTool === 'pan' || tools.activeTool === 'lasso' || tools.activeTool === 'audio-jump' || tools.activeTool === 'text';
  const canEditObjects = tools.activeTool === 'lasso' || tools.activeTool === 'pan';
  const canInteractText = tools.activeTool === 'text' || tools.activeTool === 'lasso' || tools.activeTool === 'pan';
  const canInteractTape = tools.activeTool === 'tape' || tools.activeTool === 'lasso' || tools.activeTool === 'pan';
  const swapRot = page.rotation === 90 || page.rotation === 270;

  const getTapeClasses = (style: TapeStyle) => {
    switch (style) {
      case 'striped-indigo': return 'tape-striped-indigo text-white';
      case 'striped-mint': return 'tape-striped-mint text-white';
      case 'solid-blue': return 'bg-blue-600 text-white';
      case 'solid-amber': return 'bg-amber-400 text-ink';
      case 'solid-rose': return 'bg-rose-600 text-white';
      case 'solid-slate': return 'bg-slate-600 text-white';
    }
  };

  return (
    <div
      ref={stageRef}
      style={{
        width: `${page.width}px`,
        height: `${page.height}px`,
        position: 'absolute',
        left: '50%',
        top: '50%',
        transform: `translate(-50%, -50%) scale(${zoom}) rotate(${page.rotation}deg)`,
        transformOrigin: 'center center',
      }}
      data-swapped={swapRot ? '1' : '0'}
      className="bg-white shadow-paper rounded-sm shrink-0 overflow-hidden editor-no-select"
    >
      {/* Layer 1: Template or PDF page */}
      <canvas ref={bgCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

      {/* Layer 2: Committed vector ink & shapes */}
      <canvas ref={inkCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

      {/* Layer 3: Live Drawing Surface (Apple Pencil draws; 1-finger scrolls natively & 2-finger pinches zoom in Pencil-Only mode!) */}
      <canvas
        ref={liveCanvasRef}
        style={{
          touchAction: tools.pencilOnlyMode || tools.activeTool === 'pan' ? 'pan-x pan-y' : 'none',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => handlePointerUp(e, false)}
        onPointerLeave={() => {
          if (tools.activeTool === 'eraser') updateEraserCursor(null);
        }}
        onPointerCancel={(e) => {
          handlePointerUp(e, true);
        }}
        className={`absolute inset-0 w-full h-full z-10 ink-surface ${
          tools.activeTool === 'pan'
            ? 'pointer-events-none'
            : tools.activeTool === 'text'
              ? 'cursor-text'
              : tools.activeTool === 'eraser'
                ? 'cursor-none'
                : tools.activeTool === 'lasso'
                  ? 'cursor-default'
                  : 'cursor-crosshair'
        }`}
      />

      {/* Layer 4: Pass-through DOM Overlay (ON TOP of liveCanvasRef so text editing, image drag/resize, tape & PDF links respond cleanly!) */}
      <div className="absolute inset-0 z-20 pointer-events-none">
        {/* Clickable PDF Hyperlinks */}
        {canClickLinks &&
          pdfLinks.map((lnk, idx) => (
            <button
              key={idx}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (lnk.destPageNumber) onJumpToPdfPage(lnk.destPageNumber);
                else if (lnk.url) window.open(lnk.url, '_blank', 'noopener,noreferrer');
              }}
              style={{
                left: `${lnk.x * 100}%`,
                top: `${lnk.y * 100}%`,
                width: `${lnk.width * 100}%`,
                height: `${lnk.height * 100}%`,
              }}
              className="absolute pointer-events-auto hover:bg-studio-accent/15 rounded transition cursor-pointer"
              title={lnk.url || `Go to page ${lnk.destPageNumber}`}
            />
          ))}

        {/* Images & Stickers */}
        {page.images.map((im) => {
          const layer = visibleLayerMap.get(im.layerId);
          if (!layer?.visible) return null;
          const isSelected = selectedObjectId === im.id;
          return (
            <div key={im.id} className={canEditObjects && !layer.locked ? 'pointer-events-auto' : 'pointer-events-none'}>
              <ResolvedImage
                img={im}
                opacity={layer.opacity}
                selected={isSelected}
                onDragStart={(e) => {
                  if (layer.locked || !canEditObjects) return;
                  e.stopPropagation();
                  setSelectedObjectId(im.id);
                  const startX = e.clientX;
                  const startY = e.clientY;
                  const origX = im.x;
                  const origY = im.y;
                  let snapshotted = false;
                  const onMove = (ev: PointerEvent) => {
                    if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 3) return;
                    if (!snapshotted) {
                      pushActiveHistorySnapshot();
                      snapshotted = true;
                    }
                    const { dx, dy } = toPageDelta(ev.clientX - startX, ev.clientY - startY);
                    updateImage(im.id, { x: origX + dx, y: origY + dy });
                  };
                  const onUp = () => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                  };
                  window.addEventListener('pointermove', onMove);
                  window.addEventListener('pointerup', onUp);
                }}
                onResizeStart={(e) => {
                  if (layer.locked || !canEditObjects) return;
                  e.stopPropagation();
                  const startX = e.clientX;
                  const startY = e.clientY;
                  const origW = im.width;
                  const origH = im.height;
                  const ratio = origH / Math.max(1, origW);
                  let snapshotted = false;
                  const onMove = (ev: PointerEvent) => {
                    if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 3) return;
                    if (!snapshotted) {
                      pushActiveHistorySnapshot();
                      snapshotted = true;
                    }
                    const { dx } = toPageDelta(ev.clientX - startX, ev.clientY - startY);
                    const nw = Math.max(36, origW + dx);
                    updateImage(im.id, { width: nw, height: Math.round(nw * ratio) });
                  };
                  const onUp = () => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                  };
                  window.addEventListener('pointermove', onMove);
                  window.addEventListener('pointerup', onUp);
                }}
              />
            </div>
          );
        })}

        {/* Rich Text Boxes (pointer-events-none while writing with Pencil/Highlighter/Eraser so Safari never selects text!) */}
        {page.texts.map((t) => {
          const layer = visibleLayerMap.get(t.layerId);
          if (!layer?.visible) return null;
          const editing = editingTextId === t.id;
          const fam =
            t.fontFamily === 'serif'
              ? 'font-serif'
              : t.fontFamily === 'hand'
                ? 'font-hand'
                : t.fontFamily === 'mono'
                  ? 'font-mono'
                  : 'font-sans';
          return (
            <div
              key={t.id}
              style={{
                left: `${t.x}px`,
                top: `${t.y}px`,
                width: `${t.width}px`,
                minHeight: `${t.height}px`,
                opacity: layer.opacity,
                backgroundColor: t.backgroundColor ?? 'transparent',
                borderColor: t.borderColor ?? (editing ? '#2F5AF0' : 'transparent'),
              }}
              onClick={(e) => {
                if (layer.locked || tools.activeTool !== 'text' || editing) return;
                e.stopPropagation();
                setEditingTextId(t.id);
              }}
              onDoubleClick={(e) => {
                if (layer.locked) return;
                e.stopPropagation();
                setEditingTextId(t.id);
              }}
              onPointerDown={(e) => {
                if (editing || layer.locked || !canInteractText) return;
                e.stopPropagation();
                setSelectedObjectId(t.id);
                const startX = e.clientX;
                const startY = e.clientY;
                const ox = t.x;
                const oy = t.y;
                let snapshotted = false;
                const onMove = (ev: PointerEvent) => {
                  if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 3) return;
                  if (!snapshotted) {
                    pushActiveHistorySnapshot();
                    snapshotted = true;
                  }
                  const { dx, dy } = toPageDelta(ev.clientX - startX, ev.clientY - startY);
                  updateText(t.id, { x: ox + dx, y: oy + dy });
                };
                const onUp = () => {
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', onUp);
                };
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
              }}
              className={`absolute rounded-lg border px-2 py-1 ${fam} ${
                editing
                  ? 'ring-2 ring-studio-accent/30 pointer-events-auto z-30 bg-white/85'
                  : canInteractText && !layer.locked
                    ? 'pointer-events-auto cursor-text hover:border-studio-accent/40'
                    : 'pointer-events-none'
              }`}
            >
              {editing ? (
                <textarea
                  autoFocus
                  value={t.text}
                  onChange={(e) => updateText(t.id, { text: e.target.value })}
                  onBlur={() => setEditingTextId(null)}
                  style={{
                    color: t.color,
                    fontSize: `${t.fontSize}px`,
                    fontWeight: t.bold ? 700 : 400,
                    fontStyle: t.italic ? 'italic' : 'normal',
                    textAlign: t.align,
                  }}
                  className="w-full h-full min-h-[36px] bg-transparent outline-none resize leading-snug"
                  placeholder="Type your note…"
                />
              ) : (
                <div
                  style={{
                    color: t.color,
                    fontSize: `${t.fontSize}px`,
                    fontWeight: t.bold ? 700 : 400,
                    fontStyle: t.italic ? 'italic' : 'normal',
                    textDecoration: t.underline ? 'underline' : 'none',
                    textAlign: t.align,
                  }}
                  className="whitespace-pre-wrap leading-snug select-none pointer-events-none"
                >
                  {t.text || <span className="opacity-35 italic">Empty text</span>}
                </div>
              )}
            </div>
          );
        })}

        {/* Interactive Study Tape Strips */}
        {page.tapes.map((tp) => {
          const layer = visibleLayerMap.get(tp.layerId);
          if (!layer?.visible) return null;
          return (
            <button
              key={tp.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleTapeReveal(tp.id);
              }}
              style={{
                left: `${tp.x}px`,
                top: `${tp.y}px`,
                width: `${tp.width}px`,
                height: `${tp.height}px`,
                transform: `rotate(${tp.angle}deg)`,
                opacity: tp.revealed ? 0.14 : layer.opacity,
              }}
              className={`absolute rounded-md shadow-sm flex items-center justify-center text-[10px] font-bold tracking-wide uppercase transition-all duration-200 hover:brightness-105 cursor-pointer ${
                canInteractTape ? 'pointer-events-auto' : 'pointer-events-none'
              } ${getTapeClasses(tp.style)} ${tp.revealed ? 'ring-1 ring-dashed ring-studio-accent' : ''}`}
              title={tp.revealed ? 'Tap to cover again' : 'Tap to reveal answer'}
            >
              {!tp.revealed && tp.label ? tp.label : ''}
            </button>
          );
        })}
      </div>

      {/* Live Circular Eraser Cursor Overlay (visible size ring tracking stylus/pointer) */}
      <div
        ref={eraserCircleElRef}
        style={{
          width: `${tools.eraserSize}px`,
          height: `${tools.eraserSize}px`,
          opacity: 0,
          boxShadow: '0 0 0 1.5px rgba(255,255,255,0.92), inset 0 0 0 1.5px rgba(15,35,66,0.75), 0 2px 8px rgba(0,0,0,0.22)',
        }}
        className="pointer-events-none absolute top-0 left-0 z-40 rounded-full border border-rt-accent transition-opacity duration-75"
      />

      {/* Zoom Window Target Rectangle */}
      {isActivePage && settings.showZoomWindow && (
        <div
          style={{
            left: `${zoomBox.x}px`,
            top: `${zoomBox.y}px`,
            width: `${zoomBox.width}px`,
            height: `${zoomBox.height}px`,
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            const sx = e.clientX;
            const sy = e.clientY;
            const ox = zoomBox.x;
            const oy = zoomBox.y;
            const onMove = (ev: PointerEvent) => {
              setZoomBox({
                x: Math.max(0, Math.min(page.width - zoomBox.width, ox + (ev.clientX - sx) / zoom)),
                y: Math.max(0, Math.min(page.height - zoomBox.height, oy + (ev.clientY - sy) / zoom)),
              });
            };
            const onUp = () => {
              window.removeEventListener('pointermove', onMove);
              window.removeEventListener('pointerup', onUp);
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
          }}
          className="absolute z-20 border-2 border-studio-accent bg-studio-accent/6 rounded-md cursor-move"
        >
          <span className="absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-studio-accent text-white text-[9px] font-bold">
            ZOOM BOX
          </span>
        </div>
      )}

      {/* Lasso Selection Bounding Box & Floating Context Bar */}
      {isActivePage && selection.bounds && (
        <div
          style={{
            left: `${selection.bounds.x}px`,
            top: `${selection.bounds.y}px`,
            width: `${selection.bounds.width}px`,
            height: `${selection.bounds.height}px`,
          }}
          onPointerDown={(e) => onSelectionPointerDown(e, 'move')}
          onPointerMove={onSelectionPointerMove}
          onPointerUp={onSelectionPointerUp}
          className="absolute z-30 border-2 border-dashed border-studio-accent bg-studio-accent/5 rounded-lg cursor-move ink-surface"
        >
          {/* Floating Action Bar */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute -top-11 left-0 flex items-center gap-1 px-2 py-1 rounded-xl bg-ink text-white shadow-popover text-xs whitespace-nowrap"
          >
            {['#181B22', '#2F5AF0', '#DC2626', '#059669', '#D97706'].map((c) => (
              <button
                key={c}
                onClick={() => recolorSelection(c)}
                className="w-4 h-4 rounded-full border border-white/40"
                style={{ backgroundColor: c }}
                title="Recolor selection"
              />
            ))}
            <span className="w-px h-4 bg-white/20 mx-0.5" />
            <button onClick={duplicateSelection} className="p-1 hover:bg-white/15 rounded" title="Duplicate">
              <Copy className="w-3.5 h-3.5" />
            </button>
            <div className="relative">
              <button
                onClick={() => setMoveLayerMenu((v) => !v)}
                className="p-1 hover:bg-white/15 rounded"
                title="Move to layer"
              >
                <Layers className="w-3.5 h-3.5" />
              </button>
              {moveLayerMenu && (
                <div className="absolute left-0 top-7 w-36 bg-white dark:bg-studio-elevated text-ink dark:text-white rounded-xl shadow-popover border border-black/10 py-1 z-40">
                  {page.layers.map((l) => (
                    <button
                      key={l.id}
                      onClick={() => {
                        moveSelectionToLayer(l.id);
                        setMoveLayerMenu(false);
                      }}
                      className="w-full px-3 py-1.5 text-left text-xs hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      {l.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button onClick={deleteSelection} className="p-1 hover:bg-rose-500 rounded text-rose-300 hover:text-white" title="Delete">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button onClick={clearSelection} className="p-1 hover:bg-white/15 rounded" title="Deselect">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Resize Handle */}
          <div
            onPointerDown={(e) => onSelectionPointerDown(e, 'scale')}
            onPointerMove={onSelectionPointerMove}
            onPointerUp={onSelectionPointerUp}
            className="absolute -bottom-2 -right-2 w-5 h-5 rounded-full bg-studio-accent border-2 border-white shadow cursor-nwse-resize"
          />
        </div>
      )}

      {/* Digital Rotatable Ruler */}
      {isActivePage && <RulerOverlay zoom={zoom} />}
    </div>
  );
};
