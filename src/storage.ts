import type { ChamtnProject } from './types';

const DB_NAME = 'chamtn_pro_db';
const DB_VERSION = 2;
const STORE_NAME = 'drafts';
const IMAGE_STORE_NAME = 'sheet_images';
const DRAFT_KEY = 'current_session';
const AI_KEY_STORAGE = 'chamtn_pro_gemini_api_key';
const AI_MODEL_STORAGE = 'chamtn_pro_gemini_model';

export const DEFAULT_AI_MODEL = 'gemini-3.8-flash';
export const FAST_AI_MODEL = 'gemini-3.5-flash-lite';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB không khả dụng trên trình duyệt này.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
      if (!db.objectStoreNames.contains(IMAGE_STORE_NAME)) {
        db.createObjectStore(IMAGE_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Không thể mở IndexedDB.'));
  });
}

export async function saveSheetImageBlob(blobId: string, blob: Blob): Promise<void> {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IMAGE_STORE_NAME, 'readwrite');
      tx.objectStore(IMAGE_STORE_NAME).put(blob, blobId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Lỗi lưu ảnh JPEG vào IndexedDB.'));
    });
  } finally {
    db.close();
  }
}

export async function loadSheetImageBlob(blobId: string): Promise<Blob | null> {
  try {
    const db = await openDatabase();
    try {
      return await new Promise<Blob | null>((resolve, reject) => {
        const tx = db.transaction(IMAGE_STORE_NAME, 'readonly');
        const req = tx.objectStore(IMAGE_STORE_NAME).get(blobId);
        req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
        req.onerror = () => reject(req.error ?? new Error('Lỗi đọc ảnh JPEG từ IndexedDB.'));
      });
    } finally {
      db.close();
    }
  } catch (err) {
    console.warn('Không thể tải ảnh Blob từ IndexedDB:', err);
    return null;
  }
}

export async function deleteSheetImageBlob(blobId: string): Promise<void> {
  try {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(IMAGE_STORE_NAME, 'readwrite');
        tx.objectStore(IMAGE_STORE_NAME).delete(blobId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Lỗi xóa ảnh JPEG khỏi IndexedDB.'));
      });
    } finally {
      db.close();
    }
  } catch (err) {
    console.warn('Không thể xóa ảnh Blob khỏi IndexedDB:', err);
  }
}

export async function saveDraftToIndexedDB(project: ChamtnProject): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(project, DRAFT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Lỗi lưu nháp IndexedDB.'));
    });
    db.close();
  } catch (err) {
    console.warn('Không thể tự lưu nháp vào IndexedDB:', err);
  }
}

export async function loadDraftFromIndexedDB(): Promise<ChamtnProject | null> {
  try {
    const db = await openDatabase();
    const result = await new Promise<ChamtnProject | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(DRAFT_KEY);
      req.onsuccess = () => resolve((req.result as ChamtnProject | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Lỗi đọc nháp IndexedDB.'));
    });
    db.close();
    if (result && result.appName === 'CHAMTN PRO' && result.config) {
      return result;
    }
    return null;
  } catch (err) {
    console.warn('Không thể khôi phục nháp từ IndexedDB:', err);
    return null;
  }
}

export async function clearDraftFromIndexedDB(): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const storeNames = db.objectStoreNames.contains(IMAGE_STORE_NAME)
        ? [STORE_NAME, IMAGE_STORE_NAME]
        : [STORE_NAME];
      const tx = db.transaction(storeNames, 'readwrite');
      tx.objectStore(STORE_NAME).delete(DRAFT_KEY);
      if (db.objectStoreNames.contains(IMAGE_STORE_NAME)) {
        tx.objectStore(IMAGE_STORE_NAME).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Lỗi xóa nháp IndexedDB.'));
    });
    db.close();
  } catch (err) {
    console.warn('Không thể xóa nháp IndexedDB:', err);
  }
}

export function exportProjectToJson(project: ChamtnProject): void {
  const payload: ChamtnProject = {
    ...project,
    appName: 'CHAMTN PRO',
    version: '1.0.0',
    savedAt: new Date().toISOString(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const safeName = (project.config.examName || 'du-an-chamtn')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9-_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();

  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName || 'chamtn_project'}.chamtn.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importProjectFromJson(file: File): Promise<ChamtnProject> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('File không đúng định dạng JSON hợp lệ.');
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !('config' in parsed) ||
    !('answerKeys' in parsed) ||
    !('sheets' in parsed)
  ) {
    throw new Error('File dự án .chamtn.json thiếu cấu trúc dữ liệu bài thi.');
  }

  const candidate = parsed as ChamtnProject;
  if (!candidate.config || !Array.isArray(candidate.config.examCodes)) {
    throw new Error('Cấu hình bài thi trong file dự án không hợp lệ.');
  }

  return {
    version: candidate.version || '1.0.0',
    appName: 'CHAMTN PRO',
    savedAt: candidate.savedAt || new Date().toISOString(),
    currentStep: candidate.currentStep || 1,
    config: candidate.config,
    answerKeys: candidate.answerKeys || {},
    sheets: Array.isArray(candidate.sheets) ? candidate.sheets : [],
  };
}

export function getStoredAiKey(): string {
  try {
    return localStorage.getItem(AI_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function setStoredAiKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (!trimmed) {
      localStorage.removeItem(AI_KEY_STORAGE);
    } else {
      localStorage.setItem(AI_KEY_STORAGE, trimmed);
    }
  } catch {
    // ignore storage errors in private browsing
  }
}

export function clearStoredAiKey(): void {
  try {
    localStorage.removeItem(AI_KEY_STORAGE);
  } catch {
    // ignore
  }
}

export function getStoredAiModel(): string {
  try {
    const raw = (localStorage.getItem(AI_MODEL_STORAGE) || '').trim();
    if (
      !raw ||
      raw.toLowerCase() === 'gemini-2.5-flash' ||
      raw.toLowerCase().startsWith('gemini-2.0-') ||
      raw.toLowerCase().startsWith('gemini-1.5-')
    ) {
      return DEFAULT_AI_MODEL;
    }
    return raw;
  } catch {
    return DEFAULT_AI_MODEL;
  }
}

export function setStoredAiModel(model: string): void {
  try {
    const trimmed = model.trim();
    if (
      !trimmed ||
      trimmed.toLowerCase() === 'gemini-2.5-flash' ||
      trimmed.toLowerCase().startsWith('gemini-2.0-') ||
      trimmed.toLowerCase().startsWith('gemini-1.5-')
    ) {
      localStorage.setItem(AI_MODEL_STORAGE, DEFAULT_AI_MODEL);
    } else {
      localStorage.setItem(AI_MODEL_STORAGE, trimmed);
    }
  } catch {
    // ignore
  }
}
