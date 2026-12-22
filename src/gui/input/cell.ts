/** Digits follow the numpad's layout: 7 is the top left cell and 3 the bottom right. */
export function cell(r: { x: number, y: number, width: number, height: number }, digit: number) {
    const column = (digit - 1) % 3, row = 2 - Math.floor((digit - 1) / 3)
    return { x: r.x + r.width * column / 3, y: r.y + r.height * row / 3, width: r.width / 3, height: r.height / 3 }
}
