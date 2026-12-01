import type { DocumentStatus, LanguageCode } from '../types/nootaayo';

export interface TranslationBundle {
  dir: 'ltr' | 'rtl';
  nav: {
    dashboard: string;
    writePaper: string;
    myDocuments: string;
    uploadDocuments: string;
    notStarted: string;
    inProgress: string;
    completed: string;
    foldersCategories: string;
    searchArchive: string;
    recentDocuments: string;
    favorites: string;
    trash: string;
    storageUsage: string;
    subscription: string;
    settings: string;
    signOut: string;
  };
  statuses: Record<DocumentStatus, string>;
  actions: {
    uploadFiles: string;
    searchPlaceholder: string;
    download: string;
    preview: string;
    rename: string;
    delete: string;
    restore: string;
    newFolder: string;
    newCategory: string;
    saveChanges: string;
    cancel: string;
  };
  labels: {
    totalDocuments: string;
    storageUsed: string;
    officeWorkspace: string;
    paymentRequired: string;
    emptyVault: string;
  };
}

export const TRANSLATIONS: Record<LanguageCode, TranslationBundle> = {
  en: {
    dir: 'ltr',
    nav: {
      dashboard: 'Dashboard',
      writePaper: 'Write Nootaayo Paper',
      myDocuments: 'My Documents',
      uploadDocuments: 'Upload Documents',
      notStarted: 'Not Started',
      inProgress: 'In Progress',
      completed: 'Completed',
      foldersCategories: 'Folders & Categories',
      searchArchive: 'Search & Archive',
      recentDocuments: 'Recent Documents',
      favorites: 'Favorites',
      trash: 'Trash',
      storageUsage: 'Storage Usage',
      subscription: 'Subscription',
      settings: 'Settings',
      signOut: 'Sign Out',
    },
    statuses: {
      not_started: 'Not Started',
      in_progress: 'In Progress',
      completed: 'Completed',
    },
    actions: {
      uploadFiles: 'Upload Documents',
      searchPlaceholder: 'Search documents, reference numbers, categories, tags...',
      download: 'Download',
      preview: 'Preview',
      rename: 'Edit Metadata',
      delete: 'Delete',
      restore: 'Restore',
      newFolder: 'New Folder',
      newCategory: 'New Category',
      saveChanges: 'Save Changes',
      cancel: 'Cancel',
    },
    labels: {
      totalDocuments: 'Total Active Documents',
      storageUsed: 'Cloud Storage Used',
      officeWorkspace: 'Private Office Vault',
      paymentRequired: 'Billing Action Required',
      emptyVault: 'No documents match your current view.',
    },
  },
  so: {
    dir: 'ltr',
    nav: {
      dashboard: 'Bogga Hore',
      writePaper: 'Qor Warqad Nootaayo',
      myDocuments: 'Dukumeentiyada',
      uploadDocuments: 'Soo Geli Dukumeenti',
      notStarted: 'Aan La Bilaabin',
      inProgress: 'Socda',
      completed: 'Dhammaaday',
      foldersCategories: 'Faylalka & Qaybaha',
      searchArchive: 'Raadi & Kaydka',
      recentDocuments: 'Dukumeentiyadii Ugu Dambeeyay',
      favorites: 'Kuwa La Jecel Yahay',
      trash: 'Qashinka',
      storageUsage: 'Isticmaalka Kaydka',
      subscription: 'Rukhsadda & Lacagta',
      settings: 'Dejinta Xafiiska',
      signOut: 'Ka Bax',
    },
    statuses: {
      not_started: 'Aan La Bilaabin',
      in_progress: 'Socda',
      completed: 'Dhammaaday',
    },
    actions: {
      uploadFiles: 'Soo Geli Dukumeenti',
      searchPlaceholder: 'Raadi magaca dukumeentiga, lambarka tixraaca, qaybta...',
      download: 'Soo Degso',
      preview: 'Eeg',
      rename: 'Wax Ka Beddel',
      delete: 'Tirtir',
      restore: 'Soo Celi',
      newFolder: 'Galka Cusub',
      newCategory: 'Qayb Cusub',
      saveChanges: 'Kaydi Isbeddelka',
      cancel: 'Jooji',
    },
    labels: {
      totalDocuments: 'Wadarta Dukumeentiyada',
      storageUsed: 'Kaydka La Isticmaalay',
      officeWorkspace: 'Kaydka Gaarka Ah ee Xafiiska',
      paymentRequired: 'Lacag Bixin Ayaa Loo Baahan Yahay',
      emptyVault: 'Ma jiraan dukumeentiyo ku habboon raadintaan.',
    },
  },
  ar: {
    dir: 'rtl',
    nav: {
      dashboard: 'لوحة التحكم',
      writePaper: 'كتابة وثيقة موثق',
      myDocuments: 'مستنداتي',
      uploadDocuments: 'رفع المستندات',
      notStarted: 'لم يبدأ',
      inProgress: 'قيد التنفيذ',
      completed: 'مكتمل',
      foldersCategories: 'المجلدات والتصنيفات',
      searchArchive: 'البحث والأرشيف',
      recentDocuments: 'المستندات الأخيرة',
      favorites: 'المفضلة',
      trash: 'سلة المهملات',
      storageUsage: 'استخدام التخزين',
      subscription: 'الاشتراك والفواتير',
      settings: 'الإعدادات',
      signOut: 'تسجيل الخروج',
    },
    statuses: {
      not_started: 'لم يبدأ',
      in_progress: 'قيد التنفيذ',
      completed: 'مكتمل',
    },
    actions: {
      uploadFiles: 'رفع المستندات',
      searchPlaceholder: 'ابحث باسم المستند أو الرقم المرجعي أو التصنيف...',
      download: 'تنزيل',
      preview: 'معاينة',
      rename: 'تعديل البيانات',
      delete: 'حذف',
      restore: 'استعادة',
      newFolder: 'مجلد جديد',
      newCategory: 'تصنيف جديد',
      saveChanges: 'حفظ التغييرات',
      cancel: 'إلغاء',
    },
    labels: {
      totalDocuments: 'إجمالي المستندات النشطة',
      storageUsed: 'المساحة السحابية المستخدمة',
      officeWorkspace: 'خزنة المكتب الخاصة',
      paymentRequired: 'مطلوب تسوية الدفع',
      emptyVault: 'لا توجد مستندات مطابقة للعرض الحالي.',
    },
  },
};
