import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument } from 'pdf-lib';
import type { Notebook, NotebookPage, PdfLinkRect, PdfOutlineItem } from '../types';
import { renderShape, renderStroke } from './inkEngine';
import { renderTemplateToCanvas } from './templates';
import { storage } from './storage';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

const loadedPdfCache = new Map<string, pdfjsLib.PDFDocumentProxy>();

export async function loadPdfDocument(assetKey: string, data: ArrayBuffer | Uint8Array): Promise<pdfjsLib.PDFDocumentProxy> {
  const existing = loadedPdfCache.get(assetKey);
  if (existing) return existing;
  const copy = data instanceof Uint8Array ? data.slice() : new Uint8Array(data).slice();
  const loadingTask = pdfjsLib.getDocument({ data: copy });
  const doc = await loadingTask.promise;
  loadedPdfCache.set(assetKey, doc);
  return doc;
}

export async function getOrLoadPdfFromStorage(assetKey: string): Promise<pdfjsLib.PDFDocumentProxy | null> {
  const cached = loadedPdfCache.get(assetKey);
  if (cached) return cached;
  const blob = await storage.getBlob(assetKey);
  if (!blob) return null;
  const buf = await blob.arrayBuffer();
  return loadPdfDocument(assetKey, buf);
}

export function clearPdfCache(assetKey?: string) {
  if (assetKey) {
    loadedPdfCache.get(assetKey)?.destroy();
    loadedPdfCache.delete(assetKey);
  } else {
    loadedPdfCache.forEach((doc) => doc.destroy());
    loadedPdfCache.clear();
  }
}

async function resolveDestPageNumber(doc: pdfjsLib.PDFDocumentProxy, dest: unknown): Promise<number | null> {
  try {
    let resolved = dest;
    if (typeof resolved === 'string') {
      resolved = await doc.getDestination(resolved);
    }
    if (Array.isArray(resolved) && resolved[0]) {
      const idx = await doc.getPageIndex(resolved[0]);
      return idx + 1;
    }
  } catch {
    return null;
  }
  return null;
}

export async function extractPdfOutline(doc: pdfjsLib.PDFDocumentProxy): Promise<PdfOutlineItem[]> {
  try {
    const raw = await doc.getOutline();
    if (!raw || !raw.length) return [];

    const walk = async (items: typeof raw): Promise<PdfOutlineItem[]> => {
      const out: PdfOutlineItem[] = [];
      for (const item of items) {
        const pageNumber = await resolveDestPageNumber(doc, item.dest);
        const children = item.items?.length ? await walk(item.items) : [];
        out.push({ title: item.title || 'Untitled', pageNumber, children });
      }
      return out;
    };
    return walk(raw);
  } catch {
    return [];
  }
}

export async function extractPdfPageLinks(
  doc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number
): Promise<PdfLinkRect[]> {
  try {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const annotations = await page.getAnnotations();
    const links: PdfLinkRect[] = [];

    for (const ann of annotations) {
      if (ann.subtype !== 'Link' || !ann.rect) continue;
      const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(ann.rect);
      const minX = Math.min(x1, x2) / viewport.width;
      const minY = Math.min(y1, y2) / viewport.height;
      const w = Math.abs(x2 - x1) / viewport.width;
      const h = Math.abs(y2 - y1) / viewport.height;

      if (ann.url) {
        links.push({ x: minX, y: minY, width: w, height: h, url: ann.url });
      } else if (ann.dest) {
        const destPage = await resolveDestPageNumber(doc, ann.dest);
        if (destPage) {
          links.push({ x: minX, y: minY, width: w, height: h, destPageNumber: destPage });
        }
      }
    }
    return links;
  } catch {
    return [];
  }
}

export async function renderPdfPageToCanvas(
  doc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  targetCanvas: HTMLCanvasElement,
  targetWidth: number,
  targetHeight: number,
  dpr: number
) {
  const page = await doc.getPage(pageNumber);
  const baseVp = page.getViewport({ scale: 1 });
  const scaleX = (targetWidth * dpr) / baseVp.width;
  const scaleY = (targetHeight * dpr) / baseVp.height;
  const scale = Math.min(scaleX, scaleY);
  const vp = page.getViewport({ scale });

  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetCanvas.width, targetCanvas.height);
  const renderTask = page.render({ canvasContext: ctx, viewport: vp });
  await renderTask.promise;
  ctx.restore();
}

export async function extractPdfPageText(doc: pdfjsLib.PDFDocumentProxy, pageNumber: number): Promise<string> {
  try {
    const page = await doc.getPage(pageNumber);
    const content = await page.getTextContent();
    return content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    return '';
  }
}

async function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Render a complete flattened page (template/PDF + selected layers) onto an offscreen canvas */
export async function renderFullPageToCanvas(
  notebook: Notebook,
  page: NotebookPage,
  options: {
    scale?: number;
    layerFilter?: Set<string>;
    tapeMode?: 'respect' | 'show-all' | 'hide-all';
  } = {}
): Promise<HTMLCanvasElement> {
  const scale = options.scale ?? 2;
  const tapeMode = options.tapeMode ?? 'respect';
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(page.width * scale);
  canvas.height = Math.round(page.height * scale);
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Background PDF or vector template
  if (notebook.pdfAssetKey && page.pdfPageNumber) {
    const doc = await getOrLoadPdfFromStorage(notebook.pdfAssetKey);
    if (doc) {
      await renderPdfPageToCanvas(doc, page.pdfPageNumber, canvas, page.width, page.height, scale);
    } else {
      ctx.save();
      ctx.scale(scale, scale);
      renderTemplateToCanvas(ctx, page.width, page.height, page.template, page.paperTheme);
      ctx.restore();
    }
  } else {
    ctx.save();
    ctx.scale(scale, scale);
    renderTemplateToCanvas(ctx, page.width, page.height, page.template, page.paperTheme);
    ctx.restore();
  }

  ctx.save();
  ctx.scale(scale, scale);

  const visibleLayers = page.layers.filter((layer) => {
    if (options.layerFilter) return options.layerFilter.has(layer.id);
    return layer.visible && layer.includeInExport;
  });

  for (const layer of visibleLayers) {
    ctx.save();
    ctx.globalAlpha = layer.opacity;

    // Images & stickers
    for (const imgObj of page.images.filter((i) => i.layerId === layer.id)) {
      let src = imgObj.dataUrl || '';
      if (!src && imgObj.assetKey) {
        const blob = await storage.getBlob(imgObj.assetKey);
        if (blob) src = URL.createObjectURL(blob);
      }
      if (!src) continue;
      const el = await loadImageElement(src);
      if (el) {
        ctx.save();
        ctx.globalAlpha = layer.opacity * imgObj.opacity;
        ctx.translate(imgObj.x + imgObj.width / 2, imgObj.y + imgObj.height / 2);
        ctx.rotate((imgObj.rotation * Math.PI) / 180);
        ctx.drawImage(el, -imgObj.width / 2, -imgObj.height / 2, imgObj.width, imgObj.height);
        ctx.restore();
      }
      if (src.startsWith('blob:')) URL.revokeObjectURL(src);
    }

    // Highlighters first (behind dark ink)
    for (const stroke of page.strokes.filter((s) => s.layerId === layer.id && s.kind === 'highlighter')) {
      renderStroke(ctx, stroke);
    }

    // Shapes
    for (const shape of page.shapes.filter((s) => s.layerId === layer.id)) {
      renderShape(ctx, shape);
    }

    // Ink strokes
    for (const stroke of page.strokes.filter((s) => s.layerId === layer.id && s.kind !== 'highlighter')) {
      renderStroke(ctx, stroke);
    }

    // Text boxes
    for (const t of page.texts.filter((x) => x.layerId === layer.id)) {
      ctx.save();
      if (t.backgroundColor) {
        ctx.fillStyle = t.backgroundColor;
        ctx.fillRect(t.x, t.y, t.width, t.height);
      }
      if (t.borderColor) {
        ctx.strokeStyle = t.borderColor;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(t.x, t.y, t.width, t.height);
      }
      const fam =
        t.fontFamily === 'serif'
          ? 'Georgia, serif'
          : t.fontFamily === 'mono'
            ? 'ui-monospace, monospace'
            : t.fontFamily === 'hand'
              ? '"Noteworthy", "Bradley Hand", cursive'
              : '-apple-system, BlinkMacSystemFont, sans-serif';
      ctx.font = `${t.italic ? 'italic ' : ''}${t.bold ? '700 ' : '400 '}${t.fontSize}px ${fam}`;
      ctx.fillStyle = t.color;
      ctx.textBaseline = 'top';
      ctx.textAlign = t.align;
      const anchorX =
        t.align === 'center' ? t.x + t.width / 2 : t.align === 'right' ? t.x + t.width - 8 : t.x + 8;
      const lines = t.text.split('\n');
      let ly = t.y + 8;
      for (const line of lines) {
        const words = line.split(' ');
        let cur = '';
        for (const word of words) {
          const test = cur ? `${cur} ${word}` : word;
          if (ctx.measureText(test).width > t.width - 16 && cur) {
            ctx.fillText(cur, anchorX, ly);
            ly += t.fontSize * 1.38;
            cur = word;
          } else {
            cur = test;
          }
        }
        ctx.fillText(cur, anchorX, ly);
        ly += t.fontSize * 1.38;
      }
      ctx.restore();
    }

    // Study Tape strips
    if (tapeMode !== 'hide-all') {
      for (const tape of page.tapes.filter((x) => x.layerId === layer.id)) {
        if (tapeMode === 'respect' && tape.revealed) continue;
        ctx.save();
        ctx.translate(tape.x + tape.width / 2, tape.y + tape.height / 2);
        ctx.rotate((tape.angle * Math.PI) / 180);
        const colorMap: Record<string, string> = {
          'solid-blue': '#3B5CF0',
          'solid-amber': '#F59E0B',
          'solid-rose': '#E11D48',
          'solid-slate': '#475569',
          'striped-indigo': '#4361EE',
          'striped-mint': '#10B981',
        };
        ctx.fillStyle = colorMap[tape.style] ?? '#3B5CF0';
        ctx.beginPath();
        ctx.roundRect(-tape.width / 2, -tape.height / 2, tape.width, tape.height, 4);
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.restore();
  }

  ctx.restore();

  // Apply page rotation (90°, 180°, 270°) to exported PNG/PDF output!
  const rot = page.rotation || 0;
  if (rot === 0) return canvas;

  const swap = rot === 90 || rot === 270;
  const out = document.createElement('canvas');
  out.width = swap ? canvas.height : canvas.width;
  out.height = swap ? canvas.width : canvas.height;
  const octx = out.getContext('2d')!;
  octx.translate(out.width / 2, out.height / 2);
  octx.rotate((rot * Math.PI) / 180);
  octx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return out;
}

/** Export selected pages as a real multi-page PDF file using pdf-lib */
export async function exportNotebookToPdf(
  notebook: Notebook,
  options: {
    pageIds?: string[];
    layerFilter?: Set<string>;
    tapeMode?: 'respect' | 'show-all' | 'hide-all';
    scale?: number;
  } = {}
): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(notebook.title);
  pdfDoc.setCreator('I_Note — iPad Notes & PDF Studio');

  const pagesToExport = options.pageIds
    ? notebook.pages.filter((p) => options.pageIds!.includes(p.id))
    : notebook.pages;

  for (const page of pagesToExport) {
    const rendered = await renderFullPageToCanvas(notebook, page, {
      scale: options.scale ?? 2,
      layerFilter: options.layerFilter,
      tapeMode: options.tapeMode ?? 'respect',
    });
    const pngDataUrl = rendered.toDataURL('image/png');
    const pngImage = await pdfDoc.embedPng(pngDataUrl);
    const swap = page.rotation === 90 || page.rotation === 270;
    const pdfPage = pdfDoc.addPage([swap ? page.height : page.width, swap ? page.width : page.height]);
    pdfPage.drawImage(pngImage, {
      x: 0,
      y: 0,
      width: pdfPage.getWidth(),
      height: pdfPage.getHeight(),
    });
  }

  const bytes = await pdfDoc.save();
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}
