/* Explicit setup can issue credentials; recover only imports metadata. Neither applies a deployment. */
import { createHash } from "node:crypto"
import type { site_config } from "../../../shared/config.ts"
import type { flags } from "../../cli/config.ts"
import { cloud_preflight } from "./preflight.ts"
import { discover_cloud } from "./discover.ts"
import { provision_cloud_tokens } from "./tokens.ts"
import { recover_cloud } from "./recover.ts"
import { load_env } from "./deploy.ts"

export async function setup_cloud(root: string, config: site_config, flags: flags, env: NodeJS.ProcessEnv = process.env, request: typeof fetch = fetch): Promise<void> {
    const checked = await cloud_preflight(root, config, env, request, { persist: false, inherit: true, rotate_jwt: Boolean(flags.rotate_jwt) })
    env.TF_VAR_account_id ||= checked.account; env.TF_VAR_zone_id ||= checked.zone
    const inventory = await discover_cloud(config, checked.account, checked.zone, env, request)
    if (flags.setup) {
        try {
            const tokens = await provision_cloud_tokens(root, checked.account, checked.zone, env, { dry_run: Boolean(flags.dry_run) }, request)
            if (tokens.length) console.log(`Cloud setup: ${flags.dry_run ? "would provision" : "provisioned"} ${tokens.join(" and ")}. Credential values are never printed.`)
        } catch (error) {
            if (!flags.dry_run) throw error
            console.log(error instanceof Error ? error.message : "Token provisioning requires administrator attention")
        }
        if (!flags.dry_run) {
            const generated = await cloud_preflight(root, config, env, request, { inherit: true, rotate_jwt: Boolean(flags.rotate_jwt) })
            checked.inherited_secrets = generated.inherited_secrets
            if (env === process.env) load_env(root)
            if (flags.rotate_jwt) console.log("A local JWT signing key is prepared. The deployed key is unchanged until a reviewed deployment applies it.")
        }
    }
    env.TF_VAR_inherited_secret_names = JSON.stringify(checked.inherited_secrets ?? [])
    env.TF_VAR_r2_access_key_id ||= env.R2_ACCESS_KEY_ID || checked.token_id
    env.TF_VAR_r2_secret_access_key ||= env.R2_SECRET_ACCESS_KEY || createHash("sha256").update(env.CLOUDFLARE_API_TOKEN!).digest("hex")
    await recover_cloud(root, config, env, { dry_run: Boolean(flags.dry_run), inventory }, request)
}
