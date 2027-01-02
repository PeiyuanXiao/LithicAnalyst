import type { AttributeValue, LocalizedText } from './types';

/**
 * Fields recorded for every scar vector. The inspector, list summaries, colour
 * modes and CSV columns are all generated from this list, so adding a field
 * here is enough to carry it through the whole app.
 *
 * Enum values are the codes written to CSV and project files; keep them stable
 * once data exist. Labels can change freely.
 */

/** What a specimen is. Written to project files; keep the codes. */
export const SPECIMEN_TYPES = ['core', 'flake', 'generic'] as const;
export type SpecimenType = (typeof SPECIMEN_TYPES)[number];

export interface FieldOption {
  value: string;
  label: LocalizedText;
  /** Compact label for the arrow list. */
  short?: LocalizedText;
  /** Read from older files and shown with its label, but no longer offered. */
  legacy?: boolean;
  /** Offered only for these types of specimen (shown, not offered, for the others). */
  types?: readonly SpecimenType[];
}

export interface FieldDef {
  key: string;
  label: LocalizedText;
  type: 'enum' | 'text';
  options?: FieldOption[];
  default: AttributeValue;
  /** Number keys 1…n set this field on the selected arrow. */
  numberKeys?: boolean;
  /** Shift + number keys 1…n set this field on the selected arrow. */
  shiftNumberKeys?: boolean;
  /** When to show the value in the arrow list. */
  listSummary?: 'always' | 'nonDefault';
  /** Besides its options, the user's own text (stored as the value); the number key after the options asks for it. */
  allowCustom?: boolean;
}

export const SCAR_FIELDS: FieldDef[] = [
  {
    key: 'completeness',
    label: { zh: '完整性', en: 'Completeness', it: 'Completezza', fr: 'Complétude', de: 'Vollständigkeit', es: 'Completitud', vi: 'Độ nguyên vẹn', ru: 'Сохранность', ja: '残存状態', ko: '잔존 상태' },
    type: 'enum',
    default: 'point_complete',
    numberKeys: true,
    listSummary: 'always',
    options: [
      {
        value: 'point_complete',
        label: { zh: '可见打击点+尾端完整', en: 'Point of percussion + termination', it: 'Punto d’impatto + terminazione', fr: 'Point d’impact + terminaison', de: 'Schlagpunkt + Distalende', es: 'Punto de impacto + terminación', vi: 'Điểm ghè + đầu cuối', ru: 'Точка удара + окончание', ja: '打点＋末端あり', ko: '타격점 + 끝부분 있음' },
        short: { zh: '打击点+尾端', en: 'Point + term.', it: 'Impatto + term.', fr: 'Impact + term.', de: 'Punkt + Ende', es: 'Punto + term.', vi: 'Điểm + cuối', ru: 'Точка + оконч.', ja: '打点＋末端', ko: '타격점 + 끝' },
      },
      {
        value: 'bulb_complete',
        label: { zh: '可见负向打击泡+尾端完整', en: 'Negative bulb + termination', it: 'Controbulbo + terminazione', fr: 'Contre-bulbe + terminaison', de: 'Bulbusnegativ + Distalende', es: 'Contrabulbo + terminación', vi: 'U ghè âm + đầu cuối', ru: 'Негатив бугорка + окончание', ja: 'ネガティブバルブ＋末端あり', ko: '음각 타격혹 + 끝부분 있음' },
        short: { zh: '负向泡+尾端', en: 'Bulb + term.', it: 'Controb. + term.', fr: 'Contre-b. + term.', de: 'Bulbus + Ende', es: 'Contrabulbo + term.', vi: 'U âm + cuối', ru: 'Бугорок + оконч.', ja: 'バルブ＋末端', ko: '타격혹 + 끝' },
      },
      {
        value: 'proximal_missing',
        label: { zh: '打击点缺失+尾端完整', en: 'Proximal end missing + termination', it: 'Estremità prossimale mancante + terminazione', fr: 'Extrémité proximale manquante + terminaison', de: 'Proximalende fehlt + Distalende', es: 'Sin extremo proximal + terminación', vi: 'Mất đầu gần + đầu cuối', ru: 'Проксимальный конец утрачен + окончание', ja: '基部欠損・末端あり', ko: '타격점 쪽 결실, 끝부분 있음' },
        short: { zh: '仅尾端', en: 'Term. only', it: 'Solo term.', fr: 'Term. seule', de: 'Nur Ende', es: 'Solo term.', vi: 'Chỉ đầu cuối', ru: 'Только оконч.', ja: '末端のみ', ko: '끝만' },
      },
      {
        value: 'point_truncated',
        label: { zh: '可见打击点+尾端缺失', en: 'Point of percussion, termination missing', it: 'Punto d’impatto, terminazione mancante', fr: 'Point d’impact, terminaison manquante', de: 'Schlagpunkt, Distalende fehlt', es: 'Punto de impacto, sin terminación', vi: 'Điểm ghè, mất đầu cuối', ru: 'Точка удара, окончание утрачено', ja: '打点あり・末端欠損', ko: '타격점 있음, 끝부분 결실' },
        short: { zh: '仅打击点', en: 'Point only', it: 'Solo impatto', fr: 'Impact seul', de: 'Nur Punkt', es: 'Solo punto', vi: 'Chỉ điểm ghè', ru: 'Только точка', ja: '打点のみ', ko: '타격점만' },
      },
      {
        value: 'bulb_truncated',
        label: { zh: '可见负向打击泡+尾端缺失', en: 'Negative bulb, termination missing', it: 'Controbulbo, terminazione mancante', fr: 'Contre-bulbe, terminaison manquante', de: 'Bulbusnegativ, Distalende fehlt', es: 'Contrabulbo, sin terminación', vi: 'U ghè âm, mất đầu cuối', ru: 'Негатив бугорка, окончание утрачено', ja: 'ネガティブバルブあり・末端欠損', ko: '음각 타격혹 있음, 끝부분 결실' },
        short: { zh: '仅负向泡', en: 'Bulb only', it: 'Solo controb.', fr: 'Contre-b. seul', de: 'Nur Bulbus', es: 'Solo contrabulbo', vi: 'Chỉ u âm', ru: 'Только бугорок', ja: 'バルブのみ', ko: '타격혹만' },
      },
      {
        value: 'both_missing',
        label: { zh: '两端缺失', en: 'Both ends missing', it: 'Entrambe le estremità mancanti', fr: 'Deux extrémités manquantes', de: 'Beide Enden fehlen', es: 'Faltan ambos extremos', vi: 'Mất cả hai đầu', ru: 'Оба конца утрачены', ja: '両端欠損', ko: '양끝 결실' },
        short: { zh: '两端缺失', en: 'Neither end', it: 'Nessuna estremità', fr: 'Aucune extrémité', de: 'Kein Ende', es: 'Ningún extremo', vi: 'Không còn đầu nào', ru: 'Без концов', ja: '両端なし', ko: '양끝 없음' },
      },
    ],
  },
  {
    // a new scar starts at `feather`, the commonest; empty (null) only in files of before 34w, where it had not been judged; `na`: there is no termination
    key: 'termination',
    label: { zh: '尾端形态', en: 'Termination', it: 'Terminazione', fr: 'Terminaison', de: 'Distalende', es: 'Terminación', vi: 'Kiểu đầu cuối', ru: 'Окончание', ja: '末端形状', ko: '끝 형태' },
    type: 'enum',
    default: 'feather',
    shiftNumberKeys: true,
    options: [
      { value: 'feather', label: { zh: '羽状', en: 'Feather', it: 'A piuma', fr: 'En plume', de: 'Auslaufend', es: 'En pluma', vi: 'Mỏng dần', ru: 'Перообразное', ja: 'フェザー', ko: '깃털형' } },
      { value: 'step', label: { zh: '阶梯状', en: 'Step', it: 'A gradino', fr: 'Rebroussée', de: 'Stufenbruch', es: 'Escalonada', vi: 'Bậc', ru: 'Ступенчатое', ja: 'ステップ', ko: '계단형' } },
      { value: 'hinge', label: { zh: '铰链状', en: 'Hinge', it: 'Riflessa', fr: 'Réfléchie', de: 'Angelbruch', es: 'Reflejada', vi: 'Bản lề', ru: 'Петлеобразное', ja: 'ヒンジ', ko: '경첩형' } },
      { value: 'overshot', label: { zh: '过击', en: 'Overshot', it: 'Sorpassata', fr: 'Outrepassée', de: 'Überschießend', es: 'Sobrepasada', vi: 'Vượt quá', ru: 'Ныряющее', ja: 'ウートラパッセ', ko: '넘침형' } },
      { value: 'na', label: { zh: '缺失', en: 'NA', it: 'N/D', fr: 'N/D', de: 'Fehlt', es: 'Ausente', vi: 'Thiếu', ru: 'NA', ja: 'NA', ko: 'NA' } },
    ],
  },
  {
    key: 'certainty',
    label: { zh: '方向可信度', en: 'Direction certainty', it: 'Affidabilità della direzione', fr: 'Fiabilité de la direction', de: 'Richtungssicherheit', es: 'Fiabilidad de la dirección', vi: 'Độ tin cậy của hướng', ru: 'Надёжность направления', ja: '方向の確実度', ko: '방향 확실도' },
    type: 'enum',
    default: 'certain',
    listSummary: 'nonDefault',
    options: [
      { value: 'certain', label: { zh: '确定', en: 'Certain', it: 'Certa', fr: 'Certaine', de: 'Sicher', es: 'Segura', vi: 'Chắc chắn', ru: 'Надёжное', ja: '確実', ko: '확실' } },
      { value: 'probable', label: { zh: '较确定', en: 'Probable', it: 'Probabile', fr: 'Probable', de: 'Wahrscheinlich', es: 'Probable', vi: 'Khá chắc chắn', ru: 'Вероятное', ja: 'ほぼ確実', ko: '거의 확실' } },
      { value: 'uncertain', label: { zh: '不确定', en: 'Uncertain', it: 'Incerta', fr: 'Incertaine', de: 'Unsicher', es: 'Dudosa', vi: 'Không chắc chắn', ru: 'Ненадёжное', ja: '不確実', ko: '불확실' } },
    ],
  },
  {
    key: 'note',
    label: { zh: '备注', en: 'Note', it: 'Nota', fr: 'Note', de: 'Notiz', es: 'Nota', vi: 'Ghi chú', ru: 'Примечание', ja: '備考', ko: '비고' },
    type: 'text',
    default: '',
  },
];

/** Fields recorded for every traced curve; same rules as SCAR_FIELDS. */
export const CURVE_FIELDS: FieldDef[] = [
  {
    key: 'type',
    label: { zh: '类型', en: 'Type', it: 'Tipo', fr: 'Type', de: 'Typ', es: 'Tipo', vi: 'Loại', ru: 'Тип', ja: '種類', ko: '종류' },
    type: 'enum',
    // not filled in until chosen
    default: '',
    numberKeys: true,
    listSummary: 'always',
    allowCustom: true,
    options: [
      { value: 'scar_boundary', label: { zh: '片疤轮廓', en: 'Scar outline', it: 'Contorno del negativo', fr: 'Contour du négatif', de: 'Negativumriss', es: 'Contorno del negativo', vi: 'Đường viền vết ghè', ru: 'Контур негатива', ja: '剥離面の輪郭', ko: '격지흔 윤곽' } },
      { value: 'core_edge', label: { zh: '石核边缘', en: 'Core edge', it: 'Margine del nucleo', fr: 'Bord du nucléus', de: 'Kernkante', es: 'Borde del núcleo', vi: 'Rìa hạch đá', ru: 'Край нуклеуса', ja: '石核縁辺', ko: '몸돌 가장자리' }, types: ['core'] },
      { value: 'edge', label: { zh: '石片边缘', en: 'Flake edge', it: 'Margine della scheggia', fr: 'Bord de l’éclat', de: 'Abschlagkante', es: 'Borde de la lasca', vi: 'Rìa mảnh tước', ru: 'Край скола', ja: '剥片縁辺', ko: '격지 가장자리' }, types: ['flake'] },
      { value: 'cortex', label: { zh: '石皮', en: 'Cortex', it: 'Cortice', fr: 'Cortex', de: 'Kortex', es: 'Córtex', vi: 'Vỏ tự nhiên', ru: 'Корка', ja: '自然面', ko: '자연면' } },
      { value: 'joint', label: { zh: '节理面', en: 'Joint surface', it: 'Superficie di diaclasi', fr: 'Surface de diaclase', de: 'Kluftfläche', es: 'Superficie de diaclasa', vi: 'Mặt nứt tự nhiên', ru: 'Естественная трещина', ja: '節理面', ko: '절리면' } },
      { value: 'face_outline', label: { zh: '面的轮廓', en: 'Face outline', de: 'Flächenumriss', es: 'Contorno de cara', fr: 'Contour de face', it: 'Contorno della faccia', vi: 'Đường viền mặt', ru: 'Контур поверхности', ja: '面の輪郭', ko: '면 윤곽' }, types: ['core'] },
      { value: 'platform_outline', label: { zh: '台面轮廓', en: 'Platform outline', it: 'Contorno del tallone', fr: 'Contour du talon', de: 'Schlagflächenumriss', es: 'Contorno del talón', vi: 'Đường viền diện ghè', ru: 'Контур площадки', ja: '打面の輪郭', ko: '타면 윤곽' }, types: ['flake'] },
      { value: 'retouch', label: { zh: '修理', en: 'Retouch', it: 'Ritocco', fr: 'Retouche', de: 'Retusche', es: 'Retoque', vi: 'Tu chỉnh', ru: 'Ретушь', ja: '二次加工', ko: '잔손질' } },
      { value: 'back_ridge', label: { zh: '核缘棱线', en: 'Back ridge', de: 'Rückengrat', es: 'Arista del dorso', fr: 'Arête du dos', it: 'Nervatura del dorso', vi: 'Gờ cạnh hạch', ru: 'Ребро обушка', ja: '石核縁の稜線', ko: '몸돌 모서리 능선' }, types: ['flake'] },
      // older codes: read and written as they are
      { value: 'ridge', label: { zh: '棱脊', en: 'Ridge', it: 'Nervatura', fr: 'Nervure', de: 'Grat', es: 'Arista', vi: 'Gờ', ru: 'Ребро', ja: '稜線', ko: '능선' }, legacy: true },
      { value: 'other', label: { zh: '其他', en: 'Other', it: 'Altro', fr: 'Autre', de: 'Andere', es: 'Otro', vi: 'Khác', ru: 'Другое', ja: 'その他', ko: '기타' }, legacy: true },
    ],
  },
  {
    key: 'note',
    label: { zh: '备注', en: 'Note', it: 'Nota', fr: 'Note', de: 'Notiz', es: 'Nota', vi: 'Ghi chú', ru: 'Примечание', ja: '備考', ko: '비고' },
    type: 'text',
    default: '',
  },
];

/** The curve that outlines a flake's platform (one per flake, closed). */
export const PLATFORM_OUTLINE = 'platform_outline';

/** The ridge between a core-edge flake's back and its dorsal face (open, its ends on the edge or the platform outline; one or more). */
export const BACK_RIDGE = 'back_ridge';

/** The line drawn round a face of a core (closed; any number, which may overlap): a face follows it (`compute/projectRegions.ts`), and no lower region is cut by it. It may be drawn roughly. */
export const FACE_OUTLINE = 'face_outline';

/** Whether a curve of this type bounds the upper layer of regions: a flake's edge, platform outline and back ridges, a core's edges (its faces' outlines come on top: they bound a face, not the layer); a generic specimen has no upper layer. */
export const isBoundaryCurve = (type: AttributeValue | undefined, specimen: SpecimenType): boolean =>
  specimen === 'flake' ? type === 'edge' || type === PLATFORM_OUTLINE || type === BACK_RIDGE : specimen === 'core' && type === 'core_edge';

/** The back ridges of a flake whose backs follow them: those not given up (`retouchSide: 'off'` marks a curve with no region following it). */
export const backRidges = <T extends { attributes: Readonly<Record<string, AttributeValue>>; retouchSide?: string }>(st: { specimen: { type: SpecimenType } }, curves: readonly T[]): T[] =>
  st.specimen.type === 'flake' ? curves.filter((c) => c.attributes.type === BACK_RIDGE && c.retouchSide !== 'off') : [];

/** What tells a region's layer, and what it follows. */
type RegionAsked = { type: string; face?: boolean; auto?: boolean; curveId?: string };

/** Whether a region counts on this type of specimen: one that follows other annotations is a flake's or, a face following its outline, a core's, and on another type stays in the file unseen. */
export const inUse = (r: RegionAsked, specimen: SpecimenType): boolean => (followsOutline(r) ? specimen === 'core' : !r.auto || specimen === 'flake');

/** The regions that count on a project's type of specimen. */
export const regionsInUse = <T extends RegionAsked>(st: { specimen: { type: SpecimenType }; regions: readonly T[] }): readonly T[] => {
  const used = st.regions.filter((r) => inUse(r, st.specimen.type));
  return used.length === st.regions.length ? st.regions : used;
};

/** The number key of the i-th choice (from 0): 1 to 9, then 0 for the tenth; none after that. */
export const optionKey = (i: number): string | undefined => (i < 9 ? String(i + 1) : i === 9 ? '0' : undefined);

/** Which choice (from 0) a number key picks: 1 to 9, and 0 the tenth. */
export const keyIndex = (digit: string): number => (digit === '0' ? 9 : Number(digit) - 1);

/** Which curves cut each layer of regions: the lower layer along all of them but the outlines of a core's faces, the upper along the boundary curves alone. */
export const layerCurves = <T extends { attributes: Readonly<Record<string, AttributeValue>> }>(curves: readonly T[], specimen: SpecimenType): { lower: T[]; upper: T[] } => ({
  lower: curves.filter((c) => c.attributes.type !== FACE_OUTLINE),
  upper: curves.filter((c) => isBoundaryCurve(c.attributes.type, specimen)),
});

/**
 * Surface region types. The lower layer: scar (worked), cortex and joint surfaces (unworked), damage, retouch, or the
 * user's own text. The upper layer, parts of the specimen that lower regions lie in: a core's faces (flaking surfaces, platforms,
 * those that are both, or, with `face`, the user's own text); a flake's platform, ventral and dorsal faces and back. The user's own text is always the last choice.
 */
export const REGION_FIELDS: FieldDef[] = [
  {
    key: 'type',
    label: { zh: '类型', en: 'Type', it: 'Tipo', fr: 'Type', de: 'Typ', es: 'Tipo', vi: 'Loại', ru: 'Тип', ja: '種類', ko: '종류' },
    type: 'enum',
    default: 'scar',
    numberKeys: true,
    listSummary: 'always',
    allowCustom: true,
    options: [
      { value: 'scar', label: { zh: '片疤', en: 'Scar', it: 'Negativo', fr: 'Négatif', de: 'Negativ', es: 'Negativo', vi: 'Vết ghè', ru: 'Негатив', ja: '剥離面', ko: '격지흔' } },
      { value: 'cortex', label: { zh: '石皮', en: 'Cortex', it: 'Cortice', fr: 'Cortex', de: 'Kortex', es: 'Córtex', vi: 'Vỏ tự nhiên', ru: 'Корка', ja: '自然面', ko: '자연면' } },
      { value: 'joint', label: { zh: '节理面', en: 'Joint surface', it: 'Superficie di diaclasi', fr: 'Surface de diaclase', de: 'Kluftfläche', es: 'Superficie de diaclasa', vi: 'Mặt nứt tự nhiên', ru: 'Естественная трещина', ja: '節理面', ko: '절리면' } },
      { value: 'damage', label: { zh: '破损', en: 'Damage', it: 'Danneggiamento', fr: 'Endommagement', de: 'Beschädigung', es: 'Daño', vi: 'Hư hại', ru: 'Повреждение', ja: '破損', ko: '파손' } },
      { value: 'flaking_surface', label: { zh: '剥片面', en: 'Flaking surface', it: 'Superficie di scheggiatura', fr: 'Surface de débitage', de: 'Abbaufläche', es: 'Superficie de lascado', vi: 'Mặt tách mảnh', ru: 'Поверхность скалывания', ja: '作業面', ko: '작업면' }, types: ['core'] },
      { value: 'platform', label: { zh: '台面', en: 'Platform', it: 'Piano di percussione / tallone', fr: 'Plan de frappe / talon', de: 'Schlagfläche', es: 'Plataforma / talón', vi: 'Diện ghè', ru: 'Ударная площадка', ja: '打面', ko: '타면' } },
      { value: 'flaking_platform', label: { zh: '剥片面兼台面', en: 'Flaking surface and platform', de: 'Abbau- und Schlagfläche', es: 'Superficie de lascado y plataforma', fr: 'Surface de débitage et plan de frappe', it: 'Superficie di scheggiatura e piano di percussione', vi: 'Mặt tách mảnh kiêm diện ghè', ru: 'Поверхность скалывания и площадка', ja: '作業面兼打面', ko: '작업면 겸 타면' }, types: ['core'] },
      { value: 'ventral', label: { zh: '腹面', en: 'Ventral face', it: 'Faccia ventrale', fr: 'Face ventrale', de: 'Ventralfläche', es: 'Cara ventral', vi: 'Mặt bụng', ru: 'Вентральная поверхность', ja: '腹面', ko: '배면' }, types: ['flake'] },
      { value: 'dorsal', label: { zh: '背面', en: 'Dorsal face', it: 'Faccia dorsale', fr: 'Face dorsale', de: 'Dorsalfläche', es: 'Cara dorsal', vi: 'Mặt lưng', ru: 'Дорсальная поверхность', ja: '背面', ko: '등면' }, types: ['flake'] },
      { value: 'back', label: { zh: '核缘面', en: 'Back', de: 'Rücken', es: 'Dorso', fr: 'Dos', it: 'Dorso', vi: 'Mặt cạnh hạch', ru: 'Обушок', ja: '石核縁面', ko: '몸돌 모서리면' }, types: ['flake'] },
      { value: 'retouch', label: { zh: '修理', en: 'Retouch', it: 'Ritocco', fr: 'Retouche', de: 'Retusche', es: 'Retoque', vi: 'Tu chỉnh', ru: 'Ретушь', ja: '二次加工', ko: '잔손질' } },
    ],
  },
];

export const REGION_TYPES = ['scar', 'cortex', 'joint', 'damage', 'flaking_surface', 'platform', 'flaking_platform', 'ventral', 'dorsal', 'back', 'retouch'] as const;

/** What a new region of a generic specimen is until the user says: free text like any other, since a region has a type. */
export const GENERIC_REGION_TYPE = 'region';

/** The retouch layers on offer; 1 is the nearest the edge. */
export const RETOUCH_LAYERS = [1, 2, 3, 4, 5] as const;

/** The region types of the upper layer (lower regions lie inside them), in the order they are listed; a core's faces of the user's own type come after them. */
export const UPPER_REGION_TYPES: readonly string[] = ['flaking_surface', 'flaking_platform', 'platform', 'ventral', 'dorsal', 'back'];
export const isUpperRegion = (type: string, specimen: SpecimenType = 'core'): boolean => specimen !== 'generic' && UPPER_REGION_TYPES.includes(type);

/** Whether a region is of the upper layer: by its type, or, one of the user's own type, by itself (`face`): a lower region may have the same text. */
export const isFace = (r: RegionAsked, specimen: SpecimenType = 'core'): boolean => isUpperRegion(r.type, specimen) || (specimen !== 'generic' && !!r.face);

/** The faces of a project: the regions of its upper layer that belong to its specimen's type. */
export const facesOf = <T extends RegionAsked>(st: { specimen: { type: SpecimenType }; regions: readonly T[] }): T[] => regionsInUse(st).filter((r) => isFace(r, st.specimen.type));

/** The place of a face among the others: in the order of `UPPER_REGION_TYPES`, one of the user's own type after them. */
export const faceRank = (r: { type: string }): number => (UPPER_REGION_TYPES.includes(r.type) ? UPPER_REGION_TYPES.indexOf(r.type) : UPPER_REGION_TYPES.length);

/** What a face of a core can be, in the order of the number keys; the user's own text comes after them. */
export const CORE_FACE_TYPES: readonly string[] = ['flaking_surface', 'platform', 'flaking_platform'];

/** Whether a region is a core's face that follows its outline (the other regions that follow a curve are a flake's: its retouch and its backs). */
export const followsOutline = (r: RegionAsked): boolean => !!r.auto && !!r.curveId && (!!r.face || CORE_FACE_TYPES.includes(r.type));

/** The closed outlines of a core's faces: those a face can follow. */
export const faceOutlines = <T extends { closed: boolean; attributes: Readonly<Record<string, AttributeValue>> }>(curves: readonly T[]): T[] => curves.filter((c) => c.closed && c.attributes.type === FACE_OUTLINE);

/** Of the regions of a type, by its text alone: a core's faces when there are any, else the lower regions of the same text (the types the software knows are all of one layer). */
export const regionsOfType = <T extends RegionAsked>(regions: readonly T[], type: string, specimen: SpecimenType): T[] => {
  const same = regions.filter((r) => r.type === type), faces = same.filter((r) => isFace(r, specimen));
  return faces.length ? faces : same;
};

/** Edge angles are every type's; a core's and a generic specimen's are called edge angles on screen, never EPA, and are angles alone. */
export const hasEdgeAngles = (specimen: SpecimenType): boolean => specimen === 'flake' || specimen === 'core' || specimen === 'generic';

/** Working edges (the W tool, E1…) are a flake's alone: on a core, as on a generic specimen, they stay in the file unseen and unused. */
export const hasWorkingEdges = (specimen: SpecimenType): boolean => specimen === 'flake';

type CurveAsked = { edgeAngle?: boolean; attributes: Readonly<Record<string, AttributeValue>> };

/** Whether a closed curve may be an edge that goes all round the specimen: the outline of a core's face is one only where the user has its edge angles measured. */
export const mayBeEdge = (c: CurveAsked): boolean => c.attributes.type !== FACE_OUTLINE || !!c.edgeAngle;

/** Whether a curve's edge angles are measured: as the user said; else a core's edge is, and on a flake its own edge too (what a core measured still shows on a flake). A generic specimen's curves have types of the user's own: none is by itself. */
export const measuresEdgeAngle = (c: CurveAsked, specimen: SpecimenType): boolean =>
  hasEdgeAngles(specimen) && (c.edgeAngle ?? (specimen !== 'generic' && (c.attributes.type === 'core_edge' || (c.attributes.type === 'edge' && specimen === 'flake'))));

/** Whether a curve takes working edges, and the retouch along it: a flake's own edge, while its edge angles are measured. Any other curve measured has its angles alone. */
export const takesWorkingEdges = (c: CurveAsked, specimen: SpecimenType): boolean => hasWorkingEdges(specimen) && c.attributes.type === 'edge' && measuresEdgeAngle(c, specimen);

/**
 * Volumetric configuration of a core (after the Logical Analytical System): the
 * six faces of its box, their roles, and the codes of the results. These codes
 * are written to project files and CSV; keep them. Labels are in ui/strings.ts.
 */
export const CONFIG_FACES = ['front', 'back', 'left', 'right', 'top', 'bottom'] as const;
export type ConfigFace = (typeof CONFIG_FACES)[number];
/** In the order the interface shows them. */
export const CONFIG_ROLES = ['flaking', 'platform', 'both', 'none'] as const;
export type ConfigRole = (typeof CONFIG_ROLES)[number];
export const FACIAL_CHARACTERS = ['unifacial', 'bifacial', 'multifacial'] as const;
export type FacialCharacter = (typeof FACIAL_CHARACTERS)[number];
export const FACE_RELATIONS = ['opposite', 'adjacent', 'mixed'] as const;
export type FaceRelation = (typeof FACE_RELATIONS)[number];
export const PLATFORM_RELATIONS = ['peripheral', 'single', ...FACE_RELATIONS] as const;
export type PlatformRelation = (typeof PLATFORM_RELATIONS)[number];
export const POLARITIES = ['unipolar_longitudinal', 'bipolar_opposed', 'bipolar_orthogonal', 'multipolar_centripetal', 'multipolar_orthogonal', 'multipolar_multidirectional'] as const;
export type Polarity = (typeof POLARITIES)[number];
/** `unclear`: automatic only (the box is too even to tell). */
export const SURFACE_TYPES = ['wide', 'narrow', 'unclear'] as const;
export type SurfaceType = (typeof SURFACE_TYPES)[number];
/** `na`: automatic only (centripetal, or no platforms on one axis). */
export const EXPLOITATION_AXES = ['long', 'short', 'na'] as const;
export type ExploitationAxis = (typeof EXPLOITATION_AXES)[number];
/** The model of the configuration: the box (six faces) or the bicone (two cones on the split curve). */
export const CONFIG_MODELS = ['box', 'bicone'] as const;
export type ConfigModel = (typeof CONFIG_MODELS)[number];
/** The bicone's cones, upper first (`faces` in flaking_surfaces.csv). */
export const BICONE_CONES = ['upper', 'lower'] as const;
export type BiconeCone = (typeof BICONE_CONES)[number];
/** Physical sides of the bicone: the side the split curve's normal points to (by its `upHint`), and the other. */
export const BICONE_SIDES = ['positive', 'negative'] as const;
export type BiconeSide = (typeof BICONE_SIDES)[number];
/** In the order the interface shows them. */
export const BICONE_ROLES = ['flaking', 'none'] as const;
export type BiconeRole = (typeof BICONE_ROLES)[number];

function defaultsOf(fields: FieldDef[]): Record<string, AttributeValue> {
  const out: Record<string, AttributeValue> = {};
  for (const f of fields) out[f.key] = f.default;
  return out;
}

export const defaultAttributes = (): Record<string, AttributeValue> => defaultsOf(SCAR_FIELDS);

export const defaultCurveAttributes = (): Record<string, AttributeValue> => defaultsOf(CURVE_FIELDS);

export const fieldByKey = (key: string): FieldDef | undefined => SCAR_FIELDS.find((f) => f.key === key);

export const curveFieldByKey = (key: string): FieldDef | undefined => CURVE_FIELDS.find((f) => f.key === key);

/** The options offered for picking on this type of specimen (not those kept only for older files or for another type); a generic specimen has only the user's own text where a field takes it. */
export const offeredOptions = (f: FieldDef, type: SpecimenType = 'core'): FieldOption[] =>
  (f.options ?? []).filter((o) => !o.legacy && (o.types ? o.types.includes(type) : type !== 'generic' || !f.allowCustom));

/** What the number keys 1, 2, … pick on this type of specimen: its options and, always last, "custom" (a field that takes the user's own text). */
export function keyedOptions(f: FieldDef, type: SpecimenType = 'core'): Array<FieldOption | 'custom'> {
  const offered = offeredOptions(f, type);
  return f.allowCustom ? [...offered, 'custom'] : offered;
}

/** What the number keys pick for a face of a core that is selected: what a face can be, and nothing of the lower layer. */
export const faceOptions = (f: FieldDef): Array<FieldOption | 'custom'> => [...CORE_FACE_TYPES.map((v) => f.options!.find((o) => o.value === v)!), 'custom'];

/** A value of a field that takes the user's own text, as that text: not empty and none of its codes. */
export const isCustomValue = (f: FieldDef, v: AttributeValue | undefined): v is string =>
  !!f.allowCustom && typeof v === 'string' && v !== '' && !(f.options ?? []).some((o) => o.value === v);

/** What to store for the user's own text: trimmed; an offered option's code when it is that code or one of its labels (any case). */
export function customValue(f: FieldDef, text: string, type: SpecimenType = 'core'): string {
  const s = text.trim();
  const low = s.toLowerCase();
  const preset = offeredOptions(f, type).find((o) => [o.value, ...Object.values(o.label)].some((x) => x?.toLowerCase() === low));
  return preset ? preset.value : s;
}

/** The enum field that number keys 1…n set on the selected item. */
export const numberKeyField = (fields: FieldDef[] = SCAR_FIELDS): FieldDef | undefined =>
  fields.find((f) => f.numberKeys && f.type === 'enum' && f.options?.length);

/** The enum field that Shift + number keys 1…n set on the selected item. */
export const shiftNumberKeyField = (fields: FieldDef[] = SCAR_FIELDS): FieldDef | undefined =>
  fields.find((f) => f.shiftNumberKeys && f.type === 'enum' && f.options?.length);

/** Completeness codes without a termination: the termination is then `na`, and stays so. */
export const TERMINATION_MISSING: readonly string[] = ['point_truncated', 'bulb_truncated', 'both_missing'];

/**
 * What keeps the field from being set by hand, as the other field and its value (the termination of a scar whose termination is
 * missing: its completeness); null: nothing.
 */
export function fieldLock(attributes: Readonly<Record<string, AttributeValue>>, key: string): { key: string; value: string } | null {
  return key === 'termination' && TERMINATION_MISSING.includes(String(attributes.completeness)) ? { key: 'completeness', value: String(attributes.completeness) } : null;
}

/** The field cannot be set by hand (the termination of a scar whose termination is missing). */
export const fieldLocked = (attributes: Readonly<Record<string, AttributeValue>>, key: string): boolean => fieldLock(attributes, key) !== null;

/**
 * The attributes with one field set, and the fields that follow from it: a
 * completeness without a termination sets the termination to `na`; back to one
 * with a termination, an `na` termination is `feather` again, as on a new scar.
 * Null when the field is locked to another value.
 */
export function withAttribute(attributes: Readonly<Record<string, AttributeValue>>, key: string, value: AttributeValue): Record<string, AttributeValue> | null {
  if (fieldLocked(attributes, key) && value !== 'na') return null;
  const out = { ...attributes, [key]: value };
  if (key === 'completeness') {
    if (TERMINATION_MISSING.includes(String(value))) out.termination = 'na';
    else if (out.termination === 'na') out.termination = defaultAttributes().termination;
  }
  return out;
}

/** A termination left empty: only in files of before 34w. */
const noTermination = (attributes: Readonly<Record<string, AttributeValue>>): boolean => (attributes.termination ?? '') === '';

/** A scar whose termination is still to be filled in: it has an arrow, its completeness a termination, and the field is empty. */
export const terminationOpen = (scar: { vector: unknown; attributes: Readonly<Record<string, AttributeValue>> }): boolean =>
  !!scar.vector && noTermination(scar.attributes) && !fieldLocked(scar.attributes, 'termination');

/** What an empty termination is filled in with: `feather` where it is open, `na` where the completeness says it is missing; null: it is left as it is. */
export const terminationToFill = (scar: { vector: unknown; attributes: Readonly<Record<string, AttributeValue>> }): string | null =>
  terminationOpen(scar) ? 'feather' : noTermination(scar.attributes) && fieldLocked(scar.attributes, 'termination') ? 'na' : null;
