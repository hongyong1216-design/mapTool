// ─── 状态 ──────────────────────────────────────────────

const state = {
  image: null,
  imageURL: null,
  bboxes: [],
  outputs: [],
}

const $ = (id) => document.getElementById(id)

function getOptions() {
  const sizePreset = $('sizePreset').value
  let outW, outH
  if (sizePreset === 'custom') {
    outW = parseInt($('customW').value) || 128
    outH = parseInt($('customH').value) || 128
  } else {
    const [w, h] = sizePreset.split(',').map(Number)
    outW = w; outH = h
  }
  return {
    mode: $('mode').value,
    cols: Math.max(1, parseInt($('cols').value) || 4),
    rows: Math.max(1, parseInt($('rows').value) || 4),
    outW, outH,
    tolerance: parseInt($('tolerance').value) || 30,
    padding: parseInt($('padding').value) || 0,
    namePrefix: ($('namePrefix').value || 'sprite').trim(),
  }
}

// ─── 核心算法（移植自 process-sprites.js）──────────────

function colorDistance(r1, g1, b1, r2, g2, b2) {
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2)
}

function floodFillRemoveWhite(imageData, width, height, tolerance) {
  const data = imageData.data
  const totalPixels = width * height
  const visited = new Uint8Array(totalPixels)
  const bgR = 255, bgG = 255, bgB = 255
  const softEdge = tolerance * 1.5

  const queue = []
  for (let x = 0; x < width; x++) {
    queue.push(x)
    queue.push((height - 1) * width + x)
  }
  for (let y = 1; y < height - 1; y++) {
    queue.push(y * width)
    queue.push(y * width + (width - 1))
  }
  for (const idx of queue) visited[idx] = 1

  let head = 0
  while (head < queue.length) {
    const idx = queue[head++]
    const pi = idx * 4
    const r = data[pi], g = data[pi + 1], b = data[pi + 2]
    const dist = colorDistance(r, g, b, bgR, bgG, bgB)

    if (dist < tolerance) {
      data[pi + 3] = 0
      const x = idx % width
      const y = (idx - x) / width
      if (x > 0 && !visited[idx - 1]) { visited[idx - 1] = 1; queue.push(idx - 1) }
      if (x < width - 1 && !visited[idx + 1]) { visited[idx + 1] = 1; queue.push(idx + 1) }
      if (y > 0 && !visited[idx - width]) { visited[idx - width] = 1; queue.push(idx - width) }
      if (y < height - 1 && !visited[idx + width]) { visited[idx + width] = 1; queue.push(idx + width) }
    } else if (dist < softEdge) {
      const alpha = Math.round(((dist - tolerance) / (softEdge - tolerance)) * 255)
      data[pi + 3] = Math.min(data[pi + 3], alpha)
    }
  }
  return imageData
}

function autoCrop(imageData, width, height) {
  const data = imageData.data
  let minX = width, minY = height, maxX = 0, maxY = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 0) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < minX || maxY < minY) return null
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
}

function processOneImage(srcCanvas, outW, outH, tolerance, padding) {
  const width = srcCanvas.width
  const height = srcCanvas.height

  const tmp = document.createElement('canvas')
  tmp.width = width; tmp.height = height
  const tctx = tmp.getContext('2d', { willReadFrequently: true })
  tctx.drawImage(srcCanvas, 0, 0)
  let imageData = tctx.getImageData(0, 0, width, height)
  imageData = floodFillRemoveWhite(imageData, width, height, tolerance)
  tctx.putImageData(imageData, 0, 0)

  const crop = autoCrop(imageData, width, height)
  if (!crop || crop.w < 2 || crop.h < 2) return null

  const out = document.createElement('canvas')
  out.width = outW; out.height = outH
  const octx = out.getContext('2d')
  octx.imageSmoothingEnabled = true
  octx.imageSmoothingQuality = 'high'

  const innerW = outW - padding * 2
  const innerH = outH - padding * 2
  const scale = Math.min(innerW / crop.w, innerH / crop.h)
  const drawW = Math.round(crop.w * scale)
  const drawH = Math.round(crop.h * scale)
  const offsetX = Math.round((outW - drawW) / 2)
  const offsetY = outH - padding - drawH

  octx.drawImage(tmp, crop.x, crop.y, crop.w, crop.h, offsetX, offsetY, drawW, drawH)
  return out
}

// ─── 智能识别：连通区域 + bbox 合并 ────────────────────

function detectAuto(image, tolerance) {
  const w = image.width, h = image.height
  const tmp = document.createElement('canvas')
  tmp.width = w; tmp.height = h
  const ctx = tmp.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(image, 0, 0)

  const imageData = ctx.getImageData(0, 0, w, h)
  floodFillRemoveWhite(imageData, w, h, tolerance)
  const data = imageData.data
  const visited = new Uint8Array(w * h)
  const bboxes = []
  const minSize = Math.max(8, Math.min(w, h) / 100)

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x
      if (visited[idx]) continue
      if (data[idx * 4 + 3] === 0) {
        visited[idx] = 1
        continue
      }

      const queue = [idx]
      visited[idx] = 1
      let minX = x, minY = y, maxX = x, maxY = y
      let head = 0

      while (head < queue.length) {
        const cur = queue[head++]
        const cx = cur % w
        const cy = (cur - cx) / w

        if (cx < minX) minX = cx
        if (cx > maxX) maxX = cx
        if (cy < minY) minY = cy
        if (cy > maxY) maxY = cy

        if (cx > 0) {
          const ni = cur - 1
          if (!visited[ni]) {
            visited[ni] = 1
            if (data[ni * 4 + 3] > 0) queue.push(ni)
          }
        }
        if (cx < w - 1) {
          const ni = cur + 1
          if (!visited[ni]) {
            visited[ni] = 1
            if (data[ni * 4 + 3] > 0) queue.push(ni)
          }
        }
        if (cy > 0) {
          const ni = cur - w
          if (!visited[ni]) {
            visited[ni] = 1
            if (data[ni * 4 + 3] > 0) queue.push(ni)
          }
        }
        if (cy < h - 1) {
          const ni = cur + w
          if (!visited[ni]) {
            visited[ni] = 1
            if (data[ni * 4 + 3] > 0) queue.push(ni)
          }
        }
      }

      const bw = maxX - minX + 1
      const bh = maxY - minY + 1
      if (bw >= minSize && bh >= minSize) {
        bboxes.push({ x: minX, y: minY, w: bw, h: bh })
      }
    }
  }

  const mergeThreshold = Math.max(8, Math.min(w, h) / 50)
  return sortBboxes(mergeBboxes(bboxes, mergeThreshold))
}

function mergeBboxes(bboxes, threshold) {
  let changed = true
  while (changed) {
    changed = false
    outer: for (let i = 0; i < bboxes.length; i++) {
      for (let j = i + 1; j < bboxes.length; j++) {
        const a = bboxes[i], b = bboxes[j]
        const dx = Math.max(0, Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w)))
        const dy = Math.max(0, Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h)))
        if (Math.max(dx, dy) < threshold) {
          const minX = Math.min(a.x, b.x)
          const minY = Math.min(a.y, b.y)
          const maxX = Math.max(a.x + a.w, b.x + b.w)
          const maxY = Math.max(a.y + a.h, b.y + b.h)
          bboxes[i] = { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
          bboxes.splice(j, 1)
          changed = true
          break outer
        }
      }
    }
  }
  return bboxes
}

function sortBboxes(bboxes) {
  if (bboxes.length === 0) return bboxes
  const avgH = bboxes.reduce((s, b) => s + b.h, 0) / bboxes.length
  const rowGap = avgH * 0.5
  return bboxes.slice().sort((a, b) => {
    const cy_a = a.y + a.h / 2, cy_b = b.y + b.h / 2
    if (Math.abs(cy_a - cy_b) > rowGap) return cy_a - cy_b
    return a.x - b.x
  })
}

function detectGrid(image, cols, rows) {
  const w = image.width, h = image.height
  const cellW = Math.floor(w / cols)
  const cellH = Math.floor(h / rows)
  const bboxes = []
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      bboxes.push({
        x: col * cellW,
        y: row * cellH,
        w: cellW,
        h: cellH,
      })
    }
  }
  return bboxes
}

// ─── 图片加载 ──────────────────────────────────────────

async function loadImageFile(file) {
  if (state.imageURL) URL.revokeObjectURL(state.imageURL)
  clearOutputs()

  const url = URL.createObjectURL(file)
  state.imageURL = url

  const img = new Image()
  try {
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = () => reject(new Error('图片加载失败'))
      img.src = url
    })
  } catch (e) {
    showToast(e.message)
    return
  }

  state.image = img

  $('uploadZone').classList.add('hidden')
  $('previewArea').classList.remove('hidden')

  const previewImg = $('previewImg')
  await new Promise((resolve) => {
    previewImg.onload = resolve
    previewImg.src = url
  })

  detect()
}

function detect() {
  if (!state.image) return
  const opts = getOptions()
  if (opts.mode === 'grid') {
    state.bboxes = detectGrid(state.image, opts.cols, opts.rows)
  } else {
    state.bboxes = detectAuto(state.image, opts.tolerance)
  }
  renderBboxes()
}

// ─── 渲染 bbox 框选 ────────────────────────────────────

function renderBboxes() {
  const overlay = $('previewOverlay')
  const layer = $('bboxLayer')
  const img = $('previewImg')

  const displayW = img.clientWidth
  const displayH = img.clientHeight
  const dpr = window.devicePixelRatio || 1

  overlay.width = displayW * dpr
  overlay.height = displayH * dpr
  overlay.style.width = displayW + 'px'
  overlay.style.height = displayH + 'px'
  layer.style.width = displayW + 'px'
  layer.style.height = displayH + 'px'

  const scale = displayW / state.image.width

  const ctx = overlay.getContext('2d')
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, displayW, displayH)
  ctx.strokeStyle = '#2563eb'
  ctx.lineWidth = 2
  ctx.fillStyle = 'rgba(37, 99, 235, 0.08)'

  layer.innerHTML = ''

  state.bboxes.forEach((bbox, i) => {
    const x = bbox.x * scale
    const y = bbox.y * scale
    const w = bbox.w * scale
    const h = bbox.h * scale

    ctx.fillRect(x, y, w, h)
    ctx.strokeRect(x, y, w, h)

    const label = document.createElement('div')
    label.className = 'bbox-label'
    label.textContent = i + 1
    label.style.left = x + 'px'
    label.style.top = y + 'px'
    layer.appendChild(label)

    const del = document.createElement('div')
    del.className = 'bbox-delete'
    del.textContent = '×'
    del.style.left = (x + w) + 'px'
    del.style.top = y + 'px'
    del.title = '删除该框'
    del.dataset.idx = i
    del.addEventListener('click', (e) => {
      e.stopPropagation()
      const idx = parseInt(e.currentTarget.dataset.idx)
      state.bboxes.splice(idx, 1)
      renderBboxes()
    })
    layer.appendChild(del)
  })

  $('bboxInfo').textContent = `识别到 ${state.bboxes.length} 个瓦片`
  $('generateBtn').disabled = state.bboxes.length === 0
}

// ─── 生成 ──────────────────────────────────────────────

async function generate() {
  const opts = getOptions()
  const total = state.bboxes.length
  const btn = $('generateBtn')
  btn.disabled = true
  const originalText = btn.textContent

  clearOutputs()
  const outputs = []

  for (let i = 0; i < total; i++) {
    const bbox = state.bboxes[i]

    const cell = document.createElement('canvas')
    cell.width = bbox.w
    cell.height = bbox.h
    const cctx = cell.getContext('2d')
    cctx.drawImage(state.image,
      bbox.x, bbox.y, bbox.w, bbox.h,
      0, 0, bbox.w, bbox.h)

    const result = processOneImage(cell, opts.outW, opts.outH, opts.tolerance, opts.padding)
    if (!result) continue

    const blob = await new Promise(r => result.toBlob(r, 'image/png'))
    const url = URL.createObjectURL(blob)
    const name = `${opts.namePrefix}_${i}.png`
    outputs.push({ name, blob, url, w: result.width, h: result.height })

    btn.textContent = `处理中 ${i + 1}/${total}…`
    if (i % 4 === 3) await new Promise(r => setTimeout(r, 0))
  }

  state.outputs = outputs
  btn.disabled = false
  btn.textContent = originalText
  renderOutputs()

  if (outputs.length === 0) {
    showToast('未生成任何瓦片，可尝试调高白底容差或换一张图')
  } else {
    setTimeout(() => $('outputCard').scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }
}

function clearOutputs() {
  state.outputs.forEach(o => URL.revokeObjectURL(o.url))
  state.outputs = []
  $('outputCard').classList.add('hidden')
  $('outputGrid').innerHTML = ''
}

function renderOutputs() {
  const grid = $('outputGrid')
  $('outputCard').classList.remove('hidden')
  $('outputInfo').textContent = `生成 ${state.outputs.length} 个瓦片`
  grid.innerHTML = ''

  state.outputs.forEach((out) => {
    const card = document.createElement('div')
    card.className = 'tile-card'
    const thumb = document.createElement('div')
    thumb.className = 'tile-thumb'
    const img = document.createElement('img')
    img.src = out.url
    img.alt = out.name
    thumb.appendChild(img)
    card.appendChild(thumb)

    const name = document.createElement('div')
    name.className = 'name'
    name.textContent = out.name
    card.appendChild(name)

    const size = document.createElement('div')
    size.className = 'size'
    size.textContent = `${out.w} × ${out.h}`
    card.appendChild(size)

    const btn = document.createElement('button')
    btn.className = 'secondary'
    btn.textContent = '下载'
    btn.onclick = () => downloadOne(out)
    card.appendChild(btn)

    grid.appendChild(card)
  })
}

function downloadOne(out) {
  const a = document.createElement('a')
  a.href = out.url
  a.download = out.name
  document.body.appendChild(a)
  a.click()
  a.remove()
}

// ─── ZIP 自实现（无压缩 store 模式，PNG 已压缩）────────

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

async function buildZip(files) {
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

async function downloadZip() {
  if (state.outputs.length === 0) return
  const opts = getOptions()
  const btn = $('saveZipBtn')
  const original = btn.textContent
  btn.disabled = true
  btn.textContent = '打包中…'

  try {
    const zipBlob = await buildZip(state.outputs)
    const url = URL.createObjectURL(zipBlob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${opts.namePrefix}_tiles.zip`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
    showToast(`已下载 ${state.outputs.length} 个瓦片`)
  } catch (e) {
    showToast('打包失败: ' + e.message)
  } finally {
    btn.disabled = false
    btn.textContent = original
  }
}

async function saveToFolder() {
  if (state.outputs.length === 0) return
  if (!window.showDirectoryPicker) {
    showToast('当前浏览器不支持，请用 Chrome / Edge 或选 ZIP 下载')
    return
  }

  let dirHandle
  try {
    dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' })
  } catch (e) {
    if (e.name !== 'AbortError') showToast('选择文件夹失败: ' + e.message)
    return
  }

  const btn = $('saveFolderBtn')
  const original = btn.textContent
  btn.disabled = true

  try {
    for (let i = 0; i < state.outputs.length; i++) {
      const out = state.outputs[i]
      const fh = await dirHandle.getFileHandle(out.name, { create: true })
      const w = await fh.createWritable()
      await w.write(out.blob)
      await w.close()
      btn.textContent = `保存中 ${i + 1}/${state.outputs.length}…`
    }
    showToast(`已保存 ${state.outputs.length} 个瓦片到文件夹`)
  } catch (e) {
    showToast('保存失败: ' + e.message)
  } finally {
    btn.disabled = false
    btn.textContent = original
  }
}

// ─── Toast ─────────────────────────────────────────────

let toastTimer = null
function showToast(msg) {
  const t = $('toast')
  t.textContent = msg
  t.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => t.classList.remove('show'), 3000)
}

// ─── 重置 ──────────────────────────────────────────────

function changeImage() {
  if (state.imageURL) {
    URL.revokeObjectURL(state.imageURL)
    state.imageURL = null
  }
  state.image = null
  state.bboxes = []
  clearOutputs()
  $('previewArea').classList.add('hidden')
  $('uploadZone').classList.remove('hidden')
  $('fileInput').value = ''
}

// ─── 事件绑定 ──────────────────────────────────────────

function setupUI() {
  const uploadZone = $('uploadZone')
  const fileInput = $('fileInput')

  uploadZone.onclick = () => fileInput.click()
  fileInput.onchange = (e) => {
    const file = e.target.files[0]
    if (file) loadImageFile(file)
  }

  ;['dragenter', 'dragover'].forEach(ev => {
    uploadZone.addEventListener(ev, e => {
      e.preventDefault()
      uploadZone.classList.add('dragging')
    })
  })
  ;['dragleave', 'drop'].forEach(ev => {
    uploadZone.addEventListener(ev, e => {
      e.preventDefault()
      uploadZone.classList.remove('dragging')
    })
  })
  uploadZone.addEventListener('drop', e => {
    const file = e.dataTransfer.files[0]
    if (file && file.type.startsWith('image/')) loadImageFile(file)
  })

  document.body.addEventListener('dragover', e => e.preventDefault())
  document.body.addEventListener('drop', e => {
    e.preventDefault()
    const file = e.dataTransfer.files[0]
    if (file && file.type.startsWith('image/')) loadImageFile(file)
  })

  $('mode').onchange = (e) => {
    document.querySelectorAll('.grid-only').forEach(el => {
      el.classList.toggle('hidden', e.target.value !== 'grid')
    })
    if (state.image) detect()
  }

  $('sizePreset').onchange = (e) => {
    document.querySelectorAll('.custom-size').forEach(el => {
      el.classList.toggle('hidden', e.target.value !== 'custom')
    })
  }

  ;['cols', 'rows', 'tolerance'].forEach(id => {
    $(id).addEventListener('change', () => {
      if (state.image) detect()
    })
  })

  $('reDetectBtn').onclick = detect
  $('changeImageBtn').onclick = changeImage
  $('generateBtn').onclick = generate
  $('saveZipBtn').onclick = downloadZip
  $('saveFolderBtn').onclick = saveToFolder

  let resizeTimer
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => {
      if (state.image && state.bboxes.length > 0) renderBboxes()
    }, 100)
  })
}

setupUI()
$('generateBtn').disabled = true
