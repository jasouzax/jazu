/** Executed in the pinned document; certificate information belongs to account chrome, never document flow. */
export function show_certificate(fingerprint: string): void {
    const mount = () => {
        const previous = document.getElementById("jazu-lan-certificate")
        ;(previous?.closest("li") || previous)?.remove()
        const details = document.createElement("details"), summary = document.createElement("summary"), value = document.createElement("code")
        details.id = "jazu-lan-certificate"; summary.textContent = "LAN certificate"; value.textContent = fingerprint
        Object.assign(value.style, { display: "block", overflowWrap: "anywhere", whiteSpace: "normal", maxWidth: "min(28rem, 75vw)" }); details.append(summary, value)
        const menu = document.querySelector("#head_account ul")
        if (menu) { const row = document.createElement("li"); row.className = "list_drop_li"; row.append(details); menu.append(row) }
        else { Object.assign(details.style, { position: "fixed", right: ".5rem", bottom: "calc(var(--site-footer-inset, 2rem) + var(--site-taskbar-inset, 0px))", maxWidth: "min(32rem, 90vw)", zIndex: "100" }); document.body.append(details) }
    }
    mount(); document.addEventListener("jazu:page", mount)
}
