import type { TenantLetterhead } from '../types/nootaayo';

export type PaperType =
  | 'kala_gadasho'
  | 'hibeeyn'
  | 'wakaalad'
  | 'kiro'
  | 'wadaag'
  | 'dhaxal'
  | 'custom';

export type AssetType = 'dhul' | 'gaari' | 'guri' | 'custom';

export type PartyGender = 'male' | 'female';

export interface PartyPerson {
  id: string;
  fullName: string;
  gender: PartyGender;
  motherName: string;
  birthPlaceYear: string;
  residence: string;
  niraId: string;
  phone: string;
}

export interface WakiilInfo {
  enabled: boolean;
  fullName: string;
  gender: PartyGender;
  motherName: string;
  birthPlaceYear: string;
  residence: string;
  niraId: string;
  phone: string;
  wakaaladRef: string;
  wakaaladDate: string;
  wakaaladOffice: string;
}

export interface WitnessPerson {
  id: string;
  fullName: string;
  phone: string;
  niraId: string;
}

export interface SpecRow {
  id: string;
  label: string;
  value: string;
  highlight?: boolean;
}

export interface PhotoAttachment {
  id: string;
  label: string;
  subjectName: string;
  imageDataUrl: string;
}

export interface PaperFormData {
  paperType: PaperType;
  customPaperTitle: string;
  customSideALabel: string;
  customSideBLabel: string;
  assetType: AssetType;
  assetSubjectPhrase: string;
  documentDate: string;
  certificationDate: string;
  repNumber: string;
  fileFormat: 'pdf' | 'docx';

  sideA: PartyPerson[];
  sideAWakiil: WakiilInfo;

  sideB: PartyPerson[];
  sideBWakiil: WakiilInfo;

  // Land / House specs
  district: string;
  area: string;
  dimensions: string;
  lottoNo: string;
  wmNumberDate: string;
  wmSourceOffice: string;

  // Boundaries
  includeBoundaries: boolean;
  boundaryEast: string;
  boundaryWest: string;
  boundaryNorth: string;
  boundarySouth: string;

  // Vehicle specs
  vehicleMakeModel: string;
  vehiclePlateNo: string;
  vehicleChassisNo: string;
  vehicleColorYear: string;
  vehicleEngine: string;

  // Lease / Wakaalad / Custom specs
  leaseDuration: string;
  leaseMonthlyAmount: string;
  wakaaladScope: string;
  customSpecRows: SpecRow[];

  // Financial & Origin
  priceAmount: string;
  priceWords: string;
  priceTitle: string;
  originDetails: string;

  // Witnesses
  witnesses: WitnessPerson[];

  // Optional Page 3 Photos & IDs
  photos: PhotoAttachment[];
}

export interface GeneratedPaperText {
  ujeeddo: string;
  openingParagraph: string;
  sideASpeechTitle: string;
  sideASpeechBody: string;
  sideBSpeechTitle: string;
  sideBSpeechBody: string;
  extraClauses: string;
  notaryCertParagraph: string;
}

export interface ComputedRoleLabels {
  sideATableHeader: string;
  sideBTableHeader: string;
  sideASignHeader: string;
  sideBSignHeader: string;
  sideASubCaption: string;
  sideBSubCaption: string;
  sideADisplayNames: string;
  sideBDisplayNames: string;
}

export const PAPER_TYPE_OPTIONS: Array<{ value: PaperType; labelSo: string; labelEn: string }> = [
  { value: 'kala_gadasho', labelSo: 'Kala Gadasho (Iib)', labelEn: 'Sale Agreement' },
  { value: 'hibeeyn', labelSo: 'Hibeeyn (Bixinta Lacag La’aan)', labelEn: 'Gift / Donation Deed' },
  { value: 'wakaalad', labelSo: 'Wakaalad (Matelaad Sharci)', labelEn: 'Power of Attorney' },
  { value: 'kiro', labelSo: 'Heshiis Kiro', labelEn: 'Lease / Rental Agreement' },
  { value: 'wadaag', labelSo: 'Heshiis Wadaag / Shuraako', labelEn: 'Partnership Agreement' },
  { value: 'dhaxal', labelSo: 'Heshiis Qaybsi Dhaxal', labelEn: 'Inheritance Partition' },
  { value: 'custom', labelSo: 'Heshiis Kale (Custom)', labelEn: 'Custom Legal Paper' },
];

export const ASSET_TYPE_OPTIONS: Array<{ value: AssetType; labelSo: string; labelEn: string }> = [
  { value: 'dhul', labelSo: 'Boos / Dhul Banaan', labelEn: 'Land / Plot' },
  { value: 'gaari', labelSo: 'Gaari / Baabuur', labelEn: 'Vehicle' },
  { value: 'guri', labelSo: 'Guri / Dhismo', labelEn: 'House / Building' },
  { value: 'custom', labelSo: 'Mawduuc Kale (Custom)', labelEn: 'Other Subject' },
];

export function createEmptyPerson(gender: PartyGender = 'male'): PartyPerson {
  return {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    fullName: '',
    gender,
    motherName: '',
    birthPlaceYear: '',
    residence: '',
    niraId: '',
    phone: '',
  };
}

export function createEmptyWakiil(): WakiilInfo {
  return {
    enabled: false,
    fullName: '',
    gender: 'male',
    motherName: '',
    birthPlaceYear: '',
    residence: '',
    niraId: '',
    phone: '',
    wakaaladRef: '',
    wakaaladDate: '',
    wakaaladOffice: '',
  };
}

export function formatTodaySomaliDate(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function createDefaultFormData(letterhead?: TenantLetterhead | null): PaperFormData {
  const today = formatTodaySomaliDate();
  const year = new Date().getFullYear();
  const prefix = letterhead?.repPrefix?.trim() || 'NTY';
  return {
    paperType: 'kala_gadasho',
    customPaperTitle: '',
    customSideALabel: 'DHINACA KOOWAAD',
    customSideBLabel: 'DHINACA LABAAD',
    assetType: 'dhul',
    assetSubjectPhrase: 'booska banaan',
    documentDate: today,
    certificationDate: today,
    repNumber: `REP.00001/${prefix}/B2/${year}`,
    fileFormat: 'pdf',

    sideA: [createEmptyPerson('male')],
    sideAWakiil: createEmptyWakiil(),

    sideB: [createEmptyPerson('female')],
    sideBWakiil: createEmptyWakiil(),

    district: letterhead?.notaryCity || '',
    area: '',
    dimensions: '',
    lottoNo: '',
    wmNumberDate: '',
    wmSourceOffice: '',

    includeBoundaries: true,
    boundaryEast: '',
    boundaryWest: '',
    boundaryNorth: '',
    boundarySouth: '',

    vehicleMakeModel: '',
    vehiclePlateNo: '',
    vehicleChassisNo: '',
    vehicleColorYear: '',
    vehicleEngine: '',

    leaseDuration: '',
    leaseMonthlyAmount: '',
    wakaaladScope: '',
    customSpecRows: [
      { id: 'r1', label: 'Mawduuca', value: '' },
      { id: 'r2', label: 'Faahfaahinta', value: '' },
    ],

    priceAmount: '',
    priceWords: '',
    priceTitle: 'QIIMAHA BEECA BOOSKA.',
    originDetails: '',

    witnesses: [
      { id: 'w1', fullName: '', phone: '', niraId: '' },
      { id: 'w2', fullName: '', phone: '', niraId: '' },
      { id: 'w3', fullName: '', phone: '', niraId: '' },
    ],
    photos: [],
  };
}

function joinSomaliNames(names: string[]): string {
  const cleaned = names.map((n) => n.trim()).filter(Boolean);
  if (cleaned.length === 0) return '[MAGACA]';
  if (cleaned.length === 1) return cleaned[0].toUpperCase();
  if (cleaned.length === 2) return `${cleaned[0].toUpperCase()} iyo ${cleaned[1].toUpperCase()}`;
  return `${cleaned.slice(0, -1).map((n) => n.toUpperCase()).join(', ')}, iyo ${cleaned[cleaned.length - 1].toUpperCase()}`;
}

export function getPartyBoxLabels(gender: PartyGender) {
  return {
    motherLabel: gender === 'female' ? 'Hooyadeed' : 'Hooyadiis',
    birthLabel: gender === 'female' ? 'Ku Dhalatay' : 'Ku Dhashay',
    niraLabel: 'Lehna Kaarka Qaranka NIRA NO',
    residenceLabel: 'Deggan',
  };
}

interface GrammarProfile {
  isPlural: boolean;
  isFemaleSingular: boolean;
  isAllFemalePlural: boolean;
  prefix: string; // Wuxuu / Waxay
  pronounIn: string; // in uu / in ay
  pronounAfterAnd: string; // oo uu / oo ay
  statePhrase: string; // isaga oo ... / iyada oo ... / iyaga oo ...
  vCadeeyay: string; // cadeeyay / caddeysay / caddeeyeen
  vGaday: string; // gaday / gadday / gadeen
  vWareejiyay: string; // wareejiyay / wareejisay / wareejiyeen
  vHibeeyay: string; // hibeeyay / hibeeysay / hibeeyeen
  vKireeyay: string; // kireeyay / kireeysay / kireeyeen
  vWakiishay: string; // wakiishay / wakiilatay / wakiisheen
  vAqbalay: string; // aqbalay / aqbashay / aqbaleen
  vGudoomay: string; // guddoomay / guddoontay / guddoomeen
  vQanacay: string; // qanacay / qanacday / qanceen
  vYahay: string; // yahay / tahay / yihiin
  vXaqiiqsaday: string; // xaqiiqsaday / xaqiiqsatay / xaqiiqsadeen
  vSameeyo: string; // sameeyo / sameyso / sameeyaan
  vDoono: string; // doono / doonto / doonaan
  vGalay: string; // galay / gashay / galeen
}

function buildGrammar(persons: PartyPerson[], wakiil?: WakiilInfo): GrammarProfile {
  // If Wakiil speaks, the grammatical speaker is the single Wakiil person!
  if (wakiil?.enabled) {
    const isFemale = wakiil.gender === 'female';
    return {
      isPlural: false,
      isFemaleSingular: isFemale,
      isAllFemalePlural: false,
      prefix: isFemale ? 'Waxay' : 'Wuxuu',
      pronounIn: isFemale ? 'in ay' : 'in uu',
      pronounAfterAnd: isFemale ? 'oo ay' : 'oo uu',
      statePhrase: isFemale
        ? 'iyada oo maskaxda iyo jirkaba ka fayoow'
        : 'isaga oo maskaxda iyo jirkaba ka fayoow',
      vCadeeyay: isFemale ? 'caddeysay' : 'caddeeyay',
      vGaday: isFemale ? 'gadday' : 'gaday',
      vWareejiyay: isFemale ? 'wareejisay' : 'wareejiyay',
      vHibeeyay: isFemale ? 'hibeeysay' : 'hibeeyay',
      vKireeyay: isFemale ? 'kireeysay' : 'kireeyay',
      vWakiishay: isFemale ? 'wakiilatay' : 'wakiishay',
      vAqbalay: isFemale ? 'aqbashay' : 'aqbalay',
      vGudoomay: isFemale ? 'guddoontay' : 'guddoomay',
      vQanacay: isFemale ? 'qanacday' : 'qanacay',
      vYahay: isFemale ? 'tahay' : 'yahay',
      vXaqiiqsaday: isFemale ? 'xaqiiqsatay' : 'xaqiiqsaday',
      vSameeyo: isFemale ? 'sameyso' : 'sameeyo',
      vDoono: isFemale ? 'doonto' : 'doono',
      vGalay: isFemale ? 'gashay' : 'galay',
    };
  }

  const count = Math.max(1, persons.length);
  const isPlural = count > 1;
  const isFemaleSingular = !isPlural && persons[0]?.gender === 'female';
  const isAllFemalePlural = isPlural && persons.every((p) => p.gender === 'female');

  if (isPlural) {
    return {
      isPlural: true,
      isFemaleSingular: false,
      isAllFemalePlural,
      prefix: 'Waxay',
      pronounIn: 'in ay',
      pronounAfterAnd: 'oo ay',
      statePhrase: 'iyaga oo maskaxda iyo jirkaba ka fayoow',
      vCadeeyay: 'caddeeyeen',
      vGaday: 'gadeen',
      vWareejiyay: 'wareejiyeen',
      vHibeeyay: 'hibeeyeen',
      vKireeyay: 'kireeyeen',
      vWakiishay: 'wakiisheen',
      vAqbalay: 'aqbaleen',
      vGudoomay: 'guddoomeen',
      vQanacay: 'qanceen',
      vYahay: 'yihiin',
      vXaqiiqsaday: 'xaqiiqsadeen',
      vSameeyo: 'sameeyaan',
      vDoono: 'doonaan',
      vGalay: 'galeen',
    };
  }

  return {
    isPlural: false,
    isFemaleSingular,
    isAllFemalePlural: false,
    prefix: isFemaleSingular ? 'Waxay' : 'Wuxuu',
    pronounIn: isFemaleSingular ? 'in ay' : 'in uu',
    pronounAfterAnd: isFemaleSingular ? 'oo ay' : 'oo uu',
    statePhrase: isFemaleSingular
      ? 'iyada oo maskaxda iyo jirkaba ka fayoow'
      : 'isaga oo maskaxda iyo jirkaba ka fayoow',
    vCadeeyay: isFemaleSingular ? 'caddeysay' : 'caddeeyay',
    vGaday: isFemaleSingular ? 'gadday' : 'gaday',
    vWareejiyay: isFemaleSingular ? 'wareejisay' : 'wareejiyay',
    vHibeeyay: isFemaleSingular ? 'hibeeysay' : 'hibeeyay',
    vKireeyay: isFemaleSingular ? 'kireeysay' : 'kireeyay',
    vWakiishay: isFemaleSingular ? 'wakiilatay' : 'wakiishay',
    vAqbalay: isFemaleSingular ? 'aqbashay' : 'aqbalay',
    vGudoomay: isFemaleSingular ? 'guddoontay' : 'guddoomay',
    vQanacay: isFemaleSingular ? 'qanacday' : 'qanacay',
    vYahay: isFemaleSingular ? 'tahay' : 'yahay',
    vXaqiiqsaday: isFemaleSingular ? 'xaqiiqsatay' : 'xaqiiqsaday',
    vSameeyo: isFemaleSingular ? 'sameyso' : 'sameeyo',
    vDoono: isFemaleSingular ? 'doonto' : 'doono',
    vGalay: isFemaleSingular ? 'gashay' : 'galay',
  };
}

function getMuwakalRoleWord(persons: PartyPerson[], possessiveByWakiilGender?: PartyGender): string {
  const isPlural = persons.length > 1;
  const isFemaleSg = !isPlural && persons[0]?.gender === 'female';
  const poss = possessiveByWakiilGender === 'female' ? 'eeda' : 'iisa';

  if (isPlural) {
    return possessiveByWakiilGender ? `muwakaliint${poss}` : 'muwakaliinta';
  }
  if (isFemaleSg) {
    return possessiveByWakiilGender ? `muwakaladd${poss}` : 'muwakaladda';
  }
  return possessiveByWakiilGender ? `muwakalk${poss}` : 'muwakalka';
}

export function getRoleLabels(form: PaperFormData): ComputedRoleLabels {
  const aCount = Math.max(1, form.sideA.length);
  const bCount = Math.max(1, form.sideB.length);
  const aFemaleSg = aCount === 1 && form.sideA[0]?.gender === 'female';
  const bFemaleSg = bCount === 1 && form.sideB[0]?.gender === 'female';
  const bAllFemalePl = bCount > 1 && form.sideB.every((p) => p.gender === 'female');

  let sideATableHeader = 'ISKA IIBIYE';
  let sideBTableHeader = 'IIBSADE';
  let sideASignHeader = 'SAXIIXA ISKA IIBIYAHA';
  let sideBSignHeader = 'SAXIIXA IIBSADAHA';

  if (form.paperType === 'kala_gadasho') {
    sideATableHeader = aCount > 1 ? 'ISKA IIBIYAYAASHA' : aFemaleSg ? 'ISKA IIBIYADDA' : 'ISKA IIBIYE';
    sideBTableHeader =
      bCount > 1
        ? bAllFemalePl
          ? 'IIBSATOOYINKA'
          : 'IIBSADAYAASHA'
        : bFemaleSg
          ? 'IIBSATADA'
          : 'IIBSADE';

    sideASignHeader =
      aCount > 1
        ? 'SAXIIXYADA ISKA IIBIYAYAASHA'
        : aFemaleSg
          ? 'SAXIIXA ISKA IIBIYADDA'
          : 'SAXIIXA ISKA IIBIYAHA';
    sideBSignHeader =
      bCount > 1
        ? bAllFemalePl
          ? 'SAXIIXYADA IIBSATOOYINKA'
          : 'SAXIIXYADA IIBSADAYAASHA'
        : bFemaleSg
          ? 'SAXIIXA IIBSATADA'
          : 'SAXIIXA IIBSADAHA';
  } else if (form.paperType === 'hibeeyn') {
    // Exact user-specified terminology:
    // ISKA HIBEEYSO (Female), ISKA HIBEEYE (Male), ISKA HIBEEYAYAASHA (Plural)
    // LOO HIBEEYE (BOTH male and female in Singular), LOO HIBEEYAYAASHA (BOTH for plural)
    sideATableHeader = aCount > 1 ? 'ISKA HIBEEYAYAASHA' : aFemaleSg ? 'ISKA HIBEEYSO' : 'ISKA HIBEEYE';
    sideBTableHeader = bCount > 1 ? 'LOO HIBEEYAYAASHA' : 'LOO HIBEEYE';

    sideASignHeader =
      aCount > 1
        ? 'SAXIIXYADA ISKA HIBEEYAYAASHA'
        : aFemaleSg
          ? 'SAXIIXA ISKA HIBEEYSADA'
          : 'SAXIIXA ISKA HIBEEYAHA';
    sideBSignHeader =
      bCount > 1 ? 'SAXIIXYADA LOO HIBEEYAYAASHA' : 'SAXIIXA LOO HIBEEYAHA';
  } else if (form.paperType === 'wakaalad') {
    sideATableHeader = aCount > 1 ? 'MUWAKALIINTA' : aFemaleSg ? 'MUWAKALADDA' : 'MUWAKALKA';
    sideBTableHeader = bCount > 1 ? 'WAKIILLADA' : bFemaleSg ? 'WAKIILADDA' : 'WAKIILKA';
    sideASignHeader = aCount > 1 ? 'SAXIIXYADA MUWAKALIINTA' : aFemaleSg ? 'SAXIIXA MUWAKALADDA' : 'SAXIIXA MUWAKALKA';
    sideBSignHeader = bCount > 1 ? 'SAXIIXYADA WAKIILLADA' : bFemaleSg ? 'SAXIIXA WAKIILADDA' : 'SAXIIXA WAKIILKA';
  } else if (form.paperType === 'kiro') {
    sideATableHeader = aCount > 1 ? 'KIREEYAYAASHA' : aFemaleSg ? 'KIREEYSO' : 'KIREEYE';
    sideBTableHeader = bCount > 1 ? 'KIREEYSTAYAASHA' : bFemaleSg ? 'KIREEYSATADA' : 'KIREEYSTE';
    sideASignHeader = aCount > 1 ? 'SAXIIXYADA KIREEYAYAASHA' : aFemaleSg ? 'SAXIIXA KIREEYSADA' : 'SAXIIXA KIREEYAHA';
    sideBSignHeader = bCount > 1 ? 'SAXIIXYADA KIREEYSTAYAASHA' : bFemaleSg ? 'SAXIIXA KIREEYSATADA' : 'SAXIIXA KIREEYSTAHA';
  } else if (form.paperType === 'wadaag') {
    sideATableHeader = 'DHINACA KOOWAAD (SHURAADA A)';
    sideBTableHeader = 'DHINACA LABAAD (SHURAADA B)';
    sideASignHeader = 'SAXIIXA DHINACA KOOWAAD';
    sideBSignHeader = 'SAXIIXA DHINACA LABAAD';
  } else if (form.paperType === 'dhaxal') {
    sideATableHeader = aCount > 1 ? 'DHAXAL-WAREETIYAYAASHA' : aFemaleSg ? 'DHAXAL-WAREETISO' : 'DHAXAL-WAREETIYE';
    sideBTableHeader = bCount > 1 ? 'DHAXAL-QAYBSADAYAASHA' : bFemaleSg ? 'DHAXAL-QADATADA' : 'DHAXAL-QAATE';
    sideASignHeader = 'SAXIIXA DHINACA KOOWAAD (DHAXALKA)';
    sideBSignHeader = 'SAXIIXA DHINACA LABAAD (DHAXALKA)';
  } else {
    sideATableHeader = (form.customSideALabel || 'DHINACA KOOWAAD').trim().toUpperCase();
    sideBTableHeader = (form.customSideBLabel || 'DHINACA LABAAD').trim().toUpperCase();
    sideASignHeader = `SAXIIXA ${sideATableHeader}`;
    sideBSignHeader = `SAXIIXA ${sideBTableHeader}`;
  }

  const sideADisplayNames = joinSomaliNames(form.sideA.map((p) => p.fullName));
  const sideBDisplayNames = joinSomaliNames(form.sideB.map((p) => p.fullName));

  let sideASubCaption = '';
  let sideBSubCaption = '';

  if (form.sideAWakiil.enabled) {
    const wWord = form.sideAWakiil.gender === 'female' ? 'WAKIILADDA' : 'WAKIILKA';
    sideASignHeader = `SAXIIXA ${wWord} ${sideATableHeader.replace(/^SAXIIXY?ADA?\s+/i, '')}`;
    sideASubCaption = `(${form.sideAWakiil.gender === 'female' ? 'Wakiilad' : 'Wakiil'} u ah ${getMuwakalRoleWord(form.sideA)}: ${sideADisplayNames})`;
  }
  if (form.sideBWakiil.enabled) {
    const wWord = form.sideBWakiil.gender === 'female' ? 'WAKIILADDA' : 'WAKIILKA';
    sideBSignHeader = `SAXIIXA ${wWord} ${sideBTableHeader.replace(/^SAXIIXY?ADA?\s+/i, '')}`;
    sideBSubCaption = `(${form.sideBWakiil.gender === 'female' ? 'Wakiilad' : 'Wakiil'} u ah ${getMuwakalRoleWord(form.sideB)}: ${sideBDisplayNames})`;
  }

  return {
    sideATableHeader,
    sideBTableHeader,
    sideASignHeader,
    sideBSignHeader,
    sideASubCaption,
    sideBSubCaption,
    sideADisplayNames,
    sideBDisplayNames,
  };
}

export function getDefaultAssetPhrase(assetType: AssetType): string {
  switch (assetType) {
    case 'dhul':
      return 'booska banaan';
    case 'gaari':
      return 'gaariga';
    case 'guri':
      return 'guriga';
    default:
      return 'hantida';
  }
}

export function getAssetSectionHeading(assetType: AssetType): string {
  switch (assetType) {
    case 'dhul':
      return 'TILMAAMAHA DHULKA';
    case 'gaari':
      return 'TILMAAMAHA GAARIGA';
    case 'guri':
      return 'TILMAAMAHA GURIGA';
    default:
      return 'TILMAAMAHA HANTIDA';
  }
}

export function getDefaultPriceHeading(paperType: PaperType, assetType: AssetType): string {
  if (paperType === 'hibeeyn') return 'NOOCA WAREEJINTA (HIBEEYN).';
  if (paperType === 'kiro') return 'QIIMAHA KIRADA.';
  if (paperType === 'wakaalad') return 'XADDIGA / UJEEDDADA WAKAALADDA.';
  if (assetType === 'gaari') return 'QIIMAHA BEECA GAARIGA.';
  if (assetType === 'guri') return 'QIIMAHA BEECA GURIGA.';
  return 'QIIMAHA BEECA BOOSKA.';
}

export function generateSomaliPaperText(
  form: PaperFormData,
  letterhead: TenantLetterhead,
): GeneratedPaperText {
  const roles = getRoleLabels(form);
  const gA = buildGrammar(form.sideA, form.sideAWakiil);
  const gB = buildGrammar(form.sideB, form.sideBWakiil);

  const city = (letterhead.notaryCity || form.district || 'Muqdisho').trim();
  const officeName = (letterhead.officeName || 'Xafiiska Nootaayaha').trim();
  const writerFull = `${letterhead.writerTitle ? letterhead.writerTitle.trim() + ' ' : ''}${letterhead.writerName || 'Nootaayaha Xafiiska'}`.trim();
  const officeLoc = (letterhead.officeAddress || city).trim();
  const dateStr = form.documentDate.trim() || formatTodaySomaliDate();
  const assetPhrase = (form.assetSubjectPhrase || getDefaultAssetPhrase(form.assetType)).trim();

  // UJEEDDO
  let ujeeddo = '';
  const assetUpper =
    form.assetType === 'dhul'
      ? 'BOOS BANAAN LEHNA SHARCI MUNCIPAALE'
      : form.assetType === 'gaari'
        ? 'GAARI / BAABUUR'
        : form.assetType === 'guri'
          ? 'GURI DHISAN'
          : assetPhrase.toUpperCase();

  if (form.paperType === 'kala_gadasho') {
    ujeeddo = `UJEEDO:- HESHIIS KU SAABSAN KALA GADASHO ${assetUpper}.`;
  } else if (form.paperType === 'hibeeyn') {
    ujeeddo = `UJEEDO:- HESHIIS HIBEEYN IYO WAREEJIN LACAG LA’AAN AH (${assetUpper}).`;
  } else if (form.paperType === 'wakaalad') {
    ujeeddo = `UJEEDO:- WARQAD WAKAALAD SHARCI AH OO KU SAABSAN ${assetUpper}.`;
  } else if (form.paperType === 'kiro') {
    ujeeddo = `UJEEDO:- HESHIIS KIRO IYO DEGGANAANSHO (${assetUpper}).`;
  } else if (form.paperType === 'wadaag') {
    ujeeddo = `UJEEDO:- HESHIIS WADAAG IYO SHURAAKO (${assetUpper}).`;
  } else if (form.paperType === 'dhaxal') {
    ujeeddo = `UJEEDO:- HESHIIS QAYBSI IYO WAREEJIN DHAXAL (${assetUpper}).`;
  } else {
    ujeeddo = `UJEEDO:- ${(form.customPaperTitle || 'HESHIIS SHARCI AH').trim().toUpperCase()}.`;
  }

  // Opening paragraph
  const agreementDesc =
    form.paperType === 'kala_gadasho'
      ? `heshiis beec ${assetPhrase}`
      : form.paperType === 'hibeeyn'
        ? `heshiis hibeeyn (bixin lacag la’aan ah) oo ku saabsan ${assetPhrase}`
        : form.paperType === 'wakaalad'
          ? `warqad wakaalad sharci ah oo ku saabsan ${assetPhrase}`
          : form.paperType === 'kiro'
            ? `heshiis kiro ah oo ku saabsan ${assetPhrase}`
            : `heshiis sharci ah oo ku saabsan ${assetPhrase}`;

  const openingParagraph = `${city} maanta oo ay taariikhdu tahay ${dateStr}, Anigoo ah ${officeName}, ${writerFull}, Xafiis nootaayo ku leh ${officeLoc}. Waxaa ii yimid iyagoo heshiis ah dadka hoos ku qoran oo i weydiistay in aan u kala qoro ${agreementDesc}, waana sidan heshiiskii:-`;

  // Names and Wakiil phrases
  const sideASpeakerName = form.sideAWakiil.enabled
    ? (form.sideAWakiil.fullName || '[MAGACA WAKIILKA]').trim().toUpperCase()
    : roles.sideADisplayNames;

  const sideBSpeakerName = form.sideBWakiil.enabled
    ? (form.sideBWakiil.fullName || '[MAGACA WAKIILKA]').trim().toUpperCase()
    : roles.sideBDisplayNames;

  const sideAWakiilClause = form.sideAWakiil.enabled
    ? ` oo ${form.sideAWakiil.gender === 'female' ? 'wakiilad' : 'wakiil'} ka ah ${getMuwakalRoleWord(form.sideA, form.sideAWakiil.gender)} ${roles.sideADisplayNames} sida ku cad Wakaaladda No. ${form.sideAWakiil.wakaaladRef || '[LAMBAR]'} ee Taariikhda ${form.sideAWakiil.wakaaladDate || '[TAARIIKH]'}${form.sideAWakiil.wakaaladOffice ? ` kana soo baxday ${form.sideAWakiil.wakaaladOffice}` : ''},`
    : '';

  const sideBWakiilClause = form.sideBWakiil.enabled
    ? ` oo ${form.sideBWakiil.gender === 'female' ? 'wakiilad' : 'wakiil'} ka ah ${getMuwakalRoleWord(form.sideB, form.sideBWakiil.gender)} ${roles.sideBDisplayNames} sida ku cad Wakaaladda No. ${form.sideBWakiil.wakaaladRef || '[LAMBAR]'} ee Taariikhda ${form.sideBWakiil.wakaaladDate || '[TAARIIKH]'}${form.sideBWakiil.wakaaladOffice ? ` kana soo baxday ${form.sideBWakiil.wakaaladOffice}` : ''},`
    : '';

  const targetRecipientInSpeechA = form.sideBWakiil.enabled
    ? `${roles.sideBDisplayNames} (oo ${form.sideBWakiil.gender === 'female' ? 'ay u matalayso wakiiladda' : 'uu u matalayo wakiilka'} lagu magacaabo ${sideBSpeakerName})`
    : roles.sideBDisplayNames;

  const sideASpeechTitle = form.sideAWakiil.enabled
    ? `${form.sideAWakiil.gender === 'female' ? 'WAKIILADDA' : 'WAKIILKA'} ${roles.sideATableHeader}:- ${sideASpeakerName}`
    : `${roles.sideATableHeader}:- ${sideASpeakerName}`;

  const sideBSpeechTitle = form.sideBWakiil.enabled
    ? `${form.sideBWakiil.gender === 'female' ? 'WAKIILADDA' : 'WAKIILKA'} ${roles.sideBTableHeader}:- ${sideBSpeakerName}`
    : `${roles.sideBTableHeader}:- ${sideBSpeakerName}`;

  const bothPartiesConsent = 'cid kastana raali ayeey ku ahayd.';

  let sideASpeechBody = '';
  let sideBSpeechBody = '';

  const pronounShortA = gA.isPlural || gA.isFemaleSingular ? 'ay' : 'uu';
  const pronounShortB = gB.isPlural || gB.isFemaleSingular ? 'ay' : 'uu';

  if (form.paperType === 'kala_gadasho') {
    const sellerRef =
      form.sideA.length > 1
        ? 'Iskagadayaasha'
        : form.sideA[0]?.gender === 'female'
          ? 'Iskagadadda'
          : 'Iskagadaha';

    const recipientRoleNoun =
      form.sideB.length > 1
        ? form.sideB.every((p) => p.gender === 'female')
          ? 'iibsatooyinka'
          : 'iibsadayaasha'
        : form.sideB[0]?.gender === 'female'
          ? 'iibsatada'
          : 'iibsaha';

    const assetWordShort =
      form.assetType === 'gaari'
        ? 'gaariga'
        : form.assetType === 'guri'
          ? 'guriga'
          : 'booska';

    sideASpeechBody = `${sideAWakiilClause} ${gA.prefix} ${gA.vCadeeyay} ${gA.statePhrase}, cid qasbeysaana aysan jirin ${gA.pronounIn} ka ${gA.vGaday} kuna ${gA.vWareejiyay} ${targetRecipientInSpeechA}, ${assetPhrase} ee leh tilmaamaha sare ku xusan. Isla markaana ${pronounShortA} mas’uul buuxa ka ${gA.vYahay} wax alla iyo wixii beeca ${assetPhrase} ee muran iyo dood geliya ee aan sharciga waafaqsanayn sidaa daraadeed ${sellerRef} ${assetPhrase}. Waxaa kale ${gA.pronounAfterAnd} ${gA.vCadeeyay} in dhammaan lacagta beeca ${assetPhrase} ee sare ku xusan la wada siiyay. Sidaas darteed wixii maanta ka dambeeya milkiyadda ${assetPhrase}, faa’iidadiisa iyo bixinta canshuurta waxay u wareegtay ${recipientRoleNoun} ${assetWordShort} ee lagu magacaabo ${roles.sideBDisplayNames}, waxaana lagu kala saxiixday ${officeName}, ${bothPartiesConsent}`;

    sideBSpeechBody = `${sideBWakiilClause} ${gB.prefix} ${gB.vCadeeyay} ${gB.statePhrase} ${gB.pronounIn} ${gB.vAqbalay} beeca ${assetPhrase} ee sare ku xusan, isla markaana ${pronounShortB} ka ${gB.vGudoomay} kuna ${gB.vQanacay} heshiiskaan beec ${assetPhrase}.`;
  } else if (form.paperType === 'hibeeyn') {
    const recipientRoleWord =
      form.sideB.length > 1 ? 'loo hibeeyayaasha' : 'loo hibeeyaha';

    sideASpeechBody = `${sideAWakiilClause} ${gA.prefix} ${gA.vCadeeyay} ${gA.statePhrase}, cid qasbeysaana aysan jirin ${gA.pronounIn} si niyad-sami ah, deeq ah, oo aan lacag iyo shuruud midna lahayn ugu ${gA.vHibeeyay} kuna ${gA.vWareejiyay} ${targetRecipientInSpeechA}, ${assetPhrase} ee leh tilmaamaha sare ku xusan. Waxaa kale ${gA.pronounAfterAnd} ${gA.vCadeeyay} in hibeeyntani tahay mid kama dambeys ah oo aan la celin karin, iyada oo ${pronounShortA} mas’uul buuxa ka ${gA.vYahay} wax alla iyo wixii muran ama dood ah oo ka dhasha lahaanshihii hore ee ${assetPhrase}. Sidaas darteed wixii maanta ka dambeeya milkiyadda buuxda ee ${assetPhrase} iyo mas’uuliyaddiisa waxay u wareegtay ${recipientRoleWord} lagu magacaabo ${roles.sideBDisplayNames}, waxaana lagu kala saxiixday ${officeName}, ${bothPartiesConsent}`;

    sideBSpeechBody = `${sideBWakiilClause} ${gB.prefix} ${gB.vCadeeyay} ${gB.statePhrase} ${gB.pronounIn} ${gB.vAqbalay} hibeeynta ${assetPhrase} ee sare ku xusan, isla markaana ${pronounShortB} ka ${gB.vGudoomay} mahadnaq iyo raalli-ahaansho buuxda leh, kuna ${gB.vQanacay} heshiiskaan hibeeynta ah.`;
  } else if (form.paperType === 'wakaalad') {
    const scope =
      form.wakaaladScope.trim() ||
      `maamulidda, iibinta, saxiixidda iyo kala wareejinta ${assetPhrase} ee leh tilmaamaha sare ku xusan`;

    sideASpeechBody = `${sideAWakiilClause} ${gA.prefix} ${gA.vCadeeyay} ${gA.statePhrase}, cid qasbeysaana aysan jirin ${gA.pronounIn} si buuxda u ${gA.vWakiishay} ${roles.sideBDisplayNames}, si ${pronounShortB} matalaad sharci ah ugu ${gB.vSameeyo} ${scope}. Saxiixa ${roles.sideBDisplayNames} wuxuu u dhigmaa saxiixa tooska ah ee ${roles.sideADisplayNames}, waxaana lagu kala saxiixday ${officeName}.`;

    sideBSpeechBody = `${sideBWakiilClause} ${gB.prefix} ${gB.vCadeeyay} ${gB.statePhrase} ${gB.pronounIn} ${gB.vAqbalay} mas’uuliyadda wakaaladdaan sharci ah, isla markaana ${pronounShortB} si daacadnimo iyo sharciga waafaqsan ugu gudan ${gB.vDoono} waajibaadka loo igmaday.`;
  } else if (form.paperType === 'kiro') {
    const dur = form.leaseDuration.trim() || '[MUDDADA KIRADA]';
    const monthly = form.leaseMonthlyAmount.trim() || form.priceAmount.trim() || '[QIIMAHA]';

    sideASpeechBody = `${sideAWakiilClause} ${gA.prefix} ${gA.vCadeeyay} ${gA.statePhrase}, cid qasbeysaana aysan jirin ${gA.pronounIn} u ${gA.vKireeyay} ${targetRecipientInSpeechA} ${assetPhrase} ee leh tilmaamaha sare ku xusan muddo dhan ${dur}, iyada oo kiradu tahay ${monthly}. Waxaa kale ${gA.pronounAfterAnd} ${gA.vCadeeyay} in ${roles.sideBDisplayNames} xaq u leeyihiin isticmaalka sharciga ah muddada heshiisku socdo.`;

    sideBSpeechBody = `${sideBWakiilClause} ${gB.prefix} ${gB.vCadeeyay} ${gB.statePhrase} ${gB.pronounIn} ${gB.vAqbalay} kirada ${assetPhrase}, isla markaana ${pronounShortB} bixin ${gB.vDoono} lacagta kirada waqtigeeda, kana ilaalin ${gB.vDoono} burbur ama waxyeello aan caadi ahayn.`;
  } else {
    sideASpeechBody = `${sideAWakiilClause} ${gA.prefix} ${gA.vCadeeyay} ${gA.statePhrase}, cid qasbeysaana aysan jirin ${gA.pronounIn} la ${gA.vGalay} kuna ${gA.vWareejiyay} ${targetRecipientInSpeechA} heshiiska ku saabsan ${assetPhrase} ee leh tilmaamaha sare ku xusan, iyadoo dhinac kastaa raalli ku yahay shuruudaha heshiiskan.`;

    sideBSpeechBody = `${sideBWakiilClause} ${gB.prefix} ${gB.vCadeeyay} ${gB.statePhrase} ${gB.pronounIn} ${gB.vAqbalay} kuna ${gB.vQanacay} dhammaan qodobada iyo shuruudaha heshiiskan ee sare ku xusan.`;
  }

  // Page 2 Certification
  const allSpeakersPlural =
    form.sideA.length + form.sideB.length > 1 || form.sideA.length === 0 || form.sideB.length === 0;
  const certAgreementLabel =
    form.paperType === 'hibeeyn'
      ? `heshiiska hibeeynta ${assetPhrase}`
      : form.paperType === 'wakaalad'
        ? `wakaaladda ku saabsan ${assetPhrase}`
        : form.paperType === 'kiro'
          ? `heshiiska kirada ${assetPhrase}`
          : `heshiiska beeca ${assetPhrase}`;

  const notaryCertParagraph = `Anigoo ah ${officeName}, ${writerFull}. Waxaan Caddaynayaa in saxiixyada sare ku xusan iyo kuwa diiwaanka ku keydsan ay yihiin saxiixyadii dhabta ahaa. Isla markaana aan ka wada saxiixay ${allSpeakersPlural ? 'iyagoo raali ah, caafimaad qaba, xiskooduna taam yahay, cid khasbeysaana aysan jirin' : 'isagoo/iyadoo raali ah, caafimaad qaba, xiskiisuna/xiskeeduna taam yahay'}. Kadib markii loo akhriyay qoraalka ${certAgreementLabel} ee sare ku xusan wayna ku qanceen, waana heshiis ansax ah oo waafaqsan shareecada Islaamka iyo qaanuunka dalka.`;

  return {
    ujeeddo: ujeeddo.trim(),
    openingParagraph: openingParagraph.trim(),
    sideASpeechTitle: sideASpeechTitle.trim(),
    sideASpeechBody: sideASpeechBody.trim().replace(/\s+/g, ' '),
    sideBSpeechTitle: sideBSpeechTitle.trim(),
    sideBSpeechBody: sideBSpeechBody.trim().replace(/\s+/g, ' '),
    extraClauses: '',
    notaryCertParagraph: notaryCertParagraph.trim(),
  };
}
