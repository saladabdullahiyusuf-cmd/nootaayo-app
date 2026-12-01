import { useEffect, useState } from 'react';
import {
  Copy,
  Download,
  FileText,
  History,
  Link2,
  Save,
  Star,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatBytes, formatDateTime } from '../lib/format';
import { buildFolderTree } from '../lib/folderTree';
import type {
  CategoryItem,
  DocumentItem,
  DocumentStatus,
  FolderItem,
  StatusHistoryEntry,
} from '../types/nootaayo';
import { DocumentStatusLabel } from './StatusBadge';

export function DocumentPreviewModal({
  documentId,
  categories,
  folders,
  onClose,
  onUpdated,
}: {
  documentId: number;
  categories: CategoryItem[];
  folders: FolderItem[];
  onClose: () => void;
  onUpdated: () => Promise<void>;
}) {
  const [doc, setDoc] = useState<DocumentItem | null>(null);
  const [history, setHistory] = useState<StatusHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [imgFailed, setImgFailed] = useState(false);

  const [editName, setEditName] = useState('');
  const [editCategoryId, setEditCategoryId] = useState('');
  const [editFolderId, setEditFolderId] = useState('');
  const [editRef, setEditRef] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editTags, setEditTags] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function loadDetail() {
    setLoading(true);
    try {
      const data = await apiFetch<{ document: DocumentItem; statusHistory: StatusHistoryEntry[] }>(
        `/api/tenant/documents/${documentId}`,
      );
      setDoc(data.document);
      setHistory(data.statusHistory);
      setEditName(data.document.name);
      setEditCategoryId(data.document.categoryId ? String(data.document.categoryId) : '');
      setEditFolderId(data.document.folderId ? String(data.document.folderId) : '');
      setEditRef(data.document.referenceNumber || '');
      setEditDate(data.document.documentDate || '');
      setEditDesc(data.document.description || '');
      setEditTags((data.document.tags || []).join(', '));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDetail();
  }, [documentId]);

  async function handleSaveMetadata(e: React.FormEvent) {
    e.preventDefault();
    if (!doc) return;
    setSaving(true);
    setMsg(null);
    try {
      await apiFetch(`/api/tenant/documents/${doc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName,
          categoryId: editCategoryId ? Number(editCategoryId) : null,
          folderId: editFolderId ? Number(editFolderId) : null,
          referenceNumber: editRef,
          documentDate: editDate,
          description: editDesc,
          tags: editTags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        }),
      });
      setMsg('Metadata saved.');
      await loadDetail();
      await onUpdated();
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(nextStatus: DocumentStatus) {
    if (!doc) return;
    setSaving(true);
    setMsg(null);
    try {
      await apiFetch(`/api/tenant/documents/${doc.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: nextStatus, note: statusNote }),
      });
      setStatusNote('');
      setMsg('Status updated.');
      await loadDetail();
      await onUpdated();
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleFavorite() {
    if (!doc) return;
    await apiFetch(`/api/tenant/documents/${doc.id}/favorite`, { method: 'POST' });
    await loadDetail();
    await onUpdated();
  }

  async function handleToggleShare(enable: boolean) {
    if (!doc) return;
    await apiFetch(`/api/tenant/documents/${doc.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enableShare: enable }),
    });
    await loadDetail();
    await onUpdated();
  }

  const ext = doc?.extension.toLowerCase() || '';
  const isPdf = ext === 'pdf';
  const isImage = ['jpg', 'jpeg', 'png', 'webp'].includes(ext);
  const isText = ['txt', 'csv'].includes(ext);

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white dark:bg-[#0F1C2E] rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 bg-white dark:bg-[#0F1C2E] shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#0B192C] dark:text-slate-100 truncate">
              {doc?.name || 'Loading document...'}
            </h2>
            {doc && (
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
                <span className="font-mono">{doc.originalFilename}</span>
                <span>·</span>
                <span className="font-mono tabular-nums">{formatBytes(doc.sizeBytes)}</span>
                <span>·</span>
                <span>Uploaded {formatDateTime(doc.createdAt)}</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {doc && (
              <>
                <button
                  type="button"
                  onClick={handleToggleFavorite}
                  className={`p-2 rounded-lg border cursor-pointer ${
                    doc.isFavorite
                      ? 'border-[#C59B38] bg-[#FAF4E4] dark:bg-[#C59B38]/15 text-[#AD8427] dark:text-[#C59B38]'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                  title="Toggle favorite"
                >
                  <Star className={`w-4 h-4 ${doc.isFavorite ? 'fill-current' : ''}`} />
                </button>
                <a
                  href={doc.downloadUrl}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] rounded-lg hover:bg-[#132844] dark:hover:bg-[#d5aa44]"
                >
                  <Download className="w-3.5 h-3.5 text-[#C59B38] dark:text-[#0B192C]" />
                  <span>Download Original</span>
                </a>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {loading || !doc ? (
          <div className="flex-1 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
            Loading document preview...
          </div>
        ) : (
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
            {/* Left Preview Viewport */}
            <div className="lg:col-span-7 bg-[#EEF1F5] dark:bg-[#08111E] border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col min-h-0">
              {isImage && doc.previewUrl && !imgFailed ? (
                <>
                  <div className="px-4 py-2 bg-white/80 dark:bg-[#0B1524]/90 border-b border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
                      className="p-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-[#0F1C2E] text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-mono tabular-nums text-[#0B192C] dark:text-slate-200">
                      {Math.round(zoom * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.min(2.5, z + 0.25))}
                      className="p-1.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-[#0F1C2E] text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex-1 overflow-auto flex items-center justify-center p-6">
                    <img
                      src={doc.previewUrl}
                      alt={doc.name}
                      referrerPolicy="no-referrer"
                      onError={() => setImgFailed(true)}
                      style={{ transform: `scale(${zoom})`, transformOrigin: 'center' }}
                      className="max-w-full max-h-full object-contain rounded shadow-sm transition-transform"
                    />
                  </div>
                </>
              ) : isPdf && doc.previewUrl ? (
                <iframe
                  src={doc.previewUrl}
                  title={doc.name}
                  className="w-full h-full min-h-[360px] bg-white"
                />
              ) : isText && doc.textPreview !== null && doc.textPreview !== undefined ? (
                <pre className="flex-1 p-6 overflow-auto text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap bg-white dark:bg-[#0A1422]">
                  {doc.textPreview}
                </pre>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                  <div className="w-16 h-16 rounded-2xl bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 flex items-center justify-center mb-4">
                    <FileText className="w-8 h-8 text-[#0B192C] dark:text-[#C59B38]" />
                  </div>
                  <div className="text-sm font-semibold text-[#0B192C] dark:text-slate-100">
                    {doc.extension.toUpperCase()} Archive File
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
                    Inline rendering is optimized for PDF, images, and text files. Download the
                    original {doc.extension.toUpperCase()} file to inspect it in its native
                    application.
                  </p>
                  <a
                    href={doc.downloadUrl}
                    className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download {doc.originalFilename}</span>
                  </a>
                </div>
              )}
            </div>

            {/* Right Metadata, Status & Audit Inspector */}
            <div className="lg:col-span-5 overflow-y-auto p-5 space-y-6 bg-white dark:bg-[#0F1C2E]">
              {msg && (
                <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-300">
                  {msg}
                </div>
              )}

              {/* Three-Status Control */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#0B192C] dark:text-slate-100">
                    Work Status
                  </span>
                  <DocumentStatusLabel status={doc.status} />
                </div>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-[#0B1524] rounded-lg">
                  {(['not_started', 'in_progress', 'completed'] as DocumentStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={saving}
                      onClick={() => handleStatusChange(st)}
                      className={`py-1.5 px-2 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                        doc.status === st
                          ? 'bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C]'
                          : 'text-slate-600 dark:text-slate-400 hover:text-[#0B192C] dark:hover:text-slate-100'
                      }`}
                    >
                      {st === 'not_started'
                        ? 'Not Started'
                        : st === 'in_progress'
                          ? 'In Progress'
                          : 'Completed'}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                  placeholder="Optional note when changing status..."
                  className="w-full px-3 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>

              {/* Metadata Form */}
              <form
                onSubmit={handleSaveMetadata}
                className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800"
              >
                <h3 className="text-xs font-semibold text-[#0B192C] dark:text-slate-100">
                  Document Metadata
                </h3>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Document Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Category
                    </label>
                    <select
                      value={editCategoryId}
                      onChange={(e) => setEditCategoryId(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Folder
                    </label>
                    <select
                      value={editFolderId}
                      onChange={(e) => setEditFolderId(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      <option value="">Root Vault</option>
                      {buildFolderTree(folders).map((node) => (
                        <option key={node.folder.id} value={node.folder.id}>
                          {node.path}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Reference No.
                    </label>
                    <input
                      type="text"
                      value={editRef}
                      onChange={(e) => setEditRef(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Document Date
                    </label>
                    <input
                      type="date"
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Tags
                  </label>
                  <input
                    type="text"
                    value={editTags}
                    onChange={(e) => setEditTags(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Description
                  </label>
                  <textarea
                    rows={2}
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] rounded-lg cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Metadata</span>
                </button>
              </form>

              {/* Secure Expiring Share Control */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#0B192C] dark:text-slate-100">
                    Secure Share Link
                  </span>
                  {doc.shareToken ? (
                    <button
                      type="button"
                      onClick={() => handleToggleShare(false)}
                      className="text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                    >
                      Revoke Link
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleToggleShare(true)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0B192C] dark:text-[#C59B38] hover:underline cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Enable 72h Expiring Link</span>
                    </button>
                  )}
                </div>
                {doc.shareToken && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={`${window.location.origin}/api/storage/shared/${doc.shareToken}`}
                      className="flex-1 px-2.5 py-1.5 text-[11px] font-mono bg-slate-50 dark:bg-[#0B1524] text-[#0B192C] dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(
                          `${window.location.origin}/api/storage/shared/${doc.shareToken}`,
                        );
                        setMsg('Expiring share link copied.');
                      }}
                      className="p-1.5 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Status History Timeline */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0B192C] dark:text-slate-100">
                  <History className="w-3.5 h-3.5" />
                  <span>Status Change History</span>
                </div>
                <div className="space-y-2">
                  {history.map((h) => (
                    <div
                      key={h.id}
                      className="text-xs bg-slate-50 dark:bg-[#0B1524] border border-slate-200 dark:border-slate-800 rounded-lg p-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-[#0B192C] dark:text-slate-100">
                          {h.previousStatus ? `${h.previousStatus} → ${h.newStatus}` : h.newStatus}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {formatDateTime(h.changedAt)}
                        </span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-400 mt-0.5">
                        By {h.changedByName}
                        {h.note ? ` · ${h.note}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
