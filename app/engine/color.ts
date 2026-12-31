// Match the hex forms supported by 2D layers. Three.Color itself only takes RGB.
export const defaultMetal = '#e3e6ec'
function rgba(value: string) {
  const hex = value.slice(1)
  return (hex.length === 3 ? Array.from(hex, (c) => c + c).join('') : hex).padEnd(8, 'f')
}
export function blendColor(a = defaultMetal, b = defaultMetal, t: number) {
  if (a === b) return a
  const start = rgba(a),
    end = rgba(b)
  let value = '#'
  for (let i = 0; i < 8; i += 2) {
    const from = parseInt(start.slice(i, i + 2), 16)
    const to = parseInt(end.slice(i, i + 2), 16)
    value += Math.round(from + (to - from) * t)
      .toString(16)
      .padStart(2, '0')
  }
  return value
}
