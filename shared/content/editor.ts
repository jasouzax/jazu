/** Source-authored blocks exchanged with the owner editor. */
export type Content_Block = { tag: string, attrs: Record<string, string>, text: string, parts?: (string | number)[], children: Content_Block[] }
export type Editor_Command = { action: "read" | "edit" | "create" | "delete" | "status" | "files" | "drafts" | "preview" | "publish" | "discard", target?: "research" | "project", project?: string, actor?: string, editor_user?: string, draft_grants?: string[], resource?:{project:string,subject:string,read:boolean,write:boolean}, path: string, lang: string, operation?: string, revision?: string, name?: string, info?: string, blocks?: Content_Block[], request?: import("../protocol/wire.ts").Fs_Request, git?: Project_Git_Command }
export type Editor_Draft_Status = { pending: number, revision: string, projects: string[], owner: boolean, publishing?: boolean }
/** Owner-only operations on an independent CMS project repository. */
export type Project_Git_Command = { action: "commit" | "branch" | "checkout" | "merge" | "tag" | "delete_branch", value: string }
export type Project_Workspace = { project: string, path: string, host_path?: string, branch: string, branches: string[], tags: string[], changes: string, revision: string, commits: import("../repo/history.ts").History_Commit[] }
export type Editor_Page = { editable: boolean, revision?: string, name?: string, info?: string, blocks?: Content_Block[], reason?: string }
/** A project's <research> children, edited block by block through the Overview menu. */
export type Editor_Research = { editable: boolean, revision?: string, name?: string, blocks?: Content_Block[], reason?: string }
