#!/usr/bin/env node
// cut.mjs: a json goes in, a finished film comes out, with a cover, a contact sheet and a list of things to look at.
//
//   node cut.mjs reel.json [--draft | --cover]      --draft: quick and rough, for looking. --cover: only the cover again
//
// {
//   "name": "My Game",                       the name as people would search for it; some caption has to say it
//   "out": "reel.mp4",                       next to the json, like every other path in here
//   "size": "1080x1920", "fps": 30,          upright by default. Wide: 1920x1080. "aim": [15, 30] is how long it should be
//   "look": { "text": "#ffffff", "accent": "#ffd23f", "edge": "#101010", "ground": "#101010", "font": "Arial Black" },
//   "shots": [ { "clip": "clips/fall.mp4", "from": 1.2, "to": 4, "zoom": 1.3, "at": [0.5, 0.4], "fit": "fill", "level": 0 } ],
//                                            from/to: seconds in the clip. zoom 1 to 3 around "at" (0,0 = top left).
//                                            fit "whole" shows all of the picture on the ground colour, "blur" on a blurred copy;
//                                            with "box": [x, y, w, h] (0 to 1) only that part of it.
//                                            "level": this shot's own sound in dB, or false for none.
//                                            "panes": [ { "box": [x, y, w, h], "in": [x, y, w, h] } ] puts parts of the picture (box)
//                                            into parts of the film (in), all from 0 to 1: a face above, the game below
//   "captions": [ { "say": "One *button*. Nine bridges.", "from": 0, "to": 2, "where": "top", "size": 1 } ],
//                                            seconds in the film. *word* takes the accent colour. where: top | middle | low.
//                                            "y": 0.62 instead of where: its upper edge, 0 top to 1 bottom. \n breaks a line.
//                                            "plate": true puts a solid box behind the words, for a busy picture.
//                                            "with": [ { ... } ] more words at the same time in another place. "quick": true: no pop.
//                                            "side": "left" or "right" keeps the words in one half of a wide film, beside a phone screen
//   "sound": { "game": 0, "music": "mine.mp3", "musicLevel": -12, "musicFrom": 0, "musicFade": 0, "voice": [ { "file": "v1.mp3", "at": 0.2 } ] },
//                                            levels in dB; "game": false leaves the clips' sound out. musicFrom: where in the
//                                            track to start. musicFade: seconds of fading out at the end. Only game is needed.
//                                            melt: 0.2 slides the sounds of two shots into each other at a cut,
//                                            up to 0.5. Without it they only touch, and a word beside a cut stays whole
//   "cover": { "at": 3.2, "say": "Nine bridges" }       "where" and "y" as in a caption, middle by default. Profile pages
//                                            cut the top and bottom eighth off an upright cover: keep the words out of there
// }
import fs from 'node:fs'
import path from 'node:path'
import { browser, die, probe, render, run, scratch, sheet, usage } from './record.mjs'

const argv = process.argv.slice(2),
  draft = argv.includes('--draft'),
  just = argv.includes('--cover'),
  file = argv.find((x) => !x.startsWith('--'))
if (!file || !fs.existsSync(file)) usage(import.meta.url)
let r
try {
  r = JSON.parse(fs.readFileSync(file, 'utf8'))
} catch (e) {
  die(`${file} is not valid JSON: ${e.message}`)
}
const home = path.dirname(path.resolve(file)),
  here = (f) => path.resolve(home, f),
  FPS = r.fps || 30,
  notes = [],
  frame = (t) => Math.round(t * FPS) / FPS
const [W, H] = /^\d+x\d+$/.test(r.size || '1080x1920')
    ? (r.size || '1080x1920').split('x').map((n) => n & ~1)
    : die('"size" looks like 1920x1080'),
  wide = W > H,
  U = Math.min(W, H) / 1080,
  aim = r.aim || (wide ? [30, 60] : [15, 30])
const look = { text: '#ffffff', accent: '#ffd23f', edge: '#101010', ground: '#101010', font: 'Arial Black', ...r.look },
  out = here(r.out || 'reel.mp4'),
  base = out.replace(/\.\w+$/, '')
const caps = (r.captions || []).slice().sort((a, b) => a.from - b.from),
  sound = { game: 0, musicLevel: -12, voice: [], ...r.sound }
for (const c of Object.values(look)) if (/[<>{};]/.test(c)) die(`a colour or font looks odd: ${c}`)
if (!r.shots?.length) die('no shots in the reel')

// 1. what is there
let length = 0
for (const [i, s] of r.shots.entries()) {
  if (!s.clip || !fs.existsSync(here(s.clip))) die(`shot ${i + 1}: no such clip: ${s.clip}`)
  s.info = probe(here(s.clip))
  s.from = frame(s.from ?? 0)
  s.to = frame(Math.min(s.to ?? s.info.seconds, s.info.seconds))
  s.len = s.to - s.from
  if (s.len < 0.1) die(`shot ${i + 1}: nothing between ${s.from} and ${s.to} (the clip is ${s.info.seconds.toFixed(2)} s long)`)
  s.zoom = Math.min(3, Math.max(1, s.zoom || 1))
  s.at ||= [0.5, 0.5]
  s.start = length
  length += s.len
  if (!s.fit || s.fit === 'fill') {
    const grow = Math.max(W / s.info.width, H / s.info.height) * s.zoom
    if (grow > 1.9)
      notes.push(`shot ${i + 1} is blown up ${grow.toFixed(1)} times and will look soft: less zoom, or film it again closer`)
  }
}
const escape = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;'),
  rich = (t) =>
    escape(t)
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/\n/g, '<br>')

// 2. the words: drawn by the browser, each caption as three pictures (small, a touch too big, right)
const b = await browser(),
  tmp = scratch(home)
const css = `@page{margin:0}*{box-sizing:border-box;margin:0}html,body{width:${W}px;height:${H}px;background:transparent;overflow:hidden}
.box{position:absolute;left:${wide ? '11%' : '7.4%'};width:${wide ? '78%' : '79.6%'};display:flex;justify-content:center}.box.mid{width:${wide ? '78%' : '85.2%'}}
p{font:900 100px/1.04 ${JSON.stringify(look.font).replace(/"/g, "'")},'Arial Black','Segoe UI Black','Helvetica Neue',Arial,sans-serif;color:${look.text};text-align:center;text-wrap:balance;letter-spacing:-.015em;-webkit-text-stroke:.17em ${look.edge};paint-order:stroke fill;stroke-linejoin:round;filter:drop-shadow(0 .05em 0 ${look.edge})}
p.plate{background:${look.edge};-webkit-text-stroke:0;filter:none;padding:.28em .42em .32em;border-radius:.22em}em{font-style:normal;color:${look.accent}}`
const page = await b.newPage({ viewport: { width: W, height: H } })
/** The biggest letters that fit: at most three lines (two in a wide film), never a word cut in two. */
async function words(c, ground = '') {
  const all = [c, ...(c.with || [])]
  await page.setContent(
    `<style>${css}</style>${ground}${all.map((x) => `<div class="box ${x.where === 'middle' ? 'mid' : ''}" ${x.side ? `style="width:40%;left:${x.side === 'left' ? 5 : 55}%"` : ''}><p class="${x.plate ? 'plate' : ''}">${rich(x.say)}</p></div>`).join('')}`,
  )
  return page.evaluate(
    ({ all, H, U, wide }) =>
      [...document.querySelectorAll('.box')].map((box, i) => {
        const { where, y, size, quick, own } = all[i],
          p = box.firstChild,
          most = (wide ? 104 : 150) * U * size
        const lines = () => Math.round((p.offsetHeight - parseFloat(getComputedStyle(p).paddingTop) * 2) / (s * 1.04)),
          fit = (max, least) => {
            for (s = most; s > least; s -= 3 * U) {
              p.style.fontSize = s + 'px'
              if (p.scrollWidth <= box.clientWidth && lines() <= max) return true
            }
          }
        let s = most
        // somebody who breaks the lines by hand gets those lines, in smaller letters if need be, but not in tiny ones
        const kept = own > 1 && fit(own, Math.min(most * 0.99, (wide ? 46 : 64) * U))
        if (!kept) fit(wide || quick ? 2 : 3, 40 * U)
        const h = p.offsetHeight,
          top = { top: wide ? 0.07 * H : 0.12 * H, middle: (H - h) / 2, low: (wide ? 0.92 : 0.76) * H - h }[where],
          from = y == null ? (top ?? 0.12 * H) : y * H
        box.style.top = from + 'px'
        return { px: s, from: from / H, to: (from + h) / H, broken: own > 1 && !kept && lines() }
      }),
    {
      all: all.map((x) => ({
        where: x.where || 'top',
        y: x.y,
        size: x.size || 1,
        quick: x.quick,
        own: x.say.split('\n').length,
      })),
      H,
      U,
      wide,
    },
  )
}
const list = [],
  empty = path.join(tmp, 'empty.png')
await page.setContent('<style>html,body{background:transparent}</style>')
await page.screenshot({ path: empty, omitBackground: true })
const hold = (f, s) => {
  const n = Math.round(s * FPS)
  if (n > 0) list.push(`file '${path.basename(f)}'\nduration ${(n / 25).toFixed(2)}`)
} // ffmpeg counts a list of pictures in 1/25 s: one of those stands for one frame here
let clock = 0
const places = [],
  high = []
for (const [i, c] of (just ? [] : caps).entries()) {
  c.from = frame(c.from || 0)
  c.to = frame(Math.min(c.to ?? length, length))
  if (!c.say || c.to <= c.from) die(`caption ${i + 1} needs "say", and a "to" after its "from"`)
  if (c.from < clock - 0.001)
    die(
      `caption ${i + 1} ("${c.say}") starts at ${c.from} before the one in front of it ends at ${clock}. One at a time reads best`,
    )
  hold(empty, c.from - clock)
  const [{ px, broken, ...lies }] = await words(c),
    n = c.say.split(/\s+/).length,
    need = 0.35 + n * 0.24
  if (!c.quick)
    places.push(
      `  ${c.from.toFixed(1)} to ${c.to.toFixed(1)} s, ${Math.round(lies.from * 100)} to ${Math.round(lies.to * 100)}% down: ${[c, ...(c.with || [])].map((x) => x.say.replace(/\n/g, ' / ')).join(' + ')}`,
    )
  if (!wide && lies.to > 0.8 && !c.quick)
    notes.push(`caption ${i + 1} reaches into the lowest fifth, where the apps put their own text`)
  if (!wide && lies.from < 0.1 && !c.quick) high.push(i + 1)
  if (broken) notes.push(`caption ${i + 1} is too long for the lines you gave it and wraps to ${broken}: fewer words`)
  if (px < (wide ? 46 : 64) * U && !c.quick) notes.push(`caption ${i + 1} is small (${Math.round(px)} px): fewer words`)
  if (!c.quick && c.to - c.from < need - 0.05)
    notes.push(
      `caption ${i + 1} ("${c.say.replace(/\n/g, ' / ')}") stands ${(c.to - c.from).toFixed(1)} s, a stranger needs about ${need.toFixed(1)}`,
    )
  const pop = c.quick || c.from === 0 ? [] : [0.86, 1.05]
  for (const [k, z] of [...pop, 1].entries()) {
    await page.evaluate((v) => {
      document.querySelector('p').style.transform = `scale(${v})`
    }, z)
    const f = path.join(tmp, `c${i}-${k}.png`)
    await page.screenshot({ path: f, omitBackground: true })
    hold(f, k < pop.length ? 1 / FPS : c.to - c.from - pop.length / FPS)
  }
  clock = c.to
}
hold(empty, length - clock)
if (high.length) notes.push(`caption ${high.join(', ')}: starts in the top tenth, where some apps put their tabs`)
fs.writeFileSync(path.join(tmp, 'words.txt'), `ffconcat version 1.0\n${list.join('\n')}\nfile 'empty.png'\n`)

// 3. pictures and sound
const colour = look.ground.replace('#', '0x'),
  cover = (w, h, z = 1, at = [0.5, 0.5]) =>
    `scale=${Math.round(w * z)}:${Math.round(h * z)}:force_original_aspect_ratio=increase:flags=lanczos,crop=${w}:${h}:(iw-${w})*${at[0]}:(ih-${h})*${at[1]}`,
  even = (n) => Math.round(n / 2) * 2
/** The filters that turn a piece of a clip into a picture of the film: from one label to another. */
function picture(from, to, s, k) {
  if (s.panes?.length) {
    const p = s.panes,
      out = [
        `${from}split=${p.length + 1}[${k}z]${p.map((_, i) => `[${k}s${i}]`).join('')}`,
        `[${k}z]${cover(W, H)},drawbox=color=${colour}:t=fill[${k}b0]`,
      ]
    p.forEach(({ box: [x, y, w, h], in: [X, Y, A, B] }, i) =>
      out.push(
        `[${k}s${i}]crop=iw*${w}:ih*${h}:iw*${x}:ih*${y},${cover(even(A * W), even(B * H))}[${k}p${i}]`,
        `[${k}b${i}][${k}p${i}]overlay=${even(X * W)}:${even(Y * H)}${i === p.length - 1 ? to : `[${k}b${i + 1}]`}`,
      ),
    )
    return out
  }
  const part = s.box ? `crop=iw*${s.box[2]}:ih*${s.box[3]}:iw*${s.box[0]}:ih*${s.box[1]},` : ''
  if (s.fit === 'blur')
    return [
      `${from}split[${k}a][${k}b]`,
      `[${k}a]scale=${even(W / 8)}:${even(H / 8)}:force_original_aspect_ratio=increase,crop=${even(W / 8)}:${even(H / 8)},boxblur=6:3,scale=${W}:${H},eq=brightness=-0.12[${k}c]`,
      `[${k}b]${part}scale=${even(W * s.zoom)}:-2:flags=lanczos,crop=w='min(iw,${W})':h='min(ih,${H})':x=(iw-ow)*${s.at[0]}[${k}d]`,
      `[${k}c][${k}d]overlay=(W-w)/2:(H-h)/2${to}`,
    ]
  return [
    `${from}${s.fit === 'whole' ? `${part}scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=${colour}` : cover(W, H, s.zoom, s.at)}${to}`,
  ]
}
const BREATH = Math.min(0.5, Math.max(0.006, sound.melt ?? 0.05)),
  deep = sound.melt == null ? 1 : 2,
  heard = [],
  ins = [],
  graph = [],
  add = (...a) => {
    ins.push(...a)
    return ins.filter((x) => x === '-i').length - 1
  }
r.shots.forEach((s, i) => {
  const next = r.shots[i + 1],
    runs = (a, b) => a && b && a.clip === b.clip && Math.abs(a.to - b.from) < 0.002 && (a.level ?? 0) === (b.level ?? 0),
    skip = s.from > 6 ? Math.floor(s.from) - 3 : 0,
    a = +(s.from - skip).toFixed(4),
    z = +(s.to - skip).toFixed(4) // no need to read a long film from its start; no gap in the sound where a shot just goes on
  const n = add(...(skip ? ['-ss', String(skip)] : []), '-t', String(Math.ceil(z) + 2), '-i', here(s.clip))
  graph.push(
    `[${n}:v]trim=${a}:${z},setpts=PTS-STARTPTS,fps=${FPS}[i${i}]`,
    ...picture(`[i${i}]`, `[o${i}]`, s, `k${i}`),
    `[o${i}]setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=0.2,trim=end_frame=${Math.round(s.len * FPS)}[v${i}]`,
  )
  if (!s.info.sound || sound.game === false || s.level === false) return
  // the sound of a shot begins a breath early and ends a breath late, so two shots melt into each other instead of bumping
  const L = runs(r.shots[i - 1], s) ? 0 : i ? Math.min(BREATH, s.from, s.start) : 0.012,
    before = i && L ? L : 0,
    R = runs(s, next) ? 0 : next ? Math.min(BREATH, Math.max(0, s.info.seconds - s.to)) : Math.min(0.15, s.len / 2),
    after = next ? R : 0,
    long = +(before + s.len + after).toFixed(4)
  graph.push(
    `[${n}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=${(a - before).toFixed(4)}:${(z + after).toFixed(4)},asetpts=PTS-STARTPTS,volume=${s.level || 0}dB${L ? `,afade=t=in:d=${before ? deep * L : L}` : ''}${R ? `,afade=t=out:st=${Math.max(0, long - (after ? deep * R : R)).toFixed(4)}:d=${after ? deep * R : R}` : ''},adelay=${Math.round((s.start - before) * 48000)}S:all=1[a${i}]`,
  )
  heard.push(`[a${i}]`)
})
graph.push(
  `${r.shots.map((_, i) => `[v${i}]`).join('')}concat=n=${r.shots.length}:v=1:a=0[film]`,
  `${heard.length ? `${heard.join('')}amix=inputs=${heard.length}:normalize=0:duration=longest` : `anullsrc=r=48000:cl=stereo:d=${length}`},apad=whole_dur=${length},atrim=0:${length}[raw]`,
)
const w = add('-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'words.txt'))
graph.push(
  `[${w}:v]settb=1/1500,setpts=PTS*25/${FPS},fps=${FPS},scale=out_color_matrix=bt709:out_range=tv,format=yuva420p[words]`,
  `[film][words]overlay=eof_action=pass:format=yuv420[v]`,
)
graph.push(`[raw]volume=${sound.game || 0}dB[bed0]`)
let bed = 'bed0'
if (sound.music) {
  if (!fs.existsSync(here(sound.music))) die(`no such music: ${sound.music}`)
  const til = (sound.musicFrom || 0) + length,
    one = probe(here(sound.music)).seconds,
    n = add(
      '-stream_loop',
      String(Math.max(0, Math.ceil(til / Math.max(one, 0.1)))),
      '-t',
      String(til + 1),
      '-i',
      here(sound.music),
    ) // as many rounds as it takes, never an endless one
  graph.push(
    `[${n}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=${sound.musicFrom || 0}:${(sound.musicFrom || 0) + length},asetpts=PTS-STARTPTS,volume=${sound.musicLevel}dB${sound.musicFade ? `,afade=t=out:st=${Math.max(0, length - sound.musicFade)}:d=${sound.musicFade}` : ''}[mus]`,
    '[bed0][mus]amix=inputs=2:normalize=0[bed1]',
  )
  bed = 'bed1'
}
if (sound.voice.length) {
  let end = 0
  sound.voice.forEach((v, i) => {
    if (!fs.existsSync(here(v.file))) die(`no such voice file: ${v.file}`)
    const d = probe(here(v.file)).seconds
    if (v.at < end - 0.01) notes.push(`voice ${i + 1} starts before the one in front of it has finished`)
    end = v.at + d
    if (end > length + 0.05) notes.push(`voice ${i + 1} runs ${(end - length).toFixed(1)} s past the end`)
    const n = add('-i', here(v.file))
    graph.push(
      `[${n}:a]aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=-16:TP=-2,aresample=48000,adelay=${Math.round(v.at * 1000)}:all=1,asetpts=N/SR/TB[t${i}]`,
    )
  })
  graph.push(
    `${sound.voice.map((_, i) => `[t${i}]`).join('')}amix=inputs=${sound.voice.length}:normalize=0,apad=whole_dur=${length},atrim=0:${length},asetpts=N/SR/TB,asplit[talk][key]`,
    `[${bed}][key]sidechaincompress=threshold=0.02:ratio=6:attack=15:release=350[low]`,
    '[low][talk]amix=inputs=2:normalize=0[bed2]',
  )
  bed = 'bed2'
}
graph.push(`[${bed}]asetpts=N/SR/TB,apad=whole_dur=${length},atrim=0:${length},asetpts=PTS-STARTPTS[a]`)
const plain = path.join(tmp, 'plain.mov')
try {
  if (!just)
    await render(
      [
        '-y',
        '-v',
        'error',
        ...ins,
        '-filter_complex',
        graph.join(';'),
        '-map',
        '[v]',
        '-map',
        '[a]',
        '-t',
        length.toFixed(4),
        '-c:v',
        'libx264',
        '-preset',
        draft ? 'ultrafast' : 'slow',
        ...(draft
          ? ['-crf', '27']
          : wide
            ? ['-crf', '17', '-maxrate', '24M', '-bufsize', '48M']
            : ['-crf', '19', '-maxrate', '12M', '-bufsize', '24M']),
        '-profile:v',
        'high',
        '-pix_fmt',
        'yuv420p',
        '-colorspace',
        'bt709',
        '-color_primaries',
        'bt709',
        '-color_trc',
        'bt709',
        '-color_range',
        'tv',
        '-c:a',
        'pcm_s16le',
        plain,
      ],
      plain,
    )
  if (!just) {
    // 4. one loudness for all of it, the one phones and feeds expect
    const loud = () =>
        +JSON.parse(
          /\{[^{}]*"input_i"[^{}]*\}/.exec(
            run('ffmpeg', ['-i', plain, '-vn', '-af', 'loudnorm=print_format=json', '-f', 'null', '-']).stderr,
          )[0],
        ).input_i,
      was = loud(),
      quiet = !Number.isFinite(was) || was < -60
    if (quiet) notes.push('the reel is silent: put music of your own in "sound"')
    const gain = quiet ? 0 : Math.min(24, -14 - was)
    if (gain === 24) notes.push('the sound was very quiet and has been turned up a lot: listen for hiss')
    run('ffmpeg', [
      '-y',
      '-v',
      'error',
      '-i',
      plain,
      '-c:v',
      'copy',
      '-af',
      `volume=${gain.toFixed(2)}dB,alimiter=limit=0.84:level=false`,
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-movflags',
      '+faststart',
      '-metadata',
      `title=${r.name || ''}`,
      out,
    ])
  }

  // 5. the cover: a clean picture from the film, with its own words
  if (r.cover) {
    const t = Math.min(length - 0.05, Math.max(0, r.cover.at || 0)),
      s = r.shots.findLast((x) => x.start <= t + 0.001),
      pic = path.join(tmp, 'cover.png')
    run('ffmpeg', [
      '-y',
      '-v',
      'error',
      '-ss',
      String(s.from + t - s.start),
      '-i',
      here(s.clip),
      '-filter_complex',
      picture('[0:v]', '[o]', s, 'k').join(';'),
      '-map',
      '[o]',
      '-frames:v',
      '1',
      pic,
    ])
    const img = `<img src="data:image/png;base64,${fs.readFileSync(pic, 'base64')}" style="position:absolute;left:0;top:0;width:${W}px">`
    if (r.cover.say) await words({ size: 1.25, where: 'middle', ...r.cover }, img)
    else await page.setContent(`<style>${css}</style>${img}`)
    await page.screenshot({ path: `${base}-cover.jpg`, type: 'jpeg', quality: 90 })
  }
  await b.close()

  if (just) {
    if (r.cover) console.log(`${base}-cover.jpg`)
    else console.log('no "cover" in the json')
    process.exit(0)
  }

  // 6. what a stranger would trip over
  if (length < aim[0] || length > aim[1]) notes.push(`${length.toFixed(1)} s long: ${aim[0]} to ${aim[1]} is the aim`)
  if (
    r.name &&
    !caps.some((c) =>
      [c, ...(c.with || [])]
        .map((x) => x.say)
        .join(' ')
        .replace(/\*/g, '')
        .replace(/\s+/g, ' ')
        .toLowerCase()
        .includes(r.name.toLowerCase()),
    )
  )
    notes.push(`no caption says "${r.name}", so nobody can look it up`)
  if (!caps.length || caps[0].from > 0.1) notes.push('nothing to read on the very first picture')
  for (const m of run('ffmpeg', ['-i', out, '-an', '-vf', 'freezedetect=n=-62dB:d=1.2', '-f', 'null', '-']).stderr.matchAll(
    /freeze_start: ([\d.]+)/g,
  ))
    notes.push(`the picture stands still from ${(+m[1]).toFixed(1)} s`)
  const dark = +(
    /YAVG=([\d.]+)/.exec(
      run('ffmpeg', ['-v', 'error', '-i', out, '-frames:v', '1', '-vf', 'signalstats,metadata=print:file=-', '-f', 'null', '-'])
        .stdout,
    )?.[1] || 99
  )
  if (dark < 34) notes.push('the first picture is nearly black')
  const start = [0, 0.25, 0.5, 0.75, 1, 1.5, 2, 2.5].slice(0, wide ? 5 : 8),
    gap = Math.max(1, length / 32),
    shots = r.shots.map((s, i) => ({ s, i })).filter(({ s }) => s.len > 0.3),
    still = shots.flatMap(({ s, i }) => {
      const n = Math.max(1, Math.round(s.len / gap))
      return Array.from({ length: n }, (_, k) => ({
        t: Math.min(length - 0.05, s.start + ((k + 0.5) * s.len) / n),
        name: k ? '' : `shot ${i + 1}`,
      }))
    }) // every shot at least once
  await sheet(out, `${base}-sheet.jpg`, [...start, ...still.slice(0, 80)], wide ? 5 : 8, wide ? 320 : 180)
  console.log(
    `${out}  ${length.toFixed(1)} s, ${(fs.statSync(out).size / 1e6).toFixed(1)} MB${r.cover ? `\n${base}-cover.jpg` : ''}\n${base}-sheet.jpg  (first row: the opening, then the whole film)`,
  )
  if (r.shots.length < 40) console.log(`Shots start at: ${r.shots.map((s, i) => `${i + 1}: ${s.start.toFixed(2)}`).join('  ')}`)
  if (places.length) console.log(`Captions:\n${places.join('\n')}`)
  console.log(
    notes.length
      ? `Worth a look:\n${notes.map((x) => `- ${x}`).join('\n')}`
      : 'Nothing odd found. That is not the same as good: look at the sheet.',
  )
} finally {
  await b.close().catch(() => {})
}
