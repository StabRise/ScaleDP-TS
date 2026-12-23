/** United States: SSN, ITIN, EIN, ZIP code. */

import {
    type CountryPack,
    FAILED_BUT_SHAPED,
    GROUP_SEP,
    hasSeparator,
    labelledBy,
    POSTAL_KEYWORD,
    UNLABELLED,
    UNVERIFIED,
    US_STATE_BEFORE,
    unverifiable,
} from './shared.js'
import { einValid, itinValid, ssnValid } from './validators.js'

const itinNamed = labelledBy(['ITIN', 'individual taxpayer identification(?: number)?'])
const einNamed = labelledBy(['EIN', 'FEIN', 'employer identification(?: number)?', 'tax id', 'TIN'])

/** `ZIP`, `ZIP code` -- the American word, which says the code is American. */
const ZIP_KEYWORD = /zip(?: ?code)?\s*[:.#-]?\s*$/i

export const US_PACK: CountryPack = Object.freeze({
    US_SSN: {
        group: 'SSN',
        country: 'US',
        detectors: [
            {
                // Grouped 3-2-4 with both separators, or nine bare digits. One separator
                // alone is a different number: `94105-1234` is a ZIP+4.
                pattern: `\\d{3}${GROUP_SEP}\\d{2}${GROUP_SEP}\\d{4}|\\d{9}`,
                fuzzy: true,
                substitute: true,
                score: (c) => {
                    // A bare nine-digit run is as likely an account number as an SSN.
                    const separated = hasSeparator(c.text)
                    if (unverifiable(c)) return separated ? UNVERIFIED : UNLABELLED
                    if (!ssnValid(c.digits)) return 0.3
                    return separated ? 0.9 : UNLABELLED
                },
                weak: (c) => !hasSeparator(c.text),
            },
        ],
    },
    US_ITIN: {
        group: 'ID',
        country: 'US',
        detectors: [
            {
                // Shaped like an SSN, but in the 9xx area the SSA never issues.
                pattern: `9\\d{2}${GROUP_SEP}\\d{2}${GROUP_SEP}\\d{4}|9\\d{8}`,
                fuzzy: true,
                substitute: true,
                score: (c) => {
                    const named = itinNamed(c.before)
                    const separated = hasSeparator(c.text)
                    if (unverifiable(c)) return named || separated ? UNVERIFIED : UNLABELLED
                    if (!itinValid(c.digits)) return named ? FAILED_BUT_SHAPED : null
                    return named ? 0.95 : separated ? 0.9 : UNLABELLED
                },
                weak: (c) => !itinNamed(c.before) && !hasSeparator(c.text),
                labelled: (c) => itinNamed(c.before),
            },
        ],
    },
    US_EIN: {
        group: 'ID',
        country: 'US',
        detectors: [
            {
                // 12-3456789, or nine bare digits when the text names it.
                pattern: '\\d{2}-\\d{7}|\\d{9}',
                fuzzy: false,
                substitute: false,
                score: (c) => {
                    const named = einNamed(c.before)
                    if (!c.validate) return named ? UNVERIFIED : UNLABELLED
                    if (!einValid(c.digits)) return named ? FAILED_BUT_SHAPED : null
                    return named ? 0.95 : c.text.includes('-') ? 0.6 : UNLABELLED
                },
                weak: (c) => !einNamed(c.before) && !c.text.includes('-'),
                labelled: (c) => einNamed(c.before),
            },
        ],
    },
    US_ZIP: {
        group: 'ZIP_CODE',
        country: 'US',
        detectors: [
            {
                // 12345 and ZIP+4 12345-6789. Five bare digits are also prices and
                // house numbers, so those need their context to count.
                pattern: '\\d{5}(?: ?- ?\\d{4})?',
                fuzzy: false,
                substitute: false,
                score: (c) => {
                    if (c.digits.length === 9) return 0.85
                    if (ZIP_KEYWORD.test(c.before)) return 0.9
                    if (POSTAL_KEYWORD.test(c.before)) return 0.85
                    if (US_STATE_BEFORE.test(c.before)) return 0.85
                    return 0.4
                },
                weak: (c) => c.digits.length === 5 && !c.text.includes('-'),
                labelled: (c) => ZIP_KEYWORD.test(c.before) || US_STATE_BEFORE.test(c.before),
            },
        ],
    },
})
