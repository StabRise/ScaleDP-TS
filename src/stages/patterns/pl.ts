/** Poland: PESEL, NIP, REGON, ID card, passport, NRB, postal code, e-Doręczenia address. */

import {
    type Candidate,
    CITY_AFTER,
    type CountryPack,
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
import {
    ibanValid,
    nipValid,
    peselValid,
    polishIdCardValid,
    polishPassportValid,
    regonValid,
} from './validators.js'

const nipNamed = labelledBy([
    'NIP',
    'NIP UE',
    'VAT(?: UE)?',
    'nr VAT',
    'numer identyfikacji podatkowej',
    'tax id',
])
const regonNamed = labelledBy(['REGON'])
const idCardNamed = labelledBy([
    'dow[óo]d(?: osobisty)?',
    'dowodu(?: osobistego)?',
    'seria i (?:nr|numer)(?: dowodu)?',
    'nr dowodu',
    'ID card',
])
const passportNamed = labelledBy(['paszport(?:u)?', 'nr paszportu', 'passport(?: no)?'])

/** `ul.`, `al.`, `pl.`, `os.` and their full words, in either case. */
const STREET_PREFIX =
    '(?:[Uu][Ll]|[Aa][Ll]|[Pp][Ll]|[Oo][Ss])\\.[ \\t]?|(?:[Uu]lica|[Aa]leja|[Pp]lac|[Oo]siedle)[ \\t]+'
/** The street name's first word: a capital (`Zielone`), or a day as in `3 Maja`. */
const STREET_FIRST = "(?:\\p{Lu}[\\p{L}'’-]*\\.?|\\d{1,2})"
/** Later words may be lower case: `Zielone wzgórze`, `Jana Pawła II`. */
const STREET_WORD = "[\\p{L}'’-]+\\.?"
/** 12, 12A, 5/7, 10 m. 4, 7 lok. 2. */
const HOUSE_NUMBER =
    '\\d{1,4}[A-Za-z]?(?:[ \\t]?/[ \\t]?\\d{1,4}[A-Za-z]?)?(?:[ \\t]+(?:m|lok)\\.[ \\t]?\\d{1,4})?'
/** `et al.` is a citation, not an avenue. */
const notCitation = (before: string) => !/(?<!\p{L})et\s*$/iu.test(before)

/**
 * A letter-and-digit document number: strong when its check digit holds, and
 * only worth reporting with a failed one when the text names it.
 */
function scoreDocument(c: Candidate, valid: (id: string) => boolean, named: boolean): number | null {
    if (!c.validate) return UNVERIFIED
    if (valid(compact(c.text))) return named ? 0.95 : 0.6
    return named ? FAILED_BUT_SHAPED : null
}

export const PL_PACK: CountryPack = Object.freeze({
    PL_PESEL: {
        group: 'ID',
        country: 'PL',
        detectors: [
            {
                // Eleven digits; OCR may split them once.
                pattern: '(?:\\d ?){10}\\d',
                fuzzy: true,
                substitute: true,
                score: (c) => {
                    if ((c.text.match(/ /g)?.length ?? 0) > 1) return null
                    if (unverifiable(c)) return UNVERIFIED
                    return peselValid(c.digits) ? 0.95 : 0.3
                },
                // Eleven bare digits that fail the checksum and the date are a phone
                // number or a reference far more often than a mistyped PESEL.
                weak: () => true,
            },
        ],
    },
    PL_NIP: {
        group: 'ID',
        country: 'PL',
        detectors: [
            {
                // 123-456-32-18, 123-45-67-819, bare, or with its `PL` prefix.
                pattern: `(?:PL ?)?(?:\\d{3}${SEP}\\d{3}${SEP}\\d{2}${SEP}\\d{2}|\\d{3}${SEP}\\d{2}${SEP}\\d{2}${SEP}\\d{3})`,
                fuzzy: true,
                substitute: true,
                score: (c) => {
                    if (c.digits.length !== 10) return null
                    const named = nipNamed(c.before) || c.text.startsWith('PL')
                    const separated = hasSeparator(c.text.replace(/^PL ?/, ''))
                    if (unverifiable(c)) return named || separated ? UNVERIFIED : UNLABELLED
                    if (!nipValid(c.digits)) return named ? FAILED_BUT_SHAPED : null
                    return named ? 0.95 : separated ? 0.8 : UNLABELLED
                },
                weak: (c) => !nipNamed(c.before) && !c.text.startsWith('PL') && !hasSeparator(c.text),
                labelled: (c) => nipNamed(c.before) || c.text.startsWith('PL'),
            },
        ],
    },
    PL_REGON: {
        group: 'ID',
        country: 'PL',
        detectors: [
            {
                // Nine or fourteen digits; nothing in the shape says REGON, so the
                // text has to.
                pattern: '\\d{14}|\\d{9}|\\d{3}[ -]\\d{3}[ -]\\d{3}',
                fuzzy: false,
                substitute: false,
                score: (c) => {
                    const named = regonNamed(c.before)
                    if (!c.validate) return named ? UNVERIFIED : UNLABELLED
                    if (regonValid(c.digits)) return named ? 0.95 : UNLABELLED
                    return named ? FAILED_BUT_SHAPED : null
                },
                weak: (c) => !regonNamed(c.before),
                labelled: (c) => regonNamed(c.before),
            },
        ],
    },
    PL_ID_CARD: {
        group: 'ID',
        country: 'PL',
        detectors: [
            {
                // ABA 300000: three letters, the check digit, five digits.
                pattern: '[A-Z]{3} ?\\d{6}',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => scoreDocument(c, polishIdCardValid, idCardNamed(c.before)),
                labelled: (c) => idCardNamed(c.before),
            },
        ],
    },
    PL_PASSPORT: {
        group: 'PASSPORT',
        country: 'PL',
        detectors: [
            {
                // EA 1234567: two letters, the check digit, six digits.
                pattern: '[A-Z]{2} ?\\d{7}',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => scoreDocument(c, polishPassportValid, passportNamed(c.before)),
                labelled: (c) => passportNamed(c.before),
            },
        ],
    },
    PL_NRB: {
        group: 'ACCOUNT',
        country: 'PL',
        detectors: [
            {
                // A Polish account number (NRB) is the IBAN without its `PL`: 26
                // digits, written 2-4-4-4-4-4-4.
                pattern: '\\d{2}(?: ?\\d{4}){6}',
                fuzzy: true,
                substitute: false,
                score: (c) => {
                    if (c.digits.length !== 26) return null
                    if (!c.validate) return UNVERIFIED
                    if (ibanValid(`PL${c.digits}`)) return 0.9
                    return hasSeparator(c.text) ? FAILED_BUT_SHAPED : 0.3
                },
                weak: (c) => !hasSeparator(c.text),
            },
        ],
    },
    PL_ZIP: {
        group: 'ZIP_CODE',
        country: 'PL',
        detectors: [
            {
                // 00-950, written before its town.
                pattern: '\\d{2}-\\d{3}',
                fuzzy: false,
                substitute: false,
                score: (c) => (POSTAL_KEYWORD.test(c.before) || CITY_AFTER.test(c.after) ? 0.9 : 0.75),
            },
        ],
    },
    PL_STREET: {
        group: 'ADDRESS',
        country: 'PL',
        detectors: [
            {
                // ul. Zielone wzgórze 1, al. Jana Pawła II 12/4, ul. 3 Maja 5:
                // the prefix, a name of up to five words, and a house number.
                pattern: `(?:${STREET_PREFIX})${STREET_FIRST}(?:[ \\t]+${STREET_WORD}){0,4}[ \\t]+${HOUSE_NUMBER}`,
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => (notCitation(c.before) ? 0.9 : null),
            },
            {
                // Without a number the name has nothing to stop at, so every
                // word of it must be capitalised: ul. Powstańców Śląskich.
                pattern: `(?:${STREET_PREFIX})${STREET_FIRST}(?:[ \\t]+\\p{Lu}[\\p{L}'’-]*\\.?){0,3}`,
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => (notCitation(c.before) ? 0.75 : null),
            },
        ],
    },
    PL_EDORECZENIA: {
        group: 'ID',
        country: 'PL',
        detectors: [
            {
                // Adres do doręczeń elektronicznych: AE:PL-60930-30672-BBIUH-16.
                // The prefix alone is unmistakable; OCR may space it out.
                pattern: 'AE ?: ?PL ?- ?\\d{5} ?- ?\\d{5} ?- ?[A-Z]{5} ?- ?\\d{2}',
                flags: 'i',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => (/\s/.test(c.text) ? 0.85 : 0.95),
            },
        ],
    },
})
