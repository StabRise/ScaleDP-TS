/**
 * Reading a line crop with PaddleOCR's recogniser, keeping where each
 * character was read.
 *
 * ppu-paddle-ocr's decoder knows, for every character, where along the line
 * the model emitted it -- and drops it: `RecognitionService.run` returns text,
 * box and confidence only. Without positions, words had to be paired with ink
 * spans by width alone, which cannot tell an icon from a short word: on a
 * screenshot "PM" landed on a thumbs-up icon and "HR" on a robot icon.
 *
 * So the read is done here, on the same ONNX session and dictionary ppu was
 * given, with its preprocessing and greedy CTC decode ported unchanged from
 * ppu-paddle-ocr 6.6.0 (MIT, PT Perkasa Pilar Utama,
 * https://github.com/PT-Perkasa-Pilar-Utama/ppu-paddle-ocr): the text must
 * come out exactly as ppu reads it, and only the positions are new.
 */

import { context2d, createCanvas } from '../core/image.js'
import { loadOrt } from './ort.js'
import type { PaddleRecognitionService } from './paddle-service.js'

/** One line as read: its text, confidence, and where each character sits. */
export interface LineRead {
    text: string
    score: number
    /**
     * Per character of `text` (by code point), the fraction (0..1) of the
     * crop's width where the model emitted it -- near the glyph's centre.
     * Null when the crop was turned before reading, so the fractions run along
     * the other axis.
     */
    positions: number[] | null
}

/** What a read needs from ppu's service: its session and its options. */
interface Reader {
    session: {
        run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensor>>
    }
    dictionary: string[]
    imageHeight: number
    spaceRecovery: boolean
    rotateVerticalCrops: boolean
    mainThreadYieldMs: number
}

interface OrtTensor {
    data: Float32Array
    dims: readonly number[]
    dispose?: () => void
}

/**
 * The session and options inside ppu's `RecognitionService`, or null when its
 * shape is not the one this was ported from. They are not part of ppu's typed
 * API (`session` is protected), so every field is checked: a ppu that moved
 * them sends the caller back to `RecognitionService.run`, which still reads
 * correctly, only without positions.
 */
export function readerOf(service: PaddleRecognitionService): Reader | null {
    const raw = service as unknown as {
        session?: { run?: unknown }
        options?: {
            charactersDictionary?: unknown
            imageHeight?: unknown
            spaceRecovery?: unknown
            rotateVerticalCrops?: unknown
            mainThreadYieldMs?: unknown
        }
    }
    const options = raw.options
    if (typeof raw.session?.run !== 'function' || !options) return null
    if (!Array.isArray(options.charactersDictionary) || options.charactersDictionary.length === 0) return null
    return {
        session: raw.session as Reader['session'],
        dictionary: options.charactersDictionary as string[],
        imageHeight: typeof options.imageHeight === 'number' ? options.imageHeight : 48,
        spaceRecovery: options.spaceRecovery === true,
        rotateVerticalCrops: options.rotateVerticalCrops !== false,
        mainThreadYieldMs: typeof options.mainThreadYieldMs === 'number' ? options.mainThreadYieldMs : 0,
    }
}

/** Read each crop on its own, as ppu's per-box path does with a batch of one. */
export async function readLines(
    reader: Reader,
    crops: readonly OffscreenCanvas[],
    signal?: AbortSignal
): Promise<LineRead[]> {
    const ort = await loadOrt()
    const out: LineRead[] = []
    for (const original of crops) {
        signal?.throwIfAborted()
        // ppu turns a crop standing on end so its text runs across. Positions
        // then run along the crop's height, which the word cutting does not
        // use, so they are dropped rather than misread.
        const turned = reader.rotateVerticalCrops && original.height / original.width >= 1.5
        const crop = turned ? turnLeft(original) : original

        const { tensor, width, height } = preprocess(crop, reader.imageHeight)
        const input = new ort.Tensor('float32', tensor, [1, 3, height, width])
        let output: OrtTensor | undefined
        try {
            if (reader.mainThreadYieldMs > 0) {
                await new Promise((resolve) => setTimeout(resolve, reader.mainThreadYieldMs))
            }
            const results = await reader.session.run({ x: input })
            const name = Object.keys(results)[0]
            output = name ? results[name] : undefined
            if (!output) throw new Error('Recognition returned no output tensor')
            const [, sequenceLength = 0, classes = 0] = output.dims
            const decoded = ctcGreedyDecode(
                output.data,
                sequenceLength,
                classes,
                alignDictionaryToClasses(reader.dictionary, classes),
                reader.spaceRecovery
            )
            // scaledp trims what ppu returns; the positions are trimmed with it.
            const trimmed = trimRead(decoded)
            out.push({
                text: trimmed.text,
                score: decoded.confidence,
                positions: turned ? null : trimmed.positions,
            })
        } finally {
            input.dispose?.()
            output?.dispose?.()
        }
    }
    return out
}

/**
 * Text and positions without leading or trailing spaces, still index-aligned.
 * Positions are null if they do not line up with the text's code points (a
 * dictionary entry of more than one), so nothing is placed by a wrong index.
 */
function trimRead(decoded: DecodedText): { text: string; positions: number[] | null } {
    const chars = [...decoded.text]
    if (chars.length !== decoded.positions.length) return { text: decoded.text.trim(), positions: null }
    let start = 0
    let end = chars.length
    while (start < end && /\s/u.test(chars[start] as string)) start++
    while (end > start && /\s/u.test(chars[end - 1] as string)) end--
    return { text: chars.slice(start, end).join(''), positions: decoded.positions.slice(start, end) }
}

/** ppu's `rotateTallCropIfNeeded`: a quarter turn anticlockwise. */
function turnLeft(crop: OffscreenCanvas): OffscreenCanvas {
    const turned = createCanvas(crop.height, crop.width)
    const ctx = context2d(turned)
    ctx.translate(0, crop.width)
    ctx.rotate(-Math.PI / 2)
    ctx.drawImage(crop, 0, 0)
    return turned
}

// ---------------------------------------------------------------------------
// Ported from ppu-paddle-ocr 6.6.0 (MIT). Kept as close to the original as the
// types allow: any drift here changes what the model reads.
// ---------------------------------------------------------------------------

const MIN_CROP_WIDTH = 8
const BLANK_INDEX = 0
const UNK_TOKEN = '<unk>'

/**
 * `preprocessImage` on ppu's canvas-native engine: resize to the model's height
 * keeping the aspect (ppu-ocv's `CanvasProcessor.resize`, a plain `drawImage`),
 * then the red channel scaled to [-1, 1], copied into all three channels.
 */
export function preprocess(
    crop: OffscreenCanvas,
    targetHeight: number
): { tensor: Float32Array; width: number; height: number } {
    if (crop.width === 0 || crop.height === 0) {
        throw new Error(`Crop dimensions are zero: ${crop.width}x${crop.height}`)
    }
    const width = Math.max(MIN_CROP_WIDTH, Math.round(targetHeight * (crop.width / crop.height)))
    const resized = createCanvas(width, targetHeight)
    const ctx = context2d(resized)
    ctx.drawImage(crop, 0, 0, width, targetHeight)
    const pixels = ctx.getImageData(0, 0, width, targetHeight).data
    const channel = width * targetHeight
    const tensor = new Float32Array(3 * channel)
    const scale = 1 / 127.5
    for (let i = 0, p = 0; i < channel; i++, p += 4) tensor[i] = (pixels[p] ?? 0) * scale - 1
    tensor.copyWithin(channel, 0, channel)
    tensor.copyWithin(channel * 2, 0, channel)
    return { tensor, width, height: targetHeight }
}

export interface DecodedText {
    text: string
    confidence: number
    positions: number[]
}

const GAP_QUANTA_CROSS_CLASS = 1.5
const GAP_QUANTA_SAME_CLASS = 2.5

function charClass(char: string): number {
    if (/\p{L}/u.test(char)) return 0
    if (/\p{N}/u.test(char)) return 1
    return 2
}

/** Spaces where the gap between two characters is much wider than usual. */
export function injectGapSpaces(chars: string[], positions: number[]): void {
    if (chars.length < 4) return
    const deltas: number[] = []
    for (let i = 1; i < positions.length; i++) deltas.push((positions[i] ?? 0) - (positions[i - 1] ?? 0))
    const sorted = [...deltas].sort((a, b) => a - b)
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0
    if (median <= 0) return
    const quantum = sorted.find((d) => d > 0) ?? 0
    if (quantum <= 0) return
    for (let i = chars.length - 1; i >= 1; i--) {
        const prev = positions[i - 1] ?? 0
        const curr = positions[i] ?? 0
        const k =
            charClass(chars[i] ?? '') === charClass(chars[i - 1] ?? '')
                ? GAP_QUANTA_SAME_CLASS
                : GAP_QUANTA_CROSS_CLASS
        if (
            curr - prev > median + k * quantum &&
            chars[i] !== ' ' &&
            chars[i - 1] !== ' ' &&
            chars[i] !== chars[i - 1]
        ) {
            chars.splice(i, 0, ' ')
            positions.splice(i, 0, (prev + curr) / 2)
        }
    }
}

const FULLWIDTH_OFFSET = 0xfee0
const CJK_PATTERN = /[⺀-鿿가-힯豈-﫿]/

/** Collapse doubled spaces; fullwidth forms to ASCII in text with no CJK. */
export function refineDecodedChars(chars: string[], positions: number[]): void {
    for (let i = chars.length - 1; i >= 1; i--) {
        if (chars[i] === ' ' && chars[i - 1] === ' ') {
            chars.splice(i, 1)
            positions.splice(i, 1)
        }
    }
    if (CJK_PATTERN.test(chars.join(''))) return
    for (let i = 0; i < chars.length; i++) {
        const code = chars[i]?.codePointAt(0) ?? 0
        if (code >= 0xff01 && code <= 0xff5e) chars[i] = String.fromCodePoint(code - FULLWIDTH_OFFSET)
        else if (code === 0x3000) chars[i] = ' '
    }
}

/** Greedy CTC decode; `positions[i]` is where character i fired, 0..1. */
export function ctcGreedyDecode(
    logits: ArrayLike<number>,
    sequenceLength: number,
    numClasses: number,
    charDict: readonly string[],
    spaceRecovery = false
): DecodedText {
    const dictLen = charDict.length
    const lastDictIndex = dictLen - 1
    const emitted: string[] = []
    const positions: number[] = []
    let lastCharIndex = -1
    let confidenceSum = 0
    let confidenceCount = 0
    for (let t = 0; t < sequenceLength; t++) {
        const base = t * numClasses
        let maxProb = logits[base] as number
        let maxIndex = 0
        for (let c = 1; c < numClasses; c++) {
            const prob = logits[base + c] as number
            if (prob > maxProb) {
                maxProb = prob
                maxIndex = c
            }
        }
        if (maxIndex === BLANK_INDEX || maxIndex === lastCharIndex) {
            lastCharIndex = maxIndex
            continue
        }
        if (maxIndex >= 0 && maxIndex < dictLen) {
            if (
                spaceRecovery &&
                maxIndex !== lastDictIndex &&
                ((logits[base + lastDictIndex] as number | undefined) ?? 0) > 0.001 &&
                emitted[emitted.length - 1] !== ' '
            ) {
                emitted.push(' ')
                positions.push((t + 0.5) / sequenceLength)
            }
            const char = charDict[maxIndex] ?? ''
            if (maxIndex === lastDictIndex) {
                if (char !== UNK_TOKEN) {
                    emitted.push(' ')
                    confidenceSum += maxProb
                    confidenceCount++
                    positions.push((t + 0.5) / sequenceLength)
                }
            } else {
                emitted.push(char)
                confidenceSum += maxProb
                confidenceCount++
                positions.push((t + 0.5) / sequenceLength)
            }
        }
        lastCharIndex = maxIndex
    }
    injectGapSpaces(emitted, positions)
    refineDecodedChars(emitted, positions)
    return {
        text: emitted.join(''),
        confidence: confidenceCount > 0 ? confidenceSum / confidenceCount : 0,
        positions,
    }
}

function dropTrailingBlanks(entries: readonly string[]): string[] {
    let end = entries.length
    while (end > 0 && entries[end - 1] === '') end--
    return entries.slice(0, end)
}

/** Line the dictionary up with the model's classes (blank first, space last). */
export function alignDictionaryToClasses(dictionary: readonly string[], numClasses: number): string[] {
    if (dictionary.length === numClasses) return [...dictionary]
    const entries = dropTrailingBlanks(dictionary)
    if (entries.length === numClasses) return entries
    const aligned = ['', ...(entries[0] === '' ? entries.slice(1) : entries)]
    if (aligned.length === numClasses - 1) aligned.push('')
    return aligned
}
