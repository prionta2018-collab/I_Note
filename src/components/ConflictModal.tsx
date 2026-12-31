import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export const ConflictModal: React.FC = () => {
  const { syncConflict, syncConflicts, resolveConflict } = useAppStore();
  if (!syncConflict) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="w-full max-w-md bg-paper-50 dark:bg-studio-surface rounded-3xl p-6 shadow-popover border border-black/10 dark:border-white/10 space-y-4">
        <div className="flex items-center justify-between gap-2 text-amber-600 dark:text-amber-400">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5" />
            <h3 className="text-base font-bold">Google Drive Sync Conflict</h3>
          </div>
          {syncConflicts.length > 1 && (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15">
              1 of {syncConflicts.length}
            </span>
          )}
        </div>
        <p className="text-xs text-ink-muted dark:text-slate-300 leading-relaxed">
          <strong>"{syncConflict.notebookTitle}"</strong> was modified both on this iPad and in your Google Drive.
          <br />
          Local edit: {new Date(syncConflict.localUpdatedAt).toLocaleString()}
          <br />
          Drive edit: {new Date(syncConflict.remoteModifiedTime).toLocaleString()}
        </p>
        <div className="grid grid-cols-1 gap-2">
          <button
            onClick={() => void resolveConflict('local')}
            className="w-full py-2.5 rounded-xl bg-studio-accent text-white text-xs font-semibold"
          >
            Keep Local Version (Overwrite Drive)
          </button>
          <button
            onClick={() => void resolveConflict('remote')}
            className="w-full py-2.5 rounded-xl bg-white dark:bg-studio-elevated border border-black/10 dark:border-white/10 text-xs font-semibold"
          >
            Use Google Drive Version
          </button>
          <button
            onClick={() => void resolveConflict('both')}
            className="w-full py-2.5 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold"
          >
            Keep Both (Save Local as Copy)
          </button>
        </div>
      </div>
    </div>
  );
};
