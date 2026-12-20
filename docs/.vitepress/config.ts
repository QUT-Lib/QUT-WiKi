import { defineConfig, type DefaultTheme } from 'vitepress'
import { createLogger } from 'vite'
import { readdirSync, readFileSync, statSync } from 'fs'
import { resolve, extname, dirname, join } from 'path'
import { fileURLToPath } from 'url'
import taskLists from 'markdown-it-task-lists'
import { katexPlugin } from './plugins/katex.ts'
import { xlsxTablePlugin } from './plugins/xlsx-table.ts'
import { flinkBlockPlugin } from './plugins/flink-block.ts'
import { fnv1a32, sourceLinesPlugin } from './plugins/source-lines.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
const docsRoot = resolve(__dirname, '..')
const startRoot = resolve(docsRoot, 'start')

let gitHistoryData: Record<string, unknown[]> = {}
try {
  gitHistoryData = JSON.parse(readFileSync(resolve(__dirname, 'history.json'), 'utf-8'))
} catch {
  // history.json is generated before dev/build by gen-contributors.mjs.
}

// twikoo 预打包产物内含运行时拼接路径的动态 import（按需加载语言分片），
// Vite 无法静态分析会刷屏告警。本站使用 zh-CN，该分支不会触发，直接静音这条噪音。
const logger = createLogger()
const baseWarn = logger.warn.bind(logger)
logger.warn = (msg, options) => {
  if (msg.includes('The above dynamic import cannot be analyzed by Vite') && msg.includes('twikoo')) return
  baseWarn(msg, options)
}

// ---- 侧边栏自动生成 ----
// 分组名称：文件夹 -> 中文名。缺少映射会在生成时报错，提醒补充。
const directoryLabels: Record<string, string> = {
  preface: '序言',
  newstudent: '新生入学',
  'campus-life': '校园生活',
  'campus-life/study': '学习学业',
  'campus-life/systems': '校园系统',
  'campus-life/daily-life': '生活日常',
  'campus-life/qut-organization': 'QUT-组织',
  'campus-life/competition': '竞赛--战队',
  feiyue: '飞跃手册',
  'feiyue/rpa': '保研',
  'feiyue/pee': '考研',
  'feiyue/cse': '考公',
  'feiyue/cs-ai': '计算机-人工智能',
  'feiyue/emp': '就业',
  'feiyue/sa': '留学',
  about: '关于',
}
// 顶层分组的展示顺序，未列出的目录排在最后并按名称排序。
const sectionOrder = ['preface', 'newstudent', 'campus-life', 'feiyue', 'about']
// 子目录的展示顺序，未列出的目录排在最后并按名称排序。
const subSectionOrder: Record<string, string[]> = {
  'campus-life': ['systems', 'study', 'daily-life', 'qut-organization', 'competition'],
  feiyue: ['rpa', 'pee', 'cse', 'emp', 'sa'],
}

function getDirectoryLabel(relativeDir: string): string {
  const label = directoryLabels[relativeDir]
  if (!label) {
    throw new Error(`文件夹缺少中文名映射：docs/start/${relativeDir}。请在 config.ts 的 directoryLabels 中添加。`)
  }
  if (!/[\u4e00-\u9fff]/.test(label)) {
    throw new Error(`文件夹的中文名映射必须包含中文字符：docs/start/${relativeDir}。请更新 config.ts 中的 directoryLabels。`)
  }
  return label
}

// 读取 Markdown 的一级标题，跳过代码块内的伪标题。
// 优先使用 frontmatter 中的 title，其次 # 标题，最后 <h1> 标签
function extractTitle(file: string): string {
  const raw = readFileSync(file, 'utf-8')

  // 检查 frontmatter title
  const fmMatch = raw.match(/^---\s*\n([\s\S]*?)\n---/)
  if (fmMatch) {
    const titleMatch = fmMatch[1].match(/^title:\s*(.+)$/m)
    if (titleMatch) return titleMatch[1].trim().replace(/^["'](.+)["']$/, '$1')
  }

  const lines = raw.split(/\r?\n/)
  let fence: string | null = null
  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/)
    if (fenceMatch) {
      const marker = fenceMatch[1][0]
      if (fence === null) fence = marker
      else if (fence === marker) fence = null
      continue
    }
    if (fence === null) {
      const heading = line.match(/^#(?!#)\s+(.+?)\s*$/)
      if (heading) return heading[1].replace(/\s+#+\s*$/, '').trim()
      const h1 = line.match(/<h1[^>]*>(.+?)<\/h1>/i)
      if (h1) return h1[1].trim()
    }
  }
  throw new Error(`Markdown 文件缺少一级标题：${file}`)
}

function extractTop(file: string): number | null {
  const raw = readFileSync(file, 'utf-8')
  const fmMatch = raw.match(/^---\s*\n([\s\S]*?)\n---/)
  if (!fmMatch) return null

  const topMatch = fmMatch[1].match(/^top:\s*(.+)$/m)
  if (!topMatch) return null

  const value = Number(topMatch[1].trim().replace(/^["'](.+)["']$/, '$1'))
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`Markdown 文件的 top 必须是从 1 开始的整数：${file}`)
  }
  return value
}

function sortMarkdownFiles<T extends { name: string, full: string, stat: ReturnType<typeof statSync> }>(a: T, b: T): number {
  const topA = extractTop(a.full)
  const topB = extractTop(b.full)
  if (topA !== null || topB !== null) {
    if (topA === null) return 1
    if (topB === null) return -1
    return topA - topB || a.stat.birthtimeMs - b.stat.birthtimeMs || a.name.localeCompare(b.name)
  }
  return a.stat.birthtimeMs - b.stat.birthtimeMs || a.name.localeCompare(b.name)
}

function hasMarkdown(dir: string): boolean {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      if (hasMarkdown(full)) return true
    } else if (extname(name) === '.md') {
      return true
    }
  }
  return false
}

// 目录内的条目：文件可用 frontmatter top 置顶排序，否则按创建时间从早到晚排序；子目录按名称排序并递归成组。
function buildItems(dir: string, relativeDir: string): DefaultTheme.SidebarItem[] {
  const entries = readdirSync(dir).map((name) => {
    const full = join(dir, name)
    return { name, full, stat: statSync(full) }
  })

  const items: DefaultTheme.SidebarItem[] = []

  const files = entries
    .filter((e) => e.stat.isFile() && extname(e.name) === '.md')
    .sort(sortMarkdownFiles)
  for (const file of files) {
    const base = file.name.replace(/\.md$/, '')
    const link = relativeDir ? `/start/${relativeDir}/${base}` : `/start/${base}`
    items.push({ text: extractTitle(file.full), link })
  }

  const order = subSectionOrder[relativeDir] || []
  const dirs = entries
    .filter((e) => e.stat.isDirectory() && hasMarkdown(e.full))
    .sort((a, b) => {
      const rankA = order.indexOf(a.name)
      const rankB = order.indexOf(b.name)
      const orderA = rankA === -1 ? order.length : rankA
      const orderB = rankB === -1 ? order.length : rankB
      return orderA - orderB || a.name.localeCompare(b.name)
    })
  for (const child of dirs) {
    const childRelative = relativeDir ? `${relativeDir}/${child.name}` : child.name
    items.push({
      text: getDirectoryLabel(childRelative),
      collapsed: true,
      items: buildItems(child.full, childRelative),
    })
  }

  return items
}

// 顶层：根目录 .md 作为独立条目，各文件夹按 sectionOrder 成组。
function buildStartSidebar(): DefaultTheme.SidebarItem[] {
  const entries = readdirSync(startRoot).map((name) => {
    const full = join(startRoot, name)
    return { name, full, stat: statSync(full) }
  })

  const groups: DefaultTheme.SidebarItem[] = []

  const rootFiles = entries
    .filter((e) => e.stat.isFile() && extname(e.name) === '.md')
    .sort(sortMarkdownFiles)
  for (const file of rootFiles) {
    groups.push({ text: extractTitle(file.full), link: `/start/${file.name.replace(/\.md$/, '')}` })
  }

  const dirs = entries
    .filter((e) => e.stat.isDirectory() && hasMarkdown(e.full))
    .sort((a, b) => {
      const rankA = sectionOrder.indexOf(a.name)
      const rankB = sectionOrder.indexOf(b.name)
      const orderA = rankA === -1 ? sectionOrder.length : rankA
      const orderB = rankB === -1 ? sectionOrder.length : rankB
      return orderA - orderB || a.name.localeCompare(b.name)
    })
  for (const dir of dirs) {
    groups.push({
      text: getDirectoryLabel(dir.name),
      // 一级分组默认全部收起，仅保留一级标题。
      collapsed: true,
      items: buildItems(dir.full, dir.name),
    })
  }

  return groups
}

// 顶栏三大板块：复用侧边栏自动生成的数据，与侧边栏保持同步。
function sidebarGroupToNav(group: DefaultTheme.SidebarItem): DefaultTheme.NavItem {
  const item: any = { text: group.text }
  if (group.link) item.link = group.link
  if (group.items) item.items = group.items.map(sidebarGroupToNav)
  return item
}

const majorSections = buildStartSidebar()
  .filter((g) => ['新生入学', '校园生活', '飞跃手册', '关于'].includes(g.text))
  .map(sidebarGroupToNav)

// dev 模式下监听 docs/start：仅当生成结果（结构/标题/顺序）变化时重启，
// 普通正文编辑保持 VitePress 原生 HMR，不触发重启。
function sidebarWatchPlugin() {
  const signature = () => {
    try {
      return JSON.stringify(buildStartSidebar())
    } catch (err) {
      return `ERROR:${(err as Error).message}`
    }
  }
  return {
    name: 'qutwiki-sidebar-watch',
    configureServer(server: any) {
      let last = signature()
      let timer: ReturnType<typeof setTimeout> | null = null
      const check = () => {
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => {
          const next = signature()
          if (next !== last) {
            last = next
            server.restart()
          }
        }, 150)
      }
      server.watcher.add(startRoot)
      server.watcher.on('add', check)
      server.watcher.on('unlink', check)
      server.watcher.on('addDir', check)
      server.watcher.on('unlinkDir', check)
      server.watcher.on('change', check)
    },
  }
}

function countChineseChars(dir: string): number {
  let total = 0
  const entries = readdirSync(dir)
  for (const entry of entries) {
    const full = resolve(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      if (entry === 'node_modules' || entry === '.vitepress' || entry.startsWith('.')) continue
      total += countChineseChars(full)
    } else if (extname(entry) === '.md') {
      try {
        const content = readFileSync(full, 'utf-8')
        const chinese = content.replace(/[^\u4e00-\u9fff]/g, '')
        total += chinese.length
      } catch {}
    }
  }
  return total
}

const totalK = (countChineseChars(docsRoot) / 1000).toFixed(1)

function tokenizeSearchText(text: string) {
  const tokens: string[] = []
  const parts = text.match(/[\u4e00-\u9fff]+|[a-zA-Z0-9]+/g) || []

  for (const part of parts) {
    if (/^[\u4e00-\u9fff]+$/.test(part)) {
      for (let i = 0; i < part.length; i++) {
        tokens.push(part[i])
        if (i < part.length - 1) tokens.push(part.slice(i, i + 2))
      }
    } else {
      const normalized = part.toLowerCase()
      tokens.push(normalized)
      if (/\d/.test(normalized) && /[a-z]/.test(normalized)) {
        tokens.push(...normalized.match(/[a-z]+|\d+/g)!)
      }
    }
  }

  return tokens
}

// ---- SEO 元数据 ----
const SITE_URL = 'https://wiki.quters.top'
const SITE_NAME = 'QUTWiKi'
const SITE_TITLE_TEMPLATE = ':title｜青岛理工大学 Wiki - QUTWiKi'
const SITE_DESCRIPTION = '青岛理工大学 Wiki（QUTWiKi）由在校学生共建，涵盖新生入学指南、校园生活、教务学习、校园系统、社团组织、竞赛战队及保研考研就业留学经验，是青岛理工大学学生的校园知识库与生活指南。'
const SITE_ICON = 'https://pic1.imgdb.cn/i/0349E4NqLje1oLHNowvJ4R.png'
const DESCRIPTION_SUFFIX = ' — 青岛理工大学 Wiki（QUTWiKi）'

function pagePathFromRelative(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/')
  const path = normalized
    .replace(/(^|\/)index\.md$/, '')
    .replace(/\.md$/, '')
  return path ? `/${path}` : '/'
}

function extractPlainExcerpt(raw: string, title: string): string {
  let text = raw.replace(/^---\s*\n[\s\S]*?\n---\s*(?:\n|$)/, '')
  text = text.replace(/```[\s\S]*?```/g, '\n').replace(/~~~[\s\S]*?~~~/g, '\n')
  text = text.replace(/<!--[\s\S]*?-->/g, '\n')
  text = text.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '\n')

  const paragraphs: string[] = []
  let buffer: string[] = []
  const flush = () => {
    const paragraph = buffer.join(' ').replace(/\s+/g, ' ').trim()
    if (paragraph) paragraphs.push(paragraph)
    buffer = []
  }

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) { flush(); continue }
    if (/^(?:import|export)\s/.test(trimmed)) continue
    if (/^#{1,6}\s/.test(trimmed)) { flush(); continue }
    if (/^\|/.test(trimmed)) { flush(); continue }
    if (/^([-*_])\1{2,}$/.test(trimmed)) { flush(); continue }
    if (/^<[\w-]+(?:\s[^>]*)?\/?>$/.test(trimmed)) { flush(); continue }

    let s = trimmed.replace(/^>\s?/, '')
    s = s.replace(/^([-*+]|\d+\.)\s+/, '')
    s = s.replace(/<[^>]+>/g, ' ')
    s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    s = s.replace(/`{1,3}([^`]*)`{1,3}/g, '$1')
    s = s.replace(/(\*\*|__)(.*?)\1/g, '$2')
    s = s.replace(/(\*|_)(.*?)\1/g, '$2')
    s = s.replace(/~~(.*?)~~/g, '$1')
    s = s.replace(/&[a-z]+;/gi, ' ')
    s = s.replace(/\s+/g, ' ').trim()
    if (!s || s === title) continue
    buffer.push(s)
  }
  flush()

  const usable = paragraphs.filter(p => p.replace(/[\s\p{P}]/gu, '').length >= 8)
  let excerpt = ''
  for (const paragraph of usable) {
    if (excerpt && excerpt.length + paragraph.length > 120) break
    excerpt += (excerpt ? ' ' : '') + paragraph
    if (excerpt.length >= 60) break
  }
  return excerpt
}

function getSectionContext(relativePath: string): string {
  const path = relativePath.replace(/\\/g, '/')
  if (path === 'index.md') return ''
  if (path === 'map.md') return '青岛理工大学校园地图，快速查询市北校区、黄岛校区与临沂校区的教学楼、宿舍、食堂、图书馆与体育场位置。'
  if (path === 'flink.md') return '青岛理工大学官网、教务系统、校园生活指南与兄弟高校 Wiki 导航合集。'
  if (path.startsWith('start/newstudent/')) return '青岛理工大学新生入学指南，包含入学报到准备清单、军训班助、校园一卡通、校园网办理、宿舍住宿、防骗防诈与交通出行等实用攻略。'
  if (path.startsWith('start/campus-life/study/')) return '青岛理工大学学习学业攻略，涵盖教务系统、转专业、综测、课程表校历、图书馆预约、学历提升与毕业流程。'
  if (path.startsWith('start/campus-life/systems/')) return '青岛理工大学校园系统使用指南，涵盖教育邮箱申请、智慧学工、缴费系统、水电费充值与常用软件。'
  if (path.startsWith('start/campus-life/daily-life/')) return '青岛理工大学校园生活指南，涵盖宿舍生活、食堂美食推荐、校园周边、医疗保险与故障报修。'
  if (path.startsWith('start/campus-life/qut-organization/')) return '青岛理工大学学生组织与社团介绍，涵盖学生社团、兴趣群、实验室、研究生会与校级团学组织。'
  if (path.startsWith('start/campus-life/competition/')) return '青岛理工大学竞赛战队介绍，涵盖青云方程式赛车队、沧溟机器人战队等学生科创团队。'
  if (path.startsWith('start/feiyue/')) return '青岛理工大学飞跃手册，分享保研、考研、考公、计算机人工智能、就业与留学经验。'
  if (path.startsWith('start/about/')) return '青岛理工大学 Wiki（QUTWiKi）站点说明，包含站点功能、参与编写指南、贡献者名单、更新日志与开发计划。'
  if (path.startsWith('start/preface/')) return '青岛理工大学 Wiki（QUTWiKi）项目介绍与使用指南。'
  return ''
}

function buildPageDescription(pageData: { relativePath: string, title?: string, description?: string, frontmatter?: Record<string, any> }): string {
  const title = pageData.title || SITE_NAME
  const fm = pageData.frontmatter || {}
  const fmDescription = typeof fm.description === 'string' ? fm.description.trim() : ''
  const sectionContext = getSectionContext(pageData.relativePath)

  if (fmDescription) {
    let out = fmDescription
    if (out.length < 110 && sectionContext && !out.includes(sectionContext)) out += ` ${sectionContext}`
    if (!out.includes('QUTWiKi')) out += DESCRIPTION_SUFFIX
    return out.slice(0, 160)
  }

  let excerpt = ''
  try {
    const file = resolve(docsRoot, pageData.relativePath)
    excerpt = extractPlainExcerpt(readFileSync(file, 'utf-8'), title)
  } catch {}

  if (!excerpt) excerpt = sectionContext
  const prefix = `${title}：`
  // 内容较少时补一段栏目标签，保证摘要长度落在 120~160 字符的建议区间
  const needsContext = Boolean(sectionContext) && (prefix.length + excerpt.length + DESCRIPTION_SUFFIX.length) < 120
  const tail = needsContext ? ` ${sectionContext}` : ''
  const maxExcerpt = Math.max(40, 160 - prefix.length - tail.length - DESCRIPTION_SUFFIX.length)
  if (excerpt.length > maxExcerpt) {
    let cut = excerpt.slice(0, maxExcerpt)
    const lastPunct = Math.max(
      cut.lastIndexOf('。'), cut.lastIndexOf('！'), cut.lastIndexOf('？'),
      cut.lastIndexOf('；'), cut.lastIndexOf('，')
    )
    if (lastPunct >= Math.floor(maxExcerpt * 0.6)) cut = cut.slice(0, lastPunct + 1)
    else cut = `${cut.replace(/[，、,.;；\s]+$/, '')}…`
    excerpt = cut
  }

  if (!excerpt) return `${title}${DESCRIPTION_SUFFIX}`
  return `${prefix}${excerpt}${tail}${DESCRIPTION_SUFFIX}`.slice(0, 160)
}

function buildStructuredData(pageData: {
  relativePath: string
  title?: string
  lastUpdated?: number | Date
  frontmatter?: Record<string, any>
}, canonical: string, description: string) {
  const organization = {
    '@type': 'Organization',
    '@id': `${SITE_URL}/#organization`,
    name: SITE_NAME,
    alternateName: ['青岛理工大学 Wiki', '青理 Wiki', '青理Wiki'],
    url: `${SITE_URL}/`,
    logo: { '@type': 'ImageObject', url: SITE_ICON },
    sameAs: ['https://github.com/QUT-Lib/QUT-WiKi'],
  }
  const website = {
    '@type': 'WebSite',
    '@id': `${SITE_URL}/#website`,
    name: SITE_NAME,
    alternateName: ['青岛理工大学 Wiki', '青理 Wiki', '青岛理工大学知识库'],
    url: `${SITE_URL}/`,
    inLanguage: 'zh-CN',
    description: SITE_DESCRIPTION,
    publisher: { '@id': `${SITE_URL}/#organization` },
  }
  const graph: unknown[] = [website, organization]

  const layout = pageData.frontmatter?.layout
  const isDocPage = pageData.relativePath !== 'index.md' && layout !== 'home' && layout !== 'page'
  if (isDocPage) {
    const article: Record<string, unknown> = {
      '@type': 'Article',
      '@id': `${canonical}#article`,
      headline: pageData.title || SITE_NAME,
      description,
      url: canonical,
      mainEntityOfPage: canonical,
      inLanguage: 'zh-CN',
      author: { '@id': `${SITE_URL}/#organization` },
      publisher: { '@id': `${SITE_URL}/#organization` },
      isPartOf: { '@id': `${SITE_URL}/#website` },
    }
    const ts = pageData.lastUpdated instanceof Date ? pageData.lastUpdated.getTime() : Number(pageData.lastUpdated)
    if (Number.isFinite(ts) && ts > 0) article.dateModified = new Date(ts).toISOString()
    graph.push(article)
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  }
}

export default defineConfig({
  lang: 'zh-CN',
  title: 'QUTWiKi',
  titleTemplate: SITE_TITLE_TEMPLATE,
  description: SITE_DESCRIPTION,
  sitemap: {
    hostname: SITE_URL,
  },
  lastUpdated: true,
  cleanUrls: true,
  vite: {
    customLogger: logger,
    envDir: resolve(docsRoot, '..'),
    plugins: [sidebarWatchPlugin()],
    server: {
      // 本地开发直接打 RAG 服务，避免跨域；生产由 wiki 的 nginx 反代 /api/rag/
      proxy: {
        '/api/rag': {
          target: process.env.RAG_API_TARGET || 'http://127.0.0.1:9010',
          changeOrigin: true,
          rewrite: (path: string) => path.replace(/^\/api\/rag/, '/api'),
        },
      },
    },
    build: {
      chunkSizeWarningLimit: 1100,
    },
  },
  transformPageData(pageData) {
    const data: Record<string, any> = {}
    const description = buildPageDescription(pageData as any)
    if (description) data.description = description

    const history = gitHistoryData[pageData.relativePath]
    if (Array.isArray(history) && history.length > 0) {
      const headers = pageData.headers || []
      if (!headers.some(header => header.slug === 'git-history-title')) {
        data.headers = [
          ...headers,
          { level: 2, title: '页面历史', slug: 'git-history-title' },
        ]
      }
    }

    return Object.keys(data).length > 0 ? data : undefined
  },
  transformHead({ pageData, title, description, page }) {
    if (page === '404.html' || pageData.relativePath === '404.md') {
      return [['meta', { name: 'robots', content: 'noindex,follow' }]]
    }

    const canonical = `${SITE_URL}${pagePathFromRelative(pageData.relativePath)}`
    const pageTitle = title || pageData.title || SITE_NAME
    const pageDescription = description || buildPageDescription(pageData as any)
    const structuredData = buildStructuredData(pageData as any, canonical, pageDescription)

    const head: any[] = [
      ['link', { rel: 'canonical', href: canonical }],
      ['meta', { name: 'robots', content: 'index,follow,max-image-preview:large,max-snippet:-1' }],
      ['meta', { property: 'og:site_name', content: SITE_NAME }],
      ['meta', { property: 'og:locale', content: 'zh_CN' }],
      ['meta', { property: 'og:type', content: pageData.frontmatter?.layout === 'home' ? 'website' : 'article' }],
      ['meta', { property: 'og:title', content: pageTitle }],
      ['meta', { property: 'og:description', content: pageDescription }],
      ['meta', { property: 'og:url', content: canonical }],
      ['meta', { property: 'og:image', content: SITE_ICON }],
      ['meta', { name: 'twitter:card', content: 'summary' }],
      ['meta', { name: 'twitter:title', content: pageTitle }],
      ['meta', { name: 'twitter:description', content: pageDescription }],
      ['meta', { name: 'twitter:image', content: SITE_ICON }],
      ['script', { type: 'application/ld+json' }, JSON.stringify(structuredData).replace(/</g, '\\u003c')],
    ]
    return head
  },
  markdown: {
    config: (md) => {
      md.use(taskLists)
      // KaTeX：$...$ 行内公式，$$...$$ 块级公式。
      // throwOnError 关掉后写错的公式会渲染成红色错误提示，而不是中断构建；
      // strict 忽略中文/Unicode 在公式里的告警，避免构建日志被刷屏。
      md.use(katexPlugin, {
        throwOnError: false,
        strict: 'ignore',
      })
      md.use(sourceLinesPlugin)
      md.use(xlsxTablePlugin, docsRoot)
      md.use(flinkBlockPlugin)
      md.core.ruler.push('word_count', (state) => {
        const tokens = state.tokens
        const enabled = (state.env as any).frontmatter?.wordCount !== false
        const text = state.src.replace(/[^\u4e00-\u9fff]/g, '')
        const count = text.length
        for (let i = 0; i < tokens.length; i++) {
          if (tokens[i].type !== 'heading_open' || tokens[i].tag !== 'h1') continue
          const closeIdx = tokens.findIndex((t, j) => j > i && t.type === 'heading_close' && t.tag === 'h1')
          if (closeIdx === -1) break

          // 字数/阅读时长与浏览量放到 h1 之外的 .page-meta，
          // 避免这些非标题文本被搜索引擎当作 H1 内容。
          const parts: string[] = []
          if (enabled && count > 0) {
            const minutes = count < 150 ? '不到1分钟' : `约${Math.ceil(count / 350)}分钟`
            parts.push(`<span class="word-count">${count}字 / ${minutes}</span>`)
          }
          // 本页浏览量的占位，客户端由 PageViews 组件填充
          parts.push('<span class="page-views" id="qutwiki-page-views"></span>')
          const meta = new state.Token('html_block', '', 0)
          meta.content = `<div class="page-meta">${parts.join('')}</div>`
          tokens.splice(closeIdx + 1, 0, meta)
          break
        }
      })
      const origImg = md.renderer.rules.image || ((tokens: any, idx: any, options: any, _env: any, self: any) => self.renderToken(tokens, idx, options))
      md.renderer.rules.image = (tokens, idx, options, env, self) => {
        const token = tokens[idx]
        const alt = token.content || token.attrGet('alt') || ''
        // 与 RAG 语料里的 images[].id 对应，引用里的 [图n-i] 可以直达原图
        const src = token.attrGet('src') || ''
        if (src && !token.attrGet('id')) token.attrSet('id', `img-${fnv1a32(src)}`)
        let html = origImg(tokens, idx, options, env, self)
        if (alt) html += `<span class="img-caption">${md.utils.escapeHtml(alt)}</span>`
        return html
      }
    },
  },
  head: [
    ['link', { rel: 'icon', href: 'https://pic1.imgdb.cn/i/0349E4NqLje1oLHNowvJ4R.png' }],
    ['link', { rel: 'dns-prefetch', href: 'https://pic1.imgdb.cn' }],
    ['link', { rel: 'preconnect', href: 'https://pic1.imgdb.cn', crossorigin: '' }],
    ['script', { src: 'https://umami.lris625.top/script.js', 'data-website-id': '1f32faca-51d3-4c90-a8b0-581e3c649c92', defer: '' }],
  ],
  themeConfig: {
    nav: [
      { text: '首页', link: '/' },
      ...majorSections,
      { text: '学校地图', link: '/map' },
      { text: '友情链接', link: '/flink' }
    ],
    sidebar: {
      '/start/': buildStartSidebar(),
      '/': [
        {
          text: '站点',
          collapsed: false,
          items: [
            { text: '首页', link: '/' },
          ]
        }
      ]
    },
    socialLinks: [
      { icon: 'github', link: 'https://github.com/QUT-Lib/QUT-WiKi' }
    ],
    footer: {
      message: `基于 VitePress 构建  ·  全站共计 <span class="site-stats-num">${totalK}K</span> 字<span id="qutwiki-site-stats"></span>`,
      copyright: 'Copyright © 2026 <a class="footer-link" href="https://github.com/QUT-Lib/QUT-WiKi">QUTWiKi</a><br>本站内容采用 <a class="footer-link" href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans">CC BY-NC-SA 4.0</a> 声明'
    },
    outline: { level: [2, 3], label: '本页导航' },
    sidebarMenuLabel: '本站目录',
    returnToTopLabel: '返回顶部',
    docFooter: { prev: '上一篇', next: '下一篇' },
    lastUpdatedText: '最后更新于',
    search: {
      provider: 'local',
      options: {
        detailedView: true,
        translations: {
          button: {
            buttonText: '搜索',
            buttonAriaLabel: '搜索文档'
          },
          modal: {
            displayDetails: '显示详细列表',
            resetButtonTitle: '清空搜索',
            backButtonTitle: '关闭搜索',
            noResultsText: '没有找到相关结果',
            footer: {
              selectText: '选择',
              selectKeyAriaLabel: '回车键',
              navigateText: '切换',
              navigateUpKeyAriaLabel: '上方向键',
              navigateDownKeyAriaLabel: '下方向键',
              closeText: '关闭',
              closeKeyAriaLabel: 'Esc 键'
            }
          }
        },
        miniSearch: {
          options: {
            tokenize: tokenizeSearchText,
            processTerm: (term) => term.toLowerCase()
          }
        },
        async _render(src, env, md) {
          const html = md.render(src, env)
          if ((env as any).frontmatter?.search === false) return ''
          return html
            .replace(/<div class="page-meta">[\s\S]*?<\/div>/g, '')
            .replace(/<span class="word-count">.*?<\/span>/g, '')
            .replace(/<span class="page-views"[^>]*>[\s\S]*?<\/span>/g, '')
            .replace(/<(strong|b|em|i|code)(\s[^>]*)?>/g, ' $&')
            .replace(/<\/(strong|b|em|i|code)>/g, '$& ')
        }
      }
    }
  }
})
