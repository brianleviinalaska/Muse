// Standalone catalog storage — no server, no Muse runtime.
//
// This replaces the Muse space's server actions + SQLite catalog + blob
// storage with the browser's IndexedDB on your own computer:
//   - Photo files are stored as Blobs in IndexedDB (not data URLs in
//     localStorage, which caps out around 5 MB total in most browsers).
//     IndexedDB typically allows hundreds of MB to several GB per site,
//     limited by free disk space and browser policy; very large catalogs
//     can still hit the browser's storage quota, and clearing site data
//     for http://127.0.0.1:5178 deletes the catalog.
//   - Ratings, flags, color labels, keywords/metadata, collections,
//     Develop edits and snapshots live in the same IndexedDB database.
//   - The catalog starts empty: photos imported in the Muse space do not
//     carry over. Import your photos here with the Import button.
//
// The `api` object keeps the exact method names and shapes the UI used
// against the server, so App.tsx is otherwise unchanged.

export type Flag = "none" | "pick" | "reject";
export type ColorLabel = "none" | "red" | "yellow" | "green" | "blue" | "purple";

export interface Photo {
  id: number;
  filename: string;
  url: string;
  mimeType: string;
  width: number;
  height: number;
  fileSize: number;
  rating: number;
  flag: Flag;
  colorLabel: ColorLabel;
  title: string;
  caption: string;
  keywords: string;
  copyright: string;
  location: string;
  collectionId: number | null;
  edits: string;
  snapshots: string;
  createdAt: string;
}

export interface Collection {
  id: number;
  name: string;
}

export interface Catalog {
  photos: Photo[];
  collections: Collection[];
}

interface StoredPhoto extends Omit<Photo, "url"> {
  blob: Blob;
}

const DB_NAME = "lightroom-classic-standalone";
const DB_VERSION = 1;

// Object URLs for stored photo blobs, cached per photo id so thumbnail
// <img> sources stay stable across catalog refetches.
const objectUrls = new Map<number, string>();

function urlFor(photo: StoredPhoto): string {
  let url = objectUrls.get(photo.id);
  if (!url) {
    url = URL.createObjectURL(photo.blob);
    objectUrls.set(photo.id, url);
  }
  return url;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("photos")) {
          db.createObjectStore("photos", { keyPath: "id", autoIncrement: true });
        }
        if (!db.objectStoreNames.contains("collections")) {
          db.createObjectStore("collections", { keyPath: "id", autoIncrement: true });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () =>
        reject(new Error("Could not open the local catalog (IndexedDB). " +
          "Private/incognito browsing may block it."));
    });
  }
  return dbPromise;
}

function tx<T>(
  stores: string[],
  mode: IDBTransactionMode,
  run: (get: (name: string) => IDBObjectStore) => Promise<T> | T,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(stores, mode);
        let result: T;
        let settled = false;
        const fail = (e: unknown) => {
          if (!settled) {
            settled = true;
            reject(
              e instanceof Error
                ? e
                : new Error(
                    "Local catalog storage failed — the browser storage " +
                      "quota may be full. Remove some photos and try again.",
                  ),
            );
          }
        };
        transaction.oncomplete = () => {
          if (!settled) {
            settled = true;
            resolve(result);
          }
        };
        transaction.onerror = () => fail(transaction.error);
        transaction.onabort = () => fail(transaction.error);
        Promise.resolve(run((name) => transaction.objectStore(name))).then(
          (value) => {
            result = value;
          },
          fail,
        );
      }),
  );
}

function req<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Storage request failed."));
  });
}

function base64ToBlob(dataBase64: string, mimeType: string): Blob {
  const binary = atob(dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

/** Same helper the Muse SDK provided: File/Blob -> base64 + MIME type. */
export async function fileToBase64(
  file: Blob,
): Promise<{ dataBase64: string; mimeType: string }> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return { dataBase64: btoa(binary), mimeType: file.type };
}

export const api = {
  async listCatalog(_args: Record<string, never>): Promise<Catalog> {
    return tx(["photos", "collections"], "readonly", async (get) => {
      const stored = (await req(get("photos").getAll())) as StoredPhoto[];
      const collections = (await req(get("collections").getAll())) as Collection[];
      stored.sort((a, b) => a.id - b.id);
      collections.sort((a, b) => a.name.localeCompare(b.name));
      return {
        photos: stored.map(({ blob: _blob, ...photo }) => ({
          ...photo,
          url: urlFor({ ...photo, blob: _blob }),
        })),
        collections: collections.map((c) => ({ id: c.id, name: c.name })),
      };
    });
  },

  async importPhoto(args: {
    filename: string;
    dataBase64: string;
    mimeType: string;
    width: number;
    height: number;
    fileSize: number;
  }): Promise<{ id: number }> {
    const filename = args.filename.trim().slice(0, 255);
    if (!filename) throw new Error("That file has no name.");
    if (!args.mimeType.startsWith("image/")) {
      throw new Error("Only image files can be imported.");
    }
    if (args.dataBase64.length > 24_000_000) {
      throw new Error("That photo is too large to import (over about 18 MB).");
    }
    const blob = base64ToBlob(args.dataBase64, args.mimeType);
    if (blob.size === 0) throw new Error("That file was empty.");
    const record: Omit<StoredPhoto, "id"> = {
      filename,
      blob,
      mimeType: args.mimeType,
      width: args.width,
      height: args.height,
      fileSize: args.fileSize || blob.size,
      rating: 0,
      flag: "none",
      colorLabel: "none",
      title: "",
      caption: "",
      keywords: "",
      copyright: "",
      location: "",
      collectionId: null,
      edits: "{}",
      snapshots: "[]",
      createdAt: new Date().toISOString(),
    };
    const id = await tx(["photos"], "readwrite", (get) =>
      req(get("photos").add(record)),
    );
    return { id: Number(id) };
  },

  async updatePhoto(args: {
    id: number;
    rating?: number;
    flag?: Flag;
    colorLabel?: ColorLabel;
    title?: string;
    caption?: string;
    keywords?: string;
    copyright?: string;
    location?: string;
    collectionId?: number | null;
  }): Promise<{ ok: true }> {
    const { id, ...patch } = args;
    if (patch.rating !== undefined) {
      patch.rating = Math.max(0, Math.min(5, Math.round(patch.rating)));
    }
    await tx(["photos"], "readwrite", async (get) => {
      const store = get("photos");
      const existing = (await req(store.get(id))) as StoredPhoto | undefined;
      if (existing) await req(store.put({ ...existing, ...patch }));
    });
    return { ok: true };
  },

  async saveEdits(args: {
    id: number;
    edits: string;
    snapshots?: string;
  }): Promise<{ ok: true }> {
    if (args.edits.length > 30000) throw new Error("Develop settings are too large to save.");
    if (args.snapshots !== undefined && args.snapshots.length > 100000) {
      throw new Error("Snapshots are too large to save.");
    }
    await tx(["photos"], "readwrite", async (get) => {
      const store = get("photos");
      const existing = (await req(store.get(args.id))) as StoredPhoto | undefined;
      if (existing) {
        await req(
          store.put({
            ...existing,
            edits: args.edits,
            ...(args.snapshots !== undefined ? { snapshots: args.snapshots } : {}),
          }),
        );
      }
    });
    return { ok: true };
  },

  async deletePhoto(args: { id: number }): Promise<{ ok: true }> {
    await tx(["photos"], "readwrite", (get) => req(get("photos").delete(args.id)));
    const url = objectUrls.get(args.id);
    if (url) {
      URL.revokeObjectURL(url);
      objectUrls.delete(args.id);
    }
    return { ok: true };
  },

  async createCollection(args: { name: string }): Promise<{ id: number }> {
    const name = args.name.trim().slice(0, 80);
    if (!name) throw new Error("Type a collection name first.");
    const id = await tx(["collections"], "readwrite", (get) =>
      req(get("collections").add({ name })),
    );
    return { id: Number(id) };
  },

  async deleteCollection(args: { id: number }): Promise<{ ok: true }> {
    await tx(["photos", "collections"], "readwrite", async (get) => {
      const photos = (await req(get("photos").getAll())) as StoredPhoto[];
      for (const photo of photos) {
        if (photo.collectionId === args.id) {
          await req(get("photos").put({ ...photo, collectionId: null }));
        }
      }
      await req(get("collections").delete(args.id));
    });
    return { ok: true };
  },
};
