#!/usr/bin/env node
// voice.mjs: optional. Reads lines aloud with your own ElevenLabs account. The reel is fine without it.
//
//   node voice.mjs --list                              the voices in your account
//   node voice.mjs lines.txt --voice ID [--out voice]  one line of text, one file: voice/v1.mp3, v2.mp3 ...
//
// The key comes from the environment variable ELEVENLABS_API_KEY and from nowhere else. This is the one script that sends something
// out: the lines in your file, to api.elevenlabs.io, on your credits. A line that has not changed is not paid for twice.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { die, probe, usage } from './record.mjs'
const argv = process.argv.slice(2),
  take = (k) => {
    const i = argv.indexOf(k)
    return i < 0 ? undefined : argv.splice(i, 2)[1]
  },
  voice = take('--voice'),
  out = take('--out') || 'voice',
  list = argv.includes('--list'),
  file = argv.find((a) => !a.startsWith('--'))
if (!list && !file) usage(import.meta.url)
const key = process.env.ELEVENLABS_API_KEY
if (!key) die("ELEVENLABS_API_KEY is not set. Without a voice, captions and the game's own sound do the job.")
async function ask(where, body) {
  const a = await fetch(`https://api.elevenlabs.io/v1/${where}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'xi-api-key': key, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
  })
  if (!a.ok) die(`ElevenLabs says ${a.status}: ${(await a.text()).slice(0, 300)}`)
  return a
}
if (list) {
  for (const v of (await (await ask('voices')).json()).voices)
    console.log(`${v.voice_id}  ${v.name}  ${Object.values(v.labels || {}).join(', ')}`)
  process.exit()
}
if (!file || !fs.existsSync(file) || !/^\w+$/.test(voice || ''))
  die('node voice.mjs lines.txt --voice ID (node voice.mjs --list shows the IDs)')
fs.mkdirSync(out, { recursive: true })
const paidFile = path.join(out, 'paid.json'),
  paid = fs.existsSync(paidFile) ? JSON.parse(fs.readFileSync(paidFile, 'utf8')) : {}
const lines = fs
  .readFileSync(file, 'utf8')
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter(Boolean)
let sent = 0
for (const [i, text] of lines.entries()) {
  const to = path.join(out, `v${i + 1}.mp3`),
    mark = crypto.createHash('sha256').update(`${voice}\n${text}`).digest('hex')
  if (paid[i] !== mark || !fs.existsSync(to)) {
    const a = await ask(`text-to-speech/${voice}?output_format=mp3_44100_128`, { text, model_id: 'eleven_multilingual_v2' })
    fs.writeFileSync(to, Buffer.from(await a.arrayBuffer()))
    paid[i] = mark
    sent += text.length
    fs.writeFileSync(paidFile, JSON.stringify(paid))
  }
  console.log(`${to}  ${probe(to).seconds.toFixed(2)} s  ${text}`)
}
console.log(`${sent} characters sent`)
