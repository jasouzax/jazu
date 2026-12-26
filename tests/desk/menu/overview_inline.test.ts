import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
import { inline_field, inline_block } from '../../../desk/menu/overview_inline.ts'
import { xml_blocks, block_xml, empty_block, section_templates } from '../../../shared/research/blocks.ts'

test('visual paragraphs round-trip mixed inline text, links and catalog references', () => {
    const { document } = parseHTML('<html><body></body></html>')
    const block = xml_blocks('<p>Before <b>bold <i>and italic</i></b> after <a href="https://example.com">link</a><cite ref="source"/><equ>x^2</equ><br/>last</p>')[0]
    const field = inline_field(block, document)
    assert.equal(field.querySelectorAll('[contenteditable="false"]').length, 2)
    assert.equal(field.querySelector('a'), null)
    assert.equal(block_xml(inline_block(field, block)), block_xml(block))
})
test('visual edits serialize markup as XML and preserve pasted text as text', () => {
    const { document } = parseHTML('<html><body></body></html>')
    const block = xml_blocks('<p>Old</p>')[0], field = inline_field(block, document)
    const bold = document.createElement('b'); bold.textContent = 'New'
    field.replaceChildren(bold, document.createTextNode(' <script> & text'))
    assert.equal(block_xml(inline_block(field, block)), '<p><b>New</b> &lt;script&gt; &amp; text</p>')
    field.innerHTML = '<div>First line</div><div>Second line</div>'
    assert.equal(block_xml(inline_block(field, block)), '<p>First line<br/>Second line</p>')
})

test('abstracts, lists and algorithms preserve editable child blocks and metadata', () => {
    const { document } = parseHTML('<html><body></body></html>')
    for (const source of ['<abstract><p>First <b>bold</b></p><p>Second</p></abstract>', '<ol><li>One</li><li>Two</li></ol>', '<code><line>procedure</line><line indent="1">step</line></code>']) {
        const original = xml_blocks(source)[0], field = inline_field(original, document)
        assert.equal(field.querySelector('[contenteditable="false"]'), null)
        if (original.tag !== 'abstract') { assert.equal(field.tagName, 'OL'); assert.equal(field.querySelectorAll('li').length, 2) }
        assert.equal(block_xml(inline_block(field, original)), source)
    }
    assert.equal(block_xml(empty_block('fig')), '<fig><map/></fig>')
    for (const kind of ['abstract', 'ol', 'code']) {
        const draft = empty_block(kind)
        assert.equal(block_xml(inline_block(inline_field(draft, document), draft)), block_xml(draft))
    }
    assert.deepEqual(section_templates.results, [])
    assert.equal(section_templates.introduction.length, 5)
})
