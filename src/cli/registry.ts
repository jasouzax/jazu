/* The command vocabulary owns action words, letters, operand bounds, dependencies and secret declarations. */
export type Modifier_Def = { word: string, letter: string, help: string, value?: boolean, group?: string }
import { roles } from "../server/role.ts"
export type Action_Def = { word: string, letter: string, help: string, phase: "PRE-CODE" | "CODING" | "USING" | "SETTING UP", kind: "task" | "service", modifiers: Modifier_Def[], operands: [number, number], needs: string[], env: string[] }
const modifier = (word: string, letter: string, help: string, value = false, group?: string): Modifier_Def => ({ word, letter, help, value, group })
const providers = ["JAZU_DEPLOY_API_TOKEN", "JAZU_DEPLOY_TOKEN_ID", "TERRAFORM_BIN", "JAZU_TF_STATE_BUCKET", "WORK_FALLBACK_KEY", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_ZONE_ID", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_ADMIN_SUB", "OWNER_CLAIM_HASH", "ORIGIN_HMAC_SECRET", "AUTH_JWT_SECRET", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT", "ACCESS_CLIENT_ID", "ACCESS_CLIENT_SECRET", "ACCESS_SERVICE_TOKEN_ID", "ACCESS_TOKEN_MANAGED", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "JAZU_ASSETS_BUCKET", "SERVER_AGENT_SECRET", "TF_VAR_*", "JAZU_PIPELINE_SECRET", "JAZU_PIPELINE_PROJECT", "GITHUB_REPOSITORY", "GITHUB_REF_NAME", "GITHUB_SHA", "GITHUB_OUTPUT"]
const local_cloud = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_ADMIN_SUB", "OWNER_CLAIM_HASH", "ORIGIN_HMAC_SECRET", "AUTH_JWT_SECRET", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT", "WORK_FALLBACK_KEY", "SERVER_AGENT_SECRET", "TOR_BIN"]
const role_help: Record<string, string> = {
    repo: "Run the Git repository service",
    people: "Select the private people network role (not implemented)",
    api: "Run custom API sessions",
    pipeline: "Run repository build and deployment pipelines",
    browser: "Run the automation browser service",
    editor: "Run the owner-authenticated content editor service",
}
export const node_operations = ["new", "go", "disable", "update", "admin", "custom", "list", "status", "start", "stop", "restart", "logs", "access", "users"]
export const node_observation = ["list", "status", "start", "stop", "restart", "logs", "access", "users"]
export const actions: Action_Def[] = [
    { word: "version", letter: "v", help: "Print the executable version", phase: "PRE-CODE", kind: "task", modifiers: [], operands: [0, 0], needs: [], env: [] },
    { word: "help", letter: "h", help: "Show help, optionally for an action like:", phase: "PRE-CODE", kind: "task", modifiers: [], operands: [0, 2], needs: [], env: [] },
    { word: "test", letter: "t", help: "Source only: unit/types/content/icon/artifact/browser/executable tests", phase: "CODING", kind: "task", modifiers: [
        modifier("components", "p", "Audit component states and specification history", false, "architecture review"),
        modifier("graph", "g", "Generate the source dependency graph", false, "architecture review"),
        modifier("ts", "y", "Check TypeScript types without emitting files", false, "requirements review"),
        modifier("artifacts", "a", "Check required program artifacts without compiling", false, "requirements review"),
        modifier("unit", "u", "Run unit and contract tests", false, "code tests"),
        modifier("engine", "e", "Run engine unit tests", false, "code tests"),
        modifier("content", "c", "Run content tests and validate authored content", false, "code tests"),
        modifier("icon", "i", "Audit icon names, glyphs and references", false, "content validation"),
        modifier("check", "k", "Validate content, links, media and SEO", false, "content validation"),
        modifier("compare", "o", "Compare original and generated theme CSS", false, "interface checks"),
        modifier("browser", "b", "Run a named Playwright browser regression suite", false, "interface checks"),
        modifier("executable", "x", "Run desktop, browser and native-host smoke tests", false, "interface checks"),
        modifier("terraform", "f", "Initialize and validate the Terraform configuration", false, "infrastructure validation"),
    ], operands: [0, 1], needs: [], env: [] },
    { word: "make", letter: "m", help: "Generate content/ and config.json into dist/", phase: "CODING", kind: "task", modifiers: [modifier("watch", "w", "Rebuild the website when source or content changes"), modifier("on", "o", "Rebuild one content XML file and its dependent output", true)], operands: [0, 0], needs: ["test"], env: [] },
    { word: "build", letter: "b", help: "Source only: executable, GUI helpers, extension, container, pack and maintenance", phase: "CODING", kind: "task", modifiers: [
        modifier("artifacts", "a", "Restore or pack the pinned program artifact archive", false, "asset preparation"),
        modifier("icons", "i", "List or register icon names and glyphs", false, "asset preparation"),
        modifier("toolbar", "t", "Reproduce the pinned Windows XP toolbar assets", false, "asset preparation"),
        modifier("gui", "g", "Compile desktop preloads and native-host helpers", false, "application outputs"),
        modifier("executable", "x", "Package the native JAZU executable for this machine", false, "application outputs"),
        modifier("extension", "e", "Package the Chromium extension", false, "application outputs"),
        modifier("extinstall", "n", "Install the browser native messaging host", false, "browser integration"),
        modifier("container", "c", "Build the JAZU Docker image", false, "container publishing"),
        modifier("layers", "y", "Split a container payload into bounded filesystem layers", false, "container publishing"),
        modifier("registry", "s", "Publish container blobs and indexes to the R2 registry", false, "container publishing"),
        modifier("release", "d", "Build and publish a container release", false, "container publishing"),
        modifier("pack", "p", "Create a shareable source ZIP archive", false, "source archive"),
        modifier("extremove", "r", "Uninstall the browser native messaging host", false, "cleanup"),
        modifier("clean", "l", "Remove generated build outputs and caches", false, "cleanup"),
    ], operands: [0, 0], needs: ["test"], env: [] },
    { word: "gui", letter: "g", help: "Open the desktop; remaining arguments go to Electron", phase: "USING", kind: "service", modifiers: [modifier("debug", "b", "Open the desktop with docked developer tools", false, "desktop options"), modifier("login", "l", "Require host login before revealing the desktop", false, "desktop options")], operands: [0, 0], needs: ["make", "serve", "cloud", "node", "build", "test"], env: local_cloud },
    { word: "serve", letter: "s", help: "Serve the site and local cloud; optional host:port", phase: "USING", kind: "service", modifiers: [
        modifier("login", "l", "Require host login on every page; no guest access", false, "authentication"),
        modifier("static", "s", "Serve static files without local cloud emulation", false, "static serving"),
        modifier("cert", "c", "Use the supplied TLS certificate file", true, "HTTPS"),
        modifier("key", "k", "Use the supplied TLS private key file", true, "HTTPS"),
        modifier("tor", "t", "Serve through the supplied onion address using system Tor", true, "Tor access"),
    ], operands: [0, 1], needs: ["make"], env: local_cloud },
    { word: "cloud", letter: "c", help: "Verify access, plan and apply Cloudflare infrastructure and publish the site", phase: "SETTING UP", kind: "task", modifiers: [
        modifier("setup", "o", "Prepare credentials, keys and recoverable Terraform state", false, "credentials and recovery"),
        modifier("recover", "a", "Recover Terraform state using existing credentials", false, "credentials and recovery"),
        modifier("keys", "k", "Generate missing Web Push keys in private configuration", false, "credentials and recovery"),
        modifier("format", "m", "Format Terraform files recursively", false, "local preparation"),
        modifier("database", "b", "Apply local D1 database migrations", false, "local preparation"),
        modifier("dev", "d", "Run the local Cloudflare Worker emulator", false, "local preparation"),
        modifier("verify", "v", "Check Cloudflare access without changing resources", false, "access and planning"),
        modifier("plan", "p", "Preview Terraform changes without applying or publishing", false, "access and planning"),
        modifier("staging", "s", "Set up the staging infrastructure", false, "infrastructure setup"),
        modifier("registry", "r", "Set up the public container registry infrastructure", false, "infrastructure setup"),
        modifier("force", "f", "Apply infrastructure even when its revision is unchanged", false, "infrastructure setup"),
        modifier("publish", "u", "Publish the generated website", false, "publishing and automation"),
        modifier("pipeline", "i", "Dispatch a pipeline operation", false, "publishing and automation"),
    ], operands: [0, 0], needs: [], env: [...providers,"SERVER_SSH","SERVER_SSH_*","SERVER_TUNNEL_TOKEN_*","SSH_AUTH_SOCK","JAZU_NODE_ENROLL","JAZU_NODE_ENROLL_ID"] },
    { word: "node", letter: "n", help: "Run or manage node roles", phase: "SETTING UP", kind: "service", modifiers: [
        modifier("new", "n", "Install and register a new managed node", false, "setup and selection"),
        modifier("list", "i", "List configured nodes, readiness and services", false, "setup and selection"),
        modifier("go", "g", "Select a managed node for subsequent operations", false, "setup and selection"),
        modifier("services", "s", "Select all registered node roles", false, "services and roles"),
        ...roles.toSorted((left, right) => Number(left.name === "people") - Number(right.name === "people")).map(role => modifier(role.name, role.letter, role_help[role.name], false, role.name === "people" ? "planned roles" : "services and roles")),
        modifier("access", "h", "Show or edit a node compute access policy", false, "access and membership"),
        modifier("users", "q", "List node owners and members or edit individual grants", false, "access and membership"),
        modifier("listener", "l", "Run the signed repository, API and pipeline listener", false, "run and inspect"),
        modifier("start", "j", "Start the installed node without updating it", false, "run and inspect"),
        modifier("status", "t", "Inspect a named node or this computer", false, "run and inspect"),
        modifier("logs", "f", "Read a bounded tail of the node log", false, "run and inspect"),
        modifier("admin", "m", "Manage node repositories, users and synchronization", false, "administration"),
        modifier("custom", "c", "Manage custom API deployments and tokens", false, "administration"),
        modifier("restart", "x", "Restart the installed node without fetching source", false, "maintenance"),
        modifier("update", "u", "Update the selected managed node", false, "maintenance"),
        modifier("stop", "k", "Stop the node while preserving startup and data", false, "maintenance"),
        modifier("disable", "d", "Disable a selected role or the entire managed node", false, "maintenance"),
    ], operands: [0, 3], needs: ["cloud"], env: [...new Set([...["ORIGIN_HMAC_SECRET", "ACCESS_CLIENT_ID", "ACCESS_CLIENT_SECRET", "JAZU_NODE_ID", "JAZU_ENGINE_BRANCH", "SSH_AUTH_SOCK", "JAZU_SERVER_CONFIG", "JAZU_REPOSITORIES_JSON", "SERVER_AGENT_SECRET", "SERVER_ROOT", "JAZU_ORIGIN", "FASTFETCH_STRUCTURE", "JAZU_LISTEN_HOST", "JAZU_HTTP_PORT", "JAZU_VIRTUAL_DISPLAY", "JAZU_DISABLE_RUNNER", "SERVER_SSH", "SERVER_SSH_*", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "JAZU_ASSETS_BUCKET"], ...local_cloud])] },
    { word: "all", letter: "a", help: "Prepare this machine as a complete host", phase: "SETTING UP", kind: "service", modifiers: [], operands: [0, 0], needs: [], env: [] },
]
action_def("help").modifiers = [...actions.map(action => modifier(action.word, action.letter, action.help)), modifier("completion", "z", "Generate shell completion")]
export const global_options = ["plan", "config", "env", "cli", "detach", "yes"] as const
export function action_def(word: string): Action_Def { const found = actions.find(action => action.word === word); if (!found) throw new Error(`Unknown action ${word}`); return found }
export function completion_words(): string[] { return [...actions.flatMap(action => [`--${action.word}`, ...action.modifiers.map(modifier => `--${action.word}-${modifier.word}`)]), ...global_options.map(word => `--${word}`)] }

/* Options shared by source checks, generators and operator actions. Unknown options remain errors. */
export const value_options = new Set("root out date out_file target overlay state_file commit message role project branch base_url pages_project assets_bucket repositories_worker report port host lines passkeys users owner guest guest_root member_root owners members share_root actions add_owner remove_owner set_member remove_member".split(" "))
export const boolean_options = new Set("strict dry_run skip_build force init check_only rotate_jwt json inspect".split(" "))
