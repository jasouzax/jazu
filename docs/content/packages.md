# Packages and site plugins

Plugins, themes and print layouts are installed from the browser: **Site menu → Manage content → Packages → Upload package**. Everything else in `content/` is edited under **Content** and **Files**. Back to [content guide](README.md) · [editor](../src/editor.md).

## Package format

A package is one `.xml` file, or a `.zip` holding the XML and the files it refers to (one top folder is allowed and stripped).

- XML roots may only be `<plugin>`, `<theme>` and `<print>`.
- ZIP limits: stored or deflate entries, 2000 files, 128 MiB unpacked. Upload limit: 64 MiB. Hidden files, links, encryption and `..` paths are refused.
- A package is identified by what it declares (`plugin` id, `theme` name, `print` name and language). Uploading the same identity replaces the old files. The new upload must declare everything the replaced folder declared.
- The whole site is validated before an install or removal is kept. On failure the previous files are restored.
- New packages land in `content/packages/`. Install and removal take effect in the editor at once; **Publish** updates the website.
- A new theme appears in the switcher only if `config.json` has `"themes": "all"` or lists it.

**A package is code.** Its `build` and `server` modules run on your editor machine with your account's rights. Install only packages you trust.

## `<plugin>` additions

| Attribute | Meaning |
|---|---|
| `build` | Module run while building pages: `export const render`, `export const prints` |
| `style` | CSS file loaded by pages that use the plugin's components |
| `layouts` | Comma-separated print layout names that `build` provides |
| `client` | Browser module |
| `server` | Owner-only service module on the editor node. Requires `private="true"` |
| `private` | Keeps the plugin out of the published site. A private plugin may declare only `client` and `server` |

## Page elements

```xml
<plugin id="shelf" version="1" build="build.js" client="client.js" style="shelf.css">
  <component tag="gadget" label="Gadget" fields="title, cover:file, sold:bool" required="title"/>
</plugin>
```

`fields` is a comma-separated list of `name` or `name:type`; types are `text`, `long`, `bool`, `file`, `url`. `children="other_tag"` lets components nest. The content manager builds its form from these declarations, and a page may then hold `<gadget title="Lamp"/>`. Without a `render` entry the text and children are shown, escaped.

```js
// build.js
export const render = { gadget: (node, { escape, children, lang, page, t }) => `<h3>${escape(node.attrs.title)}</h3>` }
export const prints = { menu_card: ({ attrs, sections, print }, helpers) => `<h1>${helpers.escape(attrs.name)}</h1>` }
```

Returned strings are inserted as HTML: escape every authored value. A print layout needs `layouts="menu_card"` on the plugin, a `<print name="menu_card"/>` root and `print="menu_card"` on the page. The built-in layout names cannot be reused.

## Browser module

```js
export function mount(api) { /* once, on the desk */ }
export const components = { gadget(element, api) { /* each rendered element */ } }
```

| `api` member | Use |
|---|---|
| `id`, `lang`, `signal` | Plugin id, page language, abort signal |
| `call(method, params)` | Run a server method (private plugins, owner) |
| `upload(file)` | Stage a file and get an upload id to pass to `call` |
| `menu(label)` | Add a side-menu tab; returns its panel |
| `window(title, element, dispose)` | Open a desk window showing `element` |

A private plugin with id `people` replaces the built-in People menu.

## Server module

```js
export const methods = {
  async add({ name }, { plugin, data, user, upload }) { return name }
}
```

`data` is the plugin's own folder, `.server/plugins/<id>/`; `upload(id)` returns the path of a staged file. Each plugin runs in a separate process without the node's secrets in its environment. That is not a sandbox. A call ends after 15 seconds and may return at most 16 MiB. `.server/` is not in Git, so back up plugin data yourself.

## Privacy

`private="true"` keeps a plugin's code and name out of the published site. It does not hide the source in your repository. To keep `content/` out of Git:

```sh
echo "content/" >> .gitignore
git rm -r --cached content
```

The editor then saves and publishes on this machine without committing those files. A build that starts from Git alone (CI, a fresh clone) will not have them, so deploy from the machine that holds the content, and back it up. `content/themes/init` ships with the codebase. To keep themes in Git, ignore `content/*` and add `!content/themes/` instead.
