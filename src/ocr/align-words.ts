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

/**
 * Words placed by where the model read their characters.
 *
 * `positions[i]` is where character i of `text` fired, as a fraction of the
 * crop's width (see `readLines`); each character lands in the ink piece under
 * it, or the nearest one. A word takes every piece from its first character's
 * to its last's, so letters the projection cut apart stay one word. Words
 * whose pieces overlap -- a character placed a little off, at a narrow gap --
 * share one box, the safe direction: the box widens, no text is left out.
 *
 * Pieces no character landed in are left without a word: ink the model read
 * nothing in, an icon or a bullet. That is what width-based pairing could not
 * tell apart from a short word.
 *
 * Null when there is nothing to place by (no positions, or they do not line
 * up with the text), so the caller can fall back on `alignSpans`.
 */
export function placeWords(
    text: string,
    positions: readonly number[] | null,
    pieces: readonly Span[],
    cropWidth: number,
    spans: readonly Span[] = pieces
): Paired[] | null {
    const chars = [...text]
    if (!positions || positions.length !== chars.length || pieces.length === 0 || cropWidth <= 0) return null

    const pieceAt = (x: number): number => {
        let nearest = 0
        let distance = Number.POSITIVE_INFINITY
        for (const [i, piece] of pieces.entries()) {
            if (x >= piece.x0 && x < piece.x1) return i
            const d = x < piece.x0 ? piece.x0 - x : x - piece.x1
            if (d < distance) {
                distance = d
                nearest = i
            }
        }
        return nearest
    }

    // Each word with the piece every character landed in.
    const found: { text: string; at: number[] }[] = []
    let current: { chars: string[]; at: number[] } | null = null
    for (const [i, char] of chars.entries()) {
        if (/\s/u.test(char)) {
            if (current) found.push({ text: current.chars.join(''), at: current.at })
            current = null
            continue
        }
        current ??= { chars: [], at: [] }
        current.chars.push(char)
        current.at.push(pieceAt((positions[i] as number) * cropWidth))
    }
    if (current) found.push({ text: current.chars.join(''), at: current.at })
    if (found.length === 0) return null

    // A character fires a little after its glyph, and at a word gap that is
    // enough to land the last letter of "email" on the "t" of "to": "email"
    // took the "t" and "to" kept only the "o". A word's end character that
    // lands in another span than the rest of the word, where the next word's
    // characters are, is a stray and stays with its own word -- and likewise
    // a first character that strays back into the previous word's span. A
    // word whose letters really sit in spans of their own, letter-spaced
    // "C R E A T E D", keeps them all: no other word shares those spans.
    const spanOf = pieces.map((piece) =>
        spans.findIndex((span) => piece.x0 >= span.x0 && piece.x1 <= span.x1)
    )
    const inSpan = (word: { at: number[] }, span: number) => word.at.some((at) => spanOf[at] === span)
    for (const [w, word] of found.entries()) {
        const { at } = word
        if (at.length < 2) continue
        const last = at.length - 1
        const next = found[w + 1]
        const lastSpan = spanOf[at[last] as number] as number
        if (next && lastSpan !== spanOf[at[last - 1] as number] && inSpan(next, lastSpan)) {
            at[last] = at[last - 1] as number
        }
        const previous = found[w - 1]
        const firstSpan = spanOf[at[0] as number] as number
        if (previous && firstSpan !== spanOf[at[1] as number] && inSpan(previous, firstSpan)) {
            at[0] = at[1] as number
        }
    }
    const words = found.map(({ text, at }) => ({ text, first: Math.min(...at), last: Math.max(...at) }))

    // A character fires a little after its glyph's centre, so a word's first
    // letter can land on the next piece and leave its own piece unread: the
    // "E" of "Email" stood outside the box. A piece no character landed in
    // goes to the nearest word in the same span -- the ink between word gaps
    // (`wordSpans`), which no gap inside a word splits. A span no word reached
    // is unread ink: an icon, a bullet.
    const owner = new Array<number>(pieces.length).fill(-1)
    for (const [w, word] of words.entries()) for (let i = word.first; i <= word.last; i++) owner[i] = w
    for (let i = 0; i < pieces.length; i++) {
        if (owner[i] !== -1 || spanOf[i] === -1) continue
        let left = i - 1
        while (left >= 0 && spanOf[left] === spanOf[i] && owner[left] === -1) left--
        let right = i + 1
        while (right < pieces.length && spanOf[right] === spanOf[i] && owner[right] === -1) right++
        const leftOk = left >= 0 && spanOf[left] === spanOf[i]
        const rightOk = right < pieces.length && spanOf[right] === spanOf[i]
        if (!leftOk && !rightOk) continue
        const gapLeft = leftOk ? (pieces[i] as Span).x0 - (pieces[left] as Span).x1 : Number.POSITIVE_INFINITY
        const gapRight = rightOk
            ? (pieces[right] as Span).x0 - (pieces[i] as Span).x1
            : Number.POSITIVE_INFINITY
        const word = words[owner[gapRight < gapLeft ? right : left] as number] as (typeof words)[number]
        word.first = Math.min(word.first, i)
        word.last = Math.max(word.last, i)
    }

    // Words whose pieces overlap share a box.
    const groups: { texts: string[]; first: number; last: number }[] = []
    for (const word of words) {
        const previous = groups[groups.length - 1]
        if (previous && word.first <= previous.last) {
            previous.texts.push(word.text)
            previous.first = Math.min(previous.first, word.first)
            previous.last = Math.max(previous.last, word.last)
        } else {
            groups.push({ texts: [word.text], first: word.first, last: word.last })
        }
    }
    // A later group reaching back past an earlier one's start (characters out
    // of order) folds them together too.
    for (let i = groups.length - 1; i > 0; i--) {
        const group = groups[i] as (typeof groups)[number]
        const before = groups[i - 1] as (typeof groups)[number]
        if (group.first <= before.last) {
            before.texts.push(...group.texts)
            before.first = Math.min(before.first, group.first)
            before.last = Math.max(before.last, group.last)
            groups.splice(i, 1)
        }
    }

    return groups.map(({ texts, first, last }) => {
        const covered = pieces.slice(first, last + 1)
        return {
            span: {
                x0: (covered[0] as Span).x0,
                x1: (covered[covered.length - 1] as Span).x1,
                y0: Math.min(...covered.map((piece) => piece.y0)),
                y1: Math.max(...covered.map((piece) => piece.y1)),
            },
            text: texts.join(' '),
        }
    })
}
