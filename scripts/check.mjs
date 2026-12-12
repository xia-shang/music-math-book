import { access, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const docsRoot = path.join(root, 'docs')
const failures = []

async function exists(file) {
  try {
    await access(file)
    return true
  } catch {
    return false
  }
}

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...(await walk(file)))
    else if (entry.isFile() && file.endsWith('.md')) files.push(file)
  }
  return files
}

function stripCode(text) {
  return text.replace(/```[\s\S]*?```/g, '')
}

const requiredPages = [
  ...Array.from({ length: 10 }, (_, n) =>
    `docs/chapters/${String(n).padStart(2, '0')}-${[
      'introduction',
      'vibration',
      'pitch',
      'consonance',
      'tuning',
      'scales',
      'harmony',
      'rhythm',
      'melody',
      'topology'
    ][n]}.md`
  ),
  ...['a-math', 'b-code', 'c-glossary', 'd-reading', 'e-exercises'].map(
    (name) => `docs/appendix/${name}.md`
  )
]

for (const relative of requiredPages) {
  if (!(await exists(path.join(root, relative)))) failures.push(`Missing page: ${relative}`)
  const english = relative.replace('/chapters/', '/en/chapters/').replace('/appendix/', '/en/appendix/')
  if (!(await exists(path.join(root, english)))) failures.push(`Missing English page: ${english}`)
}

const pages = await walk(docsRoot)
for (const file of pages) {
  const source = await readFile(file, 'utf8')
  const relative = path.relative(root, file)
  if (/::: warning\s+(占位页|Placeholder page)/i.test(source)) {
    failures.push(`Placeholder page marker: ${relative}`)
  }

  if (/(^|[/\\])chapters[/\\]/.test(file)) {
    const frontmatter = source.match(/^---\r?\n([\s\S]*?)\r?\n---/)
    const title = frontmatter?.[1].match(/^title:\s*(["'])(.*?)\1\s*$/m)?.[2]
    const heading = stripCode(source).match(/^# (.+)$/m)?.[1]?.trim()
    if (!title || !heading || title !== heading) {
      failures.push(`Chapter title/H1 mismatch: ${relative}`)
    }
  }

  for (const [, url] of stripCode(source).matchAll(/\[[^\]]*\]\((\/[^)\s]*)[^)]*\)/g)) {
    const pathname = decodeURIComponent(url.split(/[?#]/, 1)[0])
    if (!pathname || pathname.startsWith('//')) continue

    const english = pathname === '/en' || pathname.startsWith('/en/')
    const route = english ? pathname.slice(3) || '/' : pathname
    const pageRoot = english ? path.join(docsRoot, 'en') : docsRoot
    const relativeRoute = route.replace(/^\/+/, '')
    const candidates = path.extname(relativeRoute)
      ? [
          path.join(pageRoot, relativeRoute),
          path.join(docsRoot, 'public', relativeRoute)
        ]
      : route.endsWith('/')
        ? [path.join(pageRoot, relativeRoute, 'index.md')]
        : [
            path.join(pageRoot, `${relativeRoute}.md`),
            path.join(pageRoot, relativeRoute, 'index.md')
          ]

    if (!(await Promise.all(candidates.map(exists))).some(Boolean)) {
      failures.push(`Broken local link in ${relative}: ${url}`)
    }
  }

  for (const [, type, name] of source.matchAll(
    /<(?:Figure|AudioDemo)\b[^>]*\bsrc="\/(figures|audio)\/([^"]+)"/g
  )) {
    if (name.includes('…') || name.includes('...')) continue
    const filePath = path.join(docsRoot, 'public', type, name)
    if (!(await exists(filePath))) failures.push(`Missing referenced asset in ${relative}: /${type}/${name}`)
  }
}

if (failures.length) {
  console.error(`Check failed (${failures.length} issue${failures.length === 1 ? '' : 's'}):`)
  for (const failure of failures) console.error(`- ${failure}`)
  process.exitCode = 1
} else {
  console.log(`Checks passed: ${requiredPages.length} Chinese/English page pairs, ${pages.length} Markdown pages, local links, and referenced audio/figure assets.`)
}
