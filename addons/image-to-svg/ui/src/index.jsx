import { prepareImage } from './prepare-image.js'
import { extractSvg, svgDataUrl, svgFilename, downloadText, downloadBlob, originalFilename, copyText } from './svg.js'
import { loadHistory, saveRecord, deleteHistoryItem, clearHistory } from './history.js'
import { LiveSvg, replayPrefixes } from './replay.js'

const SETTINGS_KEY = 'unlimited-svg-image-to-svg-settings-v2'
const DEFAULT_MODEL = 'unlimited-svg-q5_k_m'
const DEFAULT_SETTINGS = {
  model: DEFAULT_MODEL,
  temperature: 0.5,
  top_p: 0.95,
  top_k: 64,
  max_tokens: 16384,
}

// Short, hoverable hints shown next to each sampling parameter.
const PARAM_TIPS = {
  temperature: '采样温度。官方 recipe 用 0（贪心解码，最稳定），调高会得到不同的试验结果；top_p / top_k 在 temperature=0 时基本不起作用。',
  top_p: '核采样阈值（0–1）。temperature=0 时不起作用。',
  top_k: '每步保留的候选 token 数。temperature=0 时不起作用。',
  max_tokens: '单次最多生成的 token 数。复杂 SVG 可能需要 3000 以上，太小会截断。',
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

function inputMeta(prepared) {
  if (!prepared) return ''
  return `输入 ${prepared.width}×${prepared.height}（原图 ${prepared.sourceWidth}×${prepared.sourceHeight}）`
}

export function createAddon(sdk) {
  const h = sdk.React.createElement
  const { useState, useEffect, useRef, useMemo } = sdk.React
  const Fragment = sdk.React.Fragment
  const notify = sdk.notify || { info() {}, success() {}, warning() {}, error() {} }

  function InfoTip({ text }) {
    return (
      <span className="svgwb-info" tabIndex={0} aria-label={text}>
        <span className="svgwb-info-icon" aria-hidden="true">i</span>
        <span className="svgwb-info-bubble" role="tooltip">{text}</span>
      </span>
    )
  }

  function ParamField({ name, label, step, min, max, value, onChange, disabled }) {
    return (
      <label>
        <span className="svgwb-param-label">{label}<InfoTip text={PARAM_TIPS[name]} /></span>
        <input
          type="number"
          step={step}
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
          disabled={disabled}
        />
      </label>
    )
  }

  // Compact attempt header: only the essentials. Full parameters and timestamp
  // live in the detail (zoom) modal, keeping the card readable.
  function AttemptHead({ seq, elapsedMs, usage, actions }) {
    return (
      <div className="svgwb-attempt-head">
        <span className="svgwb-seq">T{seq}</span>
        <span className="svgwb-meta">
          {elapsedMs ? `${(elapsedMs / 1000).toFixed(1)}s` : ''}
          {usage && usage.completion_tokens ? ` · ${usage.completion_tokens} tok` : ''}
        </span>
        <span className="svgwb-attempt-actions">{actions}</span>
      </div>
    )
  }

  function AttemptCard({ attempt, onView, onCopy, onDownload, onReplay }) {
    return (
      <div className="svgwb-attempt">
        <AttemptHead
          seq={attempt.seq}
          elapsedMs={attempt.elapsedMs}
          usage={attempt.usage}
          actions={(
            <Fragment>
              {attempt.svg && <button type="button" onClick={() => onReplay(attempt)}>回放</button>}
              {attempt.svg && <button type="button" onClick={() => onCopy(attempt.svg)}>复制</button>}
              {attempt.svg && <button type="button" onClick={() => onDownload(attempt)}>下载</button>}
              <button type="button" onClick={() => onView(attempt)}>详情</button>
            </Fragment>
          )}
        />
        {attempt.svg ? (
          <button type="button" className="svgwb-preview" onClick={() => onView(attempt)} title="点击查看详情">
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
                ? ` · ${inputMeta(item.prepared)}`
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
                onView={(a) => onView(item.name, a, item)}
                onCopy={onCopy}
                onDownload={(a) => onDownload(item.name, a)}
                onReplay={(a) => onReplay(item.name, a)}
              />
            ))}
          </div>
        )}
      </article>
    )
  }

  // History tab card: one archived finished attempt. Read-only with respect to
  // generation — it never feeds back into the workspace or batch generate.
  function HistoryCard({ record, onView, onCopy, onDownload, onDownloadOriginal, onReplay, onAddToWorkspace, onDelete }) {
    return (
      <article className="svgwb-hcard">
        <div className="svgwb-hcard-top">
          {record.thumb
            ? <img className="svgwb-hthumb" src={record.thumb} alt={record.name} />
            : <div className="svgwb-hthumb svgwb-hthumb-empty">无缩略图</div>}
          <div className="svgwb-hcard-info">
            <div className="svgwb-name" title={record.name}>{record.name}</div>
            <div className="svgwb-meta">
              {record.inputMeta ? `${record.inputMeta} · ` : ''}{formatTime(record.at)}
            </div>
          </div>
        </div>
        <AttemptHead
          seq={record.seq}
          elapsedMs={record.elapsedMs}
          usage={record.usage}
          actions={(
            <Fragment>
              <button type="button" onClick={() => onAddToWorkspace(record)} disabled={!record.file && !record.prepared}>添加到工作区</button>
              {record.file && <button type="button" onClick={() => onDownloadOriginal(record)}>原图下载</button>}
              {record.svg && <button type="button" onClick={() => onReplay(record.name, record)}>回放</button>}
              {record.svg && <button type="button" onClick={() => onCopy(record.svg)}>复制</button>}
              {record.svg && <button type="button" onClick={() => onDownload(record.name, record)}>下载 SVG</button>}
              <button type="button" onClick={() => onView(record.name, record)}>详情</button>
              <button type="button" className="svgwb-danger" onClick={() => onDelete(record.id)}>删除</button>
            </Fragment>
          )}
        />
        {record.svg ? (
          <button type="button" className="svgwb-preview" onClick={() => onView(record.name, record)} title="点击查看详情">
            <img src={svgDataUrl(record.svg)} alt={`T${record.seq}`} />
          </button>
        ) : (
          <pre className="svgwb-raw">{record.content || '(空响应)'}</pre>
        )}
      </article>
    )
  }

  function DetailModal({ itemName, attempt, onReplay, onClose }) {
    const p = attempt.params || {}
    const [showSource, setShowSource] = useState(false)
    const [compare, setCompare] = useState(true)
    const originalUrl = attempt.thumb || (attempt.prepared && attempt.prepared.dataUrl) || ''
    const preparedUrl = attempt.prepared && attempt.prepared.dataUrl ? attempt.prepared.dataUrl : ''
    return (
      <div className="svgwb-modal" role="dialog" aria-modal="true" onClick={onClose}>
        <div className="svgwb-modal-box" onClick={(e) => e.stopPropagation()}>
          <div className="svgwb-modal-head">
            <span className="svgwb-name">{itemName} · T{attempt.seq}</span>
            <span className="svgwb-attempt-actions">
              {originalUrl && <button type="button" onClick={() => setCompare((c) => !c)}>{compare ? '隐藏原图' : '对比原图'}</button>}
              <button type="button" onClick={() => setShowSource((s) => !s)}>{showSource ? '隐藏源码' : '预览源码'}</button>
              {attempt.svg && <button type="button" onClick={() => { onClose(); onReplay() }}>回放</button>}
              <button type="button" onClick={() => copyInline(attempt.svg)}>复制</button>
              <button type="button" onClick={() => downloadText(svgFilename(itemName, attempt.seq), attempt.svg)}>下载</button>
              <button type="button" onClick={onClose}>关闭</button>
            </span>
          </div>
          <div className="svgwb-detail-info">
            <span><b>耗时</b> {attempt.elapsedMs ? `${(attempt.elapsedMs / 1000).toFixed(1)}s` : '—'}</span>
            <span><b>token</b> {attempt.usage && attempt.usage.completion_tokens ? attempt.usage.completion_tokens : '—'}</span>
            <span><b>temperature</b> {p.temperature ?? '—'}</span>
            <span><b>top_p</b> {p.top_p ?? '—'}</span>
            <span><b>top_k</b> {p.top_k ?? '—'}</span>
            <span><b>max_tokens</b> {p.max_tokens ?? '—'}</span>
            {attempt.model && <span><b>模型</b> {attempt.model}</span>}
            {attempt.at && <span><b>时间</b> {formatTime(attempt.at)}</span>}
          </div>
          <div className="svgwb-modal-body">
            {showSource ? (
              <pre className="svgwb-detail-source">{attempt.svg || attempt.content || '(空)'}</pre>
            ) : compare && originalUrl ? (
              <div className="svgwb-compare">
                <div className="svgwb-compare-pane">
                  <div className="svgwb-compare-label">原图{preparedUrl && preparedUrl !== originalUrl ? '（预处理输入）' : ''}</div>
                  <img src={preparedUrl || originalUrl} alt="原图" />
                </div>
                <div className="svgwb-compare-pane">
                  <div className="svgwb-compare-label">生成的 SVG</div>
                  <img src={svgDataUrl(attempt.svg)} alt={`T${attempt.seq}`} />
                </div>
              </div>
            ) : (
              <img src={svgDataUrl(attempt.svg)} alt={`T${attempt.seq}`} />
            )}
          </div>
        </div>
      </div>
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
      // Aim for ~7s total regardless of how many shapes the SVG has.
      const delay = Math.max(90, Math.min(400, Math.round(7000 / (frames.length - 1))))
      const timer = setTimeout(() => setIndex((i) => i + 1), delay)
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
              <button type="button" onClick={() => copyInline(attempt.svg)}>复制</button>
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

  async function copyInline(svg) {
    if (!svg) return
    try {
      await copyText(svg)
      notify.success('已复制 SVG')
    } catch (e) {
      notify.error('复制失败：' + (e && e.message ? e.message : String(e)))
    }
  }

  function App() {
    const [settings, setSettings] = useState(loadSettings)
    const [models, setModels] = useState([])
    const [loadingModels, setLoadingModels] = useState(false)
    const [tab, setTab] = useState('work')
    const [items, setItems] = useState([])
    const [history, setHistory] = useState([])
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

    const registerRenderer = useRef((id, api) => {
      if (api) liveRenderersRef.current.set(id, api)
      else liveRenderersRef.current.delete(id)
    }).current

    useEffect(() => {
      itemsRef.current = items
    }, [items])

    // Load the persistent archive into the history tab only. The workspace
    // always starts empty so restored images never get batch-regenerated.
    useEffect(() => {
      mountedRef.current = true
      let cancelled = false
      loadHistory().then((rows) => {
        if (cancelled || !mountedRef.current) return
        setHistory(Array.isArray(rows) ? rows : [])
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
        const [prepared, thumb] = await Promise.all([prepareImage(file), makeThumb(file)])
        if (!mountedRef.current) return
        setItems((prev) => prev.map((it) => (
          it.id === id ? { ...it, prepared, thumb, status: 'ready', error: '' } : it
        )))
      } catch (e) {
        if (!mountedRef.current) return
        setItems((prev) => prev.map((it) => (
          it.id === id ? { ...it, status: 'error', error: '预处理失败：' + (e && e.message ? e.message : String(e)) } : it
        )))
      }
    }

    async function makeThumb(file) {
      try {
        const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
        const max = 160
        const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
        const w = Math.max(1, Math.round(bmp.width * scale))
        const hh = Math.max(1, Math.round(bmp.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = hh
        canvas.getContext('2d').drawImage(bmp, 0, 0, w, hh)
        if (typeof bmp.close === 'function') bmp.close()
        return canvas.toDataURL('image/jpeg', 0.8)
      } catch (_e) {
        return ''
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
      if (tab !== 'work') setTab('work')
      const pairs = files.map((file) => {
        const previewUrl = URL.createObjectURL(file)
        previewsRef.current.add(previewUrl)
        return {
          file,
          item: {
            id: uid(),
            name: file.name || 'image',
            size: file.size,
            file,
            createdAt: Date.now(),
            previewUrl,
            thumb: '',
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
      setItems((prev) => prev.filter((it) => it.id !== id))
    }

    function clearAttempts(id) {
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, attempts: [], error: '', live: null } : it)))
    }

    function archiveAttempt(item, attempt) {
      const record = {
        recordType: 'attempt',
        id: attempt.id,
        at: attempt.at,
        name: item.name,
        seq: attempt.seq,
        thumb: item.thumb || '',
        file: item.file || null,
        prepared: item.prepared || null,
        inputMeta: inputMeta(item.prepared),
        svg: attempt.svg || '',
        content: attempt.content || '',
        model: attempt.model,
        params: attempt.params,
        usage: attempt.usage,
        elapsedMs: attempt.elapsedMs,
      }
      setHistory((prev) => [record, ...prev.filter((r) => r.id !== record.id)])
      saveRecord(record).catch(() => {})
    }

    async function generateOne(item, controller) {
      if (!item.prepared) throw new Error('图片尚未完成预处理')
      const params = {
        temperature: num(settings.temperature, 0.5),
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
        const current = itemsRef.current.find((it) => it.id === item.id) || item
        const seq = (current.attempts ? current.attempts.length : 0) + 1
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
        setItems((prev) => prev.map((it) => {
          if (it.id !== item.id) return it
          return {
            ...it,
            status: 'ready',
            live: null,
            error: svg ? '' : '响应中没有找到 <svg>...</svg>，原始文本见下方。',
            attempts: [attempt, ...it.attempts],
          }
        }))
        if (svg) archiveAttempt(current, attempt)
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

    function downloadSvg(itemName, attempt) {
      downloadText(svgFilename(itemName, attempt.seq), attempt.svg)
    }

    function downloadOriginal(record) {
      if (!record.file) return
      downloadBlob(originalFilename(record.name), record.file)
    }

    // Bring a historical input back into the workspace so it can be regenerated
    // with fresh settings. Prefer the original File (re-prepared identically);
    // fall back to the stored prepared input if the File was not available.
    function addToWorkspace(record) {
      if (busy) return
      if (record.file) {
        addFiles([record.file])
        notify.success('已添加到工作区')
        return
      }
      if (!record.prepared) return
      setTab('work')
      setItems((prev) => [{
        id: uid(),
        name: record.name || 'image',
        size: 0,
        file: null,
        createdAt: Date.now(),
        previewUrl: record.thumb || record.prepared.dataUrl,
        thumb: record.thumb || '',
        prepared: record.prepared,
        status: 'ready',
        error: '',
        attempts: [],
        live: null,
      }, ...prev])
      notify.success('已添加到工作区')
    }

    function viewAttempt(itemName, attempt, item) {
      const enriched = item
        ? { ...attempt, thumb: item.thumb || '', prepared: item.prepared || null }
        : attempt
      setViewing({ itemName, attempt: enriched })
    }

    function replayAttempt(itemName, attempt) {
      setReplaying({ itemName, attempt })
    }

    function deleteHistoryRecord(id) {
      deleteHistoryItem(id).catch(() => {})
      setHistory((prev) => prev.filter((r) => r.id !== id))
    }

    function clearWorkspace() {
      for (const url of previewsRef.current) URL.revokeObjectURL(url)
      previewsRef.current.clear()
      queueRef.current = []
      setItems([])
    }

    function clearAllHistory() {
      clearHistory().catch(() => {})
      setHistory([])
    }

    const readyCount = items.filter((it) => it.prepared).length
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
        <header className="svgwb-head page-header">
          <div>
            <h1 className="page-title">图片转 SVG</h1>
            <p className="page-header__supporting">上传图片，按 2048×2048 灰底输入调用 Unlimited-SVG，流式预览 SVG 生成过程并支持回放。同一张图可反复生成，也可一次批量跑多张；完成的 SVG 自动归档到「历史」，刷新不丢。</p>
          </div>
        </header>

        {globalError && <div className="svgwb-error">{globalError}</div>}

        <section className="svgwb-settings">
          <label className="svgwb-model-field">
            <span>模型</span>
            <span className="svgwb-model-row">
              <select
                value={settings.model}
                onChange={(e) => updateSetting('model', e.target.value)}
                disabled={busy}
              >
                {modelOptions.length === 0 && <option value={DEFAULT_MODEL}>{DEFAULT_MODEL}</option>}
                {modelOptions.map((id) => <option key={id} value={id}>{id}</option>)}
              </select>
              <button type="button" onClick={loadModels} disabled={loadingModels || busy}>
                {loadingModels ? '读取中…' : '刷新'}
              </button>
            </span>
          </label>
          <ParamField
            name="temperature" label="temperature" step="0.05" min="0" max="2"
            value={settings.temperature} onChange={(v) => updateSetting('temperature', v)} disabled={busy}
          />
          <ParamField
            name="top_p" label="top_p" step="0.01" min="0" max="1"
            value={settings.top_p} onChange={(v) => updateSetting('top_p', v)} disabled={busy}
          />
          <ParamField
            name="top_k" label="top_k" step="1" min="0"
            value={settings.top_k} onChange={(v) => updateSetting('top_k', v)} disabled={busy}
          />
          <ParamField
            name="max_tokens" label="max_tokens" step="256" min="1"
            value={settings.max_tokens} onChange={(v) => updateSetting('max_tokens', v)} disabled={busy}
          />
        </section>

        <div className="svgwb-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'work'}
            className={tab === 'work' ? 'svgwb-tab svgwb-tab-active' : 'svgwb-tab'}
            onClick={() => setTab('work')}
          >
            工作区{items.length ? `（${items.length}）` : ''}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            className={tab === 'history' ? 'svgwb-tab svgwb-tab-active' : 'svgwb-tab'}
            onClick={() => setTab('history')}
          >
            历史（{history.length}）
          </button>
        </div>

        {tab === 'work' ? (
          <Fragment>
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
              <button type="button" onClick={clearWorkspace} disabled={busy || !items.length}>清空工作区</button>
              <span className="svgwb-toolbar-note">
                也可以把图片直接拖进页面。完成的 SVG 自动存入「历史」，清空工作区不会影响历史。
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
                    onCopy={copyInline}
                    onDownload={downloadSvg}
                    onReplay={replayAttempt}
                    registerRenderer={registerRenderer}
                  />
                ))}
              </div>
            )}
          </Fragment>
        ) : (
          <Fragment>
            <section className="svgwb-toolbar">
              <button type="button" onClick={clearAllHistory} disabled={!history.length}>清空历史</button>
              <span className="svgwb-toolbar-note">
                共 {history.length} 条已完成的 SVG 记录，按时间倒序。历史仅供查看、回放和下载，不会参与批量生成。
              </span>
            </section>
            {history.length === 0 ? (
              <div className="svgwb-empty">
                <div>还没有历史记录</div>
                <p>在「工作区」生成 SVG 后，结果会自动归档到这里，刷新页面也不会丢。</p>
              </div>
            ) : (
              <div className="svgwb-grid">
                {history.map((record) => (
                  <HistoryCard
                    key={record.id}
                    record={record}
                    onView={viewAttempt}
                    onCopy={copyInline}
                    onDownload={downloadSvg}
                    onDownloadOriginal={downloadOriginal}
                    onReplay={replayAttempt}
                    onAddToWorkspace={addToWorkspace}
                    onDelete={deleteHistoryRecord}
                  />
                ))}
              </div>
            )}
          </Fragment>
        )}

        {viewing && (
          <DetailModal
            itemName={viewing.itemName}
            attempt={viewing.attempt}
            onReplay={() => replayAttempt(viewing.itemName, viewing.attempt)}
            onClose={() => setViewing(null)}
          />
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
