/** Source-authored blocks exchanged with the owner editor. */
export type Content_Block = { tag: string, attrs: Record<string, string>, text: string, parts?: (string | number)[], children: Content_Block[] }
export type Editor_Command = { action: "read" | "edit" | "create" | "delete" | "status", path: string, lang: string, operation?: string, revision?: string, name?: string, info?: string, blocks?: Content_Block[] }
export type Editor_Page = { editable: boolean, revision?: string, name?: string, info?: string, blocks?: Content_Block[], reason?: string }
