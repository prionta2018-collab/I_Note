import { makeId } from './id';
import { storage } from './storage';
import { useAppStore } from '../store/useAppStore';

let activeRecorder: MediaRecorder | null = null;
let activeStream: MediaStream | null = null;
let activeChunks: Blob[] = [];
let activeTimer: ReturnType<typeof setInterval> | null = null;
let activeRecId: string | null = null;
let activePageId: string | null = null;
let activeNotebookId: string | null = null;
let activeMime = 'audio/webm';
let lastTickMs = 0;

function cleanupStreamAndTimer() {
  if (activeTimer) {
    clearInterval(activeTimer);
    activeTimer = null;
  }
  if (activeStream) {
    activeStream.getTracks().forEach((t) => t.stop());
    activeStream = null;
  }
  activeRecorder = null;
  activeChunks = [];
  activeRecId = null;
  activePageId = null;
  activeNotebookId = null;
}

export async function startLectureRecording(notebookId: string, pageId: string, existingCount: number) {
  if (activeRecorder) {
    throw new Error('A recording is already in progress.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const preferredMime = MediaRecorder.isTypeSupported('audio/mp4')
    ? 'audio/mp4'
    : MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : '';
  const rec = new MediaRecorder(stream, preferredMime ? { mimeType: preferredMime } : undefined);
  const recId = makeId('aud');
  activeRecorder = rec;
  activeStream = stream;
  activeChunks = [];
  activeRecId = recId;
  activePageId = pageId;
  activeNotebookId = notebookId;
  activeMime = rec.mimeType || preferredMime || 'audio/webm';
  lastTickMs = Date.now();

  rec.ondataavailable = (e) => {
    if (e.data.size > 0) activeChunks.push(e.data);
  };

  rec.onstop = async () => {
    const savedId = activeRecId;
    const savedNbId = activeNotebookId;
    const savedPageId = activePageId;
    const savedMime = rec.mimeType || activeMime;
    const savedChunks = [...activeChunks];
    const durationMs = useAppStore.getState().recording.elapsedMs;

    cleanupStreamAndTimer();

    if (savedId && savedNbId && savedPageId && savedChunks.length > 0) {
      const blob = new Blob(savedChunks, { type: savedMime });
      await storage.saveBlob(`audio:${savedId}`, blob, savedMime);
      const nb = useAppStore.getState().notebooks.find((n) => n.id === savedNbId);
      if (nb) {
        await useAppStore.getState().updateNotebookMeta(savedNbId, {
          recordings: [
            ...nb.recordings,
            {
              id: savedId,
              name: `Lecture ${Math.max(existingCount, nb.recordings.length) + 1}`,
              mimeType: savedMime,
              durationMs,
              createdAt: Date.now(),
              pageId: savedPageId,
            },
          ],
        });
      }
      useAppStore.getState().toast('Audio saved & synced to your strokes', 'success');
    }
    useAppStore.getState().setRecordingState({
      active: false,
      paused: false,
      recordingId: null,
      elapsedMs: 0,
    });
  };

  rec.start(500);
  useAppStore.getState().setRecordingState({
    active: true,
    paused: false,
    recordingId: recId,
    startedAt: Date.now(),
    elapsedMs: 0,
  });

  activeTimer = setInterval(() => {
    const now = Date.now();
    const dt = now - lastTickMs;
    lastTickMs = now;
    const st = useAppStore.getState().recording;
    if (st.active && !st.paused) {
      useAppStore.getState().setRecordingState({ elapsedMs: st.elapsedMs + dt });
    }
  }, 250);
}

export function togglePauseLectureRecording() {
  if (!activeRecorder) return;
  const st = useAppStore.getState().recording;
  if (st.paused) {
    lastTickMs = Date.now();
    activeRecorder.resume();
    useAppStore.getState().setRecordingState({ paused: false });
  } else {
    activeRecorder.pause();
    useAppStore.getState().setRecordingState({ paused: true });
  }
}

export function stopLectureRecording() {
  if (activeTimer) {
    clearInterval(activeTimer);
    activeTimer = null;
  }
  if (activeRecorder && activeRecorder.state !== 'inactive') {
    activeRecorder.stop();
  } else {
    cleanupStreamAndTimer();
    useAppStore.getState().setRecordingState({
      active: false,
      paused: false,
      recordingId: null,
      elapsedMs: 0,
    });
  }
}

export function isRecordingLive(): boolean {
  return activeRecorder !== null && activeRecorder.state !== 'inactive';
}
