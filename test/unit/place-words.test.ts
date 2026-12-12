/**
 * Words placed on their ink by where the model read each character, and the
 * CTC decode that reports those places.
 */
import { describe, expect, it } from 'vitest'
import { placeWords, type Span } from '../../src/ocr/align-words.js'
import { alignDictionaryToClasses, ctcGreedyDecode } from '../../src/ocr/paddle-read.js'

const piece = (x0: number, x1: number): Span => ({ x0, x1, y0: 0, y1: 20 })

/** Positions at the centres of the given x's, for a crop `width` wide. */
const at = (width: number, ...xs: number[]) => xs.map((x) => x / width)

const placed = (text: string, positions: number[], pieces: Span[], width: number) =>
    placeWords(text, positions, pieces, width)?.map(({ text, span }) => [text, span.x0, span.x1])

describe('placeWords', () => {
    it('leaves icons beside the words without a word', () => {
        // Measured on a screenshot of a chat app: "12:39 PM", then copy, thumbs
        // up and thumbs down icons. Paired by width, "PM" sat on the thumbs.
        const pieces = [piece(15, 74), piece(87, 122), piece(158, 197), piece(249, 287), piece(335, 373)]
        const text = '12:39 PM'
        const positions = at(400, 20, 32, 44, 56, 68, 80, 95, 113)
        expect(placed(text, positions, pieces, 400)).toEqual([
            ['12:39', 15, 74],
            ['PM', 87, 122],
        ])
    })

    it('leaves an icon before the words without a word', () => {
        // A robot icon, then "HR Email Evaluator": paired by width, "HR" sat
        // on the icon and every word after it moved one along.
        const pieces = [piece(18, 57), piece(83, 131), piece(145, 235), piece(250, 414)]
        const text = 'HR Email Evaluator'
        // H R _ E m a i l _ E v a l u a t o r
        const xs = [95, 120, 138, 150, 170, 190, 210, 225, 242, 260, 280, 300, 320, 340, 360, 380, 400, 410]
        const positions = at(420, ...xs)
        expect(placed(text, positions, pieces, 420)).toEqual([
            ['HR', 83, 131],
            ['Email', 145, 235],
            ['Evaluator', 250, 414],
        ])
    })

    it('keeps a first letter its character fired past', () => {
        // On a dark button "Email" projects as E | mail, and the "E" fired over
        // "mail": its piece had no character and stood outside the box. The
        // word span (no word gap inside) gives it back to "Email"; the icon,
        // in a span of its own, still gets nothing.
        const pieces = [piece(0, 30), piece(60, 72), piece(76, 120)]
        const spans = [piece(0, 30), piece(60, 120)]
        expect(
            placeWords('Email', at(130, 80, 90, 100, 108, 116), pieces, 130, spans)?.map(({ text, span }) => [
                text,
                span.x0,
                span.x1,
            ])
        ).toEqual([['Email', 60, 120]])
    })

    it('keeps a last letter that fired over the next word with its own word', () => {
        // "email to": the "l" fired over the "t", so "email" took the "t".
        const pieces = [piece(0, 50), piece(60, 66), piece(70, 80)]
        const spans = [piece(0, 50), piece(60, 80)]
        // e m a i l _ t o, with "l" at 62 (the t) and "t" at 74 (the o)
        expect(
            placeWords('email to', at(90, 6, 16, 28, 38, 62, 66, 74, 78), pieces, 90, spans)?.map(
                ({ text, span }) => [text, span.x0, span.x1]
            )
        ).toEqual([
            ['email', 0, 50],
            ['to', 60, 80],
        ])
    })

    it('joins the pieces of a word the ink cut apart', () => {
        // Letter-spaced "CREATED" projects as C | R | EATE | D.
        const pieces = [piece(19, 32), piece(40, 53), piece(61, 135), piece(143, 156)]
        expect(placed('CREATED', at(160, 25, 46, 70, 90, 110, 128, 150), pieces, 160)).toEqual([
            ['CREATED', 19, 156],
        ])
    })

    it('gives two words their own boxes across a narrow gap', () => {
        const pieces = [piece(0, 30), piece(34, 50), piece(54, 70)]
        expect(placed('ab cd', at(80, 8, 22, 32, 40, 62), pieces, 80)).toEqual([
            ['ab', 0, 30],
            ['cd', 34, 70],
        ])
    })

    it('shares one box between words whose characters land on the same ink', () => {
        expect(
            placed('assigned to', at(120, 5, 15, 25, 35, 45, 55, 65, 75, 85, 95, 110), [piece(0, 115)], 120)
        ).toEqual([['assigned to', 0, 115]])
    })

    it('places a character between pieces on the nearest one', () => {
        expect(placed('a.', at(50, 10, 31), [piece(0, 20), piece(33, 36)], 50)).toEqual([['a.', 0, 36]])
    })

    it('says nothing when there is nothing to place by', () => {
        expect(placeWords('ab', null, [piece(0, 10)], 10)).toBeNull()
        expect(placeWords('ab', [0.5], [piece(0, 10)], 10)).toBeNull()
        expect(placeWords('ab', [0.2, 0.4], [], 10)).toBeNull()
        expect(placeWords('  ', [0.2, 0.4], [piece(0, 10)], 10)).toBeNull()
    })
})

describe('ctcGreedyDecode', () => {
    // Classes: 0 blank, 1 'a', 2 'b', 3 space (the dictionary's last entry).
    const dict = ['', 'a', 'b', ' ']
    const steps = (...best: number[]) => {
        const logits: number[] = []
        for (const c of best) for (let k = 0; k < 4; k++) logits.push(k === c ? 0.9 : 0.01)
        return logits
    }

    it('collapses repeats and blanks, and reports where each character fired', () => {
        const decoded = ctcGreedyDecode(steps(1, 1, 0, 2, 0, 0, 1, 0), 8, 4, dict)
        expect(decoded.text).toBe('aba')
        expect(decoded.positions).toEqual([0.5 / 8, 3.5 / 8, 6.5 / 8])
        expect(decoded.confidence).toBeCloseTo(0.9)
    })

    it('keeps a space the model emitted, with its place', () => {
        const decoded = ctcGreedyDecode(steps(1, 0, 3, 0, 2), 5, 4, dict)
        expect(decoded.text).toBe('a b')
        expect(decoded.positions).toEqual([0.5 / 5, 2.5 / 5, 4.5 / 5])
    })

    it('lines the dictionary up with the model classes', () => {
        expect(alignDictionaryToClasses(['a', 'b', ' '], 4)).toEqual(['', 'a', 'b', ' '])
        expect(alignDictionaryToClasses(['', 'a', 'b', ' '], 4)).toEqual(['', 'a', 'b', ' '])
    })
})
