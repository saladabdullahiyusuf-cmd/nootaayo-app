import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from 'docx';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import type { TenantLetterhead } from '../types/nootaayo';
import {
  type GeneratedPaperText,
  type PaperFormData,
  type PartyPerson,
  getAssetSectionHeading,
  getDefaultPriceHeading,
  getPartyBoxLabels,
  getRoleLabels,
} from './nootaayoPaperEngine';

const NAVY_HEX = '0B2868';
const RED_HEX = 'B91C1C';
const BLACK_HEX = '111827';
const BORDER_HEX = '1F2937';

function decodeDataUrlToBytes(
  dataUrl: string | null | undefined,
): { bytes: Uint8Array; type: 'png' | 'jpg' } | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(
    dataUrl.trim(),
  );
  if (!match) return null;
  const rawType = match[1].toLowerCase();
  const base64 = match[2];
  let binary = '';
  if (typeof atob === 'function') {
    binary = atob(base64);
  } else {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const clean = base64.replace(/=+$/, '');
    for (let i = 0; i < clean.length; i += 4) {
      const c1 = chars.indexOf(clean[i]);
      const c2 = chars.indexOf(clean[i + 1]);
      const c3 = i + 2 < clean.length ? chars.indexOf(clean[i + 2]) : 0;
      const c4 = i + 3 < clean.length ? chars.indexOf(clean[i + 3]) : 0;
      const n = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
      binary += String.fromCharCode((n >> 16) & 255);
      if (i + 2 < clean.length) binary += String.fromCharCode((n >> 8) & 255);
      if (i + 3 < clean.length) binary += String.fromCharCode(n & 255);
    }
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return {
    bytes,
    type: rawType === 'png' ? 'png' : 'jpg',
  };
}

function makeNoBorderCell(children: Paragraph[], widthPct?: number): TableCell {
  return new TableCell({
    width: widthPct ? { size: widthPct, type: WidthType.PERCENTAGE } : undefined,
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    },
    children,
  });
}

function makeBoxCell(children: Paragraph[], widthPct?: number, columnSpan?: number): TableCell {
  return new TableCell({
    width: widthPct ? { size: widthPct, type: WidthType.PERCENTAGE } : undefined,
    columnSpan,
    margins: {
      top: 90,
      bottom: 90,
      left: 120,
      right: 120,
    },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: BORDER_HEX },
      bottom: { style: BorderStyle.SINGLE, size: 6, color: BORDER_HEX },
      left: { style: BorderStyle.SINGLE, size: 6, color: BORDER_HEX },
      right: { style: BorderStyle.SINGLE, size: 6, color: BORDER_HEX },
    },
    children,
  });
}

function buildPartyCellParagraphs(
  headerLabel: string,
  persons: PartyPerson[],
  wakiil?: PaperFormData['sideAWakiil'],
): Paragraph[] {
  const paras: Paragraph[] = [];
  const safePersons = persons.length > 0 ? persons : [];

  safePersons.forEach((p, idx) => {
    const labels = getPartyBoxLabels(p.gender);
    const titlePrefix = idx === 0 ? `${headerLabel} :- ` : `${idx + 1}- `;
    paras.push(
      new Paragraph({
        spacing: { before: idx === 0 ? 0 : 120, after: 40 },
        children: [
          new TextRun({
            text: titlePrefix,
            bold: true,
            underline: idx === 0 ? { type: UnderlineType.SINGLE } : undefined,
            size: 21,
            font: 'Times New Roman',
            color: BLACK_HEX,
          }),
          new TextRun({
            text: (p.fullName || '[MAGACA]').toUpperCase(),
            bold: true,
            underline: { type: UnderlineType.SINGLE },
            size: 21,
            font: 'Times New Roman',
            color: BLACK_HEX,
          }),
        ],
      }),
    );

    const lines: Array<[string, string]> = [
      [labels.motherLabel, p.motherName || '—'],
      [labels.birthLabel, p.birthPlaceYear || '—'],
      [labels.residenceLabel, p.residence || '—'],
      [`${labels.niraLabel} :`, p.niraId || '—'],
    ];
    if (p.phone?.trim()) {
      lines.push(['Tel :', p.phone.trim()]);
    }

    for (const [k, v] of lines) {
      paras.push(
        new Paragraph({
          spacing: { after: 20 },
          children: [
            new TextRun({
              text: `${k} `,
              bold: true,
              size: 19,
              font: 'Times New Roman',
              color: BLACK_HEX,
            }),
            new TextRun({
              text: v,
              size: 19,
              font: 'Times New Roman',
              color: BLACK_HEX,
            }),
          ],
        }),
      );
    }
  });

  if (wakiil?.enabled) {
    const wLabels = getPartyBoxLabels(wakiil.gender);
    const wTitle = wakiil.gender === 'female' ? 'WAKIILADDA :- ' : 'WAKIILKA :- ';
    paras.push(
      new Paragraph({
        spacing: { before: 120, after: 40 },
        children: [
          new TextRun({
            text: wTitle,
            bold: true,
            underline: { type: UnderlineType.SINGLE },
            size: 20,
            font: 'Times New Roman',
            color: NAVY_HEX,
          }),
          new TextRun({
            text: (wakiil.fullName || '[MAGACA WAKIILKA]').toUpperCase(),
            bold: true,
            underline: { type: UnderlineType.SINGLE },
            size: 20,
            font: 'Times New Roman',
            color: BLACK_HEX,
          }),
        ],
      }),
    );

    const wLines: Array<[string, string]> = [
      [wLabels.motherLabel, wakiil.motherName || '—'],
      [wLabels.birthLabel, wakiil.birthPlaceYear || '—'],
      [wLabels.residenceLabel, wakiil.residence || '—'],
      [`${wLabels.niraLabel} :`, wakiil.niraId || '—'],
      [
        'Wakaalad No. :',
        `${wakiil.wakaaladRef || '—'}${wakiil.wakaaladDate ? ` · Tr ${wakiil.wakaaladDate}` : ''}`,
      ],
    ];
    if (wakiil.wakaaladOffice?.trim()) {
      wLines.push(['Xafiiska Wakaaladda :', wakiil.wakaaladOffice.trim()]);
    }
    for (const [k, v] of wLines) {
      paras.push(
        new Paragraph({
          spacing: { after: 20 },
          children: [
            new TextRun({
              text: `${k} `,
              bold: true,
              size: 18,
              font: 'Times New Roman',
              color: BLACK_HEX,
            }),
            new TextRun({
              text: v,
              size: 18,
              font: 'Times New Roman',
              color: BLACK_HEX,
            }),
          ],
        }),
      );
    }
  }

  return paras;
}

function buildPaperDocxDocument(
  form: PaperFormData,
  text: GeneratedPaperText,
  letterhead: TenantLetterhead,
): Document {
  const roles = getRoleLabels(form);
  const logoInfo = decodeDataUrlToBytes(letterhead.logoDataUrl);

  const officeSoLines = (
    letterhead.officeTitleSo ||
    `JAMHUURIYADDA FEDERAALKA SOOMAALIYA\n${(letterhead.officeName || 'XAFIISKA NOOTAAYAHA').toUpperCase()}`
  )
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const officeArLines = (
    letterhead.officeTitleAr ||
    `جمهورية الصومال الفيدرالية\nمكتب توثيق العقود والاستشارات القانونية`
  )
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const centerHeaderParagraphs: Paragraph[] = logoInfo
    ? [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new ImageRun({
              type: logoInfo.type,
              data: logoInfo.bytes,
              transformation: { width: 84, height: 84 },
            }),
          ],
        }),
      ]
    : [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({
              text: (letterhead.repPrefix || 'NOOTAAYO').toUpperCase(),
              bold: true,
              size: 28,
              font: 'Times New Roman',
              color: NAVY_HEX,
            }),
          ],
        }),
      ];

  const headerTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          makeNoBorderCell(
            officeSoLines.map(
              (line) =>
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  spacing: { after: 30 },
                  children: [
                    new TextRun({
                      text: line,
                      bold: true,
                      size: 20,
                      font: 'Times New Roman',
                      color: NAVY_HEX,
                    }),
                  ],
                }),
            ),
            40,
          ),
          makeNoBorderCell(centerHeaderParagraphs, 20),
          makeNoBorderCell(
            officeArLines.map(
              (line) =>
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  bidirectional: true,
                  spacing: { after: 30 },
                  children: [
                    new TextRun({
                      text: line,
                      bold: true,
                      size: 22,
                      font: 'Times New Roman',
                      color: NAVY_HEX,
                      rightToLeft: true,
                    }),
                  ],
                }),
            ),
            40,
          ),
        ],
      }),
    ],
  });

  // Asset specification left cell
  const assetLeftParas: Paragraph[] = [
    new Paragraph({
      spacing: { after: 50 },
      children: [
        new TextRun({
          text: getAssetSectionHeading(form.assetType),
          bold: true,
          underline: { type: UnderlineType.SINGLE },
          size: 21,
          font: 'Times New Roman',
          color: BLACK_HEX,
        }),
      ],
    }),
  ];

  const addSpecLine = (label: string, val: string, highlight = false) => {
    if (!val.trim()) return;
    assetLeftParas.push(
      new Paragraph({
        spacing: { after: 25 },
        children: [
          new TextRun({
            text: `${label} : `,
            bold: true,
            size: 19,
            font: 'Times New Roman',
            color: BLACK_HEX,
          }),
          new TextRun({
            text: val.trim(),
            bold: highlight,
            size: 19,
            font: 'Times New Roman',
            color: highlight ? RED_HEX : BLACK_HEX,
          }),
        ],
      }),
    );
  };

  if (form.assetType === 'dhul' || form.assetType === 'guri') {
    addSpecLine('Degmada', form.district);
    addSpecLine('Deegaanka', form.area);
    addSpecLine('Cabirka', form.dimensions, true);
    addSpecLine('Lotto No.', form.lottoNo);
    addSpecLine('W.M. Lambar', form.wmNumberDate);
    if (form.wmSourceOffice.trim()) {
      assetLeftParas.push(
        new Paragraph({
          spacing: { after: 25 },
          children: [
            new TextRun({
              text: form.wmSourceOffice.trim(),
              size: 18,
              font: 'Times New Roman',
              color: BLACK_HEX,
            }),
          ],
        }),
      );
    }
  } else if (form.assetType === 'gaari') {
    addSpecLine('Nooca Gaariga', form.vehicleMakeModel, true);
    addSpecLine('Taargada (Plate)', form.vehiclePlateNo);
    addSpecLine('Shasiga (Chassis)', form.vehicleChassisNo);
    addSpecLine('Midabka & Sanadka', form.vehicleColorYear);
    addSpecLine('Mootoor / CC', form.vehicleEngine);
  } else {
    for (const row of form.customSpecRows) {
      addSpecLine(row.label || 'Faahfaahin', row.value, row.highlight);
    }
  }

  if (form.paperType === 'kiro') {
    addSpecLine('Muddada Kirada', form.leaseDuration);
    addSpecLine('Kirada Bisha', form.leaseMonthlyAmount, true);
  }

  // Right cell: Boundaries + Price
  const assetRightParas: Paragraph[] = [];
  if (form.includeBoundaries && (form.assetType === 'dhul' || form.assetType === 'guri' || form.assetType === 'custom')) {
    assetRightParas.push(
      new Paragraph({
        spacing: { after: 50 },
        children: [
          new TextRun({
            text: 'SOOHDINTA DHULKA.',
            bold: true,
            underline: { type: UnderlineType.SINGLE },
            size: 21,
            font: 'Times New Roman',
            color: BLACK_HEX,
          }),
        ],
      }),
    );
    assetRightParas.push(
      new Paragraph({
        spacing: { after: 30 },
        children: [
          new TextRun({ text: 'Bari: ', bold: true, size: 19, font: 'Times New Roman' }),
          new TextRun({
            text: `${form.boundaryEast || '—'}   `,
            bold: true,
            size: 19,
            font: 'Times New Roman',
            color: RED_HEX,
          }),
          new TextRun({ text: 'Galbeed: ', bold: true, size: 19, font: 'Times New Roman' }),
          new TextRun({
            text: form.boundaryWest || '—',
            size: 19,
            font: 'Times New Roman',
          }),
        ],
      }),
    );
    assetRightParas.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [
          new TextRun({ text: 'Waqooyi: ', bold: true, size: 19, font: 'Times New Roman' }),
          new TextRun({
            text: `${form.boundaryNorth || '—'}   `,
            size: 19,
            font: 'Times New Roman',
          }),
          new TextRun({ text: 'Koofur: ', bold: true, size: 19, font: 'Times New Roman' }),
          new TextRun({
            text: form.boundarySouth || '—',
            size: 19,
            font: 'Times New Roman',
          }),
        ],
      }),
    );
  }

  assetRightParas.push(
    new Paragraph({
      spacing: { after: 40 },
      children: [
        new TextRun({
          text: form.priceTitle.trim() || getDefaultPriceHeading(form.paperType, form.assetType),
          bold: true,
          underline: { type: UnderlineType.SINGLE },
          size: 21,
          font: 'Times New Roman',
          color: BLACK_HEX,
        }),
      ],
    }),
  );

  assetRightParas.push(
    new Paragraph({
      spacing: { after: 40 },
      children: [
        new TextRun({
          text:
            form.priceAmount.trim() ||
            (form.paperType === 'hibeeyn' ? 'Hibeeyn Bilaash Ah' : '—'),
          bold: true,
          size: 22,
          font: 'Times New Roman',
          color: RED_HEX,
        }),
        ...(form.priceWords.trim()
          ? [
              new TextRun({
                text: ` (${form.priceWords.trim()})`,
                bold: true,
                size: 20,
                font: 'Times New Roman',
                color: BLACK_HEX,
              }),
            ]
          : []),
      ],
    }),
  );

  const mainTableRows: TableRow[] = [
    new TableRow({
      children: [
        makeBoxCell(
          buildPartyCellParagraphs(roles.sideATableHeader, form.sideA, form.sideAWakiil),
          50,
        ),
        makeBoxCell(
          buildPartyCellParagraphs(roles.sideBTableHeader, form.sideB, form.sideBWakiil),
          50,
        ),
      ],
    }),
    new TableRow({
      children: [makeBoxCell(assetLeftParas, 50), makeBoxCell(assetRightParas, 50)],
    }),
  ];

  if (form.originDetails.trim()) {
    mainTableRows.push(
      new TableRow({
        children: [
          makeBoxCell(
            [
              new Paragraph({
                children: [
                  new TextRun({
                    text: 'Asalka Magaca:- ',
                    bold: true,
                    underline: { type: UnderlineType.SINGLE },
                    size: 20,
                    font: 'Times New Roman',
                  }),
                  new TextRun({
                    text: form.originDetails.trim(),
                    size: 19,
                    font: 'Times New Roman',
                  }),
                ],
              }),
            ],
            100,
            2,
          ),
        ],
      }),
    );
  }

  const mainSpecTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: mainTableRows,
  });

  const activeWitnesses = form.witnesses.filter((w) => w.fullName.trim());
  const witnessLineText =
    activeWitnesses.length > 0
      ? activeWitnesses
          .map(
            (w, idx) =>
              `${idx + 1}- ${w.fullName.trim().toUpperCase()}${w.phone.trim() ? ` (${w.phone.trim()})` : ''}`,
          )
          .join('   ')
      : '1- _______________________   2- _______________________   3- _______________________';

  const witnessLinesBar =
    activeWitnesses.length > 0
      ? activeWitnesses.map(() => '_______________________').join('     ')
      : '_______________________     _______________________     _______________________';

  const writerSignatureFull = `${letterhead.writerTitle ? letterhead.writerTitle.trim() + ' ' : ''}${letterhead.writerName || 'Nootaayaha Xafiiska'}`.trim();

  const children: Array<Paragraph | Table> = [
    headerTable,
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 80, after: 120 },
      border: {
        bottom: { style: BorderStyle.DOUBLE, size: 6, color: BLACK_HEX },
      },
      children: [
        new TextRun({
          text: (
            letterhead.officeTitleEn ||
            `${(letterhead.officeName || 'NOOTAAYO').toUpperCase()} PUBLIC NOTARY`
          ).trim(),
          bold: true,
          size: 21,
          font: 'Times New Roman',
          color: NAVY_HEX,
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 80, after: 80 },
      children: [
        new TextRun({
          text: text.ujeeddo,
          bold: true,
          underline: { type: UnderlineType.SINGLE },
          size: 21,
          font: 'Times New Roman',
          color: BLACK_HEX,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: { after: 120 },
      children: [
        new TextRun({
          text: text.openingParagraph,
          size: 21,
          font: 'Times New Roman',
          color: BLACK_HEX,
        }),
      ],
    }),
    mainSpecTable,
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: { before: 140, after: 90 },
      children: [
        new TextRun({
          text: `${text.sideASpeechTitle}, `,
          bold: true,
          underline: { type: UnderlineType.SINGLE },
          size: 21,
          font: 'Times New Roman',
          color: BLACK_HEX,
        }),
        new TextRun({
          text: text.sideASpeechBody,
          size: 21,
          font: 'Times New Roman',
          color: BLACK_HEX,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: { before: 80, after: 100 },
      children: [
        new TextRun({
          text: `${text.sideBSpeechTitle}, `,
          bold: true,
          underline: { type: UnderlineType.SINGLE },
          size: 21,
          font: 'Times New Roman',
          color: BLACK_HEX,
        }),
        new TextRun({
          text: text.sideBSpeechBody,
          size: 21,
          font: 'Times New Roman',
          color: BLACK_HEX,
        }),
      ],
    }),
  ];

  if (text.extraClauses.trim()) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        spacing: { after: 100 },
        children: [
          new TextRun({
            text: text.extraClauses.trim(),
            size: 20,
            font: 'Times New Roman',
            color: BLACK_HEX,
          }),
        ],
      }),
    );
  }

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 120, after: 90 },
      children: [
        new TextRun({
          text: 'SAXIIXA MARKHAATIYAASHA.',
          bold: true,
          underline: { type: UnderlineType.SINGLE },
          size: 21,
          font: 'Times New Roman',
          color: BLACK_HEX,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 140 },
      children: [
        new TextRun({
          text: witnessLineText,
          bold: true,
          size: 19,
          font: 'Times New Roman',
          color: BLACK_HEX,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 40 },
      children: [
        new TextRun({
          text: witnessLinesBar,
          size: 19,
          font: 'Times New Roman',
          color: BLACK_HEX,
        }),
      ],
    }),
  );

  // PAGE 2 — BOGGA LABAAD
  children.push(
    new Paragraph({ children: [new PageBreak()] }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 120, after: 280 },
      children: [
        new TextRun({
          text: 'BOGGA LABAAD',
          bold: true,
          underline: { type: UnderlineType.SINGLE },
          size: 24,
          font: 'Times New Roman',
          color: BLACK_HEX,
        }),
      ],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            makeNoBorderCell(
              [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  spacing: { after: 120 },
                  children: [
                    new TextRun({
                      text: roles.sideASignHeader,
                      bold: true,
                      underline: { type: UnderlineType.SINGLE },
                      size: 21,
                      font: 'Times New Roman',
                    }),
                  ],
                }),
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  spacing: { after: 60 },
                  children: [
                    new TextRun({
                      text: form.sideAWakiil.enabled
                        ? (form.sideAWakiil.fullName || '[WAKIIL]').toUpperCase()
                        : roles.sideADisplayNames,
                      bold: true,
                      size: 20,
                      font: 'Times New Roman',
                    }),
                  ],
                }),
                ...(roles.sideASubCaption
                  ? [
                      new Paragraph({
                        alignment: AlignmentType.LEFT,
                        spacing: { after: 100 },
                        children: [
                          new TextRun({
                            text: roles.sideASubCaption,
                            italics: true,
                            size: 18,
                            font: 'Times New Roman',
                          }),
                        ],
                      }),
                    ]
                  : []),
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  spacing: { before: 180, after: 120 },
                  children: [
                    new TextRun({
                      text: '______________________________',
                      size: 20,
                      font: 'Times New Roman',
                    }),
                  ],
                }),
              ],
              50,
            ),
            makeNoBorderCell(
              [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { after: 120 },
                  children: [
                    new TextRun({
                      text: roles.sideBSignHeader,
                      bold: true,
                      underline: { type: UnderlineType.SINGLE },
                      size: 21,
                      font: 'Times New Roman',
                    }),
                  ],
                }),
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { after: 60 },
                  children: [
                    new TextRun({
                      text: form.sideBWakiil.enabled
                        ? (form.sideBWakiil.fullName || '[WAKIIL]').toUpperCase()
                        : roles.sideBDisplayNames,
                      bold: true,
                      size: 20,
                      font: 'Times New Roman',
                    }),
                  ],
                }),
                ...(roles.sideBSubCaption
                  ? [
                      new Paragraph({
                        alignment: AlignmentType.RIGHT,
                        spacing: { after: 100 },
                        children: [
                          new TextRun({
                            text: roles.sideBSubCaption,
                            italics: true,
                            size: 18,
                            font: 'Times New Roman',
                          }),
                        ],
                      }),
                    ]
                  : []),
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { before: 180, after: 120 },
                  children: [
                    new TextRun({
                      text: '______________________________',
                      size: 20,
                      font: 'Times New Roman',
                    }),
                  ],
                }),
              ],
              50,
            ),
          ],
        }),
      ],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            makeNoBorderCell(
              [
                new Paragraph({
                  spacing: { before: 120, after: 60 },
                  children: [
                    new TextRun({
                      text: form.repNumber.trim() || 'REP.00001/NTY',
                      bold: true,
                      underline: { type: UnderlineType.SINGLE },
                      size: 22,
                      font: 'Times New Roman',
                      color: RED_HEX,
                    }),
                  ],
                }),
              ],
              34,
            ),
            makeNoBorderCell(
              [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 120, after: 60 },
                  children: [
                    new TextRun({
                      text: '(CADEYNTA NOOTAAYAHA)',
                      bold: true,
                      size: 22,
                      font: 'Times New Roman',
                      color: RED_HEX,
                    }),
                  ],
                }),
              ],
              36,
            ),
            makeNoBorderCell(
              [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { before: 120, after: 60 },
                  children: [
                    new TextRun({
                      text: `Tr. ${form.certificationDate.trim() || form.documentDate.trim()}`,
                      bold: true,
                      underline: { type: UnderlineType.SINGLE },
                      size: 22,
                      font: 'Times New Roman',
                      color: BLACK_HEX,
                    }),
                  ],
                }),
              ],
              30,
            ),
          ],
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: { before: 80, after: 180 },
      children: [
        new TextRun({
          text: text.notaryCertParagraph,
          size: 21,
          font: 'Times New Roman',
          color: BLACK_HEX,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 160, after: 40 },
      children: [
        new TextRun({
          text: '= N O O T A A Y A H A =',
          bold: true,
          size: 22,
          font: 'Times New Roman',
          color: BLACK_HEX,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 160 },
      children: [
        new TextRun({
          text: `(${writerSignatureFull})`,
          bold: true,
          size: 22,
          font: 'Times New Roman',
          color: BLACK_HEX,
        }),
      ],
    }),
  );

  if (letterhead.footerBrand.trim()) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        children: [
          new TextRun({
            text: letterhead.footerBrand.trim(),
            italics: true,
            size: 18,
            font: 'Times New Roman',
            color: BLACK_HEX,
          }),
        ],
      }),
    );
  }

  // PAGE 3 — OPTIONAL PHOTOS & IDs
  const validPhotos = form.photos.filter((ph) => decodeDataUrlToBytes(ph.imageDataUrl));
  if (validPhotos.length > 0) {
    children.push(
      new Paragraph({ children: [new PageBreak()] }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 80, after: 180 },
        children: [
          new TextRun({
            text: 'MASAWIRKA DADKA IYO CADDEYNTA AQOONSIGA',
            bold: true,
            underline: { type: UnderlineType.SINGLE },
            size: 22,
            font: 'Times New Roman',
            color: BLACK_HEX,
          }),
        ],
      }),
    );

    const photoRows: TableRow[] = [];
    for (let i = 0; i < validPhotos.length; i += 2) {
      const pair = validPhotos.slice(i, i + 2);
      const cells = pair.map((ph) => {
        const img = decodeDataUrlToBytes(ph.imageDataUrl)!;
        return makeNoBorderCell(
          [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 40 },
              children: [
                new TextRun({
                  text: (ph.label || 'MASAWIR').toUpperCase(),
                  bold: true,
                  underline: { type: UnderlineType.SINGLE },
                  size: 19,
                  font: 'Times New Roman',
                }),
              ],
            }),
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 60 },
              children: [
                new TextRun({
                  text: (ph.subjectName || '').toUpperCase(),
                  bold: true,
                  size: 19,
                  font: 'Times New Roman',
                }),
              ],
            }),
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 120 },
              children: [
                new ImageRun({
                  type: img.type,
                  data: img.bytes,
                  transformation: { width: 220, height: 240 },
                }),
              ],
            }),
          ],
          50,
        );
      });
      while (cells.length < 2) {
        cells.push(makeNoBorderCell([new Paragraph({ text: '' })], 50));
      }
      photoRows.push(new TableRow({ children: cells }));
    }

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: photoRows,
      }),
    );
  }

  return new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 680,
              right: 760,
              bottom: 680,
              left: 760,
            },
          },
        },
        children,
      },
    ],
  });
}

export async function generatePaperDocxUint8Array(
  form: PaperFormData,
  text: GeneratedPaperText,
  letterhead: TenantLetterhead,
): Promise<Uint8Array> {
  const doc = buildPaperDocxDocument(form, text, letterhead);
  const arrayBuf = await Packer.toArrayBuffer(doc);
  return new Uint8Array(arrayBuf);
}

export async function generatePaperDocxBlob(
  form: PaperFormData,
  text: GeneratedPaperText,
  letterhead: TenantLetterhead,
): Promise<Blob> {
  const doc = buildPaperDocxDocument(form, text, letterhead);
  const blob = await Packer.toBlob(doc);
  return new Blob([blob], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

export async function generatePaperPdfBlob(containerEl: HTMLElement): Promise<Blob> {
  const pages = Array.from(containerEl.querySelectorAll<HTMLElement>('.nootaayo-a4-page'));
  const targets = pages.length > 0 ? pages : [containerEl];

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidthMm = 210;
  const pageHeightMm = 297;

  for (let i = 0; i < targets.length; i++) {
    const el = targets[i];
    const canvas = await html2canvas(el, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
    });
    const imgData = canvas.toDataURL('image/jpeg', 0.94);
    if (i > 0) {
      pdf.addPage('a4', 'portrait');
    }
    const imgRatio = canvas.height / canvas.width;
    const renderHeight = Math.min(pageHeightMm, pageWidthMm * imgRatio);
    pdf.addImage(imgData, 'JPEG', 0, 0, pageWidthMm, renderHeight, undefined, 'FAST');
  }

  return pdf.output('blob');
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
