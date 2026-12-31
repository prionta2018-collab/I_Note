import { create } from 'zustand';
import type {
  AppSettings,
  AudioRecording,
  Bookmark,
  CloudUser,
  CoverStyle,
  CustomSticker,
  DocumentType,
  Folder,
  ImageObject,
  InspectorTab,
  Layer,
  LibraryFilter,
  Notebook,
  NotebookPage,
  PageSizePreset,
  PaperTemplate,
  PaperTheme,
  RulerState,
  SelectionClipboard,
  SelectionState,
  ShapeObject,
  Stroke,
  StudySet,
  SyncConflict,
  SyncStatus,
  TapeObject,
  TextObject,
  ToolSettings,
  ZoomBoxState,
} from '../types';
import { makeId } from '../lib/id';
import { PAGE_SIZES } from '../lib/templates';
import { storage } from '../lib/storage';
import { createSeedData } from '../lib/seedData';
import {
  clearAccessToken,
  getCachedAccessToken,
  listenToFirebaseAuth,
  resolveFirebaseConfig,
  signInWithFirebaseGoogle,
  signOutFirebase,
} from '../lib/firebase';
import {
  downloadNotebookFromDrive,
  ensureDriveFolders,
  fetchManifestFromDrive,
  getDriveFileMeta,
  listDriveNotebooks,
  signInWithStandaloneGoogleDrive,
  trashDriveFile,
  uploadManifestToDrive,
  uploadNotebookToDrive,
  type DriveManifest,
  type SyncTombstone,
} from '../lib/googleDrive';

const DEFAULT_TOOLS: ToolSettings = {
  activeTool: 'pen',
  penKind: 'fountain',
  penColor: '#181B22',
  penSize: 3.5,
  penOpacity: 1,
  penSmoothing: 0.45,
  penColorPresets: ['#181B22', '#2F5AF0', '#DC2626', '#059669', '#7C3AED'],
  penSizePresets: [2, 3.5, 6],
  highlighterColor: '#FDE047',
  highlighterSize: 18,
  highlighterOpacity: 0.42,
  highlighterStraightLine: false,
  highlighterColorPresets: ['#FDE047', '#86EFAC', '#93C5FD', '#FDA4AF', '#DDD6FE'],
  eraserMode: 'pixel',
  eraserSize: 22,
  eraserHighlightOnly: false,
  eraserAutoRevert: false,
  eraserEraseShapes: true,
  eraserEraseTapes: false,
  previousDrawTool: 'pen',
  shapeKind: 'rounded-rect',
  shapeColor: '#2F5AF0',
  shapeFillColor: null,
  shapeWidth: 2.5,
  shapeDashed: false,
  tapeStyle: 'striped-indigo',
  tapeHeight: 34,
  laserMode: 'trail',
  laserColor: '#EF4444',
  holdToSnap: true,
  pencilOnlyMode: true,
  pencilInputMode: 'auto',
  textColor: '#181B22',
  textFontFamily: 'sans',
  textFontSize: 18,
};

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  toolbarDock: 'top',
  autoSaveDrive: true,
  showZoomWindow: false,
  zoomWindowScale: 2.4,
  zoomAutoAdvance: true,
  showRuler: false,
  showStatusPill: true,
  showGridView: true,
  geminiApiKey: '',
  geminiModel: 'gemini-helium',
};

const EMPTY_SELECTION: SelectionState = {
  strokeIds: [],
  shapeIds: [],
  textIds: [],
  imageIds: [],
  tapeIds: [],
  bounds: null,
};

interface ToastMessage {
  id: string;
  text: string;
  kind: 'info' | 'success' | 'error';
}

interface HistoryStacks {
  past: NotebookPage[][];
  future: NotebookPage[][];
}

const historyMap = new Map<string, HistoryStacks>();
const MAX_HISTORY = 45;
const driveSyncTimers = new Map<string, ReturnType<typeof setTimeout>>();
const inFlightDriveUploads = new Map<string, Promise<void>>();
const skipConflictIds = new Set<string>();
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const dirtyNotebookIds = new Set<string>();
let manifestDirty = false;
let deletedFoldersCache: SyncTombstone[] = [];
let deletedStudySetsCache: SyncTombstone[] = [];
let globalListenersBound = false;

function upsertTombstone(list: SyncTombstone[], id: string, deletedAt: number): SyncTombstone[] {
  const prev = list.find((t) => t.id === id);
  if (prev && prev.deletedAt >= deletedAt) return list;
  return [...list.filter((t) => t.id !== id), { id, deletedAt }];
}

function mergeTombstones(a: SyncTombstone[], b: SyncTombstone[]): SyncTombstone[] {
  const map = new Map<string, number>();
  for (const t of [...a, ...b]) {
    const cur = map.get(t.id) ?? 0;
    if (t.deletedAt > cur) map.set(t.id, t.deletedAt);
  }
  return Array.from(map.entries()).map(([id, deletedAt]) => ({ id, deletedAt }));
}

function notebookNeedsSync(nb: Notebook): boolean {
  if (dirtyNotebookIds.has(nb.id)) return true;
  if (!nb.driveFileId || !nb.driveModifiedTime) return true;
  return (nb.syncedUpdatedAt ?? 0) < nb.updatedAt;
}

/** Merge ONLY Drive IDs/metadata from an upload result onto the latest live notebook snapshot (never clobbers edits made during upload!). */
function overlayDriveIds(
  cur: Notebook,
  snapshotUpdatedAt: number,
  result: {
    driveFileId: string;
    modifiedTime: string;
    pdfDriveFileId?: string;
    recordings: Notebook['recordings'];
    pages: Notebook['pages'];
  }
): Notebook {
  const recIds = new Map(result.recordings.map((r) => [r.id, r.driveFileId]));
  const imgIds = new Map(
    result.pages.flatMap((p) => p.images).map((im) => [im.id, im.driveFileId])
  );
  return {
    ...cur,
    driveFileId: result.driveFileId,
    driveModifiedTime: result.modifiedTime,
    pdfDriveFileId: result.pdfDriveFileId ?? cur.pdfDriveFileId,
    syncedUpdatedAt: Math.max(cur.syncedUpdatedAt ?? 0, snapshotUpdatedAt),
    recordings: cur.recordings.map((r) => ({
      ...r,
      driveFileId: recIds.get(r.id) ?? r.driveFileId,
    })),
    pages: cur.pages.map((p) => ({
      ...p,
      images: p.images.map((im) => ({
        ...im,
        driveFileId: imgIds.get(im.id) ?? im.driveFileId,
      })),
    })),
  };
}

/** Deep-clone a notebook with fresh IDs, fresh PDF/audio/image blobs, remapped audio stroke refs, and stripped Drive IDs. */
async function cloneNotebookWithFreshAssets(src: Notebook, titleOverride?: string): Promise<Notebook> {
  const now = Date.now();
  const copy: Notebook = {
    ...structuredClone(src),
    id: makeId('nb'),
    title: titleOverride ?? `${src.title} Copy`,
    driveFileId: undefined,
    driveModifiedTime: undefined,
    pdfDriveFileId: undefined,
    syncedUpdatedAt: undefined,
    createdAt: now,
    updatedAt: now,
  };

  if (src.pdfAssetKey) {
    const pdfBlob = await storage.getBlob(src.pdfAssetKey);
    if (pdfBlob) {
      const newPdfKey = `pdf:${makeId('file')}`;
      await storage.saveBlob(newPdfKey, pdfBlob, 'application/pdf');
      copy.pdfAssetKey = newPdfKey;
    } else {
      copy.pdfAssetKey = undefined;
    }
  }

  const audioIdMap = new Map<string, string>();
  const nextRecordings: AudioRecording[] = [];
  for (const r of copy.recordings) {
    const newRecId = makeId('aud');
    audioIdMap.set(r.id, newRecId);
    const oldBlob = await storage.getBlob(`audio:${r.id}`);
    if (oldBlob) await storage.saveBlob(`audio:${newRecId}`, oldBlob, r.mimeType);
    nextRecordings.push({ ...r, id: newRecId, driveFileId: undefined });
  }
  copy.recordings = nextRecordings;

  for (const pg of copy.pages) {
    for (const s of pg.strokes) {
      if (s.audioRef) {
        const mapped = audioIdMap.get(s.audioRef.recordingId);
        if (mapped) s.audioRef = { ...s.audioRef, recordingId: mapped };
        else delete s.audioRef;
      }
    }
    for (const im of pg.images) {
      im.driveFileId = undefined;
      if (!im.dataUrl && im.assetKey.startsWith('img:')) {
        const imgBlob = await storage.getBlob(im.assetKey);
        if (imgBlob) {
          const newImgKey = `img:${makeId('pic')}`;
          await storage.saveBlob(newImgKey, imgBlob, imgBlob.type);
          im.assetKey = newImgKey;
        }
      }
    }
  }
  return copy;
}

function scheduleNotebookSave(nb: Notebook, immediate = false) {
  dirtyNotebookIds.add(nb.id);
  const prev = saveTimers.get(nb.id);
  if (prev) clearTimeout(prev);
  if (immediate) {
    saveTimers.delete(nb.id);
    void storage.saveNotebook(nb);
    return;
  }
  const timer = setTimeout(() => {
    saveTimers.delete(nb.id);
    void storage.saveNotebook(nb);
  }, 450);
  saveTimers.set(nb.id, timer);
}

function flushPendingSaves(notebooks: Notebook[]) {
  if (saveTimers.size === 0) return;
  for (const [nbId, timer] of saveTimers.entries()) {
    clearTimeout(timer);
    saveTimers.delete(nbId);
    const nb = notebooks.find((n) => n.id === nbId);
    if (nb) void storage.saveNotebook(nb);
  }
}

function pushHistory(nb: Notebook) {
  const stack = historyMap.get(nb.id) ?? { past: [], future: [] };
  // Pages are updated immutably by mutateActivePage/page mutators, so storing nb.pages by ref avoids expensive deep copies on large PDFs.
  stack.past.push(nb.pages);
  if (stack.past.length > MAX_HISTORY) stack.past.shift();
  stack.future = [];
  historyMap.set(nb.id, stack);
}

export function createBlankPage(
  size: PageSizePreset,
  template: PaperTemplate,
  paperTheme: PaperTheme,
  overrides?: Partial<NotebookPage>
): NotebookPage {
  const dim = PAGE_SIZES[size] ?? PAGE_SIZES.ipad;
  const layerId = makeId('lyr');
  return {
    id: makeId('pg'),
    width: overrides?.width ?? dim.width,
    height: overrides?.height ?? dim.height,
    rotation: 0,
    template,
    paperTheme,
    layers: [{ id: layerId, name: 'Notes', visible: true, locked: false, opacity: 1, includeInExport: true }],
    activeLayerId: layerId,
    strokes: [],
    shapes: [],
    texts: [],
    images: [],
    tapes: [],
    ...overrides,
  };
}

interface AppState {
  hydrated: boolean;
  view: 'library' | 'editor';
  libraryFilter: LibraryFilter;
  searchQuery: string;
  notebooks: Notebook[];
  folders: Folder[];
  studySets: StudySet[];
  customStickers: CustomSticker[];
  openTabIds: string[];
  activeNotebookId: string | null;
  activePageId: string | null;
  editorZoom: number;
  inspectorOpen: boolean;
  inspectorTab: InspectorTab;
  presentationMode: boolean;
  tools: ToolSettings;
  settings: AppSettings;
  selection: SelectionState;
  selectionClipboard: SelectionClipboard | null;
  zoomBox: ZoomBoxState;
  ruler: RulerState;
  recording: {
    active: boolean;
    paused: boolean;
    recordingId: string | null;
    startedAt: number;
    elapsedMs: number;
  };
  audioSeekRequest: { recordingId: string; offsetMs: number; nonce: number } | null;
  cloudUser: CloudUser | null;
  driveAccessToken: string | null;
  syncStatus: SyncStatus;
  syncMessage: string;
  lastSyncedAt: number | null;
  syncConflict: SyncConflict | null;
  syncConflicts: SyncConflict[];
  historyVersion: number;
  toasts: ToastMessage[];
  activeModal: null | 'new-notebook' | 'settings' | 'export' | 'stickers';

  // Init
  hydrate: () => Promise<void>;
  toast: (text: string, kind?: ToastMessage['kind']) => void;
  dismissToast: (id: string) => void;
  setModal: (m: AppState['activeModal']) => void;

  // Navigation
  setView: (v: 'library' | 'editor') => void;
  setLibraryFilter: (f: LibraryFilter) => void;
  setSearchQuery: (q: string) => void;
  openNotebook: (id: string, pageId?: string) => void;
  closeTab: (id: string) => void;
  setActivePage: (pageId: string) => void;
  setEditorZoom: (z: number) => void;
  setInspectorOpen: (open: boolean) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  setPresentationMode: (on: boolean) => void;

  // Settings & tools
  updateTools: (patch: Partial<ToolSettings>) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  setZoomBox: (patch: Partial<ZoomBoxState>) => void;
  setRuler: (patch: Partial<RulerState>) => void;
  setSelection: (s: SelectionState) => void;
  clearSelection: () => void;

  // Folders & Notebooks
  createFolder: (name: string, color: string, parentId?: string | null) => Promise<void>;
  deleteFolder: (id: string) => Promise<void>;
  createNotebook: (opts: {
    title: string;
    type: DocumentType;
    folderId: string | null;
    tags: string[];
    coverStyle: CoverStyle;
    template: PaperTemplate;
    paperTheme: PaperTheme;
    pageSize: PageSizePreset;
  }) => Promise<Notebook>;
  importPdfNotebook: (file: File, folderId?: string | null) => Promise<Notebook | null>;
  importBackupJson: (file: File) => Promise<void>;
  updateNotebookMeta: (id: string, patch: Partial<Notebook>) => Promise<void>;
  duplicateNotebook: (id: string) => Promise<void>;
  trashNotebook: (id: string) => Promise<void>;
  restoreNotebook: (id: string) => Promise<void>;
  permanentlyDeleteNotebook: (id: string) => Promise<void>;

  // Pages & Bookmarks
  addPage: (afterPageId?: string, template?: PaperTemplate, paperTheme?: PaperTheme) => void;
  duplicatePage: (pageId: string) => void;
  deletePage: (pageId: string) => void;
  movePage: (pageId: string, dir: -1 | 1) => void;
  rotatePage: (pageId: string) => void;
  updatePageStyle: (pageId: string, template: PaperTemplate, paperTheme: PaperTheme) => void;
  togglePageStar: (pageId: string) => void;
  addBookmark: (pageId: string, title: string) => void;
  removeBookmark: (bookmarkId: string) => void;

  // Layers
  addLayer: (name?: string) => void;
  setActiveLayer: (layerId: string) => void;
  updateLayer: (layerId: string, patch: Partial<Layer>) => void;
  deleteLayer: (layerId: string) => void;
  duplicateLayer: (layerId: string) => void;
  moveLayer: (layerId: string, dir: -1 | 1) => void;
  mergeLayerDown: (layerId: string) => void;
  clearActiveLayer: () => void;

  // Canvas Mutations (with Undo/Redo history)
  mutateActivePage: (fn: (page: NotebookPage) => void, recordHistory?: boolean) => void;
  pushActiveHistorySnapshot: () => void;
  addStroke: (stroke: Stroke) => void;
  addShape: (shape: ShapeObject) => void;
  addText: (text: TextObject) => void;
  updateText: (id: string, patch: Partial<TextObject>) => void;
  deleteText: (id: string) => void;
  addImage: (img: ImageObject) => void;
  updateImage: (id: string, patch: Partial<ImageObject>) => void;
  addTape: (tape: TapeObject) => void;
  toggleTapeReveal: (id: string) => void;
  setAllTapesRevealed: (revealed: boolean) => void;
  deleteSelection: () => void;
  copySelection: () => void;
  cutSelection: () => void;
  pasteClipboardAt: (centerX: number, centerY: number) => Promise<void>;
  clearSelectionClipboard: () => void;
  moveSelectionToPage: (targetPageId: string) => void;
  recolorSelection: (color: string) => void;
  updateSelectionStyle: (patch: { color?: string; size?: number; opacity?: number; dashed?: boolean }, recordHistory?: boolean) => void;
  duplicateSelection: () => void;
  groupSelection: () => void;
  bringSelectionToFront: () => void;
  sendSelectionToBack: () => void;
  selectAllOnActiveLayer: () => void;
  moveSelectionToLayer: (layerId: string) => void;
  moveSelectionBy: (dx: number, dy: number) => void;
  rotateSelectionBy: (deltaDeg: number) => void;
  scaleSelection: (scaleX: number, scaleY: number, anchorX?: number, anchorY?: number) => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;

  // Audio Sync
  setRecordingState: (patch: Partial<AppState['recording']>) => void;
  addRecordingRecord: (rec: AudioRecording) => void;
  deleteRecordingRecord: (recId: string) => Promise<void>;
  renameRecordingRecord: (recId: string, name: string) => void;
  requestAudioSeek: (recordingId: string, offsetMs: number) => void;

  // Study Sets & Stickers
  saveStudySet: (set: StudySet) => Promise<void>;
  deleteStudySet: (id: string) => Promise<void>;
  addCustomSticker: (sticker: CustomSticker) => Promise<void>;
  deleteCustomSticker: (id: string) => Promise<void>;

  // Google Drive & Firebase Cloud
  connectFirebaseGoogle: () => Promise<void>;
  connectStandaloneDrive: () => Promise<void>;
  disconnectCloud: () => Promise<void>;
  syncAllWithDrive: (pullRemote?: boolean) => Promise<void>;
  scheduleDriveSync: (notebookId: string) => void;
  resolveConflict: (choice: 'local' | 'remote' | 'both') => Promise<void>;
}

let unsubAuth: (() => void) | null = null;

export const useAppStore = create<AppState>((set, get) => ({
  hydrated: false,
  view: 'library',
  libraryFilter: { kind: 'all' },
  searchQuery: '',
  notebooks: [],
  folders: [],
  studySets: [],
  customStickers: [],
  openTabIds: [],
  activeNotebookId: null,
  activePageId: null,
  editorZoom: 1,
  inspectorOpen: false,
  inspectorTab: 'pages',
  presentationMode: false,
  tools: DEFAULT_TOOLS,
  settings: DEFAULT_SETTINGS,
  selection: EMPTY_SELECTION,
  selectionClipboard: null,
  zoomBox: { x: 80, y: 180, width: 320, height: 112 },
  ruler: { x: 410, y: 420, angleDeg: 0, length: 480 },
  recording: { active: false, paused: false, recordingId: null, startedAt: 0, elapsedMs: 0 },
  audioSeekRequest: null,
  cloudUser: null,
  driveAccessToken: null,
  syncStatus: 'local',
  syncMessage: 'Stored locally in browser',
  lastSyncedAt: null,
  syncConflict: null,
  syncConflicts: [],
  historyVersion: 0,
  toasts: [],
  activeModal: null,

  hydrate: async () => {
    try {
      const data = await storage.loadAll();
      const localTombstones = await storage.getSyncTombstones();
      deletedFoldersCache = localTombstones.deletedFolders;
      deletedStudySetsCache = localTombstones.deletedStudySets;
      let { notebooks, folders, studySets } = data;
      if (!data.seeded && notebooks.length === 0) {
        const seed = createSeedData();
        notebooks = seed.notebooks;
        folders = seed.folders;
        studySets = seed.studySets;
        await Promise.all([
          ...folders.map((f) => storage.saveFolder(f)),
          ...notebooks.map((n) => storage.saveNotebook(n)),
          ...studySets.map((s) => storage.saveStudySet(s)),
          storage.markSeeded(),
        ]);
      }

      const mergedSettings: AppSettings = { ...DEFAULT_SETTINGS, ...(data.settings ?? {}) };
      const cachedToken = getCachedAccessToken();

      set({
        hydrated: true,
        notebooks: notebooks.sort((a, b) => b.updatedAt - a.updatedAt),
        folders,
        studySets,
        customStickers: data.stickers,
        settings: mergedSettings,
        driveAccessToken: cachedToken,
        syncStatus: navigator.onLine ? (cachedToken ? 'pending' : 'local') : 'offline',
      });

      // Attach Firebase auth listener if config exists
      if (resolveFirebaseConfig(mergedSettings.firebaseConfigOverride)) {
        unsubAuth?.();
        unsubAuth = listenToFirebaseAuth(mergedSettings.firebaseConfigOverride, (user) => {
          set({ cloudUser: user });
          if (user && getCachedAccessToken()) {
            set({ driveAccessToken: getCachedAccessToken(), syncStatus: 'synced' });
          }
        });
      }

      if (!globalListenersBound) {
        globalListenersBound = true;
        window.addEventListener('online', () => {
          if (get().driveAccessToken) {
            set({ syncStatus: 'pending', syncMessage: 'Back online — ready to sync' });
            void get().syncAllWithDrive(false);
          }
        });
        window.addEventListener('offline', () => {
          set({ syncStatus: 'offline', syncMessage: 'Offline — saving locally' });
        });
        const flush = () => flushPendingSaves(get().notebooks);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') flush();
        });
        window.addEventListener('pagehide', flush);
      }
    } catch (err) {
      console.error('Hydration failed', err);
      set({ hydrated: true });
    }
  },

  toast: (text, kind = 'info') => {
    const id = makeId('tst');
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, kind }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3400);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  setModal: (m) => set({ activeModal: m }),

  setView: (v) => set({ view: v }),
  setLibraryFilter: (f) => set({ libraryFilter: f, view: 'library' }),
  setSearchQuery: (q) => set({ searchQuery: q }),

  openNotebook: (id, pageId) => {
    const nb = get().notebooks.find((n) => n.id === id);
    if (!nb) return;
    const targetPage =
      (pageId && nb.pages.find((p) => p.id === pageId)?.id) ||
      nb.pages[0]?.id ||
      null;
    set((s) => ({
      view: 'editor',
      activeNotebookId: id,
      activePageId: targetPage,
      openTabIds: s.openTabIds.includes(id) ? s.openTabIds : [...s.openTabIds, id],
      selection: EMPTY_SELECTION,
      editorZoom: nb.type === 'whiteboard' ? 0.9 : 1,
    }));
  },

  closeTab: (id) => {
    set((s) => {
      const nextTabs = s.openTabIds.filter((t) => t !== id);
      if (s.activeNotebookId !== id) {
        return { openTabIds: nextTabs };
      }
      const nextActive = nextTabs[nextTabs.length - 1] ?? null;
      const nextNb = nextActive ? s.notebooks.find((n) => n.id === nextActive) : null;
      return {
        openTabIds: nextTabs,
        activeNotebookId: nextActive,
        activePageId: nextNb?.pages[0]?.id ?? null,
        view: s.view === 'library' ? 'library' : nextActive ? 'editor' : 'library',
        selection: EMPTY_SELECTION,
      };
    });
  },

  setActivePage: (pageId) => set({ activePageId: pageId, selection: EMPTY_SELECTION }),
  setEditorZoom: (z) => set({ editorZoom: Math.max(0.35, Math.min(6, Number(z.toFixed(2)))) }),
  setInspectorOpen: (open) => set({ inspectorOpen: open }),
  setInspectorTab: (tab) => set({ inspectorTab: tab, inspectorOpen: true }),
  setPresentationMode: (on) => set({ presentationMode: on }),

  updateTools: (patch) =>
    set((s) => {
      const nextActive = patch.activeTool;
      let previousDrawTool = s.tools.previousDrawTool;
      if (
        nextActive === 'eraser' &&
        s.tools.activeTool !== 'eraser' &&
        (s.tools.activeTool === 'pen' || s.tools.activeTool === 'highlighter' || s.tools.activeTool === 'shape' || s.tools.activeTool === 'tape')
      ) {
        previousDrawTool = s.tools.activeTool;
      }
      return { tools: { ...s.tools, ...patch, previousDrawTool } };
    }),

  updateSettings: (patch) => {
    const next = { ...get().settings, ...patch };
    set({ settings: next });
    void storage.saveSettings(next);
  },

  setZoomBox: (patch) => set((s) => ({ zoomBox: { ...s.zoomBox, ...patch } })),
  setRuler: (patch) => set((s) => ({ ruler: { ...s.ruler, ...patch } })),
  setSelection: (selection) => set({ selection }),
  clearSelection: () => set({ selection: EMPTY_SELECTION }),

  createFolder: async (name, color, parentId = null) => {
    const now = Date.now();
    const folder: Folder = { id: makeId('fld'), name: name.trim(), color, parentId, createdAt: now, updatedAt: now };
    deletedFoldersCache = deletedFoldersCache.filter((t) => t.id !== folder.id);
    manifestDirty = true;
    set((s) => ({ folders: [...s.folders, folder] }));
    await storage.saveFolder(folder);
    await storage.setSyncTombstones({ deletedFolders: deletedFoldersCache, deletedStudySets: deletedStudySetsCache });
    get().toast(`Created folder "${folder.name}"`, 'success');
  },

  deleteFolder: async (id) => {
    const now = Date.now();
    const allFolders = get().folders;
    const toRemove = new Set<string>([id]);
    let added = true;
    while (added) {
      added = false;
      for (const f of allFolders) {
        if (f.parentId && toRemove.has(f.parentId) && !toRemove.has(f.id)) {
          toRemove.add(f.id);
          added = true;
        }
      }
    }
    for (const fid of toRemove) {
      deletedFoldersCache = upsertTombstone(deletedFoldersCache, fid, now);
    }
    manifestDirty = true;
    const notebooksToUpdate = get()
      .notebooks.filter((n) => n.folderId && toRemove.has(n.folderId))
      .map((n) => ({ ...n, folderId: null, updatedAt: now }));
    const updatedMap = new Map(notebooksToUpdate.map((n) => [n.id, n]));
    const updated = get().notebooks.map((n) => updatedMap.get(n.id) ?? n);
    notebooksToUpdate.forEach((n) => dirtyNotebookIds.add(n.id));
    set((s) => ({
      folders: s.folders.filter((f) => !toRemove.has(f.id)),
      notebooks: updated,
      libraryFilter: s.libraryFilter.kind === 'folder' && toRemove.has(s.libraryFilter.folderId) ? { kind: 'all' } : s.libraryFilter,
    }));
    await Promise.all([
      ...Array.from(toRemove).map((fid) => storage.deleteFolder(fid)),
      ...notebooksToUpdate.map((n) => storage.saveNotebook(n)),
      storage.setSyncTombstones({ deletedFolders: deletedFoldersCache, deletedStudySets: deletedStudySetsCache }),
    ]);
  },

  createNotebook: async (opts) => {
    const now = Date.now();
    const firstPage =
      opts.type === 'whiteboard'
        ? createBlankPage(opts.pageSize, opts.template, opts.paperTheme, { width: 2400, height: 1800 })
        : createBlankPage(opts.pageSize, opts.template, opts.paperTheme);

    const nb: Notebook = {
      id: makeId('nb'),
      title: opts.title.trim() || 'Untitled Note',
      type: opts.type,
      folderId: opts.folderId,
      tags: opts.tags,
      favorite: false,
      coverStyle: opts.coverStyle,
      defaultTemplate: opts.template,
      defaultPaperTheme: opts.paperTheme,
      pageSize: opts.pageSize,
      pages: [firstPage],
      bookmarks: [],
      recordings: [],
      createdAt: now,
      updatedAt: now,
    };

    set((s) => ({
      notebooks: [nb, ...s.notebooks],
      activeModal: null,
    }));
    await storage.saveNotebook(nb);
    get().openNotebook(nb.id, firstPage.id);
    get().scheduleDriveSync(nb.id);
    return nb;
  },

  importPdfNotebook: async (file, folderId = null) => {
    try {
      get().toast(`Importing ${file.name}…`, 'info');
      const { loadPdfDocument, extractPdfOutline } = await import('../lib/pdfService');
      const assetKey = `pdf:${makeId('file')}`;
      const buf = await file.arrayBuffer();
      const doc = await loadPdfDocument(assetKey, buf);
      await storage.saveBlob(assetKey, new Blob([buf], { type: 'application/pdf' }), 'application/pdf');

      const pages: NotebookPage[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const pdfPage = await doc.getPage(i);
        const vp = pdfPage.getViewport({ scale: 1 });
        // Normalize page width around ~820px so ink stroke sizes feel identical across PDFs & notebooks
        const scale = 820 / Math.max(vp.width, 1);
        const w = Math.round(vp.width * scale);
        const h = Math.round(vp.height * scale);
        pages.push(
          createBlankPage('ipad', 'blank', 'white', {
            width: w,
            height: h,
            pdfPageNumber: i,
          })
        );
      }

      const outline = await extractPdfOutline(doc);
      const now = Date.now();
      const nb: Notebook = {
        id: makeId('nb'),
        title: file.name.replace(/\.pdf$/i, ''),
        type: 'pdf',
        folderId,
        tags: ['pdf'],
        favorite: false,
        coverStyle: 'charcoal',
        defaultTemplate: 'blank',
        defaultPaperTheme: 'white',
        pageSize: 'ipad',
        pdfAssetKey: assetKey,
        pdfFileName: file.name,
        pages,
        bookmarks: outline.slice(0, 20).map((o) => ({
          id: makeId('bm'),
          pageId: pages[(o.pageNumber ?? 1) - 1]?.id ?? pages[0].id,
          title: o.title,
          createdAt: now,
        })),
        recordings: [],
        createdAt: now,
        updatedAt: now,
      };

      set((s) => ({ notebooks: [nb, ...s.notebooks] }));
      await storage.saveNotebook(nb);
      get().openNotebook(nb.id, pages[0].id);
      get().scheduleDriveSync(nb.id);
      get().toast(`Imported PDF (${doc.numPages} pages)`, 'success');
      return nb;
    } catch (err) {
      console.error(err);
      get().toast(`Could not import PDF: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
      return null;
    }
  },

  importBackupJson: async (file) => {
    try {
      if (file.name.toLowerCase().endsWith('.zip') || file.type === 'application/zip') {
        const { importWorkspaceFromZip } = await import('../lib/backupZip');
        await importWorkspaceFromZip(file);
        await get().hydrate();
        get().toast('Portable ZIP backup restored successfully', 'success');
        return;
      }
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (parsed?.pages && parsed?.title) {
        // Single .inote.json notebook import — strip Drive IDs & clone keys so it can never overwrite an existing Drive note!
        const collides = get().notebooks.some((n) => n.id === parsed.id);
        const nb: Notebook = collides
          ? await cloneNotebookWithFreshAssets(parsed as Notebook, parsed.title)
          : {
              ...(parsed as Notebook),
              driveFileId: undefined,
              driveModifiedTime: undefined,
              pdfDriveFileId: undefined,
              syncedUpdatedAt: undefined,
              recordings: ((parsed as Notebook).recordings ?? []).map((r) => ({ ...r, driveFileId: undefined })),
              pages: ((parsed as Notebook).pages ?? []).map((pg) => ({
                ...pg,
                images: (pg.images ?? []).map((im) => ({ ...im, driveFileId: undefined })),
              })),
              updatedAt: Date.now(),
            };
        dirtyNotebookIds.add(nb.id);
        set((s) => ({ notebooks: [nb, ...s.notebooks] }));
        await storage.saveNotebook(nb);
        get().openNotebook(nb.id);
        get().toast(`Imported "${nb.title}"`, 'success');
      } else if (Array.isArray(parsed?.notebooks)) {
        // Full workspace backup import — strip Drive IDs so restored notes upload safely without clobbering newer Drive copies
        for (const rawNb of parsed.notebooks as Notebook[]) {
          const safeNb: Notebook = {
            ...rawNb,
            driveFileId: undefined,
            driveModifiedTime: undefined,
            pdfDriveFileId: undefined,
            syncedUpdatedAt: undefined,
          };
          dirtyNotebookIds.add(safeNb.id);
          await storage.saveNotebook(safeNb);
        }
        if (Array.isArray(parsed.folders)) {
          for (const f of parsed.folders as Folder[]) await storage.saveFolder(f);
        }
        if (Array.isArray(parsed.studySets)) {
          for (const ss of parsed.studySets as StudySet[]) await storage.saveStudySet(ss);
        }
        manifestDirty = true;
        await get().hydrate();
        get().toast('Backup restored successfully', 'success');
      } else {
        throw new Error('Unrecognized I_Note backup format.');
      }
    } catch (err) {
      get().toast(`Import failed: ${err instanceof Error ? err.message : 'Invalid JSON'}`, 'error');
    }
  },

  updateNotebookMeta: async (id, patch) => {
    const updatedAt = Date.now();
    let target: Notebook | null = null;
    set((s) => ({
      notebooks: s.notebooks.map((n) => {
        if (n.id !== id) return n;
        target = { ...n, ...patch, updatedAt };
        return target;
      }),
    }));
    if (target) {
      await storage.saveNotebook(target);
      get().scheduleDriveSync(id);
    }
  },

  duplicateNotebook: async (id) => {
    const src = get().notebooks.find((n) => n.id === id);
    if (!src) return;
    const copy = await cloneNotebookWithFreshAssets(src);
    dirtyNotebookIds.add(copy.id);
    set((s) => ({ notebooks: [copy, ...s.notebooks] }));
    await storage.saveNotebook(copy);
    get().toast(`Duplicated "${src.title}"`, 'success');
  },

  trashNotebook: async (id) => {
    await get().updateNotebookMeta(id, { trashed: true });
    get().closeTab(id);
    get().toast('Moved to Trash', 'info');
  },

  restoreNotebook: async (id) => {
    await get().updateNotebookMeta(id, { trashed: false });
    get().toast('Notebook restored', 'success');
  },

  permanentlyDeleteNotebook: async (id) => {
    const target = get().notebooks.find((n) => n.id === id);
    const pendingSave = saveTimers.get(id);
    if (pendingSave) {
      clearTimeout(pendingSave);
      saveTimers.delete(id);
    }
    dirtyNotebookIds.delete(id);
    historyMap.delete(id);
    set((s) => ({
      notebooks: s.notebooks.filter((n) => n.id !== id),
      openTabIds: s.openTabIds.filter((t) => t !== id),
    }));
    await storage.deleteNotebook(id);
    if (target?.pdfAssetKey) {
      await storage.deleteBlob(target.pdfAssetKey);
      const { clearPdfCache } = await import('../lib/pdfService');
      clearPdfCache(target.pdfAssetKey);
    }
    for (const r of target?.recordings ?? []) await storage.deleteBlob(`audio:${r.id}`);
    // Purge non-shared image blobs referenced by this notebook
    const remainingAssetKeys = new Set<string>();
    for (const nb of get().notebooks) {
      for (const pg of nb.pages) {
        for (const im of pg.images) {
          if (im.assetKey) remainingAssetKeys.add(im.assetKey);
        }
      }
    }
    for (const pg of target?.pages ?? []) {
      for (const im of pg.images) {
        if (im.assetKey && im.assetKey.startsWith('img:') && !remainingAssetKeys.has(im.assetKey)) {
          await storage.deleteBlob(im.assetKey);
        }
      }
    }
    const token = get().driveAccessToken;
    if (token && target?.driveFileId) {
      void trashDriveFile(token, target.driveFileId).catch(() => {});
    }
    get().toast('Deleted permanently', 'info');
  },

  // Helper applied inside page mutators (debounced IndexedDB writes keep 60-120Hz gestures silky smooth!)
  mutateActivePage: (fn, recordHistory = true) => {
    const { activeNotebookId, activePageId, notebooks } = get();
    if (!activeNotebookId || !activePageId) return;
    const nb = notebooks.find((n) => n.id === activeNotebookId);
    if (!nb) return;

    if (recordHistory) pushHistory(nb);

    const clonedPages = nb.pages.map((p) => {
      if (p.id !== activePageId) return p;
      const copy = structuredClone(p);
      fn(copy);
      return copy;
    });
    const updatedNb: Notebook = { ...nb, pages: clonedPages, updatedAt: Date.now() };
    set((s) => ({
      notebooks: s.notebooks.map((item) => (item.id === nb.id ? updatedNb : item)),
      historyVersion: s.historyVersion + 1,
    }));
    scheduleNotebookSave(updatedNb);
    get().scheduleDriveSync(nb.id);
  },

  pushActiveHistorySnapshot: () => {
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    if (!nb) return;
    pushHistory(nb);
    set((s) => ({ historyVersion: s.historyVersion + 1 }));
  },

  addPage: (afterPageId, template, paperTheme) => {
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    if (!nb) return;
    pushHistory(nb);
    const curPage = nb.pages.find((p) => p.id === (afterPageId ?? get().activePageId));
    const newPage = createBlankPage(
      nb.pageSize,
      template ?? curPage?.template ?? nb.defaultTemplate,
      paperTheme ?? curPage?.paperTheme ?? nb.defaultPaperTheme
    );
    const idx = curPage ? nb.pages.findIndex((p) => p.id === curPage.id) : nb.pages.length - 1;
    const pages = [...nb.pages];
    pages.splice(idx + 1, 0, newPage);
    const updated = { ...nb, pages, updatedAt: Date.now() };
    set((s) => ({
      notebooks: s.notebooks.map((n) => (n.id === nb.id ? updated : n)),
      activePageId: newPage.id,
      historyVersion: s.historyVersion + 1,
    }));
    void storage.saveNotebook(updated);
    get().scheduleDriveSync(nb.id);
  },

  duplicatePage: (pageId) => {
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    if (!nb) return;
    const idx = nb.pages.findIndex((p) => p.id === pageId);
    if (idx < 0) return;
    pushHistory(nb);
    const copy = structuredClone(nb.pages[idx]);
    copy.id = makeId('pg');
    const pages = [...nb.pages];
    pages.splice(idx + 1, 0, copy);
    const updated = { ...nb, pages, updatedAt: Date.now() };
    set((s) => ({
      notebooks: s.notebooks.map((n) => (n.id === nb.id ? updated : n)),
      activePageId: copy.id,
    }));
    void storage.saveNotebook(updated);
    get().scheduleDriveSync(nb.id);
  },

  deletePage: (pageId) => {
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    if (!nb || nb.pages.length <= 1) return;
    pushHistory(nb);
    const pages = nb.pages.filter((p) => p.id !== pageId);
    const updated = { ...nb, pages, updatedAt: Date.now() };
    set((s) => ({
      notebooks: s.notebooks.map((n) => (n.id === nb.id ? updated : n)),
      activePageId: s.activePageId === pageId ? pages[0].id : s.activePageId,
    }));
    void storage.saveNotebook(updated);
    get().scheduleDriveSync(nb.id);
  },

  movePage: (pageId, dir) => {
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    if (!nb) return;
    const idx = nb.pages.findIndex((p) => p.id === pageId);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= nb.pages.length) return;
    pushHistory(nb);
    const pages = [...nb.pages];
    const [moved] = pages.splice(idx, 1);
    pages.splice(target, 0, moved);
    const updated = { ...nb, pages, updatedAt: Date.now() };
    set((s) => ({ notebooks: s.notebooks.map((n) => (n.id === nb.id ? updated : n)) }));
    void storage.saveNotebook(updated);
    get().scheduleDriveSync(nb.id);
  },

  rotatePage: (pageId) => {
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    if (!nb) return;
    pushHistory(nb);
    const pages = nb.pages.map((p) =>
      p.id === pageId ? { ...p, rotation: (((p.rotation + 90) % 360) as 0 | 90 | 180 | 270) } : p
    );
    const updated = { ...nb, pages, updatedAt: Date.now() };
    set((s) => ({ notebooks: s.notebooks.map((n) => (n.id === nb.id ? updated : n)) }));
    void storage.saveNotebook(updated);
  },

  updatePageStyle: (pageId, template, paperTheme) => {
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    if (!nb) return;
    const pages = nb.pages.map((p) => (p.id === pageId ? { ...p, template, paperTheme } : p));
    const updated = { ...nb, pages, updatedAt: Date.now() };
    set((s) => ({ notebooks: s.notebooks.map((n) => (n.id === nb.id ? updated : n)) }));
    void storage.saveNotebook(updated);
    get().scheduleDriveSync(nb.id);
  },

  togglePageStar: (pageId) => {
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    if (!nb) return;
    const pages = nb.pages.map((p) => (p.id === pageId ? { ...p, starred: !p.starred } : p));
    const updated = { ...nb, pages, updatedAt: Date.now() };
    set((s) => ({ notebooks: s.notebooks.map((n) => (n.id === nb.id ? updated : n)) }));
    void storage.saveNotebook(updated);
  },

  addBookmark: (pageId, title) => {
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    if (!nb) return;
    const bm: Bookmark = { id: makeId('bm'), pageId, title: title.trim() || 'Bookmark', createdAt: Date.now() };
    void get().updateNotebookMeta(nb.id, { bookmarks: [...nb.bookmarks, bm] });
  },

  removeBookmark: (bookmarkId) => {
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    if (!nb) return;
    void get().updateNotebookMeta(nb.id, { bookmarks: nb.bookmarks.filter((b) => b.id !== bookmarkId) });
  },

  // Layers
  addLayer: (name) => {
    get().mutateActivePage((page) => {
      const id = makeId('lyr');
      page.layers.push({
        id,
        name: name?.trim() || `Layer ${page.layers.length + 1}`,
        visible: true,
        locked: false,
        opacity: 1,
        includeInExport: true,
      });
      page.activeLayerId = id;
    });
  },

  setActiveLayer: (layerId) => {
    get().mutateActivePage((page) => {
      if (page.layers.some((l) => l.id === layerId)) page.activeLayerId = layerId;
    }, false);
  },

  updateLayer: (layerId, patch) => {
    get().mutateActivePage((page) => {
      page.layers = page.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l));
    }, false);
  },

  deleteLayer: (layerId) => {
    get().mutateActivePage((page) => {
      if (page.layers.length <= 1) return;
      page.layers = page.layers.filter((l) => l.id !== layerId);
      page.strokes = page.strokes.filter((s) => s.layerId !== layerId);
      page.shapes = page.shapes.filter((s) => s.layerId !== layerId);
      page.texts = page.texts.filter((s) => s.layerId !== layerId);
      page.images = page.images.filter((s) => s.layerId !== layerId);
      page.tapes = page.tapes.filter((s) => s.layerId !== layerId);
      if (page.activeLayerId === layerId) page.activeLayerId = page.layers[page.layers.length - 1].id;
    });
  },

  duplicateLayer: (layerId) => {
    get().mutateActivePage((page) => {
      const idx = page.layers.findIndex((l) => l.id === layerId);
      if (idx < 0) return;
      const src = page.layers[idx];
      const newId = makeId('lyr');
      page.layers.splice(idx + 1, 0, { ...src, id: newId, name: `${src.name} Copy` });
      page.strokes.push(...page.strokes.filter((s) => s.layerId === layerId).map((s) => ({ ...structuredClone(s), id: makeId('str'), layerId: newId })));
      page.shapes.push(...page.shapes.filter((s) => s.layerId === layerId).map((s) => ({ ...structuredClone(s), id: makeId('shp'), layerId: newId })));
      page.texts.push(...page.texts.filter((s) => s.layerId === layerId).map((s) => ({ ...structuredClone(s), id: makeId('txt'), layerId: newId })));
      page.images.push(...page.images.filter((s) => s.layerId === layerId).map((s) => ({ ...structuredClone(s), id: makeId('img'), layerId: newId })));
      page.tapes.push(...page.tapes.filter((s) => s.layerId === layerId).map((s) => ({ ...structuredClone(s), id: makeId('tap'), layerId: newId })));
      page.activeLayerId = newId;
    });
  },

  moveLayer: (layerId, dir) => {
    get().mutateActivePage((page) => {
      const idx = page.layers.findIndex((l) => l.id === layerId);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= page.layers.length) return;
      const [moved] = page.layers.splice(idx, 1);
      page.layers.splice(target, 0, moved);
    });
  },

  mergeLayerDown: (layerId) => {
    get().mutateActivePage((page) => {
      const idx = page.layers.findIndex((l) => l.id === layerId);
      if (idx <= 0) return;
      const lowerId = page.layers[idx - 1].id;
      page.strokes.forEach((s) => { if (s.layerId === layerId) s.layerId = lowerId; });
      page.shapes.forEach((s) => { if (s.layerId === layerId) s.layerId = lowerId; });
      page.texts.forEach((s) => { if (s.layerId === layerId) s.layerId = lowerId; });
      page.images.forEach((s) => { if (s.layerId === layerId) s.layerId = lowerId; });
      page.tapes.forEach((s) => { if (s.layerId === layerId) s.layerId = lowerId; });
      page.layers.splice(idx, 1);
      page.activeLayerId = lowerId;
    });
  },

  clearActiveLayer: () => {
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    const pg = nb?.pages.find((p) => p.id === get().activePageId);
    const layer = pg?.layers.find((l) => l.id === pg.activeLayerId);
    if (layer?.locked) {
      get().toast('Active layer is locked — unlock it first', 'info');
      return;
    }
    get().mutateActivePage((page) => {
      const lid = page.activeLayerId;
      page.strokes = page.strokes.filter((s) => s.layerId !== lid);
      page.shapes = page.shapes.filter((s) => s.layerId !== lid);
      page.texts = page.texts.filter((s) => s.layerId !== lid);
      page.images = page.images.filter((s) => s.layerId !== lid);
      page.tapes = page.tapes.filter((s) => s.layerId !== lid);
    });
  },

  addStroke: (stroke) => {
    const rec = get().recording;
    const withAudio =
      rec.active && !rec.paused && rec.recordingId
        ? { ...stroke, audioRef: { recordingId: rec.recordingId, offsetMs: rec.elapsedMs } }
        : stroke;
    get().mutateActivePage((page) => {
      page.strokes.push(withAudio);
    });
  },

  addShape: (shape) => get().mutateActivePage((p) => { p.shapes.push(shape); }),
  addText: (text) => get().mutateActivePage((p) => { p.texts.push(text); }),
  updateText: (id, patch) => {
    get().mutateActivePage((p) => {
      p.texts = p.texts.map((t) => (t.id === id ? { ...t, ...patch } : t));
    }, false);
  },
  deleteText: (id) => {
    get().mutateActivePage((p) => {
      p.texts = p.texts.filter((t) => t.id !== id);
    }, false);
  },
  addImage: (img) => get().mutateActivePage((p) => { p.images.push(img); }),
  updateImage: (id, patch) => {
    get().mutateActivePage((p) => {
      p.images = p.images.map((i) => (i.id === id ? { ...i, ...patch } : i));
    }, false);
  },
  addTape: (tape) => get().mutateActivePage((p) => { p.tapes.push(tape); }),
  toggleTapeReveal: (id) => {
    get().mutateActivePage((p) => {
      p.tapes = p.tapes.map((t) => (t.id === id ? { ...t, revealed: !t.revealed } : t));
    }, false);
  },
  setAllTapesRevealed: (revealed) => {
    get().mutateActivePage((p) => {
      p.tapes = p.tapes.map((t) => ({ ...t, revealed }));
    }, false);
  },

  deleteSelection: () => {
    const sel = get().selection;
    get().mutateActivePage((p) => {
      p.strokes = p.strokes.filter((x) => !sel.strokeIds.includes(x.id));
      p.shapes = p.shapes.filter((x) => !sel.shapeIds.includes(x.id));
      p.texts = p.texts.filter((x) => !sel.textIds.includes(x.id));
      p.images = p.images.filter((x) => !sel.imageIds.includes(x.id));
      p.tapes = p.tapes.filter((x) => !sel.tapeIds.includes(x.id));
    });
    set({ selection: EMPTY_SELECTION });
  },

  copySelection: () => {
    const sel = get().selection;
    if (!sel.bounds) return;
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    const pg = nb?.pages.find((p) => p.id === get().activePageId);
    if (!pg) return;
    const strokes = structuredClone(pg.strokes.filter((x) => sel.strokeIds.includes(x.id)));
    const shapes = structuredClone(pg.shapes.filter((x) => sel.shapeIds.includes(x.id)));
    const texts = structuredClone(pg.texts.filter((x) => sel.textIds.includes(x.id)));
    const images = structuredClone(pg.images.filter((x) => sel.imageIds.includes(x.id)));
    const tapes = structuredClone(pg.tapes.filter((x) => sel.tapeIds.includes(x.id)));
    const count = strokes.length + shapes.length + texts.length + images.length + tapes.length;
    if (count === 0) return;
    set({
      selectionClipboard: {
        strokes,
        shapes,
        texts,
        images,
        tapes,
        bounds: { ...sel.bounds },
      },
    });
    // Mirror plain text to system clipboard if copying text boxes
    if (texts.length > 0 && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(texts.map((t) => t.text).filter(Boolean).join('\n')).catch(() => {});
    }
    get().toast(`Copied ${count} item${count === 1 ? '' : 's'} — long-press to paste`, 'success');
  },

  cutSelection: () => {
    const sel = get().selection;
    if (!sel.bounds) return;
    get().copySelection();
    get().deleteSelection();
    get().toast('Cut selection — long-press or tap Paste on any page', 'info');
  },

  clearSelectionClipboard: () => set({ selectionClipboard: null }),

  moveSelectionToPage: (targetPageId) => {
    const { activeNotebookId, activePageId, notebooks, selection: sel } = get();
    if (!activeNotebookId || !activePageId || !sel.bounds || targetPageId === activePageId) return;
    const nb = notebooks.find((n) => n.id === activeNotebookId);
    if (!nb) return;
    const srcIdx = nb.pages.findIndex((p) => p.id === activePageId);
    const dstIdx = nb.pages.findIndex((p) => p.id === targetPageId);
    if (srcIdx < 0 || dstIdx < 0) return;

    pushHistory(nb);
    const dstPageOrig = nb.pages[dstIdx];
    const dstLayerId = dstPageOrig.activeLayerId;

    // Move selected items cleanly from source page to destination page, keeping coordinates inside target bounds
    const movedStrokes: Stroke[] = [];
    const movedShapes: ShapeObject[] = [];
    const movedTexts: TextObject[] = [];
    const movedImages: ImageObject[] = [];
    const movedTapes: TapeObject[] = [];

    const dx = Math.max(0, Math.min(dstPageOrig.width - sel.bounds.width, sel.bounds.x)) - sel.bounds.x;
    const dy = Math.max(0, Math.min(dstPageOrig.height - sel.bounds.height, sel.bounds.y)) - sel.bounds.y;

    const nextPages = nb.pages.map((p, idx) => {
      if (idx === srcIdx) {
        const copy = structuredClone(p);
        for (const s of copy.strokes) {
          if (sel.strokeIds.includes(s.id)) {
            s.layerId = dstLayerId;
            s.points.forEach((pt) => { pt.x += dx; pt.y += dy; });
            movedStrokes.push(s);
          }
        }
        for (const sh of copy.shapes) {
          if (sel.shapeIds.includes(sh.id)) {
            sh.layerId = dstLayerId;
            sh.x1 += dx; sh.y1 += dy; sh.x2 += dx; sh.y2 += dy;
            movedShapes.push(sh);
          }
        }
        for (const t of copy.texts) {
          if (sel.textIds.includes(t.id)) {
            t.layerId = dstLayerId;
            t.x += dx; t.y += dy;
            movedTexts.push(t);
          }
        }
        for (const im of copy.images) {
          if (sel.imageIds.includes(im.id)) {
            im.layerId = dstLayerId;
            im.x += dx; im.y += dy;
            movedImages.push(im);
          }
        }
        for (const tp of copy.tapes) {
          if (sel.tapeIds.includes(tp.id)) {
            tp.layerId = dstLayerId;
            tp.x += dx; tp.y += dy;
            movedTapes.push(tp);
          }
        }
        copy.strokes = copy.strokes.filter((x) => !sel.strokeIds.includes(x.id));
        copy.shapes = copy.shapes.filter((x) => !sel.shapeIds.includes(x.id));
        copy.texts = copy.texts.filter((x) => !sel.textIds.includes(x.id));
        copy.images = copy.images.filter((x) => !sel.imageIds.includes(x.id));
        copy.tapes = copy.tapes.filter((x) => !sel.tapeIds.includes(x.id));
        return copy;
      }
      return p;
    });

    nextPages[dstIdx] = {
      ...structuredClone(nextPages[dstIdx]),
      strokes: [...nextPages[dstIdx].strokes, ...movedStrokes],
      shapes: [...nextPages[dstIdx].shapes, ...movedShapes],
      texts: [...nextPages[dstIdx].texts, ...movedTexts],
      images: [...nextPages[dstIdx].images, ...movedImages],
      tapes: [...nextPages[dstIdx].tapes, ...movedTapes],
    };

    const updatedNb: Notebook = { ...nb, pages: nextPages, updatedAt: Date.now() };
    set((s) => ({
      notebooks: s.notebooks.map((item) => (item.id === nb.id ? updatedNb : item)),
      activePageId: targetPageId,
      selection: {
        ...sel,
        bounds: { ...sel.bounds!, x: sel.bounds!.x + dx, y: sel.bounds!.y + dy },
      },
      historyVersion: s.historyVersion + 1,
    }));
    scheduleNotebookSave(updatedNb);
    get().scheduleDriveSync(nb.id);
    get().toast(`Moved selection to Page ${dstIdx + 1}`, 'success');
  },

  pasteClipboardAt: async (centerX, centerY) => {
    const clip = get().selectionClipboard;
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    const pg = nb?.pages.find((p) => p.id === get().activePageId);
    if (!clip || !pg) return;

    const oldCx = clip.bounds.x + clip.bounds.width / 2;
    const oldCy = clip.bounds.y + clip.bounds.height / 2;
    const dx = centerX - oldCx;
    const dy = centerY - oldCy;
    const layerId = pg.activeLayerId;
    const groupIdMap = new Map<string, string>();
    const mapGroup = (gid?: string) => {
      if (!gid) return undefined;
      if (!groupIdMap.has(gid)) groupIdMap.set(gid, makeId('grp'));
      return groupIdMap.get(gid);
    };

    // Clone non-inline image blobs so pasted images remain independent
    const clonedImages: ImageObject[] = [];
    for (const rawIm of clip.images) {
      const im = structuredClone(rawIm);
      im.id = makeId('img');
      im.layerId = layerId;
      im.driveFileId = undefined;
      im.groupId = mapGroup(im.groupId);
      im.x += dx;
      im.y += dy;
      if (!im.dataUrl && im.assetKey.startsWith('img:')) {
        const blob = await storage.getBlob(im.assetKey);
        if (blob) {
          const newKey = `img:${makeId('pic')}`;
          await storage.saveBlob(newKey, blob, blob.type);
          im.assetKey = newKey;
        }
      }
      clonedImages.push(im);
    }

    const nextSel: SelectionState = {
      strokeIds: [],
      shapeIds: [],
      textIds: [],
      imageIds: clonedImages.map((i) => i.id),
      tapeIds: [],
      bounds: {
        x: clip.bounds.x + dx,
        y: clip.bounds.y + dy,
        width: clip.bounds.width,
        height: clip.bounds.height,
      },
    };

    get().mutateActivePage((p) => {
      for (const s of clip.strokes) {
        const id = makeId('str');
        p.strokes.push({
          ...structuredClone(s),
          id,
          layerId,
          groupId: mapGroup(s.groupId),
          points: s.points.map((pt) => ({ ...pt, x: pt.x + dx, y: pt.y + dy })),
        });
        nextSel.strokeIds.push(id);
      }
      for (const sh of clip.shapes) {
        const id = makeId('shp');
        p.shapes.push({
          ...structuredClone(sh),
          id,
          layerId,
          groupId: mapGroup(sh.groupId),
          x1: sh.x1 + dx,
          y1: sh.y1 + dy,
          x2: sh.x2 + dx,
          y2: sh.y2 + dy,
        });
        nextSel.shapeIds.push(id);
      }
      for (const tx of clip.texts) {
        const id = makeId('txt');
        p.texts.push({
          ...structuredClone(tx),
          id,
          layerId,
          groupId: mapGroup(tx.groupId),
          x: tx.x + dx,
          y: tx.y + dy,
        });
        nextSel.textIds.push(id);
      }
      for (const im of clonedImages) {
        p.images.push(im);
      }
      for (const tp of clip.tapes) {
        const id = makeId('tap');
        p.tapes.push({
          ...structuredClone(tp),
          id,
          layerId,
          groupId: mapGroup(tp.groupId),
          x: tp.x + dx,
          y: tp.y + dy,
        });
        nextSel.tapeIds.push(id);
      }
    });

    set({ selection: nextSel });
    get().toast('Pasted', 'success');
  },

  recolorSelection: (color) => {
    const sel = get().selection;
    get().mutateActivePage((p) => {
      p.strokes.forEach((s) => { if (sel.strokeIds.includes(s.id)) s.color = color; });
      p.shapes.forEach((s) => { if (sel.shapeIds.includes(s.id)) s.color = color; });
      p.texts.forEach((t) => { if (sel.textIds.includes(t.id)) t.color = color; });
    });
  },

  updateSelectionStyle: (patch, recordHistory = true) => {
    const sel = get().selection;
    get().mutateActivePage((p) => {
      p.strokes.forEach((s) => {
        if (!sel.strokeIds.includes(s.id)) return;
        if (patch.color !== undefined) s.color = patch.color;
        if (patch.size !== undefined) s.size = Math.max(1, patch.size);
        if (patch.opacity !== undefined) s.opacity = Math.max(0.1, Math.min(1, patch.opacity));
      });
      p.shapes.forEach((sh) => {
        if (!sel.shapeIds.includes(sh.id)) return;
        if (patch.color !== undefined) sh.color = patch.color;
        if (patch.size !== undefined) sh.strokeWidth = Math.max(1, patch.size);
        if (patch.opacity !== undefined) sh.opacity = Math.max(0.1, Math.min(1, patch.opacity));
        if (patch.dashed !== undefined) sh.dashed = patch.dashed;
      });
      p.texts.forEach((t) => {
        if (!sel.textIds.includes(t.id)) return;
        if (patch.color !== undefined) t.color = patch.color;
        if (patch.size !== undefined) t.fontSize = Math.max(10, Math.min(72, Math.round(patch.size * 4.5)));
      });
    }, recordHistory);
  },

  duplicateSelection: () => {
    const sel = get().selection;
    const offset = 22;
    const groupIdMap = new Map<string, string>();
    const mapGroup = (gid?: string) => {
      if (!gid) return undefined;
      if (!groupIdMap.has(gid)) groupIdMap.set(gid, makeId('grp'));
      return groupIdMap.get(gid);
    };
    const nextSel: SelectionState = { strokeIds: [], shapeIds: [], textIds: [], imageIds: [], tapeIds: [], bounds: sel.bounds ? { ...sel.bounds, x: sel.bounds.x + offset, y: sel.bounds.y + offset } : null };
    get().mutateActivePage((p) => {
      for (const s of p.strokes.filter((x) => sel.strokeIds.includes(x.id))) {
        const id = makeId('str');
        p.strokes.push({ ...structuredClone(s), id, groupId: mapGroup(s.groupId), points: s.points.map((pt) => ({ ...pt, x: pt.x + offset, y: pt.y + offset })) });
        nextSel.strokeIds.push(id);
      }
      for (const sh of p.shapes.filter((x) => sel.shapeIds.includes(x.id))) {
        const id = makeId('shp');
        p.shapes.push({ ...structuredClone(sh), id, groupId: mapGroup(sh.groupId), x1: sh.x1 + offset, y1: sh.y1 + offset, x2: sh.x2 + offset, y2: sh.y2 + offset });
        nextSel.shapeIds.push(id);
      }
      for (const tx of p.texts.filter((x) => sel.textIds.includes(x.id))) {
        const id = makeId('txt');
        p.texts.push({ ...structuredClone(tx), id, groupId: mapGroup(tx.groupId), x: tx.x + offset, y: tx.y + offset });
        nextSel.textIds.push(id);
      }
      for (const im of p.images.filter((x) => sel.imageIds.includes(x.id))) {
        const id = makeId('img');
        p.images.push({ ...structuredClone(im), id, groupId: mapGroup(im.groupId), x: im.x + offset, y: im.y + offset });
        nextSel.imageIds.push(id);
      }
      for (const tp of p.tapes.filter((x) => sel.tapeIds.includes(x.id))) {
        const id = makeId('tap');
        p.tapes.push({ ...structuredClone(tp), id, groupId: mapGroup(tp.groupId), x: tp.x + offset, y: tp.y + offset });
        nextSel.tapeIds.push(id);
      }
    });
    set({ selection: nextSel });
    get().toast('Duplicated selection', 'success');
  },

  groupSelection: () => {
    const sel = get().selection;
    if (!sel.bounds) return;
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    const pg = nb?.pages.find((p) => p.id === get().activePageId);
    if (!pg) return;
    const groupIds = new Set<string>();
    let total = 0;
    let grouped = 0;
    const check = (gid?: string) => {
      total++;
      if (gid) {
        grouped++;
        groupIds.add(gid);
      }
    };
    pg.strokes.filter((x) => sel.strokeIds.includes(x.id)).forEach((x) => check(x.groupId));
    pg.shapes.filter((x) => sel.shapeIds.includes(x.id)).forEach((x) => check(x.groupId));
    pg.texts.filter((x) => sel.textIds.includes(x.id)).forEach((x) => check(x.groupId));
    pg.images.filter((x) => sel.imageIds.includes(x.id)).forEach((x) => check(x.groupId));
    pg.tapes.filter((x) => sel.tapeIds.includes(x.id)).forEach((x) => check(x.groupId));
    if (total === 0) return;

    const shouldUngroup = total > 0 && grouped === total && groupIds.size === 1;
    const newGroupId = shouldUngroup ? undefined : makeId('grp');
    get().mutateActivePage((p) => {
      p.strokes.forEach((x) => { if (sel.strokeIds.includes(x.id)) x.groupId = newGroupId; });
      p.shapes.forEach((x) => { if (sel.shapeIds.includes(x.id)) x.groupId = newGroupId; });
      p.texts.forEach((x) => { if (sel.textIds.includes(x.id)) x.groupId = newGroupId; });
      p.images.forEach((x) => { if (sel.imageIds.includes(x.id)) x.groupId = newGroupId; });
      p.tapes.forEach((x) => { if (sel.tapeIds.includes(x.id)) x.groupId = newGroupId; });
    });
    get().toast(shouldUngroup ? 'Ungrouped selection' : 'Grouped selection', 'success');
  },

  bringSelectionToFront: () => {
    const sel = get().selection;
    if (!sel.bounds) return;
    get().mutateActivePage((p) => {
      const sKeep = p.strokes.filter((x) => !sel.strokeIds.includes(x.id));
      const sMove = p.strokes.filter((x) => sel.strokeIds.includes(x.id));
      p.strokes = [...sKeep, ...sMove];
      const shKeep = p.shapes.filter((x) => !sel.shapeIds.includes(x.id));
      const shMove = p.shapes.filter((x) => sel.shapeIds.includes(x.id));
      p.shapes = [...shKeep, ...shMove];
      const tKeep = p.texts.filter((x) => !sel.textIds.includes(x.id));
      const tMove = p.texts.filter((x) => sel.textIds.includes(x.id));
      p.texts = [...tKeep, ...tMove];
      const iKeep = p.images.filter((x) => !sel.imageIds.includes(x.id));
      const iMove = p.images.filter((x) => sel.imageIds.includes(x.id));
      p.images = [...iKeep, ...iMove];
      const tpKeep = p.tapes.filter((x) => !sel.tapeIds.includes(x.id));
      const tpMove = p.tapes.filter((x) => sel.tapeIds.includes(x.id));
      p.tapes = [...tpKeep, ...tpMove];
    });
    get().toast('Brought to front', 'info');
  },

  sendSelectionToBack: () => {
    const sel = get().selection;
    if (!sel.bounds) return;
    get().mutateActivePage((p) => {
      const sKeep = p.strokes.filter((x) => !sel.strokeIds.includes(x.id));
      const sMove = p.strokes.filter((x) => sel.strokeIds.includes(x.id));
      p.strokes = [...sMove, ...sKeep];
      const shKeep = p.shapes.filter((x) => !sel.shapeIds.includes(x.id));
      const shMove = p.shapes.filter((x) => sel.shapeIds.includes(x.id));
      p.shapes = [...shMove, ...shKeep];
      const tKeep = p.texts.filter((x) => !sel.textIds.includes(x.id));
      const tMove = p.texts.filter((x) => sel.textIds.includes(x.id));
      p.texts = [...tMove, ...tKeep];
      const iKeep = p.images.filter((x) => !sel.imageIds.includes(x.id));
      const iMove = p.images.filter((x) => sel.imageIds.includes(x.id));
      p.images = [...iMove, ...iKeep];
      const tpKeep = p.tapes.filter((x) => !sel.tapeIds.includes(x.id));
      const tpMove = p.tapes.filter((x) => sel.tapeIds.includes(x.id));
      p.tapes = [...tpMove, ...tpKeep];
    });
    get().toast('Sent to back', 'info');
  },

  selectAllOnActiveLayer: () => {
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    const pg = nb?.pages.find((p) => p.id === get().activePageId);
    if (!pg) return;
    const lid = pg.activeLayerId;
    const layer = pg.layers.find((l) => l.id === lid);
    if (!layer || !layer.visible || layer.locked) return;

    const strokeIds: string[] = [];
    const shapeIds: string[] = [];
    const textIds: string[] = [];
    const imageIds: string[] = [];
    const tapeIds: string[] = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const expand = (x1: number, y1: number, x2: number, y2: number) => {
      minX = Math.min(minX, x1);
      minY = Math.min(minY, y1);
      maxX = Math.max(maxX, x2);
      maxY = Math.max(maxY, y2);
    };

    for (const s of pg.strokes) {
      if (s.layerId !== lid) continue;
      strokeIds.push(s.id);
      for (const pt of s.points) expand(pt.x - s.size, pt.y - s.size, pt.x + s.size, pt.y + s.size);
    }
    for (const sh of pg.shapes) {
      if (sh.layerId !== lid) continue;
      shapeIds.push(sh.id);
      expand(Math.min(sh.x1, sh.x2), Math.min(sh.y1, sh.y2), Math.max(sh.x1, sh.x2), Math.max(sh.y1, sh.y2));
    }
    for (const t of pg.texts) {
      if (t.layerId !== lid) continue;
      textIds.push(t.id);
      expand(t.x, t.y, t.x + t.width, t.y + t.height);
    }
    for (const im of pg.images) {
      if (im.layerId !== lid) continue;
      imageIds.push(im.id);
      expand(im.x, im.y, im.x + im.width, im.y + im.height);
    }
    for (const tp of pg.tapes) {
      if (tp.layerId !== lid) continue;
      tapeIds.push(tp.id);
      expand(tp.x, tp.y, tp.x + tp.width, tp.y + tp.height);
    }

    if (strokeIds.length + shapeIds.length + textIds.length + imageIds.length + tapeIds.length === 0) {
      get().toast('Nothing on the active layer to select', 'info');
      return;
    }
    set({
      selection: {
        strokeIds,
        shapeIds,
        textIds,
        imageIds,
        tapeIds,
        bounds: { x: minX - 8, y: minY - 8, width: maxX - minX + 16, height: maxY - minY + 16 },
      },
    });
  },

  moveSelectionToLayer: (layerId) => {
    const sel = get().selection;
    get().mutateActivePage((p) => {
      p.strokes.forEach((s) => { if (sel.strokeIds.includes(s.id)) s.layerId = layerId; });
      p.shapes.forEach((s) => { if (sel.shapeIds.includes(s.id)) s.layerId = layerId; });
      p.texts.forEach((t) => { if (sel.textIds.includes(t.id)) t.layerId = layerId; });
      p.images.forEach((i) => { if (sel.imageIds.includes(i.id)) i.layerId = layerId; });
      p.tapes.forEach((t) => { if (sel.tapeIds.includes(t.id)) t.layerId = layerId; });
    });
    get().toast('Moved selection to layer', 'success');
  },

  moveSelectionBy: (dx, dy) => {
    const { selection: sel, activeNotebookId, activePageId, notebooks } = get();
    const nb = notebooks.find((n) => n.id === activeNotebookId);
    const page = nb?.pages.find((p) => p.id === activePageId);
    if (!page) return;

    let cdx = dx;
    let cdy = dy;
    if (sel.bounds) {
      const margin = 32;
      const minX = margin - sel.bounds.width;
      const maxX = page.width - margin;
      const minY = margin - sel.bounds.height;
      const maxY = page.height - margin;
      const clampedX = Math.max(minX, Math.min(maxX, sel.bounds.x + dx));
      const clampedY = Math.max(minY, Math.min(maxY, sel.bounds.y + dy));
      cdx = clampedX - sel.bounds.x;
      cdy = clampedY - sel.bounds.y;
    }
    if (cdx === 0 && cdy === 0) return;

    get().mutateActivePage((p) => {
      p.strokes.forEach((s) => {
        if (sel.strokeIds.includes(s.id)) s.points.forEach((pt) => { pt.x += cdx; pt.y += cdy; });
      });
      p.shapes.forEach((s) => {
        if (sel.shapeIds.includes(s.id)) { s.x1 += cdx; s.y1 += cdy; s.x2 += cdx; s.y2 += cdy; }
      });
      p.texts.forEach((t) => {
        if (sel.textIds.includes(t.id)) { t.x += cdx; t.y += cdy; }
      });
      p.images.forEach((i) => {
        if (sel.imageIds.includes(i.id)) { i.x += cdx; i.y += cdy; }
      });
      p.tapes.forEach((t) => {
        if (sel.tapeIds.includes(t.id)) { t.x += cdx; t.y += cdy; }
      });
    }, false);
    if (sel.bounds) {
      set({ selection: { ...sel, bounds: { ...sel.bounds, x: sel.bounds.x + cdx, y: sel.bounds.y + cdy } } });
    }
  },

  rotateSelectionBy: (deltaDeg) => {
    const sel = get().selection;
    if (!sel.bounds || Math.abs(deltaDeg) < 0.01) return;
    const cx = sel.bounds.x + sel.bounds.width / 2;
    const cy = sel.bounds.y + sel.bounds.height / 2;
    const rad = (deltaDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const rotPt = (x: number, y: number) => ({
      x: cx + (x - cx) * cos - (y - cy) * sin,
      y: cy + (x - cx) * sin + (y - cy) * cos,
    });

    get().mutateActivePage((p) => {
      p.strokes.forEach((s) => {
        if (!sel.strokeIds.includes(s.id)) return;
        s.points.forEach((pt) => {
          const r = rotPt(pt.x, pt.y);
          pt.x = r.x;
          pt.y = r.y;
        });
      });
      p.shapes.forEach((sh) => {
        if (!sel.shapeIds.includes(sh.id)) return;
        if (sh.kind === 'line' || sh.kind === 'arrow' || sh.kind === 'double-arrow') {
          const p1 = rotPt(sh.x1, sh.y1);
          const p2 = rotPt(sh.x2, sh.y2);
          sh.x1 = p1.x; sh.y1 = p1.y;
          sh.x2 = p2.x; sh.y2 = p2.y;
        } else {
          const scx = (sh.x1 + sh.x2) / 2;
          const scy = (sh.y1 + sh.y2) / 2;
          const nextC = rotPt(scx, scy);
          const dx = nextC.x - scx;
          const dy = nextC.y - scy;
          sh.x1 += dx; sh.y1 += dy; sh.x2 += dx; sh.y2 += dy;
          sh.rotation = (((sh.rotation ?? 0) + deltaDeg) % 360 + 360) % 360;
        }
      });
      p.images.forEach((im) => {
        if (!sel.imageIds.includes(im.id)) return;
        const icx = im.x + im.width / 2;
        const icy = im.y + im.height / 2;
        const nextC = rotPt(icx, icy);
        im.x += nextC.x - icx;
        im.y += nextC.y - icy;
        im.rotation = (((im.rotation ?? 0) + deltaDeg) % 360 + 360) % 360;
      });
      p.tapes.forEach((tp) => {
        if (!sel.tapeIds.includes(tp.id)) return;
        const tcx = tp.x + tp.width / 2;
        const tcy = tp.y + tp.height / 2;
        const nextC = rotPt(tcx, tcy);
        tp.x += nextC.x - tcx;
        tp.y += nextC.y - tcy;
        tp.angle = (((tp.angle ?? 0) + deltaDeg) % 360 + 360) % 360;
      });
    }, false);
  },

  scaleSelection: (scaleX, scaleY, anchorX, anchorY) => {
    const sel = get().selection;
    if (!sel.bounds) return;
    const ox = anchorX ?? sel.bounds.x;
    const oy = anchorY ?? sel.bounds.y;
    const { x: bx, y: by, width: bw, height: bh } = sel.bounds;
    const nextW = Math.max(18, bw * scaleX);
    const nextH = Math.max(18, bh * scaleY);
    const nextX = ox + (bx - ox) * scaleX;
    const nextY = oy + (by - oy) * scaleY;
    get().mutateActivePage((p) => {
      p.strokes.forEach((s) => {
        if (!sel.strokeIds.includes(s.id)) return;
        s.points.forEach((pt) => {
          pt.x = ox + (pt.x - ox) * scaleX;
          pt.y = oy + (pt.y - oy) * scaleY;
        });
      });
      p.shapes.forEach((s) => {
        if (!sel.shapeIds.includes(s.id)) return;
        s.x1 = ox + (s.x1 - ox) * scaleX;
        s.y1 = oy + (s.y1 - oy) * scaleY;
        s.x2 = ox + (s.x2 - ox) * scaleX;
        s.y2 = oy + (s.y2 - oy) * scaleY;
      });
      p.texts.forEach((t) => {
        if (!sel.textIds.includes(t.id)) return;
        t.x = ox + (t.x - ox) * scaleX;
        t.y = oy + (t.y - oy) * scaleY;
        t.width = Math.max(40, t.width * scaleX);
        t.height = Math.max(24, t.height * scaleY);
      });
      p.images.forEach((i) => {
        if (!sel.imageIds.includes(i.id)) return;
        i.x = ox + (i.x - ox) * scaleX;
        i.y = oy + (i.y - oy) * scaleY;
        i.width = Math.max(24, i.width * scaleX);
        i.height = Math.max(24, i.height * scaleY);
      });
      p.tapes.forEach((t) => {
        if (!sel.tapeIds.includes(t.id)) return;
        t.x = ox + (t.x - ox) * scaleX;
        t.y = oy + (t.y - oy) * scaleY;
        t.width = Math.max(24, t.width * scaleX);
      });
    }, false);
    set({
      selection: {
        ...sel,
        bounds: { x: nextX, y: nextY, width: nextW, height: nextH },
      },
    });
  },

  undo: () => {
    const { activeNotebookId, activePageId, notebooks } = get();
    if (!activeNotebookId) return;
    const stack = historyMap.get(activeNotebookId);
    if (!stack || stack.past.length === 0) return;
    const nb = notebooks.find((n) => n.id === activeNotebookId);
    if (!nb) return;
    stack.future.push(nb.pages);
    const prevPages = stack.past.pop()!;
    const updated = { ...nb, pages: prevPages, updatedAt: Date.now() };
    const safePageId = prevPages.some((p) => p.id === activePageId) ? activePageId : prevPages[0]?.id ?? null;
    set((s) => ({
      notebooks: s.notebooks.map((n) => (n.id === nb.id ? updated : n)),
      activePageId: safePageId,
      selection: EMPTY_SELECTION,
      historyVersion: s.historyVersion + 1,
    }));
    scheduleNotebookSave(updated);
    get().scheduleDriveSync(nb.id);
    get().toast('Undo', 'info');
  },

  redo: () => {
    const { activeNotebookId, activePageId, notebooks } = get();
    if (!activeNotebookId) return;
    const stack = historyMap.get(activeNotebookId);
    if (!stack || stack.future.length === 0) return;
    const nb = notebooks.find((n) => n.id === activeNotebookId);
    if (!nb) return;
    stack.past.push(nb.pages);
    const nextPages = stack.future.pop()!;
    const updated = { ...nb, pages: nextPages, updatedAt: Date.now() };
    const safePageId = nextPages.some((p) => p.id === activePageId) ? activePageId : nextPages[0]?.id ?? null;
    set((s) => ({
      notebooks: s.notebooks.map((n) => (n.id === nb.id ? updated : n)),
      activePageId: safePageId,
      selection: EMPTY_SELECTION,
      historyVersion: s.historyVersion + 1,
    }));
    scheduleNotebookSave(updated);
    get().scheduleDriveSync(nb.id);
    get().toast('Redo', 'info');
  },

  canUndo: () => {
    const id = get().activeNotebookId;
    if (!id) return false;
    return (historyMap.get(id)?.past.length ?? 0) > 0;
  },

  canRedo: () => {
    const id = get().activeNotebookId;
    if (!id) return false;
    return (historyMap.get(id)?.future.length ?? 0) > 0;
  },

  // Audio Sync
  setRecordingState: (patch) => set((s) => ({ recording: { ...s.recording, ...patch } })),
  addRecordingRecord: (rec) => {
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    if (!nb) return;
    void get().updateNotebookMeta(nb.id, { recordings: [...nb.recordings, rec] });
  },
  deleteRecordingRecord: async (recId) => {
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    if (!nb) return;
    await storage.deleteBlob(`audio:${recId}`);
    await get().updateNotebookMeta(nb.id, { recordings: nb.recordings.filter((r) => r.id !== recId) });
  },
  renameRecordingRecord: (recId, name) => {
    const nb = get().notebooks.find((n) => n.id === get().activeNotebookId);
    if (!nb) return;
    void get().updateNotebookMeta(nb.id, {
      recordings: nb.recordings.map((r) => (r.id === recId ? { ...r, name: name.trim() || r.name } : r)),
    });
  },
  requestAudioSeek: (recordingId, offsetMs) =>
    set({ audioSeekRequest: { recordingId, offsetMs, nonce: Date.now() }, inspectorOpen: true, inspectorTab: 'audio' }),

  // Study Sets & Custom Stickers
  saveStudySet: async (studySet) => {
    const exists = get().studySets.some((s) => s.id === studySet.id);
    const updated = { ...studySet, updatedAt: Date.now() };
    deletedStudySetsCache = deletedStudySetsCache.filter((t) => t.id !== updated.id);
    manifestDirty = true;
    set((s) => ({
      studySets: exists ? s.studySets.map((x) => (x.id === updated.id ? updated : x)) : [updated, ...s.studySets],
    }));
    await Promise.all([
      storage.saveStudySet(updated),
      storage.setSyncTombstones({ deletedFolders: deletedFoldersCache, deletedStudySets: deletedStudySetsCache }),
    ]);
  },
  deleteStudySet: async (id) => {
    deletedStudySetsCache = upsertTombstone(deletedStudySetsCache, id, Date.now());
    manifestDirty = true;
    set((s) => ({ studySets: s.studySets.filter((x) => x.id !== id) }));
    await Promise.all([
      storage.deleteStudySet(id),
      storage.setSyncTombstones({ deletedFolders: deletedFoldersCache, deletedStudySets: deletedStudySetsCache }),
    ]);
  },
  addCustomSticker: async (sticker) => {
    set((s) => ({ customStickers: [sticker, ...s.customStickers] }));
    await storage.saveSticker(sticker);
  },
  deleteCustomSticker: async (id) => {
    set((s) => ({ customStickers: s.customStickers.filter((x) => x.id !== id) }));
    await storage.deleteSticker(id);
  },

  // Google Drive & Firebase Cloud
  connectFirebaseGoogle: async () => {
    try {
      set({ syncStatus: 'syncing', syncMessage: 'Signing in with Google…' });
      const { user, accessToken } = await signInWithFirebaseGoogle(get().settings.firebaseConfigOverride);
      set({ cloudUser: user, driveAccessToken: accessToken, syncStatus: 'pending', syncMessage: 'Connected to Google Drive' });
      get().toast(`Signed in as ${user.email}`, 'success');
      await get().syncAllWithDrive(true);
    } catch (err) {
      set({ syncStatus: 'error', syncMessage: err instanceof Error ? err.message : 'Sign-in failed' });
      get().toast(err instanceof Error ? err.message : 'Google Sign-In failed', 'error');
    }
  },

  connectStandaloneDrive: async () => {
    try {
      const clientId =
        get().settings.googleClientIdOverride?.trim() ||
        import.meta.env.VITE_GOOGLE_CLIENT_ID ||
        '';
      set({ syncStatus: 'syncing', syncMessage: 'Connecting Google Drive…' });
      const { user, accessToken } = await signInWithStandaloneGoogleDrive(clientId);
      set({ cloudUser: user, driveAccessToken: accessToken, syncStatus: 'pending', syncMessage: 'Connected to Google Drive' });
      get().toast(`Google Drive linked (${user.email})`, 'success');
      await get().syncAllWithDrive(true);
    } catch (err) {
      set({ syncStatus: 'error', syncMessage: err instanceof Error ? err.message : 'Drive sign-in failed' });
      get().toast(err instanceof Error ? err.message : 'Drive sign-in failed', 'error');
    }
  },

  disconnectCloud: async () => {
    clearAccessToken();
    await signOutFirebase(get().settings.firebaseConfigOverride).catch(() => {});
    set({
      cloudUser: null,
      driveAccessToken: null,
      syncStatus: 'local',
      syncMessage: 'Disconnected — storing locally',
      lastSyncedAt: null,
    });
    get().toast('Disconnected Google Drive', 'info');
  },

  scheduleDriveSync: (notebookId) => {
    dirtyNotebookIds.add(notebookId);
    const { driveAccessToken, settings } = get();
    if (!driveAccessToken || !settings.autoSaveDrive || !navigator.onLine) return;
    set({ syncStatus: 'pending', syncMessage: 'Changes pending sync…' });
    const prev = driveSyncTimers.get(notebookId);
    if (prev) clearTimeout(prev);
    const timer = setTimeout(() => {
      driveSyncTimers.delete(notebookId);
      void (async () => {
        if (inFlightDriveUploads.has(notebookId)) {
          // One upload per note at a time; queue another pass once it finishes.
          await inFlightDriveUploads.get(notebookId);
          if (dirtyNotebookIds.has(notebookId)) get().scheduleDriveSync(notebookId);
          return;
        }
        const token = get().driveAccessToken;
        const nb = get().notebooks.find((n) => n.id === notebookId);
        if (!token || !nb) return;

        const runUpload = (async () => {
          try {
            // Check remote modifiedTime before overwriting another device's newer edits!
            if (nb.driveFileId && !skipConflictIds.has(nb.id)) {
              const meta = await getDriveFileMeta(token, nb.driveFileId);
              if (meta?.modifiedTime && !meta.trashed) {
                const lastSyncTs = nb.driveModifiedTime ? Date.parse(nb.driveModifiedTime) : 0;
                const remoteTs = Date.parse(meta.modifiedTime);
                if (meta.modifiedTime !== nb.driveModifiedTime && remoteTs > lastSyncTs + 5000) {
                  const remoteNb = await downloadNotebookFromDrive(token, nb.driveFileId);
                  set((s) => {
                    const exists = s.syncConflicts.some((c) => c.notebookId === nb.id);
                    const nextQueue = exists
                      ? s.syncConflicts
                      : [
                          ...s.syncConflicts,
                          {
                            notebookId: nb.id,
                            notebookTitle: nb.title,
                            localUpdatedAt: nb.updatedAt,
                            remoteModifiedTime: meta.modifiedTime!,
                            remoteNotebook: remoteNb,
                          },
                        ];
                    return {
                      syncConflicts: nextQueue,
                      syncConflict: nextQueue[0] ?? null,
                      syncStatus: 'pending',
                      syncMessage: `Conflict detected for "${nb.title}"`,
                    };
                  });
                  return;
                }
              }
            }
            skipConflictIds.delete(nb.id);

            const snapshotUpdatedAt = nb.updatedAt;
            set({ syncStatus: 'syncing', syncMessage: `Syncing "${nb.title}"…` });
            const folders = await ensureDriveFolders(token);
            const result = await uploadNotebookToDrive(token, folders, nb);

            // Overlay ONLY Drive IDs onto the latest in-memory copy so strokes drawn during upload are NEVER lost!
            const cur = get().notebooks.find((x) => x.id === nb.id);
            if (!cur) return;
            const merged = overlayDriveIds(cur, snapshotUpdatedAt, result);
            if (cur.updatedAt === snapshotUpdatedAt) {
              dirtyNotebookIds.delete(nb.id);
            }
            set((s) => ({
              notebooks: s.notebooks.map((x) => (x.id === nb.id ? merged : x)),
              syncStatus: dirtyNotebookIds.size > 0 ? 'pending' : 'synced',
              syncMessage: dirtyNotebookIds.size > 0 ? 'Changes pending sync…' : 'All notes synced to Google Drive',
              lastSyncedAt: Date.now(),
            }));
            await storage.saveNotebook(merged);
            if (cur.updatedAt !== snapshotUpdatedAt) {
              get().scheduleDriveSync(nb.id);
            }
          } catch (err) {
            if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
              clearAccessToken();
              set({ driveAccessToken: null, syncStatus: 'error', syncMessage: 'Drive session expired — please reconnect' });
            } else {
              set({ syncStatus: 'error', syncMessage: 'Sync failed — changes saved locally' });
            }
          }
        })();

        inFlightDriveUploads.set(notebookId, runUpload);
        try {
          await runUpload;
        } finally {
          inFlightDriveUploads.delete(notebookId);
        }
      })();
    }, 2800);
    driveSyncTimers.set(notebookId, timer);
  },

  syncAllWithDrive: async (pullRemote = true) => {
    const token = get().driveAccessToken;
    if (!token) {
      get().toast('Connect Google Drive in Settings first', 'info');
      return;
    }
    if (!navigator.onLine) {
      set({ syncStatus: 'offline', syncMessage: 'Offline — will sync when connected' });
      return;
    }
    try {
      flushPendingSaves(get().notebooks);
      set({ syncStatus: 'syncing', syncMessage: 'Syncing with Google Drive…' });
      const driveFolders = await ensureDriveFolders(token);
      let manifestChanged = manifestDirty;
      let failedCount = 0;
      const queuedConflicts: SyncConflict[] = [...get().syncConflicts];

      if (pullRemote) {
        const manifest = await fetchManifestFromDrive(token, driveFolders);
        if (manifest) {
          deletedFoldersCache = mergeTombstones(deletedFoldersCache, manifest.deletedFolders ?? []);
          deletedStudySetsCache = mergeTombstones(deletedStudySetsCache, manifest.deletedStudySets ?? []);
          await storage.setSyncTombstones({
            deletedFolders: deletedFoldersCache,
            deletedStudySets: deletedStudySetsCache,
          });
          const folderTombMap = new Map(deletedFoldersCache.map((t) => [t.id, t.deletedAt]));
          const ssTombMap = new Map(deletedStudySetsCache.map((t) => [t.id, t.deletedAt]));

          // Merge folders by updatedAt & respect deletion tombstones
          const localFolders = new Map(get().folders.map((f) => [f.id, f]));
          for (const rf of manifest.folders ?? []) {
            const tombAt = folderTombMap.get(rf.id) ?? 0;
            const rTs = rf.updatedAt ?? rf.createdAt ?? 0;
            if (tombAt >= rTs) continue;
            const lf = localFolders.get(rf.id);
            const lTs = lf ? lf.updatedAt ?? lf.createdAt ?? 0 : -1;
            if (!lf || rTs > lTs) {
              localFolders.set(rf.id, rf);
              await storage.saveFolder(rf);
            }
          }
          for (const [fid, lf] of Array.from(localFolders.entries())) {
            const tombAt = folderTombMap.get(fid) ?? 0;
            if (tombAt >= (lf.updatedAt ?? lf.createdAt ?? 0)) {
              localFolders.delete(fid);
              await storage.deleteFolder(fid);
            }
          }
          set({ folders: Array.from(localFolders.values()) });

          // Merge study sets by updatedAt & respect deletion tombstones
          const localSS = new Map(get().studySets.map((s) => [s.id, s]));
          for (const rss of manifest.studySets ?? []) {
            const tombAt = ssTombMap.get(rss.id) ?? 0;
            const rTs = rss.updatedAt ?? rss.createdAt ?? 0;
            if (tombAt >= rTs) continue;
            const lss = localSS.get(rss.id);
            const lTs = lss ? lss.updatedAt ?? lss.createdAt ?? 0 : -1;
            if (!lss || rTs > lTs) {
              localSS.set(rss.id, rss);
              await storage.saveStudySet(rss);
            }
          }
          for (const [sid, lss] of Array.from(localSS.entries())) {
            const tombAt = ssTombMap.get(sid) ?? 0;
            if (tombAt >= (lss.updatedAt ?? lss.createdAt ?? 0)) {
              localSS.delete(sid);
              await storage.deleteStudySet(sid);
            }
          }
          set({ studySets: Array.from(localSS.values()) });
        }

        const remoteFiles = await listDriveNotebooks(token, driveFolders);
        for (const rf of remoteFiles) {
          try {
            const nbId = rf.name.replace(/\.inote\.json$/, '');
            const local = get().notebooks.find((n) => n.id === nbId);
            const remoteTs = Date.parse(rf.modifiedTime);

            if (!local) {
              const downloaded = await downloadNotebookFromDrive(token, rf.id);
              downloaded.driveModifiedTime = rf.modifiedTime;
              downloaded.syncedUpdatedAt = downloaded.updatedAt;
              dirtyNotebookIds.delete(downloaded.id);
              await storage.saveNotebook(downloaded);
              set((s) => ({
                notebooks: s.notebooks.some((n) => n.id === downloaded.id)
                  ? s.notebooks
                  : [downloaded, ...s.notebooks],
              }));
              manifestChanged = true;
            } else {
              const lastSyncTs = local.driveModifiedTime ? Date.parse(local.driveModifiedTime) : 0;
              const localModified =
                dirtyNotebookIds.has(local.id) ||
                (local.syncedUpdatedAt ?? 0) < local.updatedAt ||
                (lastSyncTs > 0 && local.updatedAt > lastSyncTs + 5000);
              const remoteModified =
                rf.modifiedTime !== local.driveModifiedTime && remoteTs > lastSyncTs + 5000;

              if (localModified && remoteModified && !skipConflictIds.has(local.id)) {
                const remoteNb = await downloadNotebookFromDrive(token, rf.id);
                if (!queuedConflicts.some((c) => c.notebookId === local.id)) {
                  queuedConflicts.push({
                    notebookId: local.id,
                    notebookTitle: local.title,
                    localUpdatedAt: local.updatedAt,
                    remoteModifiedTime: rf.modifiedTime,
                    remoteNotebook: remoteNb,
                  });
                }
              } else if (!localModified && (remoteModified || (!local.driveFileId && remoteTs > local.updatedAt))) {
                const remoteNb = await downloadNotebookFromDrive(token, rf.id);
                const merged: Notebook = {
                  ...remoteNb,
                  driveFileId: rf.id,
                  driveModifiedTime: rf.modifiedTime,
                  syncedUpdatedAt: remoteNb.updatedAt,
                };
                dirtyNotebookIds.delete(merged.id);
                await storage.saveNotebook(merged);
                set((s) => ({ notebooks: s.notebooks.map((n) => (n.id === merged.id ? merged : n)) }));
                manifestChanged = true;
              }
            }
          } catch (noteErr) {
            if (noteErr instanceof Error && noteErr.message === 'DRIVE_AUTH_EXPIRED') throw noteErr;
            failedCount++;
            console.error('Failed pulling Drive notebook', rf.name, noteErr);
          }
        }
      }

      const conflictIds = new Set(queuedConflicts.map((c) => c.notebookId));
      const candidateIds = get().notebooks.map((n) => n.id);
      let uploadedCount = 0;

      for (const nbId of candidateIds) {
        if (conflictIds.has(nbId)) continue;
        if (inFlightDriveUploads.has(nbId)) {
          await inFlightDriveUploads.get(nbId);
        }
        const nb = get().notebooks.find((n) => n.id === nbId);
        if (!nb || !notebookNeedsSync(nb)) continue;

        const runUpload = (async () => {
          try {
            // Double-check remote modifiedTime right before upload so concurrent edits aren't silently clobbered
            if (nb.driveFileId && !skipConflictIds.has(nb.id)) {
              const meta = await getDriveFileMeta(token, nb.driveFileId);
              if (meta?.modifiedTime && !meta.trashed) {
                const lastSyncTs = nb.driveModifiedTime ? Date.parse(nb.driveModifiedTime) : 0;
                const remoteTs = Date.parse(meta.modifiedTime);
                if (meta.modifiedTime !== nb.driveModifiedTime && remoteTs > lastSyncTs + 5000) {
                  const remoteNb = await downloadNotebookFromDrive(token, nb.driveFileId);
                  queuedConflicts.push({
                    notebookId: nb.id,
                    notebookTitle: nb.title,
                    localUpdatedAt: nb.updatedAt,
                    remoteModifiedTime: meta.modifiedTime,
                    remoteNotebook: remoteNb,
                  });
                  return;
                }
              }
            }
            skipConflictIds.delete(nb.id);

            const snapshotUpdatedAt = nb.updatedAt;
            const res = await uploadNotebookToDrive(token, driveFolders, nb);
            const cur = get().notebooks.find((n) => n.id === nbId);
            if (!cur) return;
            const merged = overlayDriveIds(cur, snapshotUpdatedAt, res);
            if (cur.updatedAt === snapshotUpdatedAt) {
              dirtyNotebookIds.delete(nbId);
            }
            await storage.saveNotebook(merged);
            set((s) => ({ notebooks: s.notebooks.map((n) => (n.id === nbId ? merged : n)) }));
            uploadedCount++;
            manifestChanged = true;
          } catch (noteErr) {
            if (noteErr instanceof Error && noteErr.message === 'DRIVE_AUTH_EXPIRED') throw noteErr;
            failedCount++;
            console.error('Failed uploading Drive notebook', nbId, noteErr);
          }
        })();

        inFlightDriveUploads.set(nbId, runUpload);
        try {
          await runUpload;
        } finally {
          inFlightDriveUploads.delete(nbId);
        }
      }

      if (manifestChanged || uploadedCount > 0 || manifestDirty) {
        const latestList = get().notebooks;
        const manifest: DriveManifest = {
          version: 1,
          updatedAt: Date.now(),
          folders: get().folders,
          studySets: get().studySets,
          deletedFolders: deletedFoldersCache,
          deletedStudySets: deletedStudySetsCache,
          notebookIndex: latestList
            .filter((n) => Boolean(n.driveFileId))
            .map((n) => ({
              id: n.id,
              title: n.title,
              driveFileId: n.driveFileId!,
              updatedAt: n.updatedAt,
              trashed: n.trashed,
            })),
        };
        await uploadManifestToDrive(token, driveFolders, manifest);
        manifestDirty = false;
      }

      const nextStatus: SyncStatus =
        queuedConflicts.length > 0 ? 'pending' : failedCount > 0 ? 'error' : 'synced';
      const msg =
        queuedConflicts.length > 0
          ? `${queuedConflicts.length} conflict${queuedConflicts.length === 1 ? '' : 's'} need review`
          : failedCount > 0
            ? `Synced ${uploadedCount}; ${failedCount} note${failedCount === 1 ? '' : 's'} failed`
            : uploadedCount > 0
              ? `Synced ${uploadedCount} updated note${uploadedCount === 1 ? '' : 's'}`
              : 'All notes up to date with Google Drive';

      set({
        syncConflicts: queuedConflicts,
        syncConflict: queuedConflicts[0] ?? null,
        syncStatus: nextStatus,
        syncMessage: msg,
        lastSyncedAt: Date.now(),
      });
      if (queuedConflicts.length > 0) {
        get().toast(msg, 'info');
      } else if (failedCount > 0) {
        get().toast(msg, 'error');
      } else {
        get().toast(uploadedCount > 0 ? `Synced ${uploadedCount} note${uploadedCount === 1 ? '' : 's'} with Drive` : 'Drive is up to date', 'success');
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
        clearAccessToken();
        set({ driveAccessToken: null, syncStatus: 'error', syncMessage: 'Drive token expired — please reconnect' });
      } else {
        set({ syncStatus: 'error', syncMessage: err instanceof Error ? err.message : 'Sync failed' });
      }
      get().toast(`Drive sync issue: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
    }
  },

  resolveConflict: async (choice) => {
    const queue = get().syncConflicts;
    const conflict = queue[0];
    if (!conflict) return;
    const remaining = queue.slice(1);
    const local = get().notebooks.find((n) => n.id === conflict.notebookId);
    set({ syncConflicts: remaining, syncConflict: remaining[0] ?? null });
    if (!local) return;

    if (choice === 'remote') {
      const merged: Notebook = {
        ...conflict.remoteNotebook,
        driveModifiedTime: conflict.remoteModifiedTime,
        syncedUpdatedAt: conflict.remoteNotebook.updatedAt,
      };
      dirtyNotebookIds.delete(merged.id);
      await storage.saveNotebook(merged);
      set((s) => ({ notebooks: s.notebooks.map((n) => (n.id === merged.id ? merged : n)) }));
      get().toast(`Loaded Drive version of "${merged.title}"`, 'info');
    } else if (choice === 'both') {
      const copy = await cloneNotebookWithFreshAssets(local, `${local.title} (Local Copy)`);
      const mergedRemote: Notebook = {
        ...conflict.remoteNotebook,
        driveModifiedTime: conflict.remoteModifiedTime,
        syncedUpdatedAt: conflict.remoteNotebook.updatedAt,
      };
      dirtyNotebookIds.add(copy.id);
      dirtyNotebookIds.delete(mergedRemote.id);
      await storage.saveNotebook(copy);
      await storage.saveNotebook(mergedRemote);
      set((s) => ({
        notebooks: [copy, ...s.notebooks.map((n) => (n.id === mergedRemote.id ? mergedRemote : n))],
      }));
      get().toast('Kept both versions', 'success');
    } else {
      // Keep Local: mark dirty + bypass one remote modifiedTime conflict check so local actually uploads!
      const forcedLocal: Notebook = {
        ...local,
        driveModifiedTime: conflict.remoteModifiedTime,
        syncedUpdatedAt: 0,
      };
      dirtyNotebookIds.add(forcedLocal.id);
      skipConflictIds.add(forcedLocal.id);
      await storage.saveNotebook(forcedLocal);
      set((s) => ({ notebooks: s.notebooks.map((n) => (n.id === forcedLocal.id ? forcedLocal : n)) }));
      get().toast('Keeping local version — uploading to Drive…', 'info');
    }
    if (remaining.length === 0) {
      await get().syncAllWithDrive(false);
    }
  },
}));
