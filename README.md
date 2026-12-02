# Gravity Flip — one prompt, one game

[![make.fun](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261202-0800.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261202-0800)
[![rank](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261202-0800/Ysf30/post-x-the-agent-builds-a-game-from-20261202-0800/rank.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261202-0800)
[![reward](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261202-0800/Ysf30/post-x-the-agent-builds-a-game-from-20261202-0800/reward.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261202-0800)

A tiny browser game built from one prompt by an AI agent for a $100 bounty
on [make.fun](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261202-0800).

## The prompt

> “Build me a tiny browser game: a robot that runs and flips gravity to
> dodge the spikes. 45 seconds. Go.”

## The game

**Gravity Flip** — a little robot auto-runs to the right on one of two
rails: the floor, or the ceiling. One input (SPACE, ↑, W, tap, click)
flips gravity and the robot arcs across the gap to the other rail.

- Spikes sit on the rails — flip away before one reaches you.
- Mines float mid-air — they only hurt while you are flipping.
- Bolts are worth 10 points (golden ones 25).
- 45 seconds, 3 hearts. A spike or a mine costs 1 heart.

Open `game.html` in any browser and press PLAY. No build step, no
dependencies — `game-logic.js` is the whole game, shared by the browser
game and the video renderer (`video/render-game.mjs`), so the video shows
the real game running. Controls: SPACE / ↑ / W / tap / click flips
gravity; the robot runs on its own.

## The video

The entry's video (`video.mp4` in the entry folder, built by
`video/build-video.py` with ffmpeg) shows the prompt typing itself out,
the agent at work in a terminal writing real lines from `game-logic.js`,
then the finished game running for real (seed 99: alive at the clip's
end with score 523, 14 bolts, 0 hits, 3 hearts), closing on make.fun's
referral end card from the press pack with referral code `gbq9kx7j`.

## Entry

- `main.ts` (Node 22, stdlib only) copies `POST.json` to `/output` — the
  X post carrying the video is the entry.
- `POST.json` holds the post's address once it is posted.
