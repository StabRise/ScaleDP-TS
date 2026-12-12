/**
 * Pairing recognised words with ink spans by width, not by position.
 */
import { describe, expect, it } from 'vitest'
import { alignSpans, type Span } from '../../src/ocr/align-words.js'

const span = (x0: number, x1: number): Span => ({ x0, x1, y0: 0, y1: 20 })
const words = (line: string) => line.split(' ')
const pairs = (tokens: string[], spans: Span[]) =>
    alignSpans(tokens, spans).map(({ span, text }) => [text, span.x0, span.x1])

describe('alignSpans', () => {
    it('zips equal counts whose widths agree', () => {
        expect(pairs(words('Hello big World'), [span(0, 50), span(60, 90), span(100, 150)])).toEqual([
            ['Hello', 0, 50],
            ['big', 60, 90],
            ['World', 100, 150],
        ])
    })

    it('does not slide words when a missed gap and a stray span cancel out', () => {
        // Measured on a screenshot: "assigned to" inked as one span, and the
        // "assign" cut off at the image edge left a sliver of its own. Fifteen
        // words, fifteen spans -- zipped, every word from "to" on sat one box
        // to the right, and selecting "partner." selected "a".
        const line = words('A subscription is created when a plan is assigned to a partner. You can assign')
        const spans = [
            span(410, 423), // A
            span(430, 550), // subscription
            span(558, 573), // is
            span(580, 653), // created
            span(660, 713), // when
            span(721, 731), // a
            span(739, 779), // plan
            span(786, 801), // is
            span(808, 921), // assigned to
            span(928, 937), // a
            span(946, 1020), // partner.
            span(1028, 1063), // You
            span(1071, 1105), // can
            span(1113, 1175), // assig
            span(1183, 1186), // the edge of the cut-off "n"
        ]
        expect(pairs(line, spans).slice(8)).toEqual([
            ['assigned to', 808, 921],
            ['a', 928, 937],
            ['partner.', 946, 1020],
            ['You', 1028, 1063],
            ['can', 1071, 1105],
            ['assign', 1113, 1186],
        ])
    })

    it('lets a sliver join a gapless span rather than take a word of its own', () => {
        // Measured on a screenshot: the projection found no gaps in "with the
        // precision of manual editing." and a 4px sliver before it. Given a
        // word, the sliver took "with", and the long span began with "the"
        // over the glyphs of "with": selecting "the precisi" gave "precision".
        const line = words('with the precision of manualediting.')
        expect(pairs(line, [span(489, 493), span(497, 748)])).toEqual([
            ['with the precision of manualediting.', 489, 748],
        ])
    })

    it('still gives a real short word its own span', () => {
        expect(pairs(words('a partner'), [span(0, 10), span(18, 80)])).toEqual([
            ['a', 0, 10],
            ['partner', 18, 80],
        ])
    })

    it('merges a word the ink split in two', () => {
        expect(pairs(words('Hello World'), [span(0, 22), span(26, 50), span(60, 110)])).toEqual([
            ['Hello', 0, 50],
            ['World', 60, 110],
        ])
    })

    it('joins words onto a span the ink did not split', () => {
        expect(pairs(words('A B C D'), [span(0, 80)])).toEqual([['A B C D', 0, 80]])
    })

    it('keeps every span and every word in reading order', () => {
        const tokens = words('one two three four five six')
        const spans = [span(0, 30), span(40, 200), span(210, 220)]
        const out = alignSpans(tokens, spans)
        expect(out.map((p) => p.text).join(' ')).toBe(tokens.join(' '))
        expect(out[0]?.span.x0).toBe(0)
        expect(out[out.length - 1]?.span.x1).toBe(220)
    })

    it('returns nothing without spans or words', () => {
        expect(alignSpans([], [span(0, 10)])).toEqual([])
        expect(alignSpans(['a'], [])).toEqual([])
    })
})
