import { test } from 'node:test'
import assert from 'node:assert/strict'
import { figure_drawing } from '../../../shared/research/drawing.ts'
import { parse_xml } from '../../../shared/content/xml.ts'
import { validate_roots } from '../../../shared/content/schema.ts'
import { new_diagnostics } from '../../../shared/diag.ts'
import { map_diagram } from '../../../shared/research/diagram.tsx'
import { to_html } from '../../../shared/vnode/vnode.tsx'
import { empty_block, block_xml } from '../../../shared/research/blocks.ts'
const drawing = () => ({ version: 1, positions: { a: { x: 0, y: 0, width: 160, height: 80 } }, routes: { 'a→b': [{ x: 160, y: 40 }, { x: 200, y: 40 }, { x: 200, y: 120 }] }, decorations: [{ id: 'rect', kind: 'rectangle', x: -40, y: 20, width: 120, height: 80, text: '', color: '#123456', border: 'primary', fill: true }, { id: 'text', kind: 'text', x: 20, y: 120, width: 160, height: 40, text: '<label>', color: 'primary', runs: [{ text: '<label>', bold: true }] }, { id: 'arrow', kind: 'elbow', x: 0, y: 0, width: 120, height: 80, text: '', color: 'primary', points: [{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 80 }], end_style: 'diamond' }] })
test('figure documents retain shapes and routes but never save the editor camera', () => {
    const data = figure_drawing(JSON.stringify({ ...drawing(), view: { x: 30, y: 40, scale: 2 } }))
    assert.equal(data.decorations.length, 3); assert.equal(data.positions.a.x, 0); assert(!('view' in data)); assert.equal(data.routes['a→b'].length, 3)
})
test('figure documents reject malformed bounds, unsafe images and oversized payloads', () => {
    for (const patch of [{ width: Infinity }, { x: 1e9 }, { kind: 'script' }, { color: 'url(javascript:alert(1))' }, { image: 'javascript:alert(1)' }]) {
        const data = drawing(); Object.assign(data.decorations[0], patch); assert.throws(() => figure_drawing(JSON.stringify(data)))
    }
    assert.throws(() => figure_drawing('x'.repeat(400001)))
})
test('figure SVG renders authored shapes and connectors inside an origin crop', () => {
    const map = parse_xml('<map><node id="a" name="Start" x="0" y="0"/><node id="b" name="End" x="240" y="100"/><edge from="a" to="b"/></map>', 'map.xml')[0]
    map.attrs.drawing = JSON.stringify(drawing())
    const html = to_html(map_diagram(map, 'Diagram', 'figure-test'))
    assert.match(html, /viewBox="0 0 /); assert.match(html, /clip-path="url\(#figure-test-crop\)"/); assert.match(html, /x="-40"/)
    assert.match(html, /&lt;label&gt;/); assert.match(html, /font-weight="bold"/); assert.match(html, /figure-test-diamond/); assert.match(html, /M160 40 L200 40 L200 120/)
})
test('legacy figure maps also clip negative coordinates without shifting the origin', () => {
    const map = parse_xml('<map><node id="a" name="Hidden" x="-400" y="-400"/><node id="b" name="Visible" x="0" y="0"/></map>', 'map.xml')[0]
    assert.match(to_html(map_diagram(map, '', 'legacy')), /viewBox="0 0 /)
})
test('saved connector bends reconnect to node ports and legacy elbows retain their orientation', () => {
    const map = parse_xml('<map><node id="a" x="0" y="0"/><node id="b" x="240" y="120"/><edge from="a" to="b"/></map>', 'map.xml')[0]
    const data = drawing()
    data.routes['a→b'] = [{ x: 200, y: 40 }, { x: 200, y: 140 }]
    Object.assign(data.decorations[2], { points: undefined, reverse_x: true, reverse_y: true })
    map.attrs.drawing = JSON.stringify(data)
    const html = to_html(map_diagram(map, '', 'bends'))
    assert.match(html, /M160 40 L200 40 L200 140 L240 140/)
    assert.match(html, /M120 80 L60 80 L60 0 L0 0/)
})
test('drawing attributes are confined to research maps and malformed JSON is a validation error', () => {
    const roots = parse_xml('<project id="diagram" name="Diagram" date="2026"><research><point name="One"><fig><map drawing="bad"/></fig></point></research></project>', 'project.xml')
    const diag = new_diagnostics(); validate_roots(roots, diag); assert(diag.errors.some(message => /JSON|figure|Unexpected/.test(message)))
})

test('empty keyboard starters remain valid content and shape labels render with their styles', () => {
    const body = ['p', 'ol', 'table', 'fig', 'code', 'point'].map(kind => block_xml(empty_block(kind))).join('')
    const roots = parse_xml(`<project id="starters" name="Starters" date="2026"><research><point name="">${body}</point></research></project>`, 'project.xml')
    const diag = new_diagnostics(); validate_roots(roots, diag); assert.deepEqual(diag.errors, [])
    const map = parse_xml('<map/>', 'map.xml')[0], data = drawing()
    Object.assign(data.decorations[0], { text: 'Shape label', align: 'c', runs: [{ text: 'Shape label', bold: true }] })
    map.attrs.drawing = JSON.stringify(data)
    const html = to_html(map_diagram(map, '', 'labels'))
    assert.match(html, /Shape label/); assert.match(html, /text-anchor="middle"/)
    const empty = to_html(map_diagram(parse_xml('<map/>', 'map.xml')[0], '', 'empty'))
    assert.match(empty, /width="10" height="10"/)
})
