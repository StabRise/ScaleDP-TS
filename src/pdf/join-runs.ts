/**
 * A page's text from its text runs, spaced as the page shows it.
 *
 * pdf.js returns a page as text items, and an item ends wherever the writer
 * started a new one -- at a font change, a kerning pair, or around a hyphen
 * or a dot, as Word does: `59` `-` `900`, `18` `.` `12` `.202` `6` `r.`.
 * Joining every item with a line break turned `59-900` into `59\n-\n900`,
 * which no pattern and no tokenizer reads as one thing. Items are joined
 * instead by where they sit: touching on one line, nothing; a word gap, a
 * space; anything else -- another line, a column further on -- a line break.
 */

import type { TextBox } from './extract-text.js'
import { readingLength } from './split-words.js'

/** A gap narrower than this many line heights is glyphs touching, not a space. */
const TOUCHING = 0.15
/** Wider than this, the next run on the same baseline is another column. */
const SAME_PHRASE = 2
/** How far off the baseline, in line heights, a run may sit and still be on it. */
const BASELINE_TOLERANCE = 0.5

const isSpace = (c: string | undefined) => c !== undefined && /\s/.test(c)

/** What separates `prev` from `next`: '', ' ' or '\n'. */
export function runSeparator(prev: TextBox, next: TextBox): '' | ' ' | '\n' {
    const lineHeight = Math.hypot(prev.heightX, prev.heightY)
    if (!(lineHeight > 0)) return '\n'
    // Both read the same way: a turned run is never the same line.
    if (prev.readDirX * next.readDirX + prev.readDirY * next.readDirY < 0.99) return '\n'
    const dx = next.anchorX - prev.anchorX
    const dy = next.anchorY - prev.anchorY
    const across = Math.abs(dx * prev.readDirY - dy * prev.readDirX)
    if (across > BASELINE_TOLERANCE * lineHeight) return '\n'
    const gap = dx * prev.readDirX + dy * prev.readDirY - readingLength(prev)
    // Behind the previous run, or a column away: not the same phrase.
    if (gap < -BASELINE_TOLERANCE * lineHeight || gap > SAME_PHRASE * lineHeight) return '\n'
    if (gap < TOUCHING * lineHeight) return ''
    // The space is already in one of the runs.
    if (isSpace(prev.text.at(-1)) || isSpace(next.text[0])) return ''
    return ' '
}

const isBlank = (run: TextBox) => run.text.trim() === ''

/**
 * The runs' text, in their order, joined by `runSeparator`.
 *
 * A run that is only whitespace has no glyphs to measure -- pdf.js often gives
 * it no width or direction -- so it is judged by the inked runs either side:
 * between two runs of one line it is the space between them, and otherwise
 * it is dropped with the line break.
 */
export function joinRuns(runs: readonly TextBox[]): string {
    let text = ''
    let last: TextBox | null = null
    let blankSince = false
    for (const run of runs) {
        if (isBlank(run)) {
            blankSince = true
            continue
        }
        if (last) {
            const separator = runSeparator(last, run)
            text += separator === '' && blankSince ? ' ' : separator
        }
        text += run.text
        last = run
        blankSince = false
    }
    return text
}
