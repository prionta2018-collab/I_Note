import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import type { Folder, Notebook, StudySet } from '../types';
import { storage } from './storage';

/**
 * Lossless portable `.zip` workspace backup bundler (JSON metadata + PDFs + audio + images).
 */
export async function exportWorkspaceToZip(params: {
  notebooks: Notebook[];
  folders: Folder[];
  studySets: StudySet[];
}): Promise<Blob> {
  const files: Record<string, Uint8Array> = {};
  const blobManifest: Array<{ key: string; path: string; mimeType: string }> = [];

  const keys = new Set<string>();
  for (const nb of params.notebooks) {
    if (nb.pdfAssetKey) keys.add(nb.pdfAssetKey);
    for (const rec of nb.recordings) keys.add(`audio:${rec.id}`);
    for (const pg of nb.pages) {
      for (const im of pg.images) {
        if (im.assetKey && !im.dataUrl && im.assetKey.startsWith('img:')) {
          keys.add(im.assetKey);
        }
      }
    }
  }

  let idx = 0;
  for (const key of keys) {
    const blob = await storage.getBlob(key);
    if (!blob) continue;
    const ext = key.startsWith('pdf:')
      ? 'pdf'
      : key.startsWith('audio:')
        ? blob.type.includes('mp4') ? 'm4a' : 'webm'
        : (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
    const relPath = `blobs/${idx++}_${key.replace(/[^a-zA-Z0-9_-]/g, '_')}.${ext}`;
    files[relPath] = new Uint8Array(await blob.arrayBuffer());
    blobManifest.push({ key, path: relPath, mimeType: blob.type || 'application/octet-stream' });
  }

  const workspaceJson = {
    version: 2,
    exportedAt: Date.now(),
    notebooks: params.notebooks,
    folders: params.folders,
    studySets: params.studySets,
    blobManifest,
  };
  files['workspace.json'] = strToU8(JSON.stringify(workspaceJson));

  const zipped = zipSync(files, { level: 6 });
  return new Blob([zipped.buffer as ArrayBuffer], { type: 'application/zip' });
}

export async function importWorkspaceFromZip(file: File): Promise<{
  notebooks: Notebook[];
  folders: Folder[];
  studySets: StudySet[];
}> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const entries = unzipSync(bytes);
  const metaEntry = entries['workspace.json'];
  if (!metaEntry) {
    throw new Error('Archive does not contain workspace.json.');
  }
  const parsed = JSON.parse(strFromU8(metaEntry)) as {
    notebooks?: Notebook[];
    folders?: Folder[];
    studySets?: StudySet[];
    blobManifest?: Array<{ key: string; path: string; mimeType: string }>;
  };

  for (const item of parsed.blobManifest ?? []) {
    const data = entries[item.path];
    if (!data) continue;
    await storage.saveBlob(item.key, new Blob([data.buffer as ArrayBuffer], { type: item.mimeType }), item.mimeType);
  }
  for (const f of parsed.folders ?? []) await storage.saveFolder(f);
  for (const ss of parsed.studySets ?? []) await storage.saveStudySet(ss);
  for (const nb of parsed.notebooks ?? []) await storage.saveNotebook(nb);

  return {
    notebooks: parsed.notebooks ?? [],
    folders: parsed.folders ?? [],
    studySets: parsed.studySets ?? [],
  };
}
