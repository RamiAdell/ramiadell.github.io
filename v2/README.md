# Inside the backend

The portfolio at https://ramiadel.com/v2/. Plain HTML, CSS and JavaScript modules, no framework and no build step for the page. Only the 3D model is built.

```
index.html          all text a recruiter or search engine needs
css/                base.css has the colors, type and shared parts, then one file per section
js/main.js          navigation, entrances, loading the sections one after another
js/core/            helpers, the shared animation loop, the diagram drawer, the 3D scene driver
js/data/            the content of the interactive parts
js/sections/        one module per section
saql/               the 3D model: C++ source, renderer, viewer, tests
fonts/              with their license in OFL.txt
```

To run it, serve the repository root with any static web server, for example `npx http-server`, and open `/v2/`. Opening `index.html` directly does not work, because browsers do not load modules from `file://`.

## Changing content

| What | Where |
| --- | --- |
| Texts, projects, experience, contact details | `index.html` |
| Project drawings | `js/data/projects.js` |
| Requests and components of the 3D model | `js/data/system.js` |
| Tools and where they were used | `js/data/toolbox.js` |

The page is short on purpose: a project gets three bullets, a job gets one sentence. Each project is a `<section class="sheet">` in `index.html` plus a drawing in `js/data/projects.js`, and the tabs are made from those sections.

## The 3D model

Built with [SAQL](https://github.com/Pythonation/saql-3d-stores) (MIT, see `saql/LICENSE`). `saql/product.cpp` describes the geometry. One C++ program bakes its light, another renders the stills, and `saql/engine/viewer.js` draws the same mesh live in WebGL 2. No picture on the site comes from anywhere else.

```
cd saql
python build.py     geometry, baked light, stills, scene.js     needs a C++17 compiler (CXX) and Pillow
python audit.py     every picture traces back to a render, nothing is stale
python verify.py    browser journey at 1440 and 390 px, and without WebGL     needs Playwright and a GPU
```

| Asset | Used for |
| --- | --- |
| `generated/scene.js`, `anchors.js` | the live model and the position of its labels |
| `generated/hero.webp` | first screen while loading, and instead of the model without WebGL 2 |
| `generated/gateway.webp` | the same for the contact section |
| `generated/og.png`, `icon.png` | link previews, browser tab |

`generated/build.json` records the hash of every source and picture, `saql/views.json` the camera of each still.

## Behavior worth knowing

- Loops stop when their section is off screen, when the tab is hidden, and with the "Pause motion" switch in the footer.
- With `prefers-reduced-motion` nothing moves by itself. Every diagram shows a finished state and the controls still work.
- Without WebGL 2 the C++ still takes the model's place and everything else works.
- The contact form posts to Formspree. If that fails, the text stays and an email link appears.
- Without JavaScript the project tabs become a plain list and all text stays readable.
