/** GlinerNer reports each chunk of a page as it finishes it. */
import { describe, expect, it } from 'vitest'
import { GlinerNer } from '../../src/ner/gliner-ner.js'
import { createDocument } from '../../src/schemas/document.js'

describe('GlinerNer progress', () => {
    it('reports every chunk done of the total', async () => {
        const stage = new GlinerNer({ chunkLength: 100, chunkStride: 90 })
        // No model: a backend that finds nothing, so only the chunking runs.
        ;(stage as unknown as { getBackend: () => Promise<unknown> }).getBackend = async () => ({
            extract: async () => [],
        })
        const seen: [number, number][] = []
        await stage.extract(
            createDocument({ text: 'word '.repeat(50), type: 'pdf', bboxes: [] }),
            (done, total) => seen.push([done, total])
        )
        expect(seen[0]).toEqual([0, 3])
        expect(seen.at(-1)).toEqual([3, 3])
        expect(seen).toHaveLength(4)
    })
})
