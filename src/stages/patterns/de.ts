/** Germany: Steuer-ID, ID card, passport, Rentenversicherungsnummer, PLZ. */

import {
    type Candidate,
    type CountryPack,
    cityFollows,
    compact,
    FAILED_BUT_SHAPED,
    hasSeparator,
    labelledBy,
    POSTAL_KEYWORD,
    SEP,
    UNLABELLED,
    UNVERIFIED,
    unverifiable,
} from './shared.js'
import { germanDocumentValid, germanSocialSecurityValid, steuerIdValid } from './validators.js'

const taxIdNamed = labelledBy([
    'Steuer-?ID',
    'Steuer-?IdNr\\.?',
    'IdNr\\.?',
    'Steuer-?Identifikationsnummer',
    '(?:steuerliche )?Identifikationsnummer',
    'TIN',
])
const idCardNamed = labelledBy([
    '(?:Personal)?ausweis(?:nummer|-?Nr\\.?)?',
    'Ausweis-?Nr\\.?',
    'Dokumentennummer',
    'ID card',
])
const passportNamed = labelledBy(['Reisepass(?:nummer)?', 'Pass(?:nummer|-?Nr\\.?)', 'Passport(?: No\\.?)?'])
const socialSecurityNamed = labelledBy([
    '(?:Renten|Sozial)?versicherungsnummer',
    'SV-?Nummer',
    'RV-?Nummer',
    'SVNR',
    'RVNR',
])

/** `PLZ:`, `Postleitzahl` -- the German word, which says the code is German. */
const PLZ_KEYWORD = /(?:plz|postleitzahl)\s*[:.#-]?\s*$/i

/** Nine serial characters without the vowels and lookalikes, then the check digit if printed. */
const DOCUMENT_PATTERN = '[CFGHJKLMNPRTVWXYZ][CFGHJKLMNPRTVWXYZ0-9]{8}\\d?'

/**
 * An ID card and a passport have the same serial, so the text says which:
 * the passport only when named, the ID card whenever the passport is not.
 */
function scoreDocument(c: Candidate, named: boolean): number | null {
    const id = compact(c.text)
    // A word in capitals is not a serial: real ones mix in digits.
    if ((id.match(/\d/g)?.length ?? 0) < 2) return null
    if (!c.validate) return named ? UNVERIFIED : null
    if (id.length === 10) {
        if (germanDocumentValid(id)) return named ? 0.95 : 0.8
        return named ? FAILED_BUT_SHAPED : null
    }
    // Without its check digit, nothing but the name says what it is.
    return named ? 0.85 : null
}

export const DE_PACK: CountryPack = Object.freeze({
    DE_TAX_ID: {
        group: 'ID',
        country: 'DE',
        detectors: [
            {
                // 12 345 678 901, or eleven bare digits.
                pattern: `\\d{2}${SEP}\\d{3}${SEP}\\d{3}${SEP}\\d{3}`,
                fuzzy: true,
                substitute: true,
                score: (c) => {
                    if (c.digits.length !== 11) return null
                    const named = taxIdNamed(c.before)
                    const separated = hasSeparator(c.text)
                    if (unverifiable(c)) return named || separated ? UNVERIFIED : UNLABELLED
                    if (!steuerIdValid(c.digits)) return named ? FAILED_BUT_SHAPED : null
                    return named ? 0.95 : separated ? 0.8 : UNLABELLED
                },
                weak: (c) => !taxIdNamed(c.before) && !hasSeparator(c.text),
                labelled: (c) => taxIdNamed(c.before),
            },
        ],
    },
    DE_ID_CARD: {
        group: 'ID',
        country: 'DE',
        detectors: [
            {
                pattern: DOCUMENT_PATTERN,
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => (passportNamed(c.before) ? null : scoreDocument(c, idCardNamed(c.before))),
                labelled: (c) => idCardNamed(c.before),
            },
        ],
    },
    DE_PASSPORT: {
        group: 'PASSPORT',
        country: 'DE',
        detectors: [
            {
                pattern: DOCUMENT_PATTERN,
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => (passportNamed(c.before) ? scoreDocument(c, true) : null),
                labelled: (c) => passportNamed(c.before),
            },
        ],
    },
    DE_SOCIAL_SECURITY: {
        group: 'SSN',
        country: 'DE',
        detectors: [
            {
                // 12 150385 M 01 4: area, birth date, initial, serial, check digit.
                pattern: '\\d{2} ?\\d{6} ?[A-Z] ?\\d{2} ?\\d',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => {
                    const named = socialSecurityNamed(c.before)
                    if (!c.validate) return UNVERIFIED
                    if (germanSocialSecurityValid(compact(c.text))) return named ? 0.95 : 0.85
                    return named ? FAILED_BUT_SHAPED : null
                },
                labelled: (c) => socialSecurityNamed(c.before),
            },
        ],
    },
    DE_ZIP: {
        group: 'ZIP_CODE',
        country: 'DE',
        detectors: [
            {
                // Five digits, `D-` in front on older letters. Read raw: the
                // lookalike repair would turn that D into a 0.
                pattern: '(?:D ?- ?)?\\d{5}',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => {
                    const digits = c.text.replace(/\D/g, '')
                    if (digits.startsWith('00')) return null
                    if (/^D/.test(c.text) || PLZ_KEYWORD.test(c.before)) return 0.9
                    if (POSTAL_KEYWORD.test(c.before)) return 0.85
                    // Five bare digits are also prices and house numbers.
                    return cityFollows(c.after) ? 0.6 : 0.4
                },
                weak: (c) => !/^D/.test(c.text) && !POSTAL_KEYWORD.test(c.before),
                labelled: (c) => /^D/.test(c.text) || PLZ_KEYWORD.test(c.before),
            },
        ],
    },
})
