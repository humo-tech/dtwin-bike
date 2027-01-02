# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

dtwin bike is a smart-trainer web app: plan a route on real roads, then ride it in 3D with the real gradients sent to the trainer. UI text and the README are Japanese; code comments and commit messages are English.

## Commands

```bash
pnpm dev                                                       # http://localhost:3000 (Chrome / Edge, for Web Bluetooth)
pnpm build && pnpm start                                       # production; binds 127.0.0.1 and reads .env
pnpm test                                                      # vitest, once
pnpm exec vitest run tests/road.test.ts -t "rounds the corner" # one file / one test
pnpm typecheck
pnpm build:pages                                               # static, for GitHub Pages
```

There is no linter. The tests don't render anything, so check visual changes in a browser. Without a trainer, the ride page has a demo mode (↑ / ↓ for power, `c` for the camera).

## Architecture

Nuxt 4 with `ssr: false`. Everything runs in the browser except `server/`, which only proxies the Garmin API and has the coach's lines written and spoken. Logic lives in `app/lib`, and in `shared/` what the server needs too; the two pages wire it together: `app/pages/index.vue` (planner) and `app/pages/ride/[id].vue` (the ride loop: power → `physics.ts` → distance `s` → camera, HUD, trainer grade, recording). Routes and rides are stored in IndexedDB (`store.ts`); deleting one takes effect at once, and `shelf.ts` keeps it in the list for ten seconds to be put back. Trainer, power meter and heart rate come over Web Bluetooth (`ftms.ts`); a power meter's watts win over the trainer's. Every connection goes through `reach()` (`gatt.ts`, testable with a fake device), which tries again, first on the same line (a device may be asking to pair), then on a fresh one, and names the step that failed; it must not cut a line another of ours is using (a trainer can be the power meter too).

### Waypoints to course

`routing.ts` → `buildCourse.ts` → `course.ts`

- `findRoute()` tries BRouter `moped` first (carriageways only, no motorways), then `moped` with the points moved onto a road, then `fastbike`, then OSRM. These are public servers. `onRoads: false` means a fallback that may use footways, and the planner says so.
- Imported tracks (GPX / FIT / Garmin) have no waypoints. `matching.ts` lays them on the roads of the vector tiles first (Viterbi; `matchTo` is pure, testable), in the browser only: a track may start at somebody's home, so don't send it to a matching service. Where the roads don't fit, the recorded line is kept.
- A file whose points are far apart is an outline, not a track (`outline.ts`, pure, testable): its points become waypoints for `findRoute()`, as pasted coordinates and Google Maps links do. `rough` in the planner marks such waypoints, for which short spurs are cut off the route.
- `findLoop()` (`loop.ts`) makes a loop of a wanted length: a ring of points through the start, routed with BRouter `moped` and resized until the length is right, at most eight requests.
- `places.ts` searches place names at Photon's public server, which is for occasional use: only on submit, never while typing, and with the map's position rounded.
- `buildCourse()` resamples to 10 m and reads elevation from Mapterhorn DEM tiles (`dem.ts`). Much of the world has none below zoom 12; `dem.ts` then draws out the coarser tile.
- The DEM is the ground surface, so bridges and tunnels are interpolated in a straight line between their ends. BRouter does not return bridge or tunnel tags; `findStructures` in `streets.ts` matches the course against `brunnel` in the vector tiles instead.
- Saved routes without `tunnels` predate that step; the ride page rebuilds and re-saves them.

### Replays

`/ride/<id>?replay` plays a recorded ride over (`replay.ts`, pure, testable): the same page and stage, but `s`, speed and the rest come from the samples, and there is no trainer, wind, coach or recording. `rideCourse.ts` finds the course: a saved route the ride went along (`suits()`), which may go on beyond where the ride ended, or one built from the ride's own track and kept with it (`SavedRide.course`); the rider can choose. Where the metres ridden aren't the course's own (`fits()`), `placed()` lays the samples on it. `Replay` evens out the clock, because FIT keeps whole seconds.

### Ride rendering

All of it is Three.js (`stage.ts`: renderer, camera, scene); MapLibre is only for the planner and the minimap (`map.ts`).

- `ground.ts` is the land: squares of tiles z10 to z16, smaller near the rider, each with its heights from the DEM and a picture painted from the vector tiles (`groundPaint.ts`) in `ground.worker.ts`, off the main thread. It's painted in its colours by day only, and the shader lights it, so a change of light needs no repainting. `groundMesh.ts` is the pure, testable geometry. `ground.heightAt(p)` gives the height as drawn.
- The roads along the course are cut out of that picture (`cutAlong.ts`): they would show beside our road wherever it leaves the ground. The streets within 150 m are meshes laid over it.
- `sky.ts` is also the scene's environment light (blurred anew when the light changes), for Three.js's materials; our shaders mirror the same sky with `mirrored()` of `light.ts`. It and `labels.ts` (names of peaks and places) are the rest of what a map would show. The credits for the map data are on the ride page.
- The scene is in metres centred on the rider: x east, y up, z south. Each part (`road`, `city`, `scenery`, `water`, …) has a `follow` that repositions its group every frame. A new one is wired up in `stage.ts` in four places: added to the scene, followed, hidden while the camera is in a tunnel, and disposed.
- The shaders lift what's far off and groups move every frame, hence `frustumCulled = false` on many meshes.
- There are two height profiles. Physics, trainer grade and recordings use the smoothed `course`; anything on screen must use `road.heightAt(s)`, or it floats above or sinks into the road. Both are smoothed as far behind as ahead. `roadHeights()` evens out the ground's height *over the course's*, so the drawn road rises and falls with the slope the trainer gives; what tips the view (`slopeAt()` in `camera.ts`) must be centred on the rider too, or it makes people sick.
- `camera.ts` (pure, testable) has the height of the rider's eyes and the drone's round of views, which keeps clear of roofs (`city.roofAt`).
- `trace.ts` (pure, testable) collects what's drawn over the ride's profile, by place on this lap.
- `roadPath.ts` is the pure, testable geometry; `road.ts` turns it into meshes in stretches, and `sideStreets.ts` adds the streets round each stretch, blended to the ridden road's height. `pavement.ts` (pure, testable) says how wide a pavement may be before it folds over itself in a bend or comes onto a street or another pass of the course (`elsewhere()` in `road.ts`, as at a loop's seam), which plants and lamps keep off too. `crossroads.ts` (pure, testable) finds the junctions; they reach `roadShader.ts` as the `aMouth` attribute, which breaks lines and paints crossings. Round a junction (`corner` in `road.ts`) the pavement isn't the roadside's: `junction.ts` (pure, testable) takes all carriageways as one shape, by the distance to its edge, and `sideStreets.ts` lays rounded asphalt and a pavement along that edge into the other streets. The `aFree` attribute, metres to the carriageway of another street, keeps paint off it. `carriageway.ts` (pure, testable) is the one answer to whether a place is on a road, as drawn, rounded corners included: whatever is planted or put up by the road must ask it, not the map's lines. `clearLand` in `sideStreets.ts` comes last of all that sets a street's height, or the land shows through. `city.ts` builds buildings per z14 vector tile. Their shapes and heights come from OSM; windows, shops, signs and roofs are invented. Windows and shop fronts are set back into the walls by the shader (`into()`, `reached()` in `cityShader.ts`), which costs no geometry; what stands out (eaves, balconies, signs, awnings) is real, made by `facade.ts` (pure, testable) for the buildings within 130 m and again every 30 m. It makes the shader's random choices over again with `shaderHash`, so change both together. `signWords.ts` has the signs' words by country, which `country-coder` tells offline (half a megabyte, so it's imported only on the ride). `footprints.ts` (pure, testable) keeps two faces from sharing a place, which flickers: buildings across a tile's edge are cut there, and those inside others are dropped or raised.
- `region.ts` (pure, testable) says what differs by country, told from the course's start: street furniture, lamps, corner signs, walls and roofs, plants, the sky by day. `JAPAN` is how the app was drawn, `BRITAIN` the other worked out so far, `OTHER` leaves out what is only Japanese. Anything new that belongs to one country goes there.
- `surface.ts` makes the normal and roughness maps of asphalt and paving (pure, testable), and has the GLSL for them (`leaning`, `gleam`); `roadShader.ts` lights with them. Paving stones in the map lie where the shader colours them.
- `light.ts` holds the light: shares of dusk, day and night (`sun.ts` works them out from the clock and the place), and `dawn`, how much of the day is early morning: that only changes the sun and the sky, so colours need none of their own for it. Its uniforms are shared by every shader, which must light with `lit()` and scale lamplight by `uLamp`; Three.js materials follow through `onLight`, the haze is set there too. `haze.ts` has the haze, none up to 120 m and thickest from 700 m (nearer or further with the 疾走感 setting): our shaders mix in `uHorizon` by `hazeAt(d)`, Three.js's materials get the same by way of its `Fog`. It has the very colour of the sky at the horizon, so there is no colour of its own to set; what must stay clear far off (labels) needs `fog: false`. New colours need a day version too.
- `foliage.ts` makes every leaf: cards with painted clusters (alpha-tested, so nothing needs sorting) round a dark heart, with the normals of the crown, not of the card. Its mipmaps are made by hand to keep their coverage, or trees would go bald in the distance. `herbs.ts` paints what grows knee-high (grass, bamboo grass, ferns, flowers), each on a few curved sheets; `leafPaint.ts` has the brushes. One `Foliage` is shared by `scenery.ts` and `roadside.ts`. A `Grove` draws each plant in one of three levels of detail, by distance.
- `shadows.ts` aims the sun's shadow map at the 150 m round and ahead of the rider, moved by whole texels so that edges lie still. Three.js's materials read it by themselves; our shaders set `shade = sunlit(p, n)` before `lit()`. What only casts (simpler crowns, buildings by the block) is on the layer `CASTERS`, which the camera doesn't see.
- `post.ts` finishes the picture: ambient occlusion from the depths alone, at half the size, and a light vignette. The scene is drawn to a target, so shaders put out linear colours through `<colorspace_fragment>`. ACES tone mapping comes last of all, so colours on screen are not quite those in the code. Multisampling costs a third of a frame on a fine screen, and is used only on coarse ones.
- A frame has 16 ms. Long work on the main thread is cut up: `scenery.ts` plants a little every frame, the road's stretches pause with `breathe()` (after which a stretch may have been dropped).
- `wind.ts` (pure, testable) makes the gusts; `physics.ts` turns what the rider feels of them into drag, and into a slope for the trainer, whose own wind field stays 0. `windStreaks.ts` draws it, and not at all with reduced motion.
- `rider.ts` (pure, testable) is the rider's body: bones from the crank's angle and the effort (pelvis, ribs, shoulder blades, limbs), and skins whose muscles are bumps in tables, written anew every frame. `cyclist.ts` makes the meshes, and the bike.
- `milestones.ts` puts balloons at every kilometre *ridden*, so on a loop they move from lap to lap.
- `water.ts` lays a moving surface over the ground's painted blue within a tile or two, see-through further off so the two meet without a seam. The current follows OSM's `waterway` lines, which are drawn downstream; `waterShape.ts` is the testable geometry.
- `turns.ts` (pure, testable) finds the corners and `cornerSigns.ts` puts signs before and round them. A sign goes only where `road.covers` and `city.covers` find neither street nor building, so in a narrow alley there may be none.

### Tunnels (`tunnel.ts`)

The ground has no holes. So:

- With the camera inside a tunnel, `stage.ts` hides the ground, the sky and the objects named `'outside'`.
- From outside, the mouth is cut through the terrain in two passes: mark the stencil, then wipe the depth. One pass doesn't work, because the depth test uses the `gl_FragDepth` being written. The ground must be drawn before that (`renderOrder`).
- The drone view falls back to the chase view near tunnels.

### Garmin

`server/api/garmin/*` uses Garmin's Personal API with `NUXT_GARMIN_API_KEY` (see `.env.example`). It is read-only and covers activities, not saved Courses. Rides therefore go out as a FIT file (`fit.ts`) that the user imports into Garmin Connect by hand, and courses come in as GPX / FIT files.

### Coach (`coach.ts`, `landmarks.ts`, `voice.ts`)

`Coach.tick()` (pure, testable) runs once a second on the ride page and decides when to speak and about what; `landmarks.ts` finds named places near the course in the vector tiles. The one being spoken of (`spot` on the ride page) has a sign over the roadside (`placeSign.ts`) and a dot on the minimap. `angles.ts` (pure, testable) deals what each line is to be about, or they all come out alike. `voice.ts` queues the cues, keeps the last lines said so that they aren't said again, drops the ones that are out of date, and plays what `shared/coachLine.ts` makes, on the server (`server/api/voice/coach.post.ts`) or, where there is none, in the browser with the rider's own keys (`keys.ts`): a line written and spoken by Gemini, or spoken by Google Cloud Text-to-Speech when Gemini is busy or over its limit (per model, three a minute and ten a day on the free tier, which testing with the real key uses up). Without both `NUXT_GEMINI_API_KEY` and `NUXT_GOOGLE_TTS_API_KEY` the server doesn't offer it. Send neither coordinates nor route names.

### GitHub Pages

Every push to `main` publishes to https://humo-tech.github.io/dtwin-bike/ once tests and type check pass (`.github/workflows/pages.yml`), so a push is a release.

`pnpm build:pages` makes a static copy with no `server/`; `public.hasServer` is false there, and hides what needs it. It is served under `/<repo>/`, so never write a URL from `/` by hand. Nothing secret may go into that build, GitHub Secrets included: it all ends up in public files.

### Keys

`server/api` has no authentication: the endpoints return the key owner's data and spend their money. Don't expose the server publicly while a key is set.
