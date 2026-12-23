// 部署后把 sitemap 中的 URL 批量通知 IndexNow（Bing / Yandex / Seznam 等）
// 用法：npm run build 后执行 node docs/scripts/indexnow.mjs
// 可选参数 --dry 只打印不发送
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const HOST = 'wiki.quters.top'
const KEY = '7c1f9a2e4b6d8f0a3c5e7b9d1f2a4c68'
const KEY_LOCATION = `https://${HOST}/${KEY}.txt`
const SITEMAP_FILE = resolve('docs/.vitepress/dist/sitemap.xml')

function decodeXml(s) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
}

if (!existsSync(SITEMAP_FILE)) {
  console.error(`[indexnow] sitemap not found: ${SITEMAP_FILE}`)
  process.exit(1)
}

const sitemap = readFileSync(SITEMAP_FILE, 'utf-8')
const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => decodeXml(m[1].trim()))
if (urlList.length === 0) {
  console.error('[indexnow] no URLs found in sitemap')
  process.exit(1)
}

if (process.argv.includes('--dry')) {
  console.log(`[indexnow] dry run: ${urlList.length} URLs, keyLocation=${KEY_LOCATION}`)
  console.log(urlList.join('\n'))
  process.exit(0)
}

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({
    host: HOST,
    key: KEY,
    keyLocation: KEY_LOCATION,
    urlList: urlList.slice(0, 10000),
  }),
})

console.log(`[indexnow] submitted ${urlList.length} URLs, status=${res.status} ${res.statusText}`)
const body = await res.text().catch(() => '')
if (body) console.log(`[indexnow] response: ${body.slice(0, 500)}`)
// 200/202 表示成功或已接受
if (!(res.status === 200 || res.status === 202)) process.exit(1)
