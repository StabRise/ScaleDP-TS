/**
 * `readLines` must read exactly what ppu-paddle-ocr reads.
 *
 * `readLines` runs ppu's recognition session itself, with ppu's preprocessing
 * and CTC decode ported, so it can keep each character's position. Any drift
 * in the port changes the text. This reads every line DBNet finds in the
 * sample PDFs both ways, on the real models, and expects the same text.
 * Real models, so it lives with the benchmarks rather than the test run:
 *
 *   npx vitest run --project bench bench/recognition-parity.bench.test.ts --reporter=verbose
 */
import { describe, expect, it } from 'vitest'
import { configure } from '../src/core/config.js'
import { cropBox, decodeImage } from '../src/core/image.js'
import { Pipeline, type Row } from '../src/core/pipeline.js'
import { DbnetOnnxDetector } from '../src/ocr/index.js'
import { readerOf, readLines } from '../src/ocr/paddle-read.js'
import { getPaddleRecognizer } from '../src/ocr/paddle-service.js'
import { PdfToImage } from '../src/pdf/index.js'
import type { Box } from '../src/schemas/box.js'
import type { ScaleDpImage } from '../src/schemas/image.js'

configure({ pdf: { workerSrc: '/node_modules/pdfjs-dist/build/pdf.worker.min.mjs' } })

const DOCUMENTS = [
    'SampleWithFace.pdf',
    'SampleWithFaceImage.pdf',
    'SampleWithFaceRussianImage.pdf',
    'SampleWithRotatedText.pdf',
    'SampleWithSignatures.pdf',
]

describe('readLines', () => {
    it('reads what ppu reads, with a place for every character', async () => {
        const recognition = await getPaddleRecognizer()
        const reader = readerOf(recognition)
        expect(reader).not.toBeNull()

        let lines = 0
        const mismatches: string[] = []
        for (const name of DOCUMENTS) {
            const content = new Uint8Array(await (await fetch(`/examples/pdfs/${name}`)).arrayBuffer())
            const rows = (await new Pipeline([
                new PdfToImage({ resolution: 144, outputCol: 'image', keepInputData: true }),
                new DbnetOnnxDetector({ inputCol: 'image', outputCol: 'detected', keepInputData: true }),
            ]).transform(content)) as Row[]

            for (const row of rows) {
                const bitmap = await decodeImage((row.image as ScaleDpImage).data)
                const boxes = (row.detected as { bboxes: Box[] }).bboxes
                const crops = boxes.map((box) => cropBox(bitmap, box, { scaleFactor: 1, padding: 5 }))
                const ours = await readLines(reader as NonNullable<typeof reader>, crops)
                for (const [i, crop] of crops.entries()) {
                    const [theirs] = await recognition.run(
                        crop as never,
                        [{ x: 0, y: 0, width: crop.width, height: crop.height }],
                        undefined,
                        'per-box'
                    )
                    const read = ours[i]
                    lines++
                    if ((theirs?.text ?? '').trim() !== read?.text) {
                        mismatches.push(`${name}: ppu "${theirs?.text}" vs ours "${read?.text}"`)
                    } else if (read.text && read.positions && read.positions.length !== [...read.text].length) {
                        mismatches.push(`${name}: positions do not line up with "${read.text}"`)
                    } else if (Math.abs((theirs?.confidence ?? 0) - read.score) > 1e-6) {
                        mismatches.push(`${name}: confidence ${theirs?.confidence} vs ${read.score}`)
                    }
                }
            }
        }
        console.log(`PARITY ${lines} lines, ${mismatches.length} mismatches`)
        for (const line of mismatches.slice(0, 20)) console.log(`PARITY ${line}`)
        expect(lines).toBeGreaterThan(50)
        expect(mismatches).toEqual([])
    }, 900_000)
})
