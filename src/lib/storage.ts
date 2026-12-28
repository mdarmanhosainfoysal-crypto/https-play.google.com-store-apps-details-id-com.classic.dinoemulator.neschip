import { AppSettings, CustomFont, Project, UserTemplate } from "../types/editor";
import { uid } from "./presets";

const DB_NAME = "capcat_premium_db";
const DB_VERSION = 1;
const STORE_PROJECTS = "projects";
const STORE_BLOBS = "blobs";
const STORE_TEMPLATES = "templates";
const STORE_FONTS = "fonts";
const SETTINGS_KEY = "capcat_settings_v1";

export const DEFAULT_SETTINGS: AppSettings = {
  previewQuality: 1,
  defaultFps: 30,
  defaultAspectRatio: "16:9",
  autosaveEnabled: true,
  autosaveIntervalSec: 5,
  snapEnabled: true,
  showSafeZones: false,
};

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS);
      }
      if (!db.objectStoreNames.contains(STORE_TEMPLATES)) {
        db.createObjectStore(STORE_TEMPLATES, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_FONTS)) {
        db.createObjectStore(STORE_FONTS, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export async function saveProject(project: Project): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, "readwrite");
    const store = tx.objectStore(STORE_PROJECTS);
    // Strip transient blob: URLs from clips if they have a mediaId pointing to blobKey
    const serializable: Project = {
      ...project,
      updatedAt: Date.now(),
      clips: project.clips.map((c) => {
        if (c.src && c.src.startsWith("blob:") && c.mediaId) {
          return { ...c, src: undefined };
        }
        return c;
      }),
    };
    store.put(serializable);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listProjects(): Promise<Project[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, "readonly");
    const req = tx.objectStore(STORE_PROJECTS).getAll();
    req.onsuccess = () => {
      const list = (req.result as Project[]) || [];
      list.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getProject(id: string): Promise<Project | undefined> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, "readonly");
    const req = tx.objectStore(STORE_PROJECTS).get(id);
    req.onsuccess = () => resolve(req.result as Project | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteProject(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, "readwrite");
    tx.objectStore(STORE_PROJECTS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function duplicateProject(id: string): Promise<Project | undefined> {
  const existing = await getProject(id);
  if (!existing) return undefined;
  const now = Date.now();
  const copy: Project = {
    ...structuredClone(existing),
    id: uid("proj"),
    name: `${existing.name} (Copy)`,
    createdAt: now,
    updatedAt: now,
  };
  await saveProject(copy);
  return copy;
}

export async function storeBlob(blobKey: string, blob: Blob): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BLOBS, "readwrite");
    tx.objectStore(STORE_BLOBS).put(blob, blobKey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadBlob(blobKey: string): Promise<Blob | undefined> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BLOBS, "readonly");
    const req = tx.objectStore(STORE_BLOBS).get(blobKey);
    req.onsuccess = () => resolve(req.result as Blob | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function listUserTemplates(): Promise<UserTemplate[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TEMPLATES, "readonly");
    const req = tx.objectStore(STORE_TEMPLATES).getAll();
    req.onsuccess = () => resolve((req.result as UserTemplate[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export async function saveUserTemplate(tpl: UserTemplate): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TEMPLATES, "readwrite");
    tx.objectStore(STORE_TEMPLATES).put(tpl);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteUserTemplate(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TEMPLATES, "readwrite");
    tx.objectStore(STORE_TEMPLATES).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveCustomFont(font: CustomFont): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FONTS, "readwrite");
    tx.objectStore(STORE_FONTS).put(font);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listCustomFonts(): Promise<CustomFont[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FONTS, "readonly");
    const req = tx.objectStore(STORE_FONTS).getAll();
    req.onsuccess = () => resolve((req.result as CustomFont[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export async function registerFontFromBlob(family: string, blob: Blob): Promise<void> {
  const buffer = await blob.arrayBuffer();
  const face = new FontFace(family, buffer);
  await face.load();
  document.fonts.add(face);
}

export async function estimateStorageUsage(): Promise<{ usedMB: number; quotaMB: number }> {
  if (navigator.storage?.estimate) {
    const est = await navigator.storage.estimate();
    return {
      usedMB: Math.round(((est.usage || 0) / (1024 * 1024)) * 10) / 10,
      quotaMB: Math.round(((est.quota || 0) / (1024 * 1024)) * 10) / 10,
    };
  }
  return { usedMB: 0, quotaMB: 0 };
}

export function exportProjectFile(project: Project): void {
  const payload = JSON.stringify(
    {
      format: "capcat-premium-project",
      version: 1,
      exportedAt: new Date().toISOString(),
      project,
    },
    null,
    2
  );
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${project.name.replace(/[^a-z0-9-_]+/gi, "_").toLowerCase() || "project"}.ccp.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function importProjectFile(file: File): Promise<Project> {
  const text = await file.text();
  const parsed = JSON.parse(text);
  const raw = parsed?.project || parsed;
  if (!raw || !Array.isArray(raw.tracks) || !Array.isArray(raw.clips)) {
    throw new Error("Invalid Cap Cat project file.");
  }
  const now = Date.now();
  const proj: Project = {
    ...raw,
    id: uid("proj"),
    name: `${raw.name || "Imported Project"}`,
    createdAt: now,
    updatedAt: now,
  };
  await saveProject(proj);
  return proj;
}

export async function clearAllLocalData(): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS, STORE_BLOBS, STORE_TEMPLATES, STORE_FONTS], "readwrite");
    tx.objectStore(STORE_PROJECTS).clear();
    tx.objectStore(STORE_BLOBS).clear();
    tx.objectStore(STORE_TEMPLATES).clear();
    tx.objectStore(STORE_FONTS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
