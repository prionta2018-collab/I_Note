import type { CloudUser, Folder, Notebook, StudySet } from '../types';
import { DRIVE_FILE_SCOPE, saveAccessToken } from './firebase';
import { storage } from './storage';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';

export interface DriveFolderMap {
  root: string;
  notebooks: string;
  pdfs: string;
  audio: string;
  assets: string;
}

export interface SyncTombstone {
  id: string;
  deletedAt: number;
}

export interface DriveManifest {
  version: 1;
  updatedAt: number;
  folders: Folder[];
  studySets: StudySet[];
  deletedFolders?: SyncTombstone[];
  deletedStudySets?: SyncTombstone[];
  notebookIndex: Array<{
    id: string;
    title: string;
    driveFileId: string;
    updatedAt: number;
    trashed?: boolean;
  }>;
}

interface GoogleGisClient {
  accounts: {
    oauth2: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        callback: (resp: { access_token?: string; expires_in?: number; error?: string }) => void;
      }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
    };
  };
}

declare global {
  interface Window {
    google?: GoogleGisClient;
  }
}

/** Load Google Identity Services script dynamically for standalone Drive OAuth */
export async function loadGisScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return;
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector('script[data-inote-gis="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Identity Services')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.inoteGis = '1';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Identity Services script.'));
    document.head.appendChild(script);
  });
}

export async function signInWithStandaloneGoogleDrive(clientId: string): Promise<{
  user: CloudUser;
  accessToken: string;
}> {
  if (!clientId.trim()) {
    throw new Error('Google OAuth Client ID is required for standalone Google Drive sign-in.');
  }
  await loadGisScript();
  const accessToken = await new Promise<string>((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId.trim(),
      scope: `${DRIVE_FILE_SCOPE} https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email`,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error || 'Google Drive sign-in was cancelled.'));
          return;
        }
        saveAccessToken(resp.access_token, resp.expires_in ?? 3500);
        resolve(resp.access_token);
      },
    });
    client.requestAccessToken({ prompt: 'consent' });
  });

  // Fetch user profile
  const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const profile = profileRes.ok ? await profileRes.json() : {};

  return {
    accessToken,
    user: {
      uid: profile.sub || 'gdrive-user',
      email: profile.email || 'Google Drive Account',
      displayName: profile.name || profile.email || 'Google Drive User',
      photoURL: profile.picture,
      provider: 'gis',
    },
  };
}

async function driveFetch(url: string, token: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Drive API ${res.status}: ${text.slice(0, 200)}`);
  }
  return res;
}

async function findFolder(token: string, name: string, parentId?: string): Promise<string | null> {
  const parentClause = parentId ? ` and '${parentId}' in parents` : '';
  const q = `name = '${name.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false${parentClause}`;
  const res = await driveFetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5`,
    token
  );
  const data = await res.json();
  return data.files?.[0]?.id ?? null;
}

async function createFolder(token: string, name: string, parentId?: string): Promise<string> {
  const body: Record<string, unknown> = {
    name,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId) body.parents = [parentId];
  const res = await driveFetch(`${DRIVE_API}/files?fields=id`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  return data.id;
}

export async function ensureDriveFolders(token: string): Promise<DriveFolderMap> {
  const cached = (await storage.getDriveFolderIds()) as DriveFolderMap | null;
  if (cached?.root && cached?.notebooks && cached?.pdfs && cached?.audio && cached?.assets) {
    try {
      const checkRes = await driveFetch(`${DRIVE_API}/files/${cached.root}?fields=id,trashed`, token);
      const checkData = (await checkRes.json()) as { id?: string; trashed?: boolean };
      if (checkData.id && !checkData.trashed) {
        return cached;
      }
      // Root folder was trashed in Drive; drop cached IDs and recreate cleanly
      await storage.setDriveFolderIds(null);
    } catch {
      await storage.setDriveFolderIds(null);
    }
  }

  let root = await findFolder(token, 'I_Note');
  if (!root) root = await createFolder(token, 'I_Note');

  const [notebooks, pdfs, audio, assets] = await Promise.all([
    findFolder(token, 'notebooks', root).then((id) => id ?? createFolder(token, 'notebooks', root!)),
    findFolder(token, 'pdfs', root).then((id) => id ?? createFolder(token, 'pdfs', root!)),
    findFolder(token, 'audio', root).then((id) => id ?? createFolder(token, 'audio', root!)),
    findFolder(token, 'assets', root).then((id) => id ?? createFolder(token, 'assets', root!)),
  ]);

  const map: DriveFolderMap = { root, notebooks, pdfs, audio, assets };
  await storage.setDriveFolderIds(map as unknown as Record<string, string>);
  return map;
}

const RESUMABLE_THRESHOLD_BYTES = 5 * 1024 * 1024;

async function uploadResumable(
  token: string,
  metadata: Record<string, unknown>,
  content: Blob,
  existingFileId?: string
): Promise<{ id: string; modifiedTime?: string }> {
  const mime = content.type || 'application/octet-stream';
  const initUrl = existingFileId
    ? `${DRIVE_UPLOAD_API}/files/${existingFileId}?uploadType=resumable&fields=id,modifiedTime`
    : `${DRIVE_UPLOAD_API}/files?uploadType=resumable&fields=id,modifiedTime`;

  const initRes = await driveFetch(initUrl, token, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': mime,
      'X-Upload-Content-Length': String(content.size),
    },
    body: JSON.stringify(metadata),
  });
  const sessionUrl = initRes.headers.get('Location');
  if (!sessionUrl) {
    throw new Error('Drive resumable upload session did not return a Location header.');
  }
  const putRes = await fetch(sessionUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': mime,
      'Content-Length': String(content.size),
    },
    body: content,
  });
  if (putRes.status === 401) throw new Error('DRIVE_AUTH_EXPIRED');
  if (!putRes.ok) {
    const text = await putRes.text().catch(() => '');
    throw new Error(`Drive resumable PUT ${putRes.status}: ${text.slice(0, 200)}`);
  }
  return putRes.json();
}

async function uploadMultipart(
  token: string,
  metadata: Record<string, unknown>,
  content: Blob,
  existingFileId?: string
): Promise<{ id: string; modifiedTime?: string }> {
  if (content.size > RESUMABLE_THRESHOLD_BYTES) {
    return uploadResumable(token, metadata, content, existingFileId);
  }
  const boundary = `inote_boundary_${Date.now()}`;
  const mime = content.type || 'application/octet-stream';
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    `--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
    content,
    `\r\n--${boundary}--`,
  ]);

  const url = existingFileId
    ? `${DRIVE_UPLOAD_API}/files/${existingFileId}?uploadType=multipart&fields=id,modifiedTime`
    : `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,modifiedTime`;

  const res = await driveFetch(url, token, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  return res.json();
}

export async function getDriveFileMeta(
  token: string,
  fileId: string
): Promise<{ id: string; modifiedTime?: string; trashed?: boolean } | null> {
  try {
    const res = await driveFetch(`${DRIVE_API}/files/${fileId}?fields=id,modifiedTime,trashed`, token);
    return (await res.json()) as { id: string; modifiedTime?: string; trashed?: boolean };
  } catch (err) {
    if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') throw err;
    return null;
  }
}

export async function findFileByName(token: string, name: string, parentId: string): Promise<{ id: string; modifiedTime?: string } | null> {
  const q = `name = '${name.replace(/'/g, "\\'")}' and '${parentId}' in parents and trashed = false`;
  const res = await driveFetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name,modifiedTime)&pageSize=5`,
    token
  );
  const data = await res.json();
  return data.files?.[0] ?? null;
}

export async function uploadNotebookToDrive(
  token: string,
  folders: DriveFolderMap,
  notebook: Notebook
): Promise<{
  driveFileId: string;
  modifiedTime: string;
  pdfDriveFileId?: string;
  recordings: Notebook['recordings'];
  pages: Notebook['pages'];
}> {
  // Upload attached PDF once if missing driveFileId
  let pdfDriveFileId = notebook.pdfDriveFileId;
  if (notebook.pdfAssetKey && !pdfDriveFileId) {
    const pdfBlob = await storage.getBlob(notebook.pdfAssetKey);
    if (pdfBlob) {
      const uploadedPdf = await uploadMultipart(
        token,
        {
          name: `${notebook.id}.pdf`,
          parents: [folders.pdfs],
          mimeType: 'application/pdf',
        },
        pdfBlob
      );
      pdfDriveFileId = uploadedPdf.id;
    }
  }

  // Upload any un-synced audio recordings once
  const updatedRecordings: Notebook['recordings'] = [];
  for (const rec of notebook.recordings) {
    if (rec.driveFileId) {
      updatedRecordings.push(rec);
      continue;
    }
    const audioBlob = await storage.getBlob(`audio:${rec.id}`);
    if (audioBlob) {
      const ext = rec.mimeType.includes('mp4') ? 'm4a' : 'webm';
      const uploadedAudio = await uploadMultipart(
        token,
        {
          name: `${rec.id}.${ext}`,
          parents: [folders.audio],
          mimeType: rec.mimeType || 'audio/webm',
        },
        audioBlob
      );
      updatedRecordings.push({ ...rec, driveFileId: uploadedAudio.id });
    } else {
      updatedRecordings.push(rec);
    }
  }

  // Upload any non-inline image blobs stored in IndexedDB into folders.assets once
  const updatedPages: Notebook['pages'] = [];
  for (const pg of notebook.pages) {
    const updatedImages = [];
    for (const im of pg.images) {
      if (im.driveFileId || im.dataUrl || !im.assetKey.startsWith('img:')) {
        updatedImages.push(im);
        continue;
      }
      const imgBlob = await storage.getBlob(im.assetKey);
      if (imgBlob) {
        const ext = (imgBlob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
        const uploadedImg = await uploadMultipart(
          token,
          {
            name: `${im.id}.${ext}`,
            parents: [folders.assets],
            mimeType: imgBlob.type || 'image/png',
          },
          imgBlob
        );
        updatedImages.push({ ...im, driveFileId: uploadedImg.id });
      } else {
        updatedImages.push(im);
      }
    }
    updatedPages.push({ ...pg, images: updatedImages });
  }

  const payload: Notebook = {
    ...notebook,
    pdfDriveFileId,
    recordings: updatedRecordings,
    pages: updatedPages,
  };

  const jsonBlob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const existingId = notebook.driveFileId || (await findFileByName(token, `${notebook.id}.inote.json`, folders.notebooks))?.id;

  const metadata: Record<string, unknown> = existingId
    ? { name: `${notebook.id}.inote.json` }
    : { name: `${notebook.id}.inote.json`, parents: [folders.notebooks], mimeType: 'application/json' };

  const result = await uploadMultipart(token, metadata, jsonBlob, existingId);
  return {
    driveFileId: result.id,
    modifiedTime: result.modifiedTime || new Date().toISOString(),
    pdfDriveFileId,
    recordings: updatedRecordings,
    pages: updatedPages,
  };
}

export async function downloadNotebookFromDrive(token: string, driveFileId: string): Promise<Notebook> {
  const res = await driveFetch(`${DRIVE_API}/files/${driveFileId}?alt=media`, token);
  const data = (await res.json()) as Notebook;

  // Ensure PDF blob is cached locally if linked
  if (data.pdfAssetKey && data.pdfDriveFileId) {
    const existing = await storage.getBlob(data.pdfAssetKey);
    if (!existing) {
      const pdfRes = await driveFetch(`${DRIVE_API}/files/${data.pdfDriveFileId}?alt=media`, token);
      const pdfBlob = await pdfRes.blob();
      await storage.saveBlob(data.pdfAssetKey, pdfBlob, 'application/pdf');
    }
  }

  // Ensure any remote-backed image assets are cached locally
  for (const pg of data.pages ?? []) {
    for (const im of pg.images ?? []) {
      if (im.driveFileId && !im.dataUrl && im.assetKey) {
        const existing = await storage.getBlob(im.assetKey);
        if (!existing) {
          try {
            const imgBlob = await downloadDriveFileBlob(token, im.driveFileId);
            await storage.saveBlob(im.assetKey, imgBlob, imgBlob.type || 'image/png');
          } catch {
            // Non-fatal: continue downloading notebook metadata
          }
        }
      }
    }
  }

  return { ...data, driveFileId };
}

export async function downloadDriveFileBlob(token: string, driveFileId: string): Promise<Blob> {
  const res = await driveFetch(`${DRIVE_API}/files/${driveFileId}?alt=media`, token);
  return res.blob();
}

export async function uploadManifestToDrive(
  token: string,
  folders: DriveFolderMap,
  manifest: DriveManifest
): Promise<string> {
  let manifestId = await storage.getDriveManifestId();
  if (!manifestId) {
    manifestId = (await findFileByName(token, 'manifest.json', folders.root))?.id ?? null;
  }
  const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
  const metadata: Record<string, unknown> = manifestId
    ? { name: 'manifest.json' }
    : { name: 'manifest.json', parents: [folders.root], mimeType: 'application/json' };
  const result = await uploadMultipart(token, metadata, blob, manifestId ?? undefined);
  await storage.setDriveManifestId(result.id);
  return result.id;
}

export async function fetchManifestFromDrive(
  token: string,
  folders: DriveFolderMap
): Promise<DriveManifest | null> {
  const file = await findFileByName(token, 'manifest.json', folders.root);
  if (!file) return null;
  await storage.setDriveManifestId(file.id);
  const res = await driveFetch(`${DRIVE_API}/files/${file.id}?alt=media`, token);
  return (await res.json()) as DriveManifest;
}

export async function listDriveNotebooks(
  token: string,
  folders: DriveFolderMap
): Promise<Array<{ id: string; name: string; modifiedTime: string }>> {
  const q = `'${folders.notebooks}' in parents and trashed = false`;
  const all: Array<{ id: string; name: string; modifiedTime: string }> = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      q,
      fields: 'nextPageToken,files(id,name,modifiedTime)',
      pageSize: '100',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const res = await driveFetch(`${DRIVE_API}/files?${params.toString()}`, token);
    const data = (await res.json()) as {
      files?: Array<{ id: string; name: string; modifiedTime: string }>;
      nextPageToken?: string;
    };
    if (data.files?.length) all.push(...data.files);
    pageToken = data.nextPageToken;
  } while (pageToken);
  return all;
}

export async function trashDriveFile(token: string, fileId: string) {
  await driveFetch(`${DRIVE_API}/files/${fileId}`, token, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
}

export async function getDriveQuota(token: string): Promise<{ usage: number; limit: number } | null> {
  try {
    const res = await driveFetch(`${DRIVE_API}/about?fields=storageQuota`, token);
    const data = await res.json();
    const sq = data.storageQuota;
    return {
      usage: Number(sq?.usage || 0),
      limit: Number(sq?.limit || 0),
    };
  } catch {
    return null;
  }
}
