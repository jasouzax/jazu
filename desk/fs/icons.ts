/* Files tree and folder windows share the configured MIME/theme glyph policy. */
import { find_by_name } from "../../shared/mime.ts"
import type { desk_data } from "../index.ts"
import type { fs_node } from "./opfs.ts"

export function icon_of(node: Pick<fs_node, "kind" | "name">, data: Pick<desk_data, "mimes" | "folder_icon" | "file_icon"> | null): string {
    if (node.kind === "dir") return data?.folder_icon ?? ""
    return (data ? find_by_name(data.mimes, node.name)?.icon : undefined) ?? data?.file_icon ?? ""
}
