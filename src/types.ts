export type DocumentType = 'notebook' | 'pdf' | 'whiteboard';

export type PaperTemplate =
  | 'blank'
  | 'ruled-narrow'
  | 'ruled-college'
  | 'ruled-wide'
  | 'grid-5mm'
  | 'grid-10mm'
  | 'dotted'
  | 'cornell'
  | 'two-column'
  | 'daily-planner'
  | 'weekly-planner'
  | 'monthly-calendar'
  | 'meeting-notes'
  | 'music-staff'
  | 'isometric';

export type PaperTheme = 'white' | 'cream' | 'sepia' | 'slate' | 'midnight';

export type PageSizePreset = 'ipad' | 'a4' | 'letter' | 'square' | 'wide';

export type CoverStyle =
  | 'indigo'
  | 'forest'
  | 'terracotta'
  | 'charcoal'
  | 'sand'
  | 'plum'
  | 'ocean'
  | 'rose';

export type ToolType =
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'lasso'
  | 'shape'
  | 'tape'
  | 'text'
  | 'image'
  | 'sticker'
  | 'laser'
  | 'pan'
  | 'audio-jump';

export type PenKind = 'fountain' | 'ballpoint' | 'brush' | 'pencil';

export type EraserMode = 'pixel' | 'trim' | 'stroke';

export type ShapeKind =
  | 'line'
  | 'arrow'
  | 'double-arrow'
  | 'rect'
  | 'rounded-rect'
  | 'ellipse'
  | 'triangle'
  | 'diamond'
  | 'star';

export type TapeStyle = 'solid-blue' | 'solid-amber' | 'solid-rose' | 'solid-slate' | 'striped-indigo' | 'striped-mint';

export type LaserMode = 'trail' | 'dot';

export type PencilInputMode = 'auto' | 'pressure' | 'velocity';

export type ToolbarDock = 'top' | 'bottom' | 'left' | 'right';

export type InspectorTab = 'pages' | 'outline' | 'layers' | 'audio' | 'research' | 'ai';

export type LibraryFilter =
  | { kind: 'all' }
  | { kind: 'recent' }
  | { kind: 'favorites' }
  | { kind: 'folder'; folderId: string }
  | { kind: 'tag'; tag: string }
  | { kind: 'study' }
  | { kind: 'templates' }
  | { kind: 'trash' };

export interface StrokePoint {
  x: number;
  y: number;
  pressure: number;
  tiltX?: number;
  tiltY?: number;
  time: number;
}

export interface Stroke {
  id: string;
  layerId: string;
  kind: PenKind | 'highlighter';
  color: string;
  size: number;
  opacity: number;
  points: StrokePoint[];
  /** True when the stylus lacked pressure variance and velocity+tilt should drive taper */
  useVelocity: boolean;
  /** Optional smoothing factor 0..1 */
  smoothing: number;
  /** Optional linked audio recording ID and offset in milliseconds */
  audioRef?: {
    recordingId: string;
    offsetMs: number;
  };
  groupId?: string;
  createdAt: number;
}

export interface ShapeObject {
  id: string;
  layerId: string;
  kind: ShapeKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  fillColor: string | null;
  strokeWidth: number;
  dashed: boolean;
  opacity: number;
  /** Optional rotation angle in degrees around the shape's center */
  rotation?: number;
  groupId?: string;
  createdAt: number;
}

export interface TextObject {
  id: string;
  layerId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  fontFamily: 'sans' | 'serif' | 'hand' | 'mono';
  fontSize: number;
  color: string;
  backgroundColor: string | null;
  borderColor: string | null;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: 'left' | 'center' | 'right';
  groupId?: string;
  createdAt: number;
}

export interface ImageObject {
  id: string;
  layerId: string;
  /** Local blob key in IndexedDB (`asset:<id>`) or dataUrl for small inline SVG stickers */
  assetKey: string;
  dataUrl?: string;
  driveFileId?: string;
  isSticker?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  groupId?: string;
  createdAt: number;
}

export interface TapeObject {
  id: string;
  layerId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  style: TapeStyle;
  label?: string;
  /** Ephemeral or saved reveal state for active recall */
  revealed: boolean;
  groupId?: string;
  createdAt: number;
}

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  includeInExport: boolean;
}

export interface Bookmark {
  id: string;
  pageId: string;
  title: string;
  createdAt: number;
}

export interface AudioRecording {
  id: string;
  name: string;
  mimeType: string;
  durationMs: number;
  createdAt: number;
  pageId: string;
  driveFileId?: string;
}

export interface NotebookPage {
  id: string;
  /** 1-based page number inside attached PDF document if applicable */
  pdfPageNumber?: number;
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
  template: PaperTemplate;
  paperTheme: PaperTheme;
  starred?: boolean;
  title?: string;
  layers: Layer[];
  activeLayerId: string;
  strokes: Stroke[];
  shapes: ShapeObject[];
  texts: TextObject[];
  images: ImageObject[];
  tapes: TapeObject[];
}

export interface Folder {
  id: string;
  name: string;
  color: string;
  parentId: string | null;
  createdAt: number;
  updatedAt?: number;
}

export interface Notebook {
  id: string;
  title: string;
  type: DocumentType;
  folderId: string | null;
  tags: string[];
  favorite: boolean;
  trashed?: boolean;
  coverStyle: CoverStyle;
  defaultTemplate: PaperTemplate;
  defaultPaperTheme: PaperTheme;
  pageSize: PageSizePreset;
  pdfAssetKey?: string;
  pdfFileName?: string;
  pdfDriveFileId?: string;
  pages: NotebookPage[];
  bookmarks: Bookmark[];
  recordings: AudioRecording[];
  ocrText?: Record<string, string>;
  createdAt: number;
  updatedAt: number;
  /** Timestamp of the local notebook revision last successfully uploaded/pulled from Drive */
  syncedUpdatedAt?: number;
  driveFileId?: string;
  driveModifiedTime?: string;
}

export interface Flashcard {
  id: string;
  front: string;
  back: string;
  hint?: string;
  sourceNotebookId?: string;
  sourcePageId?: string;
  /** SM-2 spaced repetition state */
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
  dueAt: number;
  createdAt: number;
}

export interface StudySet {
  id: string;
  title: string;
  description: string;
  tags: string[];
  cards: Flashcard[];
  createdAt: number;
  updatedAt: number;
}

export interface CustomSticker {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  createdAt: number;
}

export interface ToolSettings {
  activeTool: ToolType;
  penKind: PenKind;
  penColor: string;
  penSize: number;
  penOpacity: number;
  penSmoothing: number;
  penColorPresets: string[];
  penSizePresets: number[];
  highlighterColor: string;
  highlighterSize: number;
  highlighterOpacity: number;
  highlighterStraightLine: boolean;
  highlighterColorPresets: string[];
  eraserMode: EraserMode;
  eraserSize: number;
  eraserHighlightOnly: boolean;
  eraserAutoRevert: boolean;
  eraserEraseShapes: boolean;
  eraserEraseTapes: boolean;
  previousDrawTool: ToolType;
  shapeKind: ShapeKind;
  shapeColor: string;
  shapeFillColor: string | null;
  shapeWidth: number;
  shapeDashed: boolean;
  tapeStyle: TapeStyle;
  tapeHeight: number;
  laserMode: LaserMode;
  laserColor: string;
  holdToSnap: boolean;
  pencilOnlyMode: boolean;
  pencilInputMode: PencilInputMode;
  textColor: string;
  textFontFamily: 'sans' | 'serif' | 'hand' | 'mono';
  textFontSize: number;
}

export interface AppSettings {
  theme: 'light' | 'dark' | 'system';
  toolbarDock: ToolbarDock;
  toolbarDockPinned?: boolean;
  autoSaveDrive: boolean;
  showZoomWindow: boolean;
  zoomWindowScale: number;
  zoomAutoAdvance: boolean;
  showRuler: boolean;
  showStatusPill: boolean;
  showGridView: boolean;
  geminiApiKey: string;
  geminiModel: string;
  firebaseConfigOverride?: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket?: string;
    messagingSenderId?: string;
    appId: string;
  };
  googleClientIdOverride?: string;
}

export type SyncStatus = 'local' | 'synced' | 'syncing' | 'offline' | 'pending' | 'error';

export interface CloudUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  provider: 'firebase' | 'gis';
}

export interface SyncConflict {
  notebookId: string;
  notebookTitle: string;
  localUpdatedAt: number;
  remoteModifiedTime: string;
  remoteNotebook: Notebook;
}

export interface PdfOutlineItem {
  title: string;
  pageNumber: number | null;
  children: PdfOutlineItem[];
}

export interface PdfLinkRect {
  /** Normalized 0..1 coordinates relative to PDF page box */
  x: number;
  y: number;
  width: number;
  height: number;
  destPageNumber?: number;
  url?: string;
}

export interface SelectionState {
  strokeIds: string[];
  shapeIds: string[];
  textIds: string[];
  imageIds: string[];
  tapeIds: string[];
  bounds: { x: number; y: number; width: number; height: number } | null;
}

export interface SelectionClipboard {
  strokes: Stroke[];
  shapes: ShapeObject[];
  texts: TextObject[];
  images: ImageObject[];
  tapes: TapeObject[];
  bounds: { x: number; y: number; width: number; height: number };
}

export interface ZoomBoxState {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RulerState {
  x: number;
  y: number;
  angleDeg: number;
  length: number;
}
