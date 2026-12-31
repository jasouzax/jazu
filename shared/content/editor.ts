/** Source-authored blocks exchanged with the owner editor. */
export type Content_Block = { tag: string, attrs: Record<string, string>, text: string, parts?: (string | number)[], children: Content_Block[] }
/** Actions reserved for the site owner: content management, packages and plugin services. */
export const owner_actions = ["cms_schema", "cms_list", "cms_read", "cms_write", "file_read", "file_write", "upload", "package_install", "package_remove", "settings_read", "settings_write", "plugins", "plugin_client", "plugin"] as const
export type Owner_Action = typeof owner_actions[number]
export const is_owner_action = (action: unknown): action is Owner_Action => (owner_actions as readonly unknown[]).includes(action)
export type Cms_Entry = { file: string, index: number, tag: string, key: string, name: string, lang: string, draft?: boolean }
export type Cms_Package = { path: string, items: string[], private: boolean }
export type Cms_Listing = { entries: Cms_Entry[], files: { path: string, size: number }[], packages: Cms_Package[] }
export type Editor_Command = { file?: string, entry?: number, block?: Content_Block, xml?: string, remove?: boolean, text?: string, upload?: string, offset?: number, data?: string, package?: string, plugin?: string, method?: string, params?: unknown, action: "members" | "read" | "edit" | "create" | "delete" | "status" | "files" | "drafts" | "preview" | "publish" | "discard" | "settings" | "view" | "list" | Owner_Action, target?: "research" | "project", kind?: "project" | "note", members?: import("./project_authors.ts").Content_Member[], visibility?: "public" | "private", administrator?: { email: string, name?: string }, people?: { email: string, name: string }[], project?: string, actor?: string, editor_user?: string, draft_grants?: string[], resource?:{project:string,subject:string,read:boolean,write:boolean}, path: string, lang: string, operation?: string, revision?: string, name?: string, info?: string, blocks?: Content_Block[], request?: import("../protocol/wire.ts").Fs_Request, git?: Project_Git_Command, settings?: import("./project_settings.ts").Project_Settings, viewer?: import("./project_access.ts").Project_Viewer }
export type Editor_Draft_Status = { pending: number, revision: string, projects: string[], owner: boolean, publishing?: boolean }
/** Owner-only operations on an independent CMS project repository. */
export type Project_Git_Command = { action: "commit" | "branch" | "checkout" | "merge" | "tag" | "delete_branch", value: string }
export type Project_Workspace = { project: string, path: string, host_path?: string, branch: string, branches: string[], tags: string[], changes: string, revision: string, commits: import("../repo/history.ts").History_Commit[] }
export type Editor_Page = { editable: boolean, revision?: string, name?: string, info?: string, blocks?: Content_Block[], reason?: string }
/** Project or note research blocks, with published window locations separate from authored source paths. */
export type Editor_Research = { resource_paths?: Record<string, string>, editable: boolean, revision?: string, name?: string, authors?: string[], members?: import("./project_authors.ts").Content_Member[], kind?: "project" | "note", visibility?: "public" | "private", blocks?: Content_Block[], reason?: string }
