import { useRef, useState } from 'react';
import { FileUp, UploadCloud, X } from 'lucide-react';
import { uploadBatchWithProgress, type UploadController } from '../lib/api';
import { formatBytes } from '../lib/format';
import { buildFolderTree } from '../lib/folderTree';
import type { CategoryItem, DocumentStatus, FolderItem } from '../types/nootaayo';

const ACCEPTED_EXTENSIONS = new Set([
  'pdf',
  'docx',
  'doc',
  'jpg',
  'jpeg',
  'png',
  'webp',
  'xlsx',
  'xls',
  'csv',
  'txt',
]);

const MAX_FILE_BYTES = 50 * 1024 * 1024;

export function UploadPanel({
  categories,
  folders,
  defaultFolderId,
  availableBytes,
  isWriteBlocked,
  blockReason,
  onUploaded,
  onClose,
}: {
  categories: CategoryItem[];
  folders: FolderItem[];
  defaultFolderId?: number | null;
  availableBytes: number;
  isWriteBlocked: boolean;
  blockReason: string | null;
  onUploaded: () => Promise<void>;
  onClose?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const controllerRef = useRef<UploadController | null>(null);

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);

  const [documentName, setDocumentName] = useState('');
  const [categoryId, setCategoryId] = useState<string>(
    categories[0] ? String(categories[0].id) : '',
  );
  const [folderId, setFolderId] = useState<string>(defaultFolderId ? String(defaultFolderId) : '');
  const [status, setStatus] = useState<DocumentStatus>('not_started');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [documentDate, setDocumentDate] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  function addFiles(fileList: FileList | null) {
    if (!fileList) return;
    setError(null);
    setSuccessMsg(null);
    const incoming = Array.from(fileList);
    const valid: File[] = [];

    for (const file of incoming) {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (!ACCEPTED_EXTENSIONS.has(ext)) {
        setError(
          `Unsupported file "${file.name}". Allowed: PDF, DOCX, DOC, JPG, JPEG, PNG, XLSX, CSV, TXT.`,
        );
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        setError(`"${file.name}" exceeds the 50 MB single-file upload limit.`);
        return;
      }
      valid.push(file);
    }

    const merged = [...selectedFiles, ...valid].slice(0, 15);
    const totalSize = merged.reduce((acc, f) => acc + f.size, 0);
    if (totalSize > availableBytes) {
      setError(
        `Selected files (${formatBytes(totalSize)}) exceed your remaining office storage (${formatBytes(availableBytes)}).`,
      );
      return;
    }

    setSelectedFiles(merged);
    if (merged.length === 1 && !documentName) {
      setDocumentName(merged[0].name.replace(/\.[^/.]+$/, ''));
    }
  }

  function removeFile(index: number) {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleStartUpload(e: React.FormEvent) {
    e.preventDefault();
    if (isWriteBlocked) {
      setError(blockReason || 'Uploads are disabled due to subscription status.');
      return;
    }
    if (selectedFiles.length === 0) {
      setError('Select at least one existing file from your device.');
      return;
    }

    setError(null);
    setSuccessMsg(null);
    setUploading(true);
    setProgress(0);

    const ctrl = uploadBatchWithProgress(
      selectedFiles,
      {
        documentName: documentName.trim() || undefined,
        categoryId: categoryId || undefined,
        folderId: folderId || undefined,
        status,
        referenceNumber: referenceNumber.trim() || undefined,
        documentDate: documentDate || undefined,
        description: description.trim() || undefined,
        tags: tags.trim() || undefined,
      },
      (pct) => setProgress(pct),
    );
    controllerRef.current = ctrl;

    try {
      await ctrl.promise;
      setSuccessMsg(
        `${selectedFiles.length} file${selectedFiles.length > 1 ? 's' : ''} uploaded and archived privately.`,
      );
      setSelectedFiles([]);
      setDocumentName('');
      setReferenceNumber('');
      setDescription('');
      setTags('');
      await onUploaded();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      controllerRef.current = null;
      setUploading(false);
    }
  }

  function handleCancelUpload() {
    controllerRef.current?.abort();
  }

  const totalSelectedBytes = selectedFiles.reduce((acc, f) => acc + f.size, 0);

  return (
    <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#0B192C] dark:text-slate-100">
            Upload Existing Documents
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Files are stored in their exact original format inside your office&apos;s private vault.
            Available space:{' '}
            <span className="font-mono tabular-nums">{formatBytes(availableBytes)}</span>
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {isWriteBlocked && (
        <div className="p-4 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-xs text-red-800 dark:text-red-300">
          <strong>Uploads Paused:</strong> {blockReason}
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-xs text-red-800 dark:text-red-300">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-300">
          {successMsg}
        </div>
      )}

      {/* Drag & Drop Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
        onClick={() => !isWriteBlocked && inputRef.current?.click()}
        className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
          isWriteBlocked
            ? 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1524] opacity-60 cursor-not-allowed'
            : dragging
              ? 'border-[#C59B38] bg-[#FAF4E4]/40 dark:bg-[#C59B38]/10 cursor-pointer'
              : 'border-slate-300 dark:border-slate-700 hover:border-[#0B192C] dark:hover:border-[#C59B38] bg-slate-50/50 dark:bg-[#0B1524] cursor-pointer'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,.xlsx,.xls,.csv,.txt"
          onChange={(e) => addFiles(e.target.files)}
          className="hidden"
          disabled={isWriteBlocked}
        />
        <UploadCloud className="w-9 h-9 text-[#0B192C] dark:text-[#C59B38] mx-auto mb-3" />
        <div className="text-sm font-semibold text-[#0B192C] dark:text-slate-100">
          Drag and drop files here, or click to browse device
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Supports PDF, DOCX, DOC, JPG, JPEG, PNG, XLSX, CSV, TXT · Up to 50 MB per file (15 max per
          batch)
        </div>
      </div>

      {selectedFiles.length > 0 && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
          {selectedFiles.map((f, idx) => (
            <div
              key={`${f.name}-${idx}`}
              className="px-3.5 py-2.5 flex items-center justify-between text-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <FileUp className="w-4 h-4 text-[#0B192C] dark:text-[#C59B38] shrink-0" />
                <span className="font-medium text-[#0B192C] dark:text-slate-100 truncate">
                  {f.name}
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {formatBytes(f.size)}
                </span>
                {!uploading && (
                  <button
                    type="button"
                    onClick={() => removeFile(idx)}
                    className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
          <div className="px-3.5 py-2 bg-slate-50 dark:bg-[#0B1524] text-xs text-slate-600 dark:text-slate-300 flex justify-between font-mono tabular-nums">
            <span>{selectedFiles.length} file(s) queued</span>
            <span>Total: {formatBytes(totalSelectedBytes)}</span>
          </div>
        </div>
      )}

      {uploading && (
        <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B1524] border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#0B192C] dark:text-slate-100">
              Uploading to private storage...
            </span>
            <span className="font-mono tabular-nums font-semibold">{progress}%</span>
          </div>
          <div className="h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#C59B38] transition-all duration-150"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleCancelUpload}
              className="text-xs font-medium text-red-700 dark:text-red-400 hover:underline cursor-pointer"
            >
              Cancel Upload
            </button>
          </div>
        </div>
      )}

      {/* Document Metadata Form */}
      <form onSubmit={handleStartUpload} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {selectedFiles.length <= 1 && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Document Name
              </label>
              <input
                type="text"
                value={documentName}
                onChange={(e) => setDocumentName(e.target.value)}
                placeholder="Defaults to original filename"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Nootaayo Category
            </label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Folder Location
            </label>
            <select
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              <option value="">Root Vault</option>
              {buildFolderTree(folders).map((node) => (
                <option key={node.folder.id} value={node.folder.id}>
                  {node.path}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Work Status
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as DocumentStatus)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              <option value="not_started">Not Started</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Internal Reference No. (Optional)
            </label>
            <input
              type="text"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              placeholder="REF-2026-041"
              className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Document Date (Optional)
            </label>
            <input
              type="date"
              value={documentDate}
              onChange={(e) => setDocumentDate(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Tags (comma separated)
            </label>
            <input
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="Hodan, Verified, Client Copy"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Description
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief notes about this archived document"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="submit"
            disabled={uploading || isWriteBlocked || selectedFiles.length === 0}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] text-sm font-semibold rounded-lg hover:bg-[#132844] dark:hover:bg-[#d5aa44] disabled:opacity-50 cursor-pointer"
          >
            <UploadCloud className="w-4 h-4 text-[#C59B38] dark:text-[#0B192C]" />
            <span>{uploading ? `Uploading (${progress}%)...` : 'Upload & Store Files'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
