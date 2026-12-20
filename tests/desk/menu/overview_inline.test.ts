import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
import { inline_field, inline_block } from '../../../desk/menu/overview_inline.ts'
import { xml_blocks, block_xml } from '../../../shared/research/blocks.ts'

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
})
