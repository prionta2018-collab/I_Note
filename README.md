# I_Note — iPad Note-Taking & PDF Studio

A local-first, offline-capable Progressive Web App (PWA) crafted specifically for **iPad**, with **your own Google Drive** as the cloud storage backend and ready-to-deploy **Firebase Hosting** configuration.

---

## Features

| Category | Included in I_Note |
| --- | --- |
| **Digital Ink** | Fountain, Ballpoint, Brush & Pencil pens (`perfect-freehand`) + chisel Highlighter with Straight Line mode |
| **Apple Pencil** | Hardware pressure + tilt support, plus automatic **velocity + tilt** fallback for Apple Pencil (USB-C) |
| **Touch & Gestures** | Palm rejection (Pencil-Only mode), 2-finger tap Undo, 3-finger tap Redo, pinch-to-zoom up to 400% |
| **Selective Eraser** | Stroke eraser, Precision segment splitting, and Highlighter-Only mode |
| **Smart Shapes** | Hold-to-snap shape recognition plus shape library (lines, arrows, boxes, ellipses, triangles, diamonds, stars) |
| **Layers** | Unlimited named layers with visibility, lock, opacity, reorder, duplicate, merge down & export toggles |
| **Study Tape** | Interactive masking strips to cover answers — tap to reveal or hide for active recall |
| **Zoom Writing Box** | Magnified writing strip with margin Return/Left/Right controls and Auto-Advance |
| **Digital Ruler** | Draggable, rotatable ruler with degree readout and ink edge snapping |
| **Laser Pointer** | Fading ink trail and presenter dot modes for fullscreen presentation |
| **PDFs & Export** | PDF import (`pdfjs-dist`), embedded outlines, clickable hyperlinks & flattened PDF/PNG/JSON export (`pdf-lib`) |
| **Audio Sync** | Lecture/meeting recording (`MediaRecorder`) linked to ink stroke timestamps with `0.75×–2×` playback |
| **Templates & Canvases** | 15 vector paper templates, 5 paper color themes, 8 covers & Infinite Whiteboards |
| **Organization** | Nested folders, nested `#tags`, Favorites, Open Tabs, Bookmarks & global search |
| **Stickers & Elements** | 15 built-in vector stickers/sticky notes/washi strips + custom PNG/SVG uploads |
| **Study Sets** | Flashcard decks with 3D flip review and SM-2 spaced repetition scheduling |
| **Research Tools** | Safe scientific calculator and Wikipedia lookup with one-click clip to page |
| **Optional AI** | Bring-your-own Gemini API key (stored locally only) for OCR, summaries, math solving & flashcard generation |
| **Cloud Storage** | Own Google Drive (`My Drive/I_Note/`) with offline-first IndexedDB caching and conflict resolution |

---

## iPad Experience

- **Apple Pencil (USB-C)** lacks hardware pressure sensors, so I_Note automatically detects flat pressure and drives **Fountain Pen & Brush Pen** line modulation using **stroke velocity + tilt**.
- **Apple Pencil (1st gen)** uses true hardware `event.pressure` and `tiltX`/`tiltY`.
- Switch manually anytime via `Pen Toolbar → Pencil: Auto / 1st Gen / USB-C`.
- **Install as standalone app on iPad:** Open your deployed URL in **Safari → Share → Add to Home Screen**.

---

## Google Drive Storage Architecture

I_Note requests only the minimal **`https://www.googleapis.com/auth/drive.file`** scope, so it can only access files it creates inside:

```text
My Drive/
└── I_Note/
    ├── manifest.json            # Folders, Study Sets & notebook index
    ├── notebooks/
    │   └── <id>.inote.json      # Vector strokes, shapes, layers, text, tape, bookmarks
    ├── pdfs/
    │   └── <id>.pdf             # Imported PDFs (cached offline in IndexedDB)
    ├── audio/
    │   └── <id>.m4a / .webm     # Lecture recordings linked to stroke timestamps
    └── assets/                  # Custom images & assets
```

All edits save **instantly offline** to IndexedDB and sync in the background with conflict detection (`Keep Local`, `Use Drive`, or `Keep Both`).

---

## Connecting Firebase Web App & Hosting

### 1. Create / Select a Firebase Project
1. Go to the [Firebase Console](https://console.firebase.google.com/) and create a project (e.g., `i-note-app`).
2. Add a **Web App** (`</>`) and copy its `firebaseConfig` values.
3. Enable **Authentication → Sign-in method → Google**.
4. In **Authentication → Settings → Authorized domains**, add your hosting domain (e.g., `i-note-app.web.app`) and `localhost` for local testing.
5. In [Google Cloud Console](https://console.cloud.google.com/) (same project), enable **Google Drive API**.

### 2. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your values:

```env
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project
VITE_FIREBASE_STORAGE_BUCKET=your-project.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
# Optional: standalone GIS OAuth Client ID if connecting Drive without Firebase Auth
VITE_GOOGLE_CLIENT_ID=
```

*(You can also paste the Firebase config JSON directly inside **Settings → Google Drive & Firebase** in the browser for quick testing.)*

### 3. Deploy to Firebase Hosting
```bash
npm install
npm run build
cp .firebaserc.example .firebaserc   # set your project ID
npx firebase-tools@latest deploy --only hosting
```

Or enable the included GitHub Action (`.github/workflows/firebase-hosting-deploy.yml`) by adding `FIREBASE_PROJECT_ID` (repo variable) and `FIREBASE_SERVICE_ACCOUNT` + `VITE_FIREBASE_*` (repo secrets).

---

## Local Development

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # Type-checks and builds production bundle into dist/
```
