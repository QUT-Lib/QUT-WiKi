<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useData, useRoute } from 'vitepress'

const { frontmatter, page } = useData()
const route = useRoute()

const SITE_NAME = 'QUTWiKi'
const SITE_LABEL = 'QUTWiKi · 青岛理工大学 Wiki'
const SHEET_WIDTH = 860
// PNG 长图：2 倍像素比分段渲染；PDF：3 倍像素比按 A4 页高分段，避免超大画布被浏览器降采样导致发糊。
const PNG_RATIO = 2
const PDF_RATIO = 3
const PNG_CHUNK_HEIGHT = 1600
// 二维码卡片：3 倍像素比，单张 720px 宽的分享卡。
const CARD_WIDTH = 720
// 与 .qut-export-sheet 的 padding 保持一致
const SHEET_PAD_TOP = 40
const SHEET_PAD_BOTTOM = 34
const CARD_RATIO = 3
// 图片内联失败时（多为跨域图床没有 CORS 头）兜底的 1x1 透明像素，避免整张图导出失败。
const BLANK_PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

// 可用 VITE_EXPORT_IMAGE_PROXIES 配置图片代理模板，多个用逗号分隔，{url} 为占位符。
// 例：VITE_EXPORT_IMAGE_PROXIES="/api/image-proxy?url={url}"
const proxyTemplates = (import.meta.env.VITE_EXPORT_IMAGE_PROXIES || 'https://images.weserv.nl/?url={url}')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean)

const enabled = computed(() => {
  const fm = frontmatter.value || {}
  if (fm.pageExport === false) return false
  return !['home', 'page'].includes(fm.layout)
})

const busy = ref(false)
const status = ref('')
const error = ref('')
const qrOpen = ref(false)
const qrDataUrl = ref('')
const cardDataUrl = ref('')
const pageUrl = ref('')
const copied = ref(false)

const pageTitle = computed(() => page.value?.title || '')

watch(
  () => route.path,
  () => {
    status.value = ''
    error.value = ''
    qrOpen.value = false
    qrDataUrl.value = ''
    cardDataUrl.value = ''
    if (typeof window !== 'undefined') {
      pageUrl.value = location.origin + location.pathname
    }
  }
)

onMounted(() => {
  pageUrl.value = location.origin + location.pathname
})

function pad(n) {
  return String(n).padStart(2, '0')
}

function stamp() {
  const d = new Date()
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`
}

function dateLabel() {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function fileName(ext) {
  const base = (pageTitle.value || document.title || 'page')
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `${SITE_NAME}-${base || 'page'}-${stamp()}.${ext}`
}

function download(href, name) {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

function getDocRoot() {
  const docs = document.querySelectorAll('.vp-doc')
  for (const doc of docs) {
    if (doc.closest('.VPLocalSearchBox')) continue
    if (doc.closest('.qut-export-host')) continue
    if (doc.closest('.page-export')) continue
    return doc
  }
  return null
}

function proxyCandidates(url) {
  return proxyTemplates.map((template) =>
    template.includes('{url}')
      ? template.replace('{url}', encodeURIComponent(url))
      : template + encodeURIComponent(url)
  )
}

async function fetchOnce(url, signal, timeout = 8000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  const onAbort = () => controller.abort()
  if (signal) signal.addEventListener('abort', onAbort, { once: true })
  try {
    const response = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      signal: controller.signal,
    })
    if (!response.ok) return null
    const blob = await response.blob()
    if (!blob.size) return null
    if (blob.type && !/^image\//i.test(blob.type) && !/\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i.test(url)) {
      return null
    }
    return blob
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', onAbort)
  }
}

// 先直连，失败再走代理；全部失败返回 null，交给调用方降级处理。
async function fetchImageBlob(url, signal) {
  if (!/^https?:/i.test(url)) return null
  const candidates = [url, ...proxyCandidates(url)]
  for (const candidate of candidates) {
    const blob = await fetchOnce(candidate, signal)
    if (blob) return blob
  }
  return null
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(blob)
  })
}

async function resolveResource(request, context) {
  try {
    if (request.kind !== 'image') return undefined
    const blob = await fetchImageBlob(request.url, context?.signal)
    return blob || undefined
  } catch {
    return undefined
  }
}

async function makeQr(url) {
  const mod = await import('qrcode')
  const QRCode = mod.default || mod
  return QRCode.toDataURL(url, {
    width: 360,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: '#015d95', light: '#ffffff' },
  })
}

function note(text, url) {
  const box = document.createElement('div')
  box.className = 'qut-export-note'
  const title = document.createElement('div')
  title.className = 'qut-export-note-title'
  title.textContent = text
  box.appendChild(title)
  if (url) {
    const link = document.createElement('div')
    link.className = 'qut-export-note-url'
    link.textContent = url
    box.appendChild(link)
  }
  return box
}

function imagePlaceholder(img, url) {
  const alt = img.getAttribute('alt') || '图片'
  const box = note(`图片未内嵌：${alt}`, url)
  box.classList.add('qut-export-note-image')
  return box
}

const DROP_SELECTORS = [
  '.header-anchor',
  '.copy',
  '.page-views',
  '.VPDocFooter',
  '.qut-rag',
  '.img-viewer-bg',
  '.line-anchor',
  '[data-export-ignore]',
  'script',
  'style',
  'noscript',
  'template',
  'link',
  'meta',
].join(',')

function sanitize(root) {
  root.querySelectorAll(DROP_SELECTORS).forEach((el) => el.remove())

  root.querySelectorAll('iframe, video, audio, object, embed').forEach((el) => {
    const src = el.getAttribute('src') || el.getAttribute('data-src') || ''
    el.replaceWith(note('嵌入内容未导出', src))
  })

  root.querySelectorAll('canvas').forEach((el) => {
    const label = el.getAttribute('aria-label') || el.getAttribute('title') || '交互组件'
    el.replaceWith(note(`${label}未导出`))
  })

  root.querySelectorAll('details').forEach((el) => el.setAttribute('open', ''))
  root.querySelectorAll('picture source').forEach((el) => el.remove())

  // 导出件里的链接统一成绝对地址，图片之外不保留懒加载状态。
  root.querySelectorAll('a[href]').forEach((el) => {
    const href = el.getAttribute('href')
    if (!href || href.startsWith('#')) return
    try {
      el.setAttribute('href', new URL(href, location.href).href)
    } catch {}
  })
}

async function safeDecode(img) {
  try {
    if (img.decode) await img.decode()
  } catch {}
}

async function prepareSheet(root, signal) {
  const images = Array.from(root.querySelectorAll('img'))
  await Promise.all(
    images.map(async (img) => {
      const raw = img.getAttribute('src') || ''
      if (!raw) {
        img.replaceWith(imagePlaceholder(img, ''))
        return
      }
      if (/^data:/i.test(raw)) {
        img.setAttribute('loading', 'eager')
        await safeDecode(img)
        return
      }
      let absolute = raw
      try {
        absolute = new URL(raw, location.href).href
      } catch {}
      const blob = await fetchImageBlob(absolute, signal)
      if (!blob) {
        img.replaceWith(imagePlaceholder(img, absolute))
        return
      }
      try {
        const dataUrl = await blobToDataUrl(blob)
        img.removeAttribute('srcset')
        img.removeAttribute('sizes')
        img.setAttribute('src', dataUrl)
        img.setAttribute('loading', 'eager')
        img.setAttribute('decoding', 'sync')
        await safeDecode(img)
      } catch {
        img.replaceWith(imagePlaceholder(img, absolute))
      }
    })
  )

  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready.catch(() => {})
  }
}

function buildSheet(source, qr, url, title) {
  const host = document.createElement('div')
  host.className = 'qut-export-host'
  host.setAttribute('aria-hidden', 'true')

  const root = document.createElement('article')
  root.className = 'qut-export-sheet vp-doc'
  root.style.width = `${SHEET_WIDTH}px`

  const header = document.createElement('header')
  header.className = 'qut-export-sheet-header'
  const brand = document.createElement('div')
  brand.className = 'qut-export-brand'
  brand.textContent = SITE_LABEL
  header.appendChild(brand)

  const clone = source.cloneNode(true)
  clone.classList.remove('vp-doc')
  clone.classList.add('qut-export-body')
  clone.setAttribute('data-export-body', '')
  sanitize(clone)

  if (!clone.querySelector('h1') && title) {
    const h1 = document.createElement('h1')
    h1.textContent = title
    header.appendChild(h1)
  }

  const meta = document.createElement('div')
  meta.className = 'qut-export-meta'
  meta.textContent = `原文：${url}`
  header.appendChild(meta)

  const footer = document.createElement('footer')
  footer.className = 'qut-export-sheet-footer'
  const qrImg = document.createElement('img')
  qrImg.className = 'qut-export-qr'
  qrImg.setAttribute('src', qr)
  qrImg.setAttribute('alt', '本页二维码')
  const info = document.createElement('div')
  info.className = 'qut-export-footer-info'
  const tip = document.createElement('div')
  tip.className = 'qut-export-footer-tip'
  tip.textContent = '扫码查看原文'
  const link = document.createElement('div')
  link.className = 'qut-export-footer-url'
  link.textContent = url
  const from = document.createElement('div')
  from.className = 'qut-export-footer-from'
  from.textContent = `${SITE_NAME} · 导出于 ${dateLabel()}`
  info.append(tip, link, from)
  footer.append(qrImg, info)

  root.append(header, clone, footer)
  host.appendChild(root)
  return { host, root }
}

function captureOptions(ratio, signal) {
  return {
    pixelRatio: ratio,
    backgroundColor: '#ffffff',
    cacheBust: false,
    timeout: 60000,
    imagePlaceholder: BLANK_PIXEL,
    signal,
    resources: { resolve: resolveResource },
    style: { margin: '0' },
  }
}

async function createCaptureRenderer() {
  const { createRenderer } = await import('html-to-image')
  return createRenderer()
}

// 按固定高度把节点切成多张画布（用于超长内容的兜底切片）。
function contentHeight(el) {
  const rect = el.getBoundingClientRect()
  let bottom = rect.bottom
  for (const child of el.children) {
    bottom = Math.max(bottom, child.getBoundingClientRect().bottom)
  }
  return Math.ceil(bottom - rect.top)
}

async function renderChunks(renderer, root, host, chunkHeight, ratio, signal) {
  const clip = document.createElement('div')
  clip.className = 'qut-export-clip'
  clip.style.width = `${SHEET_WIDTH}px`
  root.style.position = 'absolute'
  root.style.left = '0'
  root.style.top = '0'
  clip.appendChild(root)
  host.appendChild(clip)

  const totalHeight = contentHeight(root)
  const chunks = []
  try {
    for (let offset = 0; offset < totalHeight; offset += chunkHeight) {
      if (signal?.aborted) throw new Error('导出已取消')
      const height = Math.min(chunkHeight, totalHeight - offset)
      clip.style.height = `${height}px`
      root.style.top = `-${offset}px`
      chunks.push(await renderer.toCanvas(clip, captureOptions(ratio, signal)))
    }
  } finally {
    clip.remove()
  }
  return { chunks, totalHeight }
}

function outerHeight(el) {
  const style = getComputedStyle(el)
  return (
    el.getBoundingClientRect().height +
    (parseFloat(style.marginTop) || 0) +
    (parseFloat(style.marginBottom) || 0)
  )
}

function isImageLike(el) {
  if (['IMG', 'PICTURE', 'FIGURE'].includes(el.tagName)) return true
  if (!el.querySelector('img')) return false
  // 含正文块（段落/列表/表格/代码）的一律不算图片块；图组条目 p[data-gallery-item] 例外
  if (el.querySelector('p:not([data-gallery-item]), li, table, pre, blockquote, h1, h2, h3, h4, h5, h6')) {
    return false
  }
  // 只剩图片和图注（.img-caption）的容器按图片块处理
  const text = (el.textContent || '').replace(/\s+/g, '')
  const captions = Array.from(el.querySelectorAll('.img-caption'))
    .map((node) => node.textContent || '')
    .join('')
    .replace(/\s+/g, '')
  return text.length === captions.length
}

// 把块内的图片等比缩到指定高度内（只动图片，不裁剪容器）。
function constrainHeight(el, maxHeight) {
  // 图组条目常带内联 height / flex-basis，需要先放开高度，否则缩不进去
  el.style.height = 'auto'
  el.style.maxHeight = `${maxHeight}px`
  for (const item of el.querySelectorAll('[data-gallery-item]')) {
    item.style.height = 'auto'
    item.style.maxHeight = `${maxHeight}px`
  }
  const images = el.tagName === 'IMG' ? [el] : Array.from(el.querySelectorAll('img'))
  const captions = Array.from(el.querySelectorAll('.img-caption'))
  const captionHeight = captions.reduce(
    (sum, node) => sum + node.getBoundingClientRect().height + 8,
    0
  )
  const budget = Math.max(60, maxHeight - captionHeight)
  for (const img of images) {
    img.style.maxHeight = `${budget}px`
    img.style.width = 'auto'
    img.style.maxWidth = '100%'
    img.style.objectFit = 'contain'
  }
}

// 展开无 class 的纯包装层，让分页粒度落到真实的段落/图片/表格上。
function collectBlocks(el) {
  const out = []
  for (const child of Array.from(el.children)) {
    if (child.tagName === 'DIV' && !child.className && child.children.length > 0) {
      out.push(...collectBlocks(child))
    } else {
      out.push(child)
    }
  }
  return out
}

// 按块分页：只在块与块之间断页，图片、表格、代码块不会被切开。
function paginate(root, host, pageHeight) {
  const innerHeight = pageHeight - SHEET_PAD_TOP - SHEET_PAD_BOTTOM
  const blocks = []
  for (const child of Array.from(root.children)) {
    if (child.hasAttribute('data-export-body')) blocks.push(...collectBlocks(child))
    else blocks.push(child)
  }

  const pages = []
  const openPage = () => {
    const page = document.createElement('div')
    page.className = 'qut-export-sheet vp-doc qut-export-body qut-export-page'
    page.style.width = `${SHEET_WIDTH}px`
    page.style.height = `${pageHeight}px`
    host.appendChild(page)
    pages.push(page)
    return page
  }

  const fit = (block) => {
    let height = outerHeight(block)
    if (height > innerHeight && isImageLike(block)) {
      constrainHeight(block, innerHeight)
      height = outerHeight(block)
    }
    return height
  }

  let page = openPage()
  let used = 0

  for (const block of blocks) {
    page.appendChild(block)
    let height = fit(block)
    if (used + height > innerHeight && page.children.length > 1) {
      // 剩余空间还够放下一张缩小的图片时，直接缩放填充，避免整页留白
      const remaining = innerHeight - used
      if (isImageLike(block) && remaining >= innerHeight * 0.35) {
        constrainHeight(block, remaining)
        height = outerHeight(block)
        used += height
        continue
      }
      page.removeChild(block)
      page = openPage()
      page.appendChild(block)
      height = fit(block)
      used = height
    } else {
      used += height
    }
  }

  // 标题不单独留在页尾，挪到下一页开头。
  for (let i = 0; i < pages.length - 1; i += 1) {
    const current = pages[i]
    const last = current.lastElementChild
    if (last && /^H[1-6]$/.test(last.tagName) && current.children.length > 1) {
      pages[i + 1].insertBefore(last, pages[i + 1].firstChild)
    }
  }

  return pages
}

async function withSheet(task) {
  const source = getDocRoot()
  if (!source) throw new Error('未找到本页正文，无法导出')
  if (!pageUrl.value) pageUrl.value = location.origin + location.pathname

  const qr = await makeQr(pageUrl.value)
  const { host, root } = buildSheet(source, qr, pageUrl.value, pageTitle.value)
  document.body.appendChild(host)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 180000)
  try {
    await prepareSheet(root, controller.signal)
    return await task(root, host, controller.signal)
  } finally {
    clearTimeout(timer)
    host.remove()
  }
}

// 拼接分段画布；超出浏览器画布上限时整体等比缩小，避免导出失败。
function stitch(chunks, ratio) {
  const width = SHEET_WIDTH * ratio
  const rawHeight = chunks.reduce((sum, item) => sum + item.height, 0)
  const maxDim = 32000
  const maxArea = 250e6
  const scale = Math.min(
    1,
    maxDim / rawHeight,
    maxDim / width,
    Math.sqrt(maxArea / (width * rawHeight))
  )
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(width * scale))
  out.height = Math.max(1, Math.round(rawHeight * scale))
  const ctx = out.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, out.width, out.height)
  let y = 0
  for (const chunk of chunks) {
    const h = chunk.height * scale
    ctx.drawImage(chunk, 0, y, out.width, h)
    y += h
  }
  return out
}

async function run(label, task) {
  if (busy.value) return
  busy.value = true
  status.value = label
  error.value = ''
  try {
    status.value = (await task()) || ''
  } catch (err) {
    status.value = ''
    error.value = `导出失败：${err && err.message ? err.message : String(err)}`
  } finally {
    busy.value = false
  }
}

function handlePng() {
  return run('正在生成长图…', async () => {
    const canvas = await withSheet(async (root, host, signal) => {
      const renderer = await createCaptureRenderer()
      try {
        const { chunks } = await renderChunks(renderer, root, host, PNG_CHUNK_HEIGHT, PNG_RATIO, signal)
        return stitch(chunks, PNG_RATIO)
      } finally {
        if (renderer.dispose) renderer.dispose()
      }
    })
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('图片生成失败')
    const href = URL.createObjectURL(blob)
    download(href, fileName('png'))
    setTimeout(() => URL.revokeObjectURL(href), 10000)
    return `已导出 PNG：${canvas.width}×${canvas.height} px`
  })
}

function handlePdf() {
  return run('正在生成 PDF…', async () => {
    const mod = await import('jspdf')
    const JsPDF = mod.jsPDF || mod.default
    const pdf = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })

    const pageW = 210
    const pageH = 297
    const margin = 10
    const footerH = 8
    const contentW = pageW - margin * 2
    const contentH = pageH - margin * 2 - footerH
    const cssPerMm = SHEET_WIDTH / contentW
    const pageCssHeight = Math.floor(contentH * cssPerMm)

    const pages = await withSheet(async (root, host, signal) => {
      const renderer = await createCaptureRenderer()
      try {
        const pageEls = paginate(root, host, pageCssHeight)
        const canvases = []
        for (const el of pageEls) {
          if (signal?.aborted) throw new Error('导出已取消')
          const overflow = contentHeight(el) > pageCssHeight + 2
          if (overflow) {
            // 仍然超页（超长表格等）：退化为按高度切片
            const { chunks } = await renderChunks(renderer, el, host, pageCssHeight, PDF_RATIO, signal)
            canvases.push(...chunks)
          } else {
            canvases.push(await renderer.toCanvas(el, captureOptions(PDF_RATIO, signal)))
          }
          el.remove()
        }
        return canvases
      } finally {
        if (renderer.dispose) renderer.dispose()
      }
    })

    pages.forEach((canvas, index) => {
      if (index > 0) pdf.addPage()
      const heightMm = canvas.height / (PDF_RATIO * cssPerMm)
      pdf.addImage(
        canvas.toDataURL('image/png'),
        'PNG',
        margin,
        margin,
        contentW,
        heightMm,
        undefined,
        'SLOW'
      )
      pdf.setFontSize(8)
      pdf.setTextColor(150, 150, 150)
      pdf.text(`${SITE_NAME}  |  ${pageUrl.value}`, margin, pageH - margin + 4)
      pdf.text(`${index + 1} / ${pages.length}`, pageW - margin, pageH - margin + 4, { align: 'right' })
    })

    pdf.setProperties({
      title: pageTitle.value || SITE_NAME,
      subject: pageUrl.value,
      creator: SITE_NAME,
    })
    pdf.save(fileName('pdf'))
    return `已导出 PDF：${pages.length} 页，每页 ${pages[0].width}×${pages[0].height} px`
  })
}

function pageDescription() {
  const fromPage = page.value?.description
  const raw = fromPage
    ? String(fromPage)
    : document.querySelector('meta[name="description"]')?.getAttribute('content') || ''
  return cleanDescription(raw, pageTitle.value)
}

// 站点生成的 description 形如「标题：正文 … — 青岛理工大学 Wiki（QUTWiKi）」，
// 卡片里去掉重复的标题前缀和站名后缀，只留正文摘要。
function cleanDescription(raw, title) {
  let text = (raw || '').replace(/\s+/g, ' ').trim()
  if (title && text.startsWith(`${title}：`)) text = text.slice(title.length + 1)
  text = text.replace(/\s*—\s*青岛理工大学 Wiki（QUTWiKi）\s*$/, '')
  return text.trim()
}

function buildQrCard(title, description, url, qr) {
  const host = document.createElement('div')
  host.className = 'qut-export-host'
  host.setAttribute('aria-hidden', 'true')

  const card = document.createElement('article')
  card.className = 'qut-qr-card'
  card.style.width = `${CARD_WIDTH}px`

  const brand = document.createElement('div')
  brand.className = 'qut-qr-card-brand'
  brand.textContent = SITE_LABEL

  const heading = document.createElement('h1')
  heading.className = 'qut-qr-card-title'
  heading.textContent = title || SITE_NAME

  const desc = document.createElement('p')
  desc.className = 'qut-qr-card-desc'
  desc.textContent = description || ''

  const body = document.createElement('div')
  body.className = 'qut-qr-card-body'
  body.append(brand, heading)
  if (description) body.appendChild(desc)

  const footer = document.createElement('footer')
  footer.className = 'qut-qr-card-footer'
  const qrImg = document.createElement('img')
  qrImg.className = 'qut-qr-card-qr'
  qrImg.setAttribute('src', qr)
  qrImg.setAttribute('alt', '本页二维码')

  const info = document.createElement('div')
  info.className = 'qut-qr-card-info'
  const tip = document.createElement('div')
  tip.className = 'qut-qr-card-tip'
  tip.textContent = '扫码查看原文'
  const link = document.createElement('div')
  link.className = 'qut-qr-card-url'
  link.textContent = url
  const from = document.createElement('div')
  from.className = 'qut-qr-card-from'
  from.textContent = `${SITE_NAME} · ${dateLabel()}`
  info.append(tip, link, from)

  footer.append(qrImg, info)
  card.append(body, footer)
  host.appendChild(card)
  return { host, card }
}

async function renderQrCard() {
  if (!pageUrl.value) pageUrl.value = location.origin + location.pathname
  const { toCanvas } = await import('html-to-image')
  const qr = qrDataUrl.value || (await makeQr(pageUrl.value))
  const { host, card } = buildQrCard(pageTitle.value, pageDescription(), pageUrl.value, qr)
  document.body.appendChild(host)
  try {
    const canvas = await toCanvas(card, {
      pixelRatio: CARD_RATIO,
      backgroundColor: '#ffffff',
      cacheBust: false,
      timeout: 60000,
      imagePlaceholder: BLANK_PIXEL,
      style: { margin: '0' },
    })
    return canvas
  } finally {
    host.remove()
  }
}

async function openQr() {
  if (!pageUrl.value) pageUrl.value = location.origin + location.pathname
  error.value = ''
  status.value = '正在生成二维码卡片…'
  try {
    if (!qrDataUrl.value) qrDataUrl.value = await makeQr(pageUrl.value)
    if (!cardDataUrl.value) {
      const canvas = await renderQrCard()
      cardDataUrl.value = canvas.toDataURL('image/png')
    }
    qrOpen.value = true
    copied.value = false
    status.value = ''
  } catch (err) {
    status.value = ''
    error.value = `二维码生成失败：${err && err.message ? err.message : String(err)}`
  }
}

function downloadCard() {
  if (!cardDataUrl.value) return
  download(cardDataUrl.value, fileName('card.png'))
}

function downloadQr() {
  if (!qrDataUrl.value) return
  download(qrDataUrl.value, fileName('qr.png'))
}

async function copyUrl() {
  try {
    await navigator.clipboard.writeText(pageUrl.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 1600)
  } catch {}
}
</script>

<template>
  <section v-if="enabled" class="page-export" data-export-ignore>
    <div class="page-export-inner">
      <div class="page-export-info">
        <h3 class="page-export-title">导出本页</h3>
        <p class="page-export-desc">把本页正文导出为长图或 PDF，末尾附带二维码，扫码可回到原文。</p>
      </div>
      <div class="page-export-actions">
        <button class="page-export-btn" type="button" :disabled="busy" @click="handlePng">
          导出 PNG
        </button>
        <button class="page-export-btn" type="button" :disabled="busy" @click="handlePdf">
          导出 PDF
        </button>
        <button class="page-export-btn page-export-btn-ghost" type="button" :disabled="busy" @click="openQr">
          二维码
        </button>
      </div>
    </div>
    <p v-if="status" class="page-export-status">{{ status }}</p>
    <p v-if="error" class="page-export-error">{{ error }}</p>
  </section>

  <Teleport to="body">
    <div v-if="qrOpen" class="page-export-modal" @click.self="qrOpen = false">
      <div class="page-export-dialog" role="dialog" aria-modal="true" aria-label="本页二维码卡片">
        <button class="page-export-close" type="button" aria-label="关闭" @click="qrOpen = false">
          &times;
        </button>
        <h3 class="page-export-dialog-title">本页二维码卡片</h3>
        <img v-if="cardDataUrl" class="page-export-dialog-card" :src="cardDataUrl" alt="本页二维码卡片" />
        <p class="page-export-dialog-url">{{ pageUrl }}</p>
        <div class="page-export-dialog-actions">
          <button class="page-export-btn" type="button" @click="downloadCard">下载卡片</button>
          <button class="page-export-btn page-export-btn-ghost" type="button" @click="downloadQr">
            仅二维码
          </button>
          <button class="page-export-btn page-export-btn-ghost" type="button" @click="copyUrl">
            {{ copied ? '已复制' : '复制链接' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style>
.page-export {
  margin-top: 28px;
  padding: 16px 18px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background: var(--vp-c-bg-soft);
}

.page-export-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 16px;
}

.page-export-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}

.page-export-desc {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.page-export-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.page-export-btn {
  padding: 6px 14px;
  border: 1px solid rgb(1, 93, 149);
  border-radius: 20px;
  background: rgb(1, 93, 149);
  color: #fff;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.6;
  cursor: pointer;
  transition: opacity 0.15s, background 0.15s, color 0.15s;
}

.page-export-btn:hover:not(:disabled) {
  opacity: 0.9;
}

.page-export-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.page-export-btn-ghost {
  background: transparent;
  color: rgb(1, 93, 149);
}

.page-export-status,
.page-export-error {
  margin: 10px 0 0;
  font-size: 13px;
}

.page-export-status {
  color: var(--vp-c-text-2);
}

.page-export-error {
  color: var(--vp-c-danger-1, #b8272c);
}

.page-export-modal {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(0, 0, 0, 0.55);
}

.page-export-dialog {
  position: relative;
  width: 100%;
  max-width: 420px;
  padding: 22px 20px 18px;
  border-radius: 14px;
  background: var(--vp-c-bg);
  text-align: center;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.25);
}

.page-export-close {
  position: absolute;
  top: 8px;
  right: 10px;
  border: none;
  background: transparent;
  color: var(--vp-c-text-2);
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
}

.page-export-dialog-title {
  margin: 0 0 12px;
  font-size: 15px;
  font-weight: 600;
}

.page-export-dialog-qr {
  width: 200px;
  height: 200px;
  margin: 0 auto;
  display: block;
}

.page-export-dialog-card {
  display: block;
  width: 100%;
  height: auto;
  margin: 0 auto;
  border-radius: 10px;
  border: 1px solid var(--vp-c-divider);
}

.page-export-dialog-url {
  margin: 10px 0 14px;
  font-size: 12px;
  color: var(--vp-c-text-2);
  word-break: break-all;
}

.page-export-dialog-actions {
  display: flex;
  justify-content: center;
  gap: 8px;
}

/* ---------- 导出画布：离屏渲染，固定浅色主题 ---------- */
.qut-export-host {
  position: fixed;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  overflow: hidden;
  z-index: -1;
  pointer-events: none;
}

.qut-export-page {
  overflow: visible;
}

.qut-export-clip {
  position: absolute;
  top: 0;
  left: 0;
  overflow: hidden;
  background: #ffffff;
}

.qut-export-sheet {
  --vp-c-bg: #ffffff;
  --vp-c-bg-alt: #f6f6f7;
  --vp-c-bg-elv: #ffffff;
  --vp-c-bg-soft: #f6f6f7;
  --vp-c-border: #c2c2c4;
  --vp-c-divider: #e2e2e3;
  --vp-c-gutter: #e2e2e3;
  --vp-c-text-1: #3c3c43;
  --vp-c-text-2: #67676c;
  --vp-c-text-3: #929295;
  --vp-c-brand-1: rgb(1, 93, 149);
  --vp-c-brand-2: rgb(1, 120, 190);
  --vp-c-brand-soft: rgba(1, 93, 149, 0.14);

  position: relative;
  box-sizing: border-box;
  width: 860px;
  margin: 0;
  padding: 40px 44px 34px;
  background: #ffffff;
  color: var(--vp-c-text-1);
  color-scheme: light;
  font-family: var(--vp-font-family-base);
  font-size: 16px;
  line-height: 1.7;
}

.qut-export-sheet-header {
  margin-bottom: 18px;
  padding-bottom: 14px;
  border-bottom: 2px solid rgb(1, 93, 149);
}

.qut-export-brand {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: rgb(1, 93, 149);
}

.qut-export-sheet-header h1 {
  margin: 8px 0 0;
  font-size: 30px;
  line-height: 1.3;
}

.qut-export-meta {
  margin-top: 8px;
  font-size: 12px;
  color: var(--vp-c-text-3);
  word-break: break-all;
}

.qut-export-body > :first-child {
  margin-top: 0;
}

.qut-export-body img {
  max-width: 100%;
  height: auto;
}

.qut-export-note {
  margin: 12px 0;
  padding: 12px 14px;
  border: 1px dashed #c2c2c4;
  border-radius: 8px;
  background: #f6f6f7;
  text-align: center;
}

.qut-export-note-title {
  font-size: 14px;
  color: #67676c;
}

.qut-export-note-url {
  margin-top: 4px;
  font-size: 12px;
  color: #929295;
  word-break: break-all;
}

.qut-export-note-image {
  min-height: 96px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.qut-export-sheet-footer {
  margin-top: 28px;
  padding-top: 16px;
  border-top: 1px solid #e2e2e3;
  display: flex;
  align-items: center;
  gap: 16px;
}

.qut-export-qr {
  width: 108px;
  height: 108px;
  flex: none;
  border-radius: 6px;
  border: 1px solid #e2e2e3;
}

.qut-export-footer-info {
  min-width: 0;
  flex: 1;
}

.qut-export-footer-tip {
  font-size: 15px;
  font-weight: 600;
  color: rgb(1, 93, 149);
}

.qut-export-footer-url {
  margin-top: 4px;
  font-size: 12px;
  color: #67676c;
  word-break: break-all;
}

.qut-export-footer-from {
  margin-top: 6px;
  font-size: 12px;
  color: #929295;
}

/* ---------- 二维码分享卡片 ---------- */
.qut-qr-card {
  --vp-c-text-1: #3c3c43;
  --vp-c-text-2: #67676c;
  --vp-c-text-3: #929295;

  box-sizing: border-box;
  padding: 36px 40px 30px;
  background: #ffffff;
  color: var(--vp-c-text-1);
  color-scheme: light;
  font-family: var(--vp-font-family-base);
}

.qut-qr-card-body {
  padding-bottom: 22px;
  border-bottom: 1px solid #e2e2e3;
}

.qut-qr-card-brand {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: rgb(1, 93, 149);
}

.qut-qr-card-title {
  margin: 10px 0 0;
  font-size: 28px;
  line-height: 1.35;
  font-weight: 700;
  color: #3c3c43;
}

.qut-qr-card-desc {
  margin: 12px 0 0;
  font-size: 15px;
  line-height: 1.75;
  color: #67676c;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 6;
  overflow: hidden;
}

.qut-qr-card-footer {
  margin-top: 22px;
  display: flex;
  align-items: center;
  gap: 20px;
}

.qut-qr-card-qr {
  width: 168px;
  height: 168px;
  flex: none;
  border: 1px solid #e2e2e3;
  border-radius: 8px;
}

.qut-qr-card-info {
  min-width: 0;
  flex: 1;
}

.qut-qr-card-tip {
  font-size: 17px;
  font-weight: 600;
  color: rgb(1, 93, 149);
}

.qut-qr-card-url {
  margin-top: 6px;
  font-size: 13px;
  color: #67676c;
  word-break: break-all;
}

.qut-qr-card-from {
  margin-top: 8px;
  font-size: 12px;
  color: #929295;
}
</style>
