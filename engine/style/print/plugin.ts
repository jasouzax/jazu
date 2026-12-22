/* Page geometry for plugin print layouts: only the plugin's article prints; its authored <print> styles follow. */
export function plugin_print_css(size = "a4"): string {
    const paper = ({ a4: "A4", a5: "A5", letter: "letter", legal: "legal" } as Record<string, string>)[size.toLowerCase()] ?? "A4"
    return `
@page { size: ${paper}; margin: 15mm; }
html:has(.plugin_print), body:has(.plugin_print) { height: auto !important; min-height: 0 !important; overflow: visible !important; background: white !important; color: black !important; scroll-snap-type: none !important; }
body:has(.plugin_print) { margin: 0 !important; padding: 0 !important; }
body:has(.plugin_print)::before, body:has(.plugin_print)::after, body:has(.plugin_print) > :not(main), body:has(.plugin_print) > main > :not(.plugin_print) { display: none !important; }
body:has(.plugin_print) > main, .plugin_print { display: block !important; position: static !important; width: auto !important; max-width: none !important; height: auto !important; overflow: visible !important; margin: 0 !important; padding: 0 !important; }
.plugin_print { font: 11pt/1.4 Arial, sans-serif; overflow-wrap: anywhere; }
`
}
