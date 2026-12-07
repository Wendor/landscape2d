import type { ProjectDocument } from '../domain/project'
import type { Result } from '../domain/units'
import { readProject, validateProject } from './format'

const MAX_ENTRY_BYTES = 50 * 1024 * 1024
const MAX_TOTAL_BYTES = 60 * 1024 * 1024

const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[i] = c >>> 0
  }
  return table
})()

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i += 1) {
    crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

const base64Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const base64Lookup = (() => {
  const table = new Int16Array(256).fill(-1)
  for (let i = 0; i < base64Alphabet.length; i += 1) {
    table[base64Alphabet.charCodeAt(i)] = i
  }
  return table
})()

function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]
    const has1 = i + 1 < bytes.length
    const has2 = i + 2 < bytes.length
    const b1 = has1 ? bytes[i + 1] : 0
    const b2 = has2 ? bytes[i + 2] : 0
    const triplet = (b0 << 16) | (b1 << 8) | b2
    parts.push(
      base64Alphabet[(triplet >> 18) & 0x3f],
      base64Alphabet[(triplet >> 12) & 0x3f],
      has1 ? base64Alphabet[(triplet >> 6) & 0x3f] : '=',
      has2 ? base64Alphabet[triplet & 0x3f] : '=',
    )
  }
  return parts.join('')
}

function base64ToBytes(base64: string): Uint8Array | undefined {
  const clean = base64.replace(/\s+/gu, '')
  if (clean.length % 4 !== 0) return undefined
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0
  const out = new Uint8Array((clean.length / 4) * 3 - padding)
  let outPos = 0
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = base64Lookup[clean.charCodeAt(i)]
    const c1 = base64Lookup[clean.charCodeAt(i + 1)]
    const c2 = clean[i + 2] === '=' ? 0 : base64Lookup[clean.charCodeAt(i + 2)]
    const c3 = clean[i + 3] === '=' ? 0 : base64Lookup[clean.charCodeAt(i + 3)]
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) return undefined
    const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3
    out[outPos++] = (triplet >> 16) & 0xff
    if (clean[i + 2] !== '=') out[outPos++] = (triplet >> 8) & 0xff
    if (clean[i + 3] !== '=') out[outPos++] = triplet & 0xff
  }
  return out
}

async function runStream(stream: TransformStream<Uint8Array, Uint8Array>, input: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  const writer = stream.writable.getWriter()
  const reader = stream.readable.getReader()
  const writePromise = writer.write(input).then(() => writer.close())
  writePromise.catch(() => {})
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      if (value) {
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel()
          throw new Error('Размер распакованного архива превышает допустимый предел.')
        }
        chunks.push(value)
      }
    }
    await writePromise
  } catch (err) {
    await reader.cancel().catch(() => {})
    await writer.abort().catch(() => {})
    throw err
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

async function compressDeflateRaw(data: Uint8Array): Promise<{ method: 0 | 8; payload: Uint8Array }> {
  if (typeof CompressionStream === 'function') {
    try {
      const compressed = await runStream(
        new CompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>,
        data,
        MAX_ENTRY_BYTES,
      )
      if (compressed.byteLength < data.byteLength) {
        return { method: 8, payload: compressed }
      }
    } catch {
      return { method: 0, payload: data }
    }
  }
  return { method: 0, payload: data }
}

async function decompressStreamData(format: 'deflate-raw' | 'gzip', data: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Браузер не поддерживает распаковку сжатых данных.')
  }
  return runStream(
    new DecompressionStream(format) as unknown as TransformStream<Uint8Array, Uint8Array>,
    data,
    maxBytes,
  )
}

interface ZipWriteEntry {
  nameBytes: Uint8Array
  raw: Uint8Array
  payload: Uint8Array
  method: 0 | 8
  crc: number
}

function buildZip(entries: readonly ZipWriteEntry[]): Uint8Array {
  let localTotal = 0
  let cdTotal = 0
  for (const entry of entries) {
    localTotal += 30 + entry.nameBytes.length + entry.payload.length
    cdTotal += 46 + entry.nameBytes.length
  }
  const out = new Uint8Array(localTotal + cdTotal + 22)
  const view = new DataView(out.buffer)
  const offsets: number[] = []
  let pos = 0

  for (const entry of entries) {
    offsets.push(pos)
    view.setUint32(pos, 0x04034b50, true)
    view.setUint16(pos + 4, 20, true)
    view.setUint16(pos + 6, 0x0800, true)
    view.setUint16(pos + 8, entry.method, true)
    view.setUint16(pos + 10, 0, true)
    view.setUint16(pos + 12, 0x5421, true)
    view.setUint32(pos + 14, entry.crc, true)
    view.setUint32(pos + 18, entry.payload.length, true)
    view.setUint32(pos + 22, entry.raw.length, true)
    view.setUint16(pos + 26, entry.nameBytes.length, true)
    view.setUint16(pos + 28, 0, true)
    out.set(entry.nameBytes, pos + 30)
    out.set(entry.payload, pos + 30 + entry.nameBytes.length)
    pos += 30 + entry.nameBytes.length + entry.payload.length
  }

  const cdOffset = pos
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]
    view.setUint32(pos, 0x02014b50, true)
    view.setUint16(pos + 4, 20, true)
    view.setUint16(pos + 6, 20, true)
    view.setUint16(pos + 8, 0x0800, true)
    view.setUint16(pos + 10, entry.method, true)
    view.setUint16(pos + 12, 0, true)
    view.setUint16(pos + 14, 0x5421, true)
    view.setUint32(pos + 16, entry.crc, true)
    view.setUint32(pos + 20, entry.payload.length, true)
    view.setUint32(pos + 24, entry.raw.length, true)
    view.setUint16(pos + 28, entry.nameBytes.length, true)
    view.setUint16(pos + 30, 0, true)
    view.setUint16(pos + 32, 0, true)
    view.setUint16(pos + 34, 0, true)
    view.setUint16(pos + 36, 0, true)
    view.setUint32(pos + 38, 0, true)
    view.setUint32(pos + 42, offsets[i], true)
    out.set(entry.nameBytes, pos + 46)
    pos += 46 + entry.nameBytes.length
  }

  view.setUint32(pos, 0x06054b50, true)
  view.setUint16(pos + 4, 0, true)
  view.setUint16(pos + 6, 0, true)
  view.setUint16(pos + 8, entries.length, true)
  view.setUint16(pos + 10, entries.length, true)
  view.setUint32(pos + 12, cdTotal, true)
  view.setUint32(pos + 16, cdOffset, true)
  view.setUint16(pos + 20, 0, true)
  return out
}

function isSafeArchivePath(name: string): boolean {
  if (!name || name.includes('\0') || name.startsWith('/') || name.startsWith('\\')) return false
  return !name.split(/[/\\]/u).some((segment) => segment === '..')
}

async function readZipEntries(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  if (bytes.length < 22) throw new Error('Файл архива повреждён или обрезан.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const minOffset = Math.max(0, bytes.length - 22 - 65535)
  let eocdOffset = -1
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset < 0) throw new Error('Архив проекта повреждён: не найден каталог файлов.')

  const entryCount = view.getUint16(eocdOffset + 10, true)
  const cdSize = view.getUint32(eocdOffset + 12, true)
  const cdOffset = view.getUint32(eocdOffset + 16, true)
  if (cdOffset + cdSize > eocdOffset) throw new Error('Архив проекта повреждён.')

  const decoder = new TextDecoder('utf-8', { fatal: true })
  const result = new Map<string, Uint8Array>()
  let totalUncompressed = 0
  let cursor = cdOffset

  for (let i = 0; i < entryCount; i += 1) {
    if (cursor + 46 > cdOffset + cdSize || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error('Заголовок файла в архиве повреждён.')
    }
    const method = view.getUint16(cursor + 10, true)
    const crc = view.getUint32(cursor + 16, true)
    const compressedSize = view.getUint32(cursor + 20, true)
    const uncompressedSize = view.getUint32(cursor + 24, true)
    const nameLen = view.getUint16(cursor + 28, true)
    const extraLen = view.getUint16(cursor + 30, true)
    const commentLen = view.getUint16(cursor + 32, true)
    const localOffset = view.getUint32(cursor + 42, true)
    if (cursor + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) {
      throw new Error('Архив проекта повреждён.')
    }
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen))
    cursor += 46 + nameLen + extraLen + commentLen

    if (!isSafeArchivePath(name)) throw new Error('Недопустимый путь файла внутри архива.')
    if (method !== 0 && method !== 8) throw new Error('Неподдерживаемый метод сжатия в архиве.')
    if (uncompressedSize > MAX_ENTRY_BYTES || totalUncompressed + uncompressedSize > MAX_TOTAL_BYTES) {
      throw new Error('Размер распакованного архива превышает допустимый предел.')
    }
    if (localOffset + 30 > cdOffset || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error('Локальный заголовок файла в архиве повреждён.')
    }
    const lfhNameLen = view.getUint16(localOffset + 26, true)
    const lfhExtraLen = view.getUint16(localOffset + 28, true)
    const payloadStart = localOffset + 30 + lfhNameLen + lfhExtraLen
    const payloadEnd = payloadStart + compressedSize
    if (payloadEnd > cdOffset) throw new Error('Данные файла в архиве обрезаны.')

    const compressed = bytes.subarray(payloadStart, payloadEnd)
    const unpacked = method === 0
      ? bytes.slice(payloadStart, payloadEnd)
      : await decompressStreamData('deflate-raw', compressed, MAX_ENTRY_BYTES)
    if (unpacked.length !== uncompressedSize || crc32(unpacked) !== crc) {
      throw new Error('Контрольная сумма файла в архиве не совпадает (файл повреждён).')
    }
    totalUncompressed += unpacked.length
    result.set(name, unpacked)
  }

  return result
}

export async function packProjectArchive(project: ProjectDocument): Promise<Uint8Array> {
  const encoder = new TextEncoder()
  const entries: ZipWriteEntry[] = []
  let serializable: Record<string, unknown> = project as unknown as Record<string, unknown>

  if (project.backdrop) {
    const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=\s]+)$/u.exec(project.backdrop.dataUrl)
    if (match) {
      const binary = base64ToBytes(match[2])
      if (binary) {
        const ext = match[1] === 'png' ? 'png' : 'jpg'
        const assetName = `backdrop.${ext}`
        const { dataUrl: _omit, ...restBackdrop } = project.backdrop
        void _omit
        serializable = {
          ...project,
          backdrop: { ...restBackdrop, asset: assetName },
        }
        entries.push({
          nameBytes: encoder.encode(assetName),
          raw: binary,
          payload: binary,
          method: 0,
          crc: crc32(binary),
        })
      }
    }
  }

  const jsonBytes = encoder.encode(JSON.stringify(serializable))
  const compressedJson = await compressDeflateRaw(jsonBytes)
  entries.unshift({
    nameBytes: encoder.encode('project.json'),
    raw: jsonBytes,
    payload: compressedJson.payload,
    method: compressedJson.method,
    crc: crc32(jsonBytes),
  })

  return buildZip(entries)
}

export async function unpackProjectArchive(bytes: Uint8Array): Promise<Result<ProjectDocument>> {
  if (!bytes.length) return { ok: false, error: 'Файл проекта пуст.' }

  const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04
  if (isZip) {
    try {
      const entries = await readZipEntries(bytes)
      const jsonBytes = entries.get('project.json')
      if (!jsonBytes) return { ok: false, error: 'Архив повреждён: в файле отсутствует project.json.' }
      const rawText = new TextDecoder('utf-8', { fatal: true }).decode(jsonBytes)
      const parsed: unknown = JSON.parse(rawText)
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>
        if (typeof record.backdrop === 'object' && record.backdrop !== null && !Array.isArray(record.backdrop)) {
          const backdrop = record.backdrop as Record<string, unknown>
          if (typeof backdrop.asset === 'string' && backdrop.dataUrl === undefined) {
            const imgBytes = entries.get(backdrop.asset)
            if (!imgBytes) return { ok: false, error: 'Архив повреждён: не найдена растровая подложка.' }
            const mime = backdrop.asset.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg'
            const { asset: _omit, ...rest } = backdrop
            void _omit
            record.backdrop = {
              ...rest,
              dataUrl: `data:${mime};base64,${bytesToBase64(imgBytes)}`,
            }
          }
        }
      }
      return validateProject(parsed)
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error && err.message ? err.message : 'Архив проекта повреждён.',
      }
    }
  }

  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b
  if (isGzip) {
    try {
      const unpacked = await decompressStreamData('gzip', bytes, MAX_ENTRY_BYTES)
      return readProject(new TextDecoder('utf-8', { fatal: true }).decode(unpacked))
    } catch {
      return { ok: false, error: 'Сжатый файл проекта (.gz) повреждён.' }
    }
  }

  try {
    return readProject(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    return { ok: false, error: 'Файл проекта повреждён. Проверьте кодировку и формат файла.' }
  }
}
