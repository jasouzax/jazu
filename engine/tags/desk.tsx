import { window_info, window_infos, render_window_head, render_window_body, render_window } from "./window.tsx"
export { read_source, window_infos, render_window } from "./window.tsx"
export type { window_info } from "./window.tsx"
import { render_side_head, render_menu } from "./menu.tsx"
import { jsx, fragment, raw_text, type child } from "../../shared/vnode/vnode.tsx"
import { join } from "node:path"
import type { xml_node } from "../../shared/content/xml.ts"
import { child_nodes } from "../../shared/content/xml.ts"
import type { html } from "../../shared/util.ts"
import { json_script_text } from "../../shared/util.ts"
import type { render_ctx } from "./page/context.tsx"
import { icon } from "./page/context.tsx"
import { ui_text } from "../load/model.ts"
import { is_true } from "../../shared/content/schema.ts"
import { mime_table } from "../../shared/mime.ts"
import { scene_heading, scene_player, scene_timeline } from "./scene.tsx"
import { collection_icons } from "../../shared/window/collection.ts"

// Words the desk runtime needs in the browser (it builds windows, lists and messages itself). Keys are supplied by the configured language dictionaries.
const runtime_keys = [
    "site_new_note", "site_create_note", "site_note_name", "site_note_id", "site_overview_blockquote", "site_overview_reference", "site_overview_footnote", "site_overview_citation", "site_overview_citation_search", "site_overview_citation_prefix", "site_overview_citation_back", "site_overview_citation_select", "site_overview_citation_empty", "site_overview_new_footnote", "site_overview_other_project", "site_overview_other_note", "site_overview_meta_autorun", "site_overview_autorun_save", "site_overview_autorun_manual", "site_overview_meta_output", "site_overview_capture_output",
    "site_author_manage",
    "site_author_email",
    "site_author_write",
    "site_author_read",
    "site_author_admin",
    "site_author_add",
    "site_author_remove",
    "site_author_invalid",
    "site_overview_window",
    "site_overview_window_link",
    "site_overview_window_data",
    "site_overview_meta_path",
    "site_overview_meta_type",
    "site_overview_meta_mode",
    "site_overview_meta_split",
    "site_overview_meta_head",

    "media_editor",
    "media_apply",
    "media_undo",
    "media_redo",
    "media_reset",
    "media_source",
    "media_live_preview",
    "media_crop_move",
    "media_crop_resize",
    "media_crop_keys",
    "media_loading",
    "media_preview_error",
    "media_zoom_in",
    "media_zoom_out",
    "media_fit",
    "media_rotate",
    "media_crop_all",
    "media_waveform",
    "media_source_audio",
    "media_selection_start",
    "media_selection_end",
    "media_select_all",
    "media_waveform_limit",
    "media_waveform_unavailable",
    "media_transparent",
    "media_group_image",
    "media_group_document",
    "media_group_media",
    "media_group_dimension",
    "media_group_rotation",
    "media_group_crop",
    "media_group_compression",
    "media_group_color",
    "media_group_trim",
    "media_group_pages",
    "media_group_settings",
    "media_group_audio",
    "conversion_field_image_width",
    "conversion_field_image_height",
    "conversion_field_image_rotation",
    "conversion_field_image_quality",
    "conversion_field_image_background",
    "conversion_field_image_crop",
    "conversion_field_image_flip",
    "conversion_field_image_brightness",
    "conversion_field_image_saturation",
    "conversion_field_media_start",
    "conversion_field_media_duration",
    "conversion_field_media_width",
    "conversion_field_media_quality",
    "conversion_field_media_bitrate",
    "conversion_field_media_gain",
    "conversion_field_media_fade_in",
    "conversion_field_media_fade_out",
    "conversion_field_media_crop",
    "conversion_field_media_rotation",
    "conversion_field_media_flip",
    "conversion_field_media_brightness",
    "conversion_field_media_contrast",
    "conversion_field_media_saturation",
    "program_reference_unsupported", "program_help_search", "program_help_none", "program_help_manual", "program_help_project", "program_help_syntax", "program_help_io", "program_help_files", "program_help_errors", "program_help_async", "program_help_dom", "program_help_web", "program_help_api",
    "program_host_upgrade", "program_tools", "program_console", "program_reference", "program_errors", "program_clear", "program_auto", "program_auto_save", "program_restart", "program_retry", "program_empty", "program_javascript", "program_evaluate", "program_upload_folder", "program_phase_setup", "program_phase_compile", "program_phase_running", "program_phase_success", "program_phase_error", "program_phase_stopped", "program_reference_python", "program_reference_c", "program_reference_html", "program_reference_javascript", "program_reference_project", "program_reference_rust",
    "site_overview_meta_name", "site_overview_meta_id", "site_overview_meta_prefix", "site_overview_meta_alt", "site_overview_latex", "site_overview_equ_invalid", "site_overview_invalid_id", "site_overview_figure_node", "site_overview_figure_label", "site_overview_figure_node_add", "site_overview_figure_node_remove", "site_overview_table_row", "site_overview_table_column", "site_overview_table_header", "site_overview_table_add_row", "site_overview_table_remove_row", "site_overview_table_add_column", "site_overview_table_remove_column", "site_overview_table_cell",
    "site_overview_preview", "site_overview_apply", "site_overview_inline_code", "site_overview_source", "site_overview_paper",
    "note_loading", "note_stored_outputs", "note_invalid", "note_undo", "note_redo", "note_add_code", "note_add_markdown", "note_add_raw", "note_kind_code", "note_kind_markdown", "note_kind_raw", "note_move_up", "note_move_down", "note_delete", "note_clear_outputs", "note_cell_source",
    "map_directory", "map_desktops", "map_input", "map_output", "map_connections", "map_selection_count", "map_retry_save", "map_download_unsaved", "map_move_connector", "map_move_connector_start", "map_move_connector_end", "map_resize", "map_add_rectangle", "map_add_elbow", "map_add_text", "map_edit", "map_tools_viewport", "map_tools_new", "map_tools_focus", "map_tools_recovery", "map_paint_auto", "map_paint_none", "map_paint_custom", "map_auto_color", "map_fill_color", "map_text_align", "map_text_style", "map_text_bold", "map_text_italic", "map_text_underline", "map_add_image", "map_color", "map_preview", "map_fill", "map_border", "map_border_primary", "map_border_none", "map_border_custom", "map_border_color", "map_group_configurations", "map_group_media", "map_group_user_panel", "map_group_system_panel", "map_group_environment_panel", "map_delete_decoration", "map_annotation", "map_new_text", "map_flow_kind", "map_flow_clone", "map_flow_convert", "map_flow_compare", "map_image_limit", "map_decoration_limit", "map_clipboard_limit",
    "dialog_close", "dialog_required", "save_no_folders", "server_new_script", "server_script_path", "server_script_path_hint", "server_create_script", "server_new_site", "server_site_url", "server_site_url_hint", "server_open_site",
    "desk_map", "desk_windows", "map_zoom_in", "map_zoom_out", "map_reset",
    "desktop_name", "desktop_create", "desktop_save", "desktop_leave", "desktop_open", "desktop_delete", "desktop_refresh", "desktop_temporary", "desktop_saved", "desktop_saving", "desktop_invalid_name", "desktop_exists", "desktop_storage_error", "desktop_conflict", "desktop_unsupported", "desktop_replace_confirm", "desktop_delete_confirm",
    "save_destination", "save_overwrite",
    "audio", "mute",
    "version_ref", "version_parents", "version_loading", "version_empty", "version_unavailable", "version_commits", "version_older",
    "version_browse", "version_history", "version_up", "version_submodule", "version_directory_empty",
    "window_hidden", "window_show", "window_hide", "window_unhide", "window_minimized", "windows_empty",
    "sign_out_google",
    "sign_out_google_title",
    "delete_account",
    "delete_account_confirm",
    "new_window",
    "window_download", "choose_device_folder", "mount_home", "shared_computer", "host_computer", "folder_connect_unsupported",
    "no_mime",
    "filter_mimes",
    "no_pages",
    "drop_file",
    "drop_file_or_upload",
    "collection_converting", "collection_compiling", "collection_empty_convert", "collection_empty_compile", "collection_failed", "collection_download_zip",
    "choose_file",
    "open_terminal",
    "host_missing",
    "server_offline",
    "server_unreachable",
    "server_last_snapshot",
    "server_script_start",
    "server_script_stop",
    "server_script_clear",
    "server_script_running",
    "server_script_stopped",
    "server_script_restarting",
    "server_script_new_window",
    "server_site_back",
    "server_site_forward",
    "server_site_reload",
    "server_site_address",
    "server_site_fit",
    "server_site_devtools",
    "server_site_keyboard",
    "server_site_connecting",
    "server_site_gone",
    "server_site_invalid",
    "server_site_sound",
    "open_folder",
    "open_new_window",
    "files_toggle_hidden",
    "window_source",
    "window_fullscreen",
    "window_exit_fullscreen",
    "window_audio",
    "window_actions",
    "server_sessions_empty",
    "server_api_title", "server_api_source", "server_api_deploy", "server_api_refresh", "server_api_rollback", "server_api_stop", "server_api_empty", "server_api_pending", "server_api_done", "server_api_error",
    "server_api_usage", "server_api_select",
    "previous",
    "forward",
    "folder_navigation",
    "folder_context_menu",
    "folder_up",
    "folder_refresh",
    "folder_contents",
    "folder_loading",
    "folder_not_found",
    "folder_items",
    "mime_type",
    "view_mode",
    "process_gone",
    "process_exited",
    "process_input",
    "unsupported_view",
    "unsupported_edit",
    "unsupported_text",
    "unknown_file",
    "mode_text",
    "mode_view",
    "mode_edit",
    "no_mime_match",
    "use_mime",
    "guess_mime",
    "move_right",
    "move_bottom",
    "move_left",
    "move_top",
    "resize_windows",
    "resize_menu",
    "close_window",
    "minimize",
    "maximize",
    "files_create",
    "files_upload",
    "files_rename",
    "files_delete",
    "files_copy",
    "files_paste",
    "files_cut",
    "files_cut_ready",
    "files_copied",
    "files_download",
    "files_open_folder",
    "files_empty",
    "files_name",
    "files_new_file",
    "files_new_folder",
    "files_confirm_delete",
    "files_no_selection",
    "files_failed",
    "files_unsupported",
    "files_username",
    "compute_home", "compute_personal_home", "compute_browser_home", "compute_home_connected", "compute_home_disconnected",
    "files_cannot_edit",
    "bytes",
    "text_saved",
    "text_kept",
    "save",
    "unsaved",
    "save_download",
    "edit_too_large",
    "hex_invalid",
    "pdf_loading", "pdf_download", "pdf_previous", "pdf_next", "pdf_zoom_out", "pdf_zoom_in", "pdf_failed",
    "convert_pdf_loading", "convert_pdf_noedit", "conversion_failed", "conversion_unavailable", "comparison_loading", "comparison_failed",
    "conversion_format", "conversion_choose", "conversion_apply", "conversion_size", "conversion_field_pdf_paper", "conversion_field_pdf_margin", "conversion_field_pdf_dpi", "conversion_choice_image", "conversion_choice_a4", "conversion_choice_letter",
    "conversion_rejected",
    "conversion_files", "conversion_any_files", "conversion_images",
    "conversion_field_pdf_image_compression", "conversion_choice_auto", "conversion_choice_jpeg", "conversion_choice_png",
    "files_toolbar",
    "files_name_label",
    "files_file",
    "files_folder",
    "files_ok",
    "files_cancel",
    "files_exists",
    "files_bad_name",
    "files_open_failed",
    "files_denied",
    "files_done_upload",
    "files_forgot",
    "files_no_save"
]

function json_script(id: string, data: unknown): html {
    return (
        <>
            <script type={"application/json"} id={id}>
                {raw_text(json_script_text(JSON.stringify(data)))}
            </script>
        </>
    )
}

// New windows have a window icon, no type/source and view mode; the runtime clones this picker/chrome.
function empty_window_info(ctx: render_ctx): window_info {
    const node: xml_node = {
        tag: "window",
        attrs: {},
        children: [],
        text: "",
        line: 0,
        file: ctx.page.file,
        parent: null
    }
    return { index: 0, label: "", icon: "[window]", node }
}
function render_window_template(ctx: render_ctx): child {
    const info = empty_window_info(ctx)
    return (
        <template id="desk_window_template">
            <section class="desk_wbox">
                {render_window_head(ctx, info)}
                {render_window_body(ctx, info)}
            </section>
        </template>
    )
}

// Built-in menu, map and Files controls reuse configured theme glyphs.
function action_icons(ctx: render_ctx): Record<string, string> {
    const names = new Set(["note", "project", "close", "account", "code", "globe", "web", "theme", "image", "file", "folder", "page", "link_out", "plus", "minimize", "fullscreen", "save", "home", "compute", "disk", "file_new", "folder_new", "upload", "rename", "copy", "cut", "paste", "download", "delete", "view", "edit", "pause", "window", "menu", "refresh", "audio", "mute", ...Object.values(collection_icons)])
    return Object.fromEntries([...names].map((name) => [name, icon(ctx, `[${name}]`)]))
}

function render_runtime_data(ctx: render_ctx): html {
    const text: Record<string, string> = {}
    for (const key of runtime_keys) text[key] = ui_text(ctx.model, ctx.lang, key)
    for (const key of Object.keys(ctx.model.config.languages[ctx.model.config.default_language] ?? {}).filter(key => key.startsWith("work_") || key.startsWith("native_") || key.startsWith("site_") || key.startsWith("browser_") || key.startsWith("cms_") || key.startsWith("compute_"))) text[key] = ui_text(ctx.model, ctx.lang, key)
    const mimes = mime_table.map((info) => ({
        mime: info.mime,
        label: info.label,
        icon: icon(ctx, info.icon),
        extensions: info.extensions
    }))
    return json_script("desk_data", {
        confidential_projects: ctx.model.objects.filter(node => node.tag === "project" && node.attrs.confidential === "true").map(node => node.attrs.id),
        text,
        mimes,
        file_icon: icon(ctx, "[file]"),
        folder_icon: icon(ctx, "[folder]"),
        icons: action_icons(ctx)
    })
}

export function render_desk(ctx: render_ctx, desk: xml_node, site_content?: child): html {
    const sides = child_nodes(desk, "menu")
    const pages = sides.map((side, index) => render_menu(ctx, side, index))
    const note_page = ctx.page.path.startsWith("/notes/")
    const windows = note_page ? [] : window_infos(ctx, desk)
    const scenes = desk.children.some(child => child.tag === "scene")
    const reader = !note_page && scenes
    const map_only = !windows.length && sides.some(side => child_nodes(side, "map").length)
    // Match init_desk's initial empty window before the boot skeleton is captured.
    if (!windows.length && !site_content) windows.push(empty_window_info(ctx))
    const columns = Math.max(1, Math.ceil(Math.sqrt(windows.length)))
    const rows = Math.ceil(windows.length / columns)
    const initial_columns = ["var(--desk-menu-track, 1fr)", ".5em", ...Array.from({ length: columns }, () => "minmax(0, 9999fr)").flatMap((track, index) => index ? [".5em", track] : [track]), ".25em"].join(" ")
    const initial_rows = Array.from({ length: rows }, () => "minmax(0, 1fr)").join(" .5em ")
    // A desk with a Files side is a file-system desk: the runtime owns its windows (it creates, moves and closes them).
    const runtime = true
    const flags = {
        "data-workflow": desk.attrs.workflow,
        "data-options": desk.attrs.options,
        "data-environment": desk.attrs.environment,
        "data-network": desk.attrs.network,
        "data-cwd": desk.attrs.cwd,
        "data-auto": reader || !site_content && is_true(desk.attrs.auto) ? "" : undefined,
        "data-fixed": reader || !site_content && is_true(desk.attrs.fixed) ? "" : undefined,
        "data-runtime": runtime ? "" : undefined,
        "data-map-initial": !reader && (map_only || (site_content && (!ctx.page.path.startsWith("/desk/") || desk.attrs.network))) ? "" : undefined,
        "data-site-desk": site_content ? "" : undefined
    }
    const side = (
        <>
            <aside class={"desk_side"} id={"desk_side"}>
                {render_side_head(ctx, desk)}
                {pages}
            </aside>
        </>
    )
    const extra = runtime ? [render_window_template(ctx), render_runtime_data(ctx)] : null
    let window_index = 0
    const reading = (node: xml_node, depth = 0): child => {
        if (node.tag === "window") return render_window(ctx, windows[window_index++], columns, windows.length)
        if (node.tag === "scene") return [scene_heading(node, depth), ...node.children.map(child => reading(child, depth + 1))]
        return null
    }
    return (
        <>
            <article class={"desk article"} id={"desk"} data-note-reader={reader ? "" : undefined} style={`--desk-initial-columns: ${initial_columns}; --desk-initial-rows: ${initial_rows}`} {...flags}>
                {side}
                {site_content}
                {note_page ? null : scenes ? [scene_player(ctx, scene_timeline(ctx, desk)), ...desk.children.map(node => reading(node))] : windows.map((info) => render_window(ctx, info, columns, windows.length))}
                {extra}
            </article>
        </>
    )
}
