/** Port of `scaledp/schemas/Entity.py` and `NerOutput.py`. */

import type { Box } from './box.js'

/**
 * Where an entity came from.
 *
 * A producer that does not track provenance leaves this unset, so the field is
 * additive -- Python's `Entity` has no such column.
 */
export type EntitySource = 'model' | 'propagated' | 'pattern'

export interface Entity {
    entity_group: string
    score: number
    word: string
    /** Character offset into the source document text. */
    start: number
    end: number
    /** Boxes the entity's characters fall inside; empty when there is no OCR layer. */
    boxes: Box[]
    /**
     * Set by `NerConsistency` -- whether a model found this occurrence or it was
     * propagated onto it -- and by `RegexNer`, as `'pattern'`.
     */
    source?: EntitySource
    /**
     * What exactly was found, finer than `entity_group`: `RegexNer` reports a
     * Polish NIP as group `ID`, type `PL_NIP`. Unset where the producer knows
     * only the group.
     */
    type?: string
    /** ISO 3166 code of the country the identifier belongs to, when it has one. */
    country?: string
}

export interface NerOutput {
    path: string
    entities: Entity[]
    exception: string
    json: string
}

export function createNerOutput(init: Partial<NerOutput> = {}): NerOutput {
    return {
        path: init.path ?? 'memory',
        entities: init.entities ?? [],
        exception: init.exception ?? '',
        json: init.json ?? '',
    }
}
