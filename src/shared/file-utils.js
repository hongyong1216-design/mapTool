/**
 * 文件下载与 ZIP 打包（纯浏览器端）
 *
 * 用法：
 *   import { downloadBlob, downloadZip, saveToFolder } from '../../shared/file-utils.js'
 *
 * 通用约定：
 *   files: Array<{ name: string, blob: Blob }>
 */

// ─── CRC32 ─────────────────────────────────────────

const crc32Table = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
    }
    t[i] = c
  }
  return t
})()

function crc32(data) {
  let crc = 0xFFFFFFFF
  for (let i = 0; i < data.length; i++) {
    crc = (crc >>> 8) ^ crc32Table[(crc ^ data[i]) & 0xFF]
  }
  return (crc ^ 0xFFFFFFFF) >>> 0
}

// ─── ZIP 打包（store 模式，PNG 已压缩无需再压）─────

export async function buildZip(files) {
  const encoder = new TextEncoder()
  const localChunks = []
  const entries = []
  let offset = 0

  for (const file of files) {
    const data = new Uint8Array(await file.blob.arrayBuffer())
    const nameBytes = encoder.encode(file.name)
    const crc = crc32(data)

    const header = new Uint8Array(30 + nameBytes.length)
    const dv = new DataView(header.buffer)
    dv.setUint32(0, 0x04034b50, true)
    dv.setUint16(4, 0x14, true)
    dv.setUint16(6, 0x0800, true)
    dv.setUint16(8, 0, true)
    dv.setUint16(10, 0, true)
    dv.setUint16(12, 0x21, true)
    dv.setUint32(14, crc, true)
    dv.setUint32(18, data.length, true)
    dv.setUint32(22, data.length, true)
    dv.setUint16(26, nameBytes.length, true)
    dv.setUint16(28, 0, true)
    header.set(nameBytes, 30)

    localChunks.push(header, data)
    entries.push({ nameBytes, crc, size: data.length, offset })
    offset += header.length + data.length
  }

  const centralChunks = []
  let centralSize = 0
  for (const e of entries) {
    const h = new Uint8Array(46 + e.nameBytes.length)
    const dv = new DataView(h.buffer)
    dv.setUint32(0, 0x02014b50, true)
    dv.setUint16(4, 0x14, true)
    dv.setUint16(6, 0x14, true)
    dv.setUint16(8, 0x0800, true)
    dv.setUint16(10, 0, true)
    dv.setUint16(12, 0, true)
    dv.setUint16(14, 0x21, true)
    dv.setUint32(16, e.crc, true)
    dv.setUint32(20, e.size, true)
    dv.setUint32(24, e.size, true)
    dv.setUint16(28, e.nameBytes.length, true)
    dv.setUint16(30, 0, true)
    dv.setUint16(32, 0, true)
    dv.setUint16(34, 0, true)
    dv.setUint16(36, 0, true)
    dv.setUint32(38, 0, true)
    dv.setUint32(42, e.offset, true)
    h.set(e.nameBytes, 46)
    centralChunks.push(h)
    centralSize += h.length
  }

  const eocd = new Uint8Array(22)
  const dv = new DataView(eocd.buffer)
  dv.setUint32(0, 0x06054b50, true)
  dv.setUint16(4, 0, true)
  dv.setUint16(6, 0, true)
  dv.setUint16(8, entries.length, true)
  dv.setUint16(10, entries.length, true)
  dv.setUint32(12, centralSize, true)
  dv.setUint32(16, offset, true)
  dv.setUint16(20, 0, true)

  return new Blob([...localChunks, ...centralChunks, eocd], { type: 'application/zip' })
}

// ─── 下载 ─────────────────────────────────────────

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export async function downloadZip(files, zipName) {
  const blob = await buildZip(files)
  downloadBlob(blob, zipName)
}

export async function saveToFolder(files, { onProgress } = {}) {
  if (!window.showDirectoryPicker) {
    throw new Error('当前浏览器不支持文件夹保存，请用 Chrome / Edge 或选 ZIP 下载')
  }
  const dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' })
  for (let i = 0; i < files.length; i++) {
    const f = files[i]
    const fh = await dirHandle.getFileHandle(f.name, { create: true })
    const w = await fh.createWritable()
    await w.write(f.blob)
    await w.close()
    onProgress?.(i + 1, files.length)
  }
}

// ─── Toast ─────────────────────────────────────────
// 需要页面里有一个 id="toast" 的元素，沿用 base.css 的 .toast 样式

let toastTimer = null
export function showToast(msg, timeout = 3000) {
  const t = document.getElementById('toast')
  if (!t) return
  t.textContent = msg
  t.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => t.classList.remove('show'), timeout)
}
