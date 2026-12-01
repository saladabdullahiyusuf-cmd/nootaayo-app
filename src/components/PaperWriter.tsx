import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileCheck2,
  FilePlus2,
  FileText,
  FolderOpen,
  ImagePlus,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, uploadBatchWithProgress } from '../lib/api';
import {
  ASSET_TYPE_OPTIONS,
  type AssetType,
  type GeneratedPaperText,
  PAPER_TYPE_OPTIONS,
  type PaperFormData,
  type PaperType,
  type PartyPerson,
  type WakiilInfo,
  createDefaultFormData,
  createEmptyPerson,
  generateSomaliPaperText,
  getAssetSectionHeading,
  getDefaultAssetPhrase,
  getDefaultPriceHeading,
  getPartyBoxLabels,
  getRoleLabels,
} from '../lib/nootaayoPaperEngine';
import {
  generatePaperDocxBlob,
  generatePaperPdfBlob,
  triggerBlobDownload,
} from '../lib/nootaayoPaperExport';
import { formatDateTime } from '../lib/format';
import type {
  AuthSessionData,
  CategoryItem,
  FolderItem,
  PaperDraftItem,
  TenantLetterhead,
} from '../types/nootaayo';

interface PaperWriterProps {
  session: AuthSessionData;
  folders: FolderItem[];
  categories: CategoryItem[];
  isWriteBlocked: boolean;
  blockReason: string | null;
  onVaultUpdated: () => Promise<void>;
}

async function normalizeImageFileToDataUrl(
  file: File,
  maxSidePx: number,
  preferPng: boolean,
): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type.toLowerCase())) {
    throw new Error('Only PNG, JPG, or WEBP image files are supported.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image file must be 10 MB or smaller.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = rawDataUrl;
  });

  const scale = Math.min(1, maxSidePx / Math.max(img.width || 1, img.height || 1));
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawDataUrl;

  if (!preferPng) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);
  return preferPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.88);
}

export function PaperWriter({
  session,
  folders,
  categories,
  isWriteBlocked,
  blockReason,
  onVaultUpdated,
}: PaperWriterProps) {
  const [letterhead, setLetterhead] = useState<TenantLetterhead>(() => ({
    tenantId: session.tenant?.id || 0,
    officeName: session.tenant?.officeName || 'Nootaayo Office',
    officeTitleSo: `JAMHUURIYADDA FEDERAALKA SOOMAALIYA\n${(session.tenant?.officeName || 'XAFIISKA NOOTAAYAHA').toUpperCase()}`,
    officeTitleAr: 'جمهورية الصومال الفيدرالية\nمكتب توثيق العقود والاستشارات القانونية',
    officeTitleEn: `${(session.tenant?.officeName || 'NOOTAAYO').toUpperCase()} PUBLIC NOTARY`,
    notaryCity: session.tenant?.officeAddress?.split(',').pop()?.trim() || 'Muqdisho',
    officeAddress: session.tenant?.officeAddress || '',
    writerTitle: 'Avv.',
    writerName: session.profile.fullName || session.tenant?.ownerName || '',
    repPrefix: 'NTY',
    footerBrand: '',
    logoDataUrl: null,
  }));

  const [form, setForm] = useState<PaperFormData>(() => createDefaultFormData(null));
  const [autoSyncSpeech, setAutoSyncSpeech] = useState(true);
  const [speech, setSpeech] = useState<GeneratedPaperText>(() =>
    generateSomaliPaperText(createDefaultFormData(null), {
      tenantId: session.tenant?.id || 0,
      officeName: session.tenant?.officeName || 'Nootaayo Office',
      officeTitleSo: '',
      officeTitleAr: '',
      officeTitleEn: '',
      notaryCity: 'Muqdisho',
      officeAddress: session.tenant?.officeAddress || '',
      writerTitle: 'Avv.',
      writerName: session.profile.fullName || '',
      repPrefix: 'NTY',
      footerBrand: '',
      logoDataUrl: null,
    }),
  );

  const [activeFormStep, setActiveFormStep] = useState<'parties' | 'asset' | 'witnesses'>('parties');
  const [rightTab, setRightTab] = useState<'preview' | 'speech'>('preview');

  const [showLetterheadModal, setShowLetterheadModal] = useState(false);
  const [letterheadDraft, setLetterheadDraft] = useState<TenantLetterhead | null>(null);
  const [savingLetterhead, setSavingLetterhead] = useState(false);

  const [drafts, setDrafts] = useState<PaperDraftItem[]>([]);
  const [activeDraftId, setActiveDraftId] = useState<number | null>(null);
  const [showDraftsModal, setShowDraftsModal] = useState(false);

  const [vaultFolderId, setVaultFolderId] = useState<string>('');
  const [vaultCategoryId, setVaultCategoryId] = useState<string>('');
  const [vaultStatus, setVaultStatus] = useState<'not_started' | 'in_progress' | 'completed'>('completed');
  const [customDocTitle, setCustomDocTitle] = useState('');

  const [loadingInit, setLoadingInit] = useState(true);
  const [savingDraft, setSavingDraft] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [savingToVault, setSavingToVault] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const previewContainerRef = useRef<HTMLDivElement | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    setLoadingInit(true);
    try {
      const [lhRes, draftsRes] = await Promise.all([
        apiFetch<{ letterhead: TenantLetterhead }>('/api/tenant/paper-writer/letterhead'),
        apiFetch<{ drafts: PaperDraftItem[] }>('/api/tenant/paper-writer/drafts'),
      ]);
      setLetterhead(lhRes.letterhead);
      setDrafts(draftsRes.drafts || []);
      setForm((prev) => {
        const freshDefaults = createDefaultFormData(lhRes.letterhead);
        const isUneditedBlank =
          prev.sideA.length === 1 &&
          !prev.sideA[0].fullName &&
          prev.sideB.length === 1 &&
          !prev.sideB[0].fullName;
        if (!isUneditedBlank) return prev;
        return freshDefaults;
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load Paper Writer configuration.',
      });
    } finally {
      setLoadingInit(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  useEffect(() => {
    if (!autoSyncSpeech) return;
    setSpeech((prev) => {
      const generated = generateSomaliPaperText(form, letterhead);
      return {
        ...generated,
        extraClauses: prev.extraClauses,
      };
    });
  }, [form, letterhead, autoSyncSpeech]);

  const roles = useMemo(() => getRoleLabels(form), [form]);

  const suggestedDocumentTitle = useMemo(() => {
    if (customDocTitle.trim()) return customDocTitle.trim();
    const typeObj = PAPER_TYPE_OPTIONS.find((p) => p.value === form.paperType);
    const typeLabel =
      form.paperType === 'custom' && form.customPaperTitle.trim()
        ? form.customPaperTitle.trim()
        : typeObj?.labelSo.split('(')[0].trim() || 'Nootaayo';
    const sideAFirst = form.sideA[0]?.fullName?.trim();
    const sideBFirst = form.sideB[0]?.fullName?.trim();
    if (sideAFirst && sideBFirst) {
      return `${typeLabel} - ${sideAFirst} & ${sideBFirst}`;
    }
    return `${typeLabel} - ${form.documentDate}`;
  }, [customDocTitle, form]);

  const updatePerson = (
    side: 'sideA' | 'sideB',
    idx: number,
    patch: Partial<PartyPerson>,
  ) => {
    setForm((prev) => ({
      ...prev,
      [side]: prev[side].map((p, i) => (i === idx ? { ...p, ...patch } : p)),
    }));
  };

  const addPerson = (side: 'sideA' | 'sideB') => {
    setForm((prev) => ({
      ...prev,
      [side]: [...prev[side], createEmptyPerson(side === 'sideB' ? 'female' : 'male')],
    }));
  };

  const removePerson = (side: 'sideA' | 'sideB', idx: number) => {
    setForm((prev) => {
      if (prev[side].length <= 1) return prev;
      return {
        ...prev,
        [side]: prev[side].filter((_, i) => i !== idx),
      };
    });
  };

  const updateWakiil = (side: 'sideAWakiil' | 'sideBWakiil', patch: Partial<WakiilInfo>) => {
    setForm((prev) => ({
      ...prev,
      [side]: { ...prev[side], ...patch },
    }));
  };

  const handlePaperTypeChange = (nextType: PaperType) => {
    setForm((prev) => ({
      ...prev,
      paperType: nextType,
      priceTitle: getDefaultPriceHeading(nextType, prev.assetType),
      priceAmount:
        nextType === 'hibeeyn' && !prev.priceAmount.trim()
          ? 'Hibeeyn Bilaash Ah (Lacag La’aan)'
          : nextType !== 'hibeeyn' && prev.priceAmount === 'Hibeeyn Bilaash Ah (Lacag La’aan)'
            ? ''
            : prev.priceAmount,
    }));
  };

  const handleAssetTypeChange = (nextAsset: AssetType) => {
    setForm((prev) => ({
      ...prev,
      assetType: nextAsset,
      assetSubjectPhrase: getDefaultAssetPhrase(nextAsset),
      includeBoundaries: nextAsset === 'dhul' || nextAsset === 'guri',
      priceTitle: getDefaultPriceHeading(prev.paperType, nextAsset),
    }));
  };

  const openLetterheadEditor = () => {
    setLetterheadDraft({ ...letterhead });
    setShowLetterheadModal(true);
  };

  const handleLogoUpload = async (file: File | undefined) => {
    if (!file || !letterheadDraft) return;
    try {
      const dataUrl = await normalizeImageFileToDataUrl(file, 420, true);
      setLetterheadDraft({ ...letterheadDraft, logoDataUrl: dataUrl });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to process logo image.',
      });
    }
  };

  const handleSaveLetterhead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!letterheadDraft) return;
    setSavingLetterhead(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ letterhead: TenantLetterhead }>(
        '/api/tenant/paper-writer/letterhead',
        {
          method: 'PUT',
          body: JSON.stringify(letterheadDraft),
        },
      );
      setLetterhead(res.letterhead);
      setShowLetterheadModal(false);
      setNotice({
        type: 'success',
        text: 'Office letterhead, writer name, and logo settings updated.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save letterhead settings.',
      });
    } finally {
      setSavingLetterhead(false);
    }
  };

  const handleSaveDraft = async () => {
    setSavingDraft(true);
    setNotice(null);
    try {
      const payload = {
        title: suggestedDocumentTitle,
        paperType: form.paperType,
        assetType: form.assetType,
        referenceNumber: form.repNumber,
        fileFormat: form.fileFormat,
        formData: form,
        generatedText: speech,
      };
      if (activeDraftId) {
        const res = await apiFetch<{ draft: PaperDraftItem }>(
          `/api/tenant/paper-writer/drafts/${activeDraftId}`,
          { method: 'PATCH', body: JSON.stringify(payload) },
        );
        setDrafts((prev) => prev.map((d) => (d.id === activeDraftId ? res.draft : d)));
        setNotice({ type: 'success', text: `Draft "${res.draft.title}" updated.` });
      } else {
        const res = await apiFetch<{ draft: PaperDraftItem }>(
          '/api/tenant/paper-writer/drafts',
          { method: 'POST', body: JSON.stringify(payload) },
        );
        setActiveDraftId(res.draft.id);
        setDrafts((prev) => [res.draft, ...prev]);
        setNotice({ type: 'success', text: `Draft "${res.draft.title}" saved.` });
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save draft.',
      });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleLoadDraft = (draft: PaperDraftItem) => {
    const loadedForm = {
      ...createDefaultFormData(letterhead),
      ...(draft.formData as Partial<PaperFormData>),
    };
    const loadedSpeech = {
      ...generateSomaliPaperText(loadedForm, letterhead),
      ...(draft.generatedText as Partial<GeneratedPaperText>),
    };
    setAutoSyncSpeech(false);
    setForm(loadedForm);
    setSpeech(loadedSpeech);
    setActiveDraftId(draft.id);
    setCustomDocTitle(draft.title);
    setShowDraftsModal(false);
    setNotice({ type: 'success', text: `Loaded draft "${draft.title}".` });
  };

  const handleDeleteDraft = async (id: number) => {
    try {
      await apiFetch(`/api/tenant/paper-writer/drafts/${id}`, { method: 'DELETE' });
      setDrafts((prev) => prev.filter((d) => d.id !== id));
      if (activeDraftId === id) setActiveDraftId(null);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete draft.',
      });
    }
  };

  const createExportBlobAndFilename = async (): Promise<{
    blob: Blob;
    filename: string;
    mimeType: string;
  }> => {
    const cleanBase = suggestedDocumentTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/(^_|_$)/g, '')
      .slice(0, 72) || 'nootaayo_paper';

    if (form.fileFormat === 'docx') {
      const blob = await generatePaperDocxBlob(form, speech, letterhead);
      return {
        blob,
        filename: `${cleanBase}.docx`,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      };
    }

    if (!previewContainerRef.current) {
      throw new Error('Switch to Live Paper Preview before generating PDF.');
    }
    const blob = await generatePaperPdfBlob(previewContainerRef.current);
    return {
      blob,
      filename: `${cleanBase}.pdf`,
      mimeType: 'application/pdf',
    };
  };

  const handleDownloadPaper = async () => {
    setExporting(true);
    setNotice(null);
    try {
      if (form.fileFormat === 'pdf' && rightTab !== 'preview') {
        setRightTab('preview');
        await new Promise((r) => setTimeout(r, 120));
      }
      const { blob, filename } = await createExportBlobAndFilename();
      triggerBlobDownload(blob, filename);
      setNotice({
        type: 'success',
        text: `Downloaded ${filename} (${form.fileFormat.toUpperCase()}).`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Export failed.',
      });
    } finally {
      setExporting(false);
    }
  };

  const handleSaveToVault = async () => {
    if (isWriteBlocked) {
      setNotice({
        type: 'error',
        text: blockReason || 'Office writes are currently blocked. Settle subscription to save to vault.',
      });
      return;
    }
    setSavingToVault(true);
    setNotice(null);
    try {
      if (form.fileFormat === 'pdf' && rightTab !== 'preview') {
        setRightTab('preview');
        await new Promise((r) => setTimeout(r, 120));
      }
      const { blob, filename, mimeType } = await createExportBlobAndFilename();
      const file = new File([blob], filename, { type: mimeType });

      const matchedCatId =
        vaultCategoryId ||
        String(
          categories.find((c) => c.slug.includes('kala-gadasho') && form.paperType === 'kala_gadasho')?.id ||
            categories.find((c) => c.slug.includes('wakaalad') && form.paperType === 'wakaalad')?.id ||
            categories[0]?.id ||
            '',
        );

      const uploadCtrl = uploadBatchWithProgress(
        [file],
        {
          documentName: suggestedDocumentTitle,
          folderId: vaultFolderId || undefined,
          categoryId: matchedCatId || undefined,
          status: vaultStatus,
          referenceNumber: form.repNumber,
          documentDate: form.documentDate,
          description: `${speech.ujeeddo} — Generated by ${letterhead.writerTitle} ${letterhead.writerName}`.slice(
            0,
            400,
          ),
          tags: [form.paperType, form.assetType, form.fileFormat.toUpperCase()].join(', '),
        },
        () => {},
      );

      const uploadResult = await uploadCtrl.promise;
      const uploadedDoc = uploadResult.documents[0] as { id?: number } | undefined;

      // Also save/update the draft linked to this vaulted document
      const draftPayload = {
        title: suggestedDocumentTitle,
        paperType: form.paperType,
        assetType: form.assetType,
        referenceNumber: form.repNumber,
        fileFormat: form.fileFormat,
        documentId: uploadedDoc?.id ?? null,
        formData: form,
        generatedText: speech,
      };
      if (activeDraftId) {
        const res = await apiFetch<{ draft: PaperDraftItem }>(
          `/api/tenant/paper-writer/drafts/${activeDraftId}`,
          { method: 'PATCH', body: JSON.stringify(draftPayload) },
        );
        setDrafts((prev) => prev.map((d) => (d.id === activeDraftId ? res.draft : d)));
      } else {
        const res = await apiFetch<{ draft: PaperDraftItem }>(
          '/api/tenant/paper-writer/drafts',
          { method: 'POST', body: JSON.stringify(draftPayload) },
        );
        setActiveDraftId(res.draft.id);
        setDrafts((prev) => [res.draft, ...prev]);
      }

      await onVaultUpdated();
      setNotice({
        type: 'success',
        text: `Saved "${suggestedDocumentTitle}.${form.fileFormat}" directly into your Office Vault.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save paper to Office Vault.',
      });
    } finally {
      setSavingToVault(false);
    }
  };

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await normalizeImageFileToDataUrl(file, 960, false);
      setForm((prev) => ({
        ...prev,
        photos: [
          ...prev.photos,
          {
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            label: 'MASAWIRKA / D-AQOONSIGA',
            subjectName: '',
            imageDataUrl: dataUrl,
          },
        ],
      }));
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to attach photo.',
      });
    }
  };

  const activeWitnesses = form.witnesses.filter((w) => w.fullName.trim());

  const renderPartyFormSection = (
    title: string,
    roleHeading: string,
    sideKey: 'sideA' | 'sideB',
    wakiilKey: 'sideAWakiil' | 'sideBWakiil',
  ) => {
    const persons = form[sideKey];
    const wakiil = form[wakiilKey];

    return (
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 bg-slate-50/60 dark:bg-[#0A1422]/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
              {title}
            </div>
            <div className="text-sm font-bold text-[#0B192C] dark:text-[#C59B38]">
              {roleHeading}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => updateWakiil(wakiilKey, { enabled: !wakiil.enabled })}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                wakiil.enabled
                  ? 'bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] border-[#0B192C] dark:border-[#C59B38]'
                  : 'bg-white dark:bg-[#0F1C2E] text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-[#0B192C]'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>{wakiil.enabled ? 'Wakiil Active' : '+ Add Wakiil'}</span>
            </button>
            <button
              type="button"
              onClick={() => addPerson(sideKey)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-[#0F1C2E] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Person</span>
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {persons.map((person, idx) => (
            <div
              key={person.id}
              className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-700 rounded-lg p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Person #{idx + 1} ({person.gender === 'female' ? 'Dheddig / Female' : 'Lab / Male'})
                </span>
                <div className="flex items-center gap-2">
                  <div className="inline-flex rounded-md border border-slate-300 dark:border-slate-700 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => updatePerson(sideKey, idx, { gender: 'male' })}
                      className={`px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                        person.gender === 'male'
                          ? 'bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C]'
                          : 'bg-white dark:bg-[#0A1422] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Lab (M)
                    </button>
                    <button
                      type="button"
                      onClick={() => updatePerson(sideKey, idx, { gender: 'female' })}
                      className={`px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                        person.gender === 'female'
                          ? 'bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C]'
                          : 'bg-white dark:bg-[#0A1422] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Dheddig (F)
                    </button>
                  </div>
                  {persons.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removePerson(sideKey, idx)}
                      className="p-1 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded cursor-pointer"
                      title="Remove person"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Magaca oo Saddexan (Full Name)"
                  value={person.fullName}
                  onChange={(e) => updatePerson(sideKey, idx, { fullName: e.target.value })}
                  className="sm:col-span-2 w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                />
                <input
                  type="text"
                  placeholder={person.gender === 'female' ? 'Hooyadeed (Mother Name)' : 'Hooyadiis (Mother Name)'}
                  value={person.motherName}
                  onChange={(e) => updatePerson(sideKey, idx, { motherName: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                />
                <input
                  type="text"
                  placeholder={person.gender === 'female' ? 'Ku Dhalatay (Place & Year/Age)' : 'Ku Dhashay (Place & Year/Age)'}
                  value={person.birthPlaceYear}
                  onChange={(e) => updatePerson(sideKey, idx, { birthPlaceYear: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                />
                <input
                  type="text"
                  placeholder="Deggan (Residence)"
                  value={person.residence}
                  onChange={(e) => updatePerson(sideKey, idx, { residence: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                />
                <input
                  type="text"
                  placeholder="NIRA ID No."
                  value={person.niraId}
                  onChange={(e) => updatePerson(sideKey, idx, { niraId: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                />
              </div>
            </div>
          ))}
        </div>

        {wakiil.enabled && (
          <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800 rounded-lg p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[#0B192C] dark:text-amber-300">
                  Wakiil / Muwakal Representation
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                  This representative speaks & signs on behalf of the absent principal(s) above.
                </div>
              </div>
              <div className="inline-flex rounded-md border border-amber-300 dark:border-amber-700 overflow-hidden">
                <button
                  type="button"
                  onClick={() => updateWakiil(wakiilKey, { gender: 'male' })}
                  className={`px-2 py-1 text-[11px] font-medium cursor-pointer ${
                    wakiil.gender === 'male'
                      ? 'bg-[#0B192C] text-white'
                      : 'bg-white dark:bg-[#0A1422] text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Wakiil (M)
                </button>
                <button
                  type="button"
                  onClick={() => updateWakiil(wakiilKey, { gender: 'female' })}
                  className={`px-2 py-1 text-[11px] font-medium cursor-pointer ${
                    wakiil.gender === 'female'
                      ? 'bg-[#0B192C] text-white'
                      : 'bg-white dark:bg-[#0A1422] text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Wakiilad (F)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Magaca Wakiilka (Representative Name)"
                value={wakiil.fullName}
                onChange={(e) => updateWakiil(wakiilKey, { fullName: e.target.value })}
                className="sm:col-span-2 w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <input
                type="text"
                placeholder={wakiil.gender === 'female' ? 'Hooyadeed' : 'Hooyadiis'}
                value={wakiil.motherName}
                onChange={(e) => updateWakiil(wakiilKey, { motherName: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <input
                type="text"
                placeholder={wakiil.gender === 'female' ? 'Ku Dhalatay' : 'Ku Dhashay'}
                value={wakiil.birthPlaceYear}
                onChange={(e) => updateWakiil(wakiilKey, { birthPlaceYear: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <input
                type="text"
                placeholder="Deggan (Residence)"
                value={wakiil.residence}
                onChange={(e) => updateWakiil(wakiilKey, { residence: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <input
                type="text"
                placeholder="NIRA ID No."
                value={wakiil.niraId}
                onChange={(e) => updateWakiil(wakiilKey, { niraId: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <input
                type="text"
                placeholder="Wakaalad No. (e.g. W/104/2026)"
                value={wakiil.wakaaladRef}
                onChange={(e) => updateWakiil(wakiilKey, { wakaaladRef: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <input
                type="text"
                placeholder="Taariikhda Wakaaladda (DD/MM/YYYY)"
                value={wakiil.wakaaladDate}
                onChange={(e) => updateWakiil(wakiilKey, { wakaaladDate: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
              />
              <input
                type="text"
                placeholder="Xafiiska Soo Saaray Wakaaladda (Optional)"
                value={wakiil.wakaaladOffice}
                onChange={(e) => updateWakiil(wakiilKey, { wakaaladOffice: e.target.value })}
                className="sm:col-span-2 w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
              />
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Top Bar: Auto-Filled Office Identity, Logo Editor, Drafts & Extension Choice */}
      <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          {letterhead.logoDataUrl ? (
            <img
              src={letterhead.logoDataUrl}
              alt="Office Logo"
              className="w-11 h-11 rounded-lg object-contain border border-slate-200 dark:border-slate-700 bg-white shrink-0"
            />
          ) : (
            <div className="w-11 h-11 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0A1422] flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5 text-[#0B192C] dark:text-[#C59B38]" />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-base font-bold text-[#0B192C] dark:text-slate-100 truncate">
              Nootaayo Legal Paper Writer
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              Auto-filled: <span className="font-semibold text-slate-700 dark:text-slate-200">{letterhead.officeName}</span> ·{' '}
              <span>{letterhead.writerTitle} {letterhead.writerName}</span> ·{' '}
              <span>{letterhead.notaryCity}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openLetterheadEditor}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5 text-[#C59B38]" />
            <span>Office Header & Logo</span>
          </button>

          <button
            type="button"
            onClick={() => setShowDraftsModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Drafts ({drafts.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const blank = createDefaultFormData(letterhead);
              setForm(blank);
              setActiveDraftId(null);
              setCustomDocTitle('');
              setAutoSyncSpeech(true);
              setSpeech(generateSomaliPaperText(blank, letterhead));
              setNotice(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-[#0A1422] text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>New Paper</span>
          </button>

          <div className="inline-flex items-center rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden">
            <button
              type="button"
              onClick={() => setForm((p) => ({ ...p, fileFormat: 'pdf' }))}
              className={`px-3 py-2 text-xs font-semibold cursor-pointer ${
                form.fileFormat === 'pdf'
                  ? 'bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C]'
                  : 'bg-white dark:bg-[#0A1422] text-slate-600 dark:text-slate-300'
              }`}
            >
              .PDF
            </button>
            <button
              type="button"
              onClick={() => setForm((p) => ({ ...p, fileFormat: 'docx' }))}
              className={`px-3 py-2 text-xs font-semibold cursor-pointer ${
                form.fileFormat === 'docx'
                  ? 'bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C]'
                  : 'bg-white dark:bg-[#0A1422] text-slate-600 dark:text-slate-300'
              }`}
            >
              .DOCX (Word)
            </button>
          </div>
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN: FORM */}
        <div className="xl:col-span-6 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="border-b border-slate-200 dark:border-slate-800 px-4 pt-3 flex items-center gap-1 overflow-x-auto">
            {[
              { id: 'parties', label: '1. Paper & Parties', icon: Users },
              { id: 'asset', label: '2. Specs, Soohdin & Price', icon: FileText },
              { id: 'witnesses', label: '3. Witnesses & Photos', icon: CheckCircle2 },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeFormStep === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveFormStep(tab.id as typeof activeFormStep)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
                    active
                      ? 'border-[#0B192C] dark:border-[#C59B38] text-[#0B192C] dark:text-[#C59B38]'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="p-4 space-y-4">
            {loadingInit ? (
              <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                Loading office letterhead & writer workspace...
              </div>
            ) : activeFormStep === 'parties' ? (
              <>
                {/* Agreement Type & Metadata */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Paper Type (Nooca Warqadda)
                    </label>
                    <select
                      value={form.paperType}
                      onChange={(e) => handlePaperTypeChange(e.target.value as PaperType)}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      {PAPER_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.labelSo}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Subject / Asset Type (Hantida)
                    </label>
                    <select
                      value={form.assetType}
                      onChange={(e) => handleAssetTypeChange(e.target.value as AssetType)}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      {ASSET_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.labelSo}
                        </option>
                      ))}
                    </select>
                  </div>

                  {form.paperType === 'custom' && (
                    <>
                      <input
                        type="text"
                        placeholder="Custom Ujeeddo Title (e.g. HESHIIS DEYN / DAMMIIN)"
                        value={form.customPaperTitle}
                        onChange={(e) => setForm((p) => ({ ...p, customPaperTitle: e.target.value }))}
                        className="sm:col-span-2 w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                      <input
                        type="text"
                        placeholder="Side A Role Label (e.g. DAMMIIN / DHINACA 1AAD)"
                        value={form.customSideALabel}
                        onChange={(e) => setForm((p) => ({ ...p, customSideALabel: e.target.value }))}
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                      <input
                        type="text"
                        placeholder="Side B Role Label (e.g. DHINACA 2AAD)"
                        value={form.customSideBLabel}
                        onChange={(e) => setForm((p) => ({ ...p, customSideBLabel: e.target.value }))}
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                    </>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Document Date (Taariikhda)
                    </label>
                    <input
                      type="text"
                      value={form.documentDate}
                      onChange={(e) => setForm((p) => ({ ...p, documentDate: e.target.value }))}
                      className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      REP Number (Lambarka Diiwaanka)
                    </label>
                    <input
                      type="text"
                      value={form.repNumber}
                      onChange={(e) => setForm((p) => ({ ...p, repNumber: e.target.value }))}
                      className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>

                {renderPartyFormSection('Side A (Dhinaca Wareejinaya)', roles.sideATableHeader, 'sideA', 'sideAWakiil')}
                {renderPartyFormSection('Side B (Dhinaca Qaadanaya)', roles.sideBTableHeader, 'sideB', 'sideBWakiil')}
              </>
            ) : activeFormStep === 'asset' ? (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Subject Phrase in Somali Speech (e.g. booska banaan, nus boos, gaariga, guriga)
                  </label>
                  <input
                    type="text"
                    value={form.assetSubjectPhrase}
                    onChange={(e) => setForm((p) => ({ ...p, assetSubjectPhrase: e.target.value }))}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>

                {(form.assetType === 'dhul' || form.assetType === 'guri') && (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5">
                    <div className="text-xs font-bold text-[#0B192C] dark:text-slate-100">
                      {getAssetSectionHeading(form.assetType)}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        placeholder="Degmada (District)"
                        value={form.district}
                        onChange={(e) => setForm((p) => ({ ...p, district: e.target.value }))}
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Deegaanka / Xaafadda (Area)"
                        value={form.area}
                        onChange={(e) => setForm((p) => ({ ...p, area: e.target.value }))}
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Cabirka (e.g. 20x15 Mitter)"
                        value={form.dimensions}
                        onChange={(e) => setForm((p) => ({ ...p, dimensions: e.target.value }))}
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Lotto No. (e.g. 1604-XD)"
                        value={form.lottoNo}
                        onChange={(e) => setForm((p) => ({ ...p, lottoNo: e.target.value }))}
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="W.M. Lambar & Taariikh (e.g. 03304/2024, Tr 28/08/2024)"
                        value={form.wmNumberDate}
                        onChange={(e) => setForm((p) => ({ ...p, wmNumberDate: e.target.value }))}
                        className="sm:col-span-2 w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Kana soo baxday (Previous Notary / Issuing Office)"
                        value={form.wmSourceOffice}
                        onChange={(e) => setForm((p) => ({ ...p, wmSourceOffice: e.target.value }))}
                        className="sm:col-span-2 w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                    </div>
                  </div>
                )}

                {form.assetType === 'gaari' && (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5">
                    <div className="text-xs font-bold text-[#0B192C] dark:text-slate-100">
                      TILMAAMAHA GAARIGA
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        placeholder="Nooca Gaariga (e.g. Toyota Prado)"
                        value={form.vehicleMakeModel}
                        onChange={(e) => setForm((p) => ({ ...p, vehicleMakeModel: e.target.value }))}
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Taargada (Plate No.)"
                        value={form.vehiclePlateNo}
                        onChange={(e) => setForm((p) => ({ ...p, vehiclePlateNo: e.target.value }))}
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Lambarka Shasiga (Chassis / VIN)"
                        value={form.vehicleChassisNo}
                        onChange={(e) => setForm((p) => ({ ...p, vehicleChassisNo: e.target.value }))}
                        className="sm:col-span-2 w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Midabka & Sanadka (Color & Year)"
                        value={form.vehicleColorYear}
                        onChange={(e) => setForm((p) => ({ ...p, vehicleColorYear: e.target.value }))}
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Mootoor / CC"
                        value={form.vehicleEngine}
                        onChange={(e) => setForm((p) => ({ ...p, vehicleEngine: e.target.value }))}
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                    </div>
                  </div>
                )}

                {form.assetType === 'custom' && (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0B192C] dark:text-slate-100">
                        TILMAAMAHA HANTIDA (Custom Rows)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            customSpecRows: [
                              ...p.customSpecRows,
                              { id: String(Date.now()), label: '', value: '' },
                            ],
                          }))
                        }
                        className="text-xs font-medium text-[#0B192C] dark:text-[#C59B38] hover:underline cursor-pointer"
                      >
                        + Add Row
                      </button>
                    </div>
                    {form.customSpecRows.map((row, idx) => (
                      <div key={row.id} className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="Label"
                          value={row.label}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              customSpecRows: p.customSpecRows.map((r, i) =>
                                i === idx ? { ...r, label: e.target.value } : r,
                              ),
                            }))
                          }
                          className="w-1/3 px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                        />
                        <input
                          type="text"
                          placeholder="Value"
                          value={row.value}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              customSpecRows: p.customSpecRows.map((r, i) =>
                                i === idx ? { ...r, value: e.target.value } : r,
                              ),
                            }))
                          }
                          className="flex-1 px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setForm((p) => ({
                              ...p,
                              customSpecRows: p.customSpecRows.filter((_, i) => i !== idx),
                            }))
                          }
                          className="p-1 text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {form.paperType === 'kiro' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      placeholder="Muddada Kirada (e.g. 12 Bilood)"
                      value={form.leaseDuration}
                      onChange={(e) => setForm((p) => ({ ...p, leaseDuration: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                    />
                    <input
                      type="text"
                      placeholder="Kirada Bisha (e.g. US$ 350 / Bil)"
                      value={form.leaseMonthlyAmount}
                      onChange={(e) => setForm((p) => ({ ...p, leaseMonthlyAmount: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                    />
                  </div>
                )}

                {form.paperType === 'wakaalad' && (
                  <textarea
                    rows={2}
                    placeholder="Ujeeddada / Xaddiga Wakaaladda (Power of Attorney Scope)"
                    value={form.wakaaladScope}
                    onChange={(e) => setForm((p) => ({ ...p, wakaaladScope: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                )}

                {/* Soohdinta Dhulka */}
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#0B192C] dark:text-slate-100">
                      SOOHDINTA DHULKA (Boundaries)
                    </span>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.includeBoundaries}
                        onChange={(e) => setForm((p) => ({ ...p, includeBoundaries: e.target.checked }))}
                      />
                      <span>Include in Paper</span>
                    </label>
                  </div>
                  {form.includeBoundaries && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        placeholder="Bari (East)"
                        value={form.boundaryEast}
                        onChange={(e) => setForm((p) => ({ ...p, boundaryEast: e.target.value }))}
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Galbeed (West)"
                        value={form.boundaryWest}
                        onChange={(e) => setForm((p) => ({ ...p, boundaryWest: e.target.value }))}
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Waqooyi (North)"
                        value={form.boundaryNorth}
                        onChange={(e) => setForm((p) => ({ ...p, boundaryNorth: e.target.value }))}
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Koofur (South)"
                        value={form.boundarySouth}
                        onChange={(e) => setForm((p) => ({ ...p, boundarySouth: e.target.value }))}
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                    </div>
                  )}
                </div>

                {/* Price & Origin */}
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5">
                  <div className="text-xs font-bold text-[#0B192C] dark:text-slate-100">
                    Qiimaha & Asalka Magaca (Value & Origin)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      placeholder="Qiimaha (e.g. US$. 1,000)"
                      value={form.priceAmount}
                      onChange={(e) => setForm((p) => ({ ...p, priceAmount: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                    />
                    <input
                      type="text"
                      placeholder="Qoraalka Lacagta (e.g. Kun doolar)"
                      value={form.priceWords}
                      onChange={(e) => setForm((p) => ({ ...p, priceWords: e.target.value }))}
                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                    />
                  </div>
                  <textarea
                    rows={3}
                    placeholder="Asalka Magaca:- (e.g. Cabdullaahi Weheliye Shuute Rasiid lambar 0108620. Tr 25/12/2022...)"
                    value={form.originDetails}
                    onChange={(e) => setForm((p) => ({ ...p, originDetails: e.target.value }))}
                    className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Witnesses */}
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#0B192C] dark:text-slate-100">
                      SAXIIXA MARKHAATIYAASHA (Witnesses)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          witnesses: [
                            ...p.witnesses,
                            { id: String(Date.now()), fullName: '', phone: '', niraId: '' },
                          ],
                        }))
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0B192C] dark:text-[#C59B38] hover:underline cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Witness</span>
                    </button>
                  </div>
                  {form.witnesses.map((w, idx) => (
                    <div key={w.id} className="grid grid-cols-12 gap-2 items-center">
                      <span className="col-span-1 text-xs font-mono text-slate-500">{idx + 1}-</span>
                      <input
                        type="text"
                        placeholder="Magaca Markhaatiga"
                        value={w.fullName}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            witnesses: p.witnesses.map((x, i) =>
                              i === idx ? { ...x, fullName: e.target.value } : x,
                            ),
                          }))
                        }
                        className="col-span-6 px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Tel / NIRA (Opt.)"
                        value={w.phone}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            witnesses: p.witnesses.map((x, i) =>
                              i === idx ? { ...x, phone: e.target.value } : x,
                            ),
                          }))
                        }
                        className="col-span-4 px-2.5 py-1.5 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            witnesses: p.witnesses.filter((_, i) => i !== idx),
                          }))
                        }
                        className="col-span-1 p-1 text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Certification Date */}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Page 2 Certification Date (Taariikhda Caddeynta)
                  </label>
                  <input
                    type="text"
                    value={form.certificationDate}
                    onChange={(e) => setForm((p) => ({ ...p, certificationDate: e.target.value }))}
                    className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>

                {/* Optional Page 3 Photos */}
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-[#0B192C] dark:text-slate-100">
                        Page 3 Photos & ID Cards (Optional)
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Attach party/wakiil/witness photos or NIRA identity cards.
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] rounded-lg cursor-pointer">
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>Add Photo</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handlePhotoUpload(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  {form.photos.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {form.photos.map((ph, idx) => (
                        <div
                          key={ph.id}
                          className="border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 space-y-2 bg-slate-50 dark:bg-[#0A1422]"
                        >
                          <img
                            src={ph.imageDataUrl}
                            alt={ph.label}
                            className="w-full h-32 object-cover rounded border border-slate-200 dark:border-slate-700 bg-white"
                          />
                          <input
                            type="text"
                            placeholder="Heading (e.g. MASAWIRKA ISKA IIBIYAHA)"
                            value={ph.label}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                photos: p.photos.map((x, i) =>
                                  i === idx ? { ...x, label: e.target.value } : x,
                                ),
                              }))
                            }
                            className="w-full px-2 py-1 text-[11px] bg-white dark:bg-[#0F1C2E] border border-slate-300 dark:border-slate-700 rounded"
                          />
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              placeholder="Person Full Name"
                              value={ph.subjectName}
                              onChange={(e) =>
                                setForm((p) => ({
                                  ...p,
                                  photos: p.photos.map((x, i) =>
                                    i === idx ? { ...x, subjectName: e.target.value } : x,
                                  ),
                                }))
                              }
                              className="flex-1 px-2 py-1 text-[11px] bg-white dark:bg-[#0F1C2E] border border-slate-300 dark:border-slate-700 rounded"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setForm((p) => ({
                                  ...p,
                                  photos: p.photos.filter((_, i) => i !== idx),
                                }))
                              }
                              className="p-1 text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: LIVE PAPER PREVIEW & SPEECH EDITOR */}
        <div className="xl:col-span-6 space-y-4">
          <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="border-b border-slate-200 dark:border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setRightTab('preview')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                    rightTab === 'preview'
                      ? 'bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C]'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Live A4 Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('speech')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                    rightTab === 'speech'
                      ? 'bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C]'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Edit Generated Speech</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                {!autoSyncSpeech && (
                  <button
                    type="button"
                    onClick={() => {
                      setAutoSyncSpeech(true);
                      setSpeech((prev) => ({
                        ...generateSomaliPaperText(form, letterhead),
                        extraClauses: prev.extraClauses,
                      }));
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 rounded-md cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Re-sync Somali Grammar</span>
                  </button>
                )}
              </div>
            </div>

            {rightTab === 'speech' ? (
              <div className="p-4 space-y-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Auto-generated with Somali singular/plural/gender & Wakiil grammar. Edit any paragraph freely; click "Re-sync Somali Grammar" anytime to regenerate from the form.
                </div>

                {[
                  { key: 'ujeeddo' as const, label: 'UJEEDDO', rows: 2 },
                  { key: 'openingParagraph' as const, label: 'Hordhaca Nootaayaha (Opening)', rows: 3 },
                  { key: 'sideASpeechTitle' as const, label: 'Side A Speech Heading', rows: 1 },
                  { key: 'sideASpeechBody' as const, label: 'Hadalka Dhinaca A (Side A Speech)', rows: 6 },
                  { key: 'sideBSpeechTitle' as const, label: 'Side B Speech Heading', rows: 1 },
                  { key: 'sideBSpeechBody' as const, label: 'Hadalka Dhinaca B (Side B Speech)', rows: 4 },
                  { key: 'extraClauses' as const, label: 'Qodobbo Dheeraad Ah (Optional Extra Clauses)', rows: 3 },
                  { key: 'notaryCertParagraph' as const, label: 'Caddeynta Nootaayaha (Page 2)', rows: 4 },
                ].map((field) => (
                  <div key={field.key}>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {field.label}
                    </label>
                    <textarea
                      rows={field.rows}
                      value={speech[field.key]}
                      onChange={(e) => {
                        setAutoSyncSpeech(false);
                        setSpeech((prev) => ({ ...prev, [field.key]: e.target.value }));
                      }}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                ))}
              </div>
            ) : (
              /* LIVE A4 PAPER PREVIEW (Explicit Hex Colors for html2canvas-pro / PDF fidelity) */
              <div className="p-4 bg-slate-100 dark:bg-[#060E1A] overflow-auto max-h-[820px]">
                <div ref={previewContainerRef} className="space-y-6 mx-auto max-w-[794px]">
                  {/* PAGE 1 */}
                  <div
                    className="nootaayo-a4-page shadow-sm mx-auto"
                    style={{
                      backgroundColor: '#ffffff',
                      color: '#111827',
                      width: '794px',
                      minHeight: '1122px',
                      padding: '38px 46px',
                      fontFamily: '"Times New Roman", Georgia, serif',
                      fontSize: '13.5px',
                      lineHeight: '1.42',
                      boxSizing: 'border-box',
                    }}
                  >
                    {/* Bilingual Header */}
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 112px 1fr',
                        alignItems: 'center',
                        gap: '10px',
                        paddingBottom: '8px',
                        borderBottom: '3px double #111827',
                      }}
                    >
                      <div style={{ color: '#0b2868', fontWeight: 700, fontSize: '12.5px', lineHeight: 1.35 }}>
                        {letterhead.officeTitleSo
                          .split('\n')
                          .filter(Boolean)
                          .map((line, i) => (
                            <div key={i}>{line}</div>
                          ))}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                        {letterhead.logoDataUrl ? (
                          <img
                            src={letterhead.logoDataUrl}
                            alt="Logo"
                            style={{ width: '82px', height: '82px', objectFit: 'contain' }}
                          />
                        ) : (
                          <div
                            style={{
                              width: '78px',
                              height: '78px',
                              border: '2px solid #0b2868',
                              borderRadius: '999px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#0b2868',
                              fontWeight: 700,
                              fontSize: '14px',
                            }}
                          >
                            {letterhead.repPrefix}
                          </div>
                        )}
                      </div>
                      <div
                        dir="rtl"
                        style={{
                          color: '#0b2868',
                          fontWeight: 700,
                          fontSize: '14px',
                          lineHeight: 1.45,
                          textAlign: 'right',
                        }}
                      >
                        {letterhead.officeTitleAr
                          .split('\n')
                          .filter(Boolean)
                          .map((line, i) => (
                            <div key={i}>{line}</div>
                          ))}
                      </div>
                    </div>

                    <div
                      style={{
                        textAlign: 'center',
                        color: '#0b2868',
                        fontWeight: 700,
                        fontSize: '12.5px',
                        padding: '4px 0 8px 0',
                        borderBottom: '1px solid #111827',
                      }}
                    >
                      {letterhead.officeTitleEn}
                    </div>

                    {/* Ujeeddo & Opening */}
                    <div style={{ marginTop: '10px', fontWeight: 700, textDecoration: 'underline' }}>
                      {speech.ujeeddo}
                    </div>
                    <p style={{ marginTop: '6px', textAlign: 'justify' }}>{speech.openingParagraph}</p>

                    {/* Main Legal Spec Table */}
                    <table
                      style={{
                        width: '100%',
                        borderCollapse: 'collapse',
                        marginTop: '10px',
                        fontSize: '12.5px',
                      }}
                    >
                      <tbody>
                        <tr>
                          {[
                            { header: roles.sideATableHeader, persons: form.sideA, wakiil: form.sideAWakiil },
                            { header: roles.sideBTableHeader, persons: form.sideB, wakiil: form.sideBWakiil },
                          ].map((col, cIdx) => (
                            <td
                              key={cIdx}
                              style={{
                                width: '50%',
                                border: '1px solid #1f2937',
                                padding: '6px 8px',
                                verticalAlign: 'top',
                              }}
                            >
                              {col.persons.map((p, pIdx) => {
                                const lbl = getPartyBoxLabels(p.gender);
                                return (
                                  <div key={p.id} style={{ marginTop: pIdx > 0 ? '8px' : 0 }}>
                                    <div style={{ fontWeight: 700, textDecoration: 'underline' }}>
                                      {pIdx === 0 ? `${col.header} :- ` : `${pIdx + 1}- `}
                                      {(p.fullName || '[MAGACA]').toUpperCase()}
                                    </div>
                                    <div><strong>{lbl.motherLabel}:</strong> {p.motherName || '—'}</div>
                                    <div><strong>{lbl.birthLabel}:</strong> {p.birthPlaceYear || '—'}</div>
                                    <div><strong>{lbl.residenceLabel}:</strong> {p.residence || '—'}</div>
                                    <div><strong>{lbl.niraLabel}:</strong> {p.niraId || '—'}</div>
                                    {p.phone?.trim() && <div><strong>Tel:</strong> {p.phone}</div>}
                                  </div>
                                );
                              })}
                              {col.wakiil.enabled && (
                                <div style={{ marginTop: '8px', paddingTop: '6px', borderTop: '1px dashed #9ca3af' }}>
                                  <div style={{ fontWeight: 700, color: '#0b2868', textDecoration: 'underline' }}>
                                    {col.wakiil.gender === 'female' ? 'WAKIILADDA :- ' : 'WAKIILKA :- '}
                                    {(col.wakiil.fullName || '[WAKIIL]').toUpperCase()}
                                  </div>
                                  <div><strong>{getPartyBoxLabels(col.wakiil.gender).motherLabel}:</strong> {col.wakiil.motherName || '—'}</div>
                                  <div><strong>{getPartyBoxLabels(col.wakiil.gender).birthLabel}:</strong> {col.wakiil.birthPlaceYear || '—'}</div>
                                  <div><strong>Wakaalad No.:</strong> {col.wakiil.wakaaladRef || '—'} {col.wakiil.wakaaladDate ? `· Tr ${col.wakiil.wakaaladDate}` : ''}</div>
                                </div>
                              )}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td
                            style={{
                              width: '50%',
                              border: '1px solid #1f2937',
                              padding: '6px 8px',
                              verticalAlign: 'top',
                            }}
                          >
                            <div style={{ fontWeight: 700, textDecoration: 'underline', marginBottom: '4px' }}>
                              {getAssetSectionHeading(form.assetType)}
                            </div>
                            {(form.assetType === 'dhul' || form.assetType === 'guri') && (
                              <>
                                {form.district && <div><strong>Degmada:</strong> {form.district}</div>}
                                {form.area && <div><strong>Deegaanka:</strong> {form.area}</div>}
                                {form.dimensions && (
                                  <div>
                                    <strong>Cabirka:</strong>{' '}
                                    <span style={{ color: '#b91c1c', fontWeight: 700 }}>{form.dimensions}</span>
                                  </div>
                                )}
                                {form.lottoNo && <div><strong>Lotto No.:</strong> {form.lottoNo}</div>}
                                {form.wmNumberDate && <div><strong>W.M. Lambar:</strong> {form.wmNumberDate}</div>}
                                {form.wmSourceOffice && <div>{form.wmSourceOffice}</div>}
                              </>
                            )}
                            {form.assetType === 'gaari' && (
                              <>
                                {form.vehicleMakeModel && <div><strong>Nooca Gaariga:</strong> <span style={{ color: '#b91c1c', fontWeight: 700 }}>{form.vehicleMakeModel}</span></div>}
                                {form.vehiclePlateNo && <div><strong>Taargada:</strong> {form.vehiclePlateNo}</div>}
                                {form.vehicleChassisNo && <div><strong>Shasiga (VIN):</strong> {form.vehicleChassisNo}</div>}
                                {form.vehicleColorYear && <div><strong>Midabka/Sanadka:</strong> {form.vehicleColorYear}</div>}
                                {form.vehicleEngine && <div><strong>Mootoor:</strong> {form.vehicleEngine}</div>}
                              </>
                            )}
                            {form.assetType === 'custom' &&
                              form.customSpecRows.map((r) => (
                                <div key={r.id}>
                                  <strong>{r.label}:</strong> {r.value}
                                </div>
                              ))}
                          </td>
                          <td
                            style={{
                              width: '50%',
                              border: '1px solid #1f2937',
                              padding: '6px 8px',
                              verticalAlign: 'top',
                            }}
                          >
                            {form.includeBoundaries && (
                              <div style={{ marginBottom: '10px' }}>
                                <div style={{ fontWeight: 700, textDecoration: 'underline', marginBottom: '4px' }}>
                                  SOOHDINTA DHULKA.
                                </div>
                                <div>
                                  <strong>Bari:</strong>{' '}
                                  <span style={{ color: '#b91c1c', fontWeight: 700 }}>{form.boundaryEast || '—'}</span>{' '}
                                  <strong>Galbeed:</strong> {form.boundaryWest || '—'}
                                </div>
                                <div>
                                  <strong>Waqooyi:</strong> {form.boundaryNorth || '—'}{' '}
                                  <strong>Koofur:</strong> {form.boundarySouth || '—'}
                                </div>
                              </div>
                            )}
                            <div style={{ fontWeight: 700, textDecoration: 'underline', marginBottom: '4px' }}>
                              {form.priceTitle.trim() || getDefaultPriceHeading(form.paperType, form.assetType)}
                            </div>
                            <div>
                              <span style={{ color: '#b91c1c', fontWeight: 700, fontSize: '14px' }}>
                                {form.priceAmount || (form.paperType === 'hibeeyn' ? 'Hibeeyn Bilaash Ah' : '—')}
                              </span>
                              {form.priceWords.trim() && (
                                <span style={{ fontWeight: 700 }}> ({form.priceWords.trim()})</span>
                              )}
                            </div>
                          </td>
                        </tr>
                        {form.originDetails.trim() && (
                          <tr>
                            <td colSpan={2} style={{ border: '1px solid #1f2937', padding: '6px 8px' }}>
                              <strong style={{ textDecoration: 'underline' }}>Asalka Magaca:-</strong>{' '}
                              {form.originDetails}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>

                    {/* Speeches */}
                    <p style={{ marginTop: '12px', textAlign: 'justify' }}>
                      <strong style={{ textDecoration: 'underline' }}>{speech.sideASpeechTitle},</strong>{' '}
                      {speech.sideASpeechBody}
                    </p>
                    <p style={{ marginTop: '10px', textAlign: 'justify' }}>
                      <strong style={{ textDecoration: 'underline' }}>{speech.sideBSpeechTitle},</strong>{' '}
                      {speech.sideBSpeechBody}
                    </p>
                    {speech.extraClauses.trim() && (
                      <p style={{ marginTop: '8px', textAlign: 'justify' }}>{speech.extraClauses}</p>
                    )}

                    {/* Witnesses */}
                    <div style={{ marginTop: '16px', textAlign: 'center' }}>
                      <div style={{ fontWeight: 700, textDecoration: 'underline', marginBottom: '8px' }}>
                        SAXIIXA MARKHAATIYAASHA.
                      </div>
                      <div style={{ fontWeight: 700, fontSize: '12.5px' }}>
                        {activeWitnesses.length > 0
                          ? activeWitnesses
                              .map(
                                (w, idx) =>
                                  `${idx + 1}- ${w.fullName.toUpperCase()}${w.phone.trim() ? ` (${w.phone})` : ''}`,
                              )
                              .join('   ')
                          : '1- _________________   2- _________________   3- _________________'}
                      </div>
                      <div style={{ marginTop: '20px', letterSpacing: '0.5px' }}>
                        {(activeWitnesses.length > 0 ? activeWitnesses : [1, 2, 3])
                          .map(() => '_____________________')
                          .join('    ')}
                      </div>
                    </div>
                  </div>

                  {/* PAGE 2 — BOGGA LABAAD */}
                  <div
                    className="nootaayo-a4-page shadow-sm mx-auto"
                    style={{
                      backgroundColor: '#ffffff',
                      color: '#111827',
                      width: '794px',
                      minHeight: '1122px',
                      padding: '48px 46px',
                      fontFamily: '"Times New Roman", Georgia, serif',
                      fontSize: '14px',
                      lineHeight: '1.5',
                      boxSizing: 'border-box',
                    }}
                  >
                    <div
                      style={{
                        textAlign: 'center',
                        fontWeight: 700,
                        textDecoration: 'underline',
                        fontSize: '16px',
                        marginBottom: '34px',
                      }}
                    >
                      BOGGA LABAAD
                    </div>

                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: '24px',
                        marginBottom: '34px',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, textDecoration: 'underline', marginBottom: '12px' }}>
                          {roles.sideASignHeader}
                        </div>
                        <div style={{ fontWeight: 700 }}>
                          {form.sideAWakiil.enabled
                            ? (form.sideAWakiil.fullName || '[WAKIIL]').toUpperCase()
                            : roles.sideADisplayNames}
                        </div>
                        {roles.sideASubCaption && (
                          <div style={{ fontSize: '12px', fontStyle: 'italic', marginTop: '2px' }}>
                            {roles.sideASubCaption}
                          </div>
                        )}
                        <div style={{ marginTop: '34px' }}>__________________________</div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 700, textDecoration: 'underline', marginBottom: '12px' }}>
                          {roles.sideBSignHeader}
                        </div>
                        <div style={{ fontWeight: 700 }}>
                          {form.sideBWakiil.enabled
                            ? (form.sideBWakiil.fullName || '[WAKIIL]').toUpperCase()
                            : roles.sideBDisplayNames}
                        </div>
                        {roles.sideBSubCaption && (
                          <div style={{ fontSize: '12px', fontStyle: 'italic', marginTop: '2px' }}>
                            {roles.sideBSubCaption}
                          </div>
                        )}
                        <div style={{ marginTop: '34px' }}>__________________________</div>
                      </div>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontWeight: 700,
                        marginBottom: '8px',
                      }}
                    >
                      <span style={{ color: '#b91c1c', textDecoration: 'underline' }}>
                        {form.repNumber}
                      </span>
                      <span style={{ color: '#b91c1c' }}>(CADEYNTA NOOTAAYAHA)</span>
                      <span style={{ textDecoration: 'underline' }}>
                        Tr. {form.certificationDate || form.documentDate}
                      </span>
                    </div>

                    <p style={{ textAlign: 'justify', marginTop: '6px' }}>{speech.notaryCertParagraph}</p>

                    <div style={{ textAlign: 'center', marginTop: '34px', fontWeight: 700 }}>
                      <div style={{ letterSpacing: '3px' }}>= N O O T A A Y A H A =</div>
                      <div style={{ marginTop: '4px' }}>
                        ({letterhead.writerTitle ? `${letterhead.writerTitle} ` : ''}
                        {letterhead.writerName})
                      </div>
                    </div>

                    {letterhead.footerBrand.trim() && (
                      <div style={{ marginTop: '28px', fontStyle: 'italic', fontSize: '12px' }}>
                        {letterhead.footerBrand}
                      </div>
                    )}
                  </div>

                  {/* OPTIONAL PAGE 3 — PHOTOS & ID CARDS */}
                  {form.photos.length > 0 && (
                    <div
                      className="nootaayo-a4-page shadow-sm mx-auto"
                      style={{
                        backgroundColor: '#ffffff',
                        color: '#111827',
                        width: '794px',
                        minHeight: '1122px',
                        padding: '42px 46px',
                        fontFamily: '"Times New Roman", Georgia, serif',
                        fontSize: '13.5px',
                        boxSizing: 'border-box',
                      }}
                    >
                      <div
                        style={{
                          textAlign: 'center',
                          fontWeight: 700,
                          textDecoration: 'underline',
                          fontSize: '15px',
                          marginBottom: '20px',
                        }}
                      >
                        MASAWIRKA DADKA IYO CADDEYNTA AQOONSIGA
                      </div>
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '1fr 1fr',
                          gap: '20px',
                        }}
                      >
                        {form.photos.map((ph) => (
                          <div key={ph.id} style={{ textAlign: 'center' }}>
                            <div style={{ fontWeight: 700, textDecoration: 'underline' }}>
                              {(ph.label || 'MASAWIR').toUpperCase()}
                            </div>
                            <div style={{ fontWeight: 700, marginBottom: '6px' }}>
                              {(ph.subjectName || '').toUpperCase()}
                            </div>
                            <img
                              src={ph.imageDataUrl}
                              alt={ph.label}
                              style={{
                                maxWidth: '100%',
                                maxHeight: '280px',
                                objectFit: 'contain',
                                border: '1px solid #1f2937',
                                margin: '0 auto',
                              }}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Save / Export / Vault Bar */}
          <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Document Title (for Download & Vault)
                </label>
                <input
                  type="text"
                  placeholder={suggestedDocumentTitle}
                  value={customDocTitle}
                  onChange={(e) => setCustomDocTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Vault Folder
                </label>
                <select
                  value={vaultFolderId}
                  onChange={(e) => setVaultFolderId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="">Root Vault</option>
                  {folders
                    .filter((f) => !f.isTrashed && !f.isArchived)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Vault Category
                </label>
                <select
                  value={vaultCategoryId}
                  onChange={(e) => setVaultCategoryId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="">Auto-match Category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Document Status
                </label>
                <select
                  value={vaultStatus}
                  onChange={(e) => setVaultStatus(e.target.value as typeof vaultStatus)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="not_started">Not Started</option>
                  <option value="in_progress">In Progress</option>
                  <option value="completed">Completed</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={savingDraft}
                onClick={handleSaveDraft}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 text-[#0B192C] dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                {savingDraft ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>{activeDraftId ? 'Update Draft' : 'Save Draft'}</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleDownloadPaper}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-[#0B192C] dark:border-[#C59B38] text-[#0B192C] dark:text-[#C59B38] rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  <span>Download .{form.fileFormat.toUpperCase()}</span>
                </button>

                <button
                  type="button"
                  disabled={savingToVault || isWriteBlocked}
                  onClick={handleSaveToVault}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] rounded-lg hover:bg-[#132844] dark:hover:bg-[#d5aa44] cursor-pointer disabled:opacity-50"
                >
                  {savingToVault ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileCheck2 className="w-3.5 h-3.5" />
                  )}
                  <span>Save .{form.fileFormat.toUpperCase()} to Office Vault</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* OFFICE HEADER & LOGO MODAL */}
      {showLetterheadModal && letterheadDraft && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveLetterhead}
            className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-700 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-xl"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#0B192C] dark:text-slate-100">
                  Office Letterhead, Writer & Optional Logo
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Auto-filled on every paper. Update your writer title (`Avv.`/`Dr.`) or office logo anytime.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLetterheadModal(false)}
                className="p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {/* Optional Logo */}
              <div className="flex items-center gap-4 p-3.5 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-[#0A1422]">
                {letterheadDraft.logoDataUrl ? (
                  <img
                    src={letterheadDraft.logoDataUrl}
                    alt="Tenant Logo Preview"
                    className="w-16 h-16 rounded-lg object-contain border border-slate-200 dark:border-slate-700 bg-white shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center text-xs text-slate-400 shrink-0">
                    No Logo
                  </div>
                )}
                <div className="flex-1 space-y-2">
                  <div className="text-xs font-semibold text-[#0B192C] dark:text-slate-100">
                    Office Seal / Logo (Optional)
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#0F1C2E] border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>{letterheadDraft.logoDataUrl ? 'Change Logo' : 'Upload Logo'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleLogoUpload(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {letterheadDraft.logoDataUrl && (
                      <button
                        type="button"
                        onClick={() => setLetterheadDraft({ ...letterheadDraft, logoDataUrl: null })}
                        className="px-3 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800 rounded-lg cursor-pointer"
                      >
                        Remove Logo
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Writer Prefix
                  </label>
                  <select
                    value={['Avv.', 'Dr.', 'Ust.', 'Garyaqaan', ''].includes(letterheadDraft.writerTitle) ? letterheadDraft.writerTitle : '__custom'}
                    onChange={(e) => {
                      const v = e.target.value;
                      setLetterheadDraft({
                        ...letterheadDraft,
                        writerTitle: v === '__custom' ? 'Adv.' : v,
                      });
                    }}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="Avv.">Avv.</option>
                    <option value="Dr.">Dr.</option>
                    <option value="Ust.">Ust.</option>
                    <option value="Garyaqaan">Garyaqaan</option>
                    <option value="">None</option>
                    <option value="__custom">Custom</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Writer Full Name
                  </label>
                  <input
                    type="text"
                    value={letterheadDraft.writerName}
                    onChange={(e) => setLetterheadDraft({ ...letterheadDraft, writerName: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Notary City
                  </label>
                  <input
                    type="text"
                    value={letterheadDraft.notaryCity}
                    onChange={(e) => setLetterheadDraft({ ...letterheadDraft, notaryCity: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Office Address
                  </label>
                  <input
                    type="text"
                    value={letterheadDraft.officeAddress}
                    onChange={(e) => setLetterheadDraft({ ...letterheadDraft, officeAddress: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Somali Header (Left)
                  </label>
                  <textarea
                    rows={3}
                    value={letterheadDraft.officeTitleSo}
                    onChange={(e) => setLetterheadDraft({ ...letterheadDraft, officeTitleSo: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Arabic Header (Right)
                  </label>
                  <textarea
                    rows={3}
                    dir="rtl"
                    value={letterheadDraft.officeTitleAr}
                    onChange={(e) => setLetterheadDraft({ ...letterheadDraft, officeTitleAr: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Center English Title
                  </label>
                  <input
                    type="text"
                    value={letterheadDraft.officeTitleEn}
                    onChange={(e) => setLetterheadDraft({ ...letterheadDraft, officeTitleEn: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    REP Prefix
                  </label>
                  <input
                    type="text"
                    value={letterheadDraft.repPrefix}
                    onChange={(e) => setLetterheadDraft({ ...letterheadDraft, repPrefix: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Page 2 Footer Mark (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. By Office Name"
                  value={letterheadDraft.footerBrand}
                  onChange={(e) => setLetterheadDraft({ ...letterheadDraft, footerBrand: e.target.value })}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0A1422] text-[#0B192C] dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLetterheadModal(false)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingLetterhead}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] rounded-lg cursor-pointer disabled:opacity-50"
              >
                {savingLetterhead && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save Letterhead</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SAVED DRAFTS MODAL */}
      {showDraftsModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-700 rounded-xl w-full max-w-xl max-h-[80vh] flex flex-col shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0B192C] dark:text-slate-100">
                Saved Paper Drafts ({drafts.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowDraftsModal(false)}
                className="p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {drafts.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  No saved paper drafts yet. Fill out a paper and click Save Draft.
                </div>
              ) : (
                drafts.map((d) => (
                  <div key={d.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0B192C] dark:text-slate-100 truncate">
                        {d.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {d.paperType} · {d.fileFormat.toUpperCase()} · {d.referenceNumber || 'No REF'} · Updated {formatDateTime(d.updatedAt)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleLoadDraft(d)}
                        className="px-3 py-1.5 text-xs font-semibold bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#0B192C] rounded-lg cursor-pointer"
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDraft(d.id)}
                        className="p-1.5 text-red-600 dark:text-red-400 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
