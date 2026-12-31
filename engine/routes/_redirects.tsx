/* Keep published blog bookmarks and feed subscriptions on the canonical notes routes. */
import type { site_model } from "../load/model.ts"

export function redirects_file(model: site_model): string {
    const prefixes = Object.keys(model.config.languages).map(lang => lang === model.config.default_language ? "" : `/${lang}`)
    return [
        "/work/*   /work/index.html   200",
        ...prefixes.flatMap(prefix => ["blog", "blogs"].flatMap(legacy => [
            `${prefix}/${legacy}   ${prefix}/notes   301`,
            `${prefix}/${legacy}/*   ${prefix}/notes/:splat   301`,
        ])),
        ""
    ].join("\n")
}
