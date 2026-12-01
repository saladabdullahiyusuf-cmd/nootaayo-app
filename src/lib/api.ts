// Memory-only Bearer token store (persisted across page reloads via HttpOnly session cookie)
let inMemoryToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function registerUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

async function resolveActiveBearerToken(): Promise<string | null> {
  return inMemoryToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers || {});
  const token = await resolveActiveBearerToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code: string | undefined;
    try {
      const errBody = (await res.json()) as { error?: string; detail?: string; code?: string };
      if (errBody.error) {
        message = errBody.detail ? `${errBody.error} (${errBody.detail})` : errBody.error;
      }
      if (errBody.code) code = errBody.code;
    } catch {
      // keep default status error
    }
    if (
      res.status === 401 &&
      url !== '/api/auth/me' &&
      !url.startsWith('/api/auth/login') &&
      !url.startsWith('/api/auth/claim-admin') &&
      !url.startsWith('/api/auth/accept-invite')
    ) {
      inMemoryToken = null;
      unauthorizedHandler?.();
    }
    throw new ApiError(message, res.status, code);
  }

  const contentType = res.headers.get('Content-Type') || '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  if (contentType.includes('text/html')) {
    throw new ApiError('Unexpected HTML response from server.', res.status);
  }
  return (await res.blob()) as unknown as T;
}

export interface UploadMetadata {
  documentName?: string;
  categoryId?: string;
  folderId?: string;
  status: string;
  referenceNumber?: string;
  documentDate?: string;
  description?: string;
  tags?: string;
}

export interface UploadController {
  promise: Promise<{
    documents: unknown[];
    storageUsage: { usedBytes: number; documentCount: number };
  }>;
  abort: () => void;
}

const CHUNK_THRESHOLD_BYTES = 3.5 * 1024 * 1024; // 3.5 MB (under Vercel 4.5 MB limit)
const CHUNK_SIZE_BYTES = 3 * 1024 * 1024; // 3 MB per chunk

function sendXhrFormData<T>(
  url: string,
  formData: FormData,
  token: string | null,
  onProgress: (loadedFraction: number) => void,
  registerAbort: (abortFn: () => void) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    registerAbort(() => xhr.abort());
    xhr.open('POST', url);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onProgress(evt.loaded / evt.total);
      }
    };

    xhr.onload = () => {
      const text = xhr.responseText || '';
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(text || '{}') as Record<string, unknown>;
      } catch {
        parsed = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && parsed) {
        resolve(parsed as T);
        return;
      }

      if (parsed && typeof parsed.error === 'string') {
        reject(
          new ApiError(
            parsed.error,
            xhr.status,
            typeof parsed.code === 'string' ? parsed.code : undefined,
          ),
        );
        return;
      }

      if (xhr.status === 413) {
        reject(new ApiError('File transfer exceeded server size limit.', 413));
        return;
      }

      reject(
        new ApiError(
          `Upload failed (HTTP ${xhr.status || 'network'}). Please retry.`,
          xhr.status,
        ),
      );
    };

    xhr.onerror = () => reject(new ApiError('Network error during file upload.', 0));
    xhr.onabort = () => reject(new ApiError('Upload cancelled.', 0, 'UPLOAD_ABORTED'));
    xhr.send(formData);
  });
}

export function uploadBatchWithProgress(
  files: File[],
  metadata: UploadMetadata,
  onProgress: (percent: number) => void,
): UploadController {
  let aborted = false;
  let currentAbort: (() => void) | null = null;

  const promise = (async () => {
    const token = await resolveActiveBearerToken();
    const totalBytes = Math.max(
      1,
      files.reduce((acc, f) => acc + f.size, 0),
    );
    let uploadedBytesSoFar = 0;
    const allUploadedDocs: unknown[] = [];
    let latestUsage = { usedBytes: 0, documentCount: 0 };

    for (let idx = 0; idx < files.length; idx++) {
      if (aborted) throw new ApiError('Upload cancelled.', 0, 'UPLOAD_ABORTED');
      const file = files[idx];
      const useSingleName = files.length === 1 && Boolean(metadata.documentName?.trim());

      if (file.size <= CHUNK_THRESHOLD_BYTES) {
        const fd = new FormData();
        fd.append('files', file);
        if (useSingleName && metadata.documentName) {
          fd.append('documentName', metadata.documentName.trim());
        }
        if (metadata.categoryId) fd.append('categoryId', metadata.categoryId);
        if (metadata.folderId) fd.append('folderId', metadata.folderId);
        fd.append('status', metadata.status);
        if (metadata.referenceNumber) fd.append('referenceNumber', metadata.referenceNumber);
        if (metadata.documentDate) fd.append('documentDate', metadata.documentDate);
        if (metadata.description) fd.append('description', metadata.description);
        if (metadata.tags) fd.append('tags', metadata.tags);

        const res = await sendXhrFormData<{
          documents: unknown[];
          storageUsage: { usedBytes: number; documentCount: number };
        }>(
          '/api/tenant/documents/upload',
          fd,
          token,
          (frac) => {
            const pct = Math.min(
              100,
              Math.round(((uploadedBytesSoFar + frac * file.size) / totalBytes) * 100),
            );
            onProgress(pct);
          },
          (fn) => {
            currentAbort = fn;
          },
        );
        allUploadedDocs.push(...res.documents);
        latestUsage = res.storageUsage;
        uploadedBytesSoFar += file.size;
      } else {
        // Chunked upload for files > 10 MB (up to 50 MB)
        const initRes = await apiFetch<{ uploadId: string }>(
          '/api/tenant/documents/upload-chunk-init',
          {
            method: 'POST',
            body: JSON.stringify({ filename: file.name, totalSize: file.size }),
          },
        );

        const totalChunks = Math.ceil(file.size / CHUNK_SIZE_BYTES);
        for (let c = 0; c < totalChunks; c++) {
          if (aborted) throw new ApiError('Upload cancelled.', 0, 'UPLOAD_ABORTED');
          const start = c * CHUNK_SIZE_BYTES;
          const end = Math.min(file.size, start + CHUNK_SIZE_BYTES);
          const slice = file.slice(start, end);

          const chunkFd = new FormData();
          chunkFd.append('uploadId', initRes.uploadId);
          chunkFd.append('chunkIndex', String(c));
          chunkFd.append('chunk', slice, `${file.name}.part`);

          await sendXhrFormData(
            '/api/tenant/documents/upload-chunk',
            chunkFd,
            token,
            (frac) => {
              const currentChunkBytes = start + frac * (end - start);
              const pct = Math.min(
                99,
                Math.round(((uploadedBytesSoFar + currentChunkBytes) / totalBytes) * 100),
              );
              onProgress(pct);
            },
            (fn) => {
              currentAbort = fn;
            },
          );
        }

        const completeRes = await apiFetch<{
          documents: unknown[];
          storageUsage: { usedBytes: number; documentCount: number };
        }>('/api/tenant/documents/upload-chunk-complete', {
          method: 'POST',
          body: JSON.stringify({
            uploadId: initRes.uploadId,
            totalChunks,
            filename: file.name,
            mimeType: file.type || 'application/octet-stream',
            documentName: useSingleName ? metadata.documentName?.trim() : '',
            categoryId: metadata.categoryId || null,
            folderId: metadata.folderId || null,
            status: metadata.status,
            referenceNumber: metadata.referenceNumber || '',
            documentDate: metadata.documentDate || '',
            description: metadata.description || '',
            tags: metadata.tags || '',
          }),
        });

        allUploadedDocs.push(...completeRes.documents);
        latestUsage = completeRes.storageUsage;
        uploadedBytesSoFar += file.size;
      }

      onProgress(Math.round((uploadedBytesSoFar / totalBytes) * 100));
    }

    return { documents: allUploadedDocs, storageUsage: latestUsage };
  })();

  return {
    promise,
    abort: () => {
      aborted = true;
      currentAbort?.();
    },
  };
}
