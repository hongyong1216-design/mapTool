import { downloadBlob, downloadZip, saveToFolder, showToast } from '../../shared/file-utils.js'

// ─── 状态 ──────────────────────────────────────────────

const state = {
  image: null,
  imageURL: null,
  imageW: 0,
  imageH: 0,
  displayScale: 1,          // 显示缩放：图片像素 × displayScale = 显示像素
  selection: null,          // { x, y, size } 图片像素坐标
  gridCount: 32,            // 切成 gridCount × gridCount 张
  outputs: [],

  // 交互状态
  dragMode: null,           // null | 'create' | 'move' | 'resize-nw|ne|sw|se'
  dragStart: null,          // 起始坐标快照
}

const HANDLE_DISPLAY_SIZE = 10  // handle 显示像素
const $ = (id) => document.getElementById(id)

// ─── 工具函数 ──────────────────────────────────────────

const clamp = (v, min, max) => Math.max(min, Math.min(max, v))

function snapDown(value, step) {
  return Math.floor(value / step) * step
}

function snapNearest(value, step) {
  return Math.round(value / step) * step
}

// ─── 显示缩放计算 ──────────────────────────────────────

function computeDisplayScale() {
  const editor = $('editor')
  const maxW = editor.clientWidth - 24      // padding
  const maxH = window.innerHeight - 340     // 给工具栏 + header 留位置
  const scale = Math.min(maxW / state.imageW, maxH / state.imageH, 1)
  state.displayScale = scale > 0 ? scale : 1
}

// ─── 渲染 ──────────────────────────────────────────────

function render() {
  const canvas = $('canvas')
  const ctx = canvas.getContext('2d')
  const dpr = window.devicePixelRatio || 1

  const displayW = Math.round(state.imageW * state.displayScale)
  const displayH = Math.round(state.imageH * state.displayScale)

  canvas.style.width = displayW + 'px'
  canvas.style.height = displayH + 'px'
  canvas.width = displayW * dpr
  canvas.height = displayH * dpr

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, displayW, displayH)

  // 图片
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(state.image, 0, 0, displayW, displayH)

  // 选区
  if (state.selection) drawSelection(ctx, displayW, displayH)
}

function drawSelection(ctx, displayW, displayH) {
  const sel = state.selection
  const s = state.displayScale
  const sx = sel.x * s
  const sy = sel.y * s
  const ss = sel.size * s

  // 半透明遮罩
  ctx.fillStyle = 'rgba(0, 0, 0, 0.4)'
  ctx.fillRect(0, 0, displayW, sy)
  ctx.fillRect(0, sy + ss, displayW, displayH - sy - ss)
  ctx.fillRect(0, sy, sx, ss)
  ctx.fillRect(sx + ss, sy, displayW - sx - ss, ss)

  // 切片网格预览
  const count = state.gridCount
  const tilePxDisplay = ss / count
  ctx.strokeStyle = 'rgba(37, 99, 235, 0.55)'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let i = 1; i < count; i++) {
    const x = sx + i * tilePxDisplay
    ctx.moveTo(x, sy)
    ctx.lineTo(x, sy + ss)
    const y = sy + i * tilePxDisplay
    ctx.moveTo(sx, y)
    ctx.lineTo(sx + ss, y)
  }
  ctx.stroke()

  // 选区边框
  ctx.strokeStyle = '#2563eb'
  ctx.lineWidth = 2
  ctx.strokeRect(sx, sy, ss, ss)

  // 四角 handle
  ctx.fillStyle = '#fff'
  ctx.strokeStyle = '#2563eb'
  ctx.lineWidth = 1.5
  for (const h of getHandles(sel)) {
    const hx = h.x * s - HANDLE_DISPLAY_SIZE / 2
    const hy = h.y * s - HANDLE_DISPLAY_SIZE / 2
    ctx.fillRect(hx, hy, HANDLE_DISPLAY_SIZE, HANDLE_DISPLAY_SIZE)
    ctx.strokeRect(hx, hy, HANDLE_DISPLAY_SIZE, HANDLE_DISPLAY_SIZE)
  }
}

function getHandles(sel) {
  return [
    { name: 'nw', x: sel.x,            y: sel.y            },
    { name: 'ne', x: sel.x + sel.size, y: sel.y            },
    { name: 'sw', x: sel.x,            y: sel.y + sel.size },
    { name: 'se', x: sel.x + sel.size, y: sel.y + sel.size },
  ]
}

// ─── 鼠标坐标转图片像素坐标 ────────────────────────────

function getMousePos(e) {
  const canvas = $('canvas')
  const rect = canvas.getBoundingClientRect()
  return {
    imgX: (e.clientX - rect.left) / state.displayScale,
    imgY: (e.clientY - rect.top) / state.displayScale,
  }
}

function hitTest(imgX, imgY) {
  if (!state.selection) return { type: 'outside' }
  const sel = state.selection
  const tolerance = HANDLE_DISPLAY_SIZE / state.displayScale

  for (const h of getHandles(sel)) {
    if (Math.abs(imgX - h.x) <= tolerance && Math.abs(imgY - h.y) <= tolerance) {
      return { type: 'handle', name: h.name }
    }
  }
  if (imgX >= sel.x && imgX <= sel.x + sel.size &&
      imgY >= sel.y && imgY <= sel.y + sel.size) {
    return { type: 'inside' }
  }
  return { type: 'outside' }
}

function updateCursor(imgX, imgY) {
  const canvas = $('canvas')
  const hit = hitTest(imgX, imgY)
  if (hit.type === 'handle') {
    canvas.style.cursor = (hit.name === 'nw' || hit.name === 'se') ? 'nwse-resize' : 'nesw-resize'
  } else if (hit.type === 'inside') {
    canvas.style.cursor = 'move'
  } else {
    canvas.style.cursor = 'crosshair'
  }
}

// ─── 交互：创建 / 移动 / 缩放 ──────────────────────────

function onMouseDown(e) {
  if (!state.image) return
  e.preventDefault()
  const { imgX, imgY } = getMousePos(e)
  const hit = hitTest(imgX, imgY)

  if (hit.type === 'handle') {
    state.dragMode = 'resize-' + hit.name
    state.dragStart = { imgX, imgY, sel: { ...state.selection } }
  } else if (hit.type === 'inside') {
    state.dragMode = 'move'
    state.dragStart = { imgX, imgY, sel: { ...state.selection } }
  } else {
    state.dragMode = 'create'
    state.dragStart = { imgX, imgY }
    state.selection = { x: imgX, y: imgY, size: 0 }
  }
}

function onMouseMove(e) {
  if (!state.image) return
  const { imgX, imgY } = getMousePos(e)

  if (!state.dragMode) {
    updateCursor(imgX, imgY)
    return
  }

  if (state.dragMode === 'create') {
    updateCreate(imgX, imgY)
  } else if (state.dragMode === 'move') {
    updateMove(imgX, imgY)
  } else if (state.dragMode.startsWith('resize-')) {
    updateResize(imgX, imgY)
  }

  render()
  updateSelectionInfo()
}

function onMouseUp() {
  if (state.dragMode === 'create') {
    // 太小的框丢弃
    if (!state.selection || state.selection.size < state.gridCount) {
      state.selection = null
    }
  }
  state.dragMode = null
  state.dragStart = null
  render()
  updateSelectionInfo()
}

function updateCreate(imgX, imgY) {
  const { imgX: sx, imgY: sy } = state.dragStart
  const dx = imgX - sx
  const dy = imgY - sy

  // 强制正方形：边长 = max(|dx|, |dy|)
  let size = Math.max(Math.abs(dx), Math.abs(dy))

  // 受限于图片边界（从起点向当前方向延伸的最大距离）
  const maxX = dx >= 0 ? state.imageW - sx : sx
  const maxY = dy >= 0 ? state.imageH - sy : sy
  size = Math.min(size, Math.min(maxX, maxY))

  // 捕捉到网格数的倍数（保证每张切片是整数像素）
  size = snapDown(size, state.gridCount)

  if (size < state.gridCount) {
    state.selection = { x: sx, y: sy, size: 0 }
    return
  }

  const x = dx >= 0 ? sx : sx - size
  const y = dy >= 0 ? sy : sy - size
  state.selection = { x, y, size }
}

function updateMove(imgX, imgY) {
  const { imgX: sx, imgY: sy, sel } = state.dragStart
  const dx = imgX - sx
  const dy = imgY - sy
  const x = clamp(sel.x + dx, 0, state.imageW - sel.size)
  const y = clamp(sel.y + dy, 0, state.imageH - sel.size)
  state.selection = { x, y, size: sel.size }
}

function updateResize(imgX, imgY) {
  const handle = state.dragMode.split('-')[1]
  const orig = state.dragStart.sel

  // 对角点固定
  let fx, fy
  switch (handle) {
    case 'nw': fx = orig.x + orig.size; fy = orig.y + orig.size; break
    case 'ne': fx = orig.x;              fy = orig.y + orig.size; break
    case 'sw': fx = orig.x + orig.size; fy = orig.y;              break
    case 'se': fx = orig.x;              fy = orig.y;              break
  }

  // 边长 = max(|fixed - mouse|)，再受图片范围限制
  let size = Math.max(Math.abs(imgX - fx), Math.abs(imgY - fy))

  let maxSize
  switch (handle) {
    case 'nw': maxSize = Math.min(fx, fy); break
    case 'ne': maxSize = Math.min(state.imageW - fx, fy); break
    case 'sw': maxSize = Math.min(fx, state.imageH - fy); break
    case 'se': maxSize = Math.min(state.imageW - fx, state.imageH - fy); break
  }
  size = Math.min(size, maxSize)
  size = snapDown(size, state.gridCount)
  if (size < state.gridCount) size = state.gridCount

  let x, y
  switch (handle) {
    case 'nw': x = fx - size; y = fy - size; break
    case 'ne': x = fx;        y = fy - size; break
    case 'sw': x = fx - size; y = fy;        break
    case 'se': x = fx;        y = fy;        break
  }

  state.selection = { x, y, size }
}

// ─── 信息显示 ──────────────────────────────────────────

function updateSelectionInfo() {
  const info = $('selectionInfo')
  const genBtn = $('generateBtn')
  const clearBtn = $('clearSelectionBtn')

  if (!state.selection || state.selection.size === 0) {
    info.textContent = '尚未框选'
    genBtn.disabled = true
    clearBtn.disabled = true
    return
  }
  const sel = state.selection
  const n = state.gridCount
  const tilePx = sel.size / n
  info.textContent = `选区 ${sel.size}×${sel.size}px → 切成 ${n}×${n} = ${n * n} 张，每张 ${tilePx}×${tilePx}px`
  genBtn.disabled = false
  clearBtn.disabled = false
}

// ─── 网格数切换：把选区边长重 snap 到新 gridCount 的倍数 ──

function onGridCountChange() {
  state.gridCount = parseInt($('gridCount').value)
  if (state.selection && state.selection.size > 0) {
    const sel = state.selection
    let size = snapNearest(sel.size, state.gridCount)
    if (size < state.gridCount) size = state.gridCount

    // 保证不超出图片
    const maxFromX = state.imageW - sel.x
    const maxFromY = state.imageH - sel.y
    const maxSize = snapDown(Math.min(maxFromX, maxFromY), state.gridCount)
    size = Math.min(size, maxSize)
    if (size < state.gridCount) {
      state.selection = null
    } else {
      state.selection.size = size
    }
    render()
  }
  updateSelectionInfo()
}

// ─── 加载图片 ──────────────────────────────────────────

async function loadImageFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('请选择图片文件')
    return
  }
  if (state.imageURL) URL.revokeObjectURL(state.imageURL)
  clearOutputs()

  const url = URL.createObjectURL(file)
  const img = new Image()
  try {
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = () => reject(new Error('图片加载失败'))
      img.src = url
    })
  } catch (e) {
    showToast(e.message)
    URL.revokeObjectURL(url)
    return
  }

  state.image = img
  state.imageURL = url
  state.imageW = img.width
  state.imageH = img.height
  state.selection = null

  $('uploadZone').classList.add('hidden')
  $('editor').classList.remove('hidden')
  $('editorHint').classList.remove('hidden')
  $('changeImageBtn').disabled = false

  computeDisplayScale()
  render()
  updateSelectionInfo()
}

function changeImage() {
  if (state.imageURL) URL.revokeObjectURL(state.imageURL)
  state.image = null
  state.imageURL = null
  state.imageW = 0
  state.imageH = 0
  state.selection = null
  clearOutputs()
  $('uploadZone').classList.remove('hidden')
  $('editor').classList.add('hidden')
  $('editorHint').classList.add('hidden')
  $('changeImageBtn').disabled = true
  $('fileInput').value = ''
  updateSelectionInfo()
}

function clearSelection() {
  state.selection = null
  render()
  updateSelectionInfo()
}

// ─── 生成切片 ──────────────────────────────────────────

async function generate() {
  if (!state.selection || state.selection.size === 0) return

  const sel = state.selection
  const n = state.gridCount
  const tile = sel.size / n
  const prefix = ($('namePrefix').value || 'tile').trim()
  const total = n * n

  const btn = $('generateBtn')
  const originalText = btn.textContent
  btn.disabled = true

  clearOutputs()
  const outputs = []
  let i = 0

  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const c = document.createElement('canvas')
      c.width = tile
      c.height = tile
      const ctx = c.getContext('2d')
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(
        state.image,
        sel.x + col * tile, sel.y + row * tile, tile, tile,
        0, 0, tile, tile
      )

      const blob = await new Promise(r => c.toBlob(r, 'image/png'))
      const url = URL.createObjectURL(blob)
      const name = `${prefix}_${row}_${col}.png`
      outputs.push({ name, blob, url, w: tile, h: tile })

      i++
      btn.textContent = `处理中 ${i}/${total}…`
      if (i % 16 === 0) await new Promise(r => setTimeout(r, 0))
    }
  }

  state.outputs = outputs
  btn.disabled = false
  btn.textContent = originalText
  renderOutputs()

  if (outputs.length > 0) {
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
  $('outputInfo').textContent = `生成 ${state.outputs.length} 张切片`
  grid.innerHTML = ''

  // 数量大时不显示全部缩略图（避免卡顿）
  const PREVIEW_LIMIT = 200
  const previewList = state.outputs.slice(0, PREVIEW_LIMIT)

  for (const out of previewList) {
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
    btn.onclick = () => downloadBlob(out.blob, out.name)
    card.appendChild(btn)

    grid.appendChild(card)
  }

  if (state.outputs.length > PREVIEW_LIMIT) {
    const note = document.createElement('div')
    note.style.cssText = 'grid-column: 1/-1; text-align: center; color: var(--text-muted); font-size: 13px; padding: 8px;'
    note.textContent = `（仅显示前 ${PREVIEW_LIMIT} 张预览，共 ${state.outputs.length} 张，下载 ZIP 获取全部）`
    grid.appendChild(note)
  }
}

// ─── 下载操作 ──────────────────────────────────────────

async function onDownloadZip() {
  if (state.outputs.length === 0) return
  const btn = $('zipBtn')
  const original = btn.textContent
  btn.disabled = true
  btn.textContent = '打包中…'
  try {
    const prefix = ($('namePrefix').value || 'tile').trim()
    await downloadZip(state.outputs, `${prefix}_${state.gridCount}x${state.gridCount}.zip`)
    showToast(`已下载 ${state.outputs.length} 张切片`)
  } catch (e) {
    showToast('打包失败: ' + e.message)
  } finally {
    btn.disabled = false
    btn.textContent = original
  }
}

async function onSaveToFolder() {
  if (state.outputs.length === 0) return
  const btn = $('folderBtn')
  const original = btn.textContent
  btn.disabled = true
  try {
    await saveToFolder(state.outputs, {
      onProgress: (i, total) => { btn.textContent = `保存中 ${i}/${total}…` }
    })
    showToast(`已保存 ${state.outputs.length} 张切片`)
  } catch (e) {
    if (e.name !== 'AbortError') showToast(e.message)
  } finally {
    btn.disabled = false
    btn.textContent = original
  }
}

// ─── 事件绑定 ──────────────────────────────────────────

function setupUI() {
  const uploadZone = $('uploadZone')
  const fileInput = $('fileInput')
  const canvas = $('canvas')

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

  // 全局拖放
  document.body.addEventListener('dragover', e => e.preventDefault())
  document.body.addEventListener('drop', e => {
    e.preventDefault()
    const file = e.dataTransfer.files[0]
    if (file && file.type.startsWith('image/')) loadImageFile(file)
  })

  // canvas 鼠标事件
  canvas.addEventListener('mousedown', onMouseDown)
  window.addEventListener('mousemove', onMouseMove)
  window.addEventListener('mouseup', onMouseUp)

  // 触屏支持
  canvas.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) {
      onMouseDown({ clientX: e.touches[0].clientX, clientY: e.touches[0].clientY, preventDefault: () => e.preventDefault() })
      e.preventDefault()
    }
  }, { passive: false })
  window.addEventListener('touchmove', (e) => {
    if (e.touches.length === 1 && state.dragMode) {
      onMouseMove({ clientX: e.touches[0].clientX, clientY: e.touches[0].clientY })
      e.preventDefault()
    }
  }, { passive: false })
  window.addEventListener('touchend', () => { if (state.dragMode) onMouseUp() })

  $('gridCount').onchange = onGridCountChange
  $('clearSelectionBtn').onclick = clearSelection
  $('changeImageBtn').onclick = changeImage
  $('generateBtn').onclick = generate
  $('zipBtn').onclick = onDownloadZip
  $('folderBtn').onclick = onSaveToFolder

  // 窗口大小变化时重新计算显示缩放
  let resizeTimer
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => {
      if (state.image) {
        computeDisplayScale()
        render()
      }
    }, 100)
  })
}

setupUI()
updateSelectionInfo()
