/**
 * What `RegexNer`'s detectors are made of: the labels, the candidate a
 * detector scores, the scores it hands out and the separators and context
 * tests patterns share. The global detectors live in `regex-ner.ts`, the
 * national ones in one file per country next to this one.
 */

/** Labels found the same way in every country. */
export type GlobalPatternLabel = 'DATE' | 'PHONE' | 'EMAIL' | 'URL' | 'IBAN' | 'CREDIT_CARD' | 'COUNTRY'

/** Labels for one country's identifiers, prefixed with its ISO 3166 code. */
export type NationalPatternLabel =
    | 'PL_PESEL'
    | 'PL_NIP'
    | 'PL_REGON'
    | 'PL_ID_CARD'
    | 'PL_PASSPORT'
    | 'PL_NRB'
    | 'PL_ZIP'
    | 'PL_EDORECZENIA'
    | 'PL_STREET'
    | 'DE_TAX_ID'
    | 'DE_ID_CARD'
    | 'DE_PASSPORT'
    | 'DE_SOCIAL_SECURITY'
    | 'DE_ZIP'
    | 'ES_DNI'
    | 'ES_NIE'
    | 'ES_CIF'
    | 'ES_NSS'
    | 'ES_PASSPORT'
    | 'ES_ZIP'
    | 'US_SSN'
    | 'US_ITIN'
    | 'US_EIN'
    | 'US_ZIP'
    | 'GB_NINO'
    | 'GB_NHS'
    | 'GB_POSTCODE'
    | 'CA_SIN'
    | 'CA_BN'
    | 'CA_PASSPORT'
    | 'CA_POSTCODE'
    | 'AU_TFN'
    | 'AU_ABN'
    | 'AU_ACN'
    | 'AU_MEDICARE'
    | 'AU_PASSPORT'
    | 'AU_POSTCODE'

/** Entity groups this stage can emit. */
export type PatternLabel = GlobalPatternLabel | NationalPatternLabel

/**
 * Labels from before the national packs, still accepted in `labels`. Each
 * stands for the labels it was split into.
 */
export type LegacyPatternLabel = 'PESEL' | 'SSN' | 'ZIP_CODE'

/** A candidate as a detector scores it. */
export interface Candidate {
    text: string
    /**
     * The digits it spells, separators dropped. A `?` stands for a character
     * matched by substitution, whose true digit is unknown.
     */
    digits: string
    validate: boolean
    /** Up to 30 characters before the match, for detectors that read their context. */
    before: string
    /** Up to 40 characters after it. */
    after: string
}

export interface Detector {
    pattern: string
    flags?: string
    /** Edits allowed; email addresses get none. */
    fuzzy: boolean
    /** Allow substitution, which leaves a digit unknown. Off where nothing could validate it. */
    substitute: boolean
    /** Run on the raw text instead of the normalised one. */
    raw?: boolean
    /** Score in [0, 1], or null to reject the candidate outright. */
    score(c: Candidate): number | null
    /**
     * Whether the shape alone proves nothing -- a bare digit run. A weak
     * candidate below threshold is simply dropped; a strong one still holds
     * its digits against other labels (see `findPatternMatches`).
     */
    weak?(c: Candidate): boolean
    /**
     * Whether the text names the identifier just before it -- `NIP:`,
     * `Steuer-ID` -- which settles a contest between two labels that both fit
     * the digits.
     */
    labelled?(c: Candidate): boolean
}

/** One label: the entity group it is reported as, its country and its detectors. */
export interface PatternDefinition {
    /**
     * The `entity_group` its entities carry. The global labels are their own
     * group; a national one is reported as the kind of thing it is -- `ID`,
     * `SSN`, `PASSPORT`, `ACCOUNT`, `ZIP_CODE` -- so a model's `ID` and a
     * pattern's `PL_NIP` on the same digits are one entity. The label itself
     * stays on the entity as `type`.
     */
    group: string
    /** ISO 3166 code, or null for a global label. */
    country: string | null
    detectors: readonly Detector[]
}

/** One country's labels. */
export type CountryPack = Readonly<Partial<Record<NationalPatternLabel, PatternDefinition>>>

/**
 * What a candidate scores when its check fails but its shape is unmistakable:
 * four groups of four, a country code and that country's IBAN length, a date
 * like `30.02.2000` that the calendar has no room for. Just
 * over the default threshold -- reported, but plainly in doubt.
 */
export const FAILED_BUT_SHAPED = 0.55

/** What an unverifiable but well-shaped candidate scores -- with `validate: false`, or with a digit unknown. */
export const UNVERIFIED = 0.7

/** What a candidate scores when its checksum passes but nothing else says what it is: dropped at the default threshold. */
export const UNLABELLED = 0.45

/** An optional separator between digit groups: one dash, dot or slash, a space or two, or a line break. */
export const SEP = '(?:[ \\t]?[-./][ \\t]?|[ \\t]{1,2}|\\r?\\n)?'
/** The same, required. */
export const GROUP_SEP = '(?:[ \\t]?[-./][ \\t]?|[ \\t]{1,2}|\\r?\\n)'

/** Letters and digits alone, upper-cased: `ab 123-45` -> `AB12345`. */
export const compact = (text: string) => text.replace(/[^A-Za-z0-9]/g, '').toUpperCase()

export const hasSeparator = (text: string) => /[^0-9A-Za-z]/.test(text)

/** Whether a candidate has an unknown digit, or is not to be validated at all. */
export const unverifiable = (c: Candidate) => !c.validate || c.digits.includes('?')

/**
 * A test for a name just before a candidate: one of `words`, then at most a
 * few characters that are neither digits nor a line break -- `NIP: `,
 * `Steuer-ID (IdNr.) `, `nº de pasaporte `.
 */
export function labelledBy(words: readonly string[]): (before: string) => boolean {
    const pattern = new RegExp(`(?<!\\p{L})(?:${words.join('|')})(?!\\p{L})[^\\p{N}\\n]{0,16}$`, 'iu')
    return (before) => pattern.test(before)
}

export const POSTAL_KEYWORD =
    /(?:zip(?: ?code)?|postal(?: ?code)?|post ?code|kod(?: pocztowy)?|plz|postleitzahl|code postal|c[oó]digo postal|c\.? ?p\.?)\s*[:.#-]?\s*$/i
/** `NY 10001`, `CA, 94105`. */
export const US_STATE_BEFORE = /(?<!\p{L})[A-Z]{2},?\s+$/u
/** A Polish code is written before its town: `00-950 Warszawa`. */
export const CITY_AFTER = /^\s+\p{Lu}\p{Ll}/u
const STREET_WORDS =
    /^\s+\p{Lu}[\p{L}-]*\s+(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|way|court|ct|place|pl)\b/iu

/** A capitalised town after the code, `10115 Berlin`, and not the street after a house number, `12345 Main Street`. */
export function cityFollows(after: string): boolean {
    return CITY_AFTER.test(after) && !STREET_WORDS.test(after)
}

/** A letter's value in check-digit schemes that read A as 10 ... Z as 35. */
export const letterValue = (c: string) => (c >= 'A' && c <= 'Z' ? c.charCodeAt(0) - 55 : Number(c))
