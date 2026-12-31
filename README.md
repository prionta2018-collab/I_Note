# I_Note — iPad 11th Gen Note-Taking & PDF Studio

A local-first, offline-capable Progressive Web App (PWA) crafted specifically for the **iPad (11th generation, A16)** — combining the signature workflows of **Goodnotes 6**, **Noteful**, **Freenotes**, and **Notes Plus**, with **your own Google Drive** as the cloud storage backend and ready-to-deploy **Firebase Hosting** configuration.

---

## Feature Matrix (Benchmarked Against Paid iPad Apps)

| Feature | Goodnotes | Noteful | Freenotes | Notes Plus | I_Note |
| --- | :---: | :---: | :---: | :---: | :---: |
| Fountain / Ballpoint / Brush / Pencil Ink | Yes | Yes | Yes | Yes | Yes (`perfect-freehand`) |
| Apple Pencil 1st Gen Pressure & USB-C Velocity+Tilt Fallback | Yes | Yes | Yes | — | Auto-detected |
| Palm Rejection (Pencil-Only Mode) & 2/3-Finger Undo/Redo | Yes | Yes | Yes | Yes | Yes |
| Selective Eraser (Stroke / Precision / Highlighter-Only) | Yes | Yes | Yes | Yes | Yes |
| Hold-to-Snap Smart Shapes + Shapes Library | Yes | Yes | Yes | Yes | Yes |
| Multi-Layer Editing (Visibility, Lock, Opacity, Merge, Export) | Limited | Yes (Pro) | Yes | — | Yes (Unlimited) |
| Interactive Study Tape (Tap to Reveal / Hide) | Yes | Yes | — | — | Yes |
| Zoom Writing Box with Auto-Advance | Yes | Yes | Yes | Yes | Yes |
| Digital Rotatable Ruler with Edge Snapping | — | — | — | — | Yes |
| Laser Pointer (Fading Trail & Presenter Dot) | Yes | — | — | — | Yes |
| PDF Import, Embedded Outlines & Clickable Hyperlinks | Yes | Yes | Yes | Yes | Yes (`pdfjs-dist`) |
| Real Flattened Vector PDF Export (with Layer/Tape Control) | Yes | Yes | Yes | Yes | Yes (`pdf-lib`) |
| Audio Recording Synced to Ink Stroke Timestamps | Yes | Yes | Yes | Yes | Yes (`MediaRecorder`) |
| 15 Paper Templates + 5 Themes + Infinite Whiteboard | Yes | Yes | Yes | Yes | Yes |
| Nested Folders, Nested `#tags`, Favorites & Open Tabs | Partial | Yes | Partial | Partial | Yes |
| Built-in Stickers & Custom "My Elements" Library | Yes | Yes | Yes | — | Yes |
| Study Sets / Spaced Repetition Flashcards (SM-2) | Yes | — | — | — | Yes |
| Safe Scientific Calculator & Wikipedia Research Clipper | — | — | — | Browser | Yes |
| Optional AI OCR, Summaries, Math Solver & Auto-Flashcards | Yes | — | Yes | — | Yes (Bring-your-own Gemini key) |
| Own Google Drive Storage (`My Drive/I_Note/`) | Backup | Backup | — | Backup | Primary Storage |

---

## iPad 11th Gen (A16) Experience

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
