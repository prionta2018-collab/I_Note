import type { CoverStyle, PageSizePreset, PaperTemplate, PaperTheme } from '../types';

export interface PaperThemeMeta {
  id: PaperTheme;
  label: string;
  bg: string;
  line: string;
  lineStrong: string;
  margin: string;
  text: string;
  defaultInk: string;
  isDark: boolean;
}

export const PAPER_THEMES: Record<PaperTheme, PaperThemeMeta> = {
  white: {
    id: 'white',
    label: 'Crisp White',
    bg: '#FFFFFF',
    line: '#DCE3EE',
    lineStrong: '#BCC8DA',
    margin: '#F1A6AD',
    text: '#1E2430',
    defaultInk: '#181B22',
    isDark: false,
  },
  cream: {
    id: 'cream',
    label: 'Warm Cream',
    bg: '#FAF5E8',
    line: '#E2D8C0',
    lineStrong: '#CBBDA0',
    margin: '#DF9B9B',
    text: '#2B261D',
    defaultInk: '#201B14',
    isDark: false,
  },
  sepia: {
    id: 'sepia',
    label: 'Soft Sepia',
    bg: '#F1E6D0',
    line: '#D6C4A4',
    lineStrong: '#BC9F76',
    margin: '#C98575',
    text: '#382B1B',
    defaultInk: '#2B2014',
    isDark: false,
  },
  slate: {
    id: 'slate',
    label: 'Chalk Slate',
    bg: '#232833',
    line: '#363E4E',
    lineStrong: '#4A556B',
    margin: '#7A4C58',
    text: '#E6EAF2',
    defaultInk: '#F4F6FA',
    isDark: true,
  },
  midnight: {
    id: 'midnight',
    label: 'Midnight Ink',
    bg: '#131722',
    line: '#242C40',
    lineStrong: '#34405B',
    margin: '#6D3E52',
    text: '#E5EBF7',
    defaultInk: '#F8FAFC',
    isDark: true,
  },
};

export const PAGE_SIZES: Record<PageSizePreset, { label: string; width: number; height: number; ratio: string }> = {
  ipad: { label: 'iPad (4:3)', width: 820, height: 1094, ratio: 'Portrait' },
  a4: { label: 'A4', width: 794, height: 1123, ratio: '210 × 297 mm' },
  letter: { label: 'US Letter', width: 816, height: 1056, ratio: '8.5 × 11 in' },
  square: { label: 'Square', width: 900, height: 900, ratio: '1:1' },
  wide: { label: 'Landscape', width: 1120, height: 794, ratio: 'Slide / Wide' },
};

export const COVER_STYLES: Record<CoverStyle, { label: string; bg: string; accent: string; spine: string; text: string }> = {
  indigo: {
    label: 'Royal Indigo',
    bg: 'linear-gradient(155deg, #3B64F5 0%, #203EA8 100%)',
    accent: '#93B1FF',
    spine: 'rgba(10,20,60,0.28)',
    text: '#FFFFFF',
  },
  forest: {
    label: 'Forest Pine',
    bg: 'linear-gradient(155deg, #21735A 0%, #124637 100%)',
    accent: '#86E2C4',
    spine: 'rgba(6,30,22,0.32)',
    text: '#FFFFFF',
  },
  terracotta: {
    label: 'Terracotta',
    bg: 'linear-gradient(155deg, #D96C4A 0%, #9A3B23 100%)',
    accent: '#FFD1BE',
    spine: 'rgba(60,18,10,0.28)',
    text: '#FFFFFF',
  },
  charcoal: {
    label: 'Graphite',
    bg: 'linear-gradient(155deg, #323742 0%, #161920 100%)',
    accent: '#94A3B8',
    spine: 'rgba(0,0,0,0.42)',
    text: '#F8FAFC',
  },
  sand: {
    label: 'Warm Linen',
    bg: 'linear-gradient(155deg, #EFE5D1 0%, #D9C8A9 100%)',
    accent: '#8B7149',
    spine: 'rgba(92,72,44,0.18)',
    text: '#2B2216',
  },
  plum: {
    label: 'Deep Plum',
    bg: 'linear-gradient(155deg, #7C3AED 0%, #4C1D95 100%)',
    accent: '#DDD6FE',
    spine: 'rgba(28,8,64,0.32)',
    text: '#FFFFFF',
  },
  ocean: {
    label: 'Deep Ocean',
    bg: 'linear-gradient(155deg, #0E8AA8 0%, #0B4B6B 100%)',
    accent: '#A5F3FC',
    spine: 'rgba(4,28,44,0.32)',
    text: '#FFFFFF',
  },
  rose: {
    label: 'Dusty Rose',
    bg: 'linear-gradient(155deg, #DB5D82 0%, #98284E 100%)',
    accent: '#FBCFE8',
    spine: 'rgba(60,12,30,0.28)',
    text: '#FFFFFF',
  },
};

export interface TemplateMeta {
  id: PaperTemplate;
  label: string;
  category: 'Essentials' | 'Study' | 'Planners' | 'Specialty';
  description: string;
}

export const PAPER_TEMPLATES: TemplateMeta[] = [
  { id: 'blank', label: 'Blank', category: 'Essentials', description: 'Clean open page for sketching & freeform notes' },
  { id: 'ruled-narrow', label: 'Narrow Ruled', category: 'Essentials', description: '22px compact line spacing for dense notes' },
  { id: 'ruled-college', label: 'College Ruled', category: 'Essentials', description: '30px classic lines with left margin rule' },
  { id: 'ruled-wide', label: 'Wide Ruled', category: 'Essentials', description: '40px relaxed spacing for big handwriting' },
  { id: 'dotted', label: 'Dot Grid', category: 'Essentials', description: 'Subtle 24px bullet-journal dot matrix' },
  { id: 'grid-5mm', label: 'Graph 5mm', category: 'Essentials', description: 'Fine 20px square engineering grid' },
  { id: 'grid-10mm', label: 'Graph 10mm', category: 'Essentials', description: '36px bold square grid for diagrams' },
  { id: 'cornell', label: 'Cornell Notes', category: 'Study', description: 'Title bar, cues column, notes & summary box' },
  { id: 'two-column', label: 'Two Column', category: 'Study', description: 'Split columns for comparisons & vocab' },
  { id: 'meeting-notes', label: 'Meeting Notes', category: 'Study', description: 'Date, attendees, agenda, notes & action items' },
  { id: 'daily-planner', label: 'Daily Planner', category: 'Planners', description: 'Top 3 goals, schedule 6–22h & tasks' },
  { id: 'weekly-planner', label: 'Weekly Spread', category: 'Planners', description: 'Mon–Sun blocks with priorities panel' },
  { id: 'monthly-calendar', label: 'Monthly Grid', category: 'Planners', description: '5×7 month calendar with notes strip' },
  { id: 'music-staff', label: 'Music Staff', category: 'Specialty', description: '5-line staves for notation & melody' },
  { id: 'isometric', label: 'Isometric Grid', category: 'Specialty', description: '30° triangular grid for 3D sketching' },
];

export function renderTemplateToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  template: PaperTemplate,
  paperTheme: PaperTheme,
  skipBackground = false
) {
  const theme = PAPER_THEMES[paperTheme] ?? PAPER_THEMES.white;

  ctx.save();
  if (!skipBackground) {
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, width, height);
  }

  ctx.strokeStyle = theme.line;
  ctx.fillStyle = theme.line;
  ctx.lineWidth = 1;

  const drawRuled = (step: number, topMargin: number, showLeftMargin: boolean) => {
    ctx.beginPath();
    for (let y = topMargin; y < height - 24; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();

    if (showLeftMargin) {
      ctx.beginPath();
      ctx.strokeStyle = theme.margin;
      ctx.lineWidth = 1.25;
      ctx.moveTo(76.5, 0);
      ctx.lineTo(76.5, height);
      ctx.stroke();
    }
  };

  switch (template) {
    case 'blank':
      break;

    case 'ruled-narrow':
      drawRuled(22, 68, true);
      break;

    case 'ruled-college':
      drawRuled(30, 82, true);
      break;

    case 'ruled-wide':
      drawRuled(40, 88, true);
      break;

    case 'grid-5mm': {
      const step = 20;
      ctx.beginPath();
      for (let x = step; x < width; x += step) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, height);
      }
      for (let y = step; y < height; y += step) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(width, y + 0.5);
      }
      ctx.stroke();
      // Major lines every 5 squares
      ctx.beginPath();
      ctx.strokeStyle = theme.lineStrong;
      for (let x = step * 5; x < width; x += step * 5) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, height);
      }
      for (let y = step * 5; y < height; y += step * 5) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(width, y + 0.5);
      }
      ctx.stroke();
      break;
    }

    case 'grid-10mm': {
      const step = 36;
      ctx.beginPath();
      ctx.strokeStyle = theme.lineStrong;
      for (let x = step; x < width; x += step) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, height);
      }
      for (let y = step; y < height; y += step) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(width, y + 0.5);
      }
      ctx.stroke();
      break;
    }

    case 'dotted': {
      const step = 24;
      ctx.fillStyle = theme.lineStrong;
      for (let y = step; y < height - 12; y += step) {
        for (let x = step; x < width - 12; x += step) {
          ctx.beginPath();
          ctx.arc(x, y, 1.35, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }

    case 'cornell': {
      const pad = 42;
      const headerBottom = 112;
      const summaryTop = height - 190;
      const cueX = Math.round(width * 0.28);

      // Subtle ruled lines inside notes region
      ctx.beginPath();
      for (let y = headerBottom + 32; y < summaryTop; y += 30) {
        ctx.moveTo(cueX, y + 0.5);
        ctx.lineTo(width - pad, y + 0.5);
      }
      for (let y = summaryTop + 44; y < height - pad; y += 28) {
        ctx.moveTo(pad, y + 0.5);
        ctx.lineTo(width - pad, y + 0.5);
      }
      ctx.stroke();

      // Structural borders
      ctx.strokeStyle = theme.lineStrong;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);

      ctx.beginPath();
      ctx.moveTo(pad, headerBottom);
      ctx.lineTo(width - pad, headerBottom);
      ctx.moveTo(pad, summaryTop);
      ctx.lineTo(width - pad, summaryTop);
      ctx.stroke();

      ctx.beginPath();
      ctx.strokeStyle = theme.margin;
      ctx.moveTo(cueX, headerBottom);
      ctx.lineTo(cueX, summaryTop);
      ctx.stroke();

      // Labels
      ctx.fillStyle = theme.text;
      ctx.globalAlpha = 0.45;
      ctx.font = '600 11px -apple-system, sans-serif';
      ctx.fillText('TOPIC / TITLE', pad + 14, pad + 22);
      ctx.fillText('DATE', width - pad - 150, pad + 22);
      ctx.fillText('CUES / QUESTIONS', pad + 14, headerBottom + 22);
      ctx.fillText('NOTES', cueX + 14, headerBottom + 22);
      ctx.fillText('SUMMARY', pad + 14, summaryTop + 22);
      ctx.globalAlpha = 1;
      break;
    }

    case 'two-column': {
      const mid = width / 2;
      drawRuled(30, 82, false);
      ctx.beginPath();
      ctx.strokeStyle = theme.lineStrong;
      ctx.lineWidth = 1.6;
      ctx.moveTo(mid, 48);
      ctx.lineTo(mid, height - 36);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(36, 62);
      ctx.lineTo(width - 36, 62);
      ctx.stroke();
      break;
    }

    case 'meeting-notes': {
      const pad = 42;
      ctx.fillStyle = theme.text;
      ctx.globalAlpha = 0.55;
      ctx.font = '700 15px -apple-system, sans-serif';
      ctx.fillText('MEETING NOTES', pad, pad + 16);

      ctx.strokeStyle = theme.lineStrong;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = 1;
      // Metadata boxes
      const metaY = pad + 30;
      ctx.strokeRect(pad, metaY, width - pad * 2, 74);
      ctx.beginPath();
      ctx.moveTo(pad, metaY + 37);
      ctx.lineTo(width - pad, metaY + 37);
      ctx.moveTo(width * 0.62, metaY);
      ctx.lineTo(width * 0.62, metaY + 37);
      ctx.stroke();

      ctx.fillStyle = theme.text;
      ctx.globalAlpha = 0.45;
      ctx.font = '600 10px -apple-system, sans-serif';
      ctx.fillText('TITLE / AGENDA', pad + 10, metaY + 14);
      ctx.fillText('DATE & TIME', width * 0.62 + 10, metaY + 14);
      ctx.fillText('ATTENDEES', pad + 10, metaY + 51);

      // Action items footer
      const actionTop = height - 210;
      ctx.globalAlpha = 1;
      ctx.strokeStyle = theme.lineStrong;
      ctx.strokeRect(pad, actionTop, width - pad * 2, 168);
      ctx.fillStyle = theme.text;
      ctx.globalAlpha = 0.5;
      ctx.font = '700 11px -apple-system, sans-serif';
      ctx.fillText('ACTION ITEMS', pad + 12, actionTop + 22);
      ctx.globalAlpha = 1;

      for (let i = 0; i < 4; i++) {
        const y = actionTop + 42 + i * 31;
        ctx.strokeStyle = theme.lineStrong;
        ctx.strokeRect(pad + 14, y, 14, 14);
        ctx.beginPath();
        ctx.strokeStyle = theme.line;
        ctx.moveTo(pad + 38, y + 14);
        ctx.lineTo(width - pad - 16, y + 14);
        ctx.stroke();
      }

      // Main notes lines
      ctx.strokeStyle = theme.line;
      ctx.beginPath();
      for (let y = metaY + 108; y < actionTop - 20; y += 29) {
        ctx.moveTo(pad, y + 0.5);
        ctx.lineTo(width - pad, y + 0.5);
      }
      ctx.stroke();
      break;
    }

    case 'daily-planner': {
      const pad = 42;
      const colSplit = Math.round(width * 0.46);
      ctx.fillStyle = theme.text;
      ctx.globalAlpha = 0.65;
      ctx.font = '700 20px -apple-system, sans-serif';
      ctx.fillText('DAILY PLAN', pad, pad + 20);
      ctx.font = '600 11px -apple-system, sans-serif';
      ctx.globalAlpha = 0.45;
      ctx.fillText('DATE: ____________________', width - pad - 180, pad + 18);

      // Schedule left
      const bodyTop = pad + 48;
      ctx.globalAlpha = 0.5;
      ctx.font = '700 11px -apple-system, sans-serif';
      ctx.fillText('SCHEDULE', pad, bodyTop);
      ctx.fillText('TOP 3 PRIORITIES', colSplit + 24, bodyTop);

      const hours = 15;
      const rowH = Math.min(48, (height - bodyTop - 60) / hours);
      ctx.globalAlpha = 1;
      for (let i = 0; i <= hours; i++) {
        const y = bodyTop + 16 + i * rowH;
        ctx.beginPath();
        ctx.strokeStyle = theme.line;
        ctx.moveTo(pad, y + 0.5);
        ctx.lineTo(colSplit, y + 0.5);
        ctx.stroke();
        if (i < hours) {
          ctx.fillStyle = theme.text;
          ctx.globalAlpha = 0.42;
          ctx.font = '500 10px -apple-system, sans-serif';
          const hr = 7 + i;
          ctx.fillText(`${String(hr).padStart(2, '0')}:00`, pad, y + 14);
          ctx.globalAlpha = 1;
        }
      }

      // Top 3 priorities right
      const rx = colSplit + 24;
      const rw = width - pad - rx;
      for (let i = 0; i < 3; i++) {
        const y = bodyTop + 16 + i * 44;
        ctx.strokeStyle = theme.lineStrong;
        ctx.strokeRect(rx, y, rw, 34);
        ctx.fillStyle = theme.text;
        ctx.globalAlpha = 0.38;
        ctx.font = '700 12px -apple-system, sans-serif';
        ctx.fillText(`${i + 1}`, rx + 10, y + 22);
        ctx.globalAlpha = 1;
      }

      // Tasks box
      const taskTop = bodyTop + 168;
      ctx.fillStyle = theme.text;
      ctx.globalAlpha = 0.5;
      ctx.font = '700 11px -apple-system, sans-serif';
      ctx.fillText('TASKS', rx, taskTop);
      ctx.globalAlpha = 1;
      for (let i = 0; i < 7; i++) {
        const y = taskTop + 18 + i * 32;
        ctx.strokeStyle = theme.lineStrong;
        ctx.strokeRect(rx, y, 14, 14);
        ctx.beginPath();
        ctx.strokeStyle = theme.line;
        ctx.moveTo(rx + 24, y + 14);
        ctx.lineTo(rx + rw, y + 14);
        ctx.stroke();
      }

      // Notes section
      const noteTop = taskTop + 266;
      if (noteTop < height - 90) {
        ctx.fillStyle = theme.text;
        ctx.globalAlpha = 0.5;
        ctx.font = '700 11px -apple-system, sans-serif';
        ctx.fillText('NOTES & REFLECTION', rx, noteTop);
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.strokeStyle = theme.line;
        for (let y = noteTop + 26; y < height - pad; y += 26) {
          ctx.moveTo(rx, y + 0.5);
          ctx.lineTo(rx + rw, y + 0.5);
        }
        ctx.stroke();
      }
      break;
    }

    case 'weekly-planner': {
      const pad = 38;
      const days = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY', 'WEEK NOTES'];
      const top = pad + 42;
      const cellW = (width - pad * 2 - 14) / 2;
      const cellH = (height - top - pad - 42) / 4;

      ctx.fillStyle = theme.text;
      ctx.globalAlpha = 0.65;
      ctx.font = '700 18px -apple-system, sans-serif';
      ctx.fillText('WEEKLY SPREAD', pad, pad + 18);
      ctx.globalAlpha = 1;

      days.forEach((day, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const x = pad + col * (cellW + 14);
        const y = top + row * (cellH + 14);
        ctx.strokeStyle = theme.lineStrong;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(x, y, cellW, cellH);

        ctx.fillStyle = theme.text;
        ctx.globalAlpha = 0.48;
        ctx.font = '700 10px -apple-system, sans-serif';
        ctx.fillText(day, x + 12, y + 18);
        ctx.globalAlpha = 1;

        ctx.beginPath();
        ctx.strokeStyle = theme.line;
        for (let ly = y + 40; ly < y + cellH - 12; ly += 24) {
          ctx.moveTo(x + 10, ly + 0.5);
          ctx.lineTo(x + cellW - 10, ly + 0.5);
        }
        ctx.stroke();
      });
      break;
    }

    case 'monthly-calendar': {
      const pad = 36;
      const top = pad + 56;
      const cols = 7;
      const rows = 5;
      const notesH = 140;
      const gridW = width - pad * 2;
      const gridH = height - top - pad - notesH - 20;
      const cw = gridW / cols;
      const ch = gridH / rows;
      const headers = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

      ctx.fillStyle = theme.text;
      ctx.globalAlpha = 0.65;
      ctx.font = '700 20px -apple-system, sans-serif';
      ctx.fillText('MONTH: ______________', pad, pad + 22);
      ctx.globalAlpha = 0.45;
      ctx.font = '700 10px -apple-system, sans-serif';
      headers.forEach((h, i) => {
        ctx.fillText(h, pad + i * cw + 8, top - 8);
      });
      ctx.globalAlpha = 1;

      ctx.strokeStyle = theme.lineStrong;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(pad, top, gridW, gridH);
      ctx.beginPath();
      for (let i = 1; i < cols; i++) {
        ctx.moveTo(pad + i * cw, top);
        ctx.lineTo(pad + i * cw, top + gridH);
      }
      for (let j = 1; j < rows; j++) {
        ctx.moveTo(pad, top + j * ch);
        ctx.lineTo(pad + gridW, top + j * ch);
      }
      ctx.stroke();

      const ny = top + gridH + 20;
      ctx.strokeRect(pad, ny, gridW, notesH);
      ctx.fillStyle = theme.text;
      ctx.globalAlpha = 0.48;
      ctx.font = '700 10px -apple-system, sans-serif';
      ctx.fillText('MONTHLY GOALS & NOTES', pad + 12, ny + 18);
      ctx.globalAlpha = 1;
      break;
    }

    case 'music-staff': {
      const padX = 48;
      const staffSpacing = 11;
      const groupGap = 52;
      let y = 78;
      ctx.strokeStyle = theme.lineStrong;
      ctx.lineWidth = 1;
      while (y + staffSpacing * 4 < height - 56) {
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const ly = y + i * staffSpacing + 0.5;
          ctx.moveTo(padX, ly);
          ctx.lineTo(width - padX, ly);
        }
        ctx.stroke();
        // Bar edges
        ctx.beginPath();
        ctx.moveTo(padX, y);
        ctx.lineTo(padX, y + staffSpacing * 4);
        ctx.moveTo(width - padX, y);
        ctx.lineTo(width - padX, y + staffSpacing * 4);
        ctx.stroke();
        y += staffSpacing * 4 + groupGap;
      }
      break;
    }

    case 'isometric': {
      const step = 30;
      const dx = step * Math.cos(Math.PI / 6);
      const dy = step * Math.sin(Math.PI / 6);
      ctx.strokeStyle = theme.line;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      // Vertical lines
      for (let x = 0; x <= width; x += dx) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      // +30 deg lines
      const span = height + width;
      for (let y = -span; y <= span; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y + (width / dx) * dy);
        ctx.moveTo(0, y);
        ctx.lineTo(width, y - (width / dx) * dy);
      }
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}
