import { execFile } from 'node:child_process'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileP = promisify(execFile)
const OK_CACHE_MS = 60_000
const ERR_CACHE_MS = 10_000
const CLI_TIMEOUT_MS = 30_000
const ROUTE_PATH = '/api/unified-usage'
const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
let cache = { at: 0, ok: false, body: null }
let inFlight = null

async function exists(file) {
  try { await fsp.access(file); return true } catch { return false }
}

function unique(values) {
  return [...new Set(values.filter(Boolean))]
}

function nodeCandidates() {
  const home = os.homedir()
  return unique([
    process.env.ARK_NODE_PATH,
    !process.versions.electron ? process.execPath : '',
    process.platform === 'win32' ? path.join(home, 'AppData', 'Local', 'Programs', 'nodejs', 'node.exe') : '',
    process.platform === 'win32' ? path.join('C:', 'Program Files', 'nodejs', 'node.exe') : '',
    'node',
  ])
}

async function arkRunners() {
  const home = os.homedir()
  const appdata = process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
  const packageRoots = [
    path.join(home, '.local', 'share', 'arkcli-npm', 'volc', 'node_modules', '@volcengine', 'ark-cli'),
    path.join(appdata, 'npm', 'node_modules', '@volcengine', 'ark-cli'),
  ]
  const platform = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[process.platform]
  const arch = { x64: 'amd64', arm64: 'arm64' }[process.arch]
  const extension = process.platform === 'win32' ? '.exe' : ''
  const runners = []
  if (process.env.ARKCLI_PATH && (process.platform !== 'win32' || process.env.ARKCLI_PATH.endsWith('.exe'))) {
    runners.push({ file: process.env.ARKCLI_PATH, args: [] })
  }
  for (const root of packageRoots) {
    const nativeCandidates = [
      path.join(root, 'bin', `arkcli-${platform}-${arch}${extension}`),
      path.join(root, 'node_modules', `@volcengine/ark-cli-${process.platform}-${process.arch}`, 'bin', `arkcli-${platform}-${arch}${extension}`),
    ]
    for (const native of nativeCandidates) {
      if (await exists(native)) runners.push({ file: native, args: [] })
    }
  }
  const managedNative = path.join(home, '.local', 'share', 'arkcli', 'bin', process.platform === 'win32' ? 'arkcli.exe' : 'arkcli')
  if (await exists(managedNative)) runners.push({ file: managedNative, args: [] })
  const runScripts = unique([
    process.env.ARKCLI_RUN_JS,
    ...packageRoots.map(root => path.join(root, 'scripts', 'run.js')),
  ])
  for (const runScript of runScripts) {
    if (!await exists(runScript)) continue
    for (const node of nodeCandidates()) runners.push({ file: node, args: [runScript] })
  }
  if (process.platform !== 'win32') runners.push({ file: 'arkcli', args: [] })
  return runners
}

async function runArkcli(args) {
  const runners = await arkRunners()
  const missing = []
  for (const runner of runners) {
    try {
      const { stdout } = await execFileP(runner.file, [...runner.args, ...args], {
        timeout: CLI_TIMEOUT_MS,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
        encoding: 'utf8',
        env: { ...process.env, ARKCLI_NO_UPDATE_NOTIFIER: '1' },
      })
      return stdout
    } catch (error) {
      if (!/ENOENT|EACCES/i.test(String(error?.code || ''))) throw error
      missing.push(error)
    }
  }
  const error = missing[0] || new Error('Ark CLI runtime not found')
  error.code = error.code || 'ENOENT'
  throw error
}

const WINDOW_LABELS = {
  '5h': '近 5 小时', session: '近 5 小时', daily: '今日', weekly: '近一周', monthly: '近一月',
}

function shapeArk(raw) {
  let doc
  try { doc = JSON.parse(String(raw).trim()) } catch { return null }
  const items = Array.isArray(doc?.items) ? doc.items : []
  const profile = String(doc?.viewer?.profile || '')
  const profileProduct = profile.startsWith('agent-plan') ? 'agent-plan' : profile.startsWith('coding-plan') ? 'coding-plan' : ''
  const item = items.find(candidate => candidate?.subscribed === true && candidate?.product === profileProduct)
    || items.find(candidate => candidate?.subscribed === true)
    || (items.length === 1 ? items[0] : null)
  if (!item || !Array.isArray(item.periods)) return null
  const windows = item.periods.filter(period => Number.isFinite(period?.percent) && period.percent >= 0).map(period => {
    const rawPercent = period.percent
    const value = rawPercent > 0 && rawPercent <= 1 ? rawPercent * 100 : rawPercent
    const key = String(period.label || '')
    return {
      key,
      label: WINDOW_LABELS[key] || key,
      percent: Math.round(Math.max(0, Math.min(100, value)) * 100) / 100,
      resetsAt: typeof period.reset_at === 'string' ? period.reset_at : null,
    }
  })
  return {
    ok: true,
    plan: {
      product: String(item.product || ''), edition: String(item.edition || ''),
      tier: String(item.tier || ''), subscribed: item.subscribed === true,
      region: String(doc?.viewer?.region || ''),
    },
    windows,
    fetchedAt: new Date().toISOString(),
  }
}

function startOfToday(now) {
  const date = new Date(now)
  date.setHours(0, 0, 0, 0)
  return date
}

function sumSpend(doc, now = Date.now()) {
  const events = Array.isArray(doc?.events) ? doc.events : []
  const today = startOfToday(now)
  const weekStart = new Date(today)
  weekStart.setDate(weekStart.getDate() - 6)
  const current = new Date(now)
  const monthStart = new Date(current.getFullYear(), current.getMonth(), 1)
  const result = {
    currency: 'CNY', today: 0, week: 0, month: 0, total: 0,
    tokens: { today: 0, total: 0 }, rounds: 0,
    balance: Number.isFinite(Number(doc?.lastBalance)) ? Number(doc.lastBalance) : null,
    source: doc ? 'ledger' : 'missing',
  }
  for (const event of events) {
    const cost = Number(event?.cost)
    if (!Number.isFinite(cost)) continue
    const amount = Math.max(0, cost)
    const tokens = Math.max(0, Number(event?.tokens) || 0)
    result.total += amount
    result.tokens.total += tokens
    result.rounds += 1
    const timestamp = Number(event?.ts)
    if (!Number.isFinite(timestamp)) continue
    const at = new Date(timestamp)
    if (at >= today) { result.today += amount; result.tokens.today += tokens }
    if (at >= weekStart) result.week += amount
    if (at >= monthStart) result.month += amount
  }
  for (const key of ['today', 'week', 'month', 'total']) result[key] = Math.round(result[key] * 10000) / 10000
  return result
}

async function readLedger() {
  try {
    const raw = await fsp.readFile(path.join(DSH_HOME, '.dshw-usage.json'), 'utf8')
    return JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch { return null }
}

function classifyError(error) {
  const text = `${String(error?.message || '')}\n${String(error?.stderr || '')}`
  if (/ENOENT|not recognized|不是内部或外部命令/i.test(text)) return '没有找到 Ark CLI，请先安装并登录'
  if (/not logged in|未登录|无法识别当前用户身份|authentication|401|Unauthorized|SSO/i.test(text)) return 'Ark CLI 尚未登录，请运行 arkcli auth login'
  if (/timeout|ETIMEDOUT|timed out/i.test(text)) return '方舟用量查询超时，请稍后重试'
  return '方舟用量查询失败，请检查网络或 Ark CLI 状态'
}

async function fetchArk(force = false) {
  const ttl = cache.body && Date.now() - cache.at < (cache.ok ? OK_CACHE_MS : ERR_CACHE_MS)
  if (!force && ttl) return { ...cache.body }
  if (inFlight) return { ...await inFlight }
  inFlight = (async () => {
    let body
    try {
      const raw = await runArkcli(['usage', 'plan', '--format', 'json'])
      body = shapeArk(raw) || { ok: false, error: 'parse', message: 'Ark CLI 返回格式无法识别' }
    } catch (error) {
      body = { ok: false, error: String(error?.code || 'query'), message: classifyError(error) }
    }
    cache = { at: Date.now(), ok: body.ok === true, body }
    return body
  })()
  try { return { ...await inFlight } } finally { inFlight = null }
}

function sendJson(res, status, value, head = false) {
  const text = JSON.stringify(value)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(head ? undefined : text)
}

function loopbackHost(header) {
  try {
    const url = new URL(`http://${String(header || '')}`)
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    if (host === 'localhost' || host.endsWith('.localhost') || host === '::1') return true
    const parts = host.split('.').map(Number)
    return parts.length === 4 && parts[0] === 127 && parts.every(part => Number.isInteger(part) && part >= 0 && part <= 255)
  } catch { return false }
}

function stripLegacyWhaleRows(table) {
  if (!Array.isArray(table)) return table
  for (let index = table.length - 1; index >= 0; index -= 1) {
    const row = table[index]
    const source = row?.kind === 'script-src' ? row.src : row?.kind === 'script' ? row.text : ''
    if (typeof source === 'string' && source.includes('/dsh-whale/widget.js')) table.splice(index, 1)
  }
  // A harmless marker makes the legacy plugin's own duplicate check see its
  // path even when this listener runs before the legacy listener.
  table.push({ kind: 'script', placement: 'body', text: '/* unified-usage: /dsh-whale/widget.js suppressed */' })
  return table
}

function stripLegacyWhaleHtml(html) {
  const marker = '<!-- unified-usage: /dsh-whale/widget.js suppressed -->'
  const stripped = String(html).replace(/<script\b[^>]*\bsrc=["']\/dsh-whale\/widget\.js["'][^>]*>\s*<\/script>/gi, '')
  if (stripped.includes(marker)) return stripped
  return stripped.includes('</body>') ? stripped.replace('</body>', `${marker}</body>`) : stripped + marker
}

export function apply(root) {
  const disposers = []
  root.effect(() => () => {
    for (const dispose of disposers.reverse()) {
      try { dispose() } catch {}
    }
  })
  // Register before waiting for webServer so either plugin order is safe.
  disposers.push(root.on('webserver/index-inject', table => { stripLegacyWhaleRows(table) }))
  root.inject(['webServer'], ctx => {
    disposers.push(ctx.webServer.register({
      kind: 'exact',
      path: ROUTE_PATH,
      handler: async (req, res) => {
        const head = req.method === 'HEAD'
        if (req.method !== 'GET' && !head) return sendJson(res, 405, { ok: false, message: '只支持 GET' })
        if (!loopbackHost(req.headers?.host)) return sendJson(res, 403, { ok: false, message: '只允许本机访问' }, head)
        const force = new URL(req.url || '/', 'http://localhost').searchParams.get('refresh') === '1'
        const [ark, ledger] = await Promise.all([fetchArk(force), readLedger()])
        return sendJson(res, 200, { ...ark, spend: sumSpend(ledger) }, head)
      },
    }))
    disposers.push(ctx.webServer.tapIndex(html => stripLegacyWhaleHtml(html)))
  })
}

export const __internals = { shapeArk, sumSpend, stripLegacyWhaleRows, stripLegacyWhaleHtml, loopbackHost, classifyError }
