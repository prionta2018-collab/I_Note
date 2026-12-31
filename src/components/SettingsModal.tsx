import React, { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  Database,
  HardDrive,
  LogOut,
  Monitor,
  Moon,
  RefreshCw,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { getDriveQuota } from '../lib/googleDrive';
import { storage } from '../lib/storage';
import { formatBytes } from '../lib/id';
import type { ToolbarDock } from '../types';

export const SettingsModal: React.FC = () => {
  const {
    activeModal,
    setModal,
    settings,
    tools,
    cloudUser,
    driveAccessToken,
    syncStatus,
    syncMessage,
    lastSyncedAt,
    notebooks,
    folders,
    studySets,
    updateSettings,
    updateTools,
    connectFirebaseGoogle,
    disconnectCloud,
    syncAllWithDrive,
    importBackupJson,
    toast,
  } = useAppStore();

  const [tab, setTab] = useState<'general' | 'cloud' | 'ai' | 'data'>('cloud');
  const [storageStats, setStorageStats] = useState<{ usageBytes: number; quotaBytes: number; blobCount: number } | null>(null);
  const [driveQuota, setDriveQuota] = useState<{ usage: number; limit: number } | null>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeModal !== 'settings') return;
    void storage.getStorageEstimate().then(setStorageStats);
    if (driveAccessToken) {
      void getDriveQuota(driveAccessToken).then(setDriveQuota);
    } else {
      setDriveQuota(null);
    }
  }, [activeModal, driveAccessToken]);

  if (activeModal !== 'settings') return null;

  const exportFullZipBackup = async () => {
    try {
      toast('Building portable .zip backup…', 'info');
      const { exportWorkspaceToZip } = await import('../lib/backupZip');
      const blob = await exportWorkspaceToZip({ notebooks, folders, studySets });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `I_Note_Full_Backup_${new Date().toISOString().slice(0, 10)}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Portable .zip backup downloaded (includes PDFs, audio & images)', 'success');
    } catch (err) {
      toast(`Backup failed: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
    }
  };

  const exportFullBackup = () => {
    const payload = { version: 1, exportedAt: Date.now(), notebooks, folders, studySets };
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `I_Note_Metadata_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Metadata JSON backup downloaded', 'success');
  };

  const drivePct =
    driveQuota && driveQuota.limit > 0
      ? Math.min(100, Math.round((driveQuota.usage / driveQuota.limit) * 100))
      : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm animate-fade-in-up">
      <div className="w-full max-w-xl max-h-[88vh] flex flex-col bg-paper-50 dark:bg-studio-surface rounded-3xl border border-black/10 dark:border-white/10 shadow-popover overflow-hidden">
        <div className="px-6 py-4 flex items-center justify-between border-b border-black/8 dark:border-white/8">
          <h2 className="text-lg font-bold tracking-tight">Settings</h2>
          <button onClick={() => setModal(null)} className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pt-3 flex gap-1.5 border-b border-black/6 dark:border-white/6 pb-3 overflow-x-auto thin-scroll">
          {[
            { id: 'cloud' as const, label: 'Google Drive', icon: Cloud },
            { id: 'general' as const, label: 'iPad & Appearance', icon: Monitor },
            { id: 'ai' as const, label: 'AI Assistant', icon: Sparkles },
            { id: 'data' as const, label: 'Storage & Backup', icon: Database },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                  tab === t.id ? 'bg-studio-accent text-white' : 'bg-black/5 dark:bg-white/8 text-ink-muted'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll p-6 space-y-5 text-xs">
          {tab === 'cloud' && (
            <div className="space-y-4">
              <div className="p-5 rounded-2xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold flex items-center gap-2">
                      <HardDrive className="w-4 h-4 text-studio-accent" />
                      Google Drive Storage
                    </div>
                    <p className="text-ink-subtle mt-1 leading-relaxed">
                      Connect your personal Google Drive to store notes, PDFs, audio &amp; images inside{' '}
                      <code className="font-mono text-[11px]">My Drive/I_Note/</code> — keeping everything private and freeing up device storage.
                    </p>
                  </div>
                  <span
                    className={`shrink-0 px-2.5 py-1 rounded-full font-semibold ${
                      driveAccessToken
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-black/6 dark:bg-white/10 text-ink-muted'
                    }`}
                  >
                    {driveAccessToken ? syncStatus.toUpperCase() : 'LOCAL'}
                  </span>
                </div>

                {driveQuota && driveQuota.limit > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex justify-between text-[11px] text-ink-muted">
                      <span>Google Drive Usage</span>
                      <span className="font-mono tabular-nums">
                        {formatBytes(driveQuota.usage)} / {formatBytes(driveQuota.limit)} ({drivePct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-studio-accent transition-all duration-300"
                        style={{ width: `${drivePct}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="text-[11px] text-ink-muted">{syncMessage}</div>
                {lastSyncedAt && (
                  <div className="text-[11px] text-ink-subtle">
                    Last synced: {new Date(lastSyncedAt).toLocaleString()}
                  </div>
                )}

                {cloudUser ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-black/6 dark:border-white/8">
                    <div className="flex items-center gap-2">
                      {cloudUser.photoURL && <img src={cloudUser.photoURL} alt="" className="w-7 h-7 rounded-full" />}
                      <div>
                        <div className="font-semibold">{cloudUser.displayName}</div>
                        <div className="text-[10px] text-ink-subtle">{cloudUser.email}</div>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      {driveAccessToken ? (
                        <button
                          onClick={() => void syncAllWithDrive(true)}
                          className="px-3 py-1.5 rounded-xl bg-studio-accent text-white font-semibold flex items-center gap-1"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Sync Now
                        </button>
                      ) : (
                        <button
                          onClick={() => void connectFirebaseGoogle()}
                          className="px-3 py-1.5 rounded-xl bg-studio-accent text-white font-semibold"
                        >
                          Reconnect Drive
                        </button>
                      )}
                      <button
                        onClick={() => void disconnectCloud()}
                        className="px-3 py-1.5 rounded-xl bg-rose-500/10 text-rose-600 font-semibold flex items-center gap-1"
                      >
                        <LogOut className="w-3.5 h-3.5" /> Sign Out
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => void connectFirebaseGoogle()}
                    className="w-full py-2.5 rounded-xl bg-studio-accent hover:bg-studio-accent-hover text-white font-semibold flex items-center justify-center gap-2 transition"
                  >
                    <Cloud className="w-4 h-4" /> Connect Google Drive
                  </button>
                )}

                <label className="flex items-center gap-2 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.autoSaveDrive}
                    onChange={(e) => updateSettings({ autoSaveDrive: e.target.checked })}
                    className="accent-studio-accent"
                  />
                  <span>Auto-sync edits to Google Drive in the background</span>
                </label>

                <p className="text-[10.5px] text-ink-subtle pt-1 border-t border-black/6 dark:border-white/8">
                  Privacy: I_Note only accesses files it creates inside your <code className="font-mono">I_Note/</code> folder (minimal <code className="font-mono">drive.file</code> scope) and never reads your other Drive files.
                </p>
              </div>
            </div>
          )}

          {tab === 'general' && (
            <div className="space-y-5">
              <div>
                <label className="font-semibold text-ink-muted block mb-2">Appearance</label>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    { id: 'light', label: 'Light', icon: Sun },
                    { id: 'dark', label: 'Dark', icon: Moon },
                    { id: 'system', label: 'System', icon: Monitor },
                  ] as const).map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        onClick={() => updateSettings({ theme: item.id })}
                        className={`py-2.5 rounded-xl border flex items-center justify-center gap-2 font-semibold ${
                          settings.theme === item.id ? 'border-studio-accent bg-studio-accent-soft text-studio-accent' : 'border-black/10 dark:border-white/10'
                        }`}
                      >
                        <Icon className="w-4 h-4" /> {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="font-semibold text-ink-muted">Toolbar Position</label>
                  <span className="text-[10.5px] text-ink-subtle">You can also swipe the toolbar handle directly!</span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {(['top', 'bottom', 'left', 'right'] as ToolbarDock[]).map((d) => (
                    <button
                      key={d}
                      onClick={() => updateSettings({ toolbarDock: d, toolbarDockPinned: true })}
                      className={`py-2 rounded-xl border capitalize font-semibold ${
                        settings.toolbarDock === d ? 'border-studio-accent bg-studio-accent-soft text-studio-accent' : 'border-black/10 dark:border-white/10'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 space-y-3">
                <div className="font-bold">Apple Pencil (iPad) Optimization</div>
                <label className="flex items-center justify-between">
                  <span>Pencil Mode (fingers scroll &amp; zoom)</span>
                  <input
                    type="checkbox"
                    checked={tools.pencilOnlyMode}
                    onChange={(e) => updateTools({ pencilOnlyMode: e.target.checked })}
                    className="accent-studio-accent w-4 h-4"
                  />
                </label>
                <label className="flex items-center justify-between">
                  <span>Hold-to-Snap Smart Shapes</span>
                  <input
                    type="checkbox"
                    checked={tools.holdToSnap}
                    onChange={(e) => updateTools({ holdToSnap: e.target.checked })}
                    className="accent-studio-accent w-4 h-4"
                  />
                </label>
                <div className="flex items-center justify-between">
                  <span>Stylus Dynamics Mode</span>
                  <select
                    value={tools.pencilInputMode}
                    onChange={(e) => updateTools({ pencilInputMode: e.target.value as 'auto' | 'pressure' | 'velocity' })}
                    className="px-2.5 py-1.5 rounded-lg bg-paper-50 dark:bg-studio-surface border border-black/10 dark:border-white/10"
                  >
                    <option value="auto">Auto-Detect (Recommended)</option>
                    <option value="pressure">Pressure (Apple Pencil 1st Gen)</option>
                    <option value="velocity">Velocity + Tilt (Apple Pencil USB-C)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {tab === 'ai' && (
            <div className="p-4 rounded-2xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 space-y-3">
              <div className="font-bold text-sm">AI Study Assistant</div>
              <p className="text-ink-subtle leading-relaxed">
                Enter your Gemini API key to unlock Handwriting → Text OCR, Page Summaries, Step-by-Step Math Solver, Ask My Note, and Auto-Generated Study Flashcards. Your key stays strictly on this device.
              </p>
              <div>
                <label className="font-semibold text-ink-muted block mb-1">Gemini API Key</label>
                <input
                  type="password"
                  value={settings.geminiApiKey}
                  onChange={(e) => updateSettings({ geminiApiKey: e.target.value })}
                  placeholder="AIza…"
                  className="w-full px-3 py-2 rounded-xl bg-paper-50 dark:bg-studio-surface border border-black/10 dark:border-white/10 font-mono"
                />
              </div>
            </div>
          )}

          {tab === 'data' && (
            <div className="space-y-4">
              <input
                ref={backupInputRef}
                type="file"
                accept="application/json,.json,application/zip,.zip"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void importBackupJson(file);
                  e.target.value = '';
                }}
              />
              <div className="p-4 rounded-2xl bg-white dark:bg-studio-elevated border border-black/8 dark:border-white/8 space-y-2">
                <div className="font-bold text-sm">On-Device Offline Cache</div>
                <div className="grid grid-cols-3 gap-3 pt-2 text-center">
                  <div className="p-2.5 rounded-xl bg-paper-50 dark:bg-studio-surface">
                    <div className="text-lg font-bold tabular-nums">{notebooks.length}</div>
                    <div className="text-[10px] text-ink-subtle">Notebooks</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-paper-50 dark:bg-studio-surface">
                    <div className="text-lg font-bold tabular-nums">{storageStats?.blobCount ?? 0}</div>
                    <div className="text-[10px] text-ink-subtle">PDF/Audio/Assets</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-paper-50 dark:bg-studio-surface">
                    <div className="text-lg font-bold tabular-nums">
                      {storageStats ? formatBytes(storageStats.usageBytes) : '—'}
                    </div>
                    <div className="text-[10px] text-ink-subtle">Used</div>
                  </div>
                </div>
              </div>
              <div className="space-y-2">
                <button
                  onClick={() => void exportFullZipBackup()}
                  className="w-full py-2.5 rounded-xl bg-studio-accent hover:bg-studio-accent-hover text-white font-semibold"
                >
                  Download Portable Full Backup (.zip — includes PDFs, Audio &amp; Images)
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={exportFullBackup}
                    className="py-2 rounded-xl bg-white dark:bg-studio-elevated border border-black/10 dark:border-white/10 font-semibold"
                  >
                    Export Metadata (.json)
                  </button>
                  <button
                    onClick={() => backupInputRef.current?.click()}
                    className="py-2 rounded-xl bg-white dark:bg-studio-elevated border border-black/10 dark:border-white/10 font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" /> Restore Backup
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-ink-subtle">
                Tip for iPad: Open I_Note in Safari → Share → <strong>Add to Home Screen</strong> for the full-screen standalone app experience!
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
