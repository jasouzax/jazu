/** Source-authored blocks exchanged with the owner editor. */
export type Content_Block = { tag: string, attrs: Record<string, string>, text: string, parts?: (string | number)[], children: Content_Block[] }
export type Editor_Command = { action: "read" | "edit" | "create" | "delete" | "status", target?: "research", project?: string, actor?: string, resource?:{project:string,subject:string,read:boolean,write:boolean}, path: string, lang: string, operation?: string, revision?: string, name?: string, info?: string, blocks?: Content_Block[] }
export type Editor_Page = { editable: boolean, revision?: string, name?: string, info?: string, blocks?: Content_Block[], reason?: string }
/** A project's <research> children, edited block by block through the Overview menu. */
export type Editor_Research = { editable: boolean, revision?: string, name?: string, blocks?: Content_Block[], reason?: string }
