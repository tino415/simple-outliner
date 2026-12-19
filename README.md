# Simple Outliner

A dependency-free, local-first outliner PWA with a small sync server.

## Features

- Unlimited nested bullets with add, edit, delete, indent, outdent, and reorder
- Collapse and expand branches, checklists, search, undo, and redo
- Keyboard editing: Enter adds a sibling, Ctrl/Cmd+Enter adds a child, Tab and Shift+Tab change depth, Alt+Arrow keys reorder
- Drag and drop to reorder, place before or after an item, or nest inside it
- Offline editing through local storage and an installable service-worker PWA
- Token-authenticated sync with a three-way merge and deletion tombstones

The feature set is based on common outliner workflows from [Workflowy](https://workflowy.com/features/), [Dynalist](https://dynalist.io/features), and the [Outliner feature overview](https://www.linuxlinks.com/outliner-hierarchical-outlining-application/).

## Run locally

Requires Node.js 20 or newer. There are no package dependencies to install.

```sh
AUTH_TOKEN='<your-token>' npm start
```

The server listens on `http://127.0.0.1:8080` by default. Set `PORT`, `HOST`, or `DATA_FILE` to change the listener or JSON persistence location. The data directory is gitignored.

Open the URL, add items, and enter the same sync token in the PWA. The token is kept only in `sessionStorage`; it is not written to local storage or logged.

## Sync model

`POST /api/sync` accepts the last synced base state and the local state. The server merges local and remote changes by node ID, preserves tombstones, and uses `updatedAt` to resolve conflicting edits to the same node. `GET /api/state` returns the current authenticated state. All API routes except `/api/health` require `Authorization: Bearer <token>`.

This is a single-workspace sync server, not a multi-user accounts system. Use HTTPS and a strong token when deploying it.

## Checks

```sh
npm run check
```

The check runs syntax validation and the Node test suite for tree operations, conflict merging, authentication, persistence, and static PWA serving.
