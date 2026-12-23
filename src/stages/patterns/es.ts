/** Spain: DNI, NIE, CIF, Seguridad Social number, passport, código postal. */

import {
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
import { cifValid, dniValid, nieValid, nssValid } from './validators.js'

const dniNamed = labelledBy(['DNI', 'D\\.N\\.I\\.', 'NIF', 'N\\.I\\.F\\.', 'documento nacional de identidad'])
const nieNamed = labelledBy(['NIE', 'N\\.I\\.E\\.', 'NIF', 'n[uú]mero de identidad de extranjero'])
const cifNamed = labelledBy(['CIF', 'C\\.I\\.F\\.', 'NIF'])
const nssNamed = labelledBy([
    'NSS',
    'NUSS',
    'n[uú]m(?:ero|\\.)? (?:de )?(?:la )?Seguridad Social',
    'Seguridad Social',
    'n[ºo°.]? (?:de )?afiliaci[oó]n',
    'afiliaci[oó]n',
])
const passportNamed = labelledBy(['pasaporte', 'n[ºo°.]? (?:de )?pasaporte', 'passport(?: no\\.?)?'])

/** `C.P.`, `código postal` -- the Spanish words, which say the code is Spanish. */
const CP_KEYWORD = /(?:c[oó]digo postal|c\.? ?p\.?)\s*[:.#-]?\s*$/i

/** A letter-checked identifier: strong when it checks, kept with a failed check only when named. */
function scoreChecked(valid: boolean, named: boolean, unnamedScore: number): number | null {
    if (valid) return named ? 0.95 : unnamedScore
    return named ? FAILED_BUT_SHAPED : null
}

export const ES_PACK: CountryPack = Object.freeze({
    ES_DNI: {
        group: 'ID',
        country: 'ES',
        detectors: [
            {
                // 12345678Z. Read raw: the repair would turn a final Z, S or B into a digit.
                pattern: '\\d{8}[ -]?[A-Z]',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) =>
                    c.validate
                        ? scoreChecked(dniValid(compact(c.text)), dniNamed(c.before), 0.9)
                        : UNVERIFIED,
                labelled: (c) => dniNamed(c.before),
            },
        ],
    },
    ES_NIE: {
        group: 'ID',
        country: 'ES',
        detectors: [
            {
                // X1234567L.
                pattern: '[XYZ][ -]?\\d{7}[ -]?[A-Z]',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) =>
                    c.validate
                        ? scoreChecked(nieValid(compact(c.text)), nieNamed(c.before), 0.9)
                        : UNVERIFIED,
                labelled: (c) => nieNamed(c.before),
            },
        ],
    },
    ES_CIF: {
        group: 'ID',
        country: 'ES',
        detectors: [
            {
                // B12345674: the kind of entity, seven digits, a control digit or letter.
                pattern: '[ABCDEFGHJNPQRSUVW][ -]?\\d{7}[ -]?[0-9A-J]',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) =>
                    c.validate
                        ? scoreChecked(cifValid(compact(c.text)), cifNamed(c.before), 0.7)
                        : UNVERIFIED,
                labelled: (c) => cifNamed(c.before),
            },
        ],
    },
    ES_NSS: {
        group: 'SSN',
        country: 'ES',
        detectors: [
            {
                // 28 12345678 40 or 28/12345678/40: province, number, control.
                pattern: `\\d{2}${SEP}\\d{8}${SEP}\\d{2}`,
                fuzzy: true,
                substitute: true,
                score: (c) => {
                    if (c.digits.length !== 12) return null
                    const named = nssNamed(c.before)
                    const separated = hasSeparator(c.text)
                    if (unverifiable(c)) return named || separated ? UNVERIFIED : UNLABELLED
                    if (!nssValid(c.digits)) return named ? FAILED_BUT_SHAPED : null
                    return named ? 0.95 : separated ? 0.8 : UNLABELLED
                },
                weak: (c) => !nssNamed(c.before) && !hasSeparator(c.text),
                labelled: (c) => nssNamed(c.before),
            },
        ],
    },
    ES_PASSPORT: {
        group: 'PASSPORT',
        country: 'ES',
        detectors: [
            {
                // PAA123456. No public check digit, so only when the text names it.
                pattern: '[A-Z]{2,3} ?\\d{6}',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => (passportNamed(c.before) ? (c.validate ? 0.9 : UNVERIFIED) : null),
                labelled: (c) => passportNamed(c.before),
            },
        ],
    },
    ES_ZIP: {
        group: 'ZIP_CODE',
        country: 'ES',
        detectors: [
            {
                // Five digits whose first two are a province, 01-52.
                pattern: '\\d{5}',
                fuzzy: false,
                substitute: false,
                raw: true,
                score: (c) => {
                    const province = Number(c.text.slice(0, 2))
                    if (province < 1 || province > 52) return null
                    if (CP_KEYWORD.test(c.before)) return 0.9
                    if (POSTAL_KEYWORD.test(c.before)) return 0.85
                    return cityFollows(c.after) ? 0.6 : 0.4
                },
                weak: (c) => !POSTAL_KEYWORD.test(c.before),
                labelled: (c) => CP_KEYWORD.test(c.before),
            },
        ],
    },
})
