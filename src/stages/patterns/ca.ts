/** Canada: Social Insurance Number, Business Number, passport, postal code. */

import {
    type CountryPack,
    FAILED_BUT_SHAPED,
    labelledBy,
    POSTAL_KEYWORD,
    UNLABELLED,
    UNVERIFIED,
    unverifiable,
} from './shared.js'
import { businessNumberValid, sinValid } from './validators.js'

const sinNamed = labelledBy([
    'SIN',
    'NAS',
    'social insurance(?: number| no\\.?)?',
    "num[ée]ro d['’]assurance sociale",
])
const bnNamed = labelledBy(['BN', 'business number', "num[ée]ro d['’]entreprise", 'NE'])
const passportNamed = labelledBy(['passport(?: no\\.?| number)?', 'passeport'])

export const CA_PACK: CountryPack = Object.freeze({
    CA_SIN: {
        group: 'SSN',
        country: 'CA',
        detectors: [
            {
                // 046 454 286, written 3-3-3, Luhn-checked. Polish mobiles are written
                // 3-3-3 too, and Luhn passes one number in ten, so it takes the word
                // SIN to say which; unnamed, the phone pattern still redacts it.
                pattern: '\\d{3}[ -]?\\d{3}[ -]?\\d{3}',
                fuzzy: true,
                substitute: true,
                score: (c) => {
                    if (c.digits.length !== 9) return null
                    const named = sinNamed(c.before)
                    if (unverifiable(c)) return named ? UNVERIFIED : UNLABELLED
                    if (!sinValid(c.digits)) return named ? FAILED_BUT_SHAPED : null
                    return named ? 0.95 : UNLABELLED
                },
                weak: (c) => !sinNamed(c.before),
                labelled: (c) => sinNamed(c.before),
            },
        ],
    },
    CA_BN: {
        group: 'ID',
        country: 'CA',
        detectors: [
            {
                // 123456782 RT0001: the nine-digit root, then a program account,
                // which says what it is by itself. The root alone needs naming.
                pattern: '\\d{9}(?: ?[A-Z]{2} ?\\d{4})?',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => {
                    const root = c.text.slice(0, 9)
                    const program = c.text.length > 9
                    const named = bnNamed(c.before)
                    if (!c.validate) return program || named ? UNVERIFIED : UNLABELLED
                    if (!businessNumberValid(root)) return named || program ? FAILED_BUT_SHAPED : null
                    return named || program ? 0.95 : UNLABELLED
                },
                weak: (c) => c.text.length === 9 && !bnNamed(c.before),
                labelled: (c) => bnNamed(c.before) || c.text.length > 9,
            },
        ],
    },
    CA_PASSPORT: {
        group: 'PASSPORT',
        country: 'CA',
        detectors: [
            {
                // AB123456. No public check digit, so only when the text names it.
                pattern: '[A-Z]{2} ?\\d{6}',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => (passportNamed(c.before) ? (c.validate ? 0.9 : UNVERIFIED) : null),
                labelled: (c) => passportNamed(c.before),
            },
        ],
    },
    CA_POSTCODE: {
        group: 'ZIP_CODE',
        country: 'CA',
        detectors: [
            {
                // K1A 0B1, read raw: the lookalike repair would turn the B into an 8.
                pattern: '[ABCEGHJ-NPRSTVXY]\\d[ABCEGHJ-NPRSTV-Z] ?\\d[ABCEGHJ-NPRSTV-Z]\\d',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => (POSTAL_KEYWORD.test(c.before) ? 0.9 : 0.75),
            },
        ],
    },
})
