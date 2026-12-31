import React, { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { MoreHorizontal, RotateCw } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  detectPressureVariance,
  getShapeBounds,
  getStrokeBounds,
  hitTestShape,
  hitTestStroke,
  hitTestTape,
  lassoHitsShape,
  pointInPolygon,
  recognizeShape,
  renderShape,
  renderStroke,
  smoothPoint,
  snapToRuler,
  splitStrokeByEraser,
  trimStrokeByEraser,
} from '../lib/inkEngine';
import { PAPER_THEMES, renderTemplateToCanvas } from '../lib/templates';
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
import { PasteContextMenu, SelectionContextMenu } from './SelectionContextMenu';

interface CanvasStageProps {
  notebook: Notebook;
  page: NotebookPage;
  isActivePage: boolean;
  zoom: number;
  onActivatePage: () => void;
  onJumpToPdfPage: (pageNumber: number) => void;
  onJumpToPage?: (pageId: string, preserveSelection?: boolean) => void;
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
  onJumpToPage,
}) => {
  const {
    tools,
    settings,
    ruler,
    zoomBox,
    setZoomBox,
    selection,
    selectionClipboard,
    setSelection,
    clearSelection,
    updateTools,
    addStroke,
    addShape,
    addText,
    updateText,
    deleteText,
    addImage,
    updateImage,
    addTape,
    toggleTapeReveal,
    mutateActivePage,
    pushActiveHistorySnapshot,
    deleteSelection,
    copySelection,
    cutSelection,
    pasteClipboardAt,
    updateSelectionStyle,
    duplicateSelection,
    groupSelection,
    bringSelectionToFront,
    sendSelectionToBack,
    selectAllOnActiveLayer,
    moveSelectionToLayer,
    moveSelectionToPage,
    moveSelectionBy,
    rotateSelectionBy,
    scaleSelection,
    addCustomSticker,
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
  const selectionBoxRef = useRef<HTMLDivElement>(null);
  const textareaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());

  const [pdfLinks, setPdfLinks] = useState<PdfLinkRect[]>([]);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [resizeMode, setResizeMode] = useState(false);
  const [menuMinimized, setMenuMinimized] = useState(false);
  const [isDraggingSel, setIsDraggingSel] = useState(false);
  const [liveRotateAngle, setLiveRotateAngle] = useState<number | null>(null);
  const [selAnchorRect, setSelAnchorRect] = useState<DOMRect | null>(null);
  const [pasteMenu, setPasteMenu] = useState<{ clientX: number; clientY: number; pageX: number; pageY: number } | null>(null);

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
  const selDragRef = useRef<{
    pointerId: number;
    mode: 'move' | 'scale-br' | 'scale-bl' | 'scale-tr' | 'scale-tl';
    lastX: number;
    lastY: number;
    pendingDx: number;
    pendingDy: number;
    rafId: number | null;
  } | null>(null);
  const rotDragRef = useRef<{
    pointerId: number;
    lastDeg: number;
    totalDeg: number;
    cx: number;
    cy: number;
  } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);

  // Multi-touch gesture tracking (2-finger tap undo, 3-finger tap redo)
  const activeTouchesRef = useRef<Map<number, { x: number; y: number; startTime: number }>>(new Map());
  const touchPeakCountRef = useRef(0);
  const touchMovedRef = useRef(false);
  const touchCancelledRef = useRef(false);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  // Debounce zoom so pinching stays smooth, then re-rasterize vector ink & PDF crisply up to 600%
  const [settledZoom, setSettledZoom] = useState(zoom);
  useEffect(() => {
    const t = window.setTimeout(() => setSettledZoom(zoom), 140);
    return () => window.clearTimeout(t);
  }, [zoom]);

  // Cap backing canvas area safely under iPadOS Safari's ~16.7M pixel limit so large whiteboards never render blank!
  const MAX_CANVAS_PIXELS = 15_000_000;
  const baseDpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const targetDpr = Math.max(baseDpr, baseDpr * Math.min(settledZoom, 3));
  const pageArea = Math.max(1, page.width * page.height);
  const dpr = Math.min(targetDpr, Math.sqrt(MAX_CANVAS_PIXELS / pageArea));
  const canvasW = Math.round(page.width * dpr);
  const canvasH = Math.round(page.height * dpr);

  // 1. Render Background Layer (Template OR cached/cancellable PDF Page)
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const abortCtrl = new AbortController();
    const canvas = bgCanvasRef.current;
    if (!canvas) return;
    // Decode PDFs at 1.5x during normal scrolling, then sharpen up to dpr after zooming in
    const bgDpr =
      notebook.pdfAssetKey && page.pdfPageNumber
        ? Math.min(dpr, isActivePage ? (settledZoom > 1.25 ? dpr : 1.5) : 1.25)
        : dpr;
    canvas.width = Math.max(1, Math.round(page.width * bgDpr));
    canvas.height = Math.max(1, Math.round(page.height * bgDpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const renderBg = async () => {
      if (notebook.pdfAssetKey && page.pdfPageNumber) {
        const doc = await getOrLoadPdfFromStorage(notebook.pdfAssetKey);
        if (doc && !cancelled) {
          await renderPdfPageToCanvas(doc, page.pdfPageNumber, canvas, page.width, page.height, bgDpr, {
            cacheKey: notebook.pdfAssetKey,
            signal: abortCtrl.signal,
          });
          if (cancelled || !isActivePage) return;
          const links = await extractPdfPageLinks(doc, page.pdfPageNumber, notebook.pdfAssetKey);
          if (!cancelled) setPdfLinks(links);
          return;
        }
      }
      if (!cancelled) {
        setPdfLinks([]);
        ctx.save();
        ctx.scale(bgDpr, bgDpr);
        renderTemplateToCanvas(ctx, page.width, page.height, page.template, page.paperTheme);
        ctx.restore();
      }
    };

    // Debounce offscreen neighbor PDF renders briefly so fast flick-scrolling skips wasted decodes!
    if (notebook.pdfAssetKey && page.pdfPageNumber && !isActivePage) {
      timer = setTimeout(() => void renderBg(), 90);
    } else {
      void renderBg();
    }
    return () => {
      cancelled = true;
      abortCtrl.abort();
      if (timer) clearTimeout(timer);
    };
  }, [notebook.pdfAssetKey, page.pdfPageNumber, page.template, page.paperTheme, page.width, page.height, dpr, isActivePage, settledZoom > 1.25]);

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

  // Allocate live drawing canvas backing store ONLY on the active page (halves GPU VRAM on PDFs!)
  useEffect(() => {
    const c = liveCanvasRef.current;
    if (!c) return;
    if (isActivePage) {
      c.width = canvasW;
      c.height = canvasH;
    } else {
      c.width = 1;
      c.height = 1;
    }
  }, [canvasW, canvasH, isActivePage]);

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
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  // Reset selection UI flags whenever selection clears or active page changes
  useEffect(() => {
    if (!isActivePage || !selection.bounds) {
      setResizeMode(false);
      setMenuMinimized(false);
      setIsDraggingSel(false);
      setLiveRotateAngle(null);
      setSelAnchorRect(null);
    }
  }, [isActivePage, selection.bounds?.x, selection.bounds?.y, selection.bounds?.width, selection.bounds?.height]);

  const updateSelAnchorRect = useCallback(() => {
    const el = selectionBoxRef.current;
    if (!el || !selection.bounds || !isActivePage) {
      setSelAnchorRect(null);
      return;
    }
    setSelAnchorRect(el.getBoundingClientRect());
  }, [isActivePage, selection.bounds]);

  useEffect(() => {
    if (!isActivePage || !selection.bounds) return;
    updateSelAnchorRect();
    const scrollEl = stageRef.current?.closest('.ios-scroll');
    const onScroll = () => updateSelAnchorRect();
    window.addEventListener('resize', onScroll);
    scrollEl?.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('resize', onScroll);
      scrollEl?.removeEventListener('scroll', onScroll);
    };
  }, [isActivePage, selection.bounds, zoom, updateSelAnchorRect]);

  // Hard-lock non-passive touch listeners on the lasso selection box so dragging NEVER scrolls or swipes the page on iPadOS!
  useEffect(() => {
    const el = selectionBoxRef.current;
    if (!el) return;
    const stopTouch = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    el.addEventListener('touchstart', stopTouch, { passive: false });
    el.addEventListener('touchmove', stopTouch, { passive: false });
    return () => {
      el.removeEventListener('touchstart', stopTouch);
      el.removeEventListener('touchmove', stopTouch);
    };
  }, [isActivePage, Boolean(selection.bounds)]);

  // Block iPadOS Safari page-level pinch gesture (keeps zoom strictly inside I_Note canvas!)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const preventGesture = (e: Event) => e.preventDefault();
    stage.addEventListener('gesturestart', preventGesture, { passive: false });
    stage.addEventListener('gesturechange', preventGesture, { passive: false });
    return () => {
      stage.removeEventListener('gesturestart', preventGesture);
      stage.removeEventListener('gesturechange', preventGesture);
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
      // In Text tool, allow direct finger taps to place & focus text immediately!
      if (tools.activeTool === 'text') {
        return;
      }
      // In Pencil-Only mode (or Pan tool), 1-finger scrolls natively & EditorView handles unified 2-finger pinch-zoom!
      if (tools.pencilOnlyMode || tools.activeTool === 'pan') {
        if (e.touches.length === 2) {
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
    if (tools.activeTool === 'text') {
      return;
    }
      if (tools.pencilOnlyMode || tools.activeTool === 'pan') {
        if (e.touches.length === 2) {
          touchMovedRef.current = true;
        }
        return;
      }
      e.preventDefault();
    };

    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('contextmenu', blockSelection, { passive: false });
    stage.addEventListener('selectstart', blockSelection, { passive: false });
    stage.addEventListener('contextmenu', blockSelection, { passive: false });

    return () => {
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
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
    const hitGroups = new Set<string>();

    for (const s of page.strokes) {
      if (!visibleIds.has(s.layerId)) continue;
      if (s.points.some((pt) => pointInPolygon(pt.x, pt.y, poly))) {
        strokeIds.push(s.id);
        if (s.groupId) hitGroups.add(s.groupId);
      }
    }
    for (const sh of page.shapes) {
      if (!visibleIds.has(sh.layerId)) continue;
      if (lassoHitsShape(sh, poly)) {
        shapeIds.push(sh.id);
        if (sh.groupId) hitGroups.add(sh.groupId);
      }
    }
    for (const t of page.texts) {
      if (!visibleIds.has(t.layerId)) continue;
      if (pointInPolygon(t.x + t.width / 2, t.y + t.height / 2, poly)) {
        textIds.push(t.id);
        if (t.groupId) hitGroups.add(t.groupId);
      }
    }
    for (const im of page.images) {
      if (!visibleIds.has(im.layerId)) continue;
      if (pointInPolygon(im.x + im.width / 2, im.y + im.height / 2, poly)) {
        imageIds.push(im.id);
        if (im.groupId) hitGroups.add(im.groupId);
      }
    }
    for (const tp of page.tapes) {
      if (!visibleIds.has(tp.layerId)) continue;
      if (pointInPolygon(tp.x + tp.width / 2, tp.y + tp.height / 2, poly)) {
        tapeIds.push(tp.id);
        if (tp.groupId) hitGroups.add(tp.groupId);
      }
    }

    // Automatically expand selection to full groups if any member was lassoed!
    if (hitGroups.size > 0) {
      page.strokes.forEach((s) => {
        if (visibleIds.has(s.layerId) && s.groupId && hitGroups.has(s.groupId) && !strokeIds.includes(s.id)) strokeIds.push(s.id);
      });
      page.shapes.forEach((sh) => {
        if (visibleIds.has(sh.layerId) && sh.groupId && hitGroups.has(sh.groupId) && !shapeIds.includes(sh.id)) shapeIds.push(sh.id);
      });
      page.texts.forEach((t) => {
        if (visibleIds.has(t.layerId) && t.groupId && hitGroups.has(t.groupId) && !textIds.includes(t.id)) textIds.push(t.id);
      });
      page.images.forEach((im) => {
        if (visibleIds.has(im.layerId) && im.groupId && hitGroups.has(im.groupId) && !imageIds.includes(im.id)) imageIds.push(im.id);
      });
      page.tapes.forEach((tp) => {
        if (visibleIds.has(tp.layerId) && tp.groupId && hitGroups.has(tp.groupId) && !tapeIds.includes(tp.id)) tapeIds.push(tp.id);
      });
    }

    for (const id of strokeIds) {
      const s = page.strokes.find((x) => x.id === id);
      if (s) {
        const b = getStrokeBounds(s);
        expand(b.minX, b.minY, b.maxX, b.maxY);
      }
    }
    for (const id of shapeIds) {
      const sh = page.shapes.find((x) => x.id === id);
      if (sh) {
        const b = getShapeBounds(sh);
        expand(b.minX, b.minY, b.maxX, b.maxY);
      }
    }
    for (const id of textIds) {
      const t = page.texts.find((x) => x.id === id);
      if (t) expand(t.x, t.y, t.x + t.width, t.y + t.height);
    }
    for (const id of imageIds) {
      const im = page.images.find((x) => x.id === id);
      if (im) expand(im.x, im.y, im.x + im.width, im.y + im.height);
    }
    for (const id of tapeIds) {
      const tp = page.tapes.find((x) => x.id === id);
      if (tp) expand(tp.x, tp.y, tp.x + tp.width, tp.y + tp.height);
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

  /** Create a text box AND focus its textarea synchronously inside the user gesture so iPadOS keyboard pops immediately! */
  const createAndFocusText = (px: number, py: number, initialText = '') => {
    const id = makeId('txt');
    const safeX = Math.max(16, Math.min(page.width - 256, px - 12));
    const safeY = Math.max(16, Math.min(page.height - 64, py - 16));
    flushSync(() => {
      addText({
        id,
        layerId: page.activeLayerId,
        x: safeX,
        y: safeY,
        width: 240,
        height: 44,
        text: initialText,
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
    });
    const ta = textareaRefs.current.get(id);
    if (ta) {
      ta.focus();
      const len = ta.value.length;
      try {
        ta.setSelectionRange(len, len);
      } catch {
        // ignore selection range unsupported errors
      }
    }
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  const startLongPressWatcher = (pointerId: number, clientX: number, clientY: number) => {
    cancelLongPress();
    longPressOriginRef.current = { x: clientX, y: clientY, pointerId };
    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      const pt = toPagePoint(clientX, clientY);
      liveStrokeRef.current = null;
      lassoPolyRef.current = [];
      drawLiveOverlay();
      setPasteMenu({ clientX, clientY, pageX: pt.x, pageY: pt.y });
    }, 520);
  };

  // Pointer handlers on the active canvas surface
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    setSelectedObjectId(null);
    if (pasteMenu) setPasteMenu(null);

    if (e.pointerType === 'pen') {
      isPenDownRef.current = true;
      lastPenTimeRef.current = Date.now();
    }

    // Text tool ALWAYS accepts finger, Apple Pencil, AND mouse — even when Pencil-Only Mode is ON!
    if (tools.activeTool === 'text') {
      if (!isActivePage) onActivatePage();
      if (isActiveLayerLocked()) {
        toast('Active layer is locked or hidden', 'info');
        return;
      }
      // If user is already editing a text box, let blur commit first without placing a duplicate box
      if (editingTextId) {
        return;
      }
      e.preventDefault();
      const rawPt = toPagePoint(e.clientX, e.clientY);
      createAndFocusText(rawPt.x, rawPt.y);
      return;
    }

    // Clear any accidental native WebKit text selection immediately for drawing tools
    if (typeof window !== 'undefined') {
      window.getSelection()?.removeAllRanges();
    }

    // Multi-touch tracking: in Pencil-Only mode, fingers natively scroll/pinch (plus tap Study Tape, long-press Paste, or 2/3-finger tap Undo/Redo).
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
        cancelLongPress();
        liveStrokeRef.current = null;
        activeDrawingPointerIdRef.current = null;
        drawLiveOverlay();
        return;
      }
      if (count >= 2) {
        cancelLongPress();
        return;
      }
      if (tools.pencilOnlyMode) {
        const touchPt = toPagePoint(e.clientX, e.clientY);
        const hitTape = findTapeAt(touchPt.x, touchPt.y);
        if (hitTape) {
          toggleTapeReveal(hitTape.id);
          return;
        }
        // Stationary single-finger long-press opens the Paste menu on iPad!
        startLongPressWatcher(e.pointerId, e.clientX, e.clientY);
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

    // Long-press on empty canvas in Lasso mode opens the Paste menu!
    if (tools.activeTool === 'lasso') {
      startLongPressWatcher(e.pointerId, e.clientX, e.clientY);
    }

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
      e.pointerType !== 'pen'
        ? true
        : tools.pencilInputMode === 'velocity'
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
    if (longPressOriginRef.current && longPressOriginRef.current.pointerId === e.pointerId) {
      if (Math.hypot(e.clientX - longPressOriginRef.current.x, e.clientY - longPressOriginRef.current.y) > 10) {
        cancelLongPress();
      }
    }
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

      if (activeTouchesRef.current.size === 2 && !tools.pencilOnlyMode) {
        // EditorView handles unified anchored pinch-zoom; avoid duplicate zoom writes here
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
      const isDown = activeDrawingPointerIdRef.current === e.pointerId;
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

    // Auto-detect Apple Pencil USB-C flat pressure ONLY on real pen events so mouse/finger strokes never poison stylus mode!
    if (
      e.pointerType === 'pen' &&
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
    cancelLongPress();
    if (e.pointerType === 'pen' && (activeDrawingPointerIdRef.current === null || activeDrawingPointerIdRef.current === e.pointerId)) {
      isPenDownRef.current = false;
      lastPenTimeRef.current = Date.now();
    }

    if (e.pointerType === 'touch') {
      if (cancelled) touchCancelledRef.current = true;
      const rec = activeTouchesRef.current.get(e.pointerId);
      activeTouchesRef.current.delete(e.pointerId);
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

  // Smooth rAF-batched dragging & 4-corner resizing of lasso selection (touch-locked so page NEVER scrolls!)
  const onSelectionPointerDown = (
    e: React.PointerEvent,
    mode: 'move' | 'scale-br' | 'scale-bl' | 'scale-tr' | 'scale-tl'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    if (selDragRef.current) return;
    pushActiveHistorySnapshot();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture declined
    }
    setIsDraggingSel(true);
    selDragRef.current = {
      pointerId: e.pointerId,
      mode,
      lastX: e.clientX,
      lastY: e.clientY,
      pendingDx: 0,
      pendingDy: 0,
      rafId: null,
    };
  };

  const flushSelectionDrag = () => {
    const d = selDragRef.current;
    if (!d) return;
    d.rafId = null;
    const dx = d.pendingDx;
    const dy = d.pendingDy;
    d.pendingDx = 0;
    d.pendingDy = 0;
    const b = useAppStore.getState().selection.bounds;
    if (!b || (dx === 0 && dy === 0)) return;
    if (d.mode === 'move') {
      moveSelectionBy(dx, dy);
    } else if (d.mode === 'scale-br') {
      scaleSelection(
        Math.max(0.25, (b.width + dx) / Math.max(20, b.width)),
        Math.max(0.25, (b.height + dy) / Math.max(20, b.height)),
        b.x,
        b.y
      );
    } else if (d.mode === 'scale-bl') {
      scaleSelection(
        Math.max(0.25, (b.width - dx) / Math.max(20, b.width)),
        Math.max(0.25, (b.height + dy) / Math.max(20, b.height)),
        b.x + b.width,
        b.y
      );
    } else if (d.mode === 'scale-tr') {
      scaleSelection(
        Math.max(0.25, (b.width + dx) / Math.max(20, b.width)),
        Math.max(0.25, (b.height - dy) / Math.max(20, b.height)),
        b.x,
        b.y + b.height
      );
    } else {
      scaleSelection(
        Math.max(0.25, (b.width - dx) / Math.max(20, b.width)),
        Math.max(0.25, (b.height - dy) / Math.max(20, b.height)),
        b.x + b.width,
        b.y + b.height
      );
    }
  };

  const onSelectionPointerMove = (e: React.PointerEvent) => {
    const d = selDragRef.current;
    if (!d || d.pointerId !== e.pointerId || !selection.bounds) return;
    e.stopPropagation();
    e.preventDefault();
    const { dx, dy } = toPageDelta(e.clientX - d.lastX, e.clientY - d.lastY);
    d.lastX = e.clientX;
    d.lastY = e.clientY;
    d.pendingDx += dx;
    d.pendingDy += dy;
    if (d.rafId === null) {
      d.rafId = requestAnimationFrame(flushSelectionDrag);
    }
  };

  const onSelectionPointerUp = (e: React.PointerEvent) => {
    const d = selDragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    if (d.rafId !== null) {
      cancelAnimationFrame(d.rafId);
      d.rafId = null;
    }
    flushSelectionDrag();
    selDragRef.current = null;
    setIsDraggingSel(false);
    requestAnimationFrame(updateSelAnchorRect);
  };

  /** Render just the selected objects clipped cleanly to selection.bounds (used by Take Screenshot & Save as Sticker!). */
  const renderSelectionCanvas = async (transparent: boolean): Promise<HTMLCanvasElement | null> => {
    const b = selection.bounds;
    if (!b) return null;
    const pad = 12;
    const scaleOut = 2;
    const w = Math.max(16, Math.round(b.width + pad * 2));
    const h = Math.max(16, Math.round(b.height + pad * 2));
    const canvas = document.createElement('canvas');
    canvas.width = w * scaleOut;
    canvas.height = h * scaleOut;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(scaleOut, scaleOut);
    if (!transparent) {
      ctx.fillStyle = PAPER_THEMES[page.paperTheme]?.bg ?? '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.translate(-(b.x - pad), -(b.y - pad));

    for (const s of page.strokes) {
      if (selection.strokeIds.includes(s.id) && s.kind === 'highlighter') renderStroke(ctx, s);
    }
    for (const sh of page.shapes) {
      if (selection.shapeIds.includes(sh.id)) renderShape(ctx, sh);
    }
    for (const s of page.strokes) {
      if (selection.strokeIds.includes(s.id) && s.kind !== 'highlighter') renderStroke(ctx, s);
    }
    for (const im of page.images) {
      if (!selection.imageIds.includes(im.id)) continue;
      let src = im.dataUrl || '';
      let objUrl = '';
      if (!src) {
        const blob = await storage.getBlob(im.assetKey);
        if (blob) {
          objUrl = URL.createObjectURL(blob);
          src = objUrl;
        }
      }
      if (src) {
        const el = new Image();
        el.src = src;
        await new Promise((r) => { el.onload = r; el.onerror = r; });
        ctx.save();
        ctx.globalAlpha = im.opacity;
        ctx.drawImage(el, im.x, im.y, im.width, im.height);
        ctx.restore();
      }
      if (objUrl) URL.revokeObjectURL(objUrl);
    }
    for (const t of page.texts) {
      if (!selection.textIds.includes(t.id) || !t.text) continue;
      ctx.save();
      ctx.fillStyle = t.color;
      ctx.font = `${t.italic ? 'italic ' : ''}${t.bold ? '700 ' : ''}${t.fontSize}px -apple-system, sans-serif`;
      t.text.split('\n').forEach((line, idx) => {
        ctx.fillText(line, t.x + 8, t.y + t.fontSize + 4 + idx * (t.fontSize * 1.3));
      });
      ctx.restore();
    }
    return canvas;
  };

  const handleTakeScreenshot = async () => {
    const c = await renderSelectionCanvas(false);
    if (!c) return;
    c.toBlob(async (blob) => {
      if (!blob) return;
      let copied = false;
      try {
        if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          copied = true;
        }
      } catch {
        // clipboard image write unsupported in some browsers; fall back to download
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${notebook.title.replace(/[^\w\-]+/g, '_')}_selection.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast(copied ? 'Screenshot copied & downloaded' : 'Screenshot downloaded as PNG', 'success');
    }, 'image/png');
  };

  const handleSaveSticker = async () => {
    const c = await renderSelectionCanvas(true);
    if (!c) return;
    const dataUrl = c.toDataURL('image/png');
    await addCustomSticker({
      id: makeId('stk'),
      name: `${notebook.title.slice(0, 14)} Clip`,
      dataUrl,
      width: Math.min(220, Math.round(c.width / 2)),
      height: Math.min(220, Math.round(c.height / 2)),
      createdAt: Date.now(),
    });
    toast('Saved to Stickers & Elements', 'success');
  };

  const handlePasteSystemClipboard = async () => {
    if (!pasteMenu) return;
    const { pageX, pageY } = pasteMenu;
    setPasteMenu(null);
    try {
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            const assetKey = `img:${makeId('pic')}`;
            await storage.saveBlob(assetKey, blob, imgType);
            const dataUrl = await new Promise<string>((resolve) => {
              const r = new FileReader();
              r.onload = () => resolve(String(r.result));
              r.readAsDataURL(blob);
            });
            addImage({
              id: makeId('img'),
              layerId: page.activeLayerId,
              assetKey,
              dataUrl: blob.size < 250_000 ? dataUrl : undefined,
              x: Math.max(12, pageX - 100),
              y: Math.max(12, pageY - 80),
              width: 220,
              height: 165,
              rotation: 0,
              opacity: 1,
              createdAt: Date.now(),
            });
            toast('Pasted image from clipboard', 'success');
            return;
          }
        }
      }
      const txt = await navigator.clipboard?.readText?.();
      if (txt?.trim()) {
        createAndFocusText(pageX, pageY, txt);
        toast('Pasted text from clipboard', 'success');
      } else {
        toast('Clipboard is empty', 'info');
      }
    } catch {
      toast('Browser blocked clipboard access — use Ctrl/Cmd+V', 'info');
    }
  };

  const isSelectionGrouped = (() => {
    if (!selection.bounds) return false;
    const gids = new Set<string>();
    let count = 0;
    let grouped = 0;
    const check = (gid?: string) => {
      count++;
      if (gid) {
        grouped++;
        gids.add(gid);
      }
    };
    page.strokes.filter((x) => selection.strokeIds.includes(x.id)).forEach((x) => check(x.groupId));
    page.shapes.filter((x) => selection.shapeIds.includes(x.id)).forEach((x) => check(x.groupId));
    page.texts.filter((x) => selection.textIds.includes(x.id)).forEach((x) => check(x.groupId));
    page.images.filter((x) => selection.imageIds.includes(x.id)).forEach((x) => check(x.groupId));
    page.tapes.filter((x) => selection.tapeIds.includes(x.id)).forEach((x) => check(x.groupId));
    return count > 0 && grouped === count && gids.size === 1;
  })();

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

      {/* Subtle Text Mode Hint Pill so the user knows tapping starts typing immediately */}
      {isActivePage && tools.activeTool === 'text' && !editingTextId && (
        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-full bg-studio-accent/90 text-white text-xs font-semibold shadow-popover">
          Tap anywhere on the page to start typing
        </div>
      )}

      {/* Layer 3: Live Drawing Surface (Apple Pencil draws; 1-finger scrolls natively & 2-finger pinches zoom in Pencil-Only mode!) */}
      <canvas
        ref={liveCanvasRef}
        style={{
          touchAction: tools.pencilOnlyMode && tools.activeTool !== 'text' ? 'pan-x pan-y' : tools.activeTool === 'pan' ? 'pan-x pan-y' : 'none',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => handlePointerUp(e, false)}
        onPointerLeave={() => {
          cancelLongPress();
          if (tools.activeTool === 'eraser') updateEraserCursor(null);
        }}
        onPointerCancel={(e) => {
          handlePointerUp(e, true);
        }}
        onContextMenu={(e) => {
          if (tools.activeTool === 'lasso' || tools.activeTool === 'pan' || tools.activeTool === 'text') {
            e.preventDefault();
            const pt = toPagePoint(e.clientX, e.clientY);
            setPasteMenu({ clientX: e.clientX, clientY: e.clientY, pageX: pt.x, pageY: pt.y });
          }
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
                    const margin = 32;
                    updateImage(im.id, {
                      x: Math.max(margin - im.width, Math.min(page.width - margin, origX + dx)),
                      y: Math.max(margin - im.height, Math.min(page.height - margin, origY + dy)),
                    });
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
                  const margin = 32;
                  updateText(t.id, {
                    x: Math.max(margin - t.width, Math.min(page.width - margin, ox + dx)),
                    y: Math.max(margin - t.height, Math.min(page.height - margin, oy + dy)),
                  });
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
                  ref={(el) => {
                    if (el) textareaRefs.current.set(t.id, el);
                    else textareaRefs.current.delete(t.id);
                  }}
                  autoFocus
                  value={t.text}
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  onChange={(e) => updateText(t.id, { text: e.target.value })}
                  onBlur={() => {
                    setEditingTextId(null);
                    if (!t.text.trim()) {
                      deleteText(t.id);
                    }
                  }}
                  style={{
                    color: t.color,
                    fontSize: `${t.fontSize}px`,
                    fontWeight: t.bold ? 700 : 400,
                    fontStyle: t.italic ? 'italic' : 'normal',
                    textAlign: t.align,
                    caretColor: '#2F5AF0',
                  }}
                  className="w-full h-full min-h-[36px] bg-transparent outline-none resize leading-snug"
                  placeholder="Start typing…"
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

      {/* Lasso Selection Bounding Box (touch-action locked so dragging moves smoothly with ZERO page scroll!) */}
      {isActivePage && selection.bounds && (
        <div
          ref={selectionBoxRef}
          data-selection-box="1"
          style={{
            left: `${selection.bounds.x}px`,
            top: `${selection.bounds.y}px`,
            width: `${selection.bounds.width}px`,
            height: `${selection.bounds.height}px`,
            touchAction: 'none',
          }}
          onPointerDown={(e) => onSelectionPointerDown(e, 'move')}
          onPointerMove={onSelectionPointerMove}
          onPointerUp={onSelectionPointerUp}
          onPointerCancel={onSelectionPointerUp}
          className={`absolute z-30 border-2 border-dashed rounded-xl cursor-move ink-surface transition-colors ${
            resizeMode
              ? 'border-blue-500 bg-studio-accent/8'
              : isDraggingSel
                ? 'border-studio-accent bg-studio-accent/10 shadow-md'
                : 'border-studio-accent bg-studio-accent/5'
          }`}
        >
          {/* Free-Angle Rotation Handle (rotate any selected shape/ink to 0°–360°!) */}
          <div
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              if (!selection.bounds) return;
              const rect = selectionBoxRef.current?.getBoundingClientRect();
              if (!rect) return;
              const cx = rect.left + rect.width / 2;
              const cy = rect.top + rect.height / 2;
              const startDeg = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
              pushActiveHistorySnapshot();
              try {
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              setIsDraggingSel(true);
              setLiveRotateAngle(0);
              rotDragRef.current = { pointerId: e.pointerId, lastDeg: startDeg, totalDeg: 0, cx, cy };
            }}
            onPointerMove={(e) => {
              const r = rotDragRef.current;
              if (!r || r.pointerId !== e.pointerId) return;
              e.stopPropagation();
              e.preventDefault();
              const deg = (Math.atan2(e.clientY - r.cy, e.clientX - r.cx) * 180) / Math.PI;
              let delta = deg - r.lastDeg;
              if (delta > 180) delta -= 360;
              if (delta < -180) delta += 360;
              r.lastDeg = deg;
              r.totalDeg += delta;
              rotateSelectionBy(delta);
              setLiveRotateAngle(Math.round(((r.totalDeg % 360) + 360) % 360));
            }}
            onPointerUp={(e) => {
              const r = rotDragRef.current;
              if (!r || r.pointerId !== e.pointerId) return;
              e.stopPropagation();
              rotDragRef.current = null;
              setIsDraggingSel(false);
              setLiveRotateAngle(null);
              requestAnimationFrame(updateSelAnchorRect);
            }}
            onPointerCancel={() => {
              rotDragRef.current = null;
              setIsDraggingSel(false);
              setLiveRotateAngle(null);
            }}
            title="Drag to rotate selection to any angle"
            className="absolute -top-9 left-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-white border-2 border-studio-accent text-studio-accent shadow-md flex items-center justify-center cursor-grab active:cursor-grabbing"
          >
            <RotateCw className="w-3.5 h-3.5" />
            {liveRotateAngle !== null && (
              <span className="absolute -top-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-ink text-white text-[10px] font-mono tabular-nums whitespace-nowrap">
                {liveRotateAngle}°
              </span>
            )}
          </div>
          <div className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 w-0.5 h-2.5 bg-studio-accent/70" />

          {/* Re-open Menu Pill when minimized via tapping outside */}
          {menuMinimized && !isDraggingSel && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                updateSelAnchorRect();
                setMenuMinimized(false);
              }}
              className="absolute -top-3 -right-3 w-7 h-7 rounded-full bg-[#2E2E2C]/95 text-white border border-white/20 shadow-popover flex items-center justify-center hover:scale-105 transition"
              title="Show selection actions"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          )}

          {/* Resize Corner Handles (all 4 shown in Resize mode; bottom-right always handy) */}
          {resizeMode && (
            <>
              <div
                style={{ touchAction: 'none' }}
                onPointerDown={(e) => onSelectionPointerDown(e, 'scale-tl')}
                onPointerMove={onSelectionPointerMove}
                onPointerUp={onSelectionPointerUp}
                className="absolute -top-2.5 -left-2.5 w-6 h-6 rounded-full bg-white border-[3px] border-studio-accent shadow cursor-nwse-resize"
              />
              <div
                style={{ touchAction: 'none' }}
                onPointerDown={(e) => onSelectionPointerDown(e, 'scale-tr')}
                onPointerMove={onSelectionPointerMove}
                onPointerUp={onSelectionPointerUp}
                className="absolute -top-2.5 -right-2.5 w-6 h-6 rounded-full bg-white border-[3px] border-studio-accent shadow cursor-nesw-resize"
              />
              <div
                style={{ touchAction: 'none' }}
                onPointerDown={(e) => onSelectionPointerDown(e, 'scale-bl')}
                onPointerMove={onSelectionPointerMove}
                onPointerUp={onSelectionPointerUp}
                className="absolute -bottom-2.5 -left-2.5 w-6 h-6 rounded-full bg-white border-[3px] border-studio-accent shadow cursor-nesw-resize"
              />
            </>
          )}
          <div
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => onSelectionPointerDown(e, 'scale-br')}
            onPointerMove={onSelectionPointerMove}
            onPointerUp={onSelectionPointerUp}
            className={`absolute -bottom-2.5 -right-2.5 rounded-full shadow cursor-nwse-resize ${
              resizeMode
                ? 'w-6 h-6 bg-white border-[3px] border-studio-accent'
                : 'w-5 h-5 bg-studio-accent border-2 border-white'
            }`}
          />
        </div>
      )}

      {/* Dark Frosted Selection Context Menu (matching user's reference figure!) */}
      {isActivePage && selection.bounds && (
        <SelectionContextMenu
          anchorRect={selAnchorRect}
          hidden={isDraggingSel || menuMinimized}
          layers={page.layers}
          activeLayerId={page.activeLayerId}
          pages={notebook.pages.map((p, i) => ({
            id: p.id,
            label: p.title ? `${i + 1} · ${p.title}` : `Page ${i + 1}`,
          }))}
          currentPageId={page.id}
          isGrouped={isSelectionGrouped}
          resizeMode={resizeMode}
          onCut={cutSelection}
          onCopy={copySelection}
          onDuplicate={duplicateSelection}
          onDelete={deleteSelection}
          onToggleResize={() => setResizeMode((v) => !v)}
          onApplyStyle={(patch, recordHistory = true) => updateSelectionStyle(patch, recordHistory)}
          onBeforeStyleDrag={pushActiveHistorySnapshot}
          onRotate={(deg) => {
            pushActiveHistorySnapshot();
            rotateSelectionBy(deg);
          }}
          onTakeScreenshot={() => void handleTakeScreenshot()}
          onSaveSticker={() => void handleSaveSticker()}
          onMoveToLayer={(layerId) => moveSelectionToLayer(layerId)}
          onMoveToPage={(targetPageId) => {
            moveSelectionToPage(targetPageId);
            onJumpToPage?.(targetPageId, true);
          }}
          onToggleGroup={groupSelection}
          onBringToFront={bringSelectionToFront}
          onSendToBack={sendSelectionToBack}
          onMinimize={() => setMenuMinimized(true)}
        />
      )}

      {/* Long-Press Paste Context Menu */}
      {isActivePage && (
        <PasteContextMenu
          menu={pasteMenu}
          hasClipboard={Boolean(selectionClipboard)}
          onPaste={() => {
            if (!pasteMenu) return;
            const { pageX, pageY } = pasteMenu;
            setPasteMenu(null);
            void pasteClipboardAt(pageX, pageY);
          }}
          onPasteSystem={() => void handlePasteSystemClipboard()}
          onAddText={() => {
            if (!pasteMenu) return;
            const { pageX, pageY } = pasteMenu;
            setPasteMenu(null);
            createAndFocusText(pageX, pageY);
          }}
          onSelectAll={() => {
            setPasteMenu(null);
            selectAllOnActiveLayer();
          }}
          onClose={() => setPasteMenu(null)}
        />
      )}

      {/* Digital Rotatable Ruler */}
      {isActivePage && (
        <RulerOverlay
          zoom={zoom}
          rotation={page.rotation}
          pageWidth={page.width}
          pageHeight={page.height}
        />
      )}
    </div>
  );
};
