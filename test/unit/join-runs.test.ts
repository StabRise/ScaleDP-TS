/**
 * Text runs joined by where they sit, so a hyphen or a dot pdf.js returns as
 * its own item stays inside its number.
 */
import { describe, expect, it } from 'vitest'
import type { TextBox } from '../../src/pdf/extract-text.js'
import { joinRuns, runSeparator } from '../../src/pdf/join-runs.js'

/** An upright run of `text` starting at x on the baseline at y, 6 units a character, 12 high. */
function run(text: string, x: number, y = 100, size = 12): TextBox {
    const width = text.length * size * 0.5
    return {
        text,
        score: 0.99,
        x,
        y: y - size,
        width,
        height: size,
        angle: 0,
        readDirX: 1,
        readDirY: 0,
        anchorX: x,
        anchorY: y - size,
        heightX: 0,
        heightY: size,
        fontName: 'f1',
    }
}

/** Runs laid end to end on one line, each `gap` after the last. */
function line(texts: string[], gap: number, y = 100): TextBox[] {
    let x = 0
    return texts.map((t) => {
        const r = run(t, x, y)
        x += r.width + gap
        return r
    })
}

describe('joinRuns', () => {
    it('joins touching runs with nothing', () => {
        expect(joinRuns(line(['59', '-', '900'], 0))).toBe('59-900')
        expect(joinRuns(line(['AE:PL', '-', '60930', '-', '16'], 0.5))).toBe('AE:PL-60930-16')
    })

    it('joins runs a word gap apart with a space, unless one already has it', () => {
        expect(joinRuns(line(['Białogórze,', '18.12.2026r.'], 4))).toBe('Białogórze, 18.12.2026r.')
        expect(joinRuns(line(['Białogórze, ', '18'], 4))).toBe('Białogórze, 18')
    })

    it('reads a blank run between two runs of a line as their space', () => {
        const blank = { ...run(' ', 0), width: 0, readDirX: 0, readDirY: 0, heightY: 0 }
        const [a, b, c] = line(['+48', '514', '492'], 0)
        expect(joinRuns([a as TextBox, blank, b as TextBox, blank, c as TextBox])).toBe('+48 514 492')
        expect(joinRuns([run('one', 0, 100), blank, run('two', 0, 120)])).toBe('one\ntwo')
    })

    it('breaks the line between lines, columns and turned runs', () => {
        expect(joinRuns([run('one', 0, 100), run('two', 0, 120)])).toBe('one\ntwo')
        expect(joinRuns(line(['left', 'right'], 200))).toBe('left\nright')
        const turned = { ...run('up', 30), readDirX: 0, readDirY: -1 }
        expect(runSeparator(run('one', 0), turned)).toBe('\n')
        // A run behind the previous one is a new line, not an overlap.
        expect(runSeparator(run('later', 100), run('earlier', 0))).toBe('\n')
    })
})
