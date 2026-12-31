import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AppSettings, CustomSticker, Folder, Notebook, StudySet } from '../types';

interface INoteDB extends DBSchema {
  notebooks: {
    key: string;
    value: Notebook;
  };
  folders: {
    key: string;
    value: Folder;
  };
  studySets: {
    key: string;
    value: StudySet;
  };
  stickers: {
    key: string;
    value: CustomSticker;
  };
  blobs: {
    key: string;
    value: {
      key: string;
      blob: Blob;
      mimeType: string;
      updatedAt: number;
    };
  };
  meta: {
    key: string;
    value: unknown;
  };
}

let dbPromise: Promise<IDBPDatabase<INoteDB>> | null = null;

function getDB(): Promise<IDBPDatabase<INoteDB>> {
  if (!dbPromise) {
    dbPromise = openDB<INoteDB>('i-note-studio-db', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('notebooks')) db.createObjectStore('notebooks', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('folders')) db.createObjectStore('folders', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('studySets')) db.createObjectStore('studySets', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('stickers')) db.createObjectStore('stickers', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      },
    });
  }
  return dbPromise;
}

export const storage = {
  async loadAll() {
    const db = await getDB();
    const [notebooks, folders, studySets, stickers, settings, seeded] = await Promise.all([
      db.getAll('notebooks'),
      db.getAll('folders'),
      db.getAll('studySets'),
      db.getAll('stickers'),
      db.get('meta', 'settings') as Promise<AppSettings | undefined>,
      db.get('meta', 'seeded') as Promise<boolean | undefined>,
    ]);
    return { notebooks, folders, studySets, stickers, settings, seeded: Boolean(seeded) };
  },

  async saveNotebook(notebook: Notebook) {
    const db = await getDB();
    await db.put('notebooks', notebook);
  },

  async deleteNotebook(id: string) {
    const db = await getDB();
    await db.delete('notebooks', id);
  },

  async saveFolder(folder: Folder) {
    const db = await getDB();
    await db.put('folders', folder);
  },

  async deleteFolder(id: string) {
    const db = await getDB();
    await db.delete('folders', id);
  },

  async saveStudySet(set: StudySet) {
    const db = await getDB();
    await db.put('studySets', set);
  },

  async deleteStudySet(id: string) {
    const db = await getDB();
    await db.delete('studySets', id);
  },

  async saveSticker(sticker: CustomSticker) {
    const db = await getDB();
    await db.put('stickers', sticker);
  },

  async deleteSticker(id: string) {
    const db = await getDB();
    await db.delete('stickers', id);
  },

  async saveSettings(settings: AppSettings) {
    const db = await getDB();
    await db.put('meta', settings, 'settings');
  },

  async markSeeded() {
    const db = await getDB();
    await db.put('meta', true, 'seeded');
  },

  async saveBlob(key: string, blob: Blob, mimeType?: string) {
    const db = await getDB();
    await db.put('blobs', {
      key,
      blob,
      mimeType: mimeType || blob.type || 'application/octet-stream',
      updatedAt: Date.now(),
    });
  },

  async getBlob(key: string): Promise<Blob | null> {
    const db = await getDB();
    const record = await db.get('blobs', key);
    return record?.blob ?? null;
  },

  async deleteBlob(key: string) {
    const db = await getDB();
    await db.delete('blobs', key);
  },

  async getDriveManifestId(): Promise<string | null> {
    const db = await getDB();
    const id = await db.get('meta', 'driveManifestId');
    return typeof id === 'string' ? id : null;
  },

  async setDriveManifestId(id: string | null) {
    const db = await getDB();
    if (id) await db.put('meta', id, 'driveManifestId');
    else await db.delete('meta', 'driveManifestId');
  },

  async getDriveFolderIds(): Promise<Record<string, string> | null> {
    const db = await getDB();
    const val = await db.get('meta', 'driveFolderIds');
    return (val as Record<string, string> | undefined) ?? null;
  },

  async setDriveFolderIds(ids: Record<string, string> | null) {
    const db = await getDB();
    if (ids) await db.put('meta', ids, 'driveFolderIds');
    else await db.delete('meta', 'driveFolderIds');
  },

  async getSyncTombstones(): Promise<{
    deletedFolders: Array<{ id: string; deletedAt: number }>;
    deletedStudySets: Array<{ id: string; deletedAt: number }>;
  }> {
    const db = await getDB();
    const val = (await db.get('meta', 'syncTombstones')) as
      | { deletedFolders?: Array<{ id: string; deletedAt: number }>; deletedStudySets?: Array<{ id: string; deletedAt: number }> }
      | undefined;
    return {
      deletedFolders: val?.deletedFolders ?? [],
      deletedStudySets: val?.deletedStudySets ?? [],
    };
  },

  async setSyncTombstones(tombstones: {
    deletedFolders: Array<{ id: string; deletedAt: number }>;
    deletedStudySets: Array<{ id: string; deletedAt: number }>;
  }) {
    const db = await getDB();
    await db.put('meta', tombstones, 'syncTombstones');
  },

  async getStorageEstimate(): Promise<{ usageBytes: number; quotaBytes: number; blobCount: number }> {
    const db = await getDB();
    const blobCount = await db.count('blobs');
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      return {
        usageBytes: est.usage ?? 0,
        quotaBytes: est.quota ?? 0,
        blobCount,
      };
    }
    return { usageBytes: 0, quotaBytes: 0, blobCount };
  },
};
