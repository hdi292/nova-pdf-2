# Security Summary

- **Reviewed Files**: 58 (52 modules in `src/` plus configuration, headers, and Firestore security rules)
- **Issues Resolved**: 5 verified issues across HTML/CSS sanitization, archive & office file handling, CSV export escaping, and download/metadata encoding

### Issues Resolved

| # | Area | Risk Impact | Summary of Fix | Files Changed |
| --- | --- | --- | --- | --- |
| 1 | HTML & CSS fragment sanitization | Crafted HTML input or DOCX-extracted markup could use CSS escape sequences, HTML comments, `srcset`/`ping` attributes, global DOM name collisions, or external `url(...)`/`image-set(...)` references inside `<style>` or `style=""` to leak data or confuse parser rules before rendering. | Expanded blocked tags/attributes (`basefont`, `bgsound`, `title`, `plaintext`, `xmp`, `listing`, `isindex`, `marquee`, `portal`, `slot`, `srcset`, `ping`, `srcdoc`, `xmlns`), stripped comment nodes, blocked clobbering `id`/`name` values, canonicalized CSS comments and hex/backslash escapes before rule matching, and restricted CSS `url(...)`/`image-set(...)` exclusively to inline raster `data:image/*` images. | `src/lib/sanitizeHtml.ts` |
| 2 | Office archive decompression & slide media loading | Oversized or deeply packed `.docx`/`.xlsx`/`.pptx` archives could exhaust browser memory on decompression, and `.pptx` media entries could embed active `.svg` or spoofed image MIME types as `blob:` URLs inside slide rendering. | Added pre-decompression size bounds (`80 MB` file cap), centralized `assertSafeZipArchive` entry/uncompressed byte limits, and added `isSafeRasterMediaBytes` magic-byte checks (PNG, JPEG, GIF, WEBP, BMP) that reject SVG/SVGZ and mismatched files before creating `blob:` URLs. | `src/lib/sanitizeHtml.ts`, `src/components/tools/OfficeAndArchiveTools.tsx` |
| 3 | Spreadsheet parsing & sparse-column freezes | Third-party spreadsheet parsing carries known prototype-key and sparse-sheet risks; huge CSV files or maliciously crafted sheet names/dimensions could stall the tab or touch prototype properties. | Routed `.csv` inputs through a bounded native CSV parser (`parseCsvBounded`), ran preflight ZIP checks on `.xlsx`/`.xlsm`, filtered `__proto__`/`constructor`/`prototype` sheet keys, disabled `cellHTML`, and capped sheets (`25`), rows (`1500`), and columns (`80`). | `src/components/tools/OfficeAndArchiveTools.tsx` |
| 4 | CSV spreadsheet formula injection | Extracted PDF tables or document metadata containing cells starting with `=`, `+`, `-`, `@`, tab, or carriage return could execute as formulas when opened in Excel or Google Sheets. | Added `escapeCsvCell` to quote cells and prefix formula-triggering values (including after leading whitespace) with an apostrophe, replacing ad-hoc CSV string formatting across export tools. | `src/lib/sanitizeHtml.ts`, `src/components/tools/AiTools.tsx`, `src/components/tools/GrowthTools.tsx` |
| 5 | Download filename, JSON-LD, & partial HTML escaping | Crafted filenames with path/bidi-override characters, unescaped quote characters in HTML fragments, or `<`/`>` sequences in dynamic JSON-LD `<script>` tags could misrepresent saved filenames or break out of attribute/script contexts. | Centralized 5-character HTML escaping (`&`, `<`, `>`, `"`, `'`) across all HTML generators, added `sanitizeDownloadFilename` inside `downloadBlob`, and escaped `<`, `>`, and `&` inside JSON-LD output. | `src/lib/sanitizeHtml.ts`, `src/lib/pdf.ts`, `src/lib/seo.ts`, `src/components/tools/ConvertTools.tsx`, `src/components/tools/TranslateTool.tsx`, `src/components/tools/GrowthTools.tsx` |

### Safeguards Verified

| Guard | Location | Verification Status |
| --- | --- | --- |
| Local-only PDF processing & outbound upload guard | `src/lib/privacyGuard.ts`, `src/components/tools/TranslateTool.tsx` | Verified: outbound requests are strictly allowlisted (fonts/translation plain text only), rejecting document payloads or unexpected hosts. |
| PDF password protection & unlock verification | `src/lib/pdf.ts`, `src/components/tools/SecurityTools.tsx` | Verified: `protect-pdf` uses PBKDF2-SHA256 (`100,000` iterations) + AES-256-GCM encryption and `unlock-pdf` validates passwords against encrypted envelopes before opening. |
| Sandboxed HTML preview output | `src/components/ResultPreview.tsx` | Verified: generated HTML outputs preview inside `<iframe sandbox="" ... srcDoc={...}>` with scripts and same-origin privileges disabled. |
| Firebase Auth & Firestore data isolation | `firestore.rules`, `src/contexts/AuthContext.tsx` | Verified: default-deny rules require authenticated verified users, bind reads/writes strictly to `request.auth.uid`, disable collection listing, validate schema keys and types, and verify HTTPS avatar URLs. |
| Client-side file upload sizing & security headers | `src/components/FileDrop.tsx`, `vercel.json`, `public/_headers` | Verified: uploads enforce browser memory caps (`150 MB`) and deploy security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS). |
| Dependency audit triage | `package.json`, `bun.lock` | Verified: `image-size` (via `pptxgenjs`) receives only internal JPEG data URLs generated from PDF canvases; `glob`/`minimatch` run strictly at Vite PWA build time; `xlsx` has no newer upstream registry release and is mitigated via native CSV parsing, ZIP preflight bounds, sheet-key filtering, and dimension caps. |

---

## PoC Verification

### 1. Bypass-Resistant HTML & CSS Sanitization (`src/lib/sanitizeHtml.ts`)
- **Scenario**: User pastes obfuscated markup into the HTML-to-PDF preview editor (e.g., `<div style="background: u\72l('https://attacker.invalid/track')">`, `<style>/*bypass*/@import url(https://attacker.invalid);</style>`, `<img srcset="https://attacker.invalid 1x">`, `<a id="location" target="_blank">`, or `<!-- <script> -->`).
- **Trace**:
  1. `ConvertTools.tsx:167` calls `sanitizeHtmlFragment(htmlInput, { allowStyle: true })`.
  2. `sanitizeHtml.ts:176-189` parses the markup and strips all HTML comment nodes (`NodeFilter.SHOW_COMMENT`).
  3. `sanitizeHtml.ts:192-220` deletes `<script>` / dangerous elements (`DANGEROUS_ELEMENTS`), drops `srcset`, `ping`, `srcdoc`, `xmlns`, and `on*` event attributes, and strips `id`/`name` values colliding with browser globals (`CLOBBER_PROPS`).
  4. `sanitizeHtml.ts:101-133` & `161-167` decode CSS comments (`/*...*/`) and CSS hex/backslash escapes via `normalizeCssForInspection`, remove `@import`/`@namespace`/`@charset`/`expression(...)`/`behavior`/`-moz-binding`, neutralize `image-set(...)`, and rewrite `url(...)` via `sanitizeCssUrlReferences` so anything other than a valid `data:image/(png|jpeg|jpg|webp|gif);base64,...` URI becomes `none`.
  5. `sanitizeHtml.ts:243-245` forces `rel="noopener noreferrer"` on `<a target=...>`.
- **Outcome**: **Fix Verified** — obfuscated CSS exfiltration, escaped `@import` rules, `srcset` leaks, and DOM global clobbering attributes are stripped before the fragment enters the DOM.

### 2. Archive Decompression & PPTX Raster Media Validation (`src/components/tools/OfficeAndArchiveTools.tsx`)
- **Scenario**: User uploads an oversized `.docx`/`.pptx` archive or a crafted `.pptx` whose slide relationship points to `ppt/media/evil.svg` or a binary renamed `.png` containing HTML/script bytes.
- **Trace**:
  1. `OfficeAndArchiveTools.tsx:388-396` (Word) and `562-566` (PowerPoint) enforce `file.size <= MAX_OFFICE_FILE_BYTES` (`80 MB`) and pass the loaded `JSZip` archive to `assertSafeZipArchive` (`src/lib/sanitizeHtml.ts:277-297`), aborting if entry count exceeds `2500` or total uncompressed size exceeds `160 MB`.
  2. When resolving PowerPoint slide relationships (`OfficeAndArchiveTools.tsx:611-622`), `resolveSafeZipEntryPath('ppt/slides', target)` prevents directory traversal outside `ppt/`.
  3. `isSafeRasterMediaBytes(resolved, rawImgBytes)` (`src/lib/sanitizeHtml.ts:299-345`) explicitly rejects `.svg`/`.svgz` and checks binary magic bytes (PNG, JPEG, GIF, WEBP, BMP) before constructing any `Blob` or `URL.createObjectURL`.
- **Outcome**: **Fix Verified** — decompression bombs, zip traversal targets, SVG scripts, and spoofed image blobs cannot be instantiated.

### 3. Bounded Spreadsheet Parsing & Native CSV Path (`src/components/tools/OfficeAndArchiveTools.tsx`)
- **Scenario**: User uploads a `.csv` file with tens of thousands of rows or a `.xlsx` workbook naming a sheet `__proto__` or defining sparse columns up to `XFD`.
- **Trace**:
  1. `parseSpreadsheetSafe` (`OfficeAndArchiveTools.tsx:95-125`) checks `MAX_OFFICE_FILE_BYTES`, routes `.csv` directly to `parseCsvBounded` (`OfficeAndArchiveTools.tsx:45-88`, capped at `5 MB`, `1500` rows, `80` columns) so `xlsx` never parses CSV strings.
  2. For `.xlsx`/`.xlsm`, `assertSafeZipArchive` pre-validates the container before invoking `XLSX.read(buf, { type: 'array', cellHTML: false, sheetRows: MAX_EXCEL_ROWS })`.
  3. `OfficeAndArchiveTools.tsx:112-123` filters out `FORBIDDEN_KEYS` (`__proto__`, `constructor`, `prototype`), caps sheets at `25`, checks `Object.prototype.hasOwnProperty.call(wb.Sheets, name)`, and truncates extracted arrays to `MAX_EXCEL_ROWS` x `MAX_EXCEL_COLS`.
- **Outcome**: **Fix Verified** — CSV inputs bypass third-party parsing completely, prototype property names cannot be indexed, and sparse workbooks cannot hang rendering.

### 4. CSV Formula Neutralization (`src/components/tools/AiTools.tsx`, `src/components/tools/GrowthTools.tsx`)
- **Scenario**: Extracted PDF table cells or PDF document metadata (e.g., Author/Title) begin with `=HYPERLINK(...)`, ` =1+1`, `+cmd|...`, `-2+3`, `@SUM(...)`, or `\t=1+1`, then the user exports a `.csv` report.
- **Trace**:
  1. `AiTools.tsx:186-192` (`exportTablesCsv`) passes every cell through `escapeCsvCell(c)`.
  2. `GrowthTools.tsx:651-656` (`exportStatsReport`) passes every metric key and metadata value through `escapeCsvCell(k)` and `escapeCsvCell(v)`.
  3. `escapeCsvCell` (`src/lib/sanitizeHtml.ts:79-86`) matches `/^[\s]*[=+\-@\t\r]/`, prepends `'` to force literal text evaluation, and doubles internal double quotes inside `"..."`.
- **Outcome**: **Fix Verified** — spreadsheet applications treat exported cells strictly as inert text values rather than executable formulas.

### 5. Filename, Metadata Script, and Attribute Encoding (`src/lib/pdf.ts`, `src/lib/seo.ts`, `src/components/tools/ConvertTools.tsx`, `src/components/tools/TranslateTool.tsx`)
- **Scenario**: User exports a file whose source name contains Unicode bidirectional overrides (`\u202E`), slashes, or quotes, or views translated/HTML-converted output containing `"`, `'`, `</script>`, or `<`.
- **Trace**:
  1. `downloadBlob` (`src/lib/pdf.ts:29`) assigns `a.download = sanitizeDownloadFilename(filename)`, stripping control characters, slashes, and Unicode bidi overrides (`\u202A-\u202E`, `\u2066-\u2069`) via `src/lib/sanitizeHtml.ts:88-95`.
  2. `applyPageSeo` (`src/lib/seo.ts:150-153`) escapes `<`, `>`, and `&` (`\u003c`, `\u003e`, `\u0026`) in serialized JSON-LD before assigning `script.textContent`.
  3. `ConvertTools.tsx`, `TranslateTool.tsx`, `GrowthTools.tsx`, and `OfficeAndArchiveTools.tsx` all import and apply centralized 5-character `escapeHtml` (`&`, `<`, `>`, `"`, `'`) from `src/lib/sanitizeHtml.ts:70-77`.
- **Outcome**: **Fix Verified** — filenames, JSON-LD blocks, and interpolated HTML segments are consistently escaped.
