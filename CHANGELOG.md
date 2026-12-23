# Changelog

## [0.7.2] - 23.12.2026

### ✨ Features

- **Polish street addresses.** `PL_STREET` (group `ADDRESS`) finds an
  address after `ul.`, `al.`, `pl.` or `os.` (or `ulica`, `aleja`, `plac`,
  `osiedle`). With a house number the name may have up to five words,
  lower-case ones included: `Ul. Zielone wzgórze 1`, `al. Jana Pawła II 12/4`,
  `os. Kosmonautów 10 lok. 4`. Without a number, only capitalised words count
  (`ul. Powstańców Śląskich`). A NER model scores these near its threshold in
  Polish, so it found some streets and missed others.

- **Progress inside a stage.** The new `stage:progress` event
  (`{ stageId, unit, done, total }`) reports how far a slow stage has got
  through one page. Stages call `ctx.reportProgress(done, total)`; the
  scheduler adds the page. `GlinerNer` reports each chunk of a page, so a UI
  can show more than "working" while a local model reads it.

## [0.7.1] - 23.12.2026

### 🐛 Fixes

- **A PDF's text keeps its own spacing.** `PdfToDocument` joined every pdf.js
  text item with a line break. Word often writes a hyphen or a dot as an item
  of its own, so `59-900` reached NER and `RegexNer` as `59\n-\n900`, and
  `18.12.2026r.` and `AE:PL-60930-30672-BBIUH-16` were cut the same way.
  Postal codes, dates and IDs spread over several items were never found.
  Items are now joined by where they sit on the page:
  - items that touch are joined with nothing;
  - items a word gap apart on one line get a space;
  - anything else gets a line break.

  A whitespace-only item counts as the space between its neighbours.
  `joinRuns` and `runSeparator` are exported from `@stabrise/scaledp/pdf`.
- **Dates with the Polish `r.`.** `18.12.2026r.` is read as the date
  `18.12.2026`; the `r` (roku) written straight after a year no longer stops
  the match.
- **A phone number stops at the line break.** A group after a line break
  must be at least three digits, so the page number `1` under a number is not
  part of it.
- **`NerConsistency` keeps `type` and `country`.** It rebuilt every
  occurrence from the label alone, so a pattern's `PL_ZIP` came out as a bare
  `ZIP_CODE`. Propagated occurrences carry them too.

## [0.7.0] - 23.12.2026

### ✨ Features

- **National identifiers by country.** `RegexNer` has one pack of labels per
  country, each checked by its issuer's checksum where there is one:
  - **PL**: `PL_PESEL`, `PL_NIP`, `PL_REGON`, `PL_ID_CARD`, `PL_PASSPORT`,
    `PL_NRB`, `PL_ZIP` and `PL_EDORECZENIA` (the e-Doręczenia address
    `AE:PL-60930-30672-BBIUH-16`).
  - **DE**: `DE_TAX_ID`, `DE_ID_CARD`, `DE_PASSPORT`, `DE_SOCIAL_SECURITY`,
    `DE_ZIP`.
  - **ES**: `ES_DNI`, `ES_NIE`, `ES_CIF`, `ES_NSS`, `ES_PASSPORT`, `ES_ZIP`.
  - **US**: `US_SSN`, `US_ITIN`, `US_EIN`, `US_ZIP`.
  - **GB**: `GB_NINO`, `GB_NHS`, `GB_POSTCODE`.
  - **CA**: `CA_SIN`, `CA_BN`, `CA_PASSPORT`, `CA_POSTCODE`.
  - **AU**: `AU_TFN`, `AU_ABN`, `AU_ACN`, `AU_MEDICARE`, `AU_PASSPORT`,
    `AU_POSTCODE`.

  Some identifiers have a shape that proves nothing, such as an NHS number, a
  REGON, a passport without a check digit, or a 3-3-3 SIN or TFN that a phone
  number also fits. Those are reported only when the
  text names them just before (`NHS No:`, `REGON`, `pasaporte`). When two
  labels fit the same digits, the one the text names wins.
- **`countries`** limits the national labels to the listed ISO 3166 codes.
  Global labels (`DATE`, `PHONE`, `EMAIL`, `URL`, `IBAN`, `CREDIT_CARD`,
  `COUNTRY`) always run. Empty runs every country's, as before.
  libphonenumber-js reads phone numbers written without `+` as each listed
  country's. `PATTERN_COUNTRIES` lists the countries that have a pack.
- **Entities carry `type` and `country`.** A national label is reported as
  its kind (`entity_group` `ID`, `SSN`, `PASSPORT`, `ACCOUNT` or `ZIP_CODE`),
  with the label itself in `type` and its country in `country`. A model's `ID`
  and a pattern's `ID` on the same span are then merged as one entity.

### ⚠️ Changes

- `PESEL`, `SSN` and `ZIP_CODE` were split into national labels. They are
  still accepted in `labels` and run the labels they were split into
  (`expandPatternLabels`, `LEGACY_PATTERN_LABELS`), but matches now report
  the new label.
- A PESEL is reported with `entity_group` `ID` (was `PESEL`).
- The Polish NRB is reported as `PL_NRB` with group `ACCOUNT` (was `IBAN`).
  Asking for `IBAN` alone no longer finds an NRB.

## [0.6.8] - 16.12.2026

### ✨ Features

- **Tiled detection for small objects on big pages.** `YoloOnnxDetector`
  (and so `SignatureDetector` and `FaceDetector`) takes `tileRows`,
  `tileCols` and `tileOverlap`. The model runs on each overlapping tile instead
  of the whole image, and the results are merged: non-maximum suppression, then
  a box lying mostly inside a higher-scoring box of its class is dropped (the
  sliver a tile edge cuts off an object). On a full A4 page the signature model
  sees each signature at a few dozen pixels and merged or missed most of them;
  with 4x2 tiles it found 10 signature regions where the whole page gave 3.
  Each tile is one inference. The default stays 1x1, the whole image, as in
  Python ScaleDP. `tileGrid`, `mergeTileDetections` and `containment` are
  exported from `@stabrise/scaledp/detect`.

## [0.6.7] - 16.12.2026

### 🐛 Fixes

- **Signature detection works.** `YoloOnnxDetector` looked for the model's
  input size in a `dims` field that onnxruntime-web does not have (it is
  `shape`), so every model got the 960x960 default, and it used one side for
  both. The signature model takes 960x768 (HxW), so every page failed in
  OrtRun ("Got invalid dimensions for input") and `SignatureDetector` returned
  no boxes. Height and width are now read from `shape`, as Python ScaleDP
  does, and the page is letterboxed to that size. The face model is 960x960,
  so face detection is unchanged.
- **A stage declared `enabled: false` can be turned on by the run.**
  `ScaleDpWorkerPool` kept every descriptor with `enabled: false` off, which is
  meant only for the stages a slice leaves out, so a caller's
  `enabled: { id: true }` could never switch on a stage that is off by
  default. Only the slice's own out-of-range stages are forced off now.

## [0.6.6] - 14.12.2026

### 🐛 Fixes

- **Text in scanned JPEGs is read again in Chrome.** pdf.js 6.3 decodes JPEG
  images with `ImageDecoder` there and hands them on as a `VideoFrame`, which
  has `displayWidth`/`displayHeight` but no `width`/`height`. Copying it gave a
  canvas of size NaN, so `PdfEmbeddedImages` failed on every page with a
  scanned JPEG ("Failed to construct 'OffscreenCanvas': Value is not of type
  'unsigned long'"). The size is now read from the frame.

## [0.6.5] - 12.12.2026

### 🐛 Fixes

- **OCR word boxes come from where the model read each character.** The
  detector puts icons and bullets in the same line region as the text beside
  them, and pairing the line's words with its ink by width could not tell an
  icon from a short word: on screenshots "PM" landed on a thumbs-up icon and
  "HR" on a robot icon, so selecting or redacting one word hit another. The
  line is now read on ppu-paddle-ocr's own recognition session with its
  preprocessing and CTC decode ported (ppu-paddle-ocr 6.6.0, MIT), which keeps
  each character's position: every word takes the ink under its own
  characters, and ink nothing was read in (an icon) gets no word. The text and
  confidence are exactly ppu's. If a ppu release changes the service's shape,
  ppu reads the line and words are paired by width as before.
- **Word gaps in light text on dark screens.** Ink was "darker than the
  midpoint", so a dark background counted as ink and no gap was ever blank.
  Ink is now measured from the tone of the crop's border.
- **A space is measured against the text, not the crop.** An icon button on
  the line made the crop tall enough that "12:39 PM" read as one word.

## [0.6.4] - 12.12.2026

### 🐛 Fixes

- **Words on closely set lines get their own boxes again.** The detector's
  box for a line, grown and padded, can reach into the line above or below.
  That line's ink filled the columns where this one has its word gaps, so the
  whole line came back as a single box, with a sliver of the neighbour's
  descender in front of it holding the first word. Word gaps are now looked
  for only in the line's own rows: the block of ink the crop is centred on.
  Recognition is unchanged.
- **A sliver no longer takes a word of its own.** When the ink shows a thin
  stray span beside a line, several words may now share it with the span next
  to it, instead of the sliver taking the first word and every later word
  moving one box along.

## [0.6.3] - 12.12.2026

### 🐛 Fixes

- **OCR words no longer slide onto their neighbours' boxes.** A line is read
  whole and then cut into words at the gaps in its ink. When one gap was too
  narrow to see ("assigned to" inked as one span) and a stray span turned up
  elsewhere (a glyph cut off at the image edge), the word and span counts
  still matched, and pairing them by position put every word in between on
  the next word's box. Selecting "partner." in a viewer then selected "a".
  Words are now paired with spans by width: each word should take ink in
  proportion to its letters, so several words can share one span and one
  word can cover several, whichever fits the ink best.

## [0.6.2] - 11.11.2026

### 🐛 Fixes

- **OCR on iOS and Safari now reads text at the edge of a picture.** Padding
  often pushes a line's crop past the edge of the image, and WebKit draws
  nothing at all when part of an `ImageBitmap` source rect falls outside the
  bitmap. So `cropBox()` returned a blank crop for every upright line touching
  an edge, and that line was never recognised. The source rect is now clipped
  to the image before drawing. The part of the crop past the edge stays
  transparent, which matches what Chromium already produced.

## [0.6.1] - 06.11.2026

### 🐛 Fixes

- **Apps that bundle the library build without `libphonenumber-js` and
  `chrono-node`.** `RegexNer` imported its optional peers by name, and webpack
  and Turbopack resolve such an import at build time, so any app importing
  `@stabrise/scaledp` failed to build — "Module not found: Can't resolve
  'chrono-node'" — unless it installed both, whether or not it ever ran
  `RegexNer`. The names are now hidden from bundlers. Node and unbundled ESM
  still load installed libraries on their own; a bundled app that wants them
  passes the modules to the new `providePatternLibraries()` (per realm, so in
  the worker entry for a worker). `patternEnginesFrom()` adapts them for
  callers that pass `engines` directly.
- **OCR no longer fails with "Session mismatch" on WebGPU.** onnxruntime-web's
  WebGPU build allows one inference at a time per runtime, across every
  session, and with WebGPU the auto parallelism keeps three pages in flight.
  DBNet on one page and PaddleOCR's line-orientation model on another then ran
  at once: one failed with "Session already started", the other with "Session
  mismatch", and some runs hung. The per-session resource locks could not see
  this, since the two hold different sessions. `loadOrt()` now queues
  `InferenceSession.run()` for the whole module, which covers sessions
  ppu-paddle-ocr creates itself too. Pages still overlap everything except
  inference.

## [0.6.0] - 12.10.2026

One pipeline per document: streamed page by page, with stages switched per run,
models loaded only for the pages that need them, and configurable parallelism.

### 💥 Behaviour changes

- **`DbnetOnnxDetector` runs the picture's own shape by default**
  (`squareInput: false`). It pads to the next multiple of 32 instead of to the
  full 1280×1280 square. That is up to 4× faster on a small or wide picture
  (450 → 115 ms for a 1000×300 crop) and about 1.3× on a page. The model was
  trained on padded squares, so some boxes differ from ScaleDP's;
  `squareInput: true` restores exact parity. `bench/dbnet.bench.test.ts` times
  DBNet per provider and thread count.
- **Paddle recognition reads one line per inference** (`recBatchSize: 1`,
  was 6 in `PaddleRecognizer` and ppu's 6 in `PaddleTextRecognizer`, which
  now has the parameter too). A batch pads shorter lines to the widest, and
  ppu pads with the line's last column -- white paper -- where PaddleOCR,
  whose preprocessing the models were trained on, pads with zeros. The
  models misread that white: on the sample scans a batch of 6 garbled 8 of 22
  and 10 of 16 lines (an address read as nothing, `info@stabrise.com` as
  `YananGc`), and zero padding garbled none. A batch of 1 has no padding at
  all and is also about 20% faster (1266 vs 1551 ms single-threaded, 335 vs
  409 ms on 8 threads).
- **A stage's `init()` failure no longer throws out of `transform`.** It is
  recorded on that stage's rows like any other failure (`exception`), and the
  rest of the pipeline completes. `propagateError: true` still throws.
- **`init()` is called lazily**, just before the first row that actually reaches
  the stage, rather than before the stage's turn. A stage no row reaches never
  initialises.
- **`ensureModelFiles` ends with `ready`** after a download as well as on a cache
  hit. Engine stages instead pass `building: true`, end the download on
  `initializing`, and report `ready` once the session exists, so a model is no
  longer shown as ready while its session is still being built.
- **Concurrent loads of the same model files share one download.** Aborting one
  caller's signal stops it waiting; the shared download finishes into the cache.
- **The worker host caches stage instances, not pipelines.** Changing stages no
  longer disposes the previous ones at once. They are kept, up to
  `maxCachedStages` (default 12), and disposed least recently used first.
- **Worker results carry `contentRef` back** instead of a structured-cloned copy
  of the file on every page row, for rows that were sent by reference.
- `ScaleDpWorkerOptions.onProgress` / `onStage` receive a trailing `requestId`.

### 🚀 Features

- **`Pipeline.run`** streams by page. Once a document is split into pages, each
  page walks the remaining stages on its own. The result has the same rows in
  the same order as `transform`, which stays in Python's stage order.
  - **Events** (`onEvent`, or `pipeline.events()` as an async iterable):
    `run:start`, `stage:init`, `model:progress` (attributed to a stage),
    `stage:start` / `stage:end`, `stage:skip`, `stage:row-error`, `unit:*`,
    `barrier:wait`, `run:end`. Every page event carries
    `unit: { key, input, page, path }`.
  - **Row updates** (`onRow`): each stage's rows per page, as a delta of what the
    stage wrote, or `full`, with optional `stripBinary`.
- **Per-run stage toggles.** `StageDescriptor.id` / `enabled`, plus
  `RunOptions.enabled` by id or name. No rebuild, no reload, and a disabled
  stage never touches its model.
- **`when` conditions.** A serialisable per-row condition (`path` / `var`, `eq`,
  `in`, `gte`, …, `all` / `any` / `not`). Non-matching rows pass through
  untouched. `usableTextLayer()` (`/pdf`) is `hasUsableTextLayer` as a
  condition, so text-layer-or-OCR is one pipeline.
- **Barriers.** Stages with `scope: 'document'` (document-scope
  `NerConsistency`) wait for every page; `barrier: true` forces one.
  `PdfMergeImageText` grouped by page streams (`scope: 'group'`).
- **Parallelism, at three levels:**
  - `pagesInFlight`, with priority locks so the oldest page gets a free stage
    first. Stages declare `maxConcurrency` and the shared sessions they hold
    (`resources()`); PaddleOCR stages on one preset share a lock.
  - `StageDescriptor.runtime.executionProviders` per stage.
  - **`createScaleDpWorkerPool`** (`/worker`): pages spread over several
    workers, with barriers gathered and redistributed, and events re-keyed so
    the pool looks like one worker. On a page that is not cross-origin
    isolated this is the only CPU parallelism.
- **`resolveParallelism('auto' | 'conservative' | partial, probeEnvironment())`**
  picks workers, threads per worker, pages in flight and providers for the
  machine. `pnpm bench` measures throughput across settings and records it in
  `bench/results/`.
- **Worker:** `client.run()` returns a `RunHandle` (async iterable, `result`,
  `cancel()`). A `cancel` message bypasses the queue. `configure` resolves with
  the worker's effective environment (`numThreads`, `crossOriginIsolated`,
  `webgpu`). Progress messages are throttled.
- `planPages` on `PdfToDocument`, `PdfToImage` and `PdfEmbeddedImages`, so a
  document is split before the first PDF stage runs rather than after it has
  rendered every page.
- **PaddleOCR runs on WebGPU.** ppu catalogues its v6 models as `.ort`
  files, whose kernel table has no WebGPU NHWC convolution, so every session
  failed on WebGPU and fell back to WASM. The library now fetches the `.onnx`
  twin each `.ort` model has in the same repository (`portableModelUrl`).
  On WASM the output is bit-identical at the same speed. On WebGPU,
  recognising 26 lines takes 275 ms instead of 1945 (`v6-small`), and
  detection 60 ms instead of 442. The models download once more under their
  new URLs.
- **`DbnetOnnxDetector` `pack`** (opt-in): detects several of a page's
  pictures in one 1280×1280 inference, separated by white gutters, with the
  upscale capped at `packMaxScale`. A picture alone on its input comes out
  exactly as unpacked; pictures sharing one can read differently, since the
  network sees its neighbours.
- **`NerMerger`** (`@stabrise/scaledp`): several NER readings of a page
  merged into one, with every entity's offsets rebased onto one document by
  its boxes, as `NerConsistency` needs. An entity two readings both found
  (same span and label) is kept once, at its best score. A column a skipped
  stage never wrote counts as no entities, and one failed reading does not
  cost the page the others.
- **`DocumentDelta`** (`@stabrise/scaledp`): the boxes a later reading of a
  page added (the text-layer page merged with its pictures' text), as a
  `Document` of their own. A second NER pass then reads only what is new;
  gated with `when` on `delta.bboxes.length`, a page whose pictures added
  nothing costs one NER call. Together with `NerMerger`, this replaces
  pdf-redaction's `deltaDocument` / `mergeNerOutputs` with stages that run
  inside one pipeline.
- **Model management** (`/registry`): `pipelineModels(descriptors, { enabled })`
  lists the models a pipeline will download, merged across stages that share
  them. `modelStatus` reports which are cached and how large each is,
  `prefetchModels` downloads them ahead of time with per-model progress, and
  `evictModels` deletes them. Stages report their own models through
  `Stage.requiredModels()`. Core adds `cachedFiles()` (the cache's contents and
  sizes) and `downloadSize(spec)`. The stage modules export their spec
  builders (`yoloSpec`, `dbnetSpec`, `orientationSpec`, `presetModelSpec`), and
  `loadPreset(preset, { onProgress })` takes its own progress callback.
- **One download per origin.** Each model file is fetched under a Web Lock
  named after its cache key. The page and every worker share IndexedDB, so a
  realm that finds the lock taken waits and then reads the file from the
  cache, instead of downloading it again. Waiting realms see the download's
  progress, relayed on a `BroadcastChannel`.
- **`auth` relayed from the main thread.** `createScaleDpWorker({ auth })`
  and `createScaleDpWorkerPool({ auth })` answer the worker's token requests
  over its message channel, so a worker entry no longer needs its own copy of
  the token logic.
- `LazyLoad`, `ProgressHub`, `reportProgress` / `reportReady`: the load-once,
  progress-for-every-waiter helpers the engine stages use.
- **Benchmarks.** `pnpm bench` (throughput across workers, threads and pages in
  flight), plus per-stage benchmarks for DBNet, PaddleRecognizer and
  FitBoxesToInk under `bench/`. Results are published on the docs site's
  Benchmarks page, read straight from `bench/results/`.

### 🐛 Fixes

- **`PdfMergeImageText` no longer lets a stray reading delete real lines.** A
  detector that takes a photograph for text can read it as one letter (`c`)
  over the whole picture. Within one edit of every line beneath it, that
  letter counted as a repeat of them, and those lines were dropped. A
  covering reading much shorter than the one it covers is no longer treated
  as a repeat of it.

- **`FitBoxesToInk` no longer grows boxes into each other.** A turned box was
  fitted with no neighbour limits, so a quarter-turned word grew across a
  3 px word gap into the next one (a turned "Yamamoto" into "Freya"), and
  stacked letters into each other. Turned boxes now get the same limits as
  upright ones, measured along and across their own text. Each box also takes
  at most half the gap to its neighbour, where it used to take all of it, so
  two boxes growing towards each other can touch but not overlap. On the
  extraction-conditions benchmark page fitting used to create 17 overlapping
  pairs; it now creates none.

### ⚡ Performance

- **`FitBoxesToInk` is faster.** It reads and converts
  only the bands of the page its boxes can reach, instead of the whole page.
  Neighbours come from a spatial grid instead of comparing every pair of boxes,
  and the per-box background and contrast come from byte histograms instead of
  sorts. On a 300 DPI page with header and footer text it takes about 25 ms,
  down from 48 ms; fitting 2000 boxes takes 27 ms, down from 62 ms. Tests check
  it box for box against a straightforward all-pairs, whole-page version. New helpers: `fitRegion` and
  `fitBands`. `Luma` may now hold a region of the page (`left`, `top`).

## [0.5.0] - 06.10.2026

### 💥 Behaviour changes

These change output for existing callers with no type error to warn them.
Each has a switch that restores the previous behaviour, which is also Python
ScaleDP's.

- **`PdfMergeImageText` keeps visible words a mismatched text layer covers**
  (`@stabrise/scaledp/pdf`). New `matchText`, on by default: a covered box is
  dropped only when the box covering it reads the same words, allowing for OCR
  errors. An invisible `CONFIDENTIAL` laid over a picture of a name no longer
  erases the name. `matchText: false` restores coverage-only dropping.
- **`PdfMergeImageText` de-duplicates OCR readings against each other.** Where
  a page draws one picture over another, each was read separately and the same
  words came back twice. A reading covered by a larger one that says the same
  words is now dropped (`strategy: 'union'` still keeps everything).
- **`PdfMergeImageText` joins words OCR split apart** (`joinFragments`, on by
  default): `F` + `reya` back into `Freya`.
- **`PaddleRecognizer` and `TesseractRecognizer` read wider crops**
  (`@stabrise/scaledp/ocr`). New `endPadding: 0.3` extends each region along its
  line by 0.3 of its height, stopping at the next region, so a handwritten
  capital the detector left off is read. New `dropNested: true` skips a region
  lying mostly inside a larger one. `endPadding: 0, dropNested: false` restores
  the previous crops.
- **"No embedded images" is a skip, not a failure.** Stages downstream of a page
  with no pictures now carry `This page has no embedded images to read.`
  verbatim in `exception`, instead of wrapping it as
  `Stage: Error: Upstream stage failed: …` with a stack trace. Check it with the
  new `isSkipped(exception)`. Real upstream failures are reported as before.

On the extraction-conditions benchmark the hybrid PDF pipeline now reads 53 of
54 names in full (46 before), with no duplicated boxes.

### 🚀 Features

- **`RegexNer`** (`@stabrise/scaledp`). An engine-free stage that finds `DATE`,
  `PHONE`, `EMAIL`, `URL`, `IBAN`, `CREDIT_CARD`, `PESEL`, `SSN`, `ZIP_CODE` and
  `COUNTRY` in OCR text. Patterns match loosely and candidates are validated
  strictly: Luhn, the PESEL checksum and birth date, IBAN mod 97 and country
  length, the calendar, the SSN allocation rules. A failed check lowers the
  score rather than dropping the match; an unmistakable shape that fails
  (`1234-4567-7891-1234`, `30.02.2000`) is still reported at 0.55.
  - OCR lookalikes (`O`→`0`, `l`→`1`, `S`→`5`…) are repaired inside numbers
    without changing the text's length, so offsets still land on their boxes.
  - Stray symbols are absorbed within `maxEdits`.
  - Optional peers **`libphonenumber-js`** and **`chrono-node`** are loaded
    lazily and add phone and date readings when installed; the built-in patterns
    run without them.
  - Countries come from `Intl.DisplayNames` in any `countryLocales`, plus ISO
    3166 codes; ambiguous ones need a label such as `Nationality:`.
  - Entities carry `source: 'pattern'`, which `NerConsistency` now preserves.
- **`FuzzyRegex`** (`@stabrise/scaledp`). Approximate regular expressions in
  plain TypeScript, with per-character substitute/insert/delete costs. The
  Node `fuzzy-regex` package is a native addon and cannot run in a browser.
- **`FitBoxesToInk`** (`@stabrise/scaledp`). Grows boxes, pixel by pixel, until
  they cover the ink they belong to: a capital a detector missed, a descender, a
  text-layer box sized from font metrics. Never grows into a neighbouring box.
  Rotated boxes are fitted along their own lines.
- **`isSkipped`, `SkipError`, `upstreamError`, `NO_EMBEDDED_IMAGES`** exported
  from the root, for telling a page with nothing to read from a failure.
- **`textsAgree`, `dedupeReadings`, `joinWordFragments`** exported from
  `@stabrise/scaledp/pdf`'s merge helpers; `ibanValid`, `luhnValid`,
  `peselValid`, `ssnValid`, `dateValid`, `ISO_COUNTRIES` from the root.

### 🐛 Fixes

- **`showBoxes`** (`@stabrise/scaledp/display`) prints a rotated box's
  coordinates to one decimal instead of the full float.

## [0.4.0] - 22.09.2026

### 🚀 Features

- **A worker can hold a file instead of being sent it again**
  (`@stabrise/scaledp/worker`). `ScaleDpWorkerClient.putContent(key, bytes)`
  registers a document once; a row then carries `contentRef: key` (the column
  name is exported as `CONTENT_REF_COL`) in place of `content`, and the host
  swaps the stored buffer in. `dropContent(key)` releases it, and `dispose`
  clears everything the worker holds.

  Structured clone copies every byte of every message, so a caller running
  several pipelines over one file — read its text, find its embedded images,
  render a page — paid for the whole file on each. Per page, per pipeline. A
  20 MB, 100-page document moved roughly 6 GB through `postMessage`.

  It also defeated the document cache added in 0.3.2. That cache keys on
  `Uint8Array` identity, and structured clone produces a new array per message,
  so it missed every time and pdf.js re-parsed the file for every transform.
  Referenced content is the *same buffer object* on each one, so the cache now
  hits as intended.

  Identity remains the cache key on purpose: keying on content would mean a
  hash, and a collision would serve the wrong document — which, for the
  redaction case this library exists for, means one file's boxes over another's.

  Rows carrying `content` directly keep working unchanged.

## [0.3.2] - 22.09.2026

### 🐛 Fixes

- **PDF stages work inside a Worker** (`@stabrise/scaledp/pdf`). Every PDF stage
  threw `ReferenceError: document is not defined` in a worker as soon as
  `configure()` supplied asset URLs — which is the normal configuration, so OCR,
  rendering and embedded-image extraction all died there while working fine on
  the main thread. The library's own browser tests run in a page context, where
  `document` exists, so nothing caught it.

  The cause is in `getDocument`, not in rendering: given `cMapUrl`,
  `standardFontDataUrl` and `wasmUrl`, pdf.js derives `useWorkerFetch` by
  calling `isValidFetchUrl(url, document.baseURI)` — a bare `document`. It threw
  before a page was ever touched. `documentOptions` now passes `useWorkerFetch`
  explicitly, short-circuiting that derivation with the value pdf.js would have
  computed anyway.

  A `CanvasFactory` built on `OffscreenCanvas` is supplied alongside it, for the
  scratch canvases rendering needs (soft masks, transparency groups, patterns).
  pdf.js otherwise falls back to `DOMCanvasFactory`, which calls
  `document.createElement` for those even when the render target is supplied.

## [0.3.1] - 22.09.2026

### ⚡ Performance

- **The worker host reuses its pipeline across transforms**
  (`@stabrise/scaledp/worker`). `startScaleDpWorker` disposed and rebuilt the
  whole pipeline on every `transform` request. Every stage that owns an ONNX
  session holds it as an instance field created in `init()`, and
  `ensureModelFiles` memoises nothing, so a host driven one page at a time —
  the normal way to stream results — re-read megabytes of weights out of
  IndexedDB and built a new `InferenceSession` for *every page*. The pipeline
  is now kept whenever the incoming `StageDescriptor[]` is unchanged, and
  rebuilt (disposing the old one) when it differs. A run that throws drops the
  pipeline rather than reusing one left in an unknown state.

- **PDF stages share a parsed document** (`@stabrise/scaledp/pdf`). Each of
  `PdfToDocument`, `PdfToImage` and `PdfEmbeddedImages` called
  `getDocument()` independently and destroyed it on the way out, so reading a
  page's text, looking for embedded images and rendering it parsed the same
  file three times — and doing that per page parsed a 100-page document
  hundreds of times. They now go through `withPdfDocument`, which keeps the
  last two parsed documents.

  The cache is keyed on the identity of the `Uint8Array` a stage was given, not
  on its contents: two different files can share a length and a prefix, and
  serving the wrong document is far worse than missing the cache. A caller that
  builds a fresh array per call simply gets the previous behaviour. Entries are
  reference-counted, so a document still being read is destroyed by its last
  user rather than out from under it.

  Two helpers come with it, both on `@stabrise/scaledp/pdf`: `withPdfDocument`
  runs a callback against a loaded PDF, reusing an already-parsed one where
  possible, and `resetPdfDocuments` drops every cached document, releasing the
  pdf.js worker's copies — a host that tears its engine down between documents
  should call it.

## [0.3.0] - 22.09.2026

### 🚀 Features

- **`showBoxes` can filter its table by text** (`@stabrise/scaledp/display`). A
  new third argument, `{ search }`, adds an input above the table that hides
  rows whose `Box.text` does not contain the query, case-insensitively. It is
  **on by default** whenever more than one row is shown; pass
  `{ search: false }` to get the bare table as before. Filtering only toggles
  row visibility, so rows keep their `data-box-index` and a host's click
  handlers keep working.

### 🐛 Fixes

- **PDF text-layer boxes carry their real rotation** (`@stabrise/scaledp/pdf`).
  `PdfToDocument` used to flatten every text run to its axis-aligned bounding
  box and report `angle: 0`. For skewed text that box is far larger than the
  run, and `isRotated`/`isOnSameLine` treated it as upright. Runs now go
  through `boxFromPolygon`, the same path DBNet's polygons take, so a rotated
  run gets a tight box with its true `angle`. Word splitting walks the run
  along its real reading direction, so right-to-left, bottom-to-top and rotated
  runs split correctly.

  Output changes for rotated text only. `width` is always the longer side and
  `x`/`y` are derived from the rect's centre, per the `Box` convention, so a
  vertical run now reports about 60×12 at `angle` 90 where it used to report
  12×60 at `angle` 0. Upright text is unchanged.

- **`mergeBoxes` keeps the orientation of rotated boxes.** It used to union
  `x`/`y`/`width`/`height` as if every box were axis-aligned and reset `angle`
  to 0. `mergeOverlappingBoxes` only merges a pair once `isOnSameLine` has
  agreed the two share an angle, so flattening threw away that shared
  orientation. For a rotated box those fields do not describe its footprint
  anyway, so the union also covered the wrong rectangles. When either box is
  rotated, the merge now takes `minAreaRect` over both boxes' true corners.
  Axis-aligned pairs keep the cheap union and `angle: 0`. This departs from
  Python ScaleDP, which still resets the angle.

- **A blocked IndexedDB open now warns instead of hanging silently.** When
  another tab holds a connection across the model cache's version change, the
  open request waits with neither `onsuccess` nor `onerror` firing. A stale tab
  left over from a crash or a hard reload made model loading hang with no
  signal. An `onblocked` handler now logs a warning that names the database and
  says to close or reload the other tabs.

### 🔧 Chores

- Dev dependencies are pinned to exact versions, `ppu-paddle-ocr` moves to
  6.6.0, and a pnpm override holds `onnxruntime-web` at 1.29.0 so a transitive
  copy cannot bring in a second, mismatched runtime.

## [0.2.0] - 15.09.2026

### 🚀 Features

- **`PdfEmbeddedImages`**, a new Read stage that pulls the raster images out of a
  PDF rather than rendering the page around them. A PDF's text layer covers its
  *vector* text and nothing else, so the scanned table pasted into the middle of
  a typed page is invisible to `PdfToDocument` — while whole-page OCR reads the
  clean vector text back worse than the PDF already states it. This stage emits
  one row per image, in the PDF's own stored pixels, for any OCR stage to read
  like any other picture.

  The pixels come from the image object itself, not from cropping a render, so
  nothing is resampled twice or capped by the render DPI. That is not the same as
  *more* pixels, and the distinction matters: in `SampleWithFaceImage.pdf` the
  embedded scan is 1524px wide placed across 1981px of a page rendered at 300
  DPI — an effective 231 DPI — and rendering at 600 would interpolate rather than
  recover detail the scan never had. `placement.effectiveResolution` reports that
  number, `image.resolution` carries it onto the emitted image, and
  `minEffectiveResolution` (150) upscales anything below it before a recognizer
  trained around 300 DPI is handed a thumbnail.

  It skips what would cost a recognizer pass for nothing: images under
  `minPixels`, 1-bit stencil masks, which tint a shape and carry no readable
  pixels, and — via `minCoveringBoxes` — an image the text layer already covers,
  which is what a searchable scan is. A page with no images still comes through,
  carrying an `Image` whose `exception` says there was nothing to read, so its
  text layer is not lost downstream.

- **`PdfMergeImageText`**, the stage that puts the page back together, and the
  one stage in the library that *reduces* the row count. It maps each image's
  boxes onto the page through the placement its row carries, merges them with the
  text layer, and emits the page once.

  Where both sources describe the same words one has to win, or the page says
  everything twice. `strategy` settles it: `text-layer-wins` (the default) keeps
  the PDF's own words, `ocr-wins` is the mirror worth reaching for when a corpus
  extracts as mojibake from mis-encoded CID fonts, and `union` keeps both for
  comparing the two readings. The test is *coverage*, not IoU — a word read by
  OCR sits wholly inside the line-level box a text layer reports for the same
  words, and their IoU is small enough that an IoU test would keep both and
  double the text.

  `text` and `bboxes` come out of a single line grouping over the *merged* set,
  so the two agree and NER character offsets still map back to boxes. Grouping
  the merged set rather than each source is the point: concatenating by source
  would put a vector-text header after the OCR'd table whenever the image happens
  to sit at the top of the page. `Document.type` is `'pdf+ocr'` when an image
  contributed, `'pdf'` when the text layer answered alone.

  One image's recognizer failure is recorded and dropped rather than poisoning
  the page. `exception` is set only when nothing at all could be read, because
  `hasUsableTextLayer` and every downstream stage treat a non-empty `exception`
  as "upstream failed" — so failing the page over one bad picture would throw
  away the good text with it.

- **Every PDF stage now honours the page its row already names.** Two expanding
  PDF stages over one file used to square the row count — a five-page document
  through `PdfToDocument` and then another reader became twenty-five rows —
  because each exploded the whole document again. `pageIndexes()` hands a row
  that names a page that page and no other, so a chain reads each page once; only
  a PDF stage ever writes `pageCol`, which is what makes that the behaviour a
  chain already implied. `StageSpec.pageScoped` lets a builder tell the two kinds
  of expansion apart.

- `boxCoverage(inner, outer)`, the asymmetric companion to `boxIou`: how much of
  one box lies inside another. It is the right question whenever two producers
  describe the same words at different granularities, which is exactly when IoU
  answers the wrong one.

- **`boxOverlay()`**, an SVG that outlines boxes *over* an image rather than
  burning them into it as `ImageDrawBoxes` does, so what is highlighted can
  change as often as a reader clicks without re-encoding anything. It is authored
  in the image's own pixel coordinates and stretched by its `viewBox`, so it
  stays aligned through a resize, a zoom or a reflow with nothing to recompute
  and no listener to leak. `showBoxes` now tags each row with its box index, so a
  host can map a click back to a box without parsing cells, and `showText` takes
  `maxHeight: 'none'` to hand the cap and its scrollbars back to a caller that
  already has its own scrolling panel.

- Two more demo pipelines: **PDF text layer + scanned images**, and the same
  again behind DBNet text detection. They are the hybrid reader end to end —
  text layer, embedded images, recognizer, merge — on a page that is neither pure
  text nor pure scan.

- **`TesseractScriptDetector`**, a new stage answering "what is this page written
  in?" before you commit to a recognition model. Reading a Cyrillic page with a
  Latin model does not produce worse text, it produces plausible Latin nonsense,
  and nothing downstream can tell. The OSD model was already in the library as
  `detectScript()`, but only as a function: not in the registry, not in the
  builder, not in a saved pipeline, and with no test or documentation. It is now
  a stage in the Detect group, writing a `ScriptOutput` column carrying the
  script, Tesseract's OSD score, the page rotation OSD returns in the same pass,
  and — via `presetsForScript()` — the ids of the PaddleOCR presets that can read
  the result.

  Two things it deliberately does not do. It never infers the script from
  recognised text: the wrong model garbles the text, so a script guessed from it
  would be wrong exactly when it matters. And an unidentified script is written
  as an empty `script` with an **empty `exception`** — OSD needs a reasonable
  amount of text, and a blank page is an answer, not a failure.

  `script_confidence` is Tesseract's own unbounded score, typically 1–20, not a
  0–1 confidence like every other `scoreThreshold` here; the parameter is
  documented and bounded accordingly.

- **Paddle word boxes now cost nothing in text quality.** Word-level output used
  to cut each line at its ink gaps and recognise every word on its own, and the
  text was measurably worse for it: PP-OCR's recogniser is a CTC model trained on
  full text lines, and a three-character crop stretched to its fixed input height
  is nothing like what it saw in training — it also threw away the line context
  the model's accuracy comes from.

  The order is now reversed. The line is read **whole**, at full context, and the
  words are split out of what came back. On a real page the word-level text is
  now character-for-character the line-level text, where before it dropped
  characters — `https:/stabrise.com/scaledp/` became `https://stabrise.com/scaledp/`.
  It is cheaper too: one inference per line instead of one per word.

  Splitting reconciles the words the model reported with the ink gaps a vertical
  projection finds. Equal counts zip together. Where they disagree the ink decides
  how many boxes there are and the text decides what is in them, so no box is
  invented: more spans than words merges adjacent spans smallest-gap-first, and
  more words than spans joins the extra words back onto the span they fall on.
  That second case matters more than it sounds — on a signature the model emits a
  scatter of single letters for one continuous stroke, and cutting the span up to
  match produced a row of boxes with identical widths and heights, which is the
  character count drawn as a rectangle rather than measured geometry. On the
  sample page it was 10 of the 15 short boxes, and word-level output went from 63
  boxes to 53 with the text unchanged.

  Each word carries its line's score — the model scored the line, not its parts.

  `spaceRecovery` stays **off**, and the word split does not need it: ppu already
  places inter-word spaces from the decode's own geometry, against the median
  inter-character gap. `spaceRecovery` is a separate pass that inserts a space
  wherever the space class scores above `0.001` — a threshold nearly every
  timestep clears on small or noisy text, which turns a line into
  `s e n s i t i v e`. Its help text now says so.

- **`PaddleTextRecognizer` returns word boxes**, like every other recognizer here
  — it was the only one stuck at line level. `boxLevel` and `wordGapRatio` join
  it, sharing `PaddleRecognizer`'s machinery, which now lives in
  `src/ocr/paddle-words.ts` so identical pixels give identical words whichever
  detector found the line.

  **This changes the stage's default output.** `boxLevel` defaults to `'word'`,
  matching `TesseractOcr`, `TesseractRecognizer` and `PaddleRecognizer`;
  `boxLevel: 'region'` is the previous behaviour, and remains the right choice
  for a script that does not separate words with spaces. `strategy` applies to
  `'region'` only — the word path runs its own detection pass — and its help text
  now says so.

- **`NerConsistency` can leave the model's own tags alone.** Its resolution pass
  writes the winning label over every occurrence, the one the model read
  differently included — which is what makes a document consistent, and
  occasionally not what you want. `overrideModelLabels: false` treats the model's
  judgement as final wherever it made one, so propagation only fills spans the
  model left untagged and the stage never changes a tag, only adds them. Worth it
  when the same string genuinely means different things in different places — a
  surname that is also a city. Defaults to `true`, so nothing changes unless you
  ask.

- Two new demo pipelines built on the above: **Paddle OCR (model from the page)**,
  and **PII Detection with Paddle OCR (model from the page)** — the latter with no
  separate text detector at all, so PP-OCR finds its own regions and only the
  *model* follows the script. That is the shape for a document whose language you
  do not know before you run it, which is exactly when a wrong recognition model
  hands GLiNER noise to score.

- **`presetCol` on the PaddleOCR stages: the model can follow the page.** `preset`
  is fixed when the pipeline is built, which is the wrong shape for a document
  whose language you do not know in advance, or one that changes language partway
  through — no single preset reads both halves. `PaddleTextDetector`,
  `PaddleTextRecognizer` and `PaddleRecognizer` now accept `presetCol`, a column
  to take the model from per row. Point it at a `TesseractScriptDetector` column
  and each page is read by a model that can read it.

  `preset` stays as the fallback, so a page OSD could not classify is still read
  rather than skipped, and a column holding a bare preset id works too — the
  choice does not have to come from OSD. Sessions are already cached per preset,
  so a document that swings between scripts loads each model once.

  Left off by default: an empty `presetCol` pins the model exactly as before.

- **The tesseract.js asset paths are configurable.** `detectScript()` was the one
  place in the library that read no paths from `configure()`, silently pulling
  its worker, its core and `osd.traineddata.gz` from a public CDN. `tesseract`
  config now takes `osdWorkerPath`, `osdCorePath`, `osdLangPath` and `osdGzip`
  (the last because a self-hosted directory usually serves plain
  `.traineddata`). Unset keys leave tesseract.js on its own defaults, and
  changing any of them rebuilds the worker on the next detection rather than
  serving a stale one.

  `detectOsd()` is exported alongside `detectScript()` for the raw reading,
  orientation included. `detectScript()` and `suggestPresets()` are unchanged.

- **One colour per entity group, and colours that are actually different.**
  `ImageDrawBoxes` already coloured by group when `color` was unset, but the
  colour was a hash of the group name — and over the label sets these models
  emit, that gave `phone_number` and `date` the *same* hue and put `person` one
  degree from `ip_address`. Any hash over that many labels collides; it is the
  birthday problem, not a bad multiplier. Every group the library's models emit
  now has a hue assigned by hand, spaced 18° from its neighbours, with names for
  one concept (`phone` / `phone_number`) sharing one on purpose. An unlisted
  group still falls back to the hash, so a label nobody anticipated still works.
  `visualizeNer` calls the same function, so the boxes on the image and the
  highlights in the text agree. The demo's PII presets now leave `color` unset.

- `ImageDrawBoxes` defaults `textSize` to **24**, up from 12. The labels are
  drawn onto page images rendered at 200-300 DPI, where 12px was too small to
  read at the size a page is actually viewed.

- **`NerConsistency`**, a new engine-free stage that makes NER output consistent.
  A model scores each mention on its own, so the same name is tagged in the body
  and missed in a heading set in caps, missed again in a table, missed a third
  time because OCR broke it across a line. For redaction that is a correctness
  problem: the occurrence you missed leaks what the others hid.

  The stage pools the entities already found into a vocabulary of strings and
  re-tags every occurrence of them. Matching folds case and collapses runs of
  whitespace — so `JOHN`⏎`SMITH` matches `John Smith` — and requires word
  boundaries, so `Ann` does not match inside `Announcement`. Where two phrases
  overlap the longer one wins.

  - `scope` (default `'document'`) pools across every row, so a name found on
    page 1 is tagged on page 7. `'row'` keeps pages independent.
  - `minLength` (default `3`) and `minScore` (default `0`) bound what is allowed
    to propagate; raise `minScore` to propagate only from confident finds.
  - `resolveConflicts` (default `true`) settles a string tagged two ways on its
    best-scoring label everywhere, so the document ends up consistent rather
    than merely more complete.
  - `Entity` gains an optional `source: 'model' | 'propagated'`, which
    `ImageDrawBoxes` can render like any other field. The field is additive;
    producers that do not track provenance leave it unset.

  It only ever adds: a model span that is not a whole word — `Smith` inside
  `Smithson` — is kept as it was rather than filtered out.

- Both crop-based recognizers now return **one box per word by default**, so
  swapping engines does not change how finely a page comes back.
  - `TesseractRecognizer`'s `boxLevel` default moves from `'region'` to
    `'word'`. The word boxes were always available; only the default changed.
  - `PaddleRecognizer` gains the same `boxLevel` parameter. PaddleOCR reads a
    crop into one undivided string with no geometry inside it, so word boxes
    come from cutting the crop *before* reading it: a vertical projection of the
    ink finds the blank column runs, any run at least `wordGapRatio` of the
    crop's height wide is treated as a space, and each word between them is
    recognised on its own. Every box is therefore measured, not estimated, and
    each word carries its own text and confidence.
  - New `wordGapRatio` (default `0.15`). Measured across 18-64px text, letter
    gaps stay under 0.1 of the crop's height while word spaces land at
    0.20-0.23, so the two separate cleanly at every size.
  - Word boxes are trimmed to the rows a word actually inks, so a word narrower
    than its line is tall is not reported as a 90-degree rotation of itself.
  - `'region'` keeps the previous behaviour, and remains the right choice for
    scripts that do not separate words with spaces.

- `gliner-pii-edge` (`knowledgator/gliner-pii-edge-v1.0`, ~181 MB), the smallest
  model in the catalogue and the only one served at full precision. It needed a
  second decoder: its `span_mode` is `token_level`, so its logits are
  `[batch, words, labels, 3]` — a start, an end and an "inside" score per word
  per label — rather than one score per enumerated span. `decodeTokenSpans`
  assembles a span from a start paired with a later end whose whole interior
  also scores, and takes the weakest of the three as the span's score.
  `span_mode` in the model's config picks the decoder.
- Three more GLiNER models from the Hub, all `markerV0` GLiNER1 like the
  existing ones and all verified end to end: `gliner-medium`
  (`onnx-community/gliner_medium-v2.1`, ~392 MB), `gliner-medium-news`
  (news-tuned, ~392 MB) and `gliner-multi` (`gliner_multi-v2.1`, ~580 MB). Only
  `gliner-multi-pii` is PII-tuned; the rest are general NER that GLiNER's
  zero-shot labelling still points at the PII label set.

### 🐛 Fixes

- Entities found in the text but drawn nowhere on the page. `buildCharToBoxMap`
  walked `bboxes` in the detector's order with a forward-only cursor, but
  `keepFormatting` lays the text out in *reading* order — clustered by `y`, then
  sorted by `x`. Every box the detector happened to find out of order sat behind
  the cursor, was skipped, and left its characters mapped to no box at all, so
  the entity came back with an empty `boxes` array. The scan still prefers a
  match ahead of the cursor, which is what keeps a string repeated in a header
  and a footer attached to the right box, but now falls back to any unclaimed
  occurrence rather than giving up. Affects `GlinerNer` on any page whose
  detection order is not its reading order.

- **A failing model cache took the model down with it.** `ensureModelFiles`
  awaited the IndexedDB write with nothing catching it, so a store that refused
  the write — a full quota above all, but also a private window or a database
  held at a version this build does not know — rejected the whole call. The
  weights had already downloaded successfully; they were then thrown away and
  the stage failed. Worse, nothing was ever cached, so the next run downloaded
  them again and failed again. Every cache read and write is now best-effort:
  on failure it warns once, names the reason, and carries on with the bytes in
  hand. A browser test holds the database at a future version to prove a model
  still loads through it.
- Ask for persistent storage in the demo, via the new `requestPersistentStorage()`.
  Cached weights run to hundreds of megabytes, which makes the origin the first
  thing a browser evicts under disk pressure; "best effort" storage is exactly
  the wrong default for it.
- **Cache a downloaded model as a Blob rather than an ArrayBuffer.** Chrome
  structured-clones an ArrayBuffer into the IndexedDB value payload, so writing
  one meant a second full copy of the weights in the renderer at commit time --
  on top of the copy the caller already holds and whatever onnxruntime-web then
  allocates. On a several-hundred-megabyte model that is enough to lose the tab
  immediately after a download that had just finished. A large Blob is kept in
  disk-backed storage and referenced instead, and the bytes are never assembled
  into one JS-side buffer before the write. Entries left by an older build are
  still read.

- **`GlinerNer` found nothing at all.** Every model in the catalogue was served
  as 8-bit weights, and 8-bit quantization of these DeBERTa-backed GLiNER models
  wrecks their score calibration rather than merely blunting it. The spans
  decoded correctly; their scores just collapsed below the default `threshold`
  of 0.5, so the stage filtered every entity out and returned an empty result
  rather than an error. On one sentence the default model scored `person`,
  `account_number` and `date` at 1.00 / 0.99 / 1.00 in fp16 and fp32, but
  0.38 / 0.37 / 0.16 in int8; `gliner_medium-v2.1` at int8 was worse still —
  fourteen spurious spans, none above 0.05. The catalogue now serves fp16
  throughout, which matches fp32 exactly for roughly 1.7x the download. A unit
  test keeps 8-bit weights out of the public catalogue.

### 📚 Documentation

- Stage pages for `PdfEmbeddedImages` and `PdfMergeImageText`, and a recipe — *A
  PDF's text layer and its scanned images* — for the page that is neither pure
  text nor pure scan, which is most of them. The usual advice, deciding per page
  whether to trust the text layer or to OCR the whole raster, gets that page
  wrong both ways.
- The demo's boxes table is clickable: picking a row outlines that box on the
  page beside it, drawn over the image rather than into it, so the picture stays
  whatever the pipeline produced. Picking is offered only where the boxes are in
  the page's own coordinates — a gathered list's items belong to the picture
  their row was cut from, and outlining those on the page would point confidently
  at the wrong place.
- The demo's runtime strip is now a pair of controls. The execution provider can
  be set to auto, WebGPU or WASM, and switching it drops the engines cached
  against the old one so the next run rebuilds on the new one — no reload.
  Multithreading has its own toggle and a thread count — `auto`, or any number
  up to what the machine reports — showing what it resolves to and saying
  plainly when the page is not cross-origin isolated and threads are therefore
  unavailable. `auto` leaves a core for the interface and caps at 4; an explicit
  count is passed through as given. Changing either offers a reload rather than
  pretending: `env.wasm.numThreads` is read when onnxruntime-web starts its WASM
  runtime, and there is no way to restart it inside a page.
- The demo's starter pipelines are now Tesseract OCR, Paddle OCR, each of those
  again behind DBNet text detection, and a PII detection preset for each engine.
  The two PII presets are the same shape and differ only in which recognizer
  reads the page, so they compare directly. Both Paddle-behind-detection presets
  enable `detectLineOrientation`, matching what the Tesseract ones do by default.
- The demo's model dropdowns mark the entries already in this browser with a
  tick, so the cost of a choice is visible before making it. The set is
  re-probed after each run, when one more of them has just become cached.

## [0.1.1] - 29.08.2026

### 🚀 Features

- Added [`PaddleRecognizer`](https://scaledp-ts.stabrise.com/docs/stages/recognise/paddle-recognizer)
  to `@stabrise/scaledp/ocr` — PaddleOCR recognition over the boxes a *separate*
  detector found, the PP-OCR counterpart to `TesseractRecognizer`. Reads
  `[image, boxes]` and writes a `Document`, so `DbnetOnnxDetector`,
  `YoloOnnxDetector` or `PaddleTextDetector` can now feed PP-OCR. `PaddleTextRecognizer`
  detects internally in one pass and still ignores any detector's boxes.
  - Each box is cropped and straightened before reading, so a rotated region is
    read level rather than as its axis-aligned envelope. The box that comes back
    is the detector's own, angle included, carrying the recognised text and score.
  - Crops are stacked onto a sheet canvas and read in one batched call.
    PaddleOCR only batches within a single call and cuts its crops from one
    canvas, so a forty-line page costs a handful of inferences rather than forty.
  - Only the recognition model and character dictionary are downloaded — never
    the detection half of the preset. Cache keys are shared with
    `PaddleTextDetector` and `PaddleTextRecognizer`, so a pipeline using both
    pays for each file once.
  - No `strategy` parameter: `'per-line'` and `'cross-line'` merge boxes before
    reading them, and the contract here is one result per box handed in.
  - `detectLineOrientation` defaults to `false`, unlike `TesseractRecognizer`.
    PaddleOCR already turns crops markedly taller than wide, so only the 180°
    case is missing, and catching it costs a separate ~9 MB model.
- `@stabrise/scaledp/ocr` gained `getPaddleRecognizer()` for building a
  recognition-only service directly, with the `PaddleRecognitionService` and
  `PaddleRecognizerOptions` types.
- `createSession()` gained an opt-in `fallbackToWasm`, plus the exported
  `wasmFallbackProviders()` behind it. WebGPU rewrites convolutions into its
  `com.ms.internal.nhwc` domain and fails at *session creation* on a graph it has
  no kernel for — PP-OCR's recognition model among them. The recognition session
  opts in, matching what `PaddleOcrService` already did internally. Off by
  default, so a genuinely misconfigured provider still fails loudly.
- `validatePreset()` moved to `@stabrise/scaledp/ocr` `presets` and is now
  exported, alongside `isKnownPreset()`.
- `rotate180()` is now exported from the core image helpers, having been private
  to the Tesseract recognizer.

### 💥 Breaking

- Renamed the two PaddleOCR defaults constants to match their stage class names,
  freeing `PADDLE_RECOGNIZER_DEFAULTS` for the new stage:
  - `PADDLE_DETECTOR_DEFAULTS` → `PADDLE_TEXT_DETECTOR_DEFAULTS`
  - `PADDLE_RECOGNIZER_DEFAULTS` → `PADDLE_TEXT_RECOGNIZER_DEFAULTS`

  `PADDLE_RECOGNIZER_DEFAULTS` still exists but now belongs to `PaddleRecognizer`
  and has a different shape — it carries `inputCols` and no `strategy`. Code
  importing it for `PaddleTextRecognizer` will not silently misbehave, but it
  will not type-check either. No stage `type` string changed, so saved pipeline
  descriptors are unaffected.

### 📚 Documentation

- New stage page for `PaddleRecognizer`, with its parameter table generated from
  the stage registry as usual.
- The installation peer table, the Python porting map, the stage index, and the
  `PaddleTextDetector` / `TesseractRecognizer` / `TesseractOcr` pages now point
  at the new stage.
- The demo gained a "Detect, then read with PaddleOCR" preset beside the existing
  Tesseract one.

## [0.1.0] - 29.08.2026

Initial release.
