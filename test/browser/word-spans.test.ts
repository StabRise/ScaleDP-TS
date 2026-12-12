/**
 * Cutting a line crop into words at the gaps in its ink, on real pixels.
 */
import { describe, expect, it } from 'vitest'
import { context2d, createCanvas } from '../../src/core/image.js'
import { wordSpans } from '../../src/ocr/paddle-words.js'

/** A white crop with dark blocks at the given [x0, x1, y0, y1]. */
const crop = (
    width: number,
    height: number,
    blocks: [number, number, number, number][],
    paper = '#ffffff',
    ink = '#333333',
    icons: [number, number, number, number][] = [],
    iconInk = ink
) => {
    const canvas = createCanvas(width, height)
    const ctx = context2d(canvas)
    ctx.fillStyle = paper
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = ink
    for (const [x0, x1, y0, y1] of blocks) ctx.fillRect(x0, y0, x1 - x0, y1 - y0)
    ctx.fillStyle = iconInk
    for (const [x0, x1, y0, y1] of icons) ctx.fillRect(x0, y0, x1 - x0, y1 - y0)
    return canvas
}

const xs = (spans: { x0: number; x1: number }[]) => spans.map(({ x0, x1 }) => [x0, x1])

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

    it('finds the gaps in light text on a dark screen', () => {
        // Measured on a screenshot of a dark app: grey "12:39 PM" beside white
        // icons. Ink was "darker than the midpoint", so the dark background
        // counted as ink and no gap was ever blank.
        const spans = wordSpans(crop(200, 33, WORDS, '#1b1b1b', '#8a8a8a'), 0.15)
        expect(xs(spans)).toEqual([
            [10, 50],
            [60, 140],
            [150, 190],
        ])
    })

    it('keeps faint text when brighter icons share the line', () => {
        const words: [number, number, number, number][] = [
            [10, 60, 12, 24],
            [70, 100, 12, 24],
        ]
        const icons: [number, number, number, number][] = [
            [115, 135, 8, 28],
            [160, 180, 8, 28],
        ]
        const spans = wordSpans(crop(200, 36, words, '#1b1b1b', '#7a7a7a', icons, '#f0f0f0'), 0.15)
        expect(xs(spans)).toEqual([
            [10, 60],
            [70, 100],
            [115, 135],
            [160, 180],
        ])
    })

    it('measures a space against the text, not a crop made tall by an icon', () => {
        // 18px text, a 12px space, in a 96px crop: 15% of the crop is 14px,
        // which read the space as letter spacing and joined "12:39 PM".
        const words: [number, number, number, number][] = [
            [10, 30, 39, 57],
            [34, 70, 39, 57],
            [82, 118, 39, 57],
        ]
        const icon: [number, number, number, number][] = [[150, 190, 20, 76]]
        const spans = wordSpans(crop(200, 96, words, '#ffffff', '#333333', icon), 0.15)
        expect(xs(spans)).toEqual([
            [10, 70],
            [82, 118],
            [150, 190],
        ])
    })
})
