/** United Kingdom: National Insurance number, NHS number, postcode. */

import {
    type CountryPack,
    compact,
    FAILED_BUT_SHAPED,
    labelledBy,
    POSTAL_KEYWORD,
    SEP,
    UNLABELLED,
    UNVERIFIED,
    unverifiable,
} from './shared.js'
import { nhsValid, ninoValid } from './validators.js'

const ninoNamed = labelledBy(['NINO', 'NI (?:number|no\\.?)', 'national insurance(?: number| no\\.?)?'])
const nhsNamed = labelledBy(['NHS(?: number| no\\.?)?'])

export const GB_PACK: CountryPack = Object.freeze({
    GB_NINO: {
        group: 'SSN',
        country: 'GB',
        detectors: [
            {
                // QQ 12 34 56 C: an allocated prefix, six digits, A-D.
                pattern: '[A-Z]{2} ?\\d{2} ?\\d{2} ?\\d{2} ?[A-D]',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => {
                    const named = ninoNamed(c.before)
                    if (!c.validate) return UNVERIFIED
                    if (ninoValid(compact(c.text))) return named ? 0.95 : 0.9
                    return named ? FAILED_BUT_SHAPED : null
                },
                labelled: (c) => ninoNamed(c.before),
            },
        ],
    },
    GB_NHS: {
        group: 'ID',
        country: 'GB',
        detectors: [
            {
                // 943 476 5919 -- the shape of a US phone number, so only when named.
                pattern: `\\d{3}${SEP}\\d{3}${SEP}\\d{4}`,
                fuzzy: true,
                substitute: true,
                score: (c) => {
                    if (c.digits.length !== 10) return null
                    const named = nhsNamed(c.before)
                    if (unverifiable(c)) return named ? UNVERIFIED : UNLABELLED
                    if (nhsValid(c.digits)) return named ? 0.95 : UNLABELLED
                    return named ? FAILED_BUT_SHAPED : null
                },
                weak: (c) => !nhsNamed(c.before),
                labelled: (c) => nhsNamed(c.before),
            },
        ],
    },
    GB_POSTCODE: {
        group: 'ZIP_CODE',
        country: 'GB',
        detectors: [
            {
                // SW1A 1AA. Its letters are part of the code, so it is read from
                // the raw text.
                pattern: '[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[ABD-HJLNP-UW-Z]{2}',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => (POSTAL_KEYWORD.test(c.before) ? 0.9 : 0.75),
            },
        ],
    },
})
