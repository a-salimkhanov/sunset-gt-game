<img src="assets/icon.svg" width="64" height="64" alt="">

# Sunset GT

[По-русски](README.ru.md)

A 3D racing game for the browser in the spirit of the driving games of the late nineties. Eight made-up cars, three
tracks: Amber Pass, a mountain road at sunset; Neon Bay, a city at night after the rain; Birch Hollow, gravel through
autumn woods. In a quick race any car goes straight to the grid. In a free drive the ghost of your best lap drives along, and
the gap to it stands over the road. In the career you start with 10,000 credits and a used car, and there are races, tuning,
licences and a dream for half a million.

![Amber Pass, Neon Bay and Birch Hollow](assets/screens.jpg)

It is written in TypeScript with [three.js](https://threejs.org). The physics, the sound and the music are made in code,
and the car models come from Blender scripts in this repository. It speaks English, Russian, Azerbaijani and Turkish,
and it runs on phones.

## Run it

You need [Node.js](https://nodejs.org) 22.13 or newer.

```
npm install
npm run dev        # http://localhost:5180
```

| Key | Gamepad | What it does |
|---|---|---|
| WASD or arrows | left stick, RT, LT | steering, gas, brake and reverse |
| Space | RB | handbrake |
| C | Y | camera behind the car or on the bonnet |
| R | Back | back on the track |
| Backspace | | back to the start |
| G | | automatic or manual gearbox |
| E, Q | B, X | gear up, gear down |
| T | | traction control |
| P | | replay |
| M, Shift+M | | sound, music only |
| F | | modern picture or "1999" |
| Esc | Start | menu, and pause on the road |

You can change the keys in Settings. On a phone, hold it on its side and turn it like a steering wheel; gas and brake are
pedals on the screen. Your progress is saved in the browser, and Settings can write it to a file and read it back. Where the
game runs with [accounts](#accounts-and-times-optional), you can also sign in and go on with it on another device.

## Make your own version

You are welcome to: other roads, other cars, your own city, your own language.

1. Fork this repository and clone your fork.
2. Run it, change it, and run `npm test` (a few minutes) and `npm run build` before you publish.
3. Give your version its own name, so that nobody takes it for the original.

Where things are:

| Folder | What is in it |
|---|---|
| `src/data/cars`, `src/data/tracks` | the cars and the tracks |
| `src/i18n` | the texts, one file for each language |
| `src/career` | money, races, licences, tuning |
| `src/sim`, `src/ai` | how the cars drive, and the rivals |
| `src/track`, `src/render`, `src/audio` | the road with everything around it, the picture, the sound |
| `src/net`, `worker` | accounts, saves in the cloud and lap times: the game's side and the server |
| `tools/blender` | the scripts that build the car models (`npm run models`, needs Blender) |

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how it all fits together. It is in Russian; an AI assistant reads it
well and can translate it for you.

More commands: `npm run report` (figures for every car and a lap of the autopilot), `npm run medals` (medal times),
`npm run economy` (the pace of the career), `npm run sound` (figures for the sounds), `npm run pace` (the lap times below
which the server believes nobody).

## Put it online

`npm run build` writes a plain website to `dist/`, and any host for static files will do.

`npm run deploy` is one ready-made way: it publishes the game to your own Cloudflare account behind a shared login. Until
you set the login, nobody gets in. Choose a name first; [wrangler.jsonc](wrangler.jsonc) says how.

### Accounts and times (optional)

The same Worker can let players sign in with Google. Then their progress follows them to other devices, and their best laps
go on a board for every track. Nobody has to sign in, and without this setup the game shows nothing of it.

It needs a D1 database, which Cloudflare's free plan includes, and an OAuth client from the Google Cloud console.
[wrangler.jsonc](wrangler.jsonc) lists the steps: create the database, apply the migrations from
[worker/migrations](worker/migrations), set the secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and deploy. The
redirect URI for Google is `https://<your address>/api/auth/callback`.

The server keeps the number Google gives each player, the nickname they chose, their progress and their best laps. It never
stores a name, an email address or a photo from Google. A player can erase everything on the Account screen. If you run it
for other people, telling them about this is up to you.

## Licence

Copyright (C) 2026–2027 [Anar Salimkhanov](https://github.com/a-salimkhanov) and
[Hasan Salimkhanov](https://github.com/hasanbaku7).

Sunset GT is free software under the [GNU General Public License, version 3](LICENSE). In short, and the licence is what
counts:

- You may play it, change it and publish your own version, for money too.
- If you publish a version, publish its source code under the same licence, and say that you changed it.
- Keep the licence and the names of the authors above.
- There is no warranty.

Work by others:

- The font Sofia Sans Extra Condensed, and the letter ə made from it in [src/ui/fonts](src/ui/fonts), are under the
  [SIL Open Font License 1.1](src/ui/fonts/OFL.txt).
- [three.js](https://github.com/mrdoob/three.js) is under the MIT licence, and
  [Delaunator](https://github.com/mapbox/delaunator) under the ISC licence.

The cars, their makers and the tracks are made up.

Created in [T3 Code](https://t3.codes).
