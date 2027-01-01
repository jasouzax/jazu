import { jsx, fragment, type child } from "../../../shared/vnode/vnode.tsx"
import { raw } from "./markup.tsx"
import { resource_text } from "../../load/resources.ts"
import type { render_ctx } from "./context.tsx"
import { t, glyph, icon } from "./context.tsx"
import { crumb_chain, menu_pages, page_url, ui_text, localize, type page } from "../../load/model.ts"
export type tab = { href: string; icon: string; label: string }
export type theme_choice = { name: string; label: string; icon: string }
export function theme_choices(ctx: render_ctx): theme_choice[] {
    const wanted = ctx.model.config.themes
    return ctx.model.themes
        .filter((node) => node.attrs.name && (wanted === "all" || wanted.includes(node.attrs.name)))
        .map((node) => ({
            name: node.attrs.name,
            label: node.attrs.label ?? node.attrs.name,
            icon: node.attrs.icon ?? "[star]"
        }))
}
function signature(ctx: render_ctx): child {
    const source = resource_text(ctx.model, ctx.model.config.resources.signature, true)
    if (!source) return <span id="head_path_logo">{ctx.model.config.site_name}</span>
    return raw(source.replace(/<svg\b/, '<svg id="head_path_logo"'))
}
function search_row(ctx: render_ctx, label: string): child {
    return (
        <li class="list_drop_search needs_js" role="search">
            <label>
                {glyph(ctx, "[search]")}
                <input
                    type="search"
                    placeholder={label}
                    aria-label={label}
                    autocomplete="off"
                    spellcheck="false"
                />
            </label>
        </li>
    )
}
function crumb_menu(ctx: render_ctx, container: page, id?: string): child {
    const desktop = container.path === "/desk"
    const main = id === "head_div"
    const general = new Set(["/desk/convert", "/desk/edit", "/desk/view", "/desk/compare", "/desk/development", "/desk/network"])
    const all = desktop ? ctx.model.pages.filter(page => page.lang === ctx.lang && page.path.startsWith("/desk/") && !page.path.slice(6).includes("/")) : menu_pages(ctx.model, container.path, ctx.lang),
        limit = ctx.model.config.dropdown_limit
    const group = (path: string) => ["/", "/privacy", "/sitemap"].includes(path) ? "main" : ["/desk", "/work", "/server"].includes(path) ? "public" : "personal"
    const roots = ["/", "/privacy", "/sitemap", "/desk", "/server", "/work", "/events", "/notes", "/projects"]
    if (main) all.sort((a, b) => (roots.includes(a.path) ? roots.indexOf(a.path) : roots.length) - (roots.includes(b.path) ? roots.indexOf(b.path) : roots.length))
    if (desktop) { const order = [...general]; all.sort((a, b) => (order.includes(a.path) ? order.indexOf(a.path) : order.length) - (order.includes(b.path) ? order.indexOf(b.path) : order.length)) }
    return (
        <details class="list crumb" id={id} name="droplist">
            <summary class="list_summ" title={t(ctx, "site_pages")} aria-label={t(ctx, "site_pages")}>
                {glyph(ctx, "[chevron_right]")}
            </summary>
            <ul class="list_drop">
                {(desktop || all.length > limit) && search_row(ctx, t(ctx, "filter_pages"))}
                {all.map((item, index) => (
                    <li class="list_drop_li" data-nav-group={main ? group(item.path) : undefined} data-default-hidden={(!main && (desktop ? !general.has(item.path) : index >= limit)) || undefined} hidden={!main && (desktop ? !general.has(item.path) : index >= limit)}>
                        <a
                            href={page_url(ctx.model, item)}
                            aria-current={item.path === ctx.page.path ? "page" : undefined}
                        >
                            {glyph(ctx, item.icon, "list_drop_icon")}
                            {item.name}
                        </a>
                    </li>
                ))}
                {(desktop || all.length > limit) && (
                    <li class="list_drop_li">
                        <a href={localize(ctx.model, ctx.lang, desktop ? "/desk" : "/sitemap")}>{t(ctx, desktop ? "all_tools" : "all_pages")}</a>
                    </li>
                )}
                <li class="list_drop_empty" role="status" hidden>
                    {t(ctx, "no_pages")}
                </li>
            </ul>
        </details>
    )
}
function simple_menu(ctx: render_ctx, key: string, token: string, items: child, search?: string): child {
    return (
        <details id={`head_${key}`} class="list end" name="droplist">
            <summary class="list_summ" title={t(ctx, key)} aria-label={t(ctx, key)}>
                {glyph(ctx, token)}
            </summary>
            <ul class="list_drop">
                {search && search_row(ctx, t(ctx, search))}
                {items}
            </ul>
        </details>
    )
}
function language_menu(ctx: render_ctx): child {
    const order = Object.keys(ctx.model.config.languages)
    // A missing translation links to the default-language page rather than disappearing.
    const variants = ctx.model.pages.filter((page) => page.path === ctx.page.path)
    const items = order.map((lang) => {
        const target =
            variants.find((page) => page.lang === lang) ??
            variants.find((page) => page.lang === ctx.model.config.default_language)
        if (!target) return null
        const name = new Intl.DisplayNames([lang], { type: "language" }).of(lang) ?? lang
        return (
            <li class="list_drop_li">
                <a
                    href={page_url(ctx.model, target)}
                    hreflang={target.lang}
                    lang={lang}
                    aria-current={lang === ctx.lang ? "page" : undefined}
                >
                    {glyph(ctx, `[lang:${lang}]`, "list_drop_icon")}
                    {name.charAt(0).toLocaleUpperCase(lang) + name.slice(1)} ({lang})
                </a>
            </li>
        )
    })
    return simple_menu(ctx, "language", "[globe]", items)
}
function radio(
    ctx: render_ctx,
    id: string,
    name: string,
    value: string,
    label: string,
    token: string,
    checked: boolean,
    type = "radio",
    divider = false
): child {
    return (
        <li class={`list_drop_li${divider ? " list_drop_li_div" : ""}`}>
            <input
                id={id}
                class="theme_radio"
                type={type}
                name={type === "radio" ? name : undefined}
                value={type === "radio" ? value : undefined}
                checked={checked}
            />
            <label for={id}>
                {glyph(ctx, token, "list_drop_icon")}
                {label}
            </label>
        </li>
    )
}
function theme_menu(ctx: render_ctx): child {
    const modes = [
        ["auto", "theme_auto", "[auto]"],
        ["light", "theme_light", "[sun]"],
        ["dark", "theme_dark", "[moon]"]
    ]
    const items: child[] = modes.map(([value, key, token], index) =>
        radio(
            ctx,
            `theme_state_${value}`,
            "theme_state",
            value,
            ui_text(ctx.model, ctx.lang, key),
            token,
            index === 0,
            "radio",
            index === 2
        )
    )
    const sound = ctx.model.config.sfx.enabled_default
    items.push(
        radio(ctx, "theme_audio_mute", "theme_audio", "mute", t(ctx, "mute"), "[mute]", !sound),
        radio(
            ctx,
            "theme_audio_audio",
            "theme_audio",
            "audio",
            t(ctx, "audio"),
            "[audio]",
            sound,
            "radio",
            true
        ),
        radio(ctx, "motion_pause", "", "", t(ctx, "pause_motion"), "[pause]", false, "checkbox", true)
    )
    for (const choice of theme_choices(ctx))
        items.push(
            radio(
                ctx,
                `theme_name_${choice.name}`,
                "theme_name",
                choice.name,
                choice.label,
                choice.icon,
                choice.name === ctx.model.config.default_theme
            )
        )
    return simple_menu(ctx, "theme", "[theme]", items)
}
// Material Design paths, inline so the prebuilt theme icon fonts need no new glyphs.
const tray_paths: Record<string, string> = {
    sound: "M3 9V15H7L12 19V5L7 9H3M15 8V16C16.8 15.2 18 13.8 18 12S16.8 8.8 15 8M15 3.2V5.3C18.4 6.2 21 8.8 21 12S18.4 17.8 15 18.7V20.8C19.6 19.9 23 16.3 23 12S19.6 4.1 15 3.2Z",
    apps: "M16,20H20V16H16M16,14H20V10H16M10,8H14V4H10M16,8H20V4H16M10,14H14V10H10M4,14H8V10H4M4,20H8V16H4M10,20H14V16H10M4,8H8V4H4V8Z",
    network: "M12,21L15.6,16.2C14.6,15.45 13.35,15 12,15C10.65,15 9.4,15.45 8.4,16.2L12,21M12,3C7.95,3 4.21,4.34 1.2,6.6L3,9C5.5,7.12 8.62,6 12,6C15.38,6 18.5,7.12 21,9L22.8,6.6C19.79,4.34 16.05,3 12,3M12,9C9.3,9 6.81,9.89 4.8,11.4L6.6,13.8C8.1,12.67 9.97,12 12,12C14.03,12 15.9,12.67 17.4,13.8L19.2,11.4C17.19,9.89 14.7,9 12,9Z",
    devices: "M15,7V11H16V13H13V5H15L12,1L9,5H11V13H8V10.93C8.7,10.56 9.2,9.85 9.2,9C9.2,7.78 8.21,6.8 7,6.8C5.78,6.8 4.8,7.78 4.8,9C4.8,9.85 5.3,10.56 6,10.93V13A2,2 0 0,0 8,15H11V18.05C10.29,18.41 9.8,19.15 9.8,20A2.2,2.2 0 0,0 12,22.2A2.2,2.2 0 0,0 14.2,20C14.2,19.15 13.71,18.41 13,18.05V15H16A2,2 0 0,0 18,13V11H19V7H15Z",
    battery: "M16.67,4H15V2H9V4H7.33A1.33,1.33 0 0,0 6,5.33V20.67C6,21.4 6.6,22 7.33,22H16.67A1.33,1.33 0 0,0 18,20.67V5.33C18,4.6 17.4,4 16.67,4Z",
    input: "M19,10H17V8H19M19,13H17V11H19M16,10H14V8H16M16,13H14V11H16M16,17H8V15H16M7,10H5V8H7M7,13H5V11H7M8,11H10V13H8M8,8H10V10H8M11,11H13V13H11M11,8H13V10H11M20,5H4C2.89,5 2,5.89 2,7V17A2,2 0 0,0 4,19H20A2,2 0 0,0 22,17V7C22,5.89 21.1,5 20,5Z",
    notices: "M21,19V20H3V19L5,17V11C5,7.9 7.03,5.17 10,4.29C10,4.19 10,4.1 10,4A2,2 0 0,1 12,2A2,2 0 0,1 14,4C14,4.1 14,4.19 14,4.29C16.97,5.17 19,7.9 19,11V17L21,19M14,21A2,2 0 0,1 12,23A2,2 0 0,1 10,21",
}
/** Hidden until the client decides which menus this runtime offers. */
function system_tray(ctx: render_ctx): child {
    const labels: [string, string][] = [["apps", "tray_apps"], ["network", "native_tray_network"], ["devices", "tray_devices"], ["sound", "tray_volume"], ["battery", "tray_battery"], ["input", "tray_input"], ["notices", "tray_notices"], ["time", "tray_time"]]
    return (
        <>
            <span id="head_tray_icons" />
            {labels.map(([name, key]) => (
                <details id={`head_tray_${name}`} class="list end" name="droplist" data-tray={name} data-empty={t(ctx, "tray_empty")} data-clear={t(ctx, "tray_clear")} hidden="true">
                    <summary class="list_summ" title={t(ctx, key)} aria-label={t(ctx, key)}>
                        {name === "time" ? <time /> : <svg class="tray_glyph" viewBox="0 0 24 24" aria-hidden="true"><path d={tray_paths[name]} /></svg>}
                    </summary>
                    <ul class="list_drop" />
                </details>
            ))}
        </>
    )
}
function window_actions(ctx: render_ctx): child {
    const controls = [
        ["head_new", "new_window", "[window_new]"],
        ["head_mini", "minimize", "[minimize]"],
        ["head_full", "maximize", "[fullscreen]"],
        ["head_exit", "close_window", "[close]"]
    ]
    return (
        <details id="head_window" class="list end" name="droplist">
            <summary class="list_summ" title={t(ctx, "window_options")} aria-label={t(ctx, "window_options")}>
                {glyph(ctx, "[window]")}
            </summary>
            <ul class="list_drop">
                {controls.map(([id, key, icon]) => (
                    <li class="list_drop_li">
                        <button id={id} title={t(ctx, key)}>
                            {glyph(ctx, icon, "list_drop_icon")}
                            <span class="list_drop_label">{t(ctx, key)}</span>
                        </button>
                    </li>
                ))}
            </ul>
        </details>
    )
}
export function render_head(ctx: render_ctx, tabs: tab[], has_desk: boolean): child {
    const chain = crumb_chain(ctx.model, ctx.page),
        root = chain.find((page) => page.path === "/") ?? ctx.page
    const crumbs = chain.filter((page) => page.path !== "/" || chain.length === 1)
    const project = ctx.model.objects.some(node => node.tag === "project" &&
        ctx.page.path === `/projects/${node.attrs.id}` && ctx.lang === node.attrs.lang)
    const account = (
        <>
        <li class="list_drop_li" data-auth="user" data-account-group="logged" hidden="true">
            <button type="button" data-sign="out" title={t(ctx, "sign_out_google_title")}>
                <span class="list_drop_icon account_avatar"><img data-account-picture="" alt="" hidden="true" referrerpolicy="no-referrer"/><span data-account-fallback="">{glyph(ctx, "[account]")}</span></span>
                <span class="account_identity"><span data-account-name=""/><small>{t(ctx, "sign_out")}</small></span>
            </button>
        </li>
        <li class="list_drop_li" data-auth="user" data-account-group="logged" hidden="true">
            <button type="button" data-sign="delete" data-confirm={t(ctx, "delete_account_confirm")}>
                {glyph(ctx, "[delete]", "list_drop_icon")}
                <span class="sign_text">{t(ctx, "delete_account")}</span>
            </button>
        </li>
        <li class="list_drop_li" data-auth="user" data-account-group="logged" hidden="true">
            <button type="button" data-sign="passkeys" aria-expanded="false" aria-controls="account_passkeys">{glyph(ctx, "[security]", "list_drop_icon")}<span class="sign_text">{t(ctx, "passkeys")}</span></button>
        </li>
        <li id="account_passkeys" data-passkey-panel="" hidden="true" data-key-icon={icon(ctx, "[security]")} data-add-icon={icon(ctx, "[plus]")} data-verify-icon={icon(ctx, "[check]")} data-google-icon={icon(ctx, "[google]")} data-remove-icon={icon(ctx, "[delete]")}
            data-labels={JSON.stringify(Object.fromEntries(["passkeys", "passkey_add", "passkey_verify", "passkey_remove", "passkey_remove_confirm", "passkey_last", "passkey_empty", "passkey_locked", "passkey_added", "passkey_verified", "passkey_cancelled", "passkey_unsupported", "passkey_google", "owner_code", "owner_claim", "owner_code_invalid", "owner_two_passkeys"].map(key => [key, t(ctx, key)])))} />
        <li class="list_drop_separator" role="separator" data-auth="user" hidden="true" />
        <li class="list_drop_li" data-auth="host" hidden="true" data-host-labels={JSON.stringify({ ...Object.fromEntries(["host_login", "host_username", "host_password", "host_submit", "host_close", "host_remember", "host_login_failed"].map(key => [key, t(ctx, key)])), host_close_icon: icon(ctx, "[close]") })}>
            <button type="button" data-sign="host">{glyph(ctx, "[account]", "list_drop_icon")}<span class="sign_text">{t(ctx, "host_login")}</span></button>
        </li>
        <li class="list_drop_li" data-auth="guest" data-account-group="specific">
            <button type="button" data-sign="jazu" data-jazu-labels={JSON.stringify({ ...Object.fromEntries(["jazu_login","jazu_enroll","jazu_address","jazu_password","jazu_previous","jazu_new_password","jazu_repeat","jazu_password_mismatch","jazu_resources","jazu_no_resources","jazu_invite","jazu_enrollment_link","jazu_invite_expiry","jazu_owners","jazu_member","jazu_read","jazu_write","jazu_execute","jazu_add_member","jazu_save","jazu_saved","jazu_failed","jazu_run","jazu_exit","jazu_git_token","jazu_git_token_expiry","jazu_duplicate_member","host_close","host_submit","host_password"].map(key=>[key,t(ctx,key)])), host_close_icon: icon(ctx, "[close]") })}>{glyph(ctx,"[account]","list_drop_icon")}<span class="sign_text">{t(ctx,"jazu_login")}</span></button>
        </li>
        <li class="list_drop_li" data-auth="user" hidden="true">
            <button type="button" data-sign="resources">{glyph(ctx,"[security]","list_drop_icon")}<span class="sign_text">{t(ctx,"jazu_resources")}</span></button>
        </li>
        <li class="list_drop_li" data-auth="user" hidden="true">
            <button type="button" data-sign="password">{glyph(ctx,"[security]","list_drop_icon")}<span class="sign_text">{t(ctx,"jazu_password")}</span></button>
        </li>
        <li class="list_drop_li" data-auth="guest" data-account-group="specific">
            <button type="button" data-sign="google">
                {glyph(ctx, "[google]", "list_drop_icon")}
                <span class="sign_text">{t(ctx, "sign_google")}</span>
            </button>
        </li>
        <li class="list_drop_li" data-auth="user" data-account-group="specific" hidden="true">
            <button type="button" data-sign="drive">
                {glyph(ctx, "[google]", "list_drop_icon")}
                <span class="sign_text">{t(ctx, "enable_drive")}</span>
            </button>
        </li>
        <li class="list_drop_separator" role="separator" />
        <li class="list_drop_li needs_js">
            <button type="button" data-connect-folder="" data-unsupported={t(ctx, "folder_connect_unsupported")}
                data-connect={t(ctx, "folder_connect")} data-disconnect={t(ctx, "folder_disconnect")} data-connecting={t(ctx, "folder_connecting")}
                data-session={t(ctx, "folder_connected_session")} data-failed={t(ctx, "folder_connect_failed")}>
                {glyph(ctx, "[folder]", "list_drop_icon")}
                <span data-folder-label="">{t(ctx, "folder_connect")}</span>
            </button>
        </li>
        <li class="list_drop_li needs_js" hidden="true"><button type="button" data-folder-authorize="" data-failed={t(ctx, "folder_connect_failed")}>{glyph(ctx, "[folder_open]", "list_drop_icon")}<span>{t(ctx, "folder_authorize")}</span></button></li>
        <li class="list_drop_status" data-folder-status="" role="status" aria-live="polite" hidden="true" />
        <li class="list_drop_li" data-account-group="general">
            <button type="button" data-notifications="true" data-offline-label={t(ctx, "pwa_offline")} data-notification-title={t(ctx, "notification_title")} data-notification-dismiss={t(ctx, "notification_dismiss")} data-notification-enabled={t(ctx, "notification_enabled")} data-notification-denied={t(ctx, "notification_denied")} data-notification-retry={t(ctx, "notification_retry")}>{glyph(ctx, "[audio]", "list_drop_icon")}<span data-notification-label="">{t(ctx, "notification_enable")}</span></button>
        </li>
        <li class="list_drop_li needs_js" data-account-group="general" hidden="true">
            <button type="button" data-offline-cache="" data-cache-labels={JSON.stringify(Object.fromEntries(["checking", "installing", "waiting", "ready", "failed", "retry", "check"].map(key => [key, t(ctx, `pwa_cache_${key}`)])))}>
                {glyph(ctx, "[download]", "list_drop_icon")}<span role="status" aria-live="polite">{t(ctx, "pwa_cache_checking")}</span>
            </button>
        </li>
        </>
    )
    return (
        <header id="head">
            <a id="head_skip" href="#main-content">
                {t(ctx, "skip_main")}
            </a>
            <details id="head_menu" class="list" name="sidemenu" hidden={!has_desk} open={has_desk && project}>
                <summary class="list_summ" aria-label={t(ctx, "show_side")}>
                    {glyph(ctx, "[menu]")}
                </summary>
            </details>
            <a id="head_signature" href={page_url(ctx.model, root)} aria-label={t(ctx, "home_label")}>
                {signature(ctx)}
            </a>
            {crumb_menu(ctx, root, "head_div")}
            <nav id="head_path" aria-label={t(ctx, "breadcrumbs")}>
                {crumbs.map((crumb, index) => (
                    <>
                        {index > 0 && crumb_menu(ctx, crumbs[index - 1])}
                        <a
                            href={page_url(ctx.model, crumb)}
                            aria-current={crumb.path === ctx.page.path ? "page" : undefined}
                        >
                            {crumb.name}
                        </a>
                    </>
                ))}
                {ctx.page.path !== "/" && crumbs.length > 0 && (ctx.page.path === "/desk" || menu_pages(ctx.model, ctx.page.path, ctx.lang).some(page => page.path !== ctx.page.path)) && crumb_menu(ctx, ctx.page)}
            </nav>
            <nav id="head_tabs" aria-label={t(ctx, "page_tabs")}>
                {tabs.map((item) => (
                    <a href={item.href}>
                        {glyph(ctx, item.icon)}
                        <span class="head_tab_name">{item.label}</span>
                    </a>
                ))}
            </nav>
            <div id="head_tray">
                {system_tray(ctx)}
                {has_desk && window_actions(ctx)}
                {simple_menu(ctx, "account", "[account]", account)}
                {language_menu(ctx)}
                {theme_menu(ctx)}
            </div>
        </header>
    )
}
