import { prepareImage } from './prepare-image.js'
import { extractSvg, svgDataUrl, svgFilename, downloadText, copyText } from './svg.js'
import { loadHistory, saveItem, deleteHistoryItem, clearHistory } from './history.js'
import { LiveSvg, replayPrefixes } from './replay.js'

const SETTINGS_KEY = 'unlimited-svg-image-to-svg-settings-v1'
const DEFAULT_MODEL = 'unlimited-svg-q5_k_m'
const DEFAULT_SETTINGS = {
  model: DEFAULT_MODEL,
  temperature: 0,
  top_p: 0.95,
  top_k: 64,
  max_tokens: 16384,
}

function uid() {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  return 'id-' + Math.random().toString(16).slice(2) + Date.now().toString(16)
}

function num(value, fallback) {
  if (value === '' || value === null || value === undefined) return fallback
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_SETTINGS }
    return { ...DEFAULT_SETTINGS, ...parsed }
  } catch (_e) {
    return { ...DEFAULT_SETTINGS }
  }
}

function formatBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

function formatTime(ts) {
  if (!ts) return ''
  try {
    return new Date(ts).toLocaleString()
  } catch (_e) {
    return ''
  }
}

export function createAddon(sdk) {
  const h = sdk.React.createElement
  const { useState, useEffect, useRef, useMemo } = sdk.React
  const Fragment = sdk.React.Fragment
  const notify = sdk.notify || { info() {}, success() {}, warning() {}, error() {} }

  function AttemptCard({ attempt, onView, onCopy, onDownload, onReplay }) {
    const meta = [
      `T${attempt.seq}`,
      `${(attempt.elapsedMs / 1000).toFixed(1)}s`,
      `temp=${attempt.params.temperature}`,
      `top_p=${attempt.params.top_p}`,
      `top_k=${attempt.params.top_k}`,
      `max=${attempt.params.max_tokens}`,
    ]
    if (attempt.usage && attempt.usage.completion_tokens) {
      meta.push(`${attempt.usage.completion_tokens} tok`)
    }
    if (attempt.at) meta.push(formatTime(attempt.at))
    return (
      <div className="svgwb-attempt">
        <div className="svgwb-attempt-head">
          <span className="svgwb-seq">T{attempt.seq}</span>
          <span className="svgwb-meta">{meta.join(' · ')}</span>
          <span className="svgwb-attempt-actions">
            {attempt.svg && <button type="button" onClick={() => onReplay(attempt)}>回放</button>}
            {attempt.svg && <button type="button" onClick={() => onCopy(attempt.svg)}>复制</button>}
            {attempt.svg && <button type="button" onClick={() => onDownload(attempt)}>下载</button>}
            {attempt.svg && <button type="button" onClick={() => onView(attempt)}>放大</button>}
          </span>
        </div>
        {attempt.svg ? (
          <button type="button" className="svgwb-preview" onClick={() => onView(attempt)} title="点击放大">
            <img src={svgDataUrl(attempt.svg)} alt={`T${attempt.seq}`} />
          </button>
        ) : (
          <pre className="svgwb-raw">{attempt.content || '(空响应)'}</pre>
        )}
      </div>
    )
  }

  // Live streaming card. The growing SVG is rendered straight into a DOM host
  // by LiveSvg (O(new bytes) per chunk), so frequent React re-renders are not
  // needed to keep the drawing smooth.
  function LiveCard({ item, registerRenderer }) {
    const hostRef = useRef(null)
    const textRef = useRef(null)
    useEffect(() => {
      const host = hostRef.current
      if (!host) return undefined
      const live = new LiveSvg(host)
      const api = {
        feed(text) {
          live.feed(text)
          if (textRef.current) textRef.current.textContent = text.slice(0, 20000)
        },
      }
      registerRenderer(item.id, api)
      return () => registerRenderer(item.id, null)
    }, [item.id, registerRenderer])

    return (
      <div className="svgwb-attempt svgwb-live">
        <div className="svgwb-attempt-head">
          <span className="svgwb-seq">T{(item.attempts.length || 0) + 1}</span>
          <span className="svgwb-live-chip">streaming…</span>
          <span className="svgwb-meta">{item.live.elapsedMs ? `${(item.live.elapsedMs / 1000).toFixed(1)}s` : ''}</span>
        </div>
        <div className="svgwb-live-host" ref={hostRef} />
        <div className="svgwb-live-caption">生成中，SVG 正在逐段绘制…</div>
        <pre className="svgwb-raw svgwb-live-source" ref={textRef} />
      </div>
    )
  }

  function ItemCard({
    item, busy, onGenerate, onClear, onRemove, onView, onCopy, onDownload, onReplay, registerRenderer,
  }) {
    const preparing = item.status === 'preparing'
    const generating = item.status === 'generating'
    return (
      <article className="svgwb-card">
        <div className="svgwb-card-top">
          <img className="svgwb-thumb" src={item.previewUrl} alt={item.name} />
          <div className="svgwb-card-info">
            <div className="svgwb-name" title={item.name}>{item.name}</div>
            <div className="svgwb-meta">
              {formatBytes(item.size)}
              {item.prepared
                ? ` · 输入 ${item.prepared.width}×${item.prepared.height}（原图 ${item.prepared.sourceWidth}×${item.prepared.sourceHeight}）`
                : preparing ? ' · 预处理中…' : ''}
            </div>
            {item.error && <div className="svgwb-inline-error">{item.error}</div>}
            <div className="svgwb-card-actions">
              <button
                type="button"
                className="svgwb-primary"
                onClick={() => onGenerate(item)}
                disabled={busy || !item.prepared}
              >
                {generating ? '生成中…' : item.attempts.length ? '再生成一次' : '生成 SVG'}
              </button>
              <button type="button" onClick={() => onClear(item.id)} disabled={busy || !item.attempts.length}>清空结果</button>
              <button type="button" onClick={() => onRemove(item.id)} disabled={busy || generating}>移除</button>
            </div>
          </div>
        </div>
        {(item.attempts.length > 0 || item.live) && (
          <div className="svgwb-attempts">
            {item.live && <LiveCard item={item} registerRenderer={registerRenderer} />}
            {item.attempts.map((attempt) => (
              <AttemptCard
                key={attempt.id}
                attempt={attempt}
                onView={(a) => onView(item, a)}
                onCopy={onCopy}
                onDownload={(a) => onDownload(item, a)}
                onReplay={(a) => onReplay(item, a)}
              />
            ))}
          </div>
        )}
      </article>
    )
  }

  // Replay modal: reproduce the SVG drawing process from the saved SVG text.
  function ReplayModal({ itemName, attempt, onClose }) {
    const frames = useMemo(() => replayPrefixes(attempt.svg || attempt.content || '', 120), [attempt])
    const hostRef = useRef(null)
    const liveRef = useRef(null)
    const lastFedRef = useRef(-1)
    const [playing, setPlaying] = useState(true)
    const [index, setIndex] = useState(0)
    const [showSource, setShowSource] = useState(false)

    useEffect(() => {
      const host = hostRef.current
      if (!host) return undefined
      liveRef.current = new LiveSvg(host)
      lastFedRef.current = -1
      return () => { liveRef.current = null }
    }, [])

    // Sequential play feeds only the next prefix; seeking backwards rebuilds.
    useEffect(() => {
      if (!frames.length || !liveRef.current) return
      const live = liveRef.current
      if (index === lastFedRef.current + 1) {
        live.feed(frames[index])
      } else {
        live.reset()
        for (let i = 0; i <= index; i++) live.feed(frames[i])
      }
      lastFedRef.current = index
    }, [frames, index])

    useEffect(() => {
      if (!playing || frames.length < 2) return undefined
      if (index >= frames.length - 1) {
        setPlaying(false)
        return undefined
      }
      const timer = setTimeout(() => setIndex((i) => i + 1), 110)
      return () => clearTimeout(timer)
    }, [playing, index, frames.length])

    const current = frames[Math.min(index, Math.max(0, frames.length - 1))] || ''

    return (
      <div className="svgwb-modal" role="dialog" aria-modal="true" onClick={onClose}>
        <div className="svgwb-modal-box" onClick={(e) => e.stopPropagation()}>
          <div className="svgwb-modal-head">
            <span className="svgwb-name">{itemName} · T{attempt.seq} · 生成回放</span>
            <span className="svgwb-attempt-actions">
              <button type="button" onClick={() => { setIndex(0); setPlaying(true) }}>重播</button>
              <button type="button" onClick={() => setPlaying((p) => !p)} disabled={frames.length < 2}>
                {playing ? '暂停' : '播放'}
              </button>
              <button type="button" onClick={() => setShowSource((s) => !s)}>
                {showSource ? '隐藏源码' : '显示源码'}
              </button>
              <button type="button" onClick={() => copySvg(attempt.svg)}>复制</button>
              <button type="button" onClick={onClose}>关闭</button>
            </span>
          </div>
          <div className="svgwb-replay-body">
            <div className="svgwb-replay-stage">
              <div className="svgwb-live-host" ref={hostRef} />
            </div>
            {showSource && <pre className="svgwb-replay-source">{current}</pre>}
          </div>
          <div className="svgwb-replay-bar">
            <input
              type="range"
              min="0"
              max={Math.max(0, frames.length - 1)}
              value={index}
              onChange={(e) => { setPlaying(false); setIndex(Number(e.target.value)) }}
            />
            <span className="svgwb-meta">
              {frames.length ? `帧 ${index + 1} / ${frames.length}` : '无回放'}
            </span>
          </div>
        </div>
      </div>
    )
  }

  function App() {
    const [settings, setSettings] = useState(loadSettings)
    const [models, setModels] = useState([])
    const [loadingModels, setLoadingModels] = useState(false)
    const [items, setItems] = useState([])
    const [historyLoaded, setHistoryLoaded] = useState(false)
    const [busy, setBusy] = useState(false)
    const [viewing, setViewing] = useState(null)
    const [replaying, setReplaying] = useState(null)
    const [globalError, setGlobalError] = useState('')

    const abortRef = useRef(null)
    const itemsRef = useRef(items)
    const previewsRef = useRef(new Set())
    const queueRef = useRef([])
    const pumpingRef = useRef(false)
    const mountedRef = useRef(true)
    const fileInputRef = useRef(null)
    const liveRenderersRef = useRef(new Map())
    const historySaveTimerRef = useRef(null)

    const registerRenderer = useRef((id, api) => {
      if (api) liveRenderersRef.current.set(id, api)
      else liveRenderersRef.current.delete(id)
    }).current

    useEffect(() => {
      itemsRef.current = items
    }, [items])

    // Debounced persistence: skip transient "generating" / "preparing" states
    // and only store ready items (with their finished attempts).
    useEffect(() => {
      if (!historyLoaded) return undefined
      if (historySaveTimerRef.current) clearTimeout(historySaveTimerRef.current)
      historySaveTimerRef.current = setTimeout(() => {
        for (const item of itemsRef.current) {
          if (item.status !== 'generating' && item.status !== 'preparing') {
            saveItem(item).catch(() => {})
          }
        }
      }, 300)
      return () => {
        if (historySaveTimerRef.current) clearTimeout(historySaveTimerRef.current)
      }
    }, [items, historyLoaded])

    useEffect(() => {
      mountedRef.current = true
      let cancelled = false
      loadHistory().then((rows) => {
        if (cancelled || !mountedRef.current) return
        const restored = rows
          .filter((row) => row && row.id)
          .map((row) => {
            const previewUrl = row.file ? URL.createObjectURL(row.file) : ''
            if (previewUrl) previewsRef.current.add(previewUrl)
            return {
              ...row,
              previewUrl,
              status: row.prepared ? 'ready' : 'error',
              error: row.prepared ? '' : '历史记录缺少预处理数据，请移除后重新添加',
              live: null,
              attempts: Array.isArray(row.attempts) ? row.attempts : [],
            }
          })
        setItems(restored)
        setHistoryLoaded(true)
      })
      return () => {
        cancelled = true
        mountedRef.current = false
        if (abortRef.current) abortRef.current.abort()
        for (const url of previewsRef.current) URL.revokeObjectURL(url)
        previewsRef.current.clear()
      }
    }, [])

    useEffect(() => {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
      } catch (_e) {
        // Private mode or a full quota: settings simply are not persisted.
      }
    }, [settings])

    useEffect(() => {
      loadModels()
    }, [])

    function updateSetting(key, value) {
      setSettings((prev) => ({ ...prev, [key]: value }))
    }

    async function loadModels() {
      setLoadingModels(true)
      setGlobalError('')
      try {
        const res = await sdk.core.fetch('/v1/models')
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = await res.json()
        const rows = Array.isArray(data && data.data) ? data.data : []
        const ids = rows
          .map((row) => row && row.id)
          .filter((id) => typeof id === 'string' && id.startsWith('unlimited-svg'))
          .sort()
        setModels(ids)
        if (ids.length) {
          setSettings((prev) => (ids.includes(prev.model) ? prev : { ...prev, model: ids[0] }))
        }
      } catch (e) {
        setGlobalError('读取模型列表失败：' + (e && e.message ? e.message : String(e)))
      } finally {
        setLoadingModels(false)
      }
    }

    async function prepareItem(id, file) {
      try {
        const prepared = await prepareImage(file)
        if (!mountedRef.current) return
        setItems((prev) => prev.map((it) => (
          it.id === id ? { ...it, prepared, status: 'ready', error: '' } : it
        )))
      } catch (e) {
        if (!mountedRef.current) return
        setItems((prev) => prev.map((it) => (
          it.id === id ? { ...it, status: 'error', error: '预处理失败：' + (e && e.message ? e.message : String(e)) } : it
        )))
      }
    }

    async function pumpPrepare() {
      if (pumpingRef.current) return
      pumpingRef.current = true
      try {
        while (queueRef.current.length) {
          const job = queueRef.current.shift()
          await prepareItem(job.id, job.file)
        }
      } finally {
        pumpingRef.current = false
      }
    }

    function addFiles(fileList) {
      const files = Array.from(fileList || []).filter((f) => f && String(f.type || '').startsWith('image/'))
      if (!files.length) {
        notify.warning('请选择图片文件')
        return
      }
      const pairs = files.map((file) => {
        const previewUrl = URL.createObjectURL(file)
        previewsRef.current.add(previewUrl)
        return {
          file,
          item: {
            id: uid(),
            name: file.name || 'image',
            size: file.size,
            createdAt: Date.now(),
            previewUrl,
            prepared: null,
            status: 'preparing',
            error: '',
            attempts: [],
            live: null,
          },
        }
      })
      setItems((prev) => [...pairs.map((p) => p.item), ...prev])
      for (const pair of pairs) queueRef.current.push({ id: pair.item.id, file: pair.file })
      pumpPrepare()
    }

    function removeItem(id) {
      const target = itemsRef.current.find((it) => it.id === id)
      if (target && previewsRef.current.has(target.previewUrl)) {
        URL.revokeObjectURL(target.previewUrl)
        previewsRef.current.delete(target.previewUrl)
      }
      deleteHistoryItem(id).catch(() => {})
      setItems((prev) => prev.filter((it) => it.id !== id))
    }

    function clearAttempts(id) {
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, attempts: [], error: '', live: null } : it)))
    }

    async function generateOne(item, controller) {
      if (!item.prepared) throw new Error('图片尚未完成预处理')
      const params = {
        temperature: num(settings.temperature, 0),
        top_p: num(settings.top_p, 0.95),
        top_k: Math.max(0, Math.round(num(settings.top_k, 64))),
        max_tokens: Math.max(1, Math.round(num(settings.max_tokens, 16384))),
      }
      const chosenModel = settings.model || DEFAULT_MODEL
      const started = performance.now()
      let text = ''
      let usage = null
      let lastUi = 0

      const setLive = (patch) => {
        if (!mountedRef.current) return
        const now = performance.now()
        if (patch.force || now - lastUi >= 120) {
          lastUi = now
          setItems((prev) => prev.map((it) => (
            it.id === item.id ? { ...it, live: { ...(it.live || {}), ...patch } } : it
          )))
        }
      }

      setItems((prev) => prev.map((it) => (
        it.id === item.id
          ? { ...it, status: 'generating', error: '', live: { elapsedMs: 0, text: '' } }
          : it
      )))
      const elapsedTimer = setInterval(() => {
        setLive({ elapsedMs: Math.round(performance.now() - started) })
      }, 200)

      try {
        const res = await sdk.core.fetch('/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: chosenModel,
            messages: [{
              role: 'user',
              content: [
                { type: 'image_url', image_url: { url: item.prepared.dataUrl } },
                { type: 'text', text: ' SVG:' },
              ],
            }],
            temperature: params.temperature,
            top_p: params.top_p,
            top_k: params.top_k,
            max_tokens: params.max_tokens,
            stream: true,
            stream_options: { include_usage: true },
          }),
          signal: controller.signal,
        })
        if (!res.ok) {
          const detail = await res.text().catch(() => '')
          throw new Error(`HTTP ${res.status}${detail ? ': ' + detail.slice(0, 600) : ''}`)
        }

        const reader = res.body && typeof res.body.getReader === 'function' ? res.body.getReader() : null
        if (!reader) throw new Error('浏览器不支持流式响应')
        const decoder = new TextDecoder()
        let buffer = ''
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let cut
          while ((cut = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, cut)
            buffer = buffer.slice(cut + 2)
            let data = ''
            for (const line of block.split('\n')) {
              if (line.startsWith('data:')) data += line.slice(5).trim()
            }
            if (!data || data === '[DONE]') continue
            let chunk
            try {
              chunk = JSON.parse(data)
            } catch (_e) {
              continue
            }
            if (chunk && chunk.usage) usage = chunk.usage
            const delta = chunk && chunk.choices && chunk.choices[0] && chunk.choices[0].delta
            let piece = ''
            if (delta) {
              if (typeof delta.content === 'string') piece = delta.content
              else if (Array.isArray(delta.content)) {
                piece = delta.content.map((p) => (typeof p === 'string' ? p : (p && p.text) || '')).join('')
              }
            }
            if (!piece) continue
            text += piece
            const renderer = liveRenderersRef.current.get(item.id)
            if (renderer) renderer.feed(text)
            setLive({ text, elapsedMs: Math.round(performance.now() - started) })
          }
        }
        // Flush any trailing buffer without its final blank line.
        if (buffer.trim()) {
          for (const line of buffer.split('\n')) {
            if (!line.startsWith('data:')) continue
            const data = line.slice(5).trim()
            if (!data || data === '[DONE]') continue
            try {
              const chunk = JSON.parse(data)
              if (chunk && chunk.usage) usage = chunk.usage
              const delta = chunk && chunk.choices && chunk.choices[0] && chunk.choices[0].delta
              if (delta && typeof delta.content === 'string') text += delta.content
            } catch (_e) {
              // ignore
            }
          }
        }
        if (text) {
          const renderer = liveRenderersRef.current.get(item.id)
          if (renderer) renderer.feed(text)
        }
        const svg = extractSvg(text)
        const elapsedMs = Math.round(performance.now() - started)
        if (!mountedRef.current) return
        setItems((prev) => prev.map((it) => {
          if (it.id !== item.id) return it
          const seq = it.attempts.length + 1
          const attempt = {
            id: uid(),
            seq,
            at: Date.now(),
            elapsedMs,
            content: text,
            svg,
            model: chosenModel,
            params,
            usage,
          }
          return {
            ...it,
            status: 'ready',
            live: null,
            error: svg ? '' : '响应中没有找到 <svg>...</svg>，原始文本见下方。',
            attempts: [attempt, ...it.attempts],
          }
        }))
      } catch (e) {
        if (!mountedRef.current) return
        if (e && e.name === 'AbortError') {
          setItems((prev) => prev.map((it) => (
            it.id === item.id ? { ...it, status: 'ready', live: null, error: '已取消本次生成' } : it
          )))
        } else {
          setItems((prev) => prev.map((it) => (
            it.id === item.id ? { ...it, status: 'error', live: null, error: e && e.message ? e.message : String(e) } : it
          )))
        }
        throw e
      } finally {
        clearInterval(elapsedTimer)
      }
    }

    async function generateSingle(item) {
      if (busy || !item.prepared) return
      const controller = new AbortController()
      abortRef.current = controller
      setBusy(true)
      setGlobalError('')
      try {
        await generateOne(item, controller)
      } catch (e) {
        if (e && e.name !== 'AbortError') notify.error(e.message || String(e))
      } finally {
        setBusy(false)
        abortRef.current = null
      }
    }

    async function generateBatch() {
      if (busy) return
      const ready = itemsRef.current.filter((it) => it.prepared)
      if (!ready.length) {
        notify.warning('先添加至少一张已经预处理完成的图片')
        return
      }
      const controller = new AbortController()
      abortRef.current = controller
      setBusy(true)
      setGlobalError('')
      try {
        for (const item of ready) {
          if (controller.signal.aborted) break
          try {
            await generateOne(item, controller)
          } catch (e) {
            if (e && e.name === 'AbortError') break
          }
        }
      } finally {
        setBusy(false)
        abortRef.current = null
      }
    }

    function cancel() {
      if (abortRef.current) abortRef.current.abort()
    }

    async function copySvg(svg) {
      try {
        await copyText(svg)
        notify.success('已复制 SVG')
      } catch (e) {
        notify.error('复制失败：' + (e && e.message ? e.message : String(e)))
      }
    }

    function downloadSvg(item, attempt) {
      downloadText(svgFilename(item.name, attempt.seq), attempt.svg)
    }

    function viewAttempt(item, attempt) {
      setViewing({ itemName: item.name, attempt })
    }

    function replayAttempt(item, attempt) {
      setReplaying({ itemName: item.name, attempt })
    }

    function clearAll() {
      for (const url of previewsRef.current) URL.revokeObjectURL(url)
      previewsRef.current.clear()
      queueRef.current = []
      clearHistory().catch(() => {})
      setItems([])
    }

    const readyCount = items.filter((it) => it.prepared).length
    const attemptCount = items.reduce((sum, it) => sum + (it.attempts ? it.attempts.length : 0), 0)
    const modelOptions = models.slice()
    if (settings.model && !modelOptions.includes(settings.model)) modelOptions.unshift(settings.model)

    return (
      <div
        className="svgwb"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          if (!busy) addFiles(e.dataTransfer && e.dataTransfer.files)
        }}
      >
        <input
          ref={fileInputRef}
          className="svgwb-file-input"
          type="file"
          accept="image/*"
          multiple
          disabled={busy}
          onChange={(e) => {
            addFiles(e.target.files)
            e.target.value = ''
          }}
        />
        <header className="svgwb-head">
          <div>
            <h1>图片转 SVG</h1>
            <p>上传图片，按 2048×2048 灰底输入调用 Unlimited-SVG，流式预览 SVG 生成过程并支持回放。同一张图可以反复生成，也可以一次批量跑多张；结果自动保存在浏览器本地，刷新页面不丢。</p>
          </div>
          <div className="svgwb-head-actions">
            <label>
              <span>模型</span>
              <select
                value={settings.model}
                onChange={(e) => updateSetting('model', e.target.value)}
                disabled={busy}
              >
                {modelOptions.length === 0 && <option value={DEFAULT_MODEL}>{DEFAULT_MODEL}</option>}
                {modelOptions.map((id) => <option key={id} value={id}>{id}</option>)}
              </select>
            </label>
            <button type="button" onClick={loadModels} disabled={loadingModels || busy}>
              {loadingModels ? '读取中…' : '刷新模型'}
            </button>
          </div>
        </header>

        {globalError && <div className="svgwb-error">{globalError}</div>}

        <section className="svgwb-settings">
          <label>
            <span>temperature</span>
            <input
              type="number"
              step="0.05"
              min="0"
              max="2"
              value={settings.temperature}
              onChange={(e) => updateSetting('temperature', e.target.value === '' ? '' : Number(e.target.value))}
              disabled={busy}
            />
          </label>
          <label>
            <span>top_p</span>
            <input
              type="number"
              step="0.01"
              min="0"
              max="1"
              value={settings.top_p}
              onChange={(e) => updateSetting('top_p', e.target.value === '' ? '' : Number(e.target.value))}
              disabled={busy}
            />
          </label>
          <label>
            <span>top_k</span>
            <input
              type="number"
              step="1"
              min="0"
              value={settings.top_k}
              onChange={(e) => updateSetting('top_k', e.target.value === '' ? '' : Number(e.target.value))}
              disabled={busy}
            />
          </label>
          <label>
            <span>max_tokens</span>
            <input
              type="number"
              step="256"
              min="1"
              value={settings.max_tokens}
              onChange={(e) => updateSetting('max_tokens', e.target.value === '' ? '' : Number(e.target.value))}
              disabled={busy}
            />
          </label>
          <div className="svgwb-hint">
            官方 recipe 是 temperature=0 的贪心解码；调高温度会得到不同试验结果。top_p / top_k 在 temperature=0 时基本不起作用。
          </div>
        </section>

        <section className="svgwb-toolbar">
          <button
            type="button"
            className="svgwb-upload"
            onClick={() => fileInputRef.current && fileInputRef.current.click()}
            disabled={busy}
          >
            添加图片
          </button>
          <button type="button" className="svgwb-primary" onClick={generateBatch} disabled={busy || !readyCount}>
            批量生成（{readyCount}）
          </button>
          {busy && <button type="button" onClick={cancel}>取消</button>}
          <button type="button" onClick={clearAll} disabled={busy || !items.length}>清空全部</button>
          <span className="svgwb-toolbar-note">
            也可以把图片直接拖进页面。结果按 T1、T2… 递增保存在本地（{items.length} 张图 · {attemptCount} 个结果），可随时回放。
          </span>
        </section>

        {items.length === 0 ? (
          <button
            type="button"
            className="svgwb-empty svgwb-empty-clickable"
            onClick={() => fileInputRef.current && fileInputRef.current.click()}
            disabled={busy}
          >
            <div>还没有图片</div>
            <p>点这里选择图片，或把 PNG / JPEG / WebP 拖进来。图片会在浏览器里按官方 recipe 预处理为 2048×2048 灰底输入，原图不会被上传到别处。</p>
          </button>
        ) : (
          <div className="svgwb-grid">
            {items.map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                busy={busy}
                onGenerate={generateSingle}
                onClear={clearAttempts}
                onRemove={removeItem}
                onView={viewAttempt}
                onCopy={copySvg}
                onDownload={downloadSvg}
                onReplay={replayAttempt}
                registerRenderer={registerRenderer}
              />
            ))}
          </div>
        )}

        {viewing && (
          <div className="svgwb-modal" role="dialog" aria-modal="true" onClick={() => setViewing(null)}>
            <div className="svgwb-modal-box" onClick={(e) => e.stopPropagation()}>
              <div className="svgwb-modal-head">
                <span className="svgwb-name">{viewing.itemName} · T{viewing.attempt.seq}</span>
                <span className="svgwb-attempt-actions">
                  {viewing.attempt.svg && <button type="button" onClick={() => { setViewing(null); setReplaying({ itemName: viewing.itemName, attempt: viewing.attempt }) }}>回放</button>}
                  <button type="button" onClick={() => copySvg(viewing.attempt.svg)}>复制</button>
                  <button type="button" onClick={() => downloadText(svgFilename(viewing.itemName, viewing.attempt.seq), viewing.attempt.svg)}>下载</button>
                  <button type="button" onClick={() => setViewing(null)}>关闭</button>
                </span>
              </div>
              <div className="svgwb-modal-body">
                <img src={svgDataUrl(viewing.attempt.svg)} alt={`T${viewing.attempt.seq}`} />
              </div>
            </div>
          </div>
        )}

        {replaying && (
          <ReplayModal
            itemName={replaying.itemName}
            attempt={replaying.attempt}
            onClose={() => setReplaying(null)}
          />
        )}
      </div>
    )
  }

  function Component({ page }) {
    if (page !== 'convert') return null
    return <App />
  }

  return { Component, components: {}, chatActions: [], dispose() {} }
}
