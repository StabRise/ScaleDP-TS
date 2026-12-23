/**
 * Checksums and allocation rules for the identifiers `RegexNer` finds. Each
 * takes the identifier compact -- separators removed, letters upper-case --
 * and says whether it could have been issued.
 */

import { letterValue } from './shared.js'

const digitsOf = (s: string) => [...s].map(Number)

export function luhnValid(digits: string): boolean {
    if (!/^\d{2,}$/.test(digits)) return false
    let sum = 0
    for (let i = 0; i < digits.length; i++) {
        let d = Number(digits[digits.length - 1 - i])
        if (i % 2 === 1) {
            d *= 2
            if (d > 9) d -= 9
        }
        sum += d
    }
    return sum % 10 === 0
}

export function dateValid(year: number, month: number, day: number): boolean {
    if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1) return false
    return day <= new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/* ── Global ─────────────────────────────────────────────────────────────── */

/** IBAN length by country, from the SWIFT IBAN registry. */
export const IBAN_LENGTHS: Readonly<Record<string, number>> = Object.freeze({
    AD: 24,
    AE: 23,
    AL: 28,
    AT: 20,
    AZ: 28,
    BA: 20,
    BE: 16,
    BG: 22,
    BH: 22,
    BI: 27,
    BR: 29,
    BY: 28,
    CH: 21,
    CR: 22,
    CY: 28,
    CZ: 24,
    DE: 22,
    DJ: 27,
    DK: 18,
    DO: 28,
    EE: 20,
    EG: 29,
    ES: 24,
    FI: 18,
    FK: 18,
    FO: 18,
    FR: 27,
    GB: 22,
    GE: 22,
    GI: 23,
    GL: 18,
    GR: 27,
    GT: 28,
    HN: 28,
    HR: 21,
    HU: 28,
    IE: 22,
    IL: 23,
    IQ: 23,
    IS: 26,
    IT: 27,
    JO: 30,
    KW: 30,
    KZ: 20,
    LB: 28,
    LC: 32,
    LI: 21,
    LT: 20,
    LU: 20,
    LV: 21,
    LY: 25,
    MC: 27,
    MD: 24,
    ME: 22,
    MK: 19,
    MN: 20,
    MR: 27,
    MT: 31,
    MU: 30,
    NI: 28,
    NL: 18,
    NO: 15,
    OM: 23,
    PK: 24,
    PL: 28,
    PS: 29,
    PT: 25,
    QA: 29,
    RO: 24,
    RS: 22,
    RU: 33,
    SA: 24,
    SC: 31,
    SD: 18,
    SE: 24,
    SI: 19,
    SK: 24,
    SM: 27,
    SO: 23,
    ST: 25,
    SV: 28,
    TL: 23,
    TN: 24,
    TR: 26,
    UA: 29,
    VA: 22,
    VG: 24,
    XK: 20,
    YE: 30,
})

/** Whether `iban` -- compact, upper-case -- has its country's length and passes ISO 7064 mod 97-10. */
export function ibanValid(iban: string): boolean {
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban) || IBAN_LENGTHS[iban.slice(0, 2)] !== iban.length) return false
    const rearranged = iban.slice(4) + iban.slice(0, 4)
    let remainder = 0
    for (const char of rearranged) {
        // A=10 ... Z=35, digits as themselves; folded in piecewise so the number never overflows.
        const value = char >= 'A' ? String(char.charCodeAt(0) - 55) : char
        for (const digit of value) remainder = (remainder * 10 + Number(digit)) % 97
    }
    return remainder === 1
}

/** Weighted sum of `values`, one weight per value. */
const weighted = (values: readonly number[], weights: readonly number[]) =>
    weights.reduce((acc, w, i) => acc + w * (values[i] as number), 0)

/* ── Poland ─────────────────────────────────────────────────────────────── */

/** Month offsets encode the century: +80 for the 1800s, +20 for the 2000s, and so on. */
const PESEL_CENTURIES: readonly [offset: number, century: number][] = [
    [80, 1800],
    [60, 2200],
    [40, 2100],
    [20, 2000],
    [0, 1900],
]

export function peselValid(digits: string): boolean {
    if (!/^\d{11}$/.test(digits)) return false
    const d = digitsOf(digits)
    const sum = weighted(d, [1, 3, 7, 9, 1, 3, 7, 9, 1, 3])
    if ((10 - (sum % 10)) % 10 !== d[10]) return false

    const yy = Number(digits.slice(0, 2))
    const mm = Number(digits.slice(2, 4))
    const dd = Number(digits.slice(4, 6))
    const [offset, century] = PESEL_CENTURIES.find(([o]) => mm > o) ?? [0, 1900]
    return dateValid(century + yy, mm - offset, dd)
}

/** Polish tax number: ten digits, the last a weighted sum mod 11 (never 10). */
export function nipValid(digits: string): boolean {
    if (!/^\d{10}$/.test(digits)) return false
    const d = digitsOf(digits)
    const check = weighted(d, [6, 5, 7, 2, 3, 4, 5, 6, 7]) % 11
    return check !== 10 && check === d[9]
}

/** Polish business register number, nine or fourteen digits; a remainder of 10 counts as 0. */
export function regonValid(digits: string): boolean {
    const weights =
        digits.length === 9
            ? [8, 9, 2, 3, 4, 5, 6, 7]
            : digits.length === 14
              ? [2, 4, 8, 5, 0, 9, 7, 3, 6, 1, 2, 4, 8]
              : null
    if (!weights || !/^\d+$/.test(digits)) return false
    const d = digitsOf(digits)
    // A fourteen-digit REGON is a local unit's: its first nine are its company's REGON.
    if (digits.length === 14 && !regonValid(digits.slice(0, 9))) return false
    return (weighted(d, weights) % 11) % 10 === d[digits.length - 1]
}

/** Three letters and six digits; the first digit checks the rest. */
export function polishIdCardValid(id: string): boolean {
    if (!/^[A-Z]{3}\d{6}$/.test(id)) return false
    return weighted([...id].map(letterValue), [7, 3, 1, 9, 7, 3, 1, 7, 3]) % 10 === 0
}

/** Two letters and seven digits; the first digit checks the rest. */
export function polishPassportValid(id: string): boolean {
    if (!/^[A-Z]{2}\d{7}$/.test(id)) return false
    return weighted([...id].map(letterValue), [7, 3, 9, 1, 7, 3, 1, 7, 3]) % 10 === 0
}

/* ── Germany ────────────────────────────────────────────────────────────── */

/**
 * Steuerliche Identifikationsnummer: eleven digits, no leading zero, one digit
 * of the first ten used two or three times and every other at most once, and
 * an ISO 7064 MOD 11,10 check digit.
 */
export function steuerIdValid(digits: string): boolean {
    if (!/^[1-9]\d{10}$/.test(digits)) return false
    const d = digitsOf(digits)
    const counts = new Map<number, number>()
    for (const digit of d.slice(0, 10)) counts.set(digit, (counts.get(digit) ?? 0) + 1)
    const repeated = [...counts.values()].filter((n) => n > 1)
    if (repeated.length !== 1 || (repeated[0] as number) > 3) return false

    let product = 10
    for (const digit of d.slice(0, 10)) {
        let sum = (digit + product) % 10
        if (sum === 0) sum = 10
        product = (sum * 2) % 11
    }
    const check = 11 - product
    return (check === 10 ? 0 : check) === d[10]
}

/** The 7-3-1 check digit of German ID cards and passports, over letters and digits. */
export function germanDocumentCheck(serial: string): number {
    const weights = [7, 3, 1]
    return [...serial].reduce((acc, c, i) => acc + letterValue(c) * (weights[i % 3] as number), 0) % 10
}

/** A German ID card or passport serial: nine characters, then their check digit. */
export function germanDocumentValid(id: string): boolean {
    if (!/^[CFGHJKLMNPRTVWXYZ][CFGHJKLMNPRTVWXYZ0-9]{8}\d$/.test(id)) return false
    return germanDocumentCheck(id.slice(0, 9)) === Number(id[9])
}

/**
 * Rentenversicherungsnummer: area, birth date DDMMYY, the birth name's
 * initial, a serial, and a check digit over all of it with the letter read
 * as its two-digit place in the alphabet.
 */
export function germanSocialSecurityValid(id: string): boolean {
    const m = /^(\d{2})(\d{2})(\d{2})(\d{2})([A-Z])(\d{2})(\d)$/.exec(id)
    if (!m) return false
    const [, , day, month] = m as unknown as [string, string, string, string]
    // Days run to 31; a second number for the same date adds 50 to the day.
    const dd = Number(day) > 50 ? Number(day) - 50 : Number(day)
    if (dd < 1 || dd > 31 || Number(month) < 1 || Number(month) > 12) return false
    const letter = String((m[5] as string).charCodeAt(0) - 64).padStart(2, '0')
    const spelled = digitsOf(`${id.slice(0, 8)}${letter}${m[6]}`)
    const sum = [2, 1, 2, 5, 7, 1, 2, 1, 2, 1, 2, 1].reduce((acc, w, i) => {
        const p = w * (spelled[i] as number)
        return acc + Math.floor(p / 10) + (p % 10)
    }, 0)
    return sum % 10 === Number(m[7])
}

/* ── Spain ──────────────────────────────────────────────────────────────── */

const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE'

/** DNI: eight digits and the letter their remainder mod 23 picks. */
export function dniValid(id: string): boolean {
    const m = /^(\d{8})([A-Z])$/.exec(id)
    return m !== null && DNI_LETTERS[Number(m[1]) % 23] === m[2]
}

/** NIE: X, Y or Z read as 0, 1 or 2, then as a DNI. */
export function nieValid(id: string): boolean {
    const m = /^([XYZ])(\d{7})([A-Z])$/.exec(id)
    return m !== null && dniValid(`${'XYZ'.indexOf(m[1] as string)}${m[2]}${m[3]}`)
}

/** CIF, the NIF of a company: an entity letter, seven digits and a control digit or letter. */
export function cifValid(id: string): boolean {
    const m = /^([ABCDEFGHJNPQRSUVW])(\d{7})([0-9A-J])$/.exec(id)
    if (!m) return false
    const d = digitsOf(m[2] as string)
    let sum = 0
    for (let i = 0; i < 7; i++) {
        const v = d[i] as number
        if (i % 2 === 1) sum += v
        else sum += Math.floor((v * 2) / 10) + ((v * 2) % 10)
    }
    const control = (10 - (sum % 10)) % 10
    const given = m[3] as string
    return given === String(control) || given === 'JABCDEFGHI'[control]
}

/**
 * Número de la Seguridad Social: two digits of province, eight of number,
 * two of control -- the first ten mod 97. A number under ten million is
 * reckoned without its leading zero, as the Seguridad Social does.
 */
export function nssValid(digits: string): boolean {
    if (!/^\d{12}$/.test(digits)) return false
    const province = Number(digits.slice(0, 2))
    const number = Number(digits.slice(2, 10))
    const control = Number(digits.slice(10))
    const base = number < 10_000_000 ? province * 10_000_000 + number : Number(digits.slice(0, 10))
    return base % 97 === control
}

/* ── United States ──────────────────────────────────────────────────────── */

/** The SSA's never-issued ranges: area 000, 666 and 9xx, group 00, serial 0000. */
export function ssnValid(digits: string): boolean {
    if (!/^\d{9}$/.test(digits)) return false
    const area = digits.slice(0, 3)
    return (
        area !== '000' &&
        area !== '666' &&
        area[0] !== '9' &&
        digits.slice(3, 5) !== '00' &&
        digits.slice(5) !== '0000'
    )
}

/** ITIN: a 9 first, then a group of 50-65, 70-88, 90-92 or 94-99. */
export function itinValid(digits: string): boolean {
    if (!/^9\d{8}$/.test(digits)) return false
    const group = Number(digits.slice(3, 5))
    return (
        (group >= 50 && group <= 65) ||
        (group >= 70 && group <= 88) ||
        (group >= 90 && group <= 92) ||
        group >= 94
    )
}

/** Prefixes the IRS has never assigned to an EIN. */
const EIN_UNASSIGNED = new Set([
    '00',
    '07',
    '08',
    '09',
    '17',
    '18',
    '19',
    '28',
    '29',
    '49',
    '69',
    '70',
    '78',
    '79',
    '89',
    '96',
    '97',
])

export function einValid(digits: string): boolean {
    return /^\d{9}$/.test(digits) && !EIN_UNASSIGNED.has(digits.slice(0, 2))
}

/* ── United Kingdom ─────────────────────────────────────────────────────── */

/** National Insurance number: an allocated two-letter prefix, six digits and A-D. */
export function ninoValid(id: string): boolean {
    if (!/^[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z]\d{6}[A-D]$/.test(id)) return false
    return !['BG', 'GB', 'KN', 'NK', 'NT', 'TN', 'ZZ'].includes(id.slice(0, 2))
}

/** NHS number: ten digits, the last a mod 11 check over weights 10 to 2. */
export function nhsValid(digits: string): boolean {
    if (!/^\d{10}$/.test(digits)) return false
    const d = digitsOf(digits)
    const check = 11 - (weighted(d, [10, 9, 8, 7, 6, 5, 4, 3, 2]) % 11)
    if (check === 10) return false
    return (check === 11 ? 0 : check) === d[9]
}

/* ── Canada ─────────────────────────────────────────────────────────────── */

/**
 * Social Insurance Number: nine digits, Luhn; none start with 8, which is
 * unassigned. 0 is the fictitious range -- the CRA's own sample, 046 454 286
 * -- and is kept: a document showing one is still showing a SIN.
 */
export function sinValid(digits: string): boolean {
    return /^[0-79]\d{8}$/.test(digits) && luhnValid(digits)
}

/** Business Number: nine digits with a Luhn check digit, the root of every CRA program account. */
export function businessNumberValid(digits: string): boolean {
    return /^\d{9}$/.test(digits) && luhnValid(digits)
}

/* ── Australia ──────────────────────────────────────────────────────────── */

/** Tax File Number: eight or nine digits whose weighted sum is a multiple of 11. */
export function tfnValid(digits: string): boolean {
    const weights =
        digits.length === 9
            ? [1, 4, 3, 7, 5, 8, 6, 9, 10]
            : digits.length === 8
              ? [10, 7, 8, 4, 6, 3, 5, 1]
              : null
    return weights !== null && /^\d+$/.test(digits) && weighted(digitsOf(digits), weights) % 11 === 0
}

/** Australian Business Number: eleven digits; less one on the first, the weighted sum is a multiple of 89. */
export function abnValid(digits: string): boolean {
    if (!/^[1-9]\d{10}$/.test(digits)) return false
    const d = digitsOf(digits)
    d[0] = (d[0] as number) - 1
    return weighted(d, [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19]) % 89 === 0
}

/** Australian Company Number: nine digits, the last a complement of the weighted sum mod 10. */
export function acnValid(digits: string): boolean {
    if (!/^\d{9}$/.test(digits)) return false
    const d = digitsOf(digits)
    return (10 - (weighted(d, [8, 7, 6, 5, 4, 3, 2, 1]) % 10)) % 10 === d[8]
}

/** Medicare card number: ten digits (an eleventh, the card position, optional), the ninth checking the first eight. */
export function medicareValid(digits: string): boolean {
    if (!/^[2-6]\d{9}\d?$/.test(digits)) return false
    const d = digitsOf(digits)
    return weighted(d, [1, 3, 7, 9, 1, 3, 7, 9]) % 10 === d[8]
}
