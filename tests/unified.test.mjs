import test from 'node:test'
import assert from 'node:assert/strict'
import { __internals } from '../index.js'

const { shapeArk, sumSpend, stripLegacyWhaleRows, stripLegacyWhaleHtml, loopbackHost } = __internals

test('parses current Ark CLI percentage and 5h window', () => {
  const result = shapeArk(JSON.stringify({
    viewer: { region: 'cn-beijing' },
    items: [{ product: 'agent-plan', edition: 'personal', tier: 'medium', subscribed: true,
      periods: [{ label: '5h', percent: 26.363026, reset_at: '2026-12-26T08:17:27+08:00' }] }],
  }))
  assert.equal(result.ok, true)
  assert.equal(result.plan.tier, 'medium')
  assert.equal(result.windows[0].label, '近 5 小时')
  assert.equal(result.windows[0].percent, 26.36)
})

test('accepts legacy fractional percentage without rescaling zero', () => {
  const result = shapeArk(JSON.stringify({ items: [{ periods: [
    { label: 'weekly', percent: 0.075 }, { label: 'monthly', percent: 0 },
  ] }] }))
  assert.equal(result.windows[0].percent, 7.5)
  assert.equal(result.windows[1].percent, 0)
})

test('summarizes ledger windows without modifying input', () => {
  const now = new Date('2026-12-26T12:00:00+08:00').getTime()
  const doc = { lastBalance: 8.5, events: [
    { ts: now - 1000, cost: 1.25, tokens: 100 },
    { ts: new Date('2026-12-20T12:00:00+08:00').getTime(), cost: 2, tokens: 200 },
  ] }
  const before = JSON.stringify(doc)
  const result = sumSpend(doc, now)
  assert.equal(result.today, 1.25)
  assert.equal(result.week, 3.25)
  assert.equal(result.month, 3.25)
  assert.equal(result.total, 3.25)
  assert.equal(result.rounds, 2)
  assert.equal(JSON.stringify(doc), before)
})

test('removes only legacy whale injection rows and tags', () => {
  const rows = [
    { kind: 'script', text: 'load("/dsh-whale/widget.js")' },
    { kind: 'script-src', src: '/dsh-whale/widget.js' },
    { kind: 'script-src', src: '/client/other.js' },
  ]
  stripLegacyWhaleRows(rows)
  assert.equal(rows[0].src, '/client/other.js')
  assert.equal(rows.length, 2)
  assert.match(rows[1].text, /unified-usage.*dsh-whale\/widget\.js/)
  const html = '<html><body><script defer src="/dsh-whale/widget.js"></script><script src="/client/other.js"></script></body></html>'
  const stripped = stripLegacyWhaleHtml(html)
  assert.equal(stripped.includes('<script defer src="/dsh-whale/widget.js"></script>'), false)
  assert.equal(stripped.includes('<script src="/client/other.js"></script>'), true)
  assert.equal(stripped.includes('<!-- unified-usage: /dsh-whale/widget.js suppressed -->'), true)
})

test('accepts loopback hosts and rejects remote hosts', () => {
  assert.equal(loopbackHost('127.0.0.1:62137'), true)
  assert.equal(loopbackHost('localhost:62137'), true)
  assert.equal(loopbackHost('[::1]:62137'), true)
  assert.equal(loopbackHost('example.com'), false)
})
