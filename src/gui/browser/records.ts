/* Load the existing BROWSER records owner from the installed runtime, preserving its singleton stores across bundles. */
import { join } from "node:path"
import type { Native_Browser_Records, Native_Browser_Options } from "../../../shared/browser/data.ts"
import { app } from "electron"

let records: Native_Browser_Records | undefined
export function init_browser_records(directory: string): Native_Browser_Records {
    if (!records) {
        const runtime = require(join(directory, "automation.cjs")) as { create_browser_records(options: Native_Browser_Options): Native_Browser_Records }
        records = runtime.create_browser_records({ download_directory: () => app.getPath("downloads") })
    }
    return records
}
export function browser_records(): Native_Browser_Records {
    if (!records) throw new Error("The browser runtime has not been initialized")
    return records
}
