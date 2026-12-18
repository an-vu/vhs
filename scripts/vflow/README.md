# vFlow

A lightweight, dependency-free image gallery with angled side cards, looping navigation,
and edge-on transitions for long jumps. Uses native JavaScript modules and Web Animations.

## Use on another page

Copy this folder and `styles/vflow.css`. Serve the page over HTTP (ES modules
do not reliably load when opening an HTML file directly from disk).

```html
<link rel="stylesheet" href="styles/vflow.css">
<div id="gallery"></div>
<script type="module">
  import { createVFlow } from "./scripts/vflow/vflow.js";

  const gallery = createVFlow([
    { src: "images/front.jpg", alt: "Front view" },
    { src: "images/detail.jpg", alt: "Detail view", caption: "The details" },
    { caption: "More images coming soon" }
  ], "Project name", { loop: true, duration: 1000 });

  document.querySelector("#gallery").append(gallery);
  // In a client-rendered app, call gallery.destroy() before discarding it.
</script>
```

Image URLs resolve relative to the page. Omit `src` for a placeholder.
To offer modern formats, add `sources` (rendered as a `<picture>`; `src` stays the fallback):
`{ src: "images/front.jpg", alt: "Front", sources: [{ type: "image/avif", srcset: "images/front-1200.avif 1200w, images/front-1800.avif 1800w", sizes: "846px" }] }`.
At least one entry is required; one image hides navigation.
Each instance has independent state. Navigation requests during movement are ignored,
not queued. A mouse drag can interrupt a glide. Touch and trackpads use native
scroll snap. Mouse release speed projects the stopping point from the last
100 ms of motion. A critically damped spring follows the destination. Long
throws carry intermediate cards through the center edge-on, even across loops. Reduced motion skips scripted coasting and transitions.
When a move finishes, the gallery fires `vflow:settle` (the Work page uses it to
let a phone gallery's side cards rest, `scripts/pages/work.js` restGallery).

## Where to edit

- **settings.js**: duration (milliseconds), loop, layer handoff, perspective,
  dimming, dot widths and how many cards show on each side (2, or
  1 with the second tucked behind; a function lets it change with the screen). The optional third argument overrides
  defaults for one gallery.
- **motion.js**: golden-ratio angle, scale and spacing calculations; edge-on poses.
- **vflow.js**: markup, timeline generation, clicks, keyboard, swipes and lifecycle.
- **styles/vflow.css**: dimensions, corners, shadows, blur and navigation styling.

The default motion is one second with an ease-in/out quadratic curve.
The timeline's inverse calculations depend on that curve; changing the curve also
requires updating those calculations. Dot and image motion share one timeline.

Optional CSS variables: `--bg`, `--fg`, `--muted`, `--light-gray`,
`--image-border`, and `--image-radius`. Each has a fallback.
Override `--gallery-height` on your gallery to change its height.

A `caption` shows under the cards, 12 px, one at a time; the block keeps
the tallest caption's height so the dots never move. Give `.vflow-captions` a
`max-width` to line it up with the page's text. Spacing follows Apple Newsroom's
article galleries: `--gallery-air` (text to picture, and dots to text plus 4 px),
`--caption-gap` and `--dots-gap`, all measured from the picture itself.
