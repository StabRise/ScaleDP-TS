/**
 * Pairing a line's recognised words with the ink spans its crop shows.
 *
 * Kept apart from `paddle-words.ts` because it is pure arithmetic on numbers
 * and strings: no canvas, so it can be tested on its own.
 */

/** A word's extent within a crop, in crop pixels. Half-open on both axes. */
export interface Span {
    x0: number
    x1: number
    /** The word's own ink rows, so its box hugs the glyphs not the line. */
    y0: number
    y1: number
}

export interface Paired {
    span: Span
    text: string
}

/**
 * What it costs to give one span more than one word, or one word more than one
 * span, per extra word or span. In the same unit as a width mismatch (the
 * absolute log of measured over expected width), so 0.7 is "about as bad as a
 * word coming out twice or half as wide as its letters say".
 */
const GROUP_PENALTY = 0.7

/** The most spans that several words may share at once. */
const MAX_SHARED_SPANS = 3

/**
 * Pair the words the model read with the ink spans the image shows.
 *
 * The counts alone do not say which word goes where. A gap the projection
 * missed ("assigned to" inked as one span) and a stray span elsewhere (a
 * glyph cut off at the crop's edge) cancel out: the counts match, yet zipping
 * them by index slides every word between the two onto its neighbour's box.
 * So the pairing is decided by width instead. Every word is expected to take
 * ink in proportion to its letters, and the alignment that strays least from
 * that wins.
 *
 * Each group is one of:
 * - one word to one span, the ordinary case;
 * - several words to one span, where the model read a space the ink does not
 *   show (or the gap was too narrow to see). The words are *joined* onto the
 *   span rather than the span cut to match, because a cut by character count
 *   would be the count drawn as a rectangle, not geometry;
 * - one word to several spans, where the ink gapped where the model read no
 *   space: a wide letter gap, a dropped space, or a sliver at the edge;
 * - several words to a few spans, where a sliver sits beside a span the
 *   projection found no gaps in. Without this the sliver had to take a word
 *   of its own, and every word after it moved one place along the line.
 *
 * Every span is kept, so no measured ink is dropped, and the words stay in
 * reading order.
 */
export function alignSpans(tokens: readonly string[], spans: readonly Span[]): Paired[] {
    const T = tokens.length
    const S = spans.length
    if (S === 0 || T === 0) return []

    const widths = spans.map((span) => Math.max(1, span.x1 - span.x0))
    const ink = widths.reduce((total, width) => total + width, 0)
    const letters = tokens.reduce((total, token) => total + token.length, 0) || 1
    const perLetter = ink / letters

    const inkBefore = [0]
    for (const width of widths) inkBefore.push((inkBefore[inkBefore.length - 1] as number) + width)
    const lettersBefore = [0]
    for (const token of tokens) {
        lettersBefore.push((lettersBefore[lettersBefore.length - 1] as number) + token.length)
    }

    const misfit = (measured: number, chars: number) =>
        Math.abs(Math.log(measured / Math.max(perLetter, chars * perLetter)))

    // best[t][s]: cheapest pairing of the first t words with the first s spans.
    const best: number[][] = Array.from({ length: T + 1 }, () =>
        new Array<number>(S + 1).fill(Number.POSITIVE_INFINITY)
    )
    const from: [number, number][][] = Array.from({ length: T + 1 }, () =>
        new Array<[number, number]>(S + 1).fill([0, 0])
    )
    ;(best[0] as number[])[0] = 0

    for (let t = 1; t <= T; t++) {
        for (let s = 1; s <= S; s++) {
            let cheapest = Number.POSITIVE_INFINITY
            let step: [number, number] = [0, 0]

            // Words t-a .. t-1 across spans s-b .. s-1 (their gaps left out).
            for (let b = 1; b <= s; b++) {
                const measured = (inkBefore[s] as number) - (inkBefore[s - b] as number)
                // Several words share several spans only when the spans are
                // few: a sliver beside a span the words really sit on.
                const maxWords = b > MAX_SHARED_SPANS ? 1 : t
                for (let a = 1; a <= maxWords; a++) {
                    const before = (best[t - a] as number[])[s - b] as number
                    if (before === Number.POSITIVE_INFINITY) continue
                    // A space the ink did not show counts as half a letter.
                    const chars =
                        (lettersBefore[t] as number) - (lettersBefore[t - a] as number) + 0.5 * (a - 1)
                    const cost = before + misfit(measured, chars) + GROUP_PENALTY * (a - 1 + (b - 1))
                    if (cost < cheapest) {
                        cheapest = cost
                        step = [a, b]
                    }
                }
            }

            ;(best[t] as number[])[s] = cheapest
            ;(from[t] as [number, number][])[s] = step
        }
    }

    const paired: Paired[] = []
    let t = T
    let s = S
    while (t > 0 && s > 0) {
        const [a, b] = (from[t] as [number, number][])[s] as [number, number]
        const group = spans.slice(s - b, s)
        const first = group[0] as Span
        const last = group[group.length - 1] as Span
        paired.push({
            span:
                b === 1
                    ? { ...first }
                    : {
                          x0: first.x0,
                          x1: last.x1,
                          y0: Math.min(...group.map((span) => span.y0)),
                          y1: Math.max(...group.map((span) => span.y1)),
                      },
            text: tokens.slice(t - a, t).join(' '),
        })
        t -= a
        s -= b
    }
    return paired.reverse()
}
