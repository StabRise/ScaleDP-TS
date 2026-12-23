/** Australia: Tax File Number, ABN, ACN, Medicare number, passport, postcode. */

import {
    type Candidate,
    type CountryPack,
    FAILED_BUT_SHAPED,
    hasSeparator,
    labelledBy,
    POSTAL_KEYWORD,
    SEP,
    UNLABELLED,
    UNVERIFIED,
    unverifiable,
} from './shared.js'
import { abnValid, acnValid, medicareValid, tfnValid } from './validators.js'

const tfnNamed = labelledBy(['TFN', 'tax file(?: number| no\\.?)?'])
const abnNamed = labelledBy(['ABN', 'A\\.B\\.N\\.', 'Australian business number'])
const acnNamed = labelledBy(['ACN', 'A\\.C\\.N\\.', 'Australian company number', 'ARBN'])
const medicareNamed = labelledBy(['Medicare(?: card| number| no\\.?)?'])
const passportNamed = labelledBy(['passport(?: no\\.?| number)?'])
/** `NSW 2000`, `Sydney VIC 3000`: the state before its postcode. */
const STATE_BEFORE = /(?<!\p{L})(?:NSW|VIC|QLD|SA|WA|TAS|NT|ACT),?\s+$/u

/**
 * A checked digit run: strong when named, fair when grouped as it is printed,
 * and left to its name when bare.
 */
function scoreDigits(
    c: Candidate,
    length: number | readonly number[],
    valid: (digits: string) => boolean,
    named: boolean,
    groupedScore: number
): number | null {
    const lengths = typeof length === 'number' ? [length] : length
    if (!lengths.includes(c.digits.length)) return null
    const separated = hasSeparator(c.text)
    if (unverifiable(c)) return named || separated ? UNVERIFIED : UNLABELLED
    if (!valid(c.digits)) return named ? FAILED_BUT_SHAPED : null
    return named ? 0.95 : separated ? groupedScore : UNLABELLED
}

export const AU_PACK: CountryPack = Object.freeze({
    AU_TFN: {
        group: 'ID',
        country: 'AU',
        detectors: [
            {
                // 123 456 782, or eight digits on older files. A phone number is
                // written 3-3-3 too, so it takes the word TFN.
                pattern: `\\d{3}${SEP}\\d{3}${SEP}\\d{2,3}`,
                fuzzy: true,
                substitute: true,
                score: (c) => scoreDigits(c, [8, 9], tfnValid, tfnNamed(c.before), UNLABELLED),
                weak: (c) => !tfnNamed(c.before),
                labelled: (c) => tfnNamed(c.before),
            },
        ],
    },
    AU_ABN: {
        group: 'ID',
        country: 'AU',
        detectors: [
            {
                // 51 824 753 556.
                pattern: `\\d{2}${SEP}\\d{3}${SEP}\\d{3}${SEP}\\d{3}`,
                fuzzy: true,
                substitute: true,
                score: (c) => scoreDigits(c, 11, abnValid, abnNamed(c.before), 0.85),
                weak: (c) => !abnNamed(c.before) && !hasSeparator(c.text),
                labelled: (c) => abnNamed(c.before),
            },
        ],
    },
    AU_ACN: {
        group: 'ID',
        country: 'AU',
        detectors: [
            {
                // 004 085 616. A mod 10 check passes one number in ten, so only
                // when the text names it.
                pattern: `\\d{3}${SEP}\\d{3}${SEP}\\d{3}`,
                fuzzy: true,
                substitute: true,
                score: (c) => {
                    const named = acnNamed(c.before)
                    return named ? scoreDigits(c, 9, acnValid, true, UNLABELLED) : null
                },
                labelled: (c) => acnNamed(c.before),
            },
        ],
    },
    AU_MEDICARE: {
        group: 'ID',
        country: 'AU',
        detectors: [
            {
                // 2123 45670 1, and the card position after it.
                pattern: `\\d{4}${SEP}\\d{5}${SEP}\\d(?:${SEP}\\d)?`,
                fuzzy: true,
                substitute: true,
                score: (c) => scoreDigits(c, [10, 11], medicareValid, medicareNamed(c.before), 0.8),
                weak: (c) => !medicareNamed(c.before) && !hasSeparator(c.text),
                labelled: (c) => medicareNamed(c.before),
            },
        ],
    },
    AU_PASSPORT: {
        group: 'PASSPORT',
        country: 'AU',
        detectors: [
            {
                // N1234567 or PA1234567. No public check digit, so only when named.
                pattern: '[A-Z]{1,2} ?\\d{7}',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => (passportNamed(c.before) ? (c.validate ? 0.9 : UNVERIFIED) : null),
                labelled: (c) => passportNamed(c.before),
            },
        ],
    },
    AU_POSTCODE: {
        group: 'ZIP_CODE',
        country: 'AU',
        detectors: [
            {
                // Four digits are anything, so only after a state or the word.
                pattern: '\\d{4}',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => {
                    if (!/^(?:0[89]|[1-9]\d)/.test(c.text)) return null
                    return STATE_BEFORE.test(c.before) || POSTAL_KEYWORD.test(c.before) ? 0.85 : null
                },
                labelled: (c) => STATE_BEFORE.test(c.before) || POSTAL_KEYWORD.test(c.before),
            },
        ],
    },
})
