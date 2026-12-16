import { describe, expect, it } from 'vitest'
import {
    containment,
    type Detection,
    decodeYoloOutput,
    iou,
    mergeTileDetections,
    nonMaximumSuppression,
    readInputSize,
    tileGrid,
    YoloOnnxDetector,
} from '../../src/detect/yolo-onnx.js'

describe('iou', () => {
    it('is 1 for identical boxes and 0 when disjoint', () => {
        expect(iou([0, 0, 10, 10], [0, 0, 10, 10])).toBeCloseTo(1, 9)
        expect(iou([0, 0, 10, 10], [20, 20, 30, 30])).toBe(0)
    })

    it('is 0 for boxes that merely touch', () => {
        expect(iou([0, 0, 10, 10], [10, 0, 20, 10])).toBe(0)
    })

    it('computes partial overlap', () => {
        expect(iou([0, 0, 10, 10], [5, 0, 15, 10])).toBeCloseTo(50 / 150, 9)
    })
})

describe('nonMaximumSuppression', () => {
    const det = (bbox: [number, number, number, number], score: number, classId = 0): Detection => ({
        bbox,
        score,
        classId,
        label: `class_${classId}`,
    })

    it('keeps the highest-scoring of two overlapping boxes', () => {
        const kept = nonMaximumSuppression([det([0, 0, 10, 10], 0.6), det([1, 1, 11, 11], 0.9)], 0.5)
        expect(kept).toHaveLength(1)
        expect(kept[0]?.score).toBeCloseTo(0.9, 9)
    })

    it('never lets one class suppress another', () => {
        const kept = nonMaximumSuppression([det([0, 0, 10, 10], 0.9, 0), det([0, 0, 10, 10], 0.8, 1)], 0.5)
        expect(kept).toHaveLength(2)
    })

    it('keeps boxes that overlap below the threshold', () => {
        expect(nonMaximumSuppression([det([0, 0, 10, 10], 0.9), det([8, 0, 18, 10], 0.8)], 0.5)).toHaveLength(
            2
        )
    })
})

describe('decodeYoloOutput', () => {
    it('decodes the transposed [1, 4 + classes, anchors] layout', () => {
        // 2 anchors, 2 classes. Channel-major: cx, cy, w, h, score0, score1.
        const anchors = 2
        const data = new Float32Array([
            50,
            200, // cx
            60,
            210, // cy
            20,
            40, // w
            10,
            20, // h
            0.9,
            0.1, // class 0 scores
            0.05,
            0.8, // class 1 scores
        ])
        const out = decodeYoloOutput(data, [1, 6, anchors], 0.5)
        expect(out).toHaveLength(2)
        expect(out[0]).toMatchObject({ classId: 0, bbox: [40, 55, 60, 65] })
        expect(out[1]).toMatchObject({ classId: 1 })
        expect(out[1]?.score).toBeCloseTo(0.8, 6)
    })

    it('decodes the end-to-end NMS [1, n, 6] layout', () => {
        const data = new Float32Array([10, 20, 30, 40, 0.85, 3])
        const out = decodeYoloOutput(data, [1, 1, 6], 0.5)
        expect(out[0]).toMatchObject({ bbox: [10, 20, 30, 40], classId: 3 })
        expect(out[0]?.score).toBeCloseTo(0.85, 6)
    })

    it('drops detections below the threshold', () => {
        const data = new Float32Array([10, 20, 30, 40, 0.2, 0])
        expect(decodeYoloOutput(data, [1, 1, 6], 0.5)).toHaveLength(0)
    })

    it('rejects an unrecognised output rank rather than reading garbage', () => {
        expect(() => decodeYoloOutput(new Float32Array(4), [1, 4], 0.5)).toThrow(
            /Unsupported YOLO output shape/
        )
    })
})

describe('readInputSize', () => {
    const session = (shape: (number | string)[]) =>
        ({ inputMetadata: [{ name: 'images', isTensor: true, type: 'float32', shape }] }) as never

    it('reads a square model (face_detection, 960x960)', () => {
        expect(readInputSize(session([1, 3, 960, 960]))).toEqual({ width: 960, height: 960 })
    })

    it('keeps height and width apart (signature_detection, 960x768 HxW)', () => {
        expect(readInputSize(session([1, 3, 960, 768]))).toEqual({ width: 768, height: 960 })
    })

    it('fills a symbolic side from the other, both from the default', () => {
        expect(readInputSize(session([1, 3, 'height', 640]))).toEqual({ width: 640, height: 640 })
        expect(readInputSize(session([1, 3, 'height', 'width']))).toEqual({ width: 960, height: 960 })
        expect(readInputSize({} as never)).toEqual({ width: 960, height: 960 })
    })
})

describe('tileGrid', () => {
    it('is the whole image for 1x1', () => {
        expect(tileGrid(1191, 1684, 1, 1, 0.2)).toEqual([[0, 0, 1191, 1684]])
    })

    it('covers the image edge to edge, neighbours overlapping', () => {
        const tiles = tileGrid(1191, 1684, 4, 2, 0.2)
        expect(tiles).toHaveLength(8)
        for (const [x, y, w, h] of tiles) {
            expect(x).toBeGreaterThanOrEqual(0)
            expect(y).toBeGreaterThanOrEqual(0)
            expect(x + w).toBeLessThanOrEqual(1191)
            expect(y + h).toBeLessThanOrEqual(1684)
        }
        // Last row and column flush with the far edges.
        expect(Math.max(...tiles.map(([x, , w]) => x + w))).toBe(1191)
        expect(Math.max(...tiles.map(([, y, , h]) => y + h))).toBe(1684)
        // Rows overlap: each starts before the previous one ends.
        const rows = [...new Set(tiles.map(([, y, , h]) => `${y},${h}`))].map((r) => r.split(',').map(Number))
        for (let i = 1; i < rows.length; i++) {
            const [prevY, prevH] = rows[i - 1] as [number, number]
            expect((rows[i] as [number, number])[0]).toBeLessThan(prevY + prevH)
        }
    })
})

describe('mergeTileDetections', () => {
    const det = (bbox: [number, number, number, number], score: number, classId = 0): Detection => ({
        bbox,
        score,
        classId,
        label: 'signature',
    })

    it('drops a sliver a tile edge cut off a box found whole elsewhere', () => {
        const whole = det([622, 904, 830, 975], 0.72)
        const sliver = det([625, 901, 660, 975], 0.3)
        expect(containment(sliver.bbox, whole.bbox)).toBeGreaterThan(0.9)
        expect(iou(sliver.bbox, whole.bbox)).toBeLessThan(0.5)
        expect(mergeTileDetections([sliver, whole], 0.5)).toEqual([whole])
    })

    it('keeps neighbouring objects and the higher score of a duplicate', () => {
        const a = det([0, 0, 100, 50], 0.6)
        const aAgain = det([2, 1, 101, 52], 0.8)
        const b = det([0, 60, 100, 110], 0.5)
        const merged = mergeTileDetections([a, aAgain, b], 0.5)
        expect(merged).toEqual([aAgain, b])
    })

    it('never lets one class absorb another', () => {
        const big = det([0, 0, 100, 100], 0.9, 0)
        const inside = det([10, 10, 20, 20], 0.5, 1)
        expect(mergeTileDetections([big, inside], 0.5)).toHaveLength(2)
    })
})

describe('YoloOnnxDetector tiling params', () => {
    it('defaults to the whole image', () => {
        const stage = new YoloOnnxDetector({ model: 'x' })
        expect(stage.params).toMatchObject({ tileRows: 1, tileCols: 1, tileOverlap: 0.2 })
    })

    it('rejects a bad grid', () => {
        expect(() => new YoloOnnxDetector({ model: 'x', tileRows: 0 })).toThrow(RangeError)
        expect(() => new YoloOnnxDetector({ model: 'x', tileCols: 1.5 })).toThrow(RangeError)
        expect(() => new YoloOnnxDetector({ model: 'x', tileOverlap: 1 })).toThrow(RangeError)
    })
})
