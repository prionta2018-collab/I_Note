import { getStroke } from 'perfect-freehand';
import type {
  PencilInputMode,
  RulerState,
  ShapeKind,
  ShapeObject,
  Stroke,
  StrokePoint,
} from '../types';
import { hexToRgba, makeId } from './id';

/** Cache compiled Path2D outlines keyed by stroke ID + point count + size so dense ink pages render smoothly without recomputing every frame. */
const strokePathCache = new Map<string, { sig: string; path: Path2D }>();

function getStrokeCacheSig(stroke: Stroke): string {
  const pts = stroke.points;
  const last = pts[pts.length - 1];
  const first = pts[0];
  return `${pts.length}|${stroke.kind}|${stroke.size}|${stroke.smoothing}|${stroke.useVelocity ? 1 : 0}|${first?.x.toFixed(1)},${first?.y.toFixed(1)}|${last?.x.toFixed(1)},${last?.y.toFixed(1)}`;
}

function getCachedStrokePath(stroke: Stroke, isActive: boolean, builder: () => Path2D): Path2D {
  if (isActive) return builder();
  const sig = getStrokeCacheSig(stroke);
  const existing = strokePathCache.get(stroke.id);
  if (existing && existing.sig === sig) return existing.path;
  const built = builder();
  if (strokePathCache.size > 4000) strokePathCache.clear();
  strokePathCache.set(stroke.id, { sig, path: built });
  return built;
}

export function clearStrokePathCache() {
  strokePathCache.clear();
}

/** Convert polygon points from perfect-freehand into a smooth closed Path2D */
export function buildOutlinePath(points: number[][]): Path2D {
  const path = new Path2D();
  if (points.length < 2) return path;

  path.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    const p0 = points[i];
    const p1 = points[(i + 1) % points.length];
    path.quadraticCurveTo(p0[0], p0[1], (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2);
  }
  path.closePath();
  return path;
}

/**
 * Determine whether a sequence of stylus points came from a pressure-less stylus
 * like the Apple Pencil (USB-C), which sends a flat constant pressure (~0.5).
 */
export function detectPressureVariance(points: StrokePoint[], mode: PencilInputMode): boolean {
  if (mode === 'pressure') return false;
  if (mode === 'velocity') return true;
  if (points.length < 4) return false;
  let min = 1;
  let max = 0;
  for (const p of points) {
    if (p.pressure < min) min = p.pressure;
    if (p.pressure > max) max = p.pressure;
  }
  return max - min < 0.015;
}

/** Apply gentle exponential moving average stabilization for silky handwriting */
export function smoothPoint(
  prev: StrokePoint | null,
  next: StrokePoint,
  smoothing: number
): StrokePoint {
  if (!prev || smoothing <= 0.01) return next;
  // Slightly gentler smoothing so fast cursive loops & short strokes remain responsive on iPad
  const alpha = Math.max(0.28, 1 - smoothing * 0.62);
  return {
    x: prev.x + (next.x - prev.x) * alpha,
    y: prev.y + (next.y - prev.y) * alpha,
    pressure: next.pressure,
    tiltX: next.tiltX,
    tiltY: next.tiltY,
    time: next.time,
  };
}

/** Snap a point perpendicularly onto the nearest edge of the digital ruler if close */
export function snapToRuler(
  pt: { x: number; y: number },
  ruler: RulerState,
  threshold = 22
): { x: number; y: number; snapped: boolean } {
  const rad = (ruler.angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const rx = pt.x - ruler.x;
  const ry = pt.y - ruler.y;
  // Local coordinates along ruler
  const along = rx * cos + ry * sin;
  const perp = -rx * sin + ry * cos;

  const halfH = 30;
  const halfLen = ruler.length / 2 + 24;
  if (Math.abs(along) > halfLen) {
    return { x: pt.x, y: pt.y, snapped: false };
  }

  const distTop = Math.abs(perp + halfH);
  const distBot = Math.abs(perp - halfH);
  if (distTop <= threshold && distTop <= distBot) {
    const targetPerp = -halfH;
    return {
      x: ruler.x + along * cos - targetPerp * sin,
      y: ruler.y + along * sin + targetPerp * cos,
      snapped: true,
    };
  }
  if (distBot <= threshold) {
    const targetPerp = halfH;
    return {
      x: ruler.x + along * cos - targetPerp * sin,
      y: ruler.y + along * sin + targetPerp * cos,
      snapped: true,
    };
  }
  return { x: pt.x, y: pt.y, snapped: false };
}

/** Render a single vector stroke to any Canvas 2D context */
export function renderStroke(ctx: CanvasRenderingContext2D, stroke: Stroke, isActive = false) {
  const pts = stroke.points;
  if (!pts.length) return;

  ctx.save();

  if (stroke.kind === 'highlighter') {
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = stroke.opacity;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    ctx.lineWidth = stroke.size;

    if (pts.length === 1) {
      ctx.beginPath();
      ctx.fillRect(pts[0].x - stroke.size / 2, pts[0].y - stroke.size / 2, stroke.size, stroke.size);
    } else {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (stroke.kind === 'pencil') {
    ctx.globalAlpha = stroke.opacity * 0.82;
    ctx.strokeStyle = stroke.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1];
      const p1 = pts[i];
      const tiltBoost = Math.min(2.2, 1 + Math.hypot(p1.tiltX ?? 0, p1.tiltY ?? 0) / 55);
      let pr: number;
      if (stroke.useVelocity) {
        const dt = Math.max(6, p1.time - p0.time);
        const velocity = Math.hypot(p1.x - p0.x, p1.y - p0.y) / dt;
        pr = Math.max(0.28, Math.min(0.82, 0.76 - velocity * 0.26));
      } else {
        pr = Math.max(0.25, p1.pressure);
      }
      ctx.lineWidth = stroke.size * (0.65 + pr * 0.55) * tiltBoost;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
      // Subtle graphite grain pass
      ctx.globalAlpha = stroke.opacity * 0.25;
      ctx.lineWidth = ctx.lineWidth * 1.35;
      ctx.beginPath();
      ctx.moveTo(p0.x + 0.6, p0.y - 0.5);
      ctx.lineTo(p1.x - 0.4, p1.y + 0.6);
      ctx.stroke();
      ctx.globalAlpha = stroke.opacity * 0.82;
    }
    if (pts.length === 1) {
      ctx.fillStyle = stroke.color;
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, Math.max(1, stroke.size * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (stroke.kind === 'ballpoint') {
    ctx.fillStyle = stroke.color;
    ctx.strokeStyle = stroke.color;
    ctx.globalAlpha = stroke.opacity;
    const path = getCachedStrokePath(stroke, isActive, () => {
        const outline = getStroke(
        pts.map((p) => [p.x, p.y, stroke.useVelocity ? 0.5 : Math.max(0.28, p.pressure)]),
        {
          size: stroke.size,
          thinning: 0.14,
          smoothing: 0.45 + stroke.smoothing * 0.3,
          streamline: 0.35 + stroke.smoothing * 0.35,
          simulatePressure: stroke.useVelocity,
          start: { taper: 0, cap: true },
          end: { taper: 0, cap: true },
          last: !isActive,
        }
      );
      return buildOutlinePath(outline);
    });
    ctx.fill(path);
    ctx.restore();
    return;
  }

  // Fountain & Brush pens use full variable-width outlines with velocity fallback for Apple Pencil USB-C
  const isBrush = stroke.kind === 'brush';
  ctx.fillStyle = stroke.color;
  ctx.globalAlpha = stroke.opacity;

  const path = getCachedStrokePath(stroke, isActive, () => {
    const inputPts: number[][] = [];
    let smoothedP = 0.55;
    for (let idx = 0; idx < pts.length; idx++) {
      const p = pts[idx];
      let targetP = p.pressure;
      if (stroke.useVelocity) {
        if (idx === 0) {
          targetP = 0.55;
        } else {
          const prev = pts[idx - 1];
          const dt = Math.max(6, p.time - prev.time);
          const dist = Math.hypot(p.x - prev.x, p.y - prev.y);
          const velocity = dist / dt; // px/ms
          // Smooth velocity curve avoids sudden line-width blobs or dropouts on Apple Pencil USB-C
          targetP = Math.max(0.28, Math.min(0.84, 0.78 - velocity * 0.28));
        }
        smoothedP = smoothedP + (targetP - smoothedP) * 0.28;
        inputPts.push([p.x, p.y, smoothedP]);
      } else {
        // Keep a soft pressure floor so start/end of strokes never pinch to a razor-sharp needle point
        smoothedP = smoothedP + (Math.max(0.28, Math.min(0.95, targetP)) - smoothedP) * 0.4;
        inputPts.push([p.x, p.y, smoothedP]);
      }
    }

    const outline = getStroke(inputPts, {
      size: isBrush ? stroke.size * 1.35 : stroke.size * 1.05,
      thinning: isBrush ? 0.5 : 0.32,
      smoothing: 0.52 + stroke.smoothing * 0.3,
      streamline: 0.44 + stroke.smoothing * 0.32,
      easing: (t) => Math.sin((t * Math.PI) / 2),
      simulatePressure: false,
      start: { taper: isBrush ? stroke.size * 0.32 : 0, cap: true },
      end: { taper: isBrush ? stroke.size * 0.48 : 0, cap: true },
      last: !isActive,
    });
    return buildOutlinePath(outline);
  });

  ctx.fill(path);
  ctx.restore();
}

/** Render a clean geometric ShapeObject to Canvas 2D (supports arbitrary rotation around center!) */
export function renderShape(ctx: CanvasRenderingContext2D, shape: ShapeObject) {
  const { kind, x1, y1, x2, y2, color, fillColor, strokeWidth, dashed, opacity, rotation = 0 } = shape;
  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);
  const cx = left + w / 2;
  const cy = top + h / 2;

  ctx.save();
  if (rotation) {
    ctx.translate(cx, cy);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }
  ctx.globalAlpha = opacity;
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (dashed) ctx.setLineDash([strokeWidth * 3, strokeWidth * 2.2]);

  const drawArrowHead = (fromX: number, fromY: number, toX: number, toY: number) => {
    const angle = Math.atan2(toY - fromY, toX - fromX);
    const len = Math.max(10, strokeWidth * 4);
    ctx.beginPath();
    ctx.setLineDash([]);
    ctx.moveTo(toX, toY);
    ctx.lineTo(toX - len * Math.cos(angle - Math.PI / 6), toY - len * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(toX, toY);
    ctx.lineTo(toX - len * Math.cos(angle + Math.PI / 6), toY - len * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
  };

  ctx.beginPath();
  switch (kind) {
    case 'line':
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      break;

    case 'arrow':
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      drawArrowHead(x1, y1, x2, y2);
      break;

    case 'double-arrow':
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      drawArrowHead(x1, y1, x2, y2);
      drawArrowHead(x2, y2, x1, y1);
      break;

    case 'rect':
      ctx.rect(left, top, w, h);
      if (fillColor) {
        ctx.fillStyle = hexToRgba(fillColor, 0.25);
        ctx.fill();
      }
      ctx.stroke();
      break;

    case 'rounded-rect': {
      const r = Math.min(18, w / 4, h / 4);
      ctx.roundRect(left, top, w, h, r);
      if (fillColor) {
        ctx.fillStyle = hexToRgba(fillColor, 0.25);
        ctx.fill();
      }
      ctx.stroke();
      break;
    }

    case 'ellipse':
      ctx.ellipse(cx, cy, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
      if (fillColor) {
        ctx.fillStyle = hexToRgba(fillColor, 0.25);
        ctx.fill();
      }
      ctx.stroke();
      break;

    case 'triangle':
      ctx.moveTo(cx, top);
      ctx.lineTo(left + w, top + h);
      ctx.lineTo(left, top + h);
      ctx.closePath();
      if (fillColor) {
        ctx.fillStyle = hexToRgba(fillColor, 0.25);
        ctx.fill();
      }
      ctx.stroke();
      break;

    case 'diamond':
      ctx.moveTo(cx, top);
      ctx.lineTo(left + w, cy);
      ctx.lineTo(cx, top + h);
      ctx.lineTo(left, cy);
      ctx.closePath();
      if (fillColor) {
        ctx.fillStyle = hexToRgba(fillColor, 0.25);
        ctx.fill();
      }
      ctx.stroke();
      break;

    case 'star': {
      const outerR = Math.min(w, h) / 2;
      const innerR = outerR * 0.44;
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? outerR : innerR;
        const sx = cx + Math.cos(a) * r;
        const sy = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      if (fillColor) {
        ctx.fillStyle = hexToRgba(fillColor, 0.25);
        ctx.fill();
      }
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

/**
 * Smart Shape Recognizer (hold-to-snap):
 * Detects straight lines, circles/ellipses, rectangles, triangles, and diamonds.
 */
export function recognizeShape(
  points: StrokePoint[],
  layerId: string,
  color: string,
  strokeWidth: number,
  opacity: number
): ShapeObject | null {
  if (points.length < 4) return null;

  // Trim only stationary trailing micro-jitter collected while holding the stylus still
  // (never chop moving arc points from a fast-drawn circle, square, or triangle!)
  const rawLast = points[points.length - 1];
  let trimEnd = points.length;
  while (trimEnd > 4) {
    const prev = points[trimEnd - 2];
    if (Math.hypot(prev.x - rawLast.x, prev.y - rawLast.y) <= 6 && rawLast.time - prev.time <= 900) {
      trimEnd--;
    } else {
      break;
    }
  }
  const pts = trimEnd >= 4 ? points.slice(0, trimEnd) : points;

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity,
    cleanLen = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
    if (i > 0) {
      cleanLen += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
    }
  }
  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  if (diag < 24 || cleanLen < 20) return null;

  const first = pts[0];
  const last = pts[pts.length - 1];
  const chord = Math.hypot(last.x - first.x, last.y - first.y);
  let maxPerp = 0;
  if (chord > 1) {
    for (let i = 1; i < pts.length; i++) {
      const perp =
        Math.abs((last.y - first.y) * pts[i].x - (last.x - first.x) * pts[i].y + last.x * first.y - last.y * first.x) /
        chord;
      if (perp > maxPerp) maxPerp = perp;
    }
  }

  const build = (kind: ShapeKind, x1: number, y1: number, x2: number, y2: number): ShapeObject => ({
    id: makeId('shp'),
    layerId,
    kind,
    x1,
    y1,
    x2,
    y2,
    color,
    fillColor: null,
    strokeWidth,
    dashed: false,
    opacity,
    createdAt: Date.now(),
  });

  // 1. Straight line check: perpendicular straightness + forgiving ratio for natural handwriting
  if (chord >= 24 && cleanLen > 0 && chord / cleanLen > 0.8 && maxPerp / chord < 0.12) {
    let x2 = last.x;
    let y2 = last.y;
    const angle = Math.abs((Math.atan2(y2 - first.y, x2 - first.x) * 180) / Math.PI);
    if (angle < 6 || angle > 174) y2 = first.y;
    else if (Math.abs(angle - 90) < 6) x2 = first.x;
    return build('line', first.x, first.y, x2, y2);
  }

  // Only recognize closed shapes when start and end actually meet cleanly
  if (chord > diag * 0.28) {
    return null;
  }

  // 2. Test ellipse fit (normalized radial deviation from bounding ellipse)
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = Math.max(1, w / 2);
  const ry = Math.max(1, h / 2);
  let ellipseErr = 0;
  let rectErr = 0;
  for (const p of pts) {
    const nr = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry);
    ellipseErr += Math.abs(nr - 1);

    const distEdge = Math.min(
      Math.abs(p.x - minX),
      Math.abs(maxX - p.x),
      Math.abs(p.y - minY),
      Math.abs(maxY - p.y)
    );
    rectErr += distEdge / Math.max(rx, ry);
  }
  ellipseErr /= pts.length;
  rectErr /= pts.length;

  // 3. Test triangle via corner density in top/bottom halves
  const topPts = pts.filter((p) => p.y < minY + h * 0.3).length / pts.length;
  const botPts = pts.filter((p) => p.y > minY + h * 0.7).length / pts.length;
  const isLikelyTriangle = topPts < 0.22 && botPts > 0.32 && rectErr > 0.14;

  if (rectErr < 0.15 && rectErr < ellipseErr * 0.92) {
    // Check if diamond (few points near the 4 bounding corners)
    const cornerHits = pts.filter((p) => {
      const nearX = Math.abs(p.x - minX) < w * 0.18 || Math.abs(maxX - p.x) < w * 0.18;
      const nearY = Math.abs(p.y - minY) < h * 0.18 || Math.abs(maxY - p.y) < h * 0.18;
      return nearX && nearY;
    }).length;
    if (cornerHits / pts.length < 0.04) {
      return build('diamond', minX, minY, maxX, maxY);
    }
    return build('rect', minX, minY, maxX, maxY);
  }

  if (ellipseErr < 0.18) {
    // Snap near-circles to true circles
    if (Math.abs(rx - ry) / Math.max(rx, ry) < 0.18) {
      const r = (rx + ry) / 2;
      return build('ellipse', cx - r, cy - r, cx + r, cy + r);
    }
    return build('ellipse', minX, minY, maxX, maxY);
  }

  if (isLikelyTriangle) {
    return build('triangle', minX, minY, maxX, maxY);
  }

  if (rectErr < 0.2) {
    return build('rect', minX, minY, maxX, maxY);
  }

  return null; // Never force sloppy strokes into a false circle
}

/** Distance from point to segment */
function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function hitTestStroke(stroke: Stroke, px: number, py: number, radius: number): boolean {
  const r = radius + stroke.size * 0.6;
  const pts = stroke.points;
  if (pts.length === 1) {
    return Math.hypot(px - pts[0].x, py - pts[0].y) <= r;
  }
  for (let i = 1; i < pts.length; i++) {
    if (distToSegment(px, py, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= r) {
      return true;
    }
  }
  return false;
}

/** Pixel / Precision eraser splits a stroke cleanly outside the circular eraser footprint (subdividing long segments so fast swipes never skip). */
export function splitStrokeByEraser(stroke: Stroke, px: number, py: number, radius: number): Stroke[] {
  const r = radius + stroke.size * 0.35;
  const pts = stroke.points;
  if (pts.length === 0) return [];

  // Densify long straight spans briefly so erasing the middle of a fast line splits cleanly
  const dense: StrokePoint[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const step = Math.max(4, r * 0.45);
    if (d > step && distToSegment(px, py, a.x, a.y, b.x, b.y) <= r + step) {
      const n = Math.min(24, Math.ceil(d / step));
      for (let k = 1; k < n; k++) {
        const t = k / n;
        dense.push({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          pressure: a.pressure + (b.pressure - a.pressure) * t,
          tiltX: a.tiltX,
          tiltY: a.tiltY,
          time: a.time + (b.time - a.time) * t,
        });
      }
    }
    dense.push(b);
  }

  const segments: StrokePoint[][] = [];
  let current: StrokePoint[] = [];
  let erasedAny = false;

  for (const pt of dense) {
    if (Math.hypot(pt.x - px, pt.y - py) > r) {
      current.push(pt);
    } else {
      erasedAny = true;
      if (current.length >= 2) segments.push(current);
      current = [];
    }
  }
  if (current.length >= 2) segments.push(current);

  if (!erasedAny) return [stroke];
  if (segments.length === 0) return [];
  return segments.map((segPts, idx) => ({
    ...stroke,
    id: idx === 0 ? stroke.id : makeId('str'),
    points: segPts,
  }));
}

function segmentsIntersect(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, dx: number, dy: number
): boolean {
  const denom = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(denom) < 1e-6) return false;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / denom;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

/**
 * Trim eraser removes the touched stroke segment up to its nearest crossing
 * with another stroke on the same layer (or deletes the stroke if it has no crossings).
 */
export function trimStrokeByEraser(
  stroke: Stroke,
  allLayerStrokes: Stroke[],
  px: number,
  py: number,
  radius: number
): Stroke[] {
  if (!hitTestStroke(stroke, px, py, radius)) return [stroke];
  const pts = stroke.points;
  if (pts.length < 3) return [];

  // Find closest vertex to eraser center
  let hitIdx = 0;
  let bestD = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - px, pts[i].y - py);
    if (d < bestD) {
      bestD = d;
      hitIdx = i;
    }
  }

  const others = allLayerStrokes.filter((o) => o.id !== stroke.id && o.points.length >= 2);
  const cuts: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    let hit = false;
    for (const o of others) {
      for (let j = 1; j < o.points.length; j++) {
        const c = o.points[j - 1];
        const d = o.points[j];
        if (segmentsIntersect(a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y)) {
          cuts.push(i);
          hit = true;
          break;
        }
      }
      if (hit) break;
    }
  }

  // If no crossing exists, fall back cleanly to deleting the whole stroke
  if (cuts.length === 0) return [];

  let leftCut = 0;
  let rightCut = pts.length - 1;
  for (const c of cuts) {
    if (c <= hitIdx && c > leftCut) leftCut = c;
    if (c > hitIdx && c < rightCut) rightCut = c;
  }

  const out: Stroke[] = [];
  const leftSeg = pts.slice(0, leftCut);
  const rightSeg = pts.slice(rightCut);
  if (leftSeg.length >= 2) out.push({ ...stroke, id: stroke.id, points: leftSeg });
  if (rightSeg.length >= 2) out.push({ ...stroke, id: out.length ? makeId('str') : stroke.id, points: rightSeg });
  return out;
}

export function hitTestTape(
  tape: { x: number; y: number; width: number; height: number; angle: number },
  px: number,
  py: number,
  radius: number
): boolean {
  const cx = tape.x + tape.width / 2;
  const cy = tape.y + tape.height / 2;
  const rad = (-tape.angle * Math.PI) / 180;
  const dx = px - cx;
  const dy = py - cy;
  const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
  const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
  return Math.abs(lx) <= tape.width / 2 + radius && Math.abs(ly) <= tape.height / 2 + radius;
}

export function hitTestShape(shape: ShapeObject, px: number, py: number, radius: number): boolean {
  const pad = radius + shape.strokeWidth / 2;
  const xMin = Math.min(shape.x1, shape.x2);
  const xMax = Math.max(shape.x1, shape.x2);
  const yMin = Math.min(shape.y1, shape.y2);
  const yMax = Math.max(shape.y1, shape.y2);
  const cx = (xMin + xMax) / 2;
  const cy = (yMin + yMax) / 2;

  // Inverse-rotate pointer around shape center when shape is rotated
  let tx = px;
  let ty = py;
  if (shape.rotation) {
    const rad = (-shape.rotation * Math.PI) / 180;
    const dx = px - cx;
    const dy = py - cy;
    tx = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
    ty = cy + dx * Math.sin(rad) + dy * Math.cos(rad);
  }

  if (tx < xMin - pad || tx > xMax + pad || ty < yMin - pad || ty > yMax + pad) return false;

  if (shape.kind === 'line' || shape.kind === 'arrow' || shape.kind === 'double-arrow') {
    return distToSegment(tx, ty, shape.x1, shape.y1, shape.x2, shape.y2) <= pad;
  }

  // Filled shapes can be erased from anywhere inside their interior;
  // unfilled shapes only match when the eraser touches their stroke outline!
  if (shape.fillColor) return true;

  const w = Math.max(1, xMax - xMin);
  const h = Math.max(1, yMax - yMin);

  if (shape.kind === 'ellipse') {
    const rx = Math.max(1, w / 2);
    const ry = Math.max(1, h / 2);
    const nx = (tx - cx) / rx;
    const ny = (ty - cy) / ry;
    const distNorm = Math.hypot(nx, ny);
    const outerRx = rx + pad;
    const outerRy = ry + pad;
    const innerRx = Math.max(0.1, rx - pad);
    const innerRy = Math.max(0.1, ry - pad);
    const insideOuter = Math.hypot((tx - cx) / outerRx, (ty - cy) / outerRy) <= 1;
    const insideInner = rx > pad && ry > pad && Math.hypot((tx - cx) / innerRx, (ty - cy) / innerRy) < 1;
    if (distNorm < 0.001 && rx > pad && ry > pad) return false;
    return insideOuter && !insideInner;
  }

  const testPolygonEdges = (pts: Array<[number, number]>) => {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (distToSegment(tx, ty, a[0], a[1], b[0], b[1]) <= pad) return true;
    }
    return false;
  };

  if (shape.kind === 'triangle') {
    return testPolygonEdges([
      [cx, yMin],
      [xMax, yMax],
      [xMin, yMax],
    ]);
  }
  if (shape.kind === 'diamond') {
    return testPolygonEdges([
      [cx, yMin],
      [xMax, cy],
      [cx, yMax],
      [xMin, cy],
    ]);
  }
  if (shape.kind === 'star') {
    const outerR = Math.min(w, h) / 2;
    const innerR = outerR * 0.42;
    const starPts: Array<[number, number]> = [];
    for (let i = 0; i < 10; i++) {
      const ang = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 === 0 ? outerR : innerR;
      starPts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r]);
    }
    return testPolygonEdges(starPts);
  }

  // rect / rounded-rect perimeter
  return testPolygonEdges([
    [xMin, yMin],
    [xMax, yMin],
    [xMax, yMax],
    [xMin, yMax],
  ]);
}

/** Return world-space axis-aligned bounding box of a (possibly rotated) shape */
export function getShapeBounds(shape: ShapeObject): { minX: number; minY: number; maxX: number; maxY: number } {
  const xMin = Math.min(shape.x1, shape.x2);
  const xMax = Math.max(shape.x1, shape.x2);
  const yMin = Math.min(shape.y1, shape.y2);
  const yMax = Math.max(shape.y1, shape.y2);
  if (!shape.rotation) {
    return { minX: xMin, minY: yMin, maxX: xMax, maxY: yMax };
  }
  const cx = (xMin + xMax) / 2;
  const cy = (yMin + yMax) / 2;
  const rad = (shape.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const corners: Array<[number, number]> = [
    [xMin, yMin],
    [xMax, yMin],
    [xMax, yMax],
    [xMin, yMax],
  ];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of corners) {
    const rx = cx + (x - cx) * cos - (y - cy) * sin;
    const ry = cy + (x - cx) * sin + (y - cy) * cos;
    minX = Math.min(minX, rx);
    minY = Math.min(minY, ry);
    maxX = Math.max(maxX, rx);
    maxY = Math.max(maxY, ry);
  }
  return { minX, minY, maxX, maxY };
}

/** Test whether a lasso polygon hits ANY part of a shape (center, corners, edge midpoints, or intersecting perimeter)! */
export function lassoHitsShape(shape: ShapeObject, poly: Array<{ x: number; y: number }>): boolean {
  if (poly.length < 3) return false;
  const xMin = Math.min(shape.x1, shape.x2);
  const xMax = Math.max(shape.x1, shape.x2);
  const yMin = Math.min(shape.y1, shape.y2);
  const yMax = Math.max(shape.y1, shape.y2);
  const cx = (xMin + xMax) / 2;
  const cy = (yMin + yMax) / 2;
  const rad = ((shape.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rotPt = (x: number, y: number) => ({
    x: cx + (x - cx) * cos - (y - cy) * sin,
    y: cy + (x - cx) * sin + (y - cy) * cos,
  });

  if (shape.kind === 'line' || shape.kind === 'arrow' || shape.kind === 'double-arrow') {
    const a = rotPt(shape.x1, shape.y1);
    const b = rotPt(shape.x2, shape.y2);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (pointInPolygon(a.x, a.y, poly) || pointInPolygon(b.x, b.y, poly) || pointInPolygon(mid.x, mid.y, poly)) {
      return true;
    }
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i];
      const p2 = poly[(i + 1) % poly.length];
      if (segmentsIntersect(p1.x, p1.y, p2.x, p2.y, a.x, a.y, b.x, b.y)) return true;
    }
    return false;
  }

  const samples = [
    rotPt(cx, cy),
    rotPt(xMin, yMin),
    rotPt(xMax, yMin),
    rotPt(xMax, yMax),
    rotPt(xMin, yMax),
    rotPt(cx, yMin),
    rotPt(cx, yMax),
    rotPt(xMin, cy),
    rotPt(xMax, cy),
  ];
  if (samples.some((pt) => pointInPolygon(pt.x, pt.y, poly))) return true;

  // Also detect lasso crossing any of the 4 outer edges (e.g. circling just one corner/side of a big box!)
  const corners = [rotPt(xMin, yMin), rotPt(xMax, yMin), rotPt(xMax, yMax), rotPt(xMin, yMax)];
  for (let e = 0; e < 4; e++) {
    const a = corners[e];
    const b = corners[(e + 1) % 4];
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i];
      const p2 = poly[(i + 1) % poly.length];
      if (segmentsIntersect(p1.x, p1.y, p2.x, p2.y, a.x, a.y, b.x, b.y)) return true;
    }
  }
  return false;
}

/** Ray-casting point-in-polygon for freehand Lasso selection */
export function pointInPolygon(x: number, y: number, poly: Array<{ x: number; y: number }>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x,
      yi = poly[i].y;
    const xj = poly[j].x,
      yj = poly[j].y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function getStrokeBounds(stroke: Stroke): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const pad = stroke.size / 2 + 2;
  for (const p of stroke.points) {
    if (p.x - pad < minX) minX = p.x - pad;
    if (p.y - pad < minY) minY = p.y - pad;
    if (p.x + pad > maxX) maxX = p.x + pad;
    if (p.y + pad > maxY) maxY = p.y + pad;
  }
  return { minX, minY, maxX, maxY };
}
