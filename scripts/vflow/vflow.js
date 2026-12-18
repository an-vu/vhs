import { defaults, ease } from "./settings.js";
import { createMotion } from "./motion.js";

// Images: [{ src: "images/project.jpg", alt: "Description", caption: "Optional caption" }].
// Omit src for a labelled placeholder while preparing the project imagery.
// Optional `sources: [{ type, srcset, sizes }]` offer modern formats; src stays the fallback.
export function createVFlow(images, title = "Project", options = {}) {
  if (!Array.isArray(images) || !images.length) {
    throw new TypeError("vFlow needs at least one image or placeholder.");
  }
  const settings = { ...defaults, ...options };
  const loopEnabled = settings.loop;
  const handoffAt = settings.handoff;
  const { state, wrap, cardOffset, pose, stackRank } = createMotion(images.length, settings);
  const gallery = document.createElement("div");
  gallery.className = "vflow";
  gallery.setAttribute("role", "region");
  gallery.setAttribute("aria-label", `${title} images`);
  const stage = document.createElement("div");
  stage.className = "vflow-stage";
  stage.tabIndex = 0;
  stage.setAttribute("aria-label", "Image gallery. Use left and right arrow keys to browse.");
  let current = 0, position = 0, target = 0, frame = 0, drag = null, suppressClick = false;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let animations = [], lastCurrent = -1;
  const cards = images.map((image, index) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "vflow-card";
    card.setAttribute("aria-label", `Show image ${index + 1}: ${image.alt || image.caption || title}`);
    if (image.src) {
      const picture = document.createElement("picture");
      for (const { type, srcset, sizes } of image.sources || []) {
        const source = document.createElement("source");
        if (type) source.type = type;
        source.srcset = srcset;
        if (sizes) source.sizes = sizes;
        picture.append(source);
      }
      // Set lazy loading before src, or the detached image starts downloading.
      const img = document.createElement("img");
      img.alt = image.alt || "";
      img.loading = "lazy";
      img.decoding = "async";
      img.draggable = false;
      img.src = image.src;
      picture.append(img);
      card.append(picture);
    } else {
      const placeholder = document.createElement("span");
      placeholder.className = "vflow-placeholder";
      placeholder.textContent = image.caption || `Image ${index + 1} coming soon`;
      card.append(placeholder);
    }
    const surface = document.createElement("span");
    surface.className = "vflow-surface";
    surface.append(card.firstElementChild);
    const shade = document.createElement("span");
    shade.className = "vflow-shade";
    shade.setAttribute("aria-hidden", "true");
    surface.append(shade);
    card.append(surface);
    card.tabIndex = -1;
    card.addEventListener("click", () => {
      if (suppressClick) return;
      if (!loopEnabled) { show(index); return; }
      // Follow the clicked card's visible side, including across the loop seam.
      let offset = wrap(index - position);
      if (offset > images.length / 2) offset -= images.length;
      show(Math.round(position + offset));
    });
    stage.append(card);
    return card;
  });
  // The current picture's caption under the cards, like Apple Newsroom's. All the
  // captions share one grid cell, so the block keeps the tallest one's height and
  // the dots never jump. Screen readers hear it through the status line instead.
  const captions = document.createElement("div");
  captions.className = "vflow-captions";
  captions.setAttribute("aria-hidden", "true");
  const captionLines = images.map(image => {
    const line = document.createElement("p");
    line.textContent = image.src ? image.caption || "" : "";
    captions.append(line);
    return line;
  });
  const controls = document.createElement("div");
  controls.className = "vflow-controls";
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", "Choose image");
  const indicators = images.map((image, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", `Show image ${index + 1} of ${images.length}`);
    button.addEventListener("click", () => show(index));
    controls.append(button);
    return button;
  });
  const status = document.createElement("span");
  status.className = "vflow-status";
  status.setAttribute("aria-live", "polite");
  status.setAttribute("aria-atomic", "true");
  controls.hidden = images.length < 2;
  function updateSelection() {
    current = wrap(Math.round(position));
    if (current === lastCurrent) return;
    lastCurrent = current;
    indicators.forEach((button, i) => button.setAttribute("aria-current", String(i === current)));
    cards.forEach((card, i) => card.setAttribute("aria-current", String(i === current)));
    captionLines.forEach((line, i) => line.classList.toggle("is-current", i === current));
  }
  function paint() {
    cards.forEach((card, i) => {
      const state = pose(i, position);
      card.style.transform = state.transform;
      card.style.opacity = state.opacity;
      card.style.zIndex = stackRank(i, position);
      card.firstElementChild.lastElementChild.style.opacity = (1 - state.main) * settings.shadeOpacity;
      card.dataset.depth = state.main > .99 ? "main" : state.near > .99 ? "near" : "outer";
      indicators[i].style.width = `${settings.dotWidth + settings.dotExpansion * state.dot}px`;
    });
    updateSelection();
  }
  // A finished move tells the page ("vflow:settle" on the gallery), so it can
  // react once the cards are still.
  function stop() {
    const moving = gallery.classList.contains("is-moving");
    cancelAnimationFrame(frame);
    frame = 0;
    paint();
    animations.forEach(animation => animation.cancel());
    animations = [];
    gallery.classList.remove("is-moving");
    if (moving) gallery.dispatchEvent(new Event("vflow:settle"));
  }
  function show(index) {
    // Finish the current journey before accepting another navigation request.
    if (frame || scrolling || drag?.horizontal) return;
    if (!loopEnabled) index = wrap(index);
    stop();
    target = index;
    const start = position;
    const distance = Math.abs(target - start);
    const initialPoses = cards.map((card, i) => pose(i, start));
    state.direction = Math.sign(target - start);
    state.journey = { from: start, to: target };
    if (reducedMotion.matches || !distance) {
      position = target = wrap(target);
      state.journey = null;
      paint();
      alignRail();
      announce();
      return;
    }
    // Like Apple's media gallery: easeInOutQuad over settings.duration; dot widths follow the same position.
    const duration = settings.duration;
    const samples = Math.ceil(duration / 16);
    const handoffs = [{ offset: 0, at: start }];
    // Discrete stacking changes on the browser timeline, not per-frame z-index animation.
    for (let step = Math.floor(Math.min(start, target)) - 1; step <= Math.ceil(Math.max(start, target)) + 1; step++) {
      const at = step + (state.direction > 0 ? handoffAt : 1 - handoffAt);
      const progress = (at - start) / (target - start);
      if (progress <= 0 || progress >= 1) continue;
      const offset = progress < .5 ? Math.sqrt(progress / 2) : 1 - Math.sqrt((1 - progress) / 2);
      handoffs.push({ offset, at: at + state.direction * 1e-7 });
    }
    handoffs.push({ offset: 1, at: target });
    handoffs.sort((a, b) => a.offset - b.offset);
    // Sample the exact handoff as well as the regular motion frames.
    const crossings = [];
    if (distance > 1) {
      for (let at = Math.ceil(Math.min(start, target)); at < Math.max(start, target); at++) {
        const progress = (at - start) / (target - start);
        if (progress > 0 && progress < 1) crossings.push(progress < .5
          ? Math.sqrt(progress / 2) : 1 - Math.sqrt((1 - progress) / 2));
      }
    }
    const frameOffsets = [...new Set([
      ...Array.from({ length: samples + 1 }, (_, sample) => sample / samples),
      ...handoffs.map(point => point.offset), ...crossings
    ])].sort((a, b) => a - b);
    gallery.classList.add("is-moving");
    // Compute the journey once. The browser runs transforms and opacity itself.
    cards.forEach((card, i) => {
      const travel = [], shades = [], dots = [];
      const offsets = [...frameOffsets];
      const timeAt = at => {
        const p = (at - start) / (target - start);
        return p < .5 ? Math.sqrt(p / 2) : 1 - Math.sqrt((1 - p) / 2);
      };
      if (loopEnabled && images.length > 2) {
        const low = Math.min(start, target), high = Math.max(start, target);
        for (let k = Math.floor((low - i) / images.length) - 1; k <= Math.ceil((high - i) / images.length) + 1; k++) {
          const seam = i + images.length / 2 + k * images.length;
          for (const delta of [-.12, -1e-6, 1e-6, .12]) {
            const at = seam + delta;
            if (at > low && at < high) offsets.push(timeAt(at));
          }
        }
      }
      // Switch faces at the exact edge-on crossing; do not interpolate through zero degrees.
      if (distance > settings.longJumpThreshold && i !== wrap(Math.round(start)) && i !== wrap(target)) {
        const low = Math.min(start, target), high = Math.max(start, target);
        for (let k = Math.floor((low - i) / images.length); k <= Math.ceil((high - i) / images.length); k++) {
          for (const delta of [-1e-6, 0, 1e-6]) {
            const at = i + k * images.length + delta;
            if (at > low && at < high) offsets.push(timeAt(at));
          }
        }
      }
      offsets.sort((a, b) => a - b);
      let previousOffset;
      for (const offset of [...new Set(offsets)]) {
        const state = offset === 0 ? initialPoses[i] : pose(i, start + (target - start) * ease(offset));
        const spatialOffset = cardOffset(i, start + (target - start) * ease(offset));
        if (previousOffset !== undefined && (Math.abs(spatialOffset - previousOffset) > images.length / 2
          || (distance > settings.longJumpThreshold && i !== wrap(Math.round(start)) && i !== wrap(target)
            && Math.sign(spatialOffset) !== Math.sign(previousOffset)))) {
          // Jump sides while invisible; never interpolate a card through the stack.
          travel[travel.length - 1].easing = "steps(1, end)";
        }
        previousOffset = spatialOffset;
        travel.push({ offset, transform: state.transform, opacity: state.opacity });
        shades.push({ offset, opacity: (1 - state.main) * settings.shadeOpacity });
        // Dot expansion follows fractional gallery position, including wraparound.
        dots.push({ offset, width: `${settings.dotWidth + settings.dotExpansion * state.dot}px` });
      }
      const options = { duration, fill: "forwards", easing: "linear" };
      const stacking = card.animate(handoffs.map(point => ({
        offset: point.offset, zIndex: stackRank(i, point.at), easing: "steps(1, end)"
      })), options);
      animations.push(card.animate(travel, options), indicators[i].animate(dots, options), stacking);
      if (shades.every(keyframe => keyframe.opacity === shades[0].opacity)) {
        card.firstElementChild.lastElementChild.style.opacity = shades[0].opacity;
      } else animations.push(card.firstElementChild.lastElementChild.animate(shades, options));
    });
    const started = document.timeline.currentTime;
    animations.forEach(animation => { animation.startTime = started; });
    function tick() {
      const progress = Math.min(1, (animations[0].currentTime || 0) / duration);
      position = start + (target - start) * ease(progress);
      updateSelection();
      if (progress < 1) frame = requestAnimationFrame(tick);
      else {
        position = target = wrap(target);
        state.journey = null;
        alignRail();
        stop();
        announce();
      }
    }
    frame = requestAnimationFrame(tick);
  }
  function announce() {
    status.textContent = `${current + 1} / ${images.length}${images[current].caption ? `: ${images[current].caption}` : ""}`;
  }
  function measure() {
    const width = stage.clientWidth;
    if (!width) return;
    const nextWidth = cards[0].offsetWidth;
    if (nextWidth === state.cardWidth && nextWidth / width === state.centerFraction) return;
    state.cardWidth = nextWidth;
    state.centerFraction = state.cardWidth / width;
    unit = Math.round(Math.max(96, Math.min(210, nextWidth * .32)));
    rail.style.setProperty("--step", unit + "px");
    if (frame || scrolling) {
      state.journey = null;
      position = target;
      settle();
    } else { alignRail(); paint(); }
  }
  // Warm only galleries approaching the viewport, not every gallery on the page.
  let prepared = false;
  const warmup = new IntersectionObserver(entries => {
    const visible = entries[entries.length - 1].isIntersecting;
    gallery.classList.toggle("is-nearby", visible);
    if (!visible || prepared) return;
    prepared = true;
    gallery.querySelectorAll("img").forEach(img => {
      img.loading = "eager";
      if (img.decode) img.decode().catch(() => { });
    });
  }, { rootMargin: "300px" });
  warmup.observe(stage);
  gallery.addEventListener("keydown", event => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault(); event.stopPropagation();
    if (frame || scrolling || drag?.horizontal) return;
    show(target + step);
    if (controls.contains(event.target)) indicators[wrap(target)].focus({ preventScroll: true });
  });
  // Like the Work dock, let the browser coast and snap touch and trackpad
  // input. Keep the stage sticky so the real card buttons remain tappable.
  const rail = document.createElement("div");
  rail.className = "vflow-rail";
  rail.append(stage);
  const origin = loopEnabled ? 48 : 0;
  const end = loopEnabled ? origin * 2 : images.length - 1;
  for (let i = 0; i <= end && images.length > 1; i++) {
    const stop = document.createElement("span");
    stop.style.left = `calc(var(--step) * ${i})`;
    rail.append(stop);
  }
  let unit = 0, base = 0, aligned = 0, scrolling = false, timer;
  function alignRail() {
    if (!unit || images.length < 2) return;
    // Recenter only at rest, leaving room for another flick in either direction.
    base = loopEnabled ? position - origin : 0;
    aligned = (position - base) * unit;
    rail.scrollLeft = aligned;
  }
  function takeOver() {
    cancelAnimationFrame(frame);
    frame = 0;
    animations.forEach(animation => animation.cancel());
    animations = [];
    state.journey = null;
    velocity = 0;
    lastInput = performance.now();
    target = position;
    gallery.classList.add("is-moving");
  }
  function settle() {
    clearTimeout(timer);
    scrolling = false;
    position = target = wrap(Math.round(position));
    state.direction = 0;
    state.journey = null;
    velocity = 0;
    alignRail();
    stop();
    announce();
  }
  // A critically damped spring follows the native rail or projected mouse
  // stop. Preserve velocity between input events, including during release.
  let previousTime, velocity = 0, lastInput;
  function follow(next) {
    const now = performance.now();
    const tracking = scrolling || drag?.horizontal;
    const elapsed = Math.max(16, now - lastInput);
    const speed = tracking ? (next - target) / elapsed : 0;
    lastInput = now;
    target = loopEnabled ? next : wrap(next);
    // Anticipate a fast throw before release, but only move as far as the
    // actual input. A pause or reversal withdraws the prediction.
    const lead = Math.abs(speed) > .006 ? speed * 240 : 0;
    const to = Math.round(loopEnabled ? target + lead : wrap(target + lead));
    const from = Math.round(position);
    const journey = state.journey;
    if (journey && (to - position) * (journey.to - journey.from) > 0) {
      journey.to = to;
    } else if (Math.abs(to - from) > settings.longJumpThreshold) {
      state.journey = { from, to, swipe: true };
    } else {
      state.journey = null;
    }
    if (frame) return;
    previousTime = performance.now();
    frame = requestAnimationFrame(advance);
  }
  function advance(now) {
    frame = 0;
    const dt = Math.max(0, Math.min(32, now - previousTime)) / 1000;
    previousTime = now;
    const gap = target - position;
    const tracking = scrolling || drag?.horizontal;
    if (tracking && state.journey && now - lastInput > 70) {
      state.journey.to = Math.round(target);
    }
    // Longer throws build more speed but take longer to travel. Solve the
    // spring over elapsed seconds so the curve works at both 60 and 120 Hz.
    const rate = (drag?.horizontal ? 23 : 17) / Math.sqrt(1 + 2 * Math.abs(gap));
    const decay = Math.exp(-rate * dt);
    const drift = (velocity - rate * gap) * dt;
    const remaining = (gap - drift) * decay;
    velocity = (velocity - rate * drift) * decay;
    const arrived = reducedMotion.matches || remaining * gap <= 0 ||
      (Math.abs(remaining) < .002 && Math.abs(velocity) < .05);
    const next = arrived ? target : target - remaining;
    if (arrived) velocity = 0;
    // Keep the same fold while reversing partway through a card. Switching
    // departure and arrival poses mid-turn would make both borders jump.
    if (Number.isInteger(position) || Math.floor(position) !== Math.floor(next)) {
      state.direction = Math.sign(gap);
    }
    position = next;
    if (position === target && !tracking) { settle(); return; }
    paint();
    if (position !== target) frame = requestAnimationFrame(advance);
  }
  function finishScroll() {
    if (!scrolling) return;
    scrolling = false;
    follow(Math.round(target));
  }
  rail.addEventListener("scroll", () => {
    if (!unit || drag?.horizontal) return;
    const next = base + rail.scrollLeft / unit;
    if (!scrolling && Math.abs(rail.scrollLeft - aligned) < 1) return;
    if (!scrolling) takeOver();
    scrolling = true;
    follow(next);
    if (!("onscrollend" in rail)) {
      clearTimeout(timer);
      timer = setTimeout(finishScroll, 180);
    }
  });
  rail.addEventListener("scrollend", finishScroll);

  // Mouse drags use the dock’s last 100 ms of movement to project the stop.
  stage.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || images.length < 2) return;
    suppressClick = false;
    if (event.pointerType === "touch") return;
    const caught = !!frame || scrolling;
    if (caught) {
      scrolling = false;
      clearTimeout(timer);
      rail.scrollLeft = rail.scrollLeft;
      takeOver();
      paint();
    }
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: position,
      horizontal: caught, moves: [[event.timeStamp, event.clientX]] };
    if (caught) {
      suppressClick = true;
      stage.setPointerCapture(event.pointerId);
    }
  });
  stage.addEventListener("pointermove", event => {
    if (event.pointerId !== drag?.id || !unit) return;
    if (!event.buttons) { release(event, true); return; }
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.horizontal) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; }
      if (Math.abs(dx) <= 10 || Math.abs(dx) <= Math.abs(dy)) return;
      drag.horizontal = suppressClick = true;
      stage.setPointerCapture(event.pointerId);
      takeOver();
    }
    const next = drag.from - dx / unit;
    follow(next);
    drag.moves.push([event.timeStamp, event.clientX]);
    while (drag.moves.length > 1 && event.timeStamp - drag.moves[0][0] > 100) drag.moves.shift();
  });
  function release(event, cancelled = false) {
    if (event.pointerId !== drag?.id) return;
    const held = drag;
    drag = null;
    if (!held.horizontal) return;
    const [time, x] = held.moves.find(([t]) => event.timeStamp - t <= 100) || held.moves.at(-1);
    const elapsed = event.timeStamp - time;
    const speed = cancelled || reducedMotion.matches || elapsed > 100 || elapsed <= 0
      ? 0 : (x - event.clientX) / elapsed / unit;
    // Project from the pointer, not the slightly trailing rendered card.
    const momentum = Math.max(-10, Math.min(10, speed * 499));
    follow(Math.round(cancelled ? position : target + momentum));
  }
  stage.addEventListener("pointerup", event => release(event));
  stage.addEventListener("pointercancel", event => release(event, true));
  stage.addEventListener("lostpointercapture", event => release(event, true));
  gallery.append(rail, ...captionLines.some(line => line.textContent) ? [captions] : [], controls, status);
  if (images.length === 1) gallery.classList.add("vflow-single");
  paint();
  const resize = new ResizeObserver(measure);
  resize.observe(stage);
  // Call before removing a gallery in a client-rendered application.
  gallery.destroy = () => {
    stop();
    clearTimeout(timer);
    warmup.disconnect();
    resize.disconnect();
    gallery.remove();
  };
  return gallery;
}
