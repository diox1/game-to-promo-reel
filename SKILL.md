---
name: game-to-promo-reel
description: Make one vertical promo reel (9:16, 15 to 30 seconds, mp4 plus cover picture) for a browser game, from real footage it films itself. Use when somebody asks for a promo, reel, short, TikTok or trailer for their web game and gives a link or a folder. It never posts anything.
---

# Game to promo reel

You get a browser game and give back one reel a stranger would watch to the end.

`SKILL` below is the folder this file is in. Work in `./promo-reel/` in the user's current folder and leave their game untouched.

## Before the first run

Needs Node 20 or newer, ffmpeg, and Playwright's Chromium. Once, in the SKILL folder: `npm ci`, then `npx playwright install --no-shell chromium`. Tell the user first: 400 to 700 MB. A game that needs building has to be running: use its localhost address.

## 1. Play it

```
node SKILL/scripts/record.mjs <address or folder> --look
```

This prints the buttons, the globals and the names the page may look for in its address, saves its code in `promo-reel/scripts/` and two stills. Look at the stills. Then search the source or that code: how a round starts, what wins, what loses. A level parameter or a global state object gets you to the good part, and a hard game can't be filmed well without one.

Then answer four questions, short:

- **The three seconds.** Which three seconds of this game, without sound or words, make a thumb stop? Something falls, piles up, nearly misses, goes wrong in an interesting way.
- **The sentence.** "It's a game where ..." If the ending fits a hundred other games, keep looking for the odd part.
- **The itch.** What does the viewer want to do themselves after seeing it?
- **The limits.** Only show what a player can really reach, at the speed it really runs.

## 2. Find the first line

Write fifteen first lines. Strike every one that is vague, takes more than one breath, needs the game explained first, or could be about another game. A good one leaves something open: "This bridge holds nine sheep. Here come ten." Keep the best three: one for the reel, two as spares for the user.

The line and the first picture are about the same thing, and the words add what the picture can't show.

## 3. Film it

Write `promo-reel/play.mjs`, a script that plays the game:

```js
export default async (g) => {
  await g.ready('window.game?.loaded', 5) // wait for this, then go on at second 5
  await g.tap('text=Play')              // a selector, or g.tap(270, 800)
  await g.until('game.level === 2')     // any expression in the page
  await g.film('fall')                  // camera on, one clip per name
  await g.drag([270, 700], [270, 300], 0.5)
  await g.wait(3)                       // seconds on the game's clock
  await g.cut()                         // camera off
}
```

Also there: `hold(x, y, seconds)`, `down/move/up`, `key('ArrowLeft', seconds)`, `snap('name')` for a still, `time()`, `mark('name')` prints the second in the clip (for `reel.json`), `step()` for a single tick (1/60 s), `open('?level=5')` to go on at another address, `page` (Playwright's page), and `each("(t) => { ... }")`, a function that runs in the page on every tick.

```
node SKILL/scripts/record.mjs <game> promo-reel/play.mjs --draft
```

- The game's clock stands still between your commands. For a game of skill, write a small player: a loop that reads the state, decides, calls `step()`.
- The same script and `--seed` give the same game again, if you start with `ready`. A better roll: another seed.
- Try things out with `--draft`, then film once without it: a minute or two for 30 seconds of a 3D game. Look at the sheets. Closer: `record.mjs --sheet clip.mp4 --every 0.1 --from 3 --to 5`.
- Never wait with `setTimeout` in the script: that is real time, the game doesn't move in it.
- Default is a phone held upright, 540x960 at double density. If things look tiny, use a smaller page: `--size 360x640@3`. A game made for wide screens: `--desktop --size 960x540@2`, then crop with `zoom` and `at`, or `"fit": "whole"`.
- What does the game write on the screen itself ("Your turn", "Round 2")? Decide before the real take: hide it or time around it. Hide with `g.page.addStyleTag`, settings and cookie bars too, and check a still with and without: flashes and blackouts often sit in the same layer.
- `--finger` shows where you touch. Rhythm and tapping games need it.
- Film more than you need: a failure, something from later in the game.
- `--only fall` films only that clip; the way there still runs at the game's speed. `promo-reel/clips.jpg` shows all clips on one picture.
- No useful global? Ask for the game's folder, copy it, add a line that puts the state on `window`, film the copy, and say so.
- If it stops, `promo-reel/stuck.jpg` shows where.

Don't sign in, buy or chat while filming. Every run ends with the hosts the page contacted: `--block count.js,/api/score` keeps a visitor counter or a score list out of it.

## 4. Cut it

Write `promo-reel/reel.json` (every field is explained at the top of `scripts/cut.mjs`), then `node SKILL/scripts/cut.mjs promo-reel/reel.json`, with `--draft` while you try things. Paths in the file count from the file.

A shape that works, not a law:

| Seconds | What |
|---|---|
| 0 to 2 | The strongest moment, already moving, with the first line on it |
| 2 to 8 | What you do in the game, in one unbroken piece, so people get it |
| 8 to 16 | It gets harder, bigger or goes wrong. The turn |
| last 4 | The peak, or a fail that makes one want to try. The game's name is on screen while it happens |

- Captions: three to eight words, one at a time, big. Leave stretches without any. The apps put their buttons right and low.
- Put a caption where the game isn't. Look at a still first: where is the star's head? `y` moves a caption, `"size": 0.6` makes it smaller, `\n` breaks the line, `cut.mjs` prints how far down each one sits.
- The name is in the last caption as people would type it, with where to play in two or three words ("free in your browser", if it is). No end card, no logo hold, no fade to black.
- `zoom` makes the important thing big, `look` takes the game's colours.
- The game's own sound is the default. Too thin, or music licensed only for the game? Ask the user for a track they may use, put it in `music`. Fetch none from the internet.

**A voice** is optional. Offer it only if `ELEVENLABS_API_KEY` is set or the user asks. `scripts/voice.mjs` sends the lines, and only the lines, to ElevenLabs on the user's own credits: say how many characters first. Their own recording is usually better: `"voice": [{ "file": "me.m4a", "at": 0.3 }]`.

## 5. Be the stranger

Open the sheet and the cover. Answer from the pictures, "probably fine" counts as no.

1. First picture, phone size: does something odd or lively show, and is it readable?
2. By second three: would a stranger know what they are waiting for?
3. Is there a stretch of three seconds that teaches nothing? Cut it.
4. Does the middle turn, or just go on?
5. Is the last second the best one, not the tidiest?
6. Is any caption covering the action, too small, or saying what one can see anyway?
7. Would it work the same for a different game? Then it isn't about this one yet.

Fix and cut again, twice at most, then say what is still weak. Give it a harsh score out of ten. You can't hear: ask the user to listen once.

## 6. Hand over

- `reel.mp4`, `reel-cover.jpg`
- a caption for the post: a plain sentence or two, at most three hashtags
- the two spare first lines, for when the first one doesn't catch
- what you would film differently, in a line
- `clips/` and `scripts/` are big and can go

## What this skill never does

It doesn't post, upload, publish, sign in or make accounts, and it doesn't ask for passwords. Its scripts open the address the user gave and nothing else; what the game's own page loads, it loads. The one exception is the optional voice, and only when the user wants it.

## When it doesn't work

- **"graphics" says SwiftShader:** no graphics card. It films correctly, slowly.
- **The page is a frame around the game** (itch.io and others): `--look` lists the frame's address, film that.
- **Game logic in a worker, or video files inside the game:** they keep their own time and may run too fast. Film with the user's screen recorder and hand the file to `cut.mjs` as a clip.
- **No sound:** the game may start it only after a certain tap. Otherwise use `music`.
