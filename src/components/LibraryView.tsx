import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Clock,
  Cloud,
  CloudOff,
  Copy,
  FileText,
  FileUp,
  Folder as FolderIcon,
  FolderPlus,
  GraduationCap,
  Grid3X3,
  Hash,
  LayoutGrid,
  List,
  Menu,
  MoreVertical,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { COVER_STYLES } from '../lib/templates';
import { collectTagTree, formatRelativeTime } from '../lib/id';
import type { Notebook } from '../types';
import { StudySetsView } from './StudySetsView';
import { TemplatesGallery } from './TemplatesGallery';

const FOLDER_COLORS = ['#2F5AF0', '#10B981', '#F59E0B', '#E11D48', '#7C3AED', '#0EA5E9', '#64748B'];

export const LibraryView: React.FC = () => {
  const {
    notebooks,
    folders,
    libraryFilter,
    searchQuery,
    settings,
    syncStatus,
    cloudUser,
    driveAccessToken,
    setLibraryFilter,
    setSearchQuery,
    openNotebook,
    setModal,
    updateSettings,
    createFolder,
    deleteFolder,
    importPdfNotebook,
    importBackupJson,
    updateNotebookMeta,
    duplicateNotebook,
    trashNotebook,
    restoreNotebook,
    permanentlyDeleteNotebook,
    syncAllWithDrive,
  } = useAppStore();

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [folderColor, setFolderColor] = useState(FOLDER_COLORS[0]);
  const [menuNotebookId, setMenuNotebookId] = useState<string | null>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  const tagTree = useMemo(() => {
    const allTags: string[] = [];
    for (const nb of notebooks) {
      if (!nb.trashed) allTags.push(...nb.tags);
    }
    return collectTagTree(allTags);
  }, [notebooks]);

  const filteredNotebooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notebooks
      .filter((nb) => {
        if (libraryFilter.kind === 'trash') return Boolean(nb.trashed);
        if (nb.trashed) return false;
        if (libraryFilter.kind === 'favorites') return nb.favorite;
        if (libraryFilter.kind === 'folder') return nb.folderId === libraryFilter.folderId;
        if (libraryFilter.kind === 'tag') {
          return nb.tags.some((t) => t === libraryFilter.tag || t.startsWith(`${libraryFilter.tag}/`));
        }
        return true;
      })
      .filter((nb) => {
        if (!q) return true;
        if (nb.title.toLowerCase().includes(q)) return true;
        if (nb.tags.some((t) => t.toLowerCase().includes(q))) return true;
        if (nb.bookmarks.some((b) => b.title.toLowerCase().includes(q))) return true;
        return nb.pages.some((p) => p.texts.some((t) => t.text.toLowerCase().includes(q)));
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [notebooks, libraryFilter, searchQuery]);

  const activeCount = useMemo(() => notebooks.filter((n) => !n.trashed).length, [notebooks]);
  const favCount = useMemo(() => notebooks.filter((n) => !n.trashed && n.favorite).length, [notebooks]);
  const trashCount = useMemo(() => notebooks.filter((n) => n.trashed).length, [notebooks]);

  const currentHeading = useMemo(() => {
    if (searchQuery.trim()) return `Search: "${searchQuery.trim()}"`;
    switch (libraryFilter.kind) {
      case 'all': return 'All Notes';
      case 'recent': return 'Recent';
      case 'favorites': return 'Favorites';
      case 'folder': return folders.find((f) => f.id === libraryFilter.folderId)?.name ?? 'Folder';
      case 'tag': return `#${libraryFilter.tag}`;
      case 'study': return 'Study Sets';
      case 'templates': return 'Templates Gallery';
      case 'trash': return 'Trash';
    }
  }, [libraryFilter, folders, searchQuery]);

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderName.trim()) return;
    await createFolder(folderName, folderColor);
    setFolderName('');
    setNewFolderOpen(false);
  };

  const renderSyncPill = () => {
    if (driveAccessToken) {
      const label =
        syncStatus === 'syncing'
          ? 'Syncing…'
          : syncStatus === 'synced'
            ? 'Drive Synced'
            : syncStatus === 'error'
              ? 'Sync Issue'
              : syncStatus === 'offline'
                ? 'Offline'
                : 'Pending';
      return (
        <button
          onClick={() => void syncAllWithDrive(true)}
          className="shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition"
          title="Sync all notebooks with Google Drive"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
          <span className="hidden lg:inline">{label}</span>
        </button>
      );
    }
    return (
      <button
        onClick={() => setModal('settings')}
        className="shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium bg-ink/5 dark:bg-white/10 text-ink-muted dark:text-slate-300 hover:bg-ink/10 dark:hover:bg-white/15 transition"
        title="Connect Google Drive for cloud backup"
      >
        {navigator.onLine ? <Cloud className="w-3.5 h-3.5" /> : <CloudOff className="w-3.5 h-3.5" />}
        <span className="hidden lg:inline">{cloudUser ? 'Reconnect Drive' : 'Connect Drive'}</span>
      </button>
    );
  };

  const renderNotebookCard = (nb: Notebook) => {
    const cover = COVER_STYLES[nb.coverStyle] ?? COVER_STYLES.indigo;
    const isMenuOpen = menuNotebookId === nb.id;
    return (
      <div
        key={nb.id}
        className="group relative flex flex-col bg-white dark:bg-studio-surface rounded-2xl border border-black/5 dark:border-white/5 shadow-sm hover:shadow-paper transition-all duration-200 overflow-visible"
      >
        {/* Realistic iPad Notebook Cover */}
        <button
          onClick={() => openNotebook(nb.id)}
          className="relative w-full aspect-[3/4] rounded-t-2xl overflow-hidden text-left focus:outline-none focus:ring-2 focus:ring-studio-accent"
          style={{ background: cover.bg }}
        >
          {/* Spine shadow */}
          <div className="absolute inset-y-0 left-0 w-4" style={{ background: cover.spine }} />
          {/* Subtle top label band */}
          <div className="relative h-full p-5 pl-7 flex flex-col justify-between" style={{ color: cover.text }}>
            <div className="flex items-start justify-between gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-black/15 backdrop-blur-sm">
                {nb.type === 'pdf' ? 'PDF' : nb.type === 'whiteboard' ? 'Board' : 'Note'}
              </span>
              {nb.favorite && <Star className="w-4 h-4 fill-amber-300 text-amber-300 drop-shadow-sm" />}
            </div>

            <div>
              <div className="w-8 h-0.5 rounded-full mb-2.5 opacity-60" style={{ backgroundColor: cover.accent }} />
              <h3 className="font-semibold text-[15px] leading-snug line-clamp-3 drop-shadow-sm">
                {nb.title}
              </h3>
              <p className="mt-1.5 text-[11px] opacity-75 font-medium">
                {nb.type === 'whiteboard' ? 'Infinite Canvas' : `${nb.pages.length} page${nb.pages.length === 1 ? '' : 's'}`}
              </p>
            </div>
          </div>

          {/* Synced badge dot */}
          {nb.driveFileId && (
            <span
              className="absolute bottom-2.5 right-2.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-white/50"
              title="Synced to Google Drive"
            />
          )}
        </button>

        {/* Footer metadata */}
        <div className="p-3 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-ink dark:text-slate-100 truncate">{nb.title}</div>
            <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-ink-subtle dark:text-slate-400">
              <span>{formatRelativeTime(nb.updatedAt)}</span>
              {nb.tags[0] && (
                <span className="px-1.5 py-0.2 rounded bg-studio-accent-soft dark:bg-studio-accent/20 text-studio-accent dark:text-blue-300 text-[10px] font-medium truncate max-w-[90px]">
                  #{nb.tags[0]}
                </span>
              )}
            </div>
          </div>
          <button
            onClick={(e) => {
              e.stopPropagation();
              setMenuNotebookId(isMenuOpen ? null : nb.id);
            }}
            className="p-1.5 rounded-lg text-ink-muted hover:bg-black/5 dark:hover:bg-white/10 transition"
            aria-label="Notebook options"
          >
            <MoreVertical className="w-4 h-4" />
          </button>
        </div>

        {/* Context menu popover */}
        {isMenuOpen && (
          <>
            <div className="fixed inset-0 z-20" onClick={() => setMenuNotebookId(null)} />
            <div className="absolute left-2 right-2 bottom-12 z-40 min-w-[164px] py-1.5 rounded-xl bg-white dark:bg-studio-elevated border border-black/10 dark:border-white/10 shadow-popover text-sm animate-fade-in-up">
              {!nb.trashed ? (
                <>
                  <button
                    onClick={() => {
                      void updateNotebookMeta(nb.id, { favorite: !nb.favorite });
                      setMenuNotebookId(null);
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    <Star className={`w-4 h-4 ${nb.favorite ? 'fill-amber-400 text-amber-400' : ''}`} />
                    {nb.favorite ? 'Remove Favorite' : 'Add to Favorites'}
                  </button>
                  <button
                    onClick={() => {
                      const next = prompt('Rename notebook:', nb.title);
                      if (next?.trim()) void updateNotebookMeta(nb.id, { title: next.trim() });
                      setMenuNotebookId(null);
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    <FileText className="w-4 h-4" />
                    Rename
                  </button>
                  <button
                    onClick={() => {
                      void duplicateNotebook(nb.id);
                      setMenuNotebookId(null);
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    <Copy className="w-4 h-4" />
                    Duplicate
                  </button>
                  <div className="my-1 border-t border-black/5 dark:border-white/10" />
                  <button
                    onClick={() => {
                      void trashNotebook(nb.id);
                      setMenuNotebookId(null);
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2.5 text-left text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                  >
                    <Trash2 className="w-4 h-4" />
                    Move to Trash
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => {
                      void restoreNotebook(nb.id);
                      setMenuNotebookId(null);
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2.5 text-left text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/15"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Restore
                  </button>
                  <button
                    onClick={() => {
                      if (confirm(`Delete "${nb.title}" permanently?`)) {
                        void permanentlyDeleteNotebook(nb.id);
                      }
                      setMenuNotebookId(null);
                    }}
                    className="w-full px-3 py-2 flex items-center gap-2.5 text-left text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                  >
                    <Trash2 className="w-4 h-4" />
                    Delete Forever
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="flex h-full w-full bg-rt-sunk dark:bg-rt-dark safe-top safe-bottom">
      <input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            const folderId = libraryFilter.kind === 'folder' ? libraryFilter.folderId : null;
            void importPdfNotebook(file, folderId);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={jsonInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importBackupJson(file);
          e.target.value = '';
        }}
      />

      {/* Deep-Navy Sidebar (matching Research Trail shell) */}
      {sidebarOpen && (
        <aside className="w-60 lg:w-64 shrink-0 h-full bg-rt-navy dark:bg-rt-navy-dark text-[#EAF0F8] border-r border-white/10 flex flex-col safe-left">
          <div className="px-4 py-4 flex items-center justify-between border-b border-white/10">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-white/12 border border-white/15 flex items-center justify-center">
                <BookOpen className="w-4 h-4 text-[#AFC2F8]" />
              </div>
              <div>
                <h1 className="font-display text-[19px] font-bold tracking-tight leading-none text-white">I_Note</h1>
                <p className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-[#8F9EB5] mt-1">
                  iPad · Drive Storage
                </p>
              </div>
            </div>
            <button
              onClick={() => setModal('settings')}
              className="p-1.5 rounded-lg text-[#BAC6D7] hover:bg-white/10 hover:text-white transition"
              aria-label="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto navy-scroll px-3 py-4 space-y-6">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8F9EB5] px-2.5 mb-2">
                Library
              </div>
              <div className="space-y-1">
                {[
                  { key: 'all', label: 'All Notes', icon: BookOpen, color: '#AFC2F8', count: activeCount, filter: { kind: 'all' as const } },
                  { key: 'recent', label: 'Recent', icon: Clock, color: '#7FCFC8', count: Math.min(activeCount, 12), filter: { kind: 'recent' as const } },
                  { key: 'favorites', label: 'Favorites', icon: Star, color: '#EDB878', count: favCount, filter: { kind: 'favorites' as const } },
                  { key: 'study', label: 'Study Sets', icon: GraduationCap, color: '#C6B2F1', filter: { kind: 'study' as const } },
                  { key: 'templates', label: 'Templates', icon: Grid3X3, color: '#8FCDEB', filter: { kind: 'templates' as const } },
                  { key: 'trash', label: 'Trash', icon: Trash2, color: '#EEAABF', count: trashCount || undefined, filter: { kind: 'trash' as const } },
                ].map((item) => {
                  const Icon = item.icon;
                  const active = libraryFilter.kind === item.key;
                  return (
                    <button
                      key={item.key}
                      onClick={() => setLibraryFilter(item.filter)}
                      className={`w-full px-2 py-1.5 rounded-xl flex items-center justify-between text-[13.5px] transition ${
                        active
                          ? 'bg-white/12 text-white font-bold'
                          : 'text-[#DCE4F0] hover:bg-white/6'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span
                          className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition"
                          style={{
                            backgroundColor: active ? item.color : `${item.color}26`,
                            color: active ? '#0F2342' : item.color,
                          }}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                        {item.label}
                      </span>
                      {item.count !== undefined && (
                        <span className={`font-mono text-[11px] tabular-nums ${active ? 'text-white/85' : 'text-[#8F9EB5]'}`}>
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Folders */}
            <div>
              <div className="px-2.5 mb-2 flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8F9EB5]">Folders</span>
                <button
                  onClick={() => setNewFolderOpen((v) => !v)}
                  className="p-1 rounded-md text-[#8F9EB5] hover:text-white hover:bg-white/10"
                  title="New folder"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                </button>
              </div>
              {newFolderOpen && (
                <form onSubmit={handleCreateFolder} className="px-1.5 mb-2.5 space-y-2 animate-fade-in-up">
                  <input
                    autoFocus
                    value={folderName}
                    onChange={(e) => setFolderName(e.target.value)}
                    placeholder="Folder name…"
                    className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white/10 text-white placeholder:text-white/45 border border-white/15 outline-none focus:ring-2 focus:ring-[#AFC2F8]"
                  />
                  <div className="flex items-center justify-between">
                    <div className="flex gap-1">
                      {FOLDER_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setFolderColor(c)}
                          className={`w-4 h-4 rounded-full ${folderColor === c ? 'ring-2 ring-offset-1 ring-offset-[#0F2342] ring-white' : ''}`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                    <button
                      type="submit"
                      className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-[#AFC2F8] text-[#0F2342]"
                    >
                      Add
                    </button>
                  </div>
                </form>
              )}
              <div className="space-y-0.5">
                {folders.map((folder) => {
                  const active = libraryFilter.kind === 'folder' && libraryFilter.folderId === folder.id;
                  const count = notebooks.filter((n) => !n.trashed && n.folderId === folder.id).length;
                  return (
                    <div
                      key={folder.id}
                      className={`group flex items-center justify-between px-2.5 py-1.5 rounded-xl text-[13px] cursor-pointer transition ${
                        active ? 'bg-white/12 text-white font-bold' : 'text-[#DCE4F0] hover:bg-white/6'
                      }`}
                      onClick={() => setLibraryFilter({ kind: 'folder', folderId: folder.id })}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <FolderIcon className="w-4 h-4 shrink-0" style={{ color: folder.color }} />
                        <span className="truncate">{folder.name}</span>
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="font-mono text-[11px] text-[#8F9EB5] tabular-nums">{count}</span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirm(`Delete folder "${folder.name}"? Notes inside will stay in All Notes.`)) {
                              void deleteFolder(folder.id);
                            }
                          }}
                          className="opacity-0 group-hover:opacity-100 p-0.5 text-[#8F9EB5] hover:text-rose-300 transition"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Nested Tags */}
            {tagTree.length > 0 && (
              <div>
                <div className="px-2.5 mb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#8F9EB5]">
                  Tags
                </div>
                <div className="space-y-0.5">
                  {tagTree.map((item) => {
                    const active = libraryFilter.kind === 'tag' && libraryFilter.tag === item.tag;
                    return (
                      <button
                        key={item.tag}
                        onClick={() => setLibraryFilter({ kind: 'tag', tag: item.tag })}
                        style={{ paddingLeft: `${10 + item.depth * 14}px` }}
                        className={`w-full pr-2.5 py-1.5 rounded-xl flex items-center gap-1.5 text-[12.5px] transition ${
                          active ? 'bg-white/12 text-[#AFC2F8] font-bold' : 'text-[#BAC6D7] hover:bg-white/6'
                        }`}
                      >
                        <Hash className="w-3.5 h-3.5 opacity-60 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </nav>

          {/* Bottom user / import actions */}
          <div className="p-3 border-t border-white/10 space-y-2 bg-black/15">
            <button
              onClick={() => jsonInputRef.current?.click()}
              className="w-full px-3 py-2 rounded-xl flex items-center gap-2 text-xs font-medium text-[#BAC6D7] hover:bg-white/8 hover:text-white transition"
            >
              <Upload className="w-3.5 h-3.5" />
              Import .inote.json Backup
            </button>
            {cloudUser && (
              <div className="px-3 py-2 flex items-center gap-2 rounded-xl bg-white/6 border border-white/10">
                {cloudUser.photoURL ? (
                  <img src={cloudUser.photoURL} alt="" className="w-7 h-7 rounded-full ring-1 ring-white/20" />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-[#AFC2F8] text-[#0F2342] text-[11px] font-bold flex items-center justify-center">
                    {cloudUser.displayName[0]}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-[11.5px] font-bold text-white truncate">{cloudUser.displayName}</div>
                  <div className="text-[10px] text-[#8F9EB5] truncate">{cloudUser.email}</div>
                </div>
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Main Content */}
      <main className="flex-1 h-full flex flex-col min-w-0 safe-right bg-rt-sunk dark:bg-rt-dark">
        {/* Top bar with Research-Trail grid banner feel */}
        <header className="px-4 sm:px-6 py-4 flex items-center justify-between gap-3 border-b border-rt-line dark:border-rt-line-dark rt-hero-grid">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen((v) => !v)}
              className="p-2 rounded-xl hover:bg-black/6 dark:hover:bg-white/10 text-ink-muted dark:text-slate-300"
              aria-label="Toggle sidebar"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-subtle dark:text-slate-400 hidden sm:block">
                iPad Workspace · {driveAccessToken ? 'Drive Connected' : 'Local Storage'}
              </div>
              <h2 className="font-display text-xl font-bold tracking-tight truncate">{currentHeading}</h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {libraryFilter.kind !== 'study' && libraryFilter.kind !== 'templates' && (
              <div className="relative hidden xl:block">
                <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search notes, text, #tags…"
                  className="w-56 2xl:w-64 pl-9 pr-3 py-1.5 rounded-xl text-xs bg-white dark:bg-rt-surface border border-rt-line dark:border-rt-line-dark outline-none focus:ring-2 focus:ring-rt-accent dark:focus:ring-rt-accent-dark"
                />
              </div>
            )}
            {renderSyncPill()}
            <button
              onClick={() => pdfInputRef.current?.click()}
              className="shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-white dark:bg-rt-surface border border-paper-300 dark:border-rt-line-dark hover:border-rt-accent dark:hover:border-rt-accent-dark transition"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Import PDF</span>
            </button>
            <button
              onClick={() => setModal('new-notebook')}
              className="shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-rt-accent hover:bg-studio-accent-hover dark:bg-rt-accent-dark dark:text-rt-navy text-white shadow-sm transition"
            >
              <Plus className="w-4 h-4" />
              <span>New Note</span>
            </button>
          </div>
        </header>

        {/* View body */}
        <div className="flex-1 overflow-y-auto thin-scroll p-4 sm:p-6">
          {libraryFilter.kind !== 'study' && libraryFilter.kind !== 'templates' && (
            <div className="relative xl:hidden mb-4">
              <Search className="w-4 h-4 text-ink-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search notes, text, #tags…"
                className="w-full pl-10 pr-4 py-2 rounded-full text-xs bg-white dark:bg-studio-surface border border-black/8 dark:border-white/10 outline-none focus:ring-2 focus:ring-studio-accent"
              />
            </div>
          )}
          {libraryFilter.kind === 'study' ? (
            <StudySetsView />
          ) : libraryFilter.kind === 'templates' ? (
            <TemplatesGallery />
          ) : (
            <>
              <div className="flex items-center justify-between mb-4">
                <p className="text-xs text-ink-subtle font-medium">
                  {filteredNotebooks.length} item{filteredNotebooks.length === 1 ? '' : 's'}
                </p>
                <div className="flex items-center gap-1 bg-white dark:bg-studio-surface p-0.5 rounded-lg border border-black/8 dark:border-white/10">
                  <button
                    onClick={() => updateSettings({ showGridView: true })}
                    className={`p-1.5 rounded-md ${settings.showGridView ? 'bg-studio-accent text-white' : 'text-ink-muted'}`}
                    aria-label="Grid view"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => updateSettings({ showGridView: false })}
                    className={`p-1.5 rounded-md ${!settings.showGridView ? 'bg-studio-accent text-white' : 'text-ink-muted'}`}
                    aria-label="List view"
                  >
                    <List className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {filteredNotebooks.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-center">
                  <div className="w-16 h-16 rounded-2xl bg-studio-accent-soft dark:bg-studio-accent/15 flex items-center justify-center mb-4">
                    <BookOpen className="w-8 h-8 text-studio-accent" />
                  </div>
                  <h3 className="text-base font-semibold">No notes here yet</h3>
                  <p className="text-sm text-ink-subtle mt-1 max-w-sm">
                    Create a notebook, start an infinite whiteboard, or import a PDF to annotate with your Apple Pencil.
                  </p>
                  <div className="flex gap-2.5 mt-5">
                    <button
                      onClick={() => setModal('new-notebook')}
                      className="px-4 py-2 rounded-full text-sm font-semibold bg-studio-accent text-white shadow-sm hover:bg-studio-accent-hover transition"
                    >
                      Create Notebook
                    </button>
                    <button
                      onClick={() => pdfInputRef.current?.click()}
                      className="px-4 py-2 rounded-full text-sm font-semibold bg-white dark:bg-studio-surface border border-black/10 dark:border-white/10"
                    >
                      Import PDF
                    </button>
                  </div>
                </div>
              ) : settings.showGridView ? (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(172px,1fr))] gap-4 sm:gap-5">
                  {filteredNotebooks.map(renderNotebookCard)}
                </div>
              ) : (
                <div className="bg-white dark:bg-studio-surface rounded-2xl border border-black/8 dark:border-white/8 divide-y divide-black/5 dark:divide-white/5 overflow-hidden">
                  {filteredNotebooks.map((nb) => {
                    const cover = COVER_STYLES[nb.coverStyle] ?? COVER_STYLES.indigo;
                    return (
                      <button
                        key={nb.id}
                        onClick={() => openNotebook(nb.id)}
                        className="w-full px-4 py-3 flex items-center gap-3.5 text-left hover:bg-black/3 dark:hover:bg-white/5 transition"
                      >
                        <div className="w-8 h-10 rounded-md shrink-0 shadow-sm" style={{ background: cover.bg }} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold truncate">{nb.title}</span>
                            {nb.favorite && <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />}
                            {nb.driveFileId && <span className="w-2 h-2 rounded-full bg-emerald-400" title="Synced" />}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 text-xs text-ink-subtle">
                            <span className="uppercase text-[10px] font-semibold">{nb.type}</span>
                            <span>·</span>
                            <span>{nb.type === 'whiteboard' ? 'Infinite' : `${nb.pages.length} pages`}</span>
                            <span>·</span>
                            <span>{formatRelativeTime(nb.updatedAt)}</span>
                          </div>
                        </div>
                        <div className="hidden sm:flex gap-1.5">
                          {nb.tags.slice(0, 3).map((t) => (
                            <span
                              key={t}
                              className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-studio-accent-soft dark:bg-studio-accent/20 text-studio-accent dark:text-blue-300"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
};
