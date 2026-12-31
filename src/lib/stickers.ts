export interface BuiltinSticker {
  id: string;
  name: string;
  category: 'Badges' | 'Notes' | 'Arrows' | 'Study' | 'Washi';
  width: number;
  height: number;
  svg: string;
}

export function stickerToDataUrl(svg: string): string {
  const encoded = encodeURIComponent(svg.trim());
  return `data:image/svg+xml;charset=utf-8,${encoded}`;
}

export const BUILTIN_STICKERS: BuiltinSticker[] = [
  {
    id: 'badge-key',
    name: 'Key Concept',
    category: 'Badges',
    width: 148,
    height: 44,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 148 44"><rect x="2" y="2" width="144" height="40" rx="20" fill="#2F5AF0"/><text x="74" y="27" text-anchor="middle" font-family="-apple-system,sans-serif" font-size="14" font-weight="700" fill="#FFF">KEY CONCEPT</text></svg>`,
  },
  {
    id: 'badge-exam',
    name: 'Exam Focus',
    category: 'Badges',
    width: 136,
    height: 44,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 136 44"><rect x="2" y="2" width="132" height="40" rx="10" fill="#E11D48"/><text x="68" y="27" text-anchor="middle" font-family="-apple-system,sans-serif" font-size="14" font-weight="700" fill="#FFF">★ EXAM TIP</text></svg>`,
  },
  {
    id: 'badge-done',
    name: 'Done',
    category: 'Badges',
    width: 112,
    height: 44,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 112 44"><rect x="2" y="2" width="108" height="40" rx="20" fill="#10B981"/><text x="56" y="27" text-anchor="middle" font-family="-apple-system,sans-serif" font-size="14" font-weight="700" fill="#FFF">✓ DONE</text></svg>`,
  },
  {
    id: 'badge-review',
    name: 'Review Later',
    category: 'Badges',
    width: 140,
    height: 44,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 44"><rect x="2" y="2" width="136" height="40" rx="10" fill="#F59E0B"/><text x="70" y="27" text-anchor="middle" font-family="-apple-system,sans-serif" font-size="14" font-weight="700" fill="#181B22">↻ REVIEW</text></svg>`,
  },
  {
    id: 'sticky-yellow',
    name: 'Yellow Sticky',
    category: 'Notes',
    width: 180,
    height: 160,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 160"><defs><filter id="s"><feDropShadow dx="0" dy="4" stdDeviation="4" flood-opacity="0.14"/></filter></defs><rect x="8" y="8" width="164" height="144" rx="4" fill="#FEF08A" filter="url(#s)"/><rect x="64" y="2" width="52" height="16" rx="2" fill="#FDE047" opacity="0.85"/></svg>`,
  },
  {
    id: 'sticky-blue',
    name: 'Sky Sticky',
    category: 'Notes',
    width: 180,
    height: 160,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 160"><rect x="8" y="8" width="164" height="144" rx="4" fill="#DBEAFE" stroke="#93C5FD" stroke-width="1.5"/><rect x="64" y="2" width="52" height="16" rx="2" fill="#60A5FA" opacity="0.55"/></svg>`,
  },
  {
    id: 'sticky-pink',
    name: 'Blush Sticky',
    category: 'Notes',
    width: 180,
    height: 160,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 160"><rect x="8" y="8" width="164" height="144" rx="4" fill="#FFE4E6" stroke="#FDA4AF" stroke-width="1.5"/><rect x="64" y="2" width="52" height="16" rx="2" fill="#FB7185" opacity="0.45"/></svg>`,
  },
  {
    id: 'arrow-curved-right',
    name: 'Curved Arrow',
    category: 'Arrows',
    width: 140,
    height: 80,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 80"><path d="M12 62 C38 18, 90 12, 122 36" stroke="#2F5AF0" stroke-width="5" stroke-linecap="round" fill="none"/><path d="M104 38 L124 37 L116 18" stroke="#2F5AF0" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
  },
  {
    id: 'arrow-highlight',
    name: 'Pointer Tag',
    category: 'Arrows',
    width: 120,
    height: 48,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 48"><path d="M8 10 H86 L112 24 L86 38 H8 Z" fill="#FDE68A" stroke="#D97706" stroke-width="2.5" stroke-linejoin="round"/></svg>`,
  },
  {
    id: 'study-checkbox',
    name: 'Checklist Box',
    category: 'Study',
    width: 180,
    height: 112,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 112"><rect x="4" y="4" width="172" height="104" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2"/><rect x="18" y="20" width="16" height="16" rx="4" fill="none" stroke="#2F5AF0" stroke-width="2"/><line x1="46" y1="28" x2="154" y2="28" stroke="#E2E8F0" stroke-width="2"/><rect x="18" y="48" width="16" height="16" rx="4" fill="none" stroke="#2F5AF0" stroke-width="2"/><line x1="46" y1="56" x2="154" y2="56" stroke="#E2E8F0" stroke-width="2"/><rect x="18" y="76" width="16" height="16" rx="4" fill="none" stroke="#2F5AF0" stroke-width="2"/><line x1="46" y1="84" x2="154" y2="84" stroke="#E2E8F0" stroke-width="2"/></svg>`,
  },
  {
    id: 'study-formula',
    name: 'Formula Frame',
    category: 'Study',
    width: 180,
    height: 80,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 80"><rect x="4" y="10" width="172" height="64" rx="10" fill="#EEF2FF" stroke="#4F46E5" stroke-width="2" stroke-dasharray="6 4"/><rect x="16" y="2" width="66" height="18" rx="9" fill="#4F46E5"/><text x="49" y="14" text-anchor="middle" font-family="-apple-system,sans-serif" font-size="9" font-weight="700" fill="#FFF">FORMULA</text></svg>`,
  },
  {
    id: 'study-flag',
    name: 'Priority Flag',
    category: 'Study',
    width: 64,
    height: 80,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 80"><path d="M14 8 H50 V68 L32 54 L14 68 Z" fill="#F43F5E" stroke="#BE123C" stroke-width="2" stroke-linejoin="round"/></svg>`,
  },
  {
    id: 'washi-sage',
    name: 'Sage Washi',
    category: 'Washi',
    width: 220,
    height: 36,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 36"><path d="M6 2 L214 2 L210 10 L216 18 L210 26 L214 34 L6 34 L10 26 L4 18 L10 10 Z" fill="#BBF7D0" fill-opacity="0.72"/></svg>`,
  },
  {
    id: 'washi-lavender',
    name: 'Lavender Washi',
    category: 'Washi',
    width: 220,
    height: 36,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 36"><defs><pattern id="dots" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="6" cy="6" r="2" fill="#8B5CF6" fill-opacity="0.45"/></pattern></defs><path d="M6 2 L214 2 L210 10 L216 18 L210 26 L214 34 L6 34 L10 26 L4 18 L10 10 Z" fill="#DDD6FE" fill-opacity="0.8"/><path d="M6 2 L214 2 L210 10 L216 18 L210 26 L214 34 L6 34 L10 26 L4 18 L10 10 Z" fill="url(#dots)"/></svg>`,
  },
  {
    id: 'washi-amber',
    name: 'Amber Strip',
    category: 'Washi',
    width: 220,
    height: 36,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 36"><path d="M6 2 L214 2 L210 10 L216 18 L210 26 L214 34 L6 34 L10 26 L4 18 L10 10 Z" fill="#FDE68A" fill-opacity="0.75"/></svg>`,
  },
];
