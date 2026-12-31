/** Built-in book geometry, included only for a selected book print layout. */
export function book_print_css(size = "a5"): string {
    const paper = ({ a4: "A4", a5: "A5", letter: "letter", legal: "legal" } as Record<string, string>)[size.toLowerCase()] ?? "A5"
    return `
@page { size: ${paper}; margin: 17mm 15mm 19mm; @bottom-center { content: counter(page); font: 9pt Georgia, serif; } }
html:has(.note_book), body:has(.note_book) { height: auto !important; min-height: 0 !important; overflow: visible !important; background: white !important; color: black !important; scroll-snap-type: none !important; }
body:has(.note_book) { margin: 0 !important; padding: 0 !important; }
body:has(.note_book)::before, body:has(.note_book)::after { display: none !important; }
body:has(.note_book) > :not(main), body:has(.note_book) > main > :not(.note_book) { display: none !important; }
body:has(.note_book) > main, .note_book { display: block !important; position: static !important; width: auto !important; max-width: none !important; height: auto !important; min-height: 0 !important; overflow: visible !important; margin: 0 !important; padding: 0 !important; }
.note_book { font: 11pt/1.5 var(--book-font, Georgia), serif !important; overflow-wrap: anywhere; }
.note_book, .note_book * { color: black !important; background: transparent !important; text-shadow: none !important; box-shadow: none !important; animation: none !important; transition: none !important; }
.note_book header, .note_book nav, .note_book section, .book_prose { display: block !important; position: static !important; height: auto !important; overflow: visible !important; }
.note_book h1 { font: bold 24pt/1.2 var(--book-font, Georgia), serif !important; margin: 0 0 1em !important; }
.note_book h2 { font: bold 18pt/1.3 var(--book-font, Georgia), serif !important; margin: 1em 0 !important; break-after: avoid; }
.note_book h3, .note_book h4, .note_book h5, .note_book h6 { break-after: avoid; margin: 1em 0 .5em !important; }
.book_cover { padding-top: 25mm !important; }
.book_contents, .book_chapter { break-before: page; }
.note_book p { margin: .6em 0 !important; orphans: 3; widows: 3; }
.note_book ol, .note_book ul { display: block !important; margin: .7em 0 !important; padding-left: 1.6em !important; }
.note_book ol { list-style: decimal outside !important; }
.note_book ul { list-style: disc outside !important; }
.note_book li { display: list-item !important; }
.note_book pre { display: block !important; font: 9pt/1.4 monospace !important; white-space: pre-wrap; overflow-wrap: anywhere; border: 1px solid #aaa; padding: .6em !important; }
.note_book code { font-family: monospace !important; }
.note_book img { display: block; max-width: 100%; max-height: 170mm; object-fit: contain; }
.note_book figure { margin: 1em 0 !important; break-inside: avoid; }
.note_book table { border-collapse: collapse; width: 100%; }
.note_book th, .note_book td { border: 1px solid #aaa; padding: .3em; }
.book_chapter_number, .book_source { font-size: 9pt; }
.note_book a { text-decoration: underline; }
`
}
