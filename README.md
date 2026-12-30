# Game to promo reel

A Claude Code skill. Give Claude a link to your browser game: it plays the game itself, films it, and cuts one vertical promo reel out of it.

<a href="https://vibestreams.app/reel"><img src="docs/reel.webp" width="300" alt="The first seconds of a finished reel: a dinosaur walks through a jungle, big captions on top"></a>

Claude made this one with the skill, from nothing but the game's address. [The whole reel, with sound](https://vibestreams.app/reel) (23 seconds).

## What it does

1. Opens your game, reads its scripts and finds out how it is played.
2. Writes a small script that plays it, and films that picture by picture on a clock it moves by hand. So the film is smooth on a slow computer, and your game's own sound sits exactly on the picture.
3. Cuts 15 to 30 seconds with captions, a cover and a contact sheet, looks at the result and says what is still weak.

You get `reel.mp4` (1080x1920), `reel-cover.jpg`, a line for the post and two spare first lines. Nothing is posted anywhere.

## Install

You need [Claude Code](https://claude.com/claude-code), Node 20 or newer, and ffmpeg (Mac `brew install ffmpeg`, Windows `winget install ffmpeg`).

```
git clone --depth 1 https://github.com/diox1/game-to-promo-reel ~/.claude/skills/game-to-promo-reel
```

Or as a plugin, inside Claude Code:

```
/plugin marketplace add diox1/game-to-promo-reel
/plugin install game-to-promo-reel@honestapps
```

One of the two, not both. On the first run Claude asks to run `npm ci` and to fetch Playwright's browser. Start Claude Code again and say: **make a promo reel for my game**, with a link or a folder.

## What it runs, downloads and contacts

It needs no keys, no account and no email. There is no telemetry. What Claude is told is in [`SKILL.md`](SKILL.md), a few minutes to read; the rest is three plain scripts.

| | What | When |
|---|---|---|
| **Runs** | Three Node scripts: [`record.mjs`](scripts/record.mjs) films, [`cut.mjs`](scripts/cut.mjs) cuts, [`voice.mjs`](scripts/voice.mjs) is optional | every reel |
| **Runs** | `ffmpeg` and `ffprobe`, the ones you installed | every reel |
| **Runs** | `play.mjs`, which Claude writes for your game. It is ordinary Node code with your rights, so read it before you say yes, like anything Claude writes | every reel |
| **Downloads** | `playwright` and `playwright-core` from registry.npmjs.org, one fixed version with checksums in [`package-lock.json`](package-lock.json). Neither has an install script | once |
| **Downloads** | Playwright's Chromium from cdn.playwright.dev, 380 MB on disk on a Mac, 690 MB on Windows | once |
| **Contacts** | The address of your game, and whatever your game's page loads by itself (fonts, ads, a visitor counter). Every run ends with a list of the hosts it contacted, and `--block` keeps things out | while filming |
| **Contacts** | If you give it a folder: a small server on 127.0.0.1, gone when the filming is | while filming |
| **Contacts** | api.elevenlabs.io, with the lines to be spoken and your own `ELEVENLABS_API_KEY`. That is the only environment variable the scripts read | only if you ask for a voice |
| **Writes** | `./promo-reel/` in the folder you are in, and `node_modules/` in the skill's folder | |

The browser starts with an empty profile: none of your cookies or logins are in it. Chromium's sandbox is on, except on Linux, where many systems don't allow it.

Claude itself works as always: what it reads and the stills it looks at go to Anthropic, like in any session.

To get rid of it: delete the skill's folder. The browser lies in Playwright's own cache, `npx playwright uninstall` in the skill's folder removes it.

## What it can't do

- Games that don't run in a browser. A web build is fine in principle, see the next line.
- Games that keep their logic in a worker, or play video files, may run too fast on film. Then record the screen yourself, and it does the cutting.
- A hard game without any way in (a level parameter, a state it can read) is hard to film well. With the game's folder it gets much better.
- It can't hear. It measures loudness, but listen once yourself.
- It is not fast: it films one picture at a time.
- Tested on a Mac and on Windows 11. Linux should work and is untested.

## Licence

Free for your own games and for clients, paid work included, and the reels are yours. You may change it and pass it on for free. Please don't sell the skill itself. That last sentence means this is **not an open source licence in the OSI sense**: it's readable source with a short licence of our own, [LICENSE.txt](LICENSE.txt), a minute to read.

Made by HonestApps, with Claude Code. Questions: hello@honestapps.io, or an issue here.
