window.__ModuleLoader__.load({
  id: '@local/dsh-unified-usage',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const EN = {
      ds: '1 DS', ark: '2 Ark', refresh: 'Refresh', refreshing: 'Refreshing…',
      dsBalance: 'DeepSeek balance', localLedger: 'Local ledger', recharge: 'Recharge', bonus: 'Bonus',
      today: 'Today', week: 'Last 7 days', month: 'This month', total: 'Retained total', rounds: 'Recorded turns',
      noData: 'No data yet', estimate: 'Local estimates; totals cover only records retained in the main ledger.',
      quotaNote: 'Quota queries use Ark CLI and do not consume inference quota.',
      open: 'Open usage widget', close: 'Close usage widget', drag: 'Drag to move; click to open',
      updated: 'Updated', dsUnavailable: 'DeepSeek data unavailable', arkUnavailable: 'Ark data unavailable',
      shortcut: 'Press 1 for DS or 2 for Ark while this panel is open.',
      showingCached: 'Refresh failed; showing the last available data.', dataTime: 'Data time',
    }
    const ZH = {
      ds: '1 DS', ark: '2 火山', refresh: '刷新', refreshing: '刷新中…',
      dsBalance: 'DeepSeek 余额', localLedger: '本地账本', recharge: '充值余额', bonus: '赠金',
      today: '今日已用', week: '近 7 天', month: '本月', total: '累计（保留期）', rounds: '累计记录',
      noData: '暂无数据', estimate: '金额为本地账本估算；累计仅含主账本保留期。',
      quotaNote: '额度查询使用 Ark CLI，不消耗推理额度。',
      open: '打开用量挂件', close: '关闭用量挂件', drag: '拖动移动位置，点击展开',
      updated: '更新于', dsUnavailable: 'DS 数据不可用', arkUnavailable: '火山数据不可用',
      shortcut: '面板打开时，按 1 切到 DS，按 2 切到火山。',
      showingCached: '本次刷新失败，当前显示上次可用数据。', dataTime: '数据时间',
    }

    const money = (value, currency = 'CNY') => {
      const number = Number(value)
      if (!Number.isFinite(number)) return '—'
      return new Intl.NumberFormat(undefined, {
        style: 'currency', currency: currency === 'USD' ? 'USD' : 'CNY',
        minimumFractionDigits: 2, maximumFractionDigits: 2,
      }).format(number)
    }
    const integer = value => new Intl.NumberFormat().format(Math.max(0, Number(value) || 0))
    const percent = value => `${Math.max(0, Math.min(100, Number(value) || 0)).toFixed(2).replace(/\.00$/, '')}%`
    const clampPosition = position => ({
      right: Math.max(8, Math.min(Number(position.right) || 20, Math.max(8, window.innerWidth - 88))),
      bottom: Math.max(8, Math.min(Number(position.bottom) || 20, Math.max(8, window.innerHeight - 88))),
    })
    const readPosition = () => {
      try { return clampPosition(JSON.parse(localStorage.getItem('unified-usage-position') || 'null') || { right: 20, bottom: 20 }) }
      catch { return { right: 20, bottom: 20 } }
    }
    const readTab = () => {
      try { return localStorage.getItem('unified-usage-tab') === 'ark' ? 'ark' : 'ds' } catch { return 'ds' }
    }
    const safeError = value => String(value || '').slice(0, 180)

    function Row({ label, value, strong = false }) {
      return h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'center', fontSize: 12 } },
        h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, label),
        h('span', { style: { color: 'var(--dsw-alias-label-primary)', fontWeight: strong ? 650 : 500, fontVariantNumeric: 'tabular-nums' } }, value))
    }

    function Progress({ item }) {
      const value = Math.max(0, Math.min(100, Number(item.percent) || 0))
      const color = value >= 95 ? 'var(--dsw-alias-state-error-primary)' : value >= 80 ? 'var(--dsw-alias-state-warn-primary)' : 'var(--dsw-alias-state-success-primary)'
      return h('div', { style: { display: 'grid', gap: 5 } },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 12 } },
          h('span', null, item.label || item.key),
          h('span', { style: { color, fontWeight: 650, fontVariantNumeric: 'tabular-nums' } }, percent(value))),
        h('div', { role: 'progressbar', 'aria-label': item.label || item.key, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': value,
          style: { height: 6, borderRadius: 999, overflow: 'hidden', background: 'var(--dsw-alias-bg-layer-2)' } },
          h('div', { style: { width: `${value}%`, height: '100%', background: color, borderRadius: 999, transition: 'width 180ms ease' } })),
        item.resetsAt ? h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-primary)' } }, `${new Date(item.resetsAt).toLocaleString()} 重置`) : null)
    }

    function Widget({ t }) {
      const [open, setOpen] = useState(false)
      const [tab, setTabState] = useState(readTab)
      const [position, setPosition] = useState(readPosition)
      const [ark, setArk] = useState(null)
      const [ds, setDs] = useState(null)
      const [errors, setErrors] = useState({ ark: '', ds: '' })
      const [busy, setBusy] = useState(false)
      const drag = useRef(null)
      const suppressClick = useRef(false)
      const requestSeq = useRef(0)
      const activeRequest = useRef(null)
      const entryRef = useRef(null)
      const dsTabRef = useRef(null)
      const arkTabRef = useRef(null)
      const wasOpen = useRef(false)

      const setTab = useCallback(next => {
        setTabState(next)
        try { localStorage.setItem('unified-usage-tab', next) } catch {}
      }, [])

      const load = useCallback(async (force = false) => {
        const seq = ++requestSeq.current
        activeRequest.current?.abort()
        const controller = new AbortController()
        activeRequest.current = controller
        setBusy(true)
        const suffix = force ? '?refresh=1' : ''
        const request = url => fetch(url, { cache: 'no-store', signal: controller.signal }).then(async response => {
          const body = await response.json()
          if (!response.ok || body?.ok === false && url.includes('dsh-whale')) throw new Error(body?.message || body?.error || `HTTP ${response.status}`)
          return body
        })
        const [arkResult, dsResult] = await Promise.all([
          request(`/api/unified-usage${suffix}`), request(`/dsh-whale/balance.json${suffix}`),
        ].map(promise => promise.then(value => ({ value }), error => ({ error }))))
        if (seq !== requestSeq.current) return
        if (arkResult.value?.ok === true) {
          setArk(arkResult.value)
          setErrors(old => ({ ...old, ark: '' }))
        } else {
          setArk(old => old ? { ...old, stale: true } : old)
          setErrors(old => ({ ...old, ark: safeError(arkResult.value?.message || arkResult.error?.message) }))
        }
        if (dsResult.value) {
          setDs(dsResult.value)
          setErrors(old => ({ ...old, ds: dsResult.value.stale || dsResult.value.ledgerError ? safeError(dsResult.value.error || dsResult.value.ledgerError) : '' }))
        } else {
          setDs(old => old ? { ...old, stale: true } : old)
          setErrors(old => ({ ...old, ds: safeError(dsResult.error?.message) }))
        }
        activeRequest.current = null
        setBusy(false)
      }, [])

      useEffect(() => {
        load(false)
        const timer = setInterval(() => load(false), 60_000)
        return () => { clearInterval(timer); requestSeq.current += 1; activeRequest.current?.abort() }
      }, [load])

      useEffect(() => {
        const onKey = event => {
          if (!open || event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return
          const target = event.target
          if (target?.isContentEditable || target?.getAttribute?.('role') === 'textbox' || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || '')) return
          if (event.key === '1') { setTab('ds'); event.preventDefault() }
          if (event.key === '2') { setTab('ark'); event.preventDefault() }
          if (event.key === 'Escape') setOpen(false)
        }
        const onResize = () => setPosition(old => clampPosition(old))
        window.addEventListener('keydown', onKey)
        window.addEventListener('resize', onResize)
        return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize) }
      }, [open, setTab])

      useEffect(() => {
        if (open) {
          wasOpen.current = true
          const frame = requestAnimationFrame(() => (tab === 'ds' ? dsTabRef : arkTabRef).current?.focus())
          return () => cancelAnimationFrame(frame)
        }
        if (wasOpen.current) {
          wasOpen.current = false
          entryRef.current?.focus()
        }
      }, [open, tab])

      const onTabKeys = event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        event.stopPropagation()
        const next = event.key === 'Home' ? 'ds' : event.key === 'End' ? 'ark' : tab === 'ds' ? 'ark' : 'ds'
        setTab(next)
      }

      const onPointerDown = event => {
        if (event.button !== 0) return
        drag.current = { x: event.clientX, y: event.clientY, right: position.right, bottom: position.bottom, moved: false }
        event.currentTarget.setPointerCapture?.(event.pointerId)
      }
      const onPointerMove = event => {
        const start = drag.current
        if (!start) return
        const dx = event.clientX - start.x
        const dy = event.clientY - start.y
        if (Math.abs(dx) + Math.abs(dy) > 4) start.moved = true
        if (start.moved) setPosition(clampPosition({ right: start.right - dx, bottom: start.bottom - dy }))
      }
      const onPointerUp = event => {
        const start = drag.current
        if (!start) return
        event.currentTarget.releasePointerCapture?.(event.pointerId)
        drag.current = null
        suppressClick.current = start.moved
        if (start.moved) {
          setPosition(current => {
            try { localStorage.setItem('unified-usage-position', JSON.stringify(current)) } catch {}
            return current
          })
        }
      }
      const onEntryClick = () => {
        if (suppressClick.current) { suppressClick.current = false; return }
        setOpen(value => !value)
      }

      const spend = ark?.spend || null
      const windows = Array.isArray(ark?.windows) ? ark.windows : []
      const badge = tab === 'ds'
        ? (Number.isFinite(Number(ds?.totalBalance)) ? money(ds.totalBalance, ds.currency).replace(/\.00$/, '') : 'DS')
        : (windows[0] ? percent(windows[0].percent) : '火山')
      const activeTitle = tab === 'ds' ? t('ds') : t('ark')
      const updatedAt = tab === 'ds' ? ds?.updatedAt : ark?.fetchedAt
      const tabButton = (id, label) => h('button', {
        key: id, ref: id === 'ds' ? dsTabRef : arkTabRef, id: `unified-usage-tab-${id}`,
        type: 'button', role: 'tab', 'aria-selected': tab === id, 'aria-controls': 'unified-usage-panel',
        tabIndex: tab === id ? 0 : -1, onClick: () => setTab(id),
        style: { border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 8, padding: '5px 10px', cursor: 'pointer', fontSize: 12,
          color: tab === id ? 'var(--dsw-alias-bg-base)' : 'var(--dsw-alias-label-primary)',
          background: tab === id ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-bg-layer-2)' },
      }, label)

      const entryLeft = window.innerWidth - position.right - 72
      const entryTop = window.innerHeight - position.bottom - 62
      const panelWidth = Math.min(310, Math.max(120, window.innerWidth - 16))
      const panelLeft = Math.max(8, Math.min(entryLeft + 72 - panelWidth, window.innerWidth - panelWidth - 8))
      const spaceAbove = Math.max(0, entryTop - 16)
      const spaceBelow = Math.max(0, window.innerHeight - entryTop - 62 - 16)
      const openDown = spaceBelow > spaceAbove
      const panelMaxHeight = Math.max(120, Math.min(570, (openDown ? spaceBelow : spaceAbove) - 8))
      const panelPlacement = openDown
        ? { top: entryTop + 70 }
        : { bottom: window.innerHeight - entryTop + 8 }

      let content
      if (tab === 'ds') {
        content = h(React.Fragment, null,
          h('div', { style: { display: 'grid', gap: 4, marginBottom: 12 } },
            h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, t('dsBalance')),
            h('div', { style: { fontSize: 25, fontWeight: 700, fontVariantNumeric: 'tabular-nums' } }, money(ds?.totalBalance, ds?.currency))),
          errors.ds ? h('div', { role: 'alert', style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: 11, marginBottom: 10 } }, `${ds ? t('showingCached') : t('dsUnavailable')} ${errors.ds}`) : null,
          h('div', { style: { display: 'grid', gap: 8 } },
            h(Row, { label: t('recharge'), value: money(ds?.rechargeBalance, ds?.currency) }),
            h(Row, { label: t('bonus'), value: money(ds?.bonusBalance, ds?.currency) })),
          h('div', { style: { height: 1, background: 'var(--dsw-alias-border-l1)', margin: '12px 0' } }),
          h('div', { style: { fontSize: 12, fontWeight: 650, marginBottom: 8 } }, t('localLedger')),
          h('div', { style: { display: 'grid', gap: 8 } },
            h(Row, { label: t('today'), value: money(ds?.todayUsage ?? spend?.today, ds?.todayUsageCurrency || spend?.currency) }),
            h(Row, { label: t('week'), value: money(spend?.week, spend?.currency) }),
            h(Row, { label: t('month'), value: money(spend?.month, spend?.currency) }),
            h(Row, { label: t('total'), value: money(spend?.total, spend?.currency), strong: true }),
            h(Row, { label: t('rounds'), value: `${integer(spend?.rounds)} 轮` })),
          h('div', { style: { marginTop: 10, fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } }, t('estimate')))
      } else {
        const planName = [ark?.plan?.product, ark?.plan?.tier || ark?.plan?.edition].filter(Boolean).join(' · ')
        content = h(React.Fragment, null,
          h('div', { style: { display: 'grid', gap: 4, marginBottom: 12 } },
            h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, '火山方舟'),
            h('div', { style: { fontSize: 18, fontWeight: 700 } }, planName || t('noData'))),
          errors.ark ? h('div', { role: 'alert', style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: 11, marginBottom: 10 } }, `${windows.length ? t('showingCached') : t('arkUnavailable')} ${errors.ark}`) : null,
          windows.length
            ? h('div', { style: { display: 'grid', gap: 12 } }, windows.map((item, index) => h(Progress, { key: `${item.key}-${index}`, item })))
            : h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, t('noData')),
          h('div', { style: { marginTop: 12, fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } }, t('quotaNote')))
      }

      return h('div', {
        'data-unified-usage': 'true',
        style: { position: 'fixed', right: position.right, bottom: position.bottom, width: 72, height: 62, zIndex: 40,
          pointerEvents: 'auto', color: 'var(--dsw-alias-label-primary)', fontFamily: 'inherit' },
      },
        open ? h('section', { id: 'unified-usage-panel', role: 'tabpanel', 'aria-labelledby': `unified-usage-tab-${tab}`,
          style: { position: 'fixed', left: panelLeft, width: panelWidth, maxHeight: panelMaxHeight, ...panelPlacement, overflowY: 'auto', boxSizing: 'border-box', padding: 14,
          borderRadius: 14, border: '1px solid var(--dsw-alias-border-l1)', background: 'var(--dsw-alias-bg-overlay)', boxShadow: '0 12px 32px var(--dsw-alias-border-l2)' } },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 14 } },
            h('div', { role: 'tablist', 'aria-label': 'Usage source', onKeyDown: onTabKeys, style: { display: 'flex', gap: 6 } }, tabButton('ds', t('ds')), tabButton('ark', t('ark'))),
            h('button', { type: 'button', onClick: () => load(true), disabled: busy, style: { border: 0, background: 'transparent', color: 'var(--dsw-alias-label-secondary)', cursor: busy ? 'wait' : 'pointer', fontSize: 11, padding: 4 } }, busy ? t('refreshing') : t('refresh'))),
          content,
          h('div', { style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, marginTop: 12, paddingTop: 9, borderTop: '1px solid var(--dsw-alias-border-l1)', fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
            h('span', null, t('shortcut')),
            updatedAt ? h('span', { title: `${t('updated')} ${new Date(updatedAt).toLocaleString()}` }, `${t('dataTime')} ${new Date(updatedAt).toLocaleTimeString()}`) : null)) : null,
        h('button', {
          ref: entryRef,
          type: 'button', 'aria-label': open ? t('close') : t('open'), 'aria-expanded': open, title: t('drag'),
          onClick: onEntryClick, onPointerDown, onPointerMove, onPointerUp, onPointerCancel: () => { drag.current = null },
          style: { width: 72, height: 62, borderRadius: 18, border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)',
            display: 'grid', placeItems: 'center', alignContent: 'center', gap: 3, cursor: 'grab', touchAction: 'none', boxShadow: '0 8px 20px var(--dsw-alias-border-l2)' },
        },
          h('span', { style: { fontSize: 12, fontWeight: 750 } }, activeTitle),
          h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', fontVariantNumeric: 'tabular-nums' } }, badge)))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const disposers = [
          ctx.locale.register('unified-usage', 'en', EN),
          ctx.locale.register('unified-usage', 'zh-CN', ZH),
          ctx.locale.register('unified-usage', 'zh', ZH),
        ]
        ctx.effect(() => () => { for (const dispose of disposers.reverse()) dispose() })
        const translate = ctx.locale.bind('unified-usage')
        function LocalizedWidget() {
          React.useSyncExternalStore(fn => ctx.locale.subscribe(fn), () => ctx.locale.getSnapshot())
          return h(Widget, { t: translate })
        }
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'unified-usage', order: 60,
        }, LocalizedWidget))
      },
    }
  },
})
