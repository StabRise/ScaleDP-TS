/**
 * The national packs: each country's identifiers, the country filter, the
 * legacy labels and what entities carry. Valid numbers are the issuers' own
 * published samples where there is one.
 */
import { describe, expect, it } from 'vitest'
import { createBox } from '../../src/schemas/box.js'
import { createDocument } from '../../src/schemas/document.js'
import {
    abnValid,
    acnValid,
    businessNumberValid,
    cifValid,
    dniValid,
    einValid,
    expandPatternLabels,
    findPatternEntities,
    findPatternMatches,
    germanDocumentValid,
    germanSocialSecurityValid,
    itinValid,
    medicareValid,
    nhsValid,
    nieValid,
    ninoValid,
    nipValid,
    nssValid,
    PATTERN_DEFINITIONS,
    PATTERN_LABELS,
    type PatternEngines,
    type PatternLabel,
    polishIdCardValid,
    polishPassportValid,
    RegexNer,
    regonValid,
    sinValid,
    steuerIdValid,
    tfnValid,
} from '../../src/stages/regex-ner.js'

/** The single hit in `text`, as [label, matched text]. */
function only(text: string, options = {}): [PatternLabel, string] | undefined {
    const matches = findPatternMatches(text, options)
    expect(matches.length).toBeLessThanOrEqual(1)
    const [m] = matches
    return m ? [m.label, text.slice(m.start, m.end)] : undefined
}

describe('national validators', () => {
    it('Poland', () => {
        expect(nipValid('1234563218')).toBe(true)
        expect(nipValid('1234563219')).toBe(false)
        expect(regonValid('123456785')).toBe(true)
        expect(regonValid('123456786')).toBe(false)
        expect(regonValid('12345678500002')).toBe(true)
        // A local unit's REGON starts with a valid company REGON.
        expect(regonValid('12345678600002')).toBe(false)
        expect(polishIdCardValid('ABA300000')).toBe(true)
        expect(polishIdCardValid('ABA300001')).toBe(false)
        expect(polishPassportValid('EA1234567')).toBe(true)
        expect(polishPassportValid('EA1234568')).toBe(false)
    })

    it('Germany', () => {
        expect(steuerIdValid('86095742719')).toBe(true)
        expect(steuerIdValid('86095742711')).toBe(false)
        // Every digit once: the rule says one must repeat.
        expect(steuerIdValid('12345678903')).toBe(false)
        expect(steuerIdValid('06095742719')).toBe(false)
        expect(germanDocumentValid('T220001293')).toBe(true)
        expect(germanDocumentValid('T220001294')).toBe(false)
        expect(germanSocialSecurityValid('65170839J003')).toBe(true)
        expect(germanSocialSecurityValid('65170839J004')).toBe(false)
        expect(germanSocialSecurityValid('65171339J003')).toBe(false)
    })

    it('Spain', () => {
        expect(dniValid('12345678Z')).toBe(true)
        expect(dniValid('12345678A')).toBe(false)
        expect(nieValid('X1234567L')).toBe(true)
        expect(nieValid('X1234567T')).toBe(false)
        expect(cifValid('A28015865')).toBe(true)
        expect(cifValid('A28015866')).toBe(false)
        expect(nssValid('281234567840')).toBe(true)
        expect(nssValid('281234567841')).toBe(false)
    })

    it('United States and United Kingdom', () => {
        expect(itinValid('912701234')).toBe(true)
        expect(itinValid('912931234')).toBe(false)
        expect(itinValid('123701234')).toBe(false)
        expect(einValid('123456789')).toBe(true)
        expect(einValid('073456789')).toBe(false)
        expect(nhsValid('9434765919')).toBe(true)
        expect(nhsValid('9434765910')).toBe(false)
        expect(ninoValid('AB123456C')).toBe(true)
        expect(ninoValid('QQ123456C')).toBe(false)
        expect(ninoValid('GB123456A')).toBe(false)
        expect(ninoValid('AB123456E')).toBe(false)
    })
})

describe('Canada and Australia validators', () => {
    it('Canada', () => {
        // The CRA's sample SIN, in the fictitious 0 range.
        expect(sinValid('046454286')).toBe(true)
        expect(sinValid('130692544')).toBe(true)
        expect(sinValid('130692545')).toBe(false)
        expect(sinValid('800000002')).toBe(false)
        expect(businessNumberValid('123456782')).toBe(true)
        expect(businessNumberValid('123456783')).toBe(false)
    })

    it('Australia', () => {
        expect(tfnValid('123456782')).toBe(true)
        expect(tfnValid('123456781')).toBe(false)
        expect(tfnValid('12345609')).toBe(true)
        expect(abnValid('51824753556')).toBe(true)
        expect(abnValid('51824753557')).toBe(false)
        expect(acnValid('004085616')).toBe(true)
        expect(acnValid('000000019')).toBe(true)
        expect(acnValid('004085617')).toBe(false)
        expect(medicareValid('2123456701')).toBe(true)
        expect(medicareValid('21234567011')).toBe(true)
        expect(medicareValid('2123456711')).toBe(false)
        expect(medicareValid('7123456701')).toBe(false)
    })
})

describe('national labels', () => {
    it.each<[string, PatternLabel, string]>([
        ['NIP: 123-456-32-18', 'PL_NIP', '123-456-32-18'],
        ['NIP 1234563218', 'PL_NIP', '1234563218'],
        ['VAT UE PL1234563218', 'PL_NIP', 'PL1234563218'],
        ['firma 123-45-63-218', 'PL_NIP', '123-45-63-218'],
        ['REGON: 123456785', 'PL_REGON', '123456785'],
        ['REGON 12345678500002', 'PL_REGON', '12345678500002'],
        ['seria i numer dowodu: ABA 300000', 'PL_ID_CARD', 'ABA 300000'],
        ['dowód osobisty ABA300000', 'PL_ID_CARD', 'ABA300000'],
        ['nr paszportu EA1234567', 'PL_PASSPORT', 'EA1234567'],
        ['adres do doręczeń AE:PL-60930-30672-BBIUH-16.', 'PL_EDORECZENIA', 'AE:PL-60930-30672-BBIUH-16'],
        [
            'e-Doręczenia: AE : PL - 60930 - 30672 - BBIUH - 16',
            'PL_EDORECZENIA',
            'AE : PL - 60930 - 30672 - BBIUH - 16',
        ],
        ['Steuer-ID: 86 095 742 719', 'DE_TAX_ID', '86 095 742 719'],
        ['Identifikationsnummer 86095742719', 'DE_TAX_ID', '86095742719'],
        ['Ausweisnummer T22000129', 'DE_ID_CARD', 'T22000129'],
        ['Personalausweis T220001293', 'DE_ID_CARD', 'T220001293'],
        ['Reisepass C01X00T47', 'DE_PASSPORT', 'C01X00T47'],
        ['Rentenversicherungsnummer 65 170839 J 003', 'DE_SOCIAL_SECURITY', '65 170839 J 003'],
        ['Anschrift: Hauptstraße 5, D-10115 Berlin', 'DE_ZIP', 'D-10115'],
        ['PLZ 80331', 'DE_ZIP', '80331'],
        ['DNI 12345678Z', 'ES_DNI', '12345678Z'],
        ['con DNI 12345678-Z', 'ES_DNI', '12345678-Z'],
        ['NIE X1234567L', 'ES_NIE', 'X1234567L'],
        ['CIF: A28015865', 'ES_CIF', 'A28015865'],
        ['Nº afiliación 28/12345678/40', 'ES_NSS', '28/12345678/40'],
        ['pasaporte PAA123456', 'ES_PASSPORT', 'PAA123456'],
        ['C.P. 28013', 'ES_ZIP', '28013'],
        ['ITIN 912-70-1234', 'US_ITIN', '912-70-1234'],
        ['EIN: 12-3456789', 'US_EIN', '12-3456789'],
        ['NI number AB 12 34 56 C', 'GB_NINO', 'AB 12 34 56 C'],
        ['NHS No: 943 476 5919', 'GB_NHS', '943 476 5919'],
        ['Białogórze, 18.12.2026r.', 'DATE', '18.12.2026'],
        ['z dnia 6 września 2001r. o dostępie', 'DATE', '6 września 2001'],
        ['SIN: 046 454 286', 'CA_SIN', '046 454 286'],
        ['NAS 130-692-544', 'CA_SIN', '130-692-544'],
        ['GST/HST 123456782 RT0001', 'CA_BN', '123456782 RT0001'],
        ['Business Number 123456782', 'CA_BN', '123456782'],
        ['passeport AB123456', 'CA_PASSPORT', 'AB123456'],
        ['TFN 123 456 782', 'AU_TFN', '123 456 782'],
        ['ABN 51 824 753 556', 'AU_ABN', '51 824 753 556'],
        ['ACN 004 085 616', 'AU_ACN', '004 085 616'],
        ['Medicare 2123 45670 1', 'AU_MEDICARE', '2123 45670 1'],
        ['Medicare card 2123 45670 1 1', 'AU_MEDICARE', '2123 45670 1 1'],
        ['Sydney NSW 2000', 'AU_POSTCODE', '2000'],
    ])('finds %j', (text, label, matched) => {
        expect(only(text)).toEqual([label, matched])
    })

    it('tells apart the nine digits Canada and Australia both write 3-3-3', () => {
        // 123 456 782 passes Luhn and the TFN check alike: the name decides.
        expect(only('SIN 123 456 782', { countries: ['CA', 'AU'] })).toEqual(['CA_SIN', '123 456 782'])
        expect(only('TFN 123 456 782', { countries: ['CA', 'AU'] })).toEqual(['AU_TFN', '123 456 782'])
        // Unnamed, a 3-3-3 number is a phone number first.
        expect(only('call 123 456 782', { countries: ['CA', 'AU'] })?.[0]).toBe('PHONE')
        // PA1234567 is also a valid Polish passport.
        expect(only('passport PA1234567', { countries: ['AU'] })).toEqual(['AU_PASSPORT', 'PA1234567'])
        // Four digits alone are a year, a price, an amount.
        expect(only('in 2000 we', { labels: ['AU_POSTCODE'] })).toBeUndefined()
        expect(only('ACN 004 085 617', { labels: ['AU_ACN'] })?.[0]).toBe('AU_ACN')
        expect(only('ref 004 085 616', { labels: ['AU_ACN'] })).toBeUndefined()
    })

    it('needs a name where the shape proves nothing', () => {
        // A passport-shaped code with no word saying so.
        expect(only('ref PAA123456', { labels: ['ES_PASSPORT'] })).toBeUndefined()
        // Ten digits that pass the NHS check are as often a US phone number.
        expect(only('call 943 476 5919', { labels: ['GB_NHS'] })).toBeUndefined()
        // Nine bare digits.
        expect(only('order 123456785', { labels: ['PL_REGON'] })).toBeUndefined()
        expect(only('Ausweis T22000129', { labels: ['DE_PASSPORT'] })).toBeUndefined()
    })

    it('drops a failed check unless the text names it', () => {
        expect(only('firma 123-456-32-19', { labels: ['PL_NIP'] })).toBeUndefined()
        const [m] = findPatternMatches('NIP: 123-456-32-19', { labels: ['PL_NIP'] })
        expect(m?.score).toBeCloseTo(0.55)
    })

    it('lets the name decide between labels the digits fit', () => {
        // Five digits are a postal code in Germany, Spain and the US alike.
        expect(only('PLZ 28013')).toEqual(['DE_ZIP', '28013'])
        expect(only('C.P. 28013')).toEqual(['ES_ZIP', '28013'])
        expect(only('ZIP 28013')).toEqual(['US_ZIP', '28013'])
        // Ten digits in 3-3-4 are an NHS number when named, not a phone number.
        expect(only('NHS 943 476 5919')).toEqual(['GB_NHS', '943 476 5919'])
    })

    it('reads an e-Doręczenia address whole rather than as a phone number', () => {
        expect(findPatternMatches('AE:PL-60930-30672-BBIUH-16').map((m) => m.label)).toEqual([
            'PL_EDORECZENIA',
        ])
    })
})

describe('countries', () => {
    it('runs only the listed countries, and the global labels always', () => {
        const text = 'PESEL 44051401359, DNI 12345678Z, mail a@b.com'
        const labels = (countries: string[]) => findPatternMatches(text, { countries }).map((m) => m.label)
        expect(labels(['PL'])).toEqual(['PL_PESEL', 'EMAIL'])
        expect(labels(['ES'])).toEqual(['ES_DNI', 'EMAIL'])
        expect(labels([])).toEqual(['PL_PESEL', 'ES_DNI', 'EMAIL'])
    })

    it('reads phone numbers without + as each listed country', () => {
        const seen: string[] = []
        const engines: PatternEngines = {
            findPhones: (_text, country) => {
                seen.push(country)
                return []
            },
        }
        findPatternMatches('x', { labels: ['PHONE'], countries: ['PL', 'DE'], engines })
        expect(seen).toEqual(['PL', 'DE'])
        seen.length = 0
        findPatternMatches('x', { labels: ['PHONE'], countries: ['DE'], defaultCountry: 'PL', engines })
        expect(seen).toEqual(['PL', 'DE'])
        seen.length = 0
        findPatternMatches('x', { labels: ['PHONE'], engines })
        expect(seen).toEqual([''])
    })

    it('rejects a country that is not an ISO code', () => {
        expect(() => new RegexNer({ countries: ['pl'] })).toThrow(/countries/)
    })
})

describe('labels', () => {
    it('has a priority and a definition for every label', () => {
        for (const label of PATTERN_LABELS) expect(PATTERN_DEFINITIONS[label]).toBeDefined()
        expect(new Set(PATTERN_LABELS).size).toBe(PATTERN_LABELS.length)
    })

    it('expands the legacy labels', () => {
        expect(expandPatternLabels(['PESEL', 'SSN', 'EMAIL'])).toEqual(['PL_PESEL', 'US_SSN', 'EMAIL'])
        expect(expandPatternLabels(['ZIP_CODE'])).toContain('GB_POSTCODE')
        expect(() => new RegexNer({ labels: ['PESEL', 'ZIP_CODE'] })).not.toThrow()
        expect(only('PESEL: 44051401359', { labels: ['PESEL'] })).toEqual(['PL_PESEL', '44051401359'])
    })

    it("reports a national label as its group, with the label as the entity's type", () => {
        const text = 'NIP 1234563218 mail a@b.com'
        const bboxes = text
            .split(' ')
            .map((word, i) => createBox({ text: word, x: i * 100, y: 0, width: 90, height: 10 }))
        const entities = findPatternEntities(createDocument({ text, type: 'ocr', bboxes }))
        expect(entities.map((e) => [e.entity_group, e.type, e.country])).toEqual([
            ['ID', 'PL_NIP', 'PL'],
            ['EMAIL', 'EMAIL', undefined],
        ])
    })
})

describe('phone numbers across lines', () => {
    it('does not take a short number on the next line', () => {
        const text = 'T: +48 514 492 382\n1\nBiałogórze'
        const m = findPatternMatches(text, { labels: ['PHONE'] })
        expect(m.map((x) => text.slice(x.start, x.end))).toEqual(['+48 514 492 382'])
    })
})

describe('Polish street addresses', () => {
    const streets = (text: string) =>
        findPatternMatches(text, { labels: ['PL_STREET'] }).map((m) => text.slice(m.start, m.end))

    it.each([
        ['Ul. Zielone wzgórze 1 59-900 Białogórze', 'Ul. Zielone wzgórze 1'],
        ['ul. Powstańców Śląskich 186\n53-139 Wrocław', 'ul. Powstańców Śląskich 186'],
        ['al. Jana Pawła II 12/4, Kraków', 'al. Jana Pawła II 12/4'],
        ['ul. 3 Maja 5', 'ul. 3 Maja 5'],
        ['mieszka przy ul.Długiej 7 m. 3', 'ul.Długiej 7 m. 3'],
        ['pl. Grunwaldzki 2A', 'pl. Grunwaldzki 2A'],
        ['os. Kosmonautów 10 lok. 4', 'os. Kosmonautów 10 lok. 4'],
        ['Aleja Róż 8', 'Aleja Róż 8'],
        ['Adres: ul. Marszałkowska', 'ul. Marszałkowska'],
    ])('finds %j', (text, street) => {
        expect(streets(text)).toEqual([street])
    })

    it('leaves citations and plain prose alone', () => {
        expect(streets('Smith et al. Nature 12')).toEqual([])
        expect(streets('Total. Sum 12')).toEqual([])
        // Without a number, a lower-case word is not part of the name.
        expect(streets('ul. Długa w Warszawie')).toEqual(['ul. Długa'])
    })

    it('reports an address, and keeps the postcode beside it', () => {
        const text = 'Ul. Zielone wzgórze 1 59-900 Białogórze'
        const found = findPatternMatches(text, { countries: ['PL'] })
        expect(found.map((m) => [m.label, m.group, text.slice(m.start, m.end)])).toEqual([
            ['PL_STREET', 'ADDRESS', 'Ul. Zielone wzgórze 1'],
            ['PL_ZIP', 'ZIP_CODE', '59-900'],
        ])
    })
})
