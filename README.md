# Planet Calc

A 3D gravity sandbox for the browser. Launch planets, watch them orbit, crash and tear each other apart, then zoom down to their cities and pick up the people, cars and planes. Works with a mouse and keyboard or on a phone.

Play it at https://cmdr-duckworthy.github.io/planet-calc/

## Controls

| | PC | Phone |
| --- | --- | --- |
| Look around | Drag | Drag with one finger |
| Zoom | Scroll, or + and - | Pinch |
| Choose a planet | Click it | Tap it |
| Move and turn on the ground | WASD or arrows, Q and E | Drag, twist with two fingers |
| Pick up and throw | Drag a person, car or plane and flick | The same with a finger |
| Walk, drive or fly | Click one, then WASD, with E and Q to climb and dive | Tap one, then drag to steer |
| Disasters | Disasters, then click a target. Hold for the laser | The same with a finger |
| New planet | N, then click for an orbit or drag to launch | New planet, then tap or drag |
| Pause, delete, back out, mute | Space, Delete, Esc, M | Buttons |

Your planets are saved in your browser and come back after a reload. Reset starts a fresh system. Menu has challenges and a Share button, which makes a link to your system.

Each kind of world has a climate it is used to. Move it too close to a star or too far away and its cities die out.

## Running it

There is nothing to build. `npm start` serves the folder at http://localhost:8080 and `npm test` checks the physics.

- `js/physics.js`: gravity, collisions and tidal breakup
- `js/planet.js`: planet shapes, colours and ground height
- `js/surface.js`: cities, people, cars and planes
- `js/sound.js`: sound effects, made in code
- `js/goals.js`: challenges
- `js/share.js`: packs a system into a link
- `js/main.js`: camera, input, menus and drawing

`src/` holds the older Python version.
