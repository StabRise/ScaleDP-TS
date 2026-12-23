/**
 * Port of `scaledp/pdf/PdfDataToText.py`: a PDF's embedded text layer into one
 * `Document` row per page, with word-level boxes.
 *
 * Coordinates are emitted in the same pixel space `PdfToImage` renders at, so
 * boxes from this stage and boxes from OCR are directly comparable. Python
 * leaves PdfDataToText in PDF points and scales only in PdfDataToDocument; a
 * single consistent space is more useful and avoids a class of silent mismatch.
 *
 * The output is what decides whether a page needs OCR at all: gate the OCR
 * stages with `when: { not: usableTextLayer() }` and a page with a text layer
 * never loads an OCR model.
 */

import type { Condition } from '../core/condition.js'
import { ImageError } from '../core/errors.js'
import { BASE_STAGE_DEFAULTS, type BaseStageParams, resolveParams } from '../core/params.js'
import { type Row, Stage, type StageContext } from '../core/pipeline.js'
import { createDocument, type Document } from '../schemas/document.js'
import { toBytes } from '../stages/data-to-image.js'
import { extractTextBoxes } from './extract-text.js'
import { joinRuns } from './join-runs.js'
import { PDF_STAGE_CONCURRENCY, POINTS_PER_INCH, pageIndexes, planPdfPages } from './pdf-to-image.js'
import { describePdfError, withPdfDocument } from './pdfjs.js'
import { splitRunsIntoWords } from './split-words.js'

export interface PdfToDocumentParams extends BaseStageParams {
    /** Pixel space the boxes are expressed in; match PdfToImage to align them. */
    resolution: number
    pageLimit: number
    /** Split pdf.js line runs into word boxes. Off yields run-level boxes. */
    splitWords: boolean
}

export const PDF_TO_DOCUMENT_DEFAULTS: PdfToDocumentParams = Object.freeze({
    ...BASE_STAGE_DEFAULTS,
    inputCol: 'content',
    outputCol: 'document',
    keepInputData: true,
    resolution: 300,
    pageLimit: 0,
    splitWords: true,
})

export class PdfToDocument extends Stage<PdfToDocumentParams> {
    readonly name = 'PdfToDocument'

    constructor(options: Partial<PdfToDocumentParams> = {}) {
        super(resolveParams(PDF_TO_DOCUMENT_DEFAULTS, options))
    }

    override get maxConcurrency(): number {
        return PDF_STAGE_CONCURRENCY
    }

    override async planPages(row: Row): Promise<number[]> {
        return planPdfPages(row[this.params.inputCol], row, this.params.pageCol, this.params.pageLimit)
    }

    override writes(): string[] {
        return [this.params.outputCol, this.params.pageCol]
    }

    protected override async expand(input: unknown, row: Row, ctx: StageContext): Promise<Row[]> {
        const { outputCol, pageCol, pathCol, resolution, pageLimit, splitWords } = this.params
        const path = String(row[pathCol] ?? 'memory')

        try {
            // pdf.js defers worker setup, so a missing worker surfaces on first
            // page access rather than from task.promise.
            return await withPdfDocument(toBytes(input), async (pdf) => {
                const rows: Row[] = []

                for (const index of pageIndexes(row[pageCol], pdf.numPages, pageLimit)) {
                    ctx.signal?.throwIfAborted()
                    const page = await pdf.getPage(index + 1)
                    try {
                        const viewport = page.getViewport({ scale: resolution / POINTS_PER_INCH })
                        const runs = await extractTextBoxes(page, viewport)
                        const bboxes = splitWords ? splitRunsIntoWords(runs) : runs

                        rows.push({
                            ...row,
                            [pageCol]: index,
                            [outputCol]: createDocument({
                                path,
                                type: 'pdf',
                                text: joinRuns(runs),
                                bboxes,
                            }),
                        })
                    } finally {
                        page.cleanup()
                    }
                }
                return rows
            })
        } catch (error) {
            throw describePdfError(error)
        }
    }

    protected async apply(): Promise<never> {
        throw new ImageError('unreachable: expand handles every row', this.name)
    }

    protected onError(message: string, row: Row): Document {
        return createDocument({
            path: String(row[this.params.pathCol] ?? 'memory'),
            type: 'pdf',
            exception: message,
        })
    }
}

/** True when a page's text layer is substantive enough to skip OCR. */
export function hasUsableTextLayer(document: Document, minimumBoxes = 1): boolean {
    return document.exception === '' && document.bboxes.length >= minimumBoxes
}

/**
 * `hasUsableTextLayer` as a stage condition, for gating OCR in one pipeline:
 *
 *   { type: 'PaddleRecognizer', when: { not: usableTextLayer() } }
 */
export function usableTextLayer(col = 'document', minimumBoxes = 1): Condition {
    return {
        all: [
            { path: `${col}.exception`, eq: '' },
            { path: `${col}.bboxes.length`, gte: minimumBoxes },
        ],
    }
}
