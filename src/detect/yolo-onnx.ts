/**
 * YOLO object detection on onnxruntime-web.
 *
 * Mirrors `scaledp/models/detectors/YoloOnnxDetector.py`. Note the
 * preprocessing differs from the text detector: YOLO letterboxes with
 * *centred* padding and no mean/std normalisation, where DBNet pads bottom and
 * right and applies ImageNet statistics. Centred padding means the pad offsets
 * must be subtracted before unscaling.
 */

import { getConfig } from '../core/config.js'
import { DetectionError, upstreamError } from '../core/errors.js'
import {
    context2d,
    createCanvas,
    decodeImage,
    letterbox,
    type Size,
    toImageData,
    toNchwFloat32,
} from '../core/image.js'
import {
    ensureModelFiles,
    LazyLoad,
    type ModelRequirement,
    type ModelSpec,
    type ProgressListener,
} from '../core/model-cache.js'
import { BASE_STAGE_DEFAULTS, type BaseStageParams, resolveParams } from '../core/params.js'
import { type InitContext, type Row, Stage } from '../core/pipeline.js'
import { createSession } from '../ocr/ort.js'
import { type Box, boxFromBBox } from '../schemas/box.js'
import { createDetectorOutput, type DetectorOutput } from '../schemas/detector-output.js'
import type { ScaleDpImage } from '../schemas/image.js'

/** Fallback when the graph declares a symbolic input size. */
export const DEFAULT_YOLO_INPUT = 960

export interface YoloOnnxDetectorParams extends BaseStageParams {
    model: string
    /** Class index -> label. An empty list falls back to `class_<n>`. */
    labels: readonly string[]
    scoreThreshold: number
    /** IoU above which two same-class boxes are considered duplicates. */
    iouThreshold: number
    /** Grow each box by this fraction of its size, to avoid clipping edges. */
    padding: number
    /** Emitted as DetectorOutput.type. */
    outputType: string
    /**
     * Run the model on a grid of overlapping tiles instead of the whole image,
     * and merge what each tile found. Small objects on a big page (signatures
     * on A4) shrink to a few dozen pixels at the model's input size and are
     * merged or missed; a tile is enlarged instead. 1x1 is the whole image.
     * Each tile is one more inference. Not in Python ScaleDP.
     */
    tileRows: number
    tileCols: number
    /** Fraction of a tile shared with its neighbour, so an object on a seam is whole in one tile. */
    tileOverlap: number
}

export const YOLO_DETECTOR_DEFAULTS: YoloOnnxDetectorParams = Object.freeze({
    ...BASE_STAGE_DEFAULTS,
    inputCol: 'image',
    outputCol: 'boxes',
    keepInputData: true,
    model: '',
    labels: [] as readonly string[],
    scoreThreshold: 0.2,
    iouThreshold: 0.5,
    padding: 0,
    outputType: 'yolo',
    tileRows: 1,
    tileCols: 1,
    tileOverlap: 0.2,
})

export interface Detection {
    /** [x0, y0, x1, y1] in source-image coordinates. */
    bbox: [number, number, number, number]
    score: number
    classId: number
    label: string
}

/** Axis-aligned IoU over xyxy boxes. */
export function iou(a: readonly number[], b: readonly number[]): number {
    const x0 = Math.max(a[0] as number, b[0] as number)
    const y0 = Math.max(a[1] as number, b[1] as number)
    const x1 = Math.min(a[2] as number, b[2] as number)
    const y1 = Math.min(a[3] as number, b[3] as number)
    if (x1 <= x0 || y1 <= y0) return 0

    const intersection = (x1 - x0) * (y1 - y0)
    const areaA = ((a[2] as number) - (a[0] as number)) * ((a[3] as number) - (a[1] as number))
    const areaB = ((b[2] as number) - (b[0] as number)) * ((b[3] as number) - (b[1] as number))
    const union = areaA + areaB - intersection
    return union <= 0 ? 0 : intersection / union
}

/** Per-class non-maximum suppression; different classes never suppress each other. */
export function nonMaximumSuppression(detections: readonly Detection[], iouThreshold: number): Detection[] {
    const byScore = [...detections].sort((a, b) => b.score - a.score)
    const kept: Detection[] = []
    for (const detection of byScore) {
        const suppressed = kept.some(
            (other) => other.classId === detection.classId && iou(other.bbox, detection.bbox) > iouThreshold
        )
        if (!suppressed) kept.push(detection)
    }
    return kept
}

/**
 * Overlapping tiles covering a `width` x `height` image, `rows` x `cols` of
 * them, neighbours sharing `overlap` of a tile. The last row and column are
 * flush with the far edges. `[x, y, width, height]`, in pixels.
 */
export function tileGrid(
    width: number,
    height: number,
    rows: number,
    cols: number,
    overlap: number
): [number, number, number, number][] {
    const span = (length: number, n: number) => {
        if (n <= 1) return [[0, length]]
        const size = Math.ceil(length / (n - overlap * (n - 1)))
        const step = size * (1 - overlap)
        return Array.from({ length: n }, (_, i) => {
            const start = Math.min(Math.round(i * step), length - size)
            return [Math.max(0, start), Math.min(size, length)]
        })
    }
    const ys = span(height, rows)
    const xs = span(width, cols)
    return ys.flatMap(([y, h]) => xs.map(([x, w]) => [x, y, w, h] as [number, number, number, number]))
}

/** Share of `inner`'s area that lies inside `outer`. */
export function containment(inner: readonly number[], outer: readonly number[]): number {
    const [ax0, ay0, ax1, ay1] = inner as [number, number, number, number]
    const [bx0, by0, bx1, by1] = outer as [number, number, number, number]
    const w = Math.max(0, Math.min(ax1, bx1) - Math.max(ax0, bx0))
    const h = Math.max(0, Math.min(ay1, by1) - Math.max(ay0, by0))
    const area = (ax1 - ax0) * (ay1 - ay0)
    return area > 0 ? (w * h) / area : 0
}

/**
 * Merge detections from overlapping tiles: non-maximum suppression, then drop
 * a box that lies mostly (`containedThreshold`) inside a higher-scoring box of
 * its class. A tile that cuts an object leaves a sliver of it, which overlaps
 * the whole box too little for IoU to catch but sits almost entirely inside it.
 */
export function mergeTileDetections(
    detections: readonly Detection[],
    iouThreshold: number,
    containedThreshold = 0.6
): Detection[] {
    const kept: Detection[] = []
    for (const detection of nonMaximumSuppression(detections, iouThreshold)) {
        const inside = kept.some(
            (other) =>
                other.classId === detection.classId &&
                containment(detection.bbox, other.bbox) >= containedThreshold
        )
        if (!inside) kept.push(detection)
    }
    return kept
}

/**
 * Decode a YOLO output tensor.
 *
 * Two layouts are handled, because exports differ:
 *  - [1, 4 + numClasses, numAnchors] -- the classic v8/v11 transposed form,
 *    with cx,cy,w,h then per-class scores.
 *  - [1, numDetections, 6] -- an end-to-end NMS export: x0,y0,x1,y1,score,class.
 */
export function decodeYoloOutput(
    data: Float32Array,
    dims: readonly number[],
    scoreThreshold: number
): { bbox: [number, number, number, number]; score: number; classId: number }[] {
    const out: { bbox: [number, number, number, number]; score: number; classId: number }[] = []

    if (dims.length === 3 && dims[2] === 6) {
        const count = dims[1] as number
        for (let i = 0; i < count; i++) {
            const o = i * 6
            const score = data[o + 4] as number
            if (score < scoreThreshold) continue
            out.push({
                bbox: [
                    data[o] as number,
                    data[o + 1] as number,
                    data[o + 2] as number,
                    data[o + 3] as number,
                ],
                score,
                classId: Math.round(data[o + 5] as number),
            })
        }
        return out
    }

    if (dims.length !== 3) {
        throw new DetectionError(`Unsupported YOLO output shape [${dims.join(', ')}]`, 'decodeYoloOutput')
    }

    const channels = dims[1] as number
    const anchors = dims[2] as number
    const classCount = channels - 4

    for (let a = 0; a < anchors; a++) {
        let best = -1
        let bestScore = 0
        for (let c = 0; c < classCount; c++) {
            const score = data[(4 + c) * anchors + a] as number
            if (score > bestScore) {
                bestScore = score
                best = c
            }
        }
        if (best < 0 || bestScore < scoreThreshold) continue

        const cx = data[a] as number
        const cy = data[anchors + a] as number
        const w = data[2 * anchors + a] as number
        const h = data[3 * anchors + a] as number
        out.push({
            bbox: [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2],
            score: bestScore,
            classId: best,
        })
    }
    return out
}

/** The files a YOLO `model` param names: a repo's `model.onnx`, or a URL. */
export function yoloSpec(model: string): ModelSpec {
    return /^https?:\/\//.test(model)
        ? { repo: 'yolo', files: [{ path: model }] }
        : { repo: model, files: [{ path: 'model.onnx' }] }
}

export class YoloOnnxDetector extends Stage<YoloOnnxDetectorParams> {
    // Annotated as string rather than inferred as a literal, so SignatureDetector
    // and FaceDetector can narrow it to their own names.
    readonly name: string = 'YoloOnnxDetector'

    private readonly session = new LazyLoad<import('onnxruntime-web').InferenceSession>(
        () => this.params.model
    )
    private inputSize: Size = { width: DEFAULT_YOLO_INPUT, height: DEFAULT_YOLO_INPUT }

    constructor(options: Partial<YoloOnnxDetectorParams> = {}) {
        super(
            resolveParams(YOLO_DETECTOR_DEFAULTS, options, {
                model: (value) => {
                    if (!value) throw new RangeError('model is required')
                },
                tileRows: (value) => {
                    if (!Number.isInteger(value) || value < 1)
                        throw new RangeError('tileRows must be an integer >= 1')
                },
                tileCols: (value) => {
                    if (!Number.isInteger(value) || value < 1)
                        throw new RangeError('tileCols must be an integer >= 1')
                },
                tileOverlap: (value) => {
                    if (!(value >= 0 && value < 1)) throw new RangeError('tileOverlap must be in [0, 1)')
                },
            })
        )
    }

    override async init(ctx?: InitContext): Promise<void> {
        await this.getSession(ctx?.onProgress)
    }

    override async requiredModels(): Promise<ModelRequirement[]> {
        return [{ label: this.params.model, spec: yoloSpec(this.params.model) }]
    }

    private getSession(onProgress?: ProgressListener): Promise<import('onnxruntime-web').InferenceSession> {
        return this.session.get(async (emit) => {
            const { model } = this.params
            const spec = yoloSpec(model)

            const files = await ensureModelFiles(spec, { onProgress: emit, building: true })
            const bytes = files[spec.files[0]?.path ?? '']
            if (!bytes) throw new DetectionError(`Model ${model} not found`, this.name)

            const session = await createSession(bytes, {
                executionProviders: this.runtime.executionProviders ?? getConfig().executionProviders,
            })
            this.inputSize = readInputSize(session)
            return session
        }, onProgress)
    }

    override async dispose(): Promise<void> {
        await this.session.reset()?.release()
    }

    protected async apply(input: unknown, row: Row): Promise<DetectorOutput> {
        const image = input as ScaleDpImage | undefined
        // Check `exception` first. A failed upstream stage returns a well-formed but
        // empty Image, so testing the bytes first would report "no decoded bytes" and
        // bury the real cause.
        if (image?.exception) {
            throw upstreamError(
                image.exception,
                this.name,
                (message) => new DetectionError(message, this.name)
            )
        }
        if (!image || !(image.data instanceof Uint8Array) || image.data.byteLength === 0) {
            throw new DetectionError('Expected an Image with decoded bytes', this.name)
        }

        const bitmap = await decodeImage(image.data)
        let detections: Detection[]
        try {
            detections = await this.detect(bitmap)
        } finally {
            bitmap.close()
        }

        const bboxes: Box[] = detections.map((d) => boxFromBBox(d.bbox, { text: d.label, score: d.score }))
        return createDetectorOutput({
            path: String(row[this.params.pathCol] ?? 'memory'),
            type: this.params.outputType,
            bboxes,
        })
    }

    /** Run the model over one decoded image, returning source-space detections. */
    async detect(source: ImageBitmap | OffscreenCanvas): Promise<Detection[]> {
        const { tileRows, tileCols, tileOverlap, iouThreshold, padding } = this.params
        if (tileRows <= 1 && tileCols <= 1) {
            return nonMaximumSuppression(this.withPadding(await this.detectRaw(source), source), iouThreshold)
        }

        const found: Detection[] = []
        for (const [x, y, width, height] of tileGrid(
            source.width,
            source.height,
            tileRows,
            tileCols,
            tileOverlap
        )) {
            const tile = createCanvas(width, height)
            context2d(tile).drawImage(source, x, y, width, height, 0, 0, width, height)
            for (const d of await this.detectRaw(tile)) {
                found.push({ ...d, bbox: [d.bbox[0] + x, d.bbox[1] + y, d.bbox[2] + x, d.bbox[3] + y] })
            }
        }
        // Padding after the merge: grown boxes overlap more and would merge
        // what the model kept apart.
        const merged = mergeTileDetections(found, iouThreshold)
        return padding > 0 ? this.withPadding(merged, source) : merged
    }

    /** Grow each box by `padding` of its size, clamped to the image. */
    private withPadding(detections: Detection[], source: { width: number; height: number }): Detection[] {
        const { padding } = this.params
        return detections.map((d) => {
            const [x0, y0, x1, y1] = d.bbox
            const padW = (x1 - x0) * padding
            const padH = (y1 - y0) * padding
            return {
                ...d,
                bbox: [
                    Math.max(0, x0 - padW),
                    Math.max(0, y0 - padH),
                    Math.min(source.width, x1 + padW),
                    Math.min(source.height, y1 + padH),
                ],
            }
        })
    }

    /** One inference over `source`: detections in its own pixels, before NMS and padding. */
    private async detectRaw(source: ImageBitmap | OffscreenCanvas): Promise<Detection[]> {
        const session = await this.getSession()
        const size = this.inputSize

        // Centred padding, no mean/std -- YOLO's convention, unlike DBNet's.
        const fitted = letterbox(source, size, {
            padding: 'center',
            fill: '#ffffff',
        })
        const tensorData = toNchwFloat32(toImageData(fitted.canvas))

        const { Tensor } = await import('onnxruntime-web')
        const inputName = session.inputNames[0]
        const outputName = session.outputNames[0]
        if (!inputName || !outputName) {
            throw new DetectionError('Model exposes no input or output', this.name)
        }

        const outputs = await session.run({
            [inputName]: new Tensor('float32', tensorData, [1, 3, size.height, size.width]),
        })
        const output = outputs[outputName]
        if (!output) throw new DetectionError(`Model produced no "${outputName}" output`, this.name)

        const raw = decodeYoloOutput(output.data as Float32Array, output.dims, this.params.scoreThreshold)

        const padX = Math.trunc((size.width - fitted.resized.width) / 2)
        const padY = Math.trunc((size.height - fitted.resized.height) / 2)
        const { labels } = this.params

        // Undo the centred pad first, then the scale.
        return raw.map(({ bbox, score, classId }) => ({
            bbox: [
                Math.max(0, (bbox[0] - padX) / fitted.scale),
                Math.max(0, (bbox[1] - padY) / fitted.scale),
                Math.min(source.width, (bbox[2] - padX) / fitted.scale),
                Math.min(source.height, (bbox[3] - padY) / fitted.scale),
            ],
            score,
            classId,
            label: labels[classId] ?? `class_${classId}`,
        }))
    }

    protected onError(message: string, row: Row): DetectorOutput {
        return createDetectorOutput({
            path: String(row[this.params.pathCol] ?? 'memory'),
            type: this.params.outputType,
            exception: message,
        })
    }
}

/**
 * Input size from the graph's NCHW shape. Not always square: the signature
 * model takes 960x768 (HxW), and a square tensor fails OrtRun. A symbolic side
 * takes the other side's size, or the default when both are symbolic.
 *
 * ORT reports it as `shape` on a tensor input's metadata. (This once read
 * `dims`, which does not exist, so every model got the 960x960 default and
 * only square 960 models worked.)
 */
export function readInputSize(
    session: Pick<import('onnxruntime-web').InferenceSession, 'inputMetadata'>
): Size {
    const meta = session.inputMetadata?.[0]
    const dims = meta?.isTensor ? meta.shape : undefined
    const side = (value: number | string | undefined) =>
        typeof value === 'number' && value > 0 ? value : undefined
    const height = side(dims?.[2])
    const width = side(dims?.[3])
    return {
        width: width ?? height ?? DEFAULT_YOLO_INPUT,
        height: height ?? width ?? DEFAULT_YOLO_INPUT,
    }
}
