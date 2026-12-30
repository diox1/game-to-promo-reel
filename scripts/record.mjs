#!/usr/bin/env node
// record.mjs: films a browser game, picture by picture, with the sound it makes.
//
//   node record.mjs <address or folder> --look                 what is on the page, plus a few stills
//   node record.mjs <address or folder> play.mjs [options]     plays your script and films what it says
//   node record.mjs --sheet film.mp4 [--every 0.5] [--from 3 --to 5]   a labelled contact sheet of any film
//
//   --out DIR      where things go (default ./promo-reel)
//   --size WxH@D   page size and pixel density (default 540x960@2, a phone held upright, films at 1080x1920)
//   --desktop      mouse and keyboard instead of touch
//   --fps 60       default 30
//   --draft        half the pixels, half the pictures, for trying things out
//   --seed 7       another roll of the game's dice (default 1; the same seed gives the same game)
//   --only a,b     film only the clips with these names. The rest is played without the camera, at the speed of the game
//   --finger       show a dot where the script touches, for games that make no sense without seeing the taps
//   --max 180      longest play in game seconds, for each address
//   --block a,b    don't load addresses with this in them, such as a visitor counter
//
// The game's clock is moved by hand, 60 ticks to the second, and a picture is taken every second tick. So the film is smooth on a slow
// computer, and the sound is worked out on the same clock and always fits. The script opens the address you give it and nothing else; the page
// itself may load more, and every host it contacted is listed at the end.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const TICK = 60
export const die = (m) => {
  console.error(m)
  process.exit(1)
}
if (+process.versions.node.split('.')[0] < 20)
  die(
    `This needs Node 20 or newer, and here is Node ${process.versions.node}. Get the current one from nodejs.org (or with the tool you installed Node with), then run the same line again.`,
  )
process.setMaxListeners(0) // every scratch folder below waits for the end
export const nap = (ms) => new Promise((r) => setTimeout(r, ms))

/** The explanation at the top of a script. */
export const usage = (url) => {
  const l = fs.readFileSync(new URL(url), 'utf8').split('\n').slice(1),
    end = l.findIndex((x) => !x.startsWith('//'))
  die(
    l
      .slice(0, end)
      .map((x) => x.replace(/^\/\/ ?/, ''))
      .join('\n'),
  )
}

/** A folder that is gone when the script is, however it ends. */
export function scratch(dir) {
  const t = fs.mkdtempSync(path.join(dir, '.reel-'))
  process.on('exit', () => fs.rmSync(t, { recursive: true, force: true }))
  return t
}

/** Runs ffmpeg or ffprobe and gives back what it said. */
export function run(tool, args) {
  const r = spawnSync(tool, args, { encoding: 'utf8', maxBuffer: 1 << 28 })
  if (r.error?.code === 'ENOENT')
    die(
      `${tool} is not installed. Mac: brew install ffmpeg. Windows: winget install ffmpeg, then open a new terminal. Linux: your package manager has it.`,
    )
  if (r.status) throw new Error(`${tool} failed:\n${(r.stderr || '').trim().split('\n').slice(-6).join('\n')}`)
  return r
}
// a long ffmpeg job with an eye on it: if its file stops growing for a minute it is stopped and tried once more, so nobody waits forever
export async function render(args, out, still = 60, tool = 'ffmpeg') {
  for (let go = 1; go <= 2; go++) {
    const p = spawn(tool, args, { stdio: ['ignore', 'ignore', 'pipe'] }),
      stop = () => p.kill('SIGKILL')
    let said = '',
      size = -1,
      idle = 0,
      stuck = false
    process.on('exit', stop)
    p.stderr.on('data', (d) => {
      said = (said + d).slice(-4000)
    })
    const eye = setInterval(() => {
      const now = fs.existsSync(out) ? fs.statSync(out).size : 0
      idle = now === size ? idle + 1 : 0
      size = now
      if (idle >= still) {
        stuck = true
        stop()
      }
    }, 1000)
    const code = await new Promise((ok) => {
      p.on('error', (e) => {
        said = e.code === 'ENOENT' ? `${tool} is not installed` : e.message
        ok(1)
      })
      p.on('close', ok)
    })
    clearInterval(eye)
    process.off('exit', stop)
    if (!stuck) {
      if (code) die(`${tool} stopped: ${said.trim()}`)
      return
    }
    if (go === 1) console.error(`${tool} has written nothing for ${still} seconds, so I stopped it and am trying once more.`)
  }
  die(`${tool} got stuck twice on ${path.basename(out)}. Try --draft, or fewer shots, to find the one it chokes on.`)
}

export function probe(file) {
  const d = JSON.parse(
    run('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration:stream=codec_type,width,height,r_frame_rate',
      '-of',
      'json',
      file,
    ]).stdout,
  )
  const v = d.streams.find((s) => s.codec_type === 'video')
  return {
    seconds: +d.format.duration,
    width: v?.width,
    height: v?.height,
    sound: d.streams.some((s) => s.codec_type === 'audio'),
  }
}

/** Chromium: with the graphics card for a game, without it for captions and sheets (on Windows the first picture after a start can fail with it). */
export async function browser(dpr = 1, card = false) {
  let pw
  try {
    pw = await import('playwright')
  } catch {
    die(
      `Playwright is missing. Once, in ${path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')}: npm install, then npx playwright install --no-shell chromium`,
    )
  }
  const angle = { darwin: ['--use-angle=metal'], win32: ['--use-angle=d3d11'] }[process.platform] ?? []
  const args = [
    '--force-color-profile=srgb',
    ...(card ? ['--ignore-gpu-blocklist', '--enable-gpu', ...angle] : ['--disable-gpu']),
    '--enable-unsafe-swiftshader',
    '--autoplay-policy=no-user-gesture-required',
    `--force-device-scale-factor=${dpr}`,
  ]
  try {
    return await pw.chromium.launch({ channel: 'chromium', chromiumSandbox: process.platform !== 'linux', args })
  } catch (e) {
    if (/Executable doesn't exist|install/i.test(e.message))
      die('Playwright has no Chromium yet. In the skill folder: npx playwright install --no-shell chromium')
    throw e
  }
}

/** Stills from a film on one picture, each with its time. A time can also be { film, t, name }. */
export async function sheet(film, out, times, cols = 6, width = 200) {
  const b = await browser(),
    tmp = scratch(path.dirname(path.resolve(out)))
  try {
    const cells = times.map((x, i) => {
      const { film: from = film, t, name = '' } = typeof x === 'number' ? { t: x } : x,
        f = path.join(tmp, `${i}.jpg`)
      for (const back of [0, 0.1, 0.3])
        if (!fs.existsSync(f))
          spawnSync('ffmpeg', [
            '-y',
            '-v',
            'error',
            '-ss',
            Math.max(0, t - back).toFixed(3),
            '-i',
            from,
            '-frames:v',
            '1',
            '-vf',
            `scale=${width}:-2`,
            '-q:v',
            '3',
            f,
          ]) // past the last picture: a little earlier
      return fs.existsSync(f)
        ? `<figure><b>${t.toFixed(2)} ${name}</b><img src="data:image/jpeg;base64,${fs.readFileSync(f, 'base64')}"></figure>`
        : ''
    })
    const p = await b.newPage({ viewport: { width: cols * (width + 6) + 6, height: 400 } })
    await p.setContent(
      `<style>body{margin:0;background:#222;padding:3px;display:grid;align-content:start;grid-template-columns:repeat(${cols},${width + 6}px)}figure{margin:3px;position:relative}img{width:100%;display:block}b{display:block;color:#fff;font:14px/19px monospace;height:19px;overflow:hidden}</style>${cells.join('')}`,
    )
    await p.screenshot({ path: out, fullPage: true, type: 'jpeg', quality: 82 })
  } finally {
    await b.close()
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

/** A folder becomes an address on this computer only. */
async function serve(dir) {
  const root = fs.realpathSync(dir),
    kind = {
      html: 'text/html',
      js: 'text/javascript',
      mjs: 'text/javascript',
      css: 'text/css',
      json: 'application/json',
      wasm: 'application/wasm',
      svg: 'image/svg+xml',
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      gif: 'image/gif',
      mp3: 'audio/mpeg',
      ogg: 'audio/ogg',
      wav: 'audio/wav',
      m4a: 'audio/mp4',
      mp4: 'video/mp4',
      woff2: 'font/woff2',
    }
  const server = http.createServer((q, a) => {
    let f
    try {
      f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname))
    } catch {
      return a.writeHead(400).end()
    }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html')
    if (!fs.existsSync(f) || path.relative(root, fs.realpathSync(f)).startsWith('..')) return a.writeHead(404).end()
    const head = { 'content-type': kind[path.extname(f).slice(1).toLowerCase()] || 'application/octet-stream' }
    if (/\.(gz|br)$/.test(f)) {
      head['content-encoding'] = f.endsWith('br') ? 'br' : 'gzip'
      head['content-type'] = kind[path.extname(f.replace(/\.(gz|br)$/, '')).slice(1)] || head['content-type']
    }
    a.writeHead(200, head)
    fs.createReadStream(f).pipe(a)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { server, url: `http://127.0.0.1:${server.address().port}/` }
}

/** Runs inside the page before the game does: a clock we move, and sound that is calculated along with it. */
function clockwork({ max, seed }) {
  if (window.__reel) return
  const real = {
    now: performance.now.bind(performance),
    date: Date.now,
    raf: requestAnimationFrame.bind(window),
    caf: cancelAnimationFrame.bind(window),
    sT: setTimeout.bind(window),
    cT: clearTimeout.bind(window),
  }
  let on = false,
    vt = 0,
    base = 0,
    day = 0,
    id = 1e6,
    dice = seed
  const frames = new Map(),
    timers = new Map(),
    begun = new Map(),
    rooms = [],
    notes = new Map(),
    wires = new Map()
  const now = () => (on ? base + vt : real.now()),
    today = () => (on ? day + vt : real.date())
  const guard = (f, ...a) => {
    try {
      typeof f === 'function' ? f(...a) : (0, eval)(f)
    } catch (e) {
      console.error(e)
    }
  }
  Math.random = () => {
    dice = (dice + 0x9e3779b9) | 0
    let x = dice
    x = Math.imul(x ^ (x >>> 16), 0x21f0aaad)
    x = Math.imul(x ^ (x >>> 15), 0x735a2d97)
    return ((x ^ (x >>> 15)) >>> 0) / 4294967296
  }
  performance.now = now
  Date.now = today
  window.Date = new Proxy(Date, {
    construct: (T, a, n) => Reflect.construct(T, a.length ? a : [today()], n),
    apply: () => new Date(today()).toString(),
  })
  const stamp = Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp')
  Object.defineProperty(Event.prototype, 'timeStamp', {
    configurable: true,
    get() {
      return on ? now() : stamp.get.call(this)
    },
  })
  window.requestAnimationFrame = (f) => {
    const i = ++id
    frames.set(i, f)
    if (!on)
      real.raf((t) => {
        if (!on && frames.delete(i)) guard(f, t)
      })
    return i
  }
  window.cancelAnimationFrame = (i) => {
    frames.delete(i)
  }
  const timer = (f, ms, a, again) => {
    const i = ++id,
      wait = Math.max(again ? 1 : 0, +ms || 0),
      t = { f, a, again: again ? wait : 0, due: now() + wait }
    timers.set(i, t)
    if (!on) arm(i, t, wait)
    return i
  }
  const arm = (i, t, wait) => {
    t.h = real.sT(() => {
      if (on || !timers.has(i)) return
      if (t.again) {
        t.due += t.again
        arm(i, t, t.again)
      } else timers.delete(i)
      guard(t.f, ...t.a)
    }, wait)
  }
  window.setTimeout = (f, ms, ...a) => timer(f, ms, a, false)
  window.setInterval = (f, ms, ...a) => timer(f, ms, a, true)
  window.clearTimeout = window.clearInterval = (i) => {
    const t = timers.get(i)
    if (t) {
      real.cT(t.h)
      timers.delete(i)
    }
  }

  // Sound: every AudioContext is really an offline one, which can be stopped and moved on to the exact time of the picture.
  const Off = window.OfflineAudioContext,
    P = Off.prototype
  class Room extends Off {
    constructor(o) {
      const rate = o?.sampleRate || 48000
      super(2, Math.ceil(rate * max), rate)
      this.born = vt / 1000
      this.shut = false
      rooms.push(this)
    }
    get state() {
      return this.shut ? 'closed' : 'running'
    }
    get baseLatency() {
      return 0
    }
    get outputLatency() {
      return 0
    }
    resume() {
      return Promise.resolve()
    }
    suspend() {
      return Promise.resolve()
    }
    close() {
      this.shut = true
      return Promise.resolve()
    }
    getOutputTimestamp() {
      return { contextTime: this.currentTime, performanceTime: now() }
    }
    createMediaElementSource(el) {
      const g = this.createGain()
      wires.set(el, { room: this, g })
      return g
    }
    createMediaStreamSource() {
      return this.createGain()
    }
    createMediaStreamDestination() {
      const g = this.createGain()
      g.stream = new MediaStream()
      return g
    }
    async to(t) {
      // seconds on the game's clock
      t -= this.born
      if (t <= this.currentTime + 128 / this.sampleRate || t >= max - 0.1) return
      const there = P.suspend.call(this, t)
      if (this.done) P.resume.call(this)
      else this.done = P.startRendering.call(this)
      await there
    }
  }
  window.AudioContext = window.webkitAudioContext = Room
  // <audio> has a clock of its own, so its file is played through the same sound instead
  const M = HTMLMediaElement.prototype,
    was = { play: M.play, pause: M.pause },
    own = (k) => Object.getOwnPropertyDescriptor(M, k),
    files = new Map()
  let hall
  const at = (n) => n.from + (n.src ? (n.room.currentTime - n.since) * n.rate : 0)
  const hush = (n) => {
    if (n?.src) {
      n.from = at(n)
      n.src.onended = null
      try {
        n.src.stop()
      } catch {}
      n.src = null
    }
  }
  M.play = function () {
    if (this instanceof HTMLVideoElement) return was.play.call(this)
    let n = notes.get(this)
    if (!n) {
      const w = wires.get(this),
        room = w?.room || (hall ||= new Room()),
        g = room.createGain()
      g.connect(w?.g || room.destination)
      notes.set(this, (n = { room, g, from: 0, off: true }))
    }
    if (!n.off) return Promise.resolve()
    n.off = false
    const file = this.currentSrc || this.src || this.querySelector('source')?.src
    if (!files.has(file))
      files.set(
        file,
        fetch(file)
          .then((r) => r.arrayBuffer())
          .then((b) => n.room.decodeAudioData(b)),
      )
    return files.get(file).then(
      (buffer) => {
        if (n.off) return
        const s = (n.src = n.room.createBufferSource())
        s.buffer = buffer
        s.loop = this.loop
        s.playbackRate.value = n.rate = this.playbackRate
        n.since = n.room.currentTime
        n.g.gain.value = this.muted ? 0 : this.volume
        s.connect(n.g)
        s.start(0, n.from % buffer.duration)
        s.onended = () => {
          n.src = null
          n.from = 0
          n.off = true
          this.dispatchEvent(new Event('ended'))
        }
        this.dispatchEvent(new Event('playing'))
      },
      () => console.warn('reel: could not read the sound file', file),
    )
  }
  M.pause = function () {
    const n = notes.get(this)
    if (!n) return was.pause.call(this)
    hush(n)
    n.off = true
  }
  const paused = own('paused'),
    cur = own('currentTime')
  Object.defineProperty(M, 'paused', {
    configurable: true,
    get() {
      const n = notes.get(this)
      return n ? n.off : paused.get.call(this)
    },
  })
  Object.defineProperty(M, 'currentTime', {
    configurable: true,
    get() {
      const n = notes.get(this)
      return n ? at(n) : cur.get.call(this)
    },
    set(v) {
      const n = notes.get(this)
      if (!n) return cur.set.call(this, v)
      const going = !n.off
      hush(n)
      n.from = v
      if (going) {
        n.off = true
        this.play()
      }
    },
  })

  window.__reel = {
    roll(n) {
      dice = n
    },
    start() {
      base = real.now()
      day = real.date()
      for (const t of timers.values()) real.cT(t.h)
      on = true
    },
    async tick(ms) {
      vt += ms
      for (const [el, n] of notes) n.g.gain.value = el.muted ? 0 : el.volume
      await Promise.all(rooms.map((r) => r.to(vt / 1000).catch((e) => console.warn('reel: sound', e.message))))
      for (let round = 0; round < 6; round++) {
        const due = [...timers].filter(([, t]) => t.due <= now()).sort((a, b) => a[1].due - b[1].due)
        if (!due.length) break
        for (const [i, t] of due)
          if (timers.has(i)) {
            if (t.again) t.due += t.again
            else timers.delete(i)
            guard(t.f, ...t.a)
          }
      }
      if (window.__each) guard(window.__each, vt / 1000)
      const list = [...frames.values()]
      frames.clear()
      for (const f of list) guard(f, base + vt)
      for (const a of document.getAnimations()) {
        if (!begun.has(a)) {
          begun.set(a, vt - (+a.currentTime || 0))
          a.pause()
        }
        try {
          const t = (vt - begun.get(a)) * (a.playbackRate || 1)
          if (t >= a.effect.getComputedTiming().endTime) {
            a.finish()
            begun.delete(a)
          } else a.currentTime = t
        } catch {}
      }
      await Promise.resolve()
    },
    painted: () => Promise.race([new Promise((r) => real.raf(() => real.raf(r))), new Promise((r) => real.sT(r, 250))]),
    rooms: () => rooms.map((r) => ({ rate: r.sampleRate, born: r.born, used: !!r.done })),
    async sound(i, end) {
      // 16 bit stereo, as text, in pieces of ten seconds
      const r = rooms[i]
      P.resume.call(r).catch(() => {})
      const b = await r.done,
        n = Math.min(b.length, Math.ceil((end - r.born) * b.sampleRate)),
        L = b.getChannelData(0),
        R = b.getChannelData(1),
        out = []
      for (let s = 0; s < n; s += b.sampleRate * 10) {
        const e = Math.min(n, s + b.sampleRate * 10),
          x = new Int16Array((e - s) * 2)
        for (let k = s; k < e; k++) {
          x[(k - s) * 2] = Math.max(-1, Math.min(1, L[k])) * 32767
          x[(k - s) * 2 + 1] = Math.max(-1, Math.min(1, R[k])) * 32767
        }
        const u = new Uint8Array(x.buffer)
        let t = ''
        for (let k = 0; k < u.length; k += 32768) t += String.fromCharCode(...u.subarray(k, k + 32768))
        out.push(btoa(t))
      }
      return out
    },
  }
}

function wav(file, rate, lead, pieces) {
  const body = [Buffer.alloc(Math.round(lead * rate) * 4), ...pieces.map((p) => Buffer.from(p, 'base64'))],
    size = body.reduce((n, b) => n + b.length, 0),
    h = Buffer.alloc(44)
  h.write('RIFF', 0)
  h.writeUInt32LE(36 + size, 4)
  h.write('WAVEfmt ', 8)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(2, 22)
  h.writeUInt32LE(rate, 24)
  h.writeUInt32LE(rate * 4, 28)
  h.writeUInt16LE(4, 32)
  h.writeUInt16LE(16, 34)
  h.write('data', 36)
  h.writeUInt32LE(size, 40)
  fs.writeFileSync(file, Buffer.concat([h, ...body]))
}

async function film(o) {
  const [, W, H, D] = o.size.match(/^(\d+)x(\d+)(?:@([\d.]+))?$/) || die('--size looks like 540x960@2')
  const dpr = o.draft ? 1 : +(D || 1),
    every = (TICK / o.fps) * (o.draft ? 2 : 1),
    out = path.resolve(o.out),
    clips = path.join(out, 'clips')
  fs.mkdirSync(clips, { recursive: true })
  if (!Number.isInteger(every)) die('--fps is 30 or 60')
  const local = /^https?:\/\//i.test(o.game)
    ? null
    : fs.existsSync(o.game)
      ? await serve(o.game)
      : die(`${o.game} is neither an address nor a folder`)
  const b = await browser(dpr, true)
  let shot = null,
    ticks = 0,
    born = 0,
    page
  const tracks = []
  try {
    const ctx = await b.newContext({
      viewport: { width: +W, height: +H },
      deviceScaleFactor: dpr,
      bypassCSP: true,
      ...(o.desktop ? {} : { isMobile: true, hasTouch: true }),
    })
    await ctx.addInitScript(clockwork, { max: o.max, seed: o.seed })
    page = await ctx.newPage()
    const said = new Map()
    const block = (o.block || '').split(',').filter(Boolean),
      hear = (t) => {
        if (block.some((x) => t.includes(x))) return
        t = t.slice(0, 200)
        said.set(t, (said.get(t) || 0) + 1)
        if (said.get(t) === 1 && said.size <= 12) console.log(`  page says: ${t}`)
      }
    const hosts = new Map(),
      texts = []
    ctx.on('request', (q) => {
      const { protocol, host } = new URL(q.url())
      if (/^(http|ws)/.test(protocol)) hosts.set(host, hosts.get(host) || block.every((x) => !q.url().includes(x)))
    })
    if (o.look)
      page.on('response', (a) => {
        if (['document', 'script'].includes(a.request().resourceType()))
          texts.push(
            a.text().then(
              (text) => ({ url: a.url(), text }),
              () => null,
            ),
          )
      })
    if (block.length)
      await ctx.route(
        (u) => block.some((x) => u.href.includes(x)),
        (q) => q.abort(),
      )
    page.on('pageerror', (e) => hear(e.message))
    page.on('console', (m) => {
      if ((m.type() === 'error' && !/ERR_FAILED|favicon/.test(m.text() + m.location().url)) || m.text().startsWith('reel:'))
        hear(m.text())
    })
    const cdp = await ctx.newCDPSession(page),
      each = (f) => Promise.all(page.frames().map((x) => x.evaluate(f).catch(() => {})))
    const picture = async (q = 95) => {
      await page.evaluate(() => window.__reel.painted())
      const shoot = () => page.screenshot({ type: 'jpeg', quality: q, caret: 'initial', timeout: 60000 })
      return shoot().catch(() => nap(200).then(shoot)) // the first one after a start may fail on Windows
    }
    const first = local?.url || o.game,
      open = async (to) => {
        await page.goto(new URL(to, first).href, { waitUntil: 'load', timeout: 60000 })
        await nap(2000)
        await each(() => window.__reel?.start())
        born = ticks
      }
    /** The sound of the page as it is now, kept as files on the clock of the whole play. */
    const harvest = async () => {
      for (const f of page.frames())
        for (const [i, r] of (await f.evaluate(() => window.__reel?.rooms() || []).catch(() => [])).entries())
          if (r.used && ticks > born) {
            const file = path.join(clips, `sound-${tracks.length}.wav`)
            wav(
              file,
              r.rate,
              r.born + born / TICK,
              await f.evaluate(([n, end]) => window.__reel.sound(n, end), [i, (ticks - born) / TICK]),
            )
            tracks.push({ file, end: ticks / TICK })
          }
    }
    await open('')

    const step = async () => {
      const t0 = Date.now()
      await each(`window.__reel?.tick(${1000 / TICK})`)
      ticks++
      if ((ticks - born) / TICK > o.max) throw new Error(`the play is longer than --max ${o.max} seconds`)
      if (!shot) return void (await nap(Math.max(0, 1000 / TICK - (Date.now() - t0)))) // off camera the game runs at its own speed, so loading keeps up
      if ((ticks - shot.from) % every === 0) {
        if (!shot.pipe.stdin.write(await picture())) await new Promise((r) => shot.pipe.stdin.once('drain', r))
        shot.n++
      }
      if ((ticks - shot.from) % (TICK * 10) === 0) console.log(`  ${shot.name}: ${(ticks - shot.from) / TICK} s filmed`)
    }
    /** The finger, if one wants to see it: a soft dot that lies over everything and catches nothing. */
    const dot = async (x, y) => {
      if (!o.finger) return
      await page.evaluate(
        ([x, y]) => {
          let d = document.getElementById('__reel_finger')
          if (x == null) return void d?.remove()
          if (!d) {
            d = document.createElement('div')
            d.id = '__reel_finger'
            d.style.cssText =
              'position:fixed;z-index:2147483647;width:52px;height:52px;margin:-26px 0 0 -26px;border-radius:50%;background:#ffffff59;border:3px solid #fff;box-shadow:0 0 0 2px #0006;pointer-events:none'
            document.documentElement.append(d)
          }
          d.style.left = x + 'px'
          d.style.top = y + 'px'
        },
        [x ?? null, y ?? null],
      )
    }
    const touch = (type, x, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    const spot = async (a, y) => {
      if (typeof a === 'number') return [a, y]
      for (let i = 0; i < TICK * 15; i++) {
        const l = page.locator(a).first()
        if (i % 6 === 0 && (await l.isVisible().catch(() => false))) {
          const r = await l.boundingBox()
          if (r) return [r.x + r.width / 2, r.y + r.height / 2]
        }
        await step()
      }
      throw new Error(`nothing to tap: ${a} did not show up in 15 seconds`)
    }
    const only = o.only?.split(',').map((x) => x.trim()),
      g = {
        page,
        step,
        time: () => (ticks - born) / TICK,
        open: async (to) => {
          if (shot) await g.cut()
          await harvest()
          await open(to)
        },
        ready: async (js, at = 5) => {
          await g.until(js, 90)
          if (g.time() > at) console.log(`  loaded at ${g.time().toFixed(1)} s, later than ${at}: another take may differ`)
          while (g.time() < at) await step()
          await each(`window.__reel?.roll(${o.seed})`)
        },
        wait: async (s) => {
          for (let i = Math.round(s * TICK); i > 0; i--) await step()
        },
        until: async (js, most = 30) => {
          for (let i = 0; i < most * TICK; i++) {
            if (await page.evaluate(js)) return
            await step()
          }
          throw new Error(`waited ${most} s for: ${js}`)
        },
        each: (f) => page.evaluate(`window.__each = ${f ?? 'null'}`),
        down: async (x, y) => {
          await dot(x, y)
          await (o.desktop ? page.mouse.move(x, y).then(() => page.mouse.down()) : touch('touchStart', x, y))
        },
        move: async (x, y) => {
          await dot(x, y)
          await (o.desktop ? page.mouse.move(x, y) : touch('touchMove', x, y))
        },
        up: async () => {
          await dot()
          await (o.desktop ? page.mouse.up() : touch('touchEnd'))
        },
        hold: async (a, b, c) => {
          const [x, y] = await spot(a, b)
          await g.down(x, y)
          await g.wait((typeof a === 'number' ? c : b) ?? 0.1)
          await g.up()
          await step()
        },
        tap: async (a, y) => (typeof a === 'number' ? g.hold(a, y, 0.07) : g.hold(a, 0.07)),
        drag: async ([x0, y0], [x1, y1], s = 0.4) => {
          const n = Math.max(2, Math.round(s * TICK))
          await g.down(x0, y0)
          for (let i = 1; i <= n; i++) {
            await g.move(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n)
            await step()
          }
          await g.up()
          await step()
        },
        key: async (k, s = 0.07) => {
          await page.keyboard.down(k)
          await g.wait(s)
          await page.keyboard.up(k)
          await step()
        },
        mark: (name) =>
          console.log(
            shot
              ? `  ${name}: second ${((ticks - shot.from) / TICK).toFixed(2)} of clips/${shot.name}.mp4`
              : `  ${name}: second ${g.time().toFixed(2)} of the play, not on film`,
          ),
        snap: async (name) => {
          const f = path.join(out, `${name}.jpg`)
          fs.writeFileSync(f, await picture(85))
          console.log(`  still: ${f}`)
        },
        film: async (name) => {
          if (shot) await g.cut()
          if (!/^[\w-]+$/.test(name || '')) throw new Error('film("name"): letters, digits and dashes only')
          if (only && !only.includes(name)) return
          const drawn = await page.evaluate(() =>
            Math.max(
              0,
              ...[...document.querySelectorAll('canvas')].filter((c) => c.clientWidth > innerWidth * 0.8).map((c) => c.width),
            ),
          )
          const need = Math.min(W * dpr, +W > +H ? 1920 : 1080)
          if (drawn && !o.draft && drawn < need * 0.9)
            console.log(
              `  ${name}: the game draws ${drawn} pixels across and the reel has ${need}, so it will be a little soft. Look for a quality setting, or give it a bigger page, such as --size 720x1280@2.`,
            )
          const file = path.join(clips, `${name}.tmp.mp4`),
            pipe = spawn(
              'ffmpeg',
              [
                '-y',
                '-v',
                'error',
                '-f',
                'image2pipe',
                '-c:v',
                'mjpeg',
                '-framerate',
                String(TICK / every),
                '-i',
                '-',
                '-vf',
                'scale=trunc(iw/2)*2:trunc(ih/2)*2:in_range=pc:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p',
                '-c:v',
                'libx264',
                '-preset',
                'fast',
                '-crf',
                '14',
                '-colorspace',
                'bt709',
                '-color_primaries',
                'bt709',
                '-color_trc',
                'bt709',
                '-color_range',
                'tv',
                file,
              ],
              { stdio: ['pipe', 'inherit', 'inherit'] },
            )
          pipe.stdin.on('error', () => {})
          shot = { name, file, pipe, n: 0, from: ticks, end: new Promise((r) => pipe.on('close', r)) }
        },
        cut: async () => {
          if (!shot) return
          const s = shot
          shot = null
          s.pipe.stdin.end()
          await s.end
          s.t0 = s.from / TICK
          s.dur = (s.n * every) / TICK
          if (s.n) done.push(s)
        },
      },
      done = []

    const contacts = () => {
      const all = [...hosts].map(([host, let_in]) => (let_in ? host : `${host} (blocked)`))
      console.log(`the page contacted: ${all.join(', ') || 'nobody'}`)
    }
    if (o.look) {
      await look(g, page, out, texts)
      return contacts()
    }
    const play = (await import(pathToFileURL(path.resolve(o.play)).href)).default
    if (typeof play !== 'function') die(`${o.play} needs: export default async (g) => { ... }`)
    let broke
    try {
      await play(g)
    } catch (e) {
      broke = e
      await g.snap('stuck').catch(() => {})
    }
    await g.cut()
    console.log(`played ${(ticks / TICK).toFixed(1)} s, now the sound`)

    await harvest()
    for (const s of done) {
      const to = path.join(clips, `${s.name}.mp4`),
        heard = tracks.filter((t) => t.end > s.t0 + 0.05),
        ins = heard.flatMap((t) => ['-ss', String(s.t0), '-t', String(s.dur), '-i', t.file])
      run('ffmpeg', [
        '-y',
        '-v',
        'error',
        '-i',
        s.file,
        ...ins,
        ...(heard.length
          ? [
              '-filter_complex',
              `${heard.map((_, i) => `[${i + 1}:a]aresample=48000[a${i}];`).join('')}${heard.map((_, i) => `[a${i}]`).join('')}amix=inputs=${heard.length}:normalize=0,apad=whole_dur=${s.dur}[a]`,
              '-map',
              '0:v',
              '-map',
              '[a]',
              '-t',
              String(s.dur),
              '-c:a',
              'aac',
              '-b:a',
              '256k',
            ]
          : []),
        '-c:v',
        'copy',
        '-movflags',
        '+faststart',
        to,
      ])
      fs.rmSync(s.file)
      const loud = heard.length
        ? /max_volume: (\S+)/.exec(run('ffmpeg', ['-i', to, '-af', 'volumedetect', '-vn', '-f', 'null', '-']).stderr)?.[1]
        : null
      const n = Math.min(36, Math.max(4, Math.ceil(s.dur / 0.5))),
        pic = path.join(clips, `${s.name}.jpg`)
      await sheet(
        to,
        pic,
        Array.from({ length: n }, (_, i) => (i * s.dur) / n),
      )
      console.log(
        `${to}  ${s.dur.toFixed(1)} s, ${loud == null ? 'no sound' : +loud < -60 ? 'silent' : `loudest ${loud} dB`}\n  look at: ${pic}`,
      )
    }
    // every clip that lies there, so that --only doesn't leave an old picture behind
    const older = fs
        .readdirSync(clips)
        .filter((f) => /^[\w-]+\.mp4$/.test(f) && !done.some((d) => `${d.name}.mp4` === f))
        .map((f) => ({ name: f.slice(0, -4), dur: probe(path.join(clips, f)).seconds, old: ', older' })),
      every_clip = [...done, ...older]
    if (every_clip.length > 1) {
      const all = path.join(out, 'clips.jpg'),
        cols = +W > +H ? 5 : 8,
        row = (s) =>
          Array.from({ length: cols }, (_, i) => ({
            film: path.join(clips, `${s.name}.mp4`),
            t: ((i + 0.5) * s.dur) / cols,
            name: i ? '' : s.name + (s.old || ''),
          }))
      await sheet(null, all, every_clip.flatMap(row), cols, +W > +H ? 280 : 170)
      console.log(`${all}   all clips on one picture, a row for each`)
    }
    tracks.forEach((t) => fs.rmSync(t.file))
    contacts()
    if (broke) {
      console.error(
        `the script stopped at ${g.time().toFixed(1)} s: ${broke.message}\n  the page at that moment: ${path.join(out, 'stuck.jpg')}`,
      )
      process.exitCode = 1
    }
  } finally {
    shot?.pipe.kill()
    await b.close()
    local?.server.close()
  }
}

async function look(g, page, out, texts) {
  await g.snap('look-0')
  await g.wait(4)
  await g.snap('look-4')
  const seen = await page.evaluate(() => {
    const blank = document.createElement('iframe')
    blank.style.display = 'none'
    document.documentElement.append(blank)
    const usual = new Set(Object.getOwnPropertyNames(blank.contentWindow))
    blank.remove()
    const text = (s) => (s || '').replace(/\s+/g, ' ').trim().slice(0, 60),
      gl = document.createElement('canvas').getContext('webgl'),
      i = gl?.getExtension('WEBGL_debug_renderer_info')
    return {
      title: document.title,
      about: document.querySelector('meta[name=description]')?.content || '',
      language: document.documentElement.lang,
      canvases: [...document.querySelectorAll('canvas')].map((c) => `${c.width}x${c.height}`),
      buttons: [...document.querySelectorAll('button,a,[role=button],input,select')]
        .flatMap((e) => {
          const r = e.getBoundingClientRect(),
            top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
          return r.width && r.height && e.contains(top) // what lies behind the game is no button
            ? [
                `${text(e.innerText || e.ariaLabel || e.placeholder) || e.tagName} at ${Math.round(r.x + r.width / 2)},${Math.round(r.y + r.height / 2)}`,
              ]
            : []
        })
        .slice(0, 30),
      frames: [...document.querySelectorAll('iframe')].map((f) => f.src).filter(Boolean),
      globals: Object.getOwnPropertyNames(window)
        .filter((k) => !usual.has(k) && !/^__(reel|each)/.test(k))
        .slice(0, 40)
        .map((k) => {
          let v
          try {
            v = window[k]
          } catch {}
          return v && typeof v === 'object' && !(v instanceof Node) ? `${k}: ${Object.keys(v).slice(0, 25).join(' ')}` : k
        }),
      graphics: gl ? gl.getParameter(i ? i.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'no WebGL',
    }
  })
  console.log(JSON.stringify(seen, null, 1))
  // the page's code as it came in, for reading, and the names it looks for in the address (?level=5)
  const dir = path.join(out, 'scripts'),
    switches = new Map()
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  for (const [i, { url, text }] of (await Promise.all(texts)).filter(Boolean).entries()) {
    const name = path.basename(new URL(url).pathname).replace(/[^\w.-]/g, '') || 'page',
      file = `${String(i).padStart(2, '0')}-${name.slice(-60)}${/\.\w+$/.test(name) ? '' : '.html'}`
    fs.writeFileSync(path.join(dir, file), text)
    for (const m of text.matchAll(/URLSearchParams|location\.search/g))
      for (const [, k] of text.slice(m.index, m.index + 1500).matchAll(/\.(?:get|has)\(["'`]([\w-]{1,24})["'`]\)/g))
        switches.set(k, file)
  }
  console.log(`the page's code, for reading: ${dir}`)
  if (switches.size)
    console.log(`names it may look for in the address: ${[...switches].map(([k, f]) => `?${k} (${f})`).join(', ')}`)
  if (/swiftshader|llvmpipe/i.test(seen.graphics))
    console.log('No graphics card in use: a 3D game will film correctly, only slowly. Try --draft first.')
  if (seen.frames.length)
    console.log("The game may sit in a frame. Film the frame's own address, the picture is bigger that way.")
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const o = { out: 'promo-reel', size: '540x960@2', fps: 30, seed: 1, max: 180, every: 0.5 },
    rest = [],
    argv = process.argv.slice(2)
  while (argv.length) {
    const a = argv.shift()
    if (['--look', '--desktop', '--draft', '--finger'].includes(a)) o[a.slice(2)] = true
    else if (['--fps', '--seed', '--max', '--every', '--from', '--to'].includes(a)) o[a.slice(2)] = +argv.shift()
    else if (['--out', '--size', '--sheet', '--block', '--only'].includes(a)) o[a.slice(2)] = argv.shift()
    else if (a.startsWith('--')) die(`unknown option ${a}`)
    else rest.push(a)
  }
  if (o.sheet) {
    const from = o.from || 0,
      seconds = Math.min(o.to || Infinity, probe(o.sheet).seconds) - from,
      n = Math.min(60, Math.ceil(seconds / o.every)),
      to = o.sheet.replace(/\.\w+$/, '') + '-sheet.jpg'
    await sheet(
      o.sheet,
      to,
      Array.from({ length: n }, (_, i) => from + i * o.every),
    )
    console.log(to)
  } else {
    ;[o.game, o.play] = rest
    if (!o.game || !(o.look || o.play)) usage(import.meta.url)
    run('ffmpeg', ['-version'])
    await film(o)
  }
}
