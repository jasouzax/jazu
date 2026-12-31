import { test, expect, type Page } from "./desk_fixture.ts"
import { parseHTML } from "linkedom"
test.use({serviceWorkers:"block"})
async function files(page:Page) {
    if(!await page.locator("#head_menu").evaluate(node=>node.hasAttribute("open")))await page.locator("#head_menu > summary").click()
    const tab=page.locator('.desk_side_tabs_drop[data-path="file:///"]');if(!await tab.evaluate(node=>node.hasAttribute("open")))await tab.locator(":scope > summary").click()
    if(await page.locator("#desk").getAttribute("data-display-mode")!=="map")await page.locator(".desk_side_mode").click()
}
async function prepare(page:Page, readonly=false) {
    await page.route(/\/desk\/?$/,async route=>{
        const response=await route.fetch(),{document}=parseHTML(await response.text()),map=document.querySelector('.desk_side_page[data-path="file:///"] .desk_map')!
        map.removeAttribute("data-map-auto");map.setAttribute("data-map-kind","generic");map.setAttribute("data-map-storage","/home/user/modes.json");map.toggleAttribute("data-map-readonly",readonly);map.replaceChildren()
        for(const [id,name]of[["a","Visible"],["b","Negative"],["c","Far away"]]) {const node=document.createElement("li"),label=document.createElement("span"),link=document.createElement("a");node.dataset.mapNode=id;label.className="desk_map_label";link.href="file:///home/user/note.txt";link.textContent=name;label.append(link);node.append(label);map.append(node)}
        await route.fulfill({response,body:document.toString()})
    })
    await page.goto("/desk");await page.evaluate(async()=>{
        const root=await navigator.storage.getDirectory(),writer=await(await root.getFileHandle("modes.json",{create:true})).createWritable()
        await writer.write(JSON.stringify({version:1,positions:{a:{x:40,y:80,width:160,height:40},b:{x:-80,y:200,width:40,height:40},c:{x:1400,y:1200,width:160,height:80}},routes:{},decorations:[{id:"note",kind:"text",x:240,y:160,width:240,height:160,text:"Hello world",color:"primary",border:"none"},{id:"box",kind:"rectangle",x:560,y:160,width:160,height:80,text:"",color:"primary",border:"primary",fill:false}],view:{x:120,y:80,scale:1.25}}));await writer.close()
    });await page.reload();await files(page);await expect(page.getByRole("button",{name:"Edit map",exact:true})).toBeVisible()
}
async function raw(page:Page){return page.evaluate(async()=>{const file=await(await(await navigator.storage.getDirectory()).getFileHandle("modes.json")).getFile();return{text:await file.text(),modified:file.lastModified}})}
async function edit(page:Page){await page.getByRole("button",{name:"Edit map",exact:true}).click();await expect(page.locator(".desk_map_view")).toHaveAttribute("data-map-editing","")}
async function saved(page:Page){const save=page.locator(".desk_map_footer [data-map-action=save]");if(await save.isEnabled()){await save.click();await expect(page.getByRole("button",{name:"Edit map",exact:true})).toBeVisible();await edit(page)}}

test("footer owns layout history, preview, cancel and explicit save", async ({ page }) => {
    await prepare(page); const original = await raw(page)
    await expect(page.locator('.desk_map_tools [data-map-action="edit"]')).toHaveCount(0)
    await edit(page)
    const footer = page.locator('.site_foot .desk_map_footer'), surface = page.locator('.desk_map_surface')
    await expect(footer.locator('.site_foot_group')).toHaveCount(2)
    await expect(page.locator('.desk_map_tools [data-map-action="undo"], .desk_map_tools [data-map-action="save"]')).toHaveCount(0)
    await page.locator('[data-map-action="rectangle"]').click(); await surface.click({ position: { x: 700, y: 450 } })
    await expect(page.locator('.desk_map_decoration_rectangle')).toHaveCount(2)
    await expect(footer.locator('[data-map-action="save"]')).toBeEnabled()
    expect(await raw(page)).toEqual(original)
    await footer.locator('[data-map-action="undo"]').click(); await expect(page.locator('.desk_map_decoration_rectangle')).toHaveCount(1)
    await footer.locator('[data-map-action="redo"]').click(); await expect(page.locator('.desk_map_decoration_rectangle')).toHaveCount(2)
    await footer.locator('[data-map-action="preview"]').click()
    await expect(page.locator('.desk_map_tools')).toHaveCSS('visibility', 'visible')
    await expect(page.locator('.desk_map_tools button:visible')).toHaveCount(0)
    await expect(page.locator('.desk_map_decoration_rectangle')).toHaveCount(2)
    await footer.locator('[data-map-action="cancel"]').click(); await expect(page.locator('.desk_map_decoration_rectangle')).toHaveCount(1)
    expect(await raw(page)).toEqual(original)
    await edit(page); await page.locator('[data-map-decoration="note"] .desk_map_text').fill('Explicit footer save')
    expect(await raw(page)).toEqual(original)
    await footer.locator('[data-map-action="save"]').click()
    await expect(page.getByRole('button', { name: 'Edit map', exact: true })).toBeVisible()
    expect(JSON.parse((await raw(page)).text).decorations.find((item: any) => item.id === 'note').text).toBe('Explicit footer save')
})

test("Computes and Files use the same footer editor without map-corner controls", async ({ page }) => {
    await page.goto('/desk')
    await page.locator('#head_menu > summary').click()
    await page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary').click()
    if (await page.locator('#desk').getAttribute('data-display-mode') !== 'map') await page.locator('.desk_side_mode').click()
    await expect(page.locator('.desk_map_view[data-map-kind="computes"]')).toBeVisible()
    await edit(page)
    const node = page.locator('.desk_map_node').first(); await node.focus(); await page.keyboard.press('Shift+ArrowRight')
    const footer = page.locator('.site_foot .desk_map_footer')
    await expect(footer.locator('[data-map-action="save"]')).toBeEnabled()
    await expect(page.locator('.desk_map_tools [data-map-action="edit"], .desk_map_tools [data-map-action="undo"]')).toHaveCount(0)
    await footer.locator('[data-map-action="cancel"]').click()
    await files(page); await edit(page)
    await expect(footer.locator('[data-map-action="undo"]')).toBeVisible()
    await expect(footer.locator('[data-map-action="save"]')).toBeVisible()
    await expect(page.locator('.site_foot .desk_map_footer:visible')).toHaveCount(1)
})
test("default view starts at origin, scrolls natively, clips negative space and never saves",async({page})=>{
    await prepare(page);const original=await raw(page),surface=page.locator(".desk_map_surface"),canvas=page.locator(".desk_map_canvas")
    await expect(page.locator(".desk_map_tools button:visible")).toHaveCount(0);await expect(page.locator(".desk_map_grid")).toBeHidden();await expect(canvas).toHaveCSS("transform","matrix(0.85, 0, 0, 0.85, 0, 0)");await expect(surface).toHaveCSS("overflow-x","auto")
    expect(await surface.evaluate(node=>getComputedStyle(node,"::before").display)).toBe("none")
    const bounds=await surface.evaluate(node=>({width:node.clientWidth,height:node.clientHeight,scrollWidth:node.scrollWidth,scrollHeight:node.scrollHeight,left:node.scrollLeft,top:node.scrollTop}));expect(bounds.left).toBe(0);expect(bounds.top).toBe(0);expect(bounds.scrollWidth).toBeGreaterThan(bounds.width);expect(bounds.scrollHeight).toBeGreaterThan(bounds.height);await page.screenshot({path:".cache/map-view-mode.png"})
    await surface.evaluate(node=>{node.scrollLeft=400;node.scrollTop=300});const scroll=await surface.evaluate(node=>node.scrollLeft);expect(await raw(page)).toEqual(original)
    await edit(page);await expect(page.locator(".desk_map_grid")).toBeVisible();await expect(surface).toHaveCSS("overflow-x","hidden");expect(await canvas.evaluate(node=>new DOMMatrix(getComputedStyle(node).transform).e)).toBe(-scroll);await saved(page);await page.getByRole("button",{name:"Cancel",exact:true}).click();await expect(canvas).toHaveCSS("transform","matrix(0.85, 0, 0, 0.85, 0, 0)");expect(await raw(page)).toEqual(original)
})
test("creation shortcuts arm tools, Escape clears them, and image placement waits for a click",async({page})=>{
    const selecting=page.waitForEvent("filechooser").then(chooser=>chooser.setFiles({name:"pixel.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9v8AAAAASUVORK5CYII=","base64")}));
    await prepare(page);await edit(page);const surface=page.locator(".desk_map_surface")
    for(const [digit,name]of[["1","rectangle"],["2","elbow"],["3","text"]]){await surface.focus();await page.keyboard.press(digit);await expect(page.locator(`[data-map-action="${name}"]`)).toHaveAttribute("aria-pressed","true");await surface.dispatchEvent("keydown",{key:digit,repeat:true});await expect(page.locator(`[data-map-action="${name}"]`)).toHaveAttribute("aria-pressed","true");await page.keyboard.press("Escape");await expect(page.locator(`[data-map-action="${name}"]`)).toHaveAttribute("aria-pressed","false")}
    await surface.focus();await page.keyboard.press("1");await surface.click({position:{x:700,y:450}});await expect(page.locator(".desk_map_decoration_rectangle")).toHaveCount(2);await expect(page.locator('[data-map-action="rectangle"]')).toHaveAttribute("aria-pressed","false")
    await saved(page);await expect(page.locator('[data-map-action="image"]')).toBeEnabled();await surface.focus();await page.keyboard.press("4");await selecting
    await expect(page.locator('[data-map-action="image"]')).toHaveAttribute("aria-pressed","true");await expect(page.locator('[data-map-action="image"]')).toHaveAttribute("aria-busy","false");await expect(page.locator(".desk_map_decoration_image")).toHaveCount(0)
    await surface.click({position:{x:500,y:500}});await expect(page.locator(".desk_map_decoration_image")).toHaveCount(1);await expect(page.locator('[data-map-action="image"]')).toHaveAttribute("aria-pressed","false");await saved(page)
})
test("text subranges, whole-object styles and nine-way alignment survive view and reload",async({page})=>{
    await prepare(page);await edit(page);const editor=page.locator('[data-map-decoration="note"]').getByRole("textbox",{name:"Map annotation",exact:true});await editor.fill("Alpha beta gamma")
    await page.getByLabel("Border",{exact:true}).selectOption("primary");expect(await page.locator('[data-map-decoration="note"]').evaluate(node=>getComputedStyle(node,"::after").borderColor)).not.toBe("rgba(0, 0, 0, 0)")
    await page.getByLabel("Border",{exact:true}).selectOption("none")
    await editor.evaluate(element=>{const text=document.createTreeWalker(element,NodeFilter.SHOW_TEXT).nextNode()!;const range=document.createRange();range.setStart(text,6);range.setEnd(text,10);const selection=window.getSelection()!;selection.removeAllRanges();selection.addRange(range)})
    for(const key of ["b","i","u"])await page.keyboard.press(`Control+${key}`)
    await page.locator('summary[title="Text alignment"]').click();await page.getByRole("button",{name:"Text alignment SE",exact:true}).click()
    await expect(page.locator('[data-map-decoration="note"]')).toHaveCSS("justify-content",/^(flex|flow)-end$/);await expect(page.locator('[data-map-decoration="note"]')).toHaveCSS("text-align","right")
    await page.screenshot({path:".cache/map-text-tools.png"});await saved(page);const doc=JSON.parse((await raw(page)).text),note=doc.decorations.find((item:any)=>item.id==="note");expect(note.align).toBe("se");expect(note.runs.find((run:any)=>run.text==="beta")).toMatchObject({bold:true,italic:true,underline:true});expect(note.runs[0].bold).not.toBe(true)
    await editor.click();await page.locator('summary[title="Text style"]').click();await page.getByRole("button",{name:"Bold",exact:true}).click();await saved(page)
    expect(JSON.parse((await raw(page)).text).decorations.find((item:any)=>item.id==="note").runs.every((run:any)=>run.bold)).toBe(true)
    await page.getByRole("button",{name:"Cancel",exact:true}).click();await expect(editor).toHaveAttribute("contenteditable","false");await page.reload();await files(page)
    await expect(page.locator('[data-map-decoration="note"]').getByRole("textbox",{name:"Map annotation",exact:true})).toHaveText("Alpha beta gamma");await expect(page.locator('[data-map-decoration="note"]')).toHaveCSS("text-align","right")
})
test("Save and Cancel wait until an explicit footer save commits",async({page})=>{
    await prepare(page);await edit(page);await page.evaluate(()=>{const original=FileSystemFileHandle.prototype.createWritable;let hold=true;FileSystemFileHandle.prototype.createWritable=function(options){if(this.name==="modes.json"&&hold){hold=false;return new Promise(resolve=>{(window as any).releaseMapSave=()=>original.call(this,options).then(resolve)})}return original.call(this,options)}})
    await page.locator('[data-map-decoration="note"] .desk_map_text').fill("Saving changed text")
    await page.locator('.desk_map_footer [data-map-action="save"]').click()
    await expect(page.locator('.desk_map_footer [data-map-action="cancel"]')).toBeDisabled()
    await expect.poll(()=>page.evaluate(()=>typeof(window as any).releaseMapSave)).toBe("function")
    await page.evaluate(()=>{(window as any).releaseMapSave()})
    await expect(page.getByRole("button",{name:"Edit map",exact:true})).toBeVisible()
})

test('new text inherits alignment and formatting immediately', async ({ page }) => {
    await prepare(page); await edit(page)
    const note = page.locator('[data-map-decoration="note"]'), input = note.locator('.desk_map_text')
    await input.focus()
    await page.locator('summary[title="Text alignment"]').click()
    await page.getByRole('button', { name: 'Text alignment SE', exact: true }).click()
    await page.locator('summary[title="Text style"]').click()
    await page.getByRole('button', { name: 'Bold', exact: true }).click()
    const surface = page.locator('.desk_map_surface'); await surface.focus()
    await page.keyboard.press('3'); await page.keyboard.press('Enter')
    const added = page.locator('.desk_map_decoration_text').filter({ hasNot: page.locator('[data-map-text-id="note"]') }).last()
    await expect(added).toHaveCSS('text-align', 'right')
    await expect(added.locator('.desk_map_text span').first()).toHaveCSS('font-weight', '700')
    await expect(page.locator('[data-map-action="text"]')).toHaveAttribute('aria-pressed', 'false')
})

test('image clipboard payloads exceed the old text budget and failed cuts retain their objects', async ({ page }) => {
    await prepare(page); await edit(page)
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9v8AAAAASUVORK5CYII=', 'base64')
    const image = `data:image/png;base64,${Buffer.concat([png, Buffer.alloc(310000)]).toString('base64')}`
    const surface = page.locator('.desk_map_surface')
    await surface.evaluate((node, image) => {
        const clipboard = new DataTransfer()
        clipboard.setData('application/x-jazu-map+json', JSON.stringify({ jazu_map: 1, document: { version: 1, positions: {}, routes: {}, decorations: [{ id: 'large-image', kind: 'image', x: 0, y: 0, width: 120, height: 120, text: '', color: 'primary', image }] } }))
        node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }))
    }, image)
    const card = page.locator('.desk_map_decoration_image')
    await expect(card).toHaveCount(1)
    await card.focus()
    await surface.evaluate(node => {
        const clipboard = new DataTransfer()
        node.dispatchEvent(new ClipboardEvent('cut', { clipboardData: clipboard, bubbles: true, cancelable: true }))
        node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }))
    })
    await expect(card).toHaveCount(1); await expect(card.locator('img')).toHaveAttribute('src', image); await saved(page)
    await card.focus()
    await surface.evaluate(node => {
        const clipboard = new DataTransfer()
        clipboard.setData = () => { throw new Error('Clipboard unavailable for test') }
        node.dispatchEvent(new ClipboardEvent('cut', { clipboardData: clipboard, bubbles: true, cancelable: true }))
    })
    await expect(card).toHaveCount(1)
    await expect(page.locator('.desk_map_status')).toHaveText('Clipboard unavailable for test')
})
test("focused objects expose automatic and custom paints with no backup directories",async({page})=>{
    await prepare(page);await edit(page);await page.locator('[data-map-decoration="box"]').click({position:{x:80,y:40}})
    await page.getByRole("combobox",{name:"Fill",exact:true}).selectOption("custom");await page.getByLabel("Fill color",{exact:true}).fill("#aa2244");await expect(page.locator('[data-map-decoration="box"]')).toHaveCSS("background-color","rgb(170, 34, 68)")
    await page.getByRole("combobox",{name:"Border",exact:true}).selectOption("custom");await page.getByLabel("Border color",{exact:true}).fill("#2244aa");await expect.poll(()=>page.locator('[data-map-decoration="box"]').evaluate(element=>getComputedStyle(element,"::after").borderTopColor)).toBe("rgb(34, 68, 170)")
    await page.getByRole("combobox",{name:"Border",exact:true}).selectOption("primary");await page.getByRole("combobox",{name:"Fill",exact:true}).selectOption("primary");await saved(page)
    expect(await page.evaluate(async()=>{const root=await navigator.storage.getDirectory(),names:string[]=[];for await(const item of root.values())names.push(item.name);return names.some(name=>name.includes("backups"))})).toBe(false)
})

test("node paints stay with the focused node and survive reload",async({page})=>{
    await prepare(page);await edit(page);await page.locator('[data-map-id="a"]').focus()
    await page.getByRole("combobox",{name:"Border",exact:true}).selectOption("custom");await page.getByLabel("Border color",{exact:true}).fill("#2244aa");await page.getByRole("combobox",{name:"Fill",exact:true}).selectOption("none");await saved(page)
    const doc=JSON.parse((await raw(page)).text);expect(doc.positions.a.border).toBe("#2244aa");expect(doc.positions.a.background).toBe("none");expect(doc.positions.c.border).toBeUndefined();await expect(page.locator(".desk_map_text_options:visible")).toHaveCount(0)
    await page.reload();await files(page);await expect.poll(()=>page.locator('[data-map-id="a"]').evaluate(node=>getComputedStyle(node,"::after").borderTopColor)).toBe("rgb(34, 68, 170)")
})

test("read-only maps allow grid inspection without exposing creation or save mutations",async({page})=>{
    await prepare(page,true);const original=await raw(page);await expect(page.getByRole("button",{name:"Edit map",exact:true})).toBeDisabled()
    await expect(page.getByRole("group",{name:"Cursor / New",exact:true})).toBeHidden();await expect(page.locator(".desk_map_view")).toHaveAttribute("data-map-readonly","")
    await page.locator('[data-map-id="a"]').focus();await page.keyboard.press("Shift+ArrowRight");await expect(page.locator('[data-map-id="a"]')).toHaveCSS("left","40px")
    await expect(page.locator(".desk_map_footer [data-map-action=save]")).toHaveCount(0);expect(await raw(page)).toEqual(original)
})


test("a context refresh retains a pending annotation without publishing it",async({page})=>{
    await prepare(page);await edit(page)
    const editor=page.locator('[data-map-decoration="note"]').getByRole("textbox",{name:"Map annotation",exact:true})
    await editor.fill("Keep my last keystroke")
    await page.evaluate(()=>document.dispatchEvent(new CustomEvent("jazu:fs:changed",{detail:{compute:true}})))
    expect(JSON.parse((await raw(page)).text).decorations.find((item:any)=>item.id==="note").text).toBe("Hello world")
    await expect(editor).toHaveText("Keep my last keystroke");await saved(page)
})


test("pending layouts survive menu switches and undo back to a clean session",async({page})=>{
    await prepare(page);await edit(page)
    const editor=page.locator('[data-map-decoration="note"] .desk_map_text')
    await editor.fill("Pending across menus")
    await page.locator('.desk_side_tabs_drop[data-path="desk:computes"] > summary').click()
    await expect(page.locator('.desk_map_view[data-map-kind="computes"]')).toBeVisible()
    await files(page);await expect(editor).toHaveText("Pending across menus")
    await expect(page.locator('.desk_map_footer [data-map-action=save]')).toBeEnabled()
    await page.locator('.desk_map_footer [data-map-action=undo]').click()
    await expect(editor).toHaveText("Hello world")
    await expect(page.locator('.desk_map_footer [data-map-action=save]')).toBeDisabled()
    let prompted=false;page.on("dialog",async dialog=>{prompted=true;await dialog.dismiss()})
    await page.goto('/privacy');expect(prompted).toBe(false)
})

test("re-entering edit after a camera change stays clean without saving",async({page})=>{
    await prepare(page);await edit(page);await page.getByRole("button",{name:"Zoom in",exact:true}).click();await saved(page)
    const before=await raw(page)
    await page.getByRole("button",{name:"Cancel",exact:true}).click();await edit(page);await saved(page)
    await page.getByRole("button",{name:"Cancel",exact:true}).click();expect(await raw(page)).toEqual(before)
})


test("paint and text icons expose tooltips and style panels open above without resizing the toolbar",async({page})=>{
    await prepare(page);await edit(page);await page.locator('[data-map-decoration="note"]').getByRole("textbox",{name:"Map annotation",exact:true}).focus()
    for(const title of ["Color","Border","Fill"]) { const field=page.locator(`.desk_map_paint_field[title="${title}"]`);await expect(field.locator(":scope > .desk_files_icon")).toHaveCount(1);expect(await field.evaluate(node=>Array.from(node.childNodes).filter(child=>child.nodeType===3).map(child=>child.textContent).join("").trim())).toBe("") }
    await page.getByRole("combobox",{name:"Color",exact:true}).selectOption("custom");await page.getByLabel("Color (Custom)",{exact:true}).fill("#aa2244");await saved(page)
    expect(JSON.parse((await raw(page)).text).decorations.find((item:any)=>item.id==="note").color).toBe("#aa2244")
    await page.locator('[data-map-decoration="note"] .desk_map_text').focus();await page.getByRole("combobox",{name:"Color",exact:true}).selectOption("primary");await expect(page.getByLabel("Color (Custom)",{exact:true})).toBeHidden()
    const toolbar=await page.locator(".desk_map_tools").boundingBox()
    for(const [title,panel,token] of [["Text alignment",".desk_map_alignment_grid","menu"],["Text style",".desk_map_style_panel","code"]]) { const summary=page.locator(`summary[title="${title}"]`);await expect(summary).toHaveText(await page.locator("#desk_data").evaluate((node,token) => JSON.parse(node.textContent!).icons[token],token));await expect(summary).toHaveCSS("list-style-type","none");await summary.click();await expect(page.locator(panel)).toBeVisible();const bounds=(await page.locator(panel).boundingBox())!;expect(bounds.y+bounds.height).toBeLessThan(toolbar!.y);expect(await page.locator(".desk_map_tools").boundingBox()).toEqual(toolbar);await summary.click() }
    await page.locator('summary[title="Text style"]').click();await page.screenshot({path:".cache/map-compact-toolbar.png"})
})

test("Delete removes a keyboard-focused object while editable text keeps character deletion",async({page})=>{
    await prepare(page);await edit(page)
    const editor=page.locator('[data-map-decoration="note"]').getByRole("textbox",{name:"Map annotation",exact:true});await editor.fill("abc");await editor.press("Home");await editor.press("Delete");await expect(editor).toHaveText("bc");await expect(page.locator('[data-map-decoration="note"]')).toHaveCount(1)
    await page.locator('[data-map-decoration="box"]').focus();await page.keyboard.press("Delete");await expect(page.locator('[data-map-decoration="box"]')).toHaveCount(0)
    await page.locator('[data-map-decoration="note"]').focus();await page.keyboard.press("Delete");await expect(page.locator('[data-map-decoration="note"]')).toHaveCount(0);await saved(page)
    expect(JSON.parse((await raw(page)).text).decorations).toEqual([])
    await page.reload();await files(page);await expect(page.locator(".desk_map_decoration")).toHaveCount(0)
})
