/**
 * Reading a line, then cutting the reading into words.
 *
 * The order matters and was learned the hard way. Cutting the crop first and
 * reading each word on its own gives markedly worse text: PP-OCR's recogniser
 * is a CTC model trained on full text lines, and a three-character crop
 * stretched to its fixed input height is nothing like what it saw in training.
 * It also throws away the line's context, which is where the model's accuracy
 * comes from.
 *
 * So the line is read whole -- one inference, at full quality -- and the words
 * are recovered afterwards by pairing the recognised text's own spaces with the
 * ink gaps a vertical projection of the crop finds. That is both better and
 * cheaper: one inference per line instead of one per word.
 *
 * Shared, because `PaddleRecognizer` and `PaddleTextRecognizer` want identical
 * words out of identical pixels, whichever detector found the line.
 */

import type { Point } from '../core/geometry.js'
import {
    type CropGeometry,
    context2d,
    createCanvas,
    cropBox,
    cropGeometry,
    resize,
    rotate180,
} from '../core/image.js'
import type { StageContext } from '../core/pipeline.js'
import { type Box, boxFromBBox, boxFromPolygon, isRotated } from '../schemas/box.js'
import { alignSpans, placeWords, type Span } from './align-words.js'
import type { LineOrientationClassifier } from './line-orientation.js'
import { readerOf, readLines } from './paddle-read.js'
import type { PaddleRecognitionService } from './paddle-service.js'

/**
 * ppu batches within one `run()` call and `run()` cuts from one canvas, so the
 * crops are stacked onto sheets. A sheet past this is refused by the canvas.
 */
const MAX_SHEET_HEIGHT = 8192

export interface ReadRegionsOptions {
    /** Resize the page by this factor before cropping. */
    scaleFactor: number
    /** Grow each box before cropping. */
    padding: number
    /** 'word' splits each region's reading into words; 'region' keeps it whole. */
    boxLevel: 'region' | 'word'
    /** How wide a blank run must be, relative to crop height, to be a space. */
    wordGapRatio: number
    /** Classify each crop 0/180 degrees and turn the inverted ones. */
    orientation?: LineOrientationClassifier | null
    /** Skip boxes that are neither rotated nor came back inverted. */
    onlyRotated?: boolean
}

/**
 * Crop every region off the page, read each whole, and split into words if asked.
 *
 * Returns one box per result, in the page's own coordinates, carrying the text
 * and score. Nothing is filtered here -- the calling stage owns its threshold.
 */
export async function readRegions(
    recognition: PaddleRecognitionService,
    page: ImageBitmap | OffscreenCanvas,
    boxes: readonly Box[],
    options: ReadRegionsOptions,
    ctx: StageContext
): Promise<Box[]> {
    const { scaleFactor, padding, boxLevel, wordGapRatio, orientation, onlyRotated } = options

    // ScaleDP resizes the *page* and scales each box to index into it, which is
    // how a small line is handed to the model at a readable size. The boxes it
    // reports back are the originals, untouched.
    const canvas = scaleFactor === 1 ? page : resize(page, scaleFactor)

    // Kept index-aligned with `crops`: one entry per region actually read.
    const regions: Region[] = []
    const crops: OffscreenCanvas[] = []

    for (const box of boxes) {
        ctx.signal?.throwIfAborted()

        // Straightens rotated boxes rather than taking their envelope, which is
        // what makes a skewed line readable at all -- and what ppu's own
        // cropping, being axis-aligned, cannot do.
        const geometry = cropGeometry(box, { scaleFactor, padding })
        let crop = cropBox(canvas, box, { scaleFactor, padding })

        let inverted = false
        if (orientation) {
            inverted = (await orientation.classify(crop)) === '180_degree'
            if (inverted) crop = rotate180(crop)
        }

        // ScaleDP's onlyRotated: an upright, right-way-up box was already
        // handled by whatever pass produced it.
        if (onlyRotated && !isRotated(box) && !inverted) continue

        regions.push({ box, crop, geometry, inverted, rotated: isRotated(box) })
        crops.push(crop)
    }

    // One inference per region, whatever the box level asked for. The line is
    // the unit the model reads best, so it is the unit it is handed.
    //
    // Read here, on ppu's own session, when its service has the shape this was
    // written against: the same text, plus where each character sits, which
    // places every word on its own ink. Otherwise ppu reads it, without.
    const reader = readerOf(recognition)
    const read = reader
        ? await readLines(reader, crops, ctx.signal)
        : await recognizeCrops(recognition, crops, ctx)

    const out: Box[] = []
    for (const [i, region] of regions.entries()) {
        const result = read[i]
        if (!result?.text) continue

        if (boxLevel === 'region') {
            out.push({ ...region.box, text: result.text, score: result.score })
            continue
        }
        out.push(...splitIntoWords(region, result, wordGapRatio, scaleFactor))
    }
    return out
}

interface Region {
    box: Box
    crop: OffscreenCanvas
    geometry: CropGeometry
    inverted: boolean
    rotated: boolean
}

/**
 * One box per word in a line that has already been read.
 *
 * Two independent readings of the same line have to be reconciled: the words
 * the model reported, and the ink gaps the image actually has. The ink decides
 * *how many* boxes there are, because it was measured rather than inferred; the
 * text decides what is *in* them. Nothing here invents geometry -- every box
 * returned is an ink span the projection actually found.
 *
 * Every word inherits the line's confidence, because that is the only score
 * that was ever computed: the model scored the line, not its parts.
 */
function splitIntoWords(
    region: Region,
    result: ReadResult,
    wordGapRatio: number,
    scaleFactor: number
): Box[] {
    const { crop, geometry, inverted, rotated } = region
    const tokens = result.text.split(/\s+/).filter((token) => token.length > 0)
    if (tokens.length === 0) return []

    // By where the model read each character, when it says; by ink widths
    // otherwise.
    const placed = result.positions
        ? placeWords(
              result.text,
              result.positions,
              wordSpans(crop, wordGapRatio, true),
              crop.width,
              wordSpans(crop, wordGapRatio)
          )
        : null
    const paired = placed ?? alignSpans(tokens, wordSpans(crop, wordGapRatio))

    return paired.map(({ span, text }) => ({
        ...spanBox(span, crop, geometry, inverted, scaleFactor, rotated),
        text,
        score: result.score,
    }))
}

/**
 * The narrowest blank run that is a space, as a share of the text's height
 * (the median height of its ink pieces). About what `gapRatio` comes to on a
 * crop of ordinary height.
 */
const SPACE_PER_TEXT_HEIGHT = 0.55

/**
 * Where the words are in a straightened line crop.
 *
 * A vertical projection of the ink: a pixel is ink when it stands more than
 * a third of the way from the paper (the crop border's tone) to the crop's
 * strongest contrast, and a run of blank columns at least `gapRatio` of the crop's
 * height wide is a space. Anything narrower is letter spacing.
 *
 * The threshold is taken from the crop's own tones rather than a fixed value,
 * so a grey scan, black on white and light text on a dark screen all split at
 * the same place. A crop with no gaps --
 * one word, or a script that does not use spaces -- comes back as a single
 * span, which is exactly the region-level result.
 *
 * With `pieces`, any blank of two columns or more ends a span: the finest cut,
 * for placing characters by position (`placeWords`), where letters cut apart
 * are joined again by the word they were read in.
 */
export function wordSpans(crop: OffscreenCanvas, gapRatio: number, pieces = false): Span[] {
    const { width, height } = crop
    const whole: Span[] = [{ x0: 0, x1: width, y0: 0, y1: height }]
    if (width < 2) return whole

    const { data } = context2d(crop).getImageData(0, 0, width, height)

    // Per-pixel luminance. Padding can push a crop past the edge of the page,
    // and those pixels are transparent: they are neither paper nor ink, and
    // read raw (transparent *black*) every line would "start" with a word made
    // of its own margin.
    const count = width * height
    const luminance = new Float32Array(count)
    const opaque = new Uint8Array(count)
    for (let i = 0, p = 0; p < count; p++, i += 4) {
        luminance[p] =
            0.299 * (data[i] as number) + 0.587 * (data[i + 1] as number) + 0.114 * (data[i + 2] as number)
        opaque[p] = (data[i + 3] as number) >= 128 ? 1 : 0
    }

    // The paper is the tone of the crop's border: the detector's padding puts
    // background there, whichever way round the line is printed. Ink is
    // whatever stands well away from it -- darker on a white page, lighter on
    // a dark screen, either on a coloured band. Taking ink as "darker than the
    // midpoint" read a dark screen's background as ink and light text as
    // paper, so no gap between words was ever blank.
    const border: number[] = []
    const edge = (p: number) => {
        if (opaque[p]) border.push(luminance[p] as number)
    }
    for (let x = 0; x < width; x++) {
        edge(x)
        edge((height - 1) * width + x)
    }
    for (let y = 1; y < height - 1; y++) {
        edge(y * width)
        edge(y * width + width - 1)
    }
    if (border.length === 0) {
        for (let p = 0; p < count; p++) if (opaque[p]) border.push(luminance[p] as number)
    }
    if (border.length === 0) return whole
    border.sort((a, b) => a - b)
    const paper = border[border.length >> 1] as number

    // The strongest contrast, but not one stray pixel's: a bright icon or a
    // speck beside faint grey text would otherwise lift the threshold over it.
    const deviations = new Int32Array(256)
    let opaqueCount = 0
    for (let p = 0; p < count; p++) {
        if (!opaque[p]) continue
        const deviation = Math.min(255, Math.round(Math.abs((luminance[p] as number) - paper)))
        deviations[deviation] = (deviations[deviation] as number) + 1
        opaqueCount++
    }
    let contrast = 0
    let strongest = 0
    for (let seen = 0, d = 0; d < 256; d++) {
        const n = deviations[d] as number
        if (n === 0) continue
        strongest = d
        if (contrast === 0 && seen + n >= opaqueCount * 0.99) contrast = d
        seen += n
    }
    // Text that is under 1% of the crop is still text, not noise.
    if (contrast < 32) contrast = strongest
    // A crop of one flat tone has nothing to cut on.
    if (contrast < 32) return whole

    // Count ink *pixels* per column, not the column's average darkness. A
    // column crossing a glyph is mostly background -- a stem is thin and the
    // text is shorter than the crop -- so its mean sits near the paper and a
    // mean-based test only ever fires on the densest stems, tearing words apart
    // between their own letters.
    // A third of the way, not half: faint grey text beside bright icons on a
    // dark screen sits well under half of the icons' contrast. The floor keeps
    // scan and JPEG noise on the paper.
    const threshold = Math.max(28, contrast / 3)
    const inkAt = new Uint8Array(count)
    for (let p = 0; p < count; p++) {
        inkAt[p] = opaque[p] && Math.abs((luminance[p] as number) - paper) > threshold ? 1 : 0
    }

    // Only the line's own rows. On closely set lines the detector's box, grown
    // and padded, reaches into the line above or below, and that line's ink
    // fills the columns where this one has its word gaps: the whole line came
    // back as one span, plus a sliver of the neighbour's descender.
    const [top, bottom] = ownRows(inkAt, width, height)

    const counts = new Int32Array(width)
    for (let y = top; y < bottom; y++) {
        for (let x = 0, p = y * width; x < width; x++, p++) {
            if (inkAt[p]) counts[x] = (counts[x] as number) + 1
        }
    }

    // One stray pixel is noise; two is a stroke.
    const floor = Math.max(1, Math.round(height * 0.02))
    const inked = (x: number) => (counts[x] as number) > floor

    const cropGap = Math.max(2, Math.round(height * gapRatio))
    const columns: [number, number][] = []
    let start = -1
    let blank = 0
    for (let x = 0; x < width; x++) {
        if (inked(x)) {
            // Close the previous word only once the blank run was wide enough;
            // a narrower one was letter spacing and belongs to the same word.
            if (start >= 0 && blank >= cropGap) {
                columns.push([start, x - blank])
                start = x
            } else if (start < 0) {
                start = x
            }
            blank = 0
        } else if (start >= 0) {
            columns.push([start, x])
            start = -1
            blank = 0
        }
    }
    if (start >= 0) columns.push([start, width])
    if (columns.length === 0) return whole

    // A space is measured against the text, not the crop. The ratio was tuned
    // on crops about as tall as their text plus the detector's margin; an
    // icon button or a highlight band on the line makes the box much taller,
    // and then the space between "12:39" and "PM" counted as letter spacing.
    // The text's height is the median height of the ink pieces: there are
    // many letters and few icons, and it does not change with the crop.
    const minGap = pieces
        ? 2
        : Math.min(cropGap, Math.max(2, Math.round(SPACE_PER_TEXT_HEIGHT * textHeight())))
    function textHeight(): number {
        const heights = columns.map(([x0, x1]) => {
            let y0 = -1
            let y1 = 0
            for (let y = top; y < bottom; y++) {
                for (let x = x0; x < x1; x++) {
                    if (inkAt[y * width + x]) {
                        if (y0 < 0) y0 = y
                        y1 = y + 1
                        break
                    }
                }
            }
            return y0 < 0 ? 0 : y1 - y0
        })
        heights.sort((a, b) => a - b)
        return (heights[heights.length >> 1] as number) || height
    }

    // Merge back the runs that were only separated by letter spacing, then trim
    // each word to the rows it actually inks. Without the trim a word narrower
    // than the line is tall becomes a *tall* rectangle, and since `Box` keeps
    // width as the longer side it would be reported upright-but-rotated-90.
    const merged: [number, number][] = []
    for (const run of columns) {
        const last = merged[merged.length - 1]
        if (last && run[0] - last[1] < minGap) last[1] = run[1]
        else merged.push([...run] as [number, number])
    }

    return merged.map(([x0, x1]) => {
        let y0 = -1
        let y1 = 0
        for (let y = top; y < bottom; y++) {
            let count = 0
            for (let x = x0; x < x1; x++) {
                if (inkAt[y * width + x]) count++
            }
            if (count > 0) {
                if (y0 < 0) y0 = y
                y1 = y + 1
            }
        }
        return y0 < 0 ? { x0, x1, y0: top, y1: bottom } : { x0, x1, y0, y1 }
    })
}

/**
 * The rows of a line crop that belong to the line itself, as [top, bottom).
 *
 * Rows with ink form blocks separated by blank rows: the line, and possibly
 * the edge of a neighbouring line, an accent or the dot of an i. The line is
 * the block with the most ink in the middle half of the crop, because the
 * detector centred the crop on it; a neighbour only reaches in from an edge.
 * A line's own ascenders and descenders join its body without a blank row,
 * so they stay in.
 */
export function ownRows(inkAt: Uint8Array, width: number, height: number): [number, number] {
    const rowInk = new Int32Array(height)
    for (let y = 0, p = 0; y < height; y++) {
        for (let x = 0; x < width; x++, p++) {
            if (inkAt[p]) rowInk[y] = (rowInk[y] as number) + 1
        }
    }

    const blocks: [number, number][] = []
    let start = -1
    for (let y = 0; y <= height; y++) {
        const inked = y < height && (rowInk[y] as number) > 0
        if (inked && start < 0) start = y
        else if (!inked && start >= 0) {
            blocks.push([start, y])
            start = -1
        }
    }
    if (blocks.length <= 1) return [0, height]

    const middleTop = Math.floor(height / 4)
    const middleBottom = Math.ceil((height * 3) / 4)
    let best: [number, number] = [0, height]
    let most = -1
    for (const [from, to] of blocks) {
        let weight = 0
        for (let y = Math.max(from, middleTop); y < Math.min(to, middleBottom); y++) {
            weight += rowInk[y] as number
        }
        if (weight > most) {
            most = weight
            best = [from, to]
        }
    }
    return best
}

/**
 * One word's box, in the page's coordinates.
 *
 * The span is in the crop's own space: straightened, padded, scaled, and turned
 * the right way up if the line was upside down. Undo the turn, then push the
 * four corners back through the crop's own transform, so a word inside a skewed
 * line comes back skewed the same way.
 */
function spanBox(
    span: Span,
    crop: OffscreenCanvas,
    geometry: CropGeometry,
    inverted: boolean,
    scaleFactor: number,
    rotated: boolean
): Box {
    // rotate180 maps (x, y) to (w - x, h - y), so the span's corners swap.
    const [left, right] = inverted ? [crop.width - span.x1, crop.width - span.x0] : [span.x0, span.x1]
    const [top, bottom] = inverted ? [crop.height - span.y1, crop.height - span.y0] : [span.y0, span.y1]

    const toPage = (x: number, y: number): Point => {
        const [px, py] = geometry.map(x, y)
        return [px / scaleFactor, py / scaleFactor]
    }

    // An unrotated line maps by translation alone, so the word is axis-aligned
    // and its bounds say so directly. Going through `boxFromPolygon` would put
    // it through minAreaRect, which keeps width as the *longer* side -- turning
    // any word narrower than it is tall into a 90-degree rotation of itself.
    if (!rotated) {
        const [x0, y0] = toPage(left, top)
        const [x1, y1] = toPage(right, bottom)
        return boxFromBBox([Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)])
    }

    const corners: Point[] = [
        toPage(left, top),
        toPage(right, top),
        toPage(right, bottom),
        toPage(left, bottom),
    ]
    return boxFromPolygon(corners, {})
}

interface ReadResult {
    text: string
    score: number
    /** Where each character of `text` was read, 0..1 across the crop; see `readLines`. */
    positions?: number[] | null
}

/**
 * Read every crop, batching across them.
 *
 * ppu batches `recBatchSize` crops into a single inference, but only within one
 * `run()` call, and `run()` cuts its crops out of the one canvas it is given. So
 * the crops are stacked onto sheet canvases -- each at x 0, one below the last --
 * and handed back as the boxes to read. ppu re-crops exactly those rects, so the
 * unused width beside a narrow crop is never sampled. Calling `run()` once per
 * box would instead pay one inference, and one main-thread yield, per line.
 *
 * Results come back index-aligned to `crops`; a crop ppu rejected or did not
 * return is left `undefined`. `run()` sorts what it returns into reading order,
 * so results are matched on the slot's y offset, never on array position.
 */
async function recognizeCrops(
    recognition: PaddleRecognitionService,
    crops: readonly OffscreenCanvas[],
    ctx: StageContext
): Promise<(ReadResult | undefined)[]> {
    const out: (ReadResult | undefined)[] = new Array(crops.length)

    for (let start = 0; start < crops.length; ) {
        ctx.signal?.throwIfAborted()

        // Take as many crops as fit on one sheet, but always at least one, so a
        // crop taller than the ceiling is still read.
        let end = start
        let height = 0
        let width = 0
        while (end < crops.length) {
            const crop = crops[end] as OffscreenCanvas
            if (end > start && height + crop.height > MAX_SHEET_HEIGHT) break
            height += crop.height
            width = Math.max(width, crop.width)
            end++
        }

        const sheet = createCanvas(width, height)
        const sheetCtx = context2d(sheet)
        const slots: { x: number; y: number; width: number; height: number }[] = []
        const atOffset = new Map<number, number>()
        let offset = 0
        for (let i = start; i < end; i++) {
            const crop = crops[i] as OffscreenCanvas
            sheetCtx.drawImage(crop, 0, offset)
            slots.push({ x: 0, y: offset, width: crop.width, height: crop.height })
            atOffset.set(offset, i)
            offset += crop.height
        }

        const results = await recognition.run(sheet as never, slots, undefined, 'per-box')
        for (const result of results) {
            const index = atOffset.get(result.box.y)
            if (index !== undefined) out[index] = { text: result.text.trim(), score: result.confidence }
        }

        start = end
    }

    return out
}
