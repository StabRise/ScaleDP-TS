/**
 * Which rows of a line crop are the line's own, so a neighbouring line that
 * the crop reaches into does not fill this line's word gaps.
 */
import { describe, expect, it } from 'vitest'
import { ownRows } from '../../src/ocr/paddle-words.js'

/** A crop `width` wide whose row y has `inkPerRow[y]` dark pixels at its left. */
const crop = (inkPerRow: number[], width = 200) => {
    const luminance = new Float32Array(width * inkPerRow.length).fill(255)
    inkPerRow.forEach((count, y) => {
        for (let x = 0; x < count; x++) luminance[y * width + x] = 80
    })
    return { luminance, width, height: inkPerRow.length }
}

const rows = (inkPerRow: number[]) => {
    const { luminance, width, height } = crop(inkPerRow)
    return ownRows(luminance, width, height, 160)
}

describe('ownRows', () => {
    it('drops the bottom of the line above that the crop reached into', () => {
        // Measured on a screenshot: rows 0-8 are the line above, 9-15 blank,
        // 16-28 the line itself.
        const measured = [
            88, 61, 88, 66, 70, 107, 3, 4, 9, 0, 0, 0, 0, 0, 0, 1, 10, 8, 80, 93, 56, 71, 53, 52, 75, 61, 2,
            5, 1, 0, 0, 0, 0,
        ]
        expect(rows(measured)).toEqual([15, 29])
    })

    it('keeps the whole crop when the line is the only ink', () => {
        expect(rows([0, 0, 5, 40, 60, 60, 40, 5, 0, 0])).toEqual([0, 10])
    })

    it('keeps the line, not the dot of an i above it', () => {
        expect(rows([0, 0, 3, 0, 40, 60, 60, 40, 0, 0, 0, 0])).toEqual([4, 8])
    })

    it('drops the top of the line below', () => {
        expect(rows([0, 0, 40, 60, 60, 40, 10, 0, 0, 0, 50, 70])).toEqual([2, 7])
    })
})
