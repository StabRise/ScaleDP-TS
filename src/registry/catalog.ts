/**
 * The stage catalogue: one `StageSpec` per concrete stage.
 *
 * Transcribed from `docs/stages.md`, which is the same table in prose. Every
 * `defaults` entry is the stage's own frozen constant rather than a copy, and
 * every enum's options come from the model registries that already exist
 * (`PADDLE_OCR_PRESETS`, `NER_MODELS`, `DETECTOR_MODELS`) rather than a second
 * hand-maintained list.
 *
 * Importing this module costs no ML runtime: every engine in the library is
 * reached through a dynamic `import()` inside `ocr/ort.ts`, `pdf/pdfjs.ts`,
 * `ocr/paddle-service.ts` and `ocr/tesseract.ts`, so pulling in the twelve stage
 * classes pulls in no `onnxruntime-web`, `pdfjs-dist`, `ppu-paddle-ocr` or
 * `tesseract-wasm`. It does pull in every stage's code, which is why this lives
 * behind its own subpath instead of the root barrel.
 */

import { FaceDetector, SignatureDetector, YOLO_DETECTOR_DEFAULTS, YoloOnnxDetector } from '../detect/index.js'
import { GLINER_NER_DEFAULTS, GlinerNer, modelSizeBytes, NER_MODELS } from '../ner/index.js'
import {
    DBNET_DETECTOR_DEFAULTS,
    DbnetOnnxDetector,
    DEFAULT_ORIENTATION_MODEL,
    DETECTOR_MODELS,
    LINE_ORIENTATION_DEFAULTS,
    LineOrientationDetector,
    PADDLE_OCR_PRESETS,
    PADDLE_RECOGNIZER_DEFAULTS,
    PADDLE_TEXT_DETECTOR_DEFAULTS,
    PADDLE_TEXT_RECOGNIZER_DEFAULTS,
    PaddleRecognizer,
    PaddleTextDetector,
    PaddleTextRecognizer,
    TESSERACT_OCR_DEFAULTS,
    TESSERACT_RECOGNIZER_DEFAULTS,
    TESSERACT_SCRIPT_DETECTOR_DEFAULTS,
    TesseractOcr,
    TesseractRecognizer,
    TesseractScriptDetector,
} from '../ocr/index.js'
import {
    PDF_EMBEDDED_IMAGES_DEFAULTS,
    PDF_MERGE_IMAGE_TEXT_DEFAULTS,
    PDF_TO_DOCUMENT_DEFAULTS,
    PDF_TO_IMAGE_DEFAULTS,
    PdfEmbeddedImages,
    PdfMergeImageText,
    PdfToDocument,
    PdfToImage,
} from '../pdf/index.js'
import { DATA_TO_IMAGE_DEFAULTS, DataToImage } from '../stages/data-to-image.js'
import { DOCUMENT_DELTA_DEFAULTS, DocumentDelta } from '../stages/document-delta.js'
import { FIT_BOXES_TO_INK_DEFAULTS, FitBoxesToInk } from '../stages/fit-boxes-to-ink.js'
import { IMAGE_CROP_BOXES_DEFAULTS, ImageCropBoxes } from '../stages/image-crop-boxes.js'
import { IMAGE_DRAW_BOXES_DEFAULTS, ImageDrawBoxes } from '../stages/image-draw-boxes.js'
import { NER_CONSISTENCY_DEFAULTS, NerConsistency } from '../stages/ner-consistency.js'
import { NER_MERGER_DEFAULTS, NerMerger } from '../stages/ner-merger.js'
import {
    DATE_LOCALES,
    PATTERN_COUNTRIES,
    PATTERN_LABELS,
    REGEX_NER_DEFAULTS,
    RegexNer,
} from '../stages/regex-ner.js'
import type { ColumnKind, StageParamOption, StageParamSpec, StageSpec } from './types.js'

/**
 * Widen a stage's typed defaults into an indexable record.
 *
 * `*_DEFAULTS` are typed as their stage's params interface, and an interface has
 * no index signature -- so it is not assignable to `Record<string, unknown>`
 * even though every key is a string. The values are frozen and read-only either
 * way; only the type changes.
 */
const asRecord = <T extends object>(defaults: Readonly<T>): Readonly<Record<string, unknown>> =>
    defaults as Readonly<Record<string, unknown>>

/* ── Enum option lists, derived from the existing registries ─────────────── */

const IMAGE_TYPES: readonly StageParamOption[] = Object.freeze([
    { value: 'png', label: 'PNG', title: 'Lossless; the safe default for OCR' },
    { value: 'webp', label: 'WebP', title: 'Smaller, lossy' },
    { value: 'jpeg', label: 'JPEG', title: 'Smallest, lossy; artefacts can cost accuracy' },
])

const STRATEGIES: readonly StageParamOption[] = Object.freeze([
    { value: 'per-box', label: 'Per box', title: 'Word-level boxes, as detected' },
    { value: 'per-line', label: 'Per line', title: 'Merge boxes that share a line' },
    { value: 'cross-line', label: 'Cross line', title: 'Merge across line breaks too' },
])

/**
 * Fields `ImageDrawBoxes` can render above a box.
 *
 * The label is built by reading these off the box or entity, so the valid names
 * are the schema's own field names -- `Box` for a detector or OCR result,
 * `Entity` for NER output. Numbers are formatted to two decimals.
 */
const MERGE_STRATEGY_OPTIONS: readonly StageParamOption[] = Object.freeze([
    {
        value: 'text-layer-wins',
        label: 'Text layer wins',
        title: 'Keep the PDF’s own words and drop the OCR reading of the same place',
    },
    {
        value: 'ocr-wins',
        label: 'OCR wins',
        title: 'For PDFs whose text layer extracts as mojibake',
    },
    { value: 'union', label: 'Union', title: 'Keep both readings, for comparing them' },
])

const LABEL_FIELDS: readonly StageParamOption[] = Object.freeze([
    { value: 'text', label: 'text', title: 'Box: the recognised text' },
    { value: 'score', label: 'score', title: 'Box or entity: confidence, 0-1' },
    { value: 'angle', label: 'angle', title: 'Box: degrees about its centre' },
    { value: 'entity_group', label: 'entity_group', title: 'Entity: the label it matched' },
    { value: 'word', label: 'word', title: 'Entity: the matched text' },
    {
        value: 'source',
        label: 'source',
        title: 'Entity: model, propagated (NerConsistency) or pattern (RegexNer)',
    },
    { value: 'x', label: 'x', title: 'Box: top-left x' },
    { value: 'y', label: 'y', title: 'Box: top-left y' },
    { value: 'width', label: 'width', title: 'Box: the longer side' },
    { value: 'height', label: 'height', title: 'Box: the shorter side' },
])

const NER_MERGE_DEDUPE_OPTIONS: readonly StageParamOption[] = Object.freeze([
    {
        value: 'span',
        label: 'Same span once',
        title: 'An entity found twice, same span and label, kept at its best score',
    },
    { value: 'none', label: 'Keep all', title: 'Every reading of every input, as it came' },
])

const CONSISTENCY_SCOPE_OPTIONS: readonly StageParamOption[] = Object.freeze([
    { value: 'document', label: 'Document', title: 'Pool entities across every page' },
    { value: 'row', label: 'Page', title: 'Keep each page independent' },
])

const PATTERN_LABEL_TITLES: Readonly<Record<string, string>> = {
    DATE: 'Numeric and named-month dates, calendar-checked',
    PHONE: 'Phone numbers; libphonenumber-js when installed, read as each listed country',
    EMAIL: 'E-mail addresses, tolerating OCR spaces and © for @',
    URL: 'Web addresses with a scheme or www., or a bare domain on a common TLD',
    IBAN: 'Bank accounts: IBAN by mod 97 and country length',
    CREDIT_CARD: 'Card numbers, Luhn-checked',
    COUNTRY: 'Country names and ISO codes; ambiguous ones need a label such as Nationality:',
    PL_PESEL: 'Poland: PESEL, checksum and birth date checked',
    PL_NIP: 'Poland: NIP tax number, mod 11',
    PL_REGON: 'Poland: REGON, 9 or 14 digits; needs the word REGON',
    PL_ID_CARD: 'Poland: ID card number (dowód osobisty), check digit',
    PL_PASSPORT: 'Poland: passport number, check digit',
    PL_NRB: 'Poland: bank account number (NRB), mod 97',
    PL_ZIP: 'Poland: postal code 00-000',
    PL_EDORECZENIA: 'Poland: e-Doręczenia address AE:PL-…',
    PL_STREET: 'Poland: street address after ul./al./pl./os., with its house number',
    DE_TAX_ID: 'Germany: Steuer-ID, ISO 7064 check digit',
    DE_ID_CARD: 'Germany: Personalausweis number, 7-3-1 check digit',
    DE_PASSPORT: 'Germany: passport number; needs the word Reisepass or Passnummer',
    DE_SOCIAL_SECURITY: 'Germany: Rentenversicherungsnummer, check digit',
    DE_ZIP: 'Germany: PLZ; bare five digits need context',
    ES_DNI: 'Spain: DNI, control letter',
    ES_NIE: 'Spain: NIE, control letter',
    ES_CIF: 'Spain: CIF, control digit or letter',
    ES_NSS: 'Spain: Seguridad Social number, mod 97',
    ES_PASSPORT: 'Spain: passport number; needs the word pasaporte',
    ES_ZIP: 'Spain: código postal 01000-52999; bare five digits need context',
    US_SSN: 'United States: Social Security number',
    US_ITIN: 'United States: ITIN',
    US_EIN: 'United States: EIN',
    US_ZIP: 'United States: ZIP and ZIP+4',
    GB_NINO: 'United Kingdom: National Insurance number',
    GB_NHS: 'United Kingdom: NHS number, mod 11; needs the word NHS',
    GB_POSTCODE: 'United Kingdom: postcode',
    CA_SIN: 'Canada: Social Insurance Number, Luhn-checked',
    CA_BN: 'Canada: Business Number; the 9-digit root alone needs the words BN or business number',
    CA_PASSPORT: 'Canada: passport number; needs the word passport or passeport',
    CA_POSTCODE: 'Canada: postal code',
    AU_TFN: 'Australia: Tax File Number, mod 11',
    AU_ABN: 'Australia: ABN, mod 89',
    AU_ACN: 'Australia: ACN, check digit; needs the word ACN',
    AU_MEDICARE: 'Australia: Medicare card number, check digit',
    AU_PASSPORT: 'Australia: passport number; needs the word passport',
    AU_POSTCODE: 'Australia: postcode; needs a state or the word postcode before it',
}

const PATTERN_LABEL_OPTIONS: readonly StageParamOption[] = Object.freeze(
    PATTERN_LABELS.map((label) => ({ value: label, label, title: PATTERN_LABEL_TITLES[label] }))
)

const PATTERN_COUNTRY_OPTIONS: readonly StageParamOption[] = Object.freeze(
    PATTERN_COUNTRIES.map((country) => ({ value: country, label: country }))
)

const DATE_LOCALE_OPTIONS: readonly StageParamOption[] = Object.freeze(
    DATE_LOCALES.map((locale) => ({ value: locale, label: locale }))
)

const OCR_PRESETS: readonly StageParamOption[] = Object.freeze(
    PADDLE_OCR_PRESETS.map((preset) => ({
        value: preset.value,
        label: preset.label,
        title: preset.scripts.join(', '),
    }))
)

const NER_MODEL_OPTIONS: readonly StageParamOption[] = Object.freeze(
    NER_MODELS.map((model) => ({
        value: model.id,
        label: `${model.name} · ${model.languages.join('/')}${model.private ? ' · private' : ''}`,
        title: `${model.arch}, ${Math.round(modelSizeBytes(model) / 1e6)} MB, ${model.repo}`,
        // Private repos need configure({ auth }); offering one without it only
        // produces a 401 mid-pipeline.
        disabled: model.private === true,
    }))
)

const DBNET_MODEL_OPTIONS: readonly StageParamOption[] = Object.freeze(
    DETECTOR_MODELS.filter((model) => model.kind === 'dbnet-onnx' && model.repo).map((model) => ({
        value: model.repo as string,
        label: model.name,
        title: model.notes,
    }))
)

/** Shared by both region recognizers. */
const dropNested: StageParamSpec = {
    key: 'dropNested',
    kind: 'boolean',
    label: 'Skip nested regions',
    help: 'Skip a region lying mostly inside a larger one, such as a loose stroke of a handwritten capital, since the larger region already reads it.',
}

/** Shared by both region recognizers. */
const endPadding: StageParamSpec = {
    key: 'endPadding',
    kind: 'number',
    label: 'Line-end padding',
    min: 0,
    max: 2,
    step: 0.05,
    help: 'Extend each region along its line by this fraction of its height, stopping at the next region -- recovers a handwritten capital or flourish the detector left off. 0 reads regions as detected.',
}

/* ── Param builders ──────────────────────────────────────────────────────── */

const column = (key: string, label: string, extra: Partial<StageParamSpec> = {}): StageParamSpec => ({
    key,
    kind: 'column',
    label,
    ...extra,
})

/**
 * The six params every stage inherits from `BaseStageParams`.
 *
 * `inputCol` and `outputCol` are the wiring a builder actually cares about;
 * the rest is plumbing, so it is marked advanced. Stages that read several
 * columns pass `multiInput` -- there `inputCol` is inherited but unused, and
 * showing it as the input would be a lie.
 */
function baseParams(
    options: { input?: { help?: string; accepts?: ColumnKind[] } | 'unused'; output?: { help?: string } } = {}
): StageParamSpec[] {
    const input =
        options.input === 'unused'
            ? column('inputCol', 'Input column', {
                  advanced: true,
                  help: 'Inherited but unused: this stage reads the columns listed in inputCols.',
              })
            : column('inputCol', 'Input column', {
                  help: options.input?.help,
                  accepts: options.input?.accepts,
              })

    return [
        input,
        column('outputCol', 'Output column', { help: options.output?.help }),
        column('pathCol', 'Path column', {
            advanced: true,
            help: 'Row field holding the source path, copied onto the output.',
        }),
        column('pageCol', 'Page column', {
            advanced: true,
            help: 'Row field holding the page index for multi-page inputs.',
        }),
        {
            key: 'keepInputData',
            kind: 'boolean',
            label: 'Keep input column',
            advanced: true,
            help: 'Keep the input column in the output rows instead of dropping it.',
        },
        {
            key: 'propagateError',
            kind: 'boolean',
            label: 'Throw on error',
            advanced: true,
            help: 'Throw instead of recording the failure in the output’s exception field.',
        },
    ]
}

const imageType: StageParamSpec = {
    key: 'imageType',
    kind: 'enum',
    label: 'Image format',
    options: IMAGE_TYPES,
}

const scoreThreshold = (help: string): StageParamSpec => ({
    key: 'scoreThreshold',
    kind: 'number',
    label: 'Score threshold',
    min: 0,
    max: 1,
    step: 0.05,
    help,
})

/**
 * Point a Paddle stage's model at a column instead of pinning it.
 *
 * The only way a mixed-script document gets the right recogniser on every page:
 * `TesseractScriptDetector` names the presets that can read each page, and this
 * says to follow them.
 */
const presetCol: StageParamSpec = {
    key: 'presetCol',
    kind: 'column',
    label: 'Preset from column',
    accepts: ['script'],
    help: 'Take the model from a script-detection column, per page, instead of the fixed preset above. Empty pins it to the preset. Falls back to the preset whenever the column has no usable answer.',
}

const lang: StageParamSpec = {
    key: 'lang',
    kind: 'stringList',
    label: 'Languages',
    required: true,
    help: 'Tesseract language codes, e.g. eng or eng, deu. Each needs its traineddata file.',
}

const keepFormatting: StageParamSpec = {
    key: 'keepFormatting',
    kind: 'boolean',
    label: 'Keep formatting',
    help: 'Rebuild the original layout with spaces and blank lines.',
}

const lineTolerance: StageParamSpec = {
    key: 'lineTolerance',
    kind: 'number',
    label: 'Line tolerance',
    min: 0,
    step: 1,
    help: 'Line-grouping tolerance in pixels; 0 derives it from character height.',
}

/**
 * `SignatureDetector` and `FaceDetector` are `YoloOnnxDetector` with different
 * pre-set params (`src/detect/index.ts`), so they take the same parameters.
 *
 * One caveat those two carry: they spread their options straight into `super`
 * rather than going through `resolveParams`, so their validators never run --
 * an empty `model` is accepted there and fails later, at init.
 */
const yoloParams: readonly StageParamSpec[] = Object.freeze([
    ...baseParams({ input: { accepts: ['image'] } }),
    {
        key: 'model',
        kind: 'string',
        label: 'Model',
        required: true,
        help: 'Hugging Face repo id, or a URL when self-hosting. No default.',
    },
    {
        key: 'labels',
        kind: 'stringList',
        label: 'Labels',
        help: 'Class index → label. Empty falls back to class_<n>.',
    },
    scoreThreshold('Drop detections below this confidence.'),
    {
        key: 'iouThreshold',
        kind: 'number',
        label: 'IoU threshold',
        min: 0,
        max: 1,
        step: 0.05,
        help: 'Overlap above which two same-class boxes count as duplicates.',
    },
    {
        key: 'padding',
        kind: 'number',
        label: 'Padding',
        min: 0,
        max: 1,
        step: 0.01,
        help: 'Grow each box by this fraction of its size, to avoid clipping edges.',
    },
    {
        key: 'tileRows',
        kind: 'number',
        label: 'Tile rows',
        min: 1,
        max: 8,
        step: 1,
        help: 'Run the model on this many rows of overlapping tiles. Finds small objects on a big page; each tile is one inference.',
    },
    {
        key: 'tileCols',
        kind: 'number',
        label: 'Tile columns',
        min: 1,
        max: 8,
        step: 1,
        help: 'Columns of tiles. 1 x 1 runs the model on the whole image.',
    },
    {
        key: 'tileOverlap',
        kind: 'number',
        label: 'Tile overlap',
        min: 0,
        max: 0.5,
        step: 0.05,
        advanced: true,
        help: 'Fraction of a tile shared with its neighbour, so an object on a seam is whole in one tile.',
    },
    {
        key: 'outputType',
        kind: 'string',
        label: 'Output type',
        advanced: true,
        help: 'Recorded as DetectorOutput.type.',
    },
])

/* ── The catalogue ───────────────────────────────────────────────────────── */

export const STAGE_SPECS: readonly StageSpec[] = Object.freeze([
    {
        type: 'DataToImage',
        label: 'Image bytes',
        group: 'Read',
        subpath: '@stabrise/scaledp',
        summary: 'Wrap raw image bytes as an Image without re-encoding them.',
        consumes: ['bytes'],
        produces: 'image',
        defaults: asRecord(DATA_TO_IMAGE_DEFAULTS),
        params: [
            ...baseParams({ input: { help: 'Raw file bytes, normally the content column.' } }),
            { ...imageType, help: 'Encoding recorded on the output; the bytes pass through unchanged.' },
            {
                key: 'resolution',
                kind: 'number',
                label: 'Resolution',
                min: 0,
                step: 1,
                help: 'DPI to record when the row carries no resolution field. 0 leaves it unknown.',
            },
        ],
    },
    {
        type: 'PdfToImage',
        label: 'PDF pages',
        group: 'Read',
        subpath: '@stabrise/scaledp/pdf',
        summary: 'Rasterise every page of a PDF, one output row per page.',
        consumes: ['bytes'],
        produces: 'image',
        peer: 'pdfjs-dist',
        expands: true,
        pageScoped: true,
        defaults: asRecord(PDF_TO_IMAGE_DEFAULTS),
        params: [
            ...baseParams({ input: { help: 'Raw PDF bytes, normally the content column.' } }),
            {
                key: 'resolution',
                kind: 'number',
                label: 'Resolution (DPI)',
                min: 36,
                max: 600,
                step: 1,
                help: 'Render DPI. 300 matches ScaleDP; 200 is a good speed/accuracy trade.',
            },
            {
                key: 'pageLimit',
                kind: 'number',
                label: 'Page limit',
                min: 0,
                step: 1,
                help: '0 renders every page.',
            },
            imageType,
        ],
    },
    {
        type: 'PdfToDocument',
        label: 'PDF text layer',
        group: 'Read',
        subpath: '@stabrise/scaledp/pdf',
        summary: 'Read a PDF’s embedded text layer, skipping OCR entirely.',
        consumes: ['bytes'],
        produces: 'document',
        peer: 'pdfjs-dist',
        expands: true,
        pageScoped: true,
        defaults: asRecord(PDF_TO_DOCUMENT_DEFAULTS),
        params: [
            ...baseParams({ input: { help: 'Raw PDF bytes, normally the content column.' } }),
            {
                key: 'resolution',
                kind: 'number',
                label: 'Resolution (DPI)',
                min: 36,
                max: 600,
                step: 1,
                help: 'Pixel space the boxes are expressed in. Match PdfToImage to align them.',
            },
            {
                key: 'pageLimit',
                kind: 'number',
                label: 'Page limit',
                min: 0,
                step: 1,
                help: '0 reads every page.',
            },
            {
                key: 'splitWords',
                kind: 'boolean',
                label: 'Split words',
                help: 'Split pdf.js line runs into word boxes. Off yields run-level boxes.',
            },
        ],
    },
    {
        type: 'PdfEmbeddedImages',
        label: 'PDF embedded images',
        group: 'Read',
        subpath: '@stabrise/scaledp/pdf',
        summary: 'Pull the raster images out of a PDF at their own pixel size, one row each, for OCR.',
        consumes: ['bytes'],
        produces: 'image',
        alsoProduces: [{ param: 'placementCol', kind: 'placement' }],
        peer: 'pdfjs-dist',
        expands: true,
        pageScoped: true,
        defaults: asRecord(PDF_EMBEDDED_IMAGES_DEFAULTS),
        params: [
            ...baseParams({ input: { help: 'Raw PDF bytes, normally the content column.' } }),
            {
                key: 'resolution',
                kind: 'number',
                label: 'Resolution (DPI)',
                min: 36,
                max: 600,
                step: 1,
                help: 'Pixel space the placement boxes are expressed in. Match PdfToDocument.',
            },
            {
                key: 'pageLimit',
                kind: 'number',
                label: 'Page limit',
                min: 0,
                step: 1,
                help: '0 reads every page. Ignored when the row already names a page.',
            },
            imageType,
            column('placementCol', 'Placement column', {
                help: 'Where the image sits on the page. PdfMergeImageText needs it to map boxes back.',
            }),
            {
                key: 'minPixels',
                kind: 'number',
                label: 'Minimum pixels',
                min: 0,
                step: 1024,
                help: 'Ignore images with fewer native pixels than this, so bullets and rules cost nothing.',
            },
            {
                key: 'imageLimit',
                kind: 'number',
                label: 'Image limit',
                min: 0,
                step: 1,
                help: 'Most images per page, largest placement first; 0 takes all of them.',
            },
            {
                key: 'minEffectiveResolution',
                kind: 'number',
                label: 'Minimum DPI',
                min: 0,
                max: 600,
                step: 1,
                help: 'Upscale an image placed below this DPI before it is read. 0 never upscales.',
            },
            {
                key: 'objectTimeoutMs',
                kind: 'number',
                label: 'Decode timeout (ms)',
                min: 0,
                step: 500,
                advanced: true,
                help: 'How long to wait for pdf.js to decode one image object before skipping it.',
            },
            column('textLayerCol', 'Text layer column', {
                accepts: ['document'],
                help: 'A text-layer Document used to skip images that are already readable. Empty disables the check.',
            }),
            {
                key: 'minCoveringBoxes',
                kind: 'number',
                label: 'Already-read threshold',
                min: 0,
                step: 1,
                help: 'Text-layer boxes inside an image that mark it already read — a searchable scan has hundreds. 0 never skips.',
            },
            {
                key: 'returnEmpty',
                kind: 'boolean',
                label: 'Keep empty pages',
                help: 'Emit the page with an errored image when it has none, so its text layer is not lost.',
            },
        ],
    },
    {
        type: 'DocumentDelta',
        label: 'Added text',
        group: 'Transform',
        subpath: '@stabrise/scaledp',
        summary:
            'The text a later reading of a page added, as its own Document — so NER reads only what is new.',
        consumes: ['document', 'document'],
        produces: 'document',
        defaults: asRecord(DOCUMENT_DELTA_DEFAULTS),
        params: [
            ...baseParams({ input: 'unused' }),
            {
                key: 'inputCols',
                kind: 'columns',
                label: 'Input columns',
                arity: 2,
                accepts: ['document', 'document'],
                help: 'The first reading, then the reading that may have added to it — the text layer, then the page merged with its pictures’ text.',
            },
        ],
    },
    {
        type: 'PdfMergeImageText',
        label: 'PDF merge image text',
        group: 'Transform',
        subpath: '@stabrise/scaledp/pdf',
        summary: 'Fold each image’s reading back into its page’s text layer. Many rows in, one per page out.',
        consumes: ['document', 'document'],
        produces: 'document',
        defaults: asRecord(PDF_MERGE_IMAGE_TEXT_DEFAULTS),
        params: [
            ...baseParams({ input: 'unused' }),
            {
                key: 'inputCols',
                kind: 'columns',
                label: 'Input columns',
                arity: 2,
                accepts: ['document'],
                help: 'The text-layer column, then the column an OCR stage wrote for each image.',
            },
            column('placementCol', 'Placement column', {
                accepts: ['placement'],
                help: 'Written by PdfEmbeddedImages. Without it an image’s boxes cannot be put on the page.',
            }),
            {
                key: 'groupByCols',
                kind: 'stringList',
                label: 'Group by',
                help: 'Row fields that together identify one page.',
            },
            {
                key: 'strategy',
                kind: 'enum',
                label: 'Overlap strategy',
                options: MERGE_STRATEGY_OPTIONS,
                help: 'Which source to believe where both describe the same words.',
            },
            {
                key: 'coverageThreshold',
                kind: 'number',
                label: 'Coverage threshold',
                min: 0,
                max: 1,
                step: 0.05,
                help: 'How much of a box the winning source must cover before the losing one is dropped.',
            },
            {
                key: 'matchText',
                kind: 'boolean',
                label: 'Only drop matching text',
                help: 'Drop a covered box only when both sources read the same words. Where an invisible text layer disagrees with the picture under it, both are kept, so the visible words are never lost.',
            },
            {
                key: 'joinFragments',
                kind: 'boolean',
                label: 'Join split words',
                help: 'Glue the pieces of a word OCR split apart, such as F and reya, back into Freya before merging.',
            },
            keepFormatting,
            lineTolerance,
            {
                key: 'collect',
                kind: 'boolean',
                label: 'Keep every image’s evidence',
                help: 'Gather the columns that differ across a page’s rows into arrays, so the pictures it was cut into, the regions found and what was read all survive the reduction.',
            },
        ],
    },
    {
        type: 'PaddleTextDetector',
        label: 'PaddleOCR detector',
        group: 'Detect',
        subpath: '@stabrise/scaledp/ocr',
        summary: 'Find text regions with the detection half of a PaddleOCR preset. Regions are line-level.',
        consumes: ['image'],
        produces: 'boxes',
        peer: 'ppu-paddle-ocr',
        cache: { kind: 'paddle-preset', param: 'preset' },
        defaults: asRecord(PADDLE_TEXT_DETECTOR_DEFAULTS),
        params: [
            ...baseParams({ input: { accepts: ['image'] } }),
            {
                key: 'preset',
                kind: 'enum',
                label: 'Preset',
                options: OCR_PRESETS,
                help: 'Language/script pairing. Detection and recognition share the download.',
            },
            presetCol,
            scoreThreshold('Drop regions below this confidence. 0 keeps everything.'),
        ],
    },
    {
        type: 'DbnetOnnxDetector',
        label: 'DBNet detector',
        group: 'Detect',
        subpath: '@stabrise/scaledp/ocr',
        summary:
            'The DBNet ONNX detector ScaleDP uses server-side. Finds rotated regions, one box per text line.',
        consumes: ['image'],
        produces: 'boxes',
        peer: 'onnxruntime-web',
        cache: { kind: 'hf-repo', param: 'model', approxBytes: 4_800_000 },
        defaults: asRecord(DBNET_DETECTOR_DEFAULTS),
        params: [
            ...baseParams({ input: { accepts: ['image'] } }),
            {
                key: 'model',
                kind: 'enum',
                label: 'Model',
                options: DBNET_MODEL_OPTIONS,
                allowCustom: true,
                help: 'Hugging Face repo id, or a URL when self-hosting.',
            },
            scoreThreshold('Mean in-box probability a candidate must reach.'),
            {
                key: 'binaryThreshold',
                kind: 'number',
                label: 'Binary threshold',
                min: 0,
                max: 1,
                step: 0.05,
                help: 'Probability above which a pixel counts as text.',
            },
            {
                key: 'unclipRatio',
                kind: 'number',
                label: 'Unclip ratio',
                min: 0.5,
                max: 5,
                step: 0.1,
                help: 'How far to grow each box; DB shrinks text regions during training.',
            },
            {
                key: 'mergeBoxes',
                kind: 'boolean',
                label: 'Merge boxes',
                help: 'Merge overlapping boxes that share a line. Usually changes nothing here — this model already returns one region per line, so no two boxes overlap.',
            },
            {
                key: 'squareInput',
                kind: 'boolean',
                label: 'Square input',
                advanced: true,
                help: 'Pad to the full 1280×1280 square, as ScaleDP does. Off (the default) runs only the picture’s own shape — up to 4× faster on a wide crop — but the model was trained on squares, so some boxes differ from ScaleDP’s. Turn it on for exact parity.',
            },
            {
                key: 'pack',
                kind: 'boolean',
                label: 'Pack small pictures',
                advanced: true,
                help: 'Detect several of a page’s pictures in one inference, each kept in white on a 1280×1280 square. Every call costs a full square whatever the picture’s size, so a page with three small pictures runs once instead of three times.',
            },
            {
                key: 'packMaxScale',
                kind: 'number',
                label: 'Packing: max upscale',
                advanced: true,
                min: 1,
                max: 8,
                step: 0.5,
                help: 'Most a picture is enlarged when packing. ScaleDP enlarges every picture to 1280 on its long side, which leaves no room to share.',
            },
            {
                key: 'packGutter',
                kind: 'number',
                label: 'Packing: gutter',
                advanced: true,
                min: 0,
                max: 512,
                step: 16,
                help: 'White between packed pictures, in model pixels, so one picture’s text is not read as continuing into the next.',
            },
        ],
    },
    {
        type: 'YoloOnnxDetector',
        label: 'YOLO detector',
        group: 'Detect',
        subpath: '@stabrise/scaledp/detect',
        summary: 'Detect arbitrary objects with a YOLO ONNX model.',
        consumes: ['image'],
        produces: 'boxes',
        peer: 'onnxruntime-web',
        cache: { kind: 'hf-repo', param: 'model' },
        defaults: asRecord(YOLO_DETECTOR_DEFAULTS),
        params: yoloParams,
    },
    {
        type: 'SignatureDetector',
        label: 'Signature detector',
        group: 'Detect',
        subpath: '@stabrise/scaledp/detect',
        summary: 'YOLO pre-set for StabRise/signature_detection.',
        consumes: ['image'],
        produces: 'boxes',
        peer: 'onnxruntime-web',
        cache: { kind: 'hf-repo', param: 'model' },
        defaults: asRecord({
            ...YOLO_DETECTOR_DEFAULTS,
            model: 'StabRise/signature_detection',
            labels: ['signature'],
            outputCol: 'signatures',
            outputType: 'signature',
            scoreThreshold: 0.2,
        }),
        params: yoloParams,
    },
    {
        type: 'FaceDetector',
        label: 'Face detector',
        group: 'Detect',
        subpath: '@stabrise/scaledp/detect',
        summary: 'YOLO pre-set for StabRise/face_detection.',
        consumes: ['image'],
        produces: 'boxes',
        peer: 'onnxruntime-web',
        cache: { kind: 'hf-repo', param: 'model' },
        defaults: asRecord({
            ...YOLO_DETECTOR_DEFAULTS,
            model: 'StabRise/face_detection',
            labels: ['face'],
            outputCol: 'faces',
            outputType: 'face',
            scoreThreshold: 0.2,
        }),
        params: yoloParams,
    },
    {
        type: 'TesseractScriptDetector',
        label: 'Script (OSD)',
        group: 'Detect',
        subpath: '@stabrise/scaledp/ocr',
        summary:
            'Identify a page’s writing script and rotation with Tesseract’s OSD model, and name the OCR presets that can read it.',
        consumes: ['image'],
        produces: 'script',
        peer: 'tesseract.js',
        defaults: asRecord(TESSERACT_SCRIPT_DETECTOR_DEFAULTS),
        params: [
            ...baseParams({
                input: { accepts: ['image'], help: 'The page image to classify.' },
                output: {
                    help: 'The detected script, the page rotation, and the presets able to read it.',
                },
            }),
            {
                key: 'scoreThreshold',
                kind: 'number',
                label: 'Score threshold',
                min: 0,
                step: 0.5,
                // Deliberately not the shared scoreThreshold helper, which pins
                // max: 1. Tesseract's OSD score is not a 0-1 confidence.
                help: 'Tesseract’s OSD score is unbounded — typically 1-20, not a 0-1 confidence. Below this the script is reported as unknown.',
            },
        ],
    },
    {
        type: 'LineOrientationDetector',
        label: 'Line orientation',
        group: 'Transform',
        subpath: '@stabrise/scaledp/ocr',
        summary: 'Classify each detected region 0°/180° and turn the inverted ones.',
        consumes: ['image', 'boxes'],
        produces: 'image',
        alsoProduces: [{ param: 'orientationCol', kind: 'orientations' }],
        peer: 'onnxruntime-web',
        cache: { kind: 'hf-repo', param: 'model', approxBytes: 9_000_000 },
        expands: true,
        defaults: asRecord(LINE_ORIENTATION_DEFAULTS),
        params: [
            ...baseParams({
                input: 'unused',
                output: { help: 'The corrected page image.' },
            }),
            {
                key: 'inputCols',
                kind: 'columns',
                label: 'Input columns',
                arity: 2,
                accepts: ['image', 'boxes'],
                help: 'The page image, then the detector output whose regions to classify.',
            },
            column('orientationCol', 'Orientation column', {
                help: 'Per-region 0_degree / 180_degree labels.',
            }),
            {
                key: 'model',
                kind: 'string',
                label: 'Model',
                help: `Hugging Face repo id. Defaults to ${DEFAULT_ORIENTATION_MODEL}.`,
            },
            {
                key: 'correct',
                kind: 'boolean',
                label: 'Correct',
                help: 'Turn the inverted regions. Off classifies only, leaving the page as-is.',
            },
            {
                key: 'onlyRotated',
                kind: 'boolean',
                label: 'Only rotated',
                help: 'Classify only already-rotated boxes, where the signal is. Off also catches upside-down horizontal text, at a false-positive cost.',
            },
            {
                key: 'padding',
                kind: 'number',
                label: 'Padding',
                min: 0,
                step: 1,
                help: 'Grow each box before cropping, so glyph edges are not clipped.',
            },
            imageType,
        ],
    },
    {
        type: 'PaddleTextRecognizer',
        label: 'PaddleOCR',
        group: 'Recognise',
        subpath: '@stabrise/scaledp/ocr',
        summary: 'Detect and read a page with PP-OCR’s own detector. Ignores any separate detector’s boxes.',
        consumes: ['image'],
        produces: 'document',
        peer: 'ppu-paddle-ocr',
        cache: { kind: 'paddle-preset', param: 'preset' },
        defaults: asRecord(PADDLE_TEXT_RECOGNIZER_DEFAULTS),
        params: [
            ...baseParams({ input: { accepts: ['image'] } }),
            {
                key: 'preset',
                kind: 'enum',
                label: 'Preset',
                options: OCR_PRESETS,
                help: 'Language/script pairing. Pick the one matching your documents.',
            },
            presetCol,
            scoreThreshold('Drop words below this confidence.'),
            {
                key: 'boxLevel',
                kind: 'enum',
                label: 'Box level',
                options: [
                    {
                        value: 'word',
                        label: 'One box per word',
                        title: 'The line is read whole, then its reading is split into words',
                    },
                    {
                        value: 'region',
                        label: 'One box per line',
                        title: 'PP-OCR’s own line boxes, carrying everything read inside them',
                    },
                ],
                help: 'Word matches the other recognizers. Region is PP-OCR’s line-level output, and the only sensible choice for a script that does not separate words with spaces.',
            },
            {
                key: 'wordGapRatio',
                kind: 'number',
                label: 'Word gap ratio',
                min: 0.02,
                max: 1,
                step: 0.01,
                help: 'How wide a blank run must be, relative to line height, to be a space rather than letter spacing. Word box level only.',
            },
            {
                key: 'recBatchSize',
                kind: 'number',
                label: 'Recognition batch size',
                min: 1,
                step: 1,
                advanced: true,
                help: 'Lines per recognition inference. 1 reads each line unpadded. A batch pads shorter lines with white, which PP-OCR models were never trained on — they misread or drop those lines — and it is no faster on WASM.',
            },
            {
                key: 'strategy',
                kind: 'enum',
                label: 'Strategy',
                help: 'How the detected regions are grouped, at region box level. It cannot subdivide them — that is what word box level does, and it makes this inert.',
                options: STRATEGIES,
            },
            keepFormatting,
            lineTolerance,
        ],
    },
    {
        type: 'PaddleRecognizer',
        label: 'PaddleOCR on boxes',
        group: 'Recognise',
        subpath: '@stabrise/scaledp/ocr',
        summary:
            'Read exactly the regions a detector found with a PaddleOCR preset, straightening each one first.',
        consumes: ['image', 'boxes'],
        produces: 'document',
        peer: 'ppu-paddle-ocr',
        cache: { kind: 'paddle-preset', param: 'preset' },
        defaults: asRecord(PADDLE_RECOGNIZER_DEFAULTS),
        params: [
            ...baseParams({ input: 'unused' }),
            {
                key: 'inputCols',
                kind: 'columns',
                label: 'Input columns',
                arity: 2,
                accepts: ['image', 'boxes'],
                help: 'The page image, then the detector output whose regions to read.',
            },
            {
                key: 'preset',
                kind: 'enum',
                label: 'Preset',
                options: OCR_PRESETS,
                help: 'Language/script pairing. Only the recognition half is downloaded here.',
            },
            presetCol,
            {
                key: 'scaleFactor',
                kind: 'number',
                label: 'Scale factor',
                min: 0.1,
                max: 8,
                step: 0.1,
                help: 'Resize the page by this factor before cropping.',
            },
            {
                key: 'padding',
                kind: 'number',
                label: 'Padding',
                min: 0,
                step: 1,
                help: 'Grow each box before cropping. ScaleDP hardcodes 5.',
            },
            endPadding,
            dropNested,
            scoreThreshold('Drop regions below this confidence.'),
            keepFormatting,
            lineTolerance,
            {
                key: 'detectLineOrientation',
                kind: 'boolean',
                label: 'Detect line orientation',
                help: 'Classify each crop 0°/180° and turn the inverted ones. Off by default: PaddleOCR turns tall crops itself, and only the 180° case needs this extra model.',
            },
            {
                key: 'onlyRotated',
                kind: 'boolean',
                label: 'Only rotated',
                help: 'Read only rotated or inverted boxes. On, an ordinary page returns nothing.',
            },
            {
                key: 'oriModel',
                kind: 'string',
                label: 'Orientation model',
                advanced: true,
                help: `Hugging Face repo id. Defaults to ${DEFAULT_ORIENTATION_MODEL}.`,
            },
            {
                key: 'spaceRecovery',
                kind: 'boolean',
                label: 'Space recovery',
                advanced: true,
                help: 'Insert a space wherever the space class scores above 0.001. Not what separates words — ppu already does that from the decode’s geometry. Shreds small or noisy text into “s e n s i t i v e”; only for a collapsed word gap on clean, large text.',
            },
            {
                key: 'recBatchSize',
                kind: 'number',
                label: 'Recognition batch size',
                min: 1,
                step: 1,
                advanced: true,
                help: 'Lines per recognition inference. 1 reads each line unpadded. A batch pads shorter lines with white, which PP-OCR models were never trained on — they misread or drop those lines — and it is no faster on WASM.',
            },
            {
                key: 'boxLevel',
                kind: 'enum',
                label: 'Box level',
                options: [
                    {
                        value: 'word',
                        label: 'One box per word',
                        title: 'The region is read whole, then its reading is split into words',
                    },
                    {
                        value: 'region',
                        label: 'One box per region',
                        title: 'One box per region, carrying everything read inside it',
                    },
                ],
                help: 'The line is read whole either way; word splits the reading on its own spaces, matched to the crop’s ink gaps. Pick “region” for a script that does not separate words with spaces.',
            },
            {
                key: 'wordGapRatio',
                kind: 'number',
                label: 'Word gap ratio',
                min: 0.05,
                max: 2,
                step: 0.05,
                advanced: true,
                help: 'How wide a blank run must be, relative to the crop’s height, to count as a space rather than letter spacing.',
            },
        ],
    },
    {
        type: 'TesseractOcr',
        label: 'Tesseract',
        group: 'Recognise',
        subpath: '@stabrise/scaledp/ocr',
        summary:
            'Read a whole page with Tesseract, detecting layout itself. The one stage here that returns word-level boxes.',
        consumes: ['image'],
        produces: 'document',
        peer: 'tesseract-wasm',
        defaults: asRecord(TESSERACT_OCR_DEFAULTS),
        params: [
            ...baseParams({ input: { accepts: ['image'] } }),
            lang,
            scoreThreshold('Drop words below this confidence.'),
            keepFormatting,
            lineTolerance,
        ],
    },
    {
        type: 'TesseractRecognizer',
        label: 'Tesseract on boxes',
        group: 'Recognise',
        subpath: '@stabrise/scaledp/ocr',
        summary:
            'Read exactly the regions a detector found, cropping and turning each one. Returns a box per region, or per word with “Box level”.',
        consumes: ['image', 'boxes'],
        produces: 'document',
        peer: 'tesseract-wasm',
        cache: { kind: 'hf-repo', param: 'oriModel', approxBytes: 9_000_000 },
        defaults: asRecord(TESSERACT_RECOGNIZER_DEFAULTS),
        params: [
            ...baseParams({ input: 'unused' }),
            {
                key: 'inputCols',
                kind: 'columns',
                label: 'Input columns',
                arity: 2,
                accepts: ['image', 'boxes'],
                help: 'The page image, then the detector output whose regions to read.',
            },
            lang,
            {
                key: 'boxLevel',
                kind: 'enum',
                label: 'Box level',
                options: [
                    {
                        value: 'word',
                        label: 'One box per word',
                        title: 'Tesseract’s own word boxes, mapped back into page coordinates',
                    },
                    {
                        value: 'region',
                        label: 'One box per region',
                        title: 'ScaleDP’s behaviour: each detected region keeps its own box, carrying everything read inside it',
                    },
                ],
                help: 'Word boxes are Tesseract’s own. Pick “region” to get one box per region the detector found instead, which is what Python ScaleDP returns.',
            },
            {
                key: 'scaleFactor',
                kind: 'number',
                label: 'Scale factor',
                min: 0.1,
                max: 8,
                step: 0.1,
                help: 'Resize the page by this factor before cropping.',
            },
            {
                key: 'padding',
                kind: 'number',
                label: 'Padding',
                min: 0,
                step: 1,
                help: 'Grow each box before cropping. ScaleDP hardcodes 5.',
            },
            endPadding,
            dropNested,
            scoreThreshold('Drop words below this confidence.'),
            keepFormatting,
            lineTolerance,
            {
                key: 'detectLineOrientation',
                kind: 'boolean',
                label: 'Detect line orientation',
                help: 'Classify each crop 0°/180° and turn the inverted ones.',
            },
            {
                key: 'onlyRotated',
                kind: 'boolean',
                label: 'Only rotated',
                help: 'Read only rotated or inverted boxes. On, an ordinary page returns nothing.',
            },
            {
                key: 'oriModel',
                kind: 'string',
                label: 'Orientation model',
                advanced: true,
                help: `Hugging Face repo id. Defaults to ${DEFAULT_ORIENTATION_MODEL}.`,
            },
        ],
    },
    {
        type: 'GlinerNer',
        label: 'GLiNER entities',
        group: 'Understand',
        subpath: '@stabrise/scaledp/ner',
        summary: 'Find named entities in a document, scored against labels you write.',
        consumes: ['document'],
        produces: 'ner',
        peer: '@huggingface/transformers',
        cache: { kind: 'ner-id', param: 'model' },
        defaults: asRecord(GLINER_NER_DEFAULTS),
        params: [
            ...baseParams({ input: { accepts: ['document'] } }),
            {
                key: 'model',
                kind: 'enum',
                label: 'Model',
                options: NER_MODEL_OPTIONS,
                help: 'Registry id. Private repos need configure({ auth }).',
            },
            {
                key: 'labels',
                kind: 'stringList',
                label: 'Labels',
                required: true,
                help: 'GLiNER scores a label by its prompt text, so other wording asks a different question.',
            },
            {
                key: 'threshold',
                kind: 'number',
                label: 'Threshold',
                min: 0,
                max: 1,
                step: 0.05,
                help: 'Minimum score an entity must reach.',
            },
            {
                key: 'whiteList',
                kind: 'stringList',
                label: 'Only these groups',
                help: 'Keep only these entity groups; empty keeps everything.',
            },
            {
                key: 'chunkLength',
                kind: 'number',
                label: 'Chunk length',
                min: 1,
                step: 1,
                advanced: true,
                help: 'Tokens per inference window.',
            },
            {
                key: 'chunkStride',
                kind: 'number',
                label: 'Chunk stride',
                min: 1,
                step: 1,
                advanced: true,
                help: 'Window step. Below chunk length, windows overlap.',
            },
            {
                key: 'normaliseCasing',
                kind: 'boolean',
                label: 'Normalise casing',
                help: 'Title-case runs of capitals first. GLiNER1 models are cased; scans are often all caps.',
            },
        ],
    },
    {
        type: 'NerConsistency',
        label: 'Consistent entities',
        group: 'Understand',
        subpath: '@stabrise/scaledp',
        summary: 'Tag every occurrence of an entity found anywhere in the document.',
        consumes: ['ner', 'document'],
        produces: 'ner',
        defaults: asRecord(NER_CONSISTENCY_DEFAULTS),
        params: [
            ...baseParams({ input: 'unused' }),
            {
                key: 'inputCols',
                kind: 'columns',
                label: 'Input columns',
                arity: 2,
                accepts: ['ner', 'document'],
                help: 'The NER output first, then the Document its offsets point into — usually text, or document after PdfToDocument.',
            },
            {
                key: 'scope',
                kind: 'enum',
                label: 'Scope',
                options: CONSISTENCY_SCOPE_OPTIONS,
                help: 'Document pools entities across every page, so a name found on page 1 is tagged on page 7.',
            },
            {
                key: 'minLength',
                kind: 'number',
                label: 'Minimum length',
                min: 1,
                step: 1,
                help: 'Shortest entity string allowed to propagate. Short strings match far too much.',
            },
            {
                key: 'minScore',
                kind: 'number',
                label: 'Minimum score',
                min: 0,
                max: 1,
                step: 0.05,
                help: 'Only entities at or above this score propagate to other occurrences.',
            },
            {
                key: 'resolveConflicts',
                kind: 'boolean',
                label: 'Resolve conflicts',
                help: 'A string tagged two ways takes its best-scoring label everywhere, instead of keeping both.',
            },
            {
                key: 'overrideModelLabels',
                kind: 'boolean',
                label: 'Override model labels',
                help: 'Let a propagated label replace the model’s own where the model tagged that exact span. Off treats the model’s judgement as final, so the pass only ever adds occurrences.',
            },
        ],
    },
    {
        type: 'NerMerger',
        label: 'Merge entities',
        group: 'Understand',
        subpath: '@stabrise/scaledp',
        summary:
            'Merge several NER readings of a page into one, with offsets into the page as it finally stands.',
        consumes: ['ner', 'document'],
        produces: 'ner',
        defaults: asRecord(NER_MERGER_DEFAULTS),
        params: [
            ...baseParams({ input: 'unused' }),
            {
                key: 'inputCols',
                kind: 'columns',
                label: 'NER columns',
                minArity: 1,
                accepts: ['ner'],
                help: 'The NER outputs to merge. A column a skipped stage never wrote counts as no entities.',
            },
            column('documentCol', 'Document column', {
                accepts: ['document'],
                help: 'The Document the merged offsets point into — the merged page. Empty keeps every entity’s offsets as they came.',
            }),
            {
                key: 'dedupe',
                kind: 'enum',
                label: 'Duplicates',
                options: NER_MERGE_DEDUPE_OPTIONS,
                help: 'Keep an entity two inputs both found once, at its higher score, or keep every reading.',
            },
        ],
    },
    {
        type: 'RegexNer',
        label: 'Pattern entities',
        group: 'Understand',
        subpath: '@stabrise/scaledp',
        summary:
            'Find dates, phones, e-mails, URLs, IBANs, card numbers, countries and national IDs, tax numbers and postal codes (PL, DE, ES, US, GB, CA, AU) with OCR-tolerant patterns.',
        consumes: ['document'],
        produces: 'ner',
        defaults: asRecord(REGEX_NER_DEFAULTS),
        params: [
            ...baseParams({ input: { accepts: ['document'] } }),
            {
                key: 'labels',
                kind: 'stringList',
                label: 'Detect',
                options: PATTERN_LABEL_OPTIONS,
                help: 'Which identifiers to look for. PESEL, SSN and ZIP_CODE are still accepted, for the labels they were split into.',
            },
            {
                key: 'countries',
                kind: 'stringList',
                label: 'Countries',
                options: PATTERN_COUNTRY_OPTIONS,
                help: 'Countries whose own identifiers to look for. Empty looks for every country’s. Global labels always run.',
            },
            {
                key: 'threshold',
                kind: 'number',
                label: 'Threshold',
                min: 0,
                max: 1,
                step: 0.05,
                help: 'Minimum score. A failed checksum scores below the default 0.5 without being discarded outright.',
            },
            {
                key: 'ocrTolerant',
                kind: 'boolean',
                label: 'OCR tolerant',
                help: 'Read O as 0, l as 1, S as 5 inside numbers, and allow max edits. Off matches the text as written.',
            },
            {
                key: 'maxEdits',
                kind: 'number',
                label: 'Max edits',
                min: 0,
                max: 3,
                step: 1,
                help: 'Stray or smudged symbols a match may absorb, each costing score. Letters and digits are never absorbed.',
            },
            {
                key: 'validate',
                kind: 'boolean',
                label: 'Validate',
                help: 'Score by checksum and calendar. Off accepts any well-shaped number, for synthetic data.',
            },
            {
                key: 'useLibraries',
                kind: 'boolean',
                label: 'Use libraries',
                advanced: true,
                help: 'Add libphonenumber-js and chrono-node finds when they are installed. Off runs the built-in patterns alone.',
            },
            {
                key: 'defaultCountry',
                kind: 'string',
                label: 'Default country',
                help: 'ISO code such as PL or US, for phone numbers written without +. Needs libphonenumber-js.',
            },
            {
                key: 'dateLocales',
                kind: 'stringList',
                label: 'Date languages',
                options: DATE_LOCALE_OPTIONS,
                advanced: true,
                help: 'chrono-node locales for named-month dates. Numeric and Polish dates are built in.',
            },
            {
                key: 'countryLocales',
                kind: 'stringList',
                label: 'Country languages',
                advanced: true,
                help: 'Languages to recognise country names in, e.g. en, pl, de. ISO codes are found in any language.',
            },
        ],
    },
    {
        type: 'ImageDrawBoxes',
        label: 'Draw boxes',
        group: 'Transform',
        subpath: '@stabrise/scaledp',
        summary: 'Annotate a page with any boxes or entities found so far.',
        consumes: ['image', 'boxes'],
        produces: 'image',
        terminal: true,
        defaults: asRecord(IMAGE_DRAW_BOXES_DEFAULTS),
        params: [
            ...baseParams({ input: 'unused' }),
            {
                key: 'inputCols',
                kind: 'columns',
                label: 'Input columns',
                minArity: 2,
                accepts: ['image', 'boxes'],
                help: 'The image first, then one or more box, document or entity columns.',
            },
            {
                key: 'color',
                kind: 'color',
                label: 'Colour',
                help: 'One colour for every box. Unset colours by group instead.',
            },
            {
                key: 'filled',
                kind: 'boolean',
                label: 'Filled',
                help: 'Fill boxes as well as outlining them.',
            },
            { key: 'lineWidth', kind: 'number', label: 'Line width', min: 0, max: 20, step: 1 },
            { key: 'textSize', kind: 'number', label: 'Text size', min: 4, max: 72, step: 1 },
            {
                key: 'displayDataList',
                kind: 'stringList',
                label: 'Label fields',
                options: LABEL_FIELDS,
                help: 'Rendered above each box, joined by ":". Pick "text" to read the OCR output back off the page.',
            },
            {
                key: 'padding',
                kind: 'number',
                label: 'Padding',
                min: 0,
                step: 1,
                help: 'Grow each box by this many pixels before drawing.',
            },
            {
                key: 'whiteList',
                kind: 'stringList',
                label: 'Only these groups',
                help: 'Draw only these entity groups; empty draws all.',
            },
            {
                key: 'blackList',
                kind: 'stringList',
                label: 'Never these groups',
                help: 'Never draw these entity groups.',
            },
            imageType,
        ],
    },
    {
        type: 'FitBoxesToInk',
        label: 'Fit boxes to ink',
        group: 'Transform',
        subpath: '@stabrise/scaledp',
        summary:
            'Grow boxes that stop short of their text -- a missed capital, a descender -- to the ink they belong to.',
        consumes: ['image', 'boxes'],
        produces: 'boxes',
        defaults: asRecord(FIT_BOXES_TO_INK_DEFAULTS),
        params: [
            ...baseParams({
                input: 'unused',
                output: { help: 'Usually the box column itself, to fit it in place.' },
            }),
            {
                key: 'inputCols',
                kind: 'columns',
                label: 'Input columns',
                arity: 2,
                accepts: ['image', 'boxes'],
                help: 'The image the boxes are in, then the boxes: a detector output or a Document.',
            },
            {
                key: 'maxGrowAlong',
                kind: 'number',
                label: 'Max growth along text',
                min: 0,
                max: 5,
                step: 0.05,
                help: 'Most a box may grow at each end of its line, as a fraction of its height.',
            },
            {
                key: 'maxGrowAcross',
                kind: 'number',
                label: 'Max growth across text',
                min: 0,
                max: 5,
                step: 0.05,
                help: 'Most a box may grow above and below, as a fraction of its height. It stops at the first blank row anyway, so lines never merge.',
            },
            {
                key: 'gapRatio',
                kind: 'number',
                label: 'Letter gap',
                min: 0,
                max: 1,
                step: 0.01,
                help: 'Blank gap along the text still crossed, as a fraction of height -- reaches a capital written apart from its word. A word space is about 0.25.',
            },
        ],
    },
    {
        type: 'ImageCropBoxes',
        label: 'Crop boxes',
        group: 'Transform',
        subpath: '@stabrise/scaledp',
        summary: 'Cut each detected region out of the page, one output row per crop.',
        consumes: ['image', 'boxes'],
        produces: 'image',
        alsoProduces: [{ param: 'boxCol', kind: 'box' }],
        expands: true,
        defaults: asRecord(IMAGE_CROP_BOXES_DEFAULTS),
        params: [
            ...baseParams({ input: 'unused' }),
            {
                key: 'inputCols',
                kind: 'columns',
                label: 'Input columns',
                arity: 2,
                accepts: ['image', 'boxes'],
                help: 'The page image, then the box column to cut from it.',
            },
            column('boxCol', 'Box column', { help: 'Where each crop’s source box is written.' }),
            {
                key: 'padding',
                kind: 'number',
                label: 'Padding',
                min: 0,
                step: 1,
                help: 'Grow each box by this many pixels before cropping.',
            },
            {
                key: 'limit',
                kind: 'number',
                label: 'Limit',
                min: 0,
                step: 1,
                help: 'Maximum crops per page; 0 means all of them.',
            },
            {
                key: 'autoRotate',
                kind: 'boolean',
                label: 'Auto-rotate',
                help: 'Turn portrait crops a quarter turn, so text reads horizontally.',
            },
            {
                key: 'returnEmpty',
                kind: 'boolean',
                label: 'Return empty',
                help: 'Emit the whole page when nothing was detected, instead of failing.',
            },
            imageType,
        ],
    },
])

/** Name → constructor, for building a stage from a `StageDescriptor`. */
export const STAGE_CLASSES = Object.freeze({
    DataToImage,
    DbnetOnnxDetector,
    DocumentDelta,
    FaceDetector,
    FitBoxesToInk,
    GlinerNer,
    ImageCropBoxes,
    ImageDrawBoxes,
    LineOrientationDetector,
    NerConsistency,
    NerMerger,
    PaddleRecognizer,
    PaddleTextDetector,
    PaddleTextRecognizer,
    PdfEmbeddedImages,
    PdfMergeImageText,
    PdfToDocument,
    PdfToImage,
    RegexNer,
    SignatureDetector,
    TesseractOcr,
    TesseractRecognizer,
    TesseractScriptDetector,
    YoloOnnxDetector,
}) as Readonly<Record<string, new (options?: never) => import('../core/pipeline.js').Stage>>
