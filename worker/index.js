const SOURCE_BASE = 'https://www.biquge365.net'
const USER_AGENT = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36'
const CATEGORY_NAMES = {
  1: '玄幻魔法', 2: '仙侠修真', 3: '都市言情', 4: '网游动漫',
  5: '科幻小说', 6: '恐怖灵异', 7: '历史军事', 8: '其他小说', 9: '全本小说',
}

class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
})

function decodeEntities(value = '') {
  const named = {
    nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ldquo: '“', rdquo: '”',
    lsquo: '‘', rsquo: '’', hellip: '…', mdash: '—', ndash: '–', middot: '·',
  }
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    return named[entity.toLowerCase()] ?? match
  })
}

function attr(tag, name) {
  const match = tag.match(new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'))
  return match ? decodeEntities(match[2] ?? match[3] ?? '') : ''
}

function stripTags(value = '') {
  return decodeEntities(value
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\f\v\u00a0]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
}

function metaMap(html) {
  const map = new Map()
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0]
    const key = attr(tag, 'property') || attr(tag, 'name')
    if (key) map.set(key.toLowerCase(), attr(tag, 'content'))
  }
  return map
}

function absoluteUrl(value) {
  if (!value) return ''
  try { return new URL(value, SOURCE_BASE).href.replace(/^http:\/\//i, 'https://') } catch { return '' }
}

async function upstream(path, init = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await fetch(`${SOURCE_BASE}${path}`, {
      ...init,
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        'Referer': `${SOURCE_BASE}/`,
        ...(init.headers || {}),
      },
    })
    if (!response.ok) throw new ApiError(502, `书源返回异常（${response.status}）`)
    return await response.text()
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError(502, '书源暂时无法访问，请稍后重试')
  } finally {
    clearTimeout(timer)
  }
}

export function parseSearch(html) {
  if (html.includes('搜索间隔')) throw new ApiError(429, '书源要求搜索间隔 15 秒，请稍后再试')
  const list = html.match(/<ul[^>]*class=["']search["'][^>]*>([\s\S]*?)<\/ul>/i)
  if (!list) return []
  const books = []
  for (const match of list[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
    const block = match[1]
    const nameSpan = block.match(/<span[^>]*class=["']name["'][^>]*>([\s\S]*?)<\/span>/i)
    if (!nameSpan) continue
    const anchor = nameSpan[1].match(/<a\b([^>]*)>([\s\S]*?)<\/a>/i)
    if (!anchor) continue
    const href = attr(anchor[1], 'href')
    const idMatch = href.match(/\/book\/(\d+)\//)
    if (!idMatch) continue
    const spanText = (className) => {
      const part = block.match(new RegExp(`<span[^>]*class=["'][^"']*\\b${className}\\b[^"']*["'][^>]*>([\\s\\S]*?)<\\/span>`, 'i'))
      return part ? stripTags(part[1]) : ''
    }
    const title = stripTags(anchor[2]) || attr(anchor[1], 'title').replace(/文章列表$/, '')
    books.push({
      id: idMatch[1],
      title,
      author: spanText('zuo'),
      category: spanText('lei').replace(/^\[|\]$/g, ''),
      latestChapter: spanText('jie'),
      updatedAt: spanText('time'),
    })
  }
  return books
}

export function parseBook(html, tocHtml, id) {
  const meta = metaMap(html)
  const description = meta.get('og:description') || ''
  const intro = stripTags(description).replace(/\s*--\s*《?[^》\n]+》?\s*$/, '').trim()
  const updatedMatch = html.match(/更新时间：\s*([^<\n]+)/)
  let chapterBlock = tocHtml.match(/<ul[^>]*class=["']info["'][^>]*>([\s\S]*?)<\/ul>/i)
  if (!chapterBlock) chapterBlock = html.match(/<ul[^>]*class=["']newchapter["'][^>]*>([\s\S]*?)<\/ul>/i)
  const chapters = []
  const seen = new Set()
  if (chapterBlock) {
    for (const match of chapterBlock[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
      const anchor = match[1].match(/<a\b([^>]*)>([\s\S]*?)<\/a>/i)
      if (!anchor) continue
      const path = attr(anchor[1], 'href')
      if (!new RegExp(`^/chapter/${id}/[A-Za-z0-9]+\\.html$`).test(path) || seen.has(path)) continue
      seen.add(path)
      chapters.push({ title: stripTags(anchor[2]) || attr(anchor[1], 'title'), path })
    }
  }
  return {
    id,
    source: 'biquge365',
    title: meta.get('og:novel:book_name') || meta.get('og:title') || '未命名',
    author: meta.get('og:novel:author') || '未知作者',
    intro,
    cover: absoluteUrl(meta.get('og:image')),
    category: meta.get('og:novel:category') || '',
    status: meta.get('og:novel:status') || '',
    updatedAt: (updatedMatch ? updatedMatch[1].trim() : meta.get('og:novel:update_time')) || '',
    chapters,
  }
}

export function parseChapter(html) {
  const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)
  const contentMatch = html.match(/<div[^>]*id=["']txt["'][^>]*>([\s\S]*?)<\/div>/i)
  if (!contentMatch) throw new ApiError(502, '书源页面里没有找到章节正文')
  const raw = contentMatch[1]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_, inner) => `\n${inner}\n`)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
  const paragraphs = decodeEntities(raw)
    .split('\n')
    .map(line => line.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(line => line && !/一秒记住|biquge365\.net|一秒記住|手机用户请浏览|请收藏本站|最新章节/.test(line))
  return {
    title: titleMatch ? stripTags(titleMatch[1]) : '',
    paragraphs,
  }
}

export function parseCategory(html, cat, page) {
  const list = html.match(/<ul[^>]*class=["']wanben["'][^>]*>([\s\S]*?)<\/ul>/i)
  const books = []
  const seen = new Set()
  if (list) {
    for (const match of list[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
      const block = match[1]
      const anchor = block.match(/<h3[^>]*class=["'][^"']*p2[^"']*["'][^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a>/i)
      if (!anchor) continue
      const idMatch = attr(anchor[1], 'href').match(/\/book\/(\d+)\//)
      if (!idMatch || seen.has(idMatch[1])) continue
      seen.add(idMatch[1])
      const img = block.match(/<img\b[^>]*>/i)
      const cover = img ? absoluteUrl(attr(img[0], 'src')) : ''
      const title = stripTags(anchor[2]) || '未命名'
      books.push({ id: idMatch[1], title, cover })
    }
  }
  const pageMatch = html.match(/第\s*(\d+)\s*\/\s*(\d+)\s*页/)
  return {
    category: cat,
    title: CATEGORY_NAMES[cat] || '分类',
    books,
    page: pageMatch ? Number(pageMatch[1]) : page,
    hasNext: /下页/.test(html),
  }
}

async function cachedJson(request, ctx, ttl, producer) {
  if (typeof caches === 'undefined' || !caches.default) return json(await producer())
  const cache = caches.default
  const cacheKey = new Request(new URL(request.url).href, { method: 'GET' })
  const cached = await cache.match(cacheKey)
  if (cached) return cached
  const data = await producer()
  const response = json(data, 200, { 'Cache-Control': `public, max-age=${Math.min(ttl, 120)}, s-maxage=${ttl}` })
  if (ctx) ctx.waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}))
  return response
}

export async function routeApi(request, url, ctx) {
  if (request.method !== 'GET') return json({ error: '只支持 GET 请求' }, 405, { Allow: 'GET' })
  const action = url.pathname.slice('/md/api/'.length)

  if (action === 'search') {
    const q = (url.searchParams.get('q') || '').trim()
    if (!q) throw new ApiError(400, '请输入书名或作者')
    if (q.length > 40) throw new ApiError(400, '搜索词太长')
    return cachedJson(request, ctx, 600, async () => {
      const body = new URLSearchParams({ s: q, type: 'articlename' })
      const html = await upstream('/s.php', { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
      const books = parseSearch(html)
      return { books }
    })
  }

  if (action === 'book') {
    const id = (url.searchParams.get('id') || '').trim()
    if (!/^\d{1,12}$/.test(id)) throw new ApiError(400, '书籍编号无效')
    return cachedJson(request, ctx, 1800, async () => {
      const [html, tocHtml] = await Promise.all([
        upstream(`/book/${id}/`),
        upstream(`/newbook/${id}/`).catch(() => ''),
      ])
      const book = parseBook(html, tocHtml, id)
      if (!book.chapters.length) throw new ApiError(404, '没有找到这本书的章节列表')
      return book
    })
  }

  if (action === 'chapter') {
    const path = (url.searchParams.get('path') || '').trim()
    if (!/^\/chapter\/\d{1,12}\/[A-Za-z0-9]+\.html$/.test(path)) throw new ApiError(400, '章节地址无效')
    return cachedJson(request, ctx, 1800, async () => {
      const html = await upstream(path)
      return parseChapter(html)
    })
  }

  if (action === 'category') {
    const cat = Number(url.searchParams.get('cat') || 1)
    const page = Number(url.searchParams.get('page') || 1)
    if (!Number.isInteger(cat) || cat < 1 || cat > 9) throw new ApiError(400, '分类无效')
    if (!Number.isInteger(page) || page < 1 || page > 5000) throw new ApiError(400, '页码无效')
    return cachedJson(request, ctx, 1800, async () => {
      const html = await upstream(`/sort/${cat}_${page}/`)
      return parseCategory(html, cat, page)
    })
  }

  return json({ error: '接口不存在' }, 404)
}

async function routePage(request, url, env) {
  const path = url.pathname
  if (path === '/md' || path === '/md/') {
    return env.ASSETS.fetch(new Request(new URL('/md/index.html', url), request))
  }
  if (path.startsWith('/md/')) {
    if (path.startsWith('/md/assets/') || path.startsWith('/md/api/') || path === '/md/icon.svg' || path === '/md/favicon.svg') {
      return env.ASSETS.fetch(request)
    }
    if (/\.(?:js|css|png|jpg|jpeg|webp|svg|ico|woff2?|txt|json|map)$/i.test(path)) {
      return env.ASSETS.fetch(request)
    }
    return env.ASSETS.fetch(new Request(new URL('/md.html', url), request))
  }
  return env.ASSETS.fetch(request)
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    try {
      if (url.pathname.startsWith('/md/api/')) return await routeApi(request, url, ctx)
      if (url.pathname === '/md' || url.pathname.startsWith('/md/')) return await routePage(request, url, env)
      return await env.ASSETS.fetch(request)
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 500
      const message = error instanceof ApiError ? error.message : '服务暂时不可用，请稍后重试'
      return json({ error: message }, status, { 'Cache-Control': 'no-store' })
    }
  },
}
