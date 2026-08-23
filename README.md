# Wreck Ramp

Hold the gas. Ride junk over ramps. Go as far as you can without flipping.

Flip or roof-plant = wreck.

## Run

Serve the folder (needed only if a browser blocks `file://` modules; this build uses plain scripts, so **opening `index.html` directly also works**):

```bash
cd wreck-ramp
python3 -m http.server 8080
```

Then open `http://localhost:8080/` or open `index.html` in a browser.

Offline: Matter.js is vendored at `vendor/matter.min.js` (matter-js 0.20.0). No network required.

## Controls

- **Hold** mouse button, touch, or **Space** to gas
- **Release** to coast
- After a wreck: **Retry** (or Space / R) starts a new run immediately
- **Watch Ad · Continue** — at most **once per run**; fake 1.5s overlay, then revive upright

## Stack

Vanilla HTML5 Canvas + Matter.js only. No Unity, Phaser, React, or backend.

## Rewarded continue (CrazyGames)

`offerRewardedContinue()` in `js/game.js` is a **stub**. Plug CrazyGames Rewarded in that function (commented in source).

**Hard cap: 1 rewarded video per run.** After it is used, the wreck screen is Retry-only.

## KPI placeholders

Track after launch — do not invent numbers:

| KPI | Placeholder |
| --- | --- |
| Session length | _TBD_ |
| D1 retention | _TBD_ |
| Revenue per 1000 plays | _TBD_ |

## Out of scope

Multiplayer, Discord, real ads, IAP, skins, Unity, analytics, backend.
