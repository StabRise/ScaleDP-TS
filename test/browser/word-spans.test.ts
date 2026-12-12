/**
 * Cutting a line crop into words at the gaps in its ink, on real pixels.
 */
import { describe, expect, it } from 'vitest'
import { context2d, createCanvas } from '../../src/core/image.js'
import { wordSpans } from '../../src/ocr/paddle-words.js'

/** A white crop with dark blocks at the given [x0, x1, y0, y1]. */
const crop = (width: number, height: number, blocks: [number, number, number, number][]) => {
    const canvas = createCanvas(width, height)
    const ctx = context2d(canvas)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = '#333333'
    for (const [x0, x1, y0, y1] of blocks) ctx.fillRect(x0, y0, x1 - x0, y1 - y0)
    return canvas
}

// Three words on rows 16-28, 10px apart.
const WORDS: [number, number, number, number][] = [
    [10, 50, 16, 28],
    [60, 140, 16, 28],
    [150, 190, 16, 28],
]

describe('wordSpans', () => {
    it('finds the gaps between words', () => {
        const spans = wordSpans(crop(200, 33, WORDS), 0.15)
        expect(spans.map(({ x0, x1 }) => [x0, x1])).toEqual([
            [10, 50],
            [60, 140],
            [150, 190],
        ])
    })

    it('ignores the line above that the crop reaches into', () => {
        // The bottom of the previous line fills rows 0-8 right across the
        // gaps, with a blank band before this line starts.
        const above: [number, number, number, number] = [0, 200, 0, 9]
        const spans = wordSpans(crop(200, 33, [above, ...WORDS]), 0.15)
        expect(spans.map(({ x0, x1, y0, y1 }) => [x0, x1, y0, y1])).toEqual([
            [10, 50, 16, 28],
            [60, 140, 16, 28],
            [150, 190, 16, 28],
        ])
    })
})
