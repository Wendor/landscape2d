export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

const millimetresPerUnit = { 'мм': 1, 'см': 10, 'м': 1000 }
const measurementFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 })

export function parseLength(text: string): Result<number> {
  const match = /^([+−-]?(?:\d+(?:[.,]\d+)?|[.,]\d+))\s*(мм|см|м)?$/u.exec(text.trim())
  if (match) {
    const unit = (match[2] ?? 'м') as keyof typeof millimetresPerUnit
    const value = Number(match[1].replace('−', '-').replace(',', '.')) * millimetresPerUnit[unit]
    if (Number.isFinite(value)) return { ok: true, value }
  }
  return { ok: false, error: 'Введите число в метрах, сантиметрах или миллиметрах.' }
}

export function formatMeasurement(value: number): string {
  return measurementFormat.format(value)
}

export function formatMetres(mm: number): string {
  return `${formatMeasurement(mm / 1000)} м`
}
