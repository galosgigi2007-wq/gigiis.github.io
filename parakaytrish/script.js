// Fade the page in once everything has loaded
window.addEventListener("load", () => {
  document.body.classList.add("loaded");
});

/**
 * Vanilla-JS port of "DriftWall" (React Bits, DriftWall-JS-CSS variant).
 * Original: https://reactbits.dev/components/drift-wall
 * Ported since this project has no React/build step — same drift math,
 * pointer-parallax easing, and hover-lift/pause behavior as the source.
 *
 * container: element with class "drift-wall" containing a
 *            ".drift-wall__plane" child (columns/tracks are built here).
 * options: { items, columns, tileWidth, tileHeight, gap, radius, tilt,
 *            turn, roll, perspective, depth, speed, direction, variance,
 *            parallax, pauseOnHover, lift, fade, dim, grayscale, overlayColor }
 */
function initDriftWall(container, options) {
  const cfg = Object.assign(
    {
      items: [],
      columns: 5,
      tileWidth: 200,
      tileHeight: 132,
      gap: 18,
      radius: 14,
      tilt: 16,
      turn: -14,
      roll: 0,
      perspective: 1200,
      depth: 120,
      speed: 42,
      direction: "up",
      variance: 0.45,
      parallax: 0.6,
      pauseOnHover: false,
      lift: 64,
      fade: 0.6,
      dim: 0.55,
      grayscale: false,
      overlayColor: "#060010"
    },
    options
  );

  const plane = container.querySelector(".drift-wall__plane");
  if (!plane || !cfg.items.length) return;

  // ---- CSS custom properties (mirrors cssVars in the source component) ----
  container.style.setProperty("--dw-tile-w", cfg.tileWidth + "px");
  container.style.setProperty("--dw-tile-h", cfg.tileHeight + "px");
  container.style.setProperty("--dw-gap", cfg.gap + "px");
  container.style.setProperty("--dw-radius", cfg.radius + "px");
  container.style.setProperty("--dw-perspective", cfg.perspective + "px");
  container.style.setProperty("--dw-lift", cfg.lift + "px");
  container.style.setProperty("--dw-dim", String(cfg.dim));
  container.style.setProperty("--dw-gray", cfg.grayscale ? "1" : "0");
  container.style.setProperty("--dw-overlay", cfg.overlayColor);
  container.style.setProperty("--dw-edge", Math.max(0, (1 - cfg.fade) * 100) + "%");

  // ---- Distribute items into columns ----
  // When there are at least as many columns as photos (the usual case,
  // since we size columns to guarantee full-width coverage), give every
  // column exactly one photo, cycling through the set — this keeps
  // variety across the extra columns instead of repeating one photo.
  const columnItems = Array.from({ length: cfg.columns }, () => []);
  if (cfg.columns >= cfg.items.length) {
    for (let c = 0; c < cfg.columns; c++) {
      columnItems[c] = [cfg.items[c % cfg.items.length]];
    }
  } else {
    cfg.items.forEach((item, i) => columnItems[i % cfg.columns].push(item));
  }

  const unit = cfg.tileHeight + cfg.gap;
  const containerHeight = container.getBoundingClientRect().height || 600;

  function buildTile(item, id, colIndex) {
    const isLink = !!item.href;
    const tile = document.createElement(isLink ? "a" : "div");
    tile.className = "drift-wall__tile";
    tile.dataset.tileId = id;
    tile.dataset.col = String(colIndex);
    if (isLink) {
      tile.href = item.href;
      tile.target = "_blank";
      tile.rel = "noreferrer noopener";
    } else {
      tile.tabIndex = 0;
      tile.setAttribute("role", "button");
      tile.setAttribute("aria-label", item.title || "tile");
    }

    const inner = document.createElement("span");
    inner.className = "drift-wall__inner";

    const img = document.createElement("img");
    img.src = item.image;
    img.alt = item.title || "";
    img.loading = "lazy";
    img.decoding = "async";
    img.draggable = false;

    const overlay = document.createElement("span");
    overlay.className = "drift-wall__overlay";
    overlay.setAttribute("aria-hidden", "true");

    inner.appendChild(img);
    inner.appendChild(overlay);
    tile.appendChild(inner);

    tile.addEventListener("focus", () => activate(id, colIndex));
    tile.addEventListener("blur", release);

    return tile;
  }

  const tracks = [];
  const colMeta = [];

  columnItems.forEach((col, c) => {
    const copyHeight = Math.max(unit, col.length * unit);
    const copies = Math.max(2, Math.ceil((containerHeight * 1.6) / copyHeight) + 1);
    colMeta.push({ copyHeight, copies });

    const colEl = document.createElement("div");
    colEl.className = "drift-wall__col";

    const track = document.createElement("div");
    track.className = "drift-wall__track";

    for (let copy = 0; copy < copies; copy++) {
      col.forEach((item, itemIndex) => {
        track.appendChild(buildTile(item, `${c}-${copy}-${itemIndex}`, c));
      });
    }

    colEl.appendChild(track);
    plane.appendChild(colEl);
    tracks.push(track);
  });

  // Note: .drift-wall__plane is display:flex/flex-direction:row, so the
  // columns already sit flush against each other in source order — no
  // extra per-column horizontal offset is needed (adding one here would
  // double the spacing and reopen the gaps between columns).

  // ---- Per-column drift velocity (mirrors columnFactor + baseVelocities) ----
  function columnFactor(index, variance) {
    const pseudo = ((index * 0.6180339887 + 0.35) % 1) * 2 - 1;
    return 1 + variance * pseudo;
  }
  const dirSign = cfg.direction === "up" ? 1 : -1;
  const baseVelocities = columnItems.map((_, c) => {
    const altSign = c % 2 === 0 ? 1 : -1;
    return cfg.speed * columnFactor(c, cfg.variance) * dirSign * altSign;
  });

  const offsets = colMeta.map((meta, c) => meta.copyHeight * ((c * 0.37) % 1));
  const velocities = columnItems.map(() => 0);

  let activeId = null;
  let activeTileEl = null;
  let hoveredCol = -1;
  let wallHovered = false;
  const pointer = { x: 0, y: 0 };
  const pointerDamped = { x: 0, y: 0 };
  let lastTs = null;

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function activate(id, colIndex) {
    if (activeTileEl) activeTileEl.classList.remove("is-active");
    activeId = id;
    hoveredCol = colIndex;
    activeTileEl = container.querySelector(`[data-tile-id="${id}"]`);
    if (activeTileEl) activeTileEl.classList.add("is-active");
  }
  function release() {
    if (activeTileEl) activeTileEl.classList.remove("is-active");
    activeId = null;
    activeTileEl = null;
    hoveredCol = -1;
  }

  function applyPlaneTransform(px, py) {
    plane.style.transform =
      `translate(-50%, -50%) scale(1.18) ` +
      `rotateX(${cfg.tilt + py}deg) rotateY(${cfg.turn + px}deg) rotateZ(${cfg.roll}deg) ` +
      `translateZ(${-cfg.depth}px)`;
  }

  container.addEventListener("pointermove", (e) => {
    const rect = container.getBoundingClientRect();
    if (cfg.parallax > 0 && !reduceMotion) {
      pointer.x = (e.clientX - rect.left) / rect.width - 0.5;
      pointer.y = (e.clientY - rect.top) / rect.height - 0.5;
    }
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const tile = hit && hit.closest ? hit.closest("[data-tile-id]") : null;
    if (!tile) return;
    const id = tile.dataset.tileId;
    if (id === activeId) return;
    activate(id, Number(tile.dataset.col));
  });
  container.addEventListener("pointerenter", () => {
    wallHovered = true;
  });
  container.addEventListener("pointerleave", () => {
    wallHovered = false;
    pointer.x = 0;
    pointer.y = 0;
    release();
  });

  function step(ts) {
    if (lastTs === null) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0, ts - lastTs) / 1000);
    lastTs = ts;

    const maxTilt = cfg.parallax * 8;
    const targetX = pointer.x * maxTilt;
    const targetY = -pointer.y * maxTilt;
    const damp = 1 - Math.exp(-dt / 0.12);
    pointerDamped.x += (targetX - pointerDamped.x) * damp;
    pointerDamped.y += (targetY - pointerDamped.y) * damp;
    applyPlaneTransform(pointerDamped.x, pointerDamped.y);

    if (!reduceMotion) {
      for (let c = 0; c < tracks.length; c++) {
        const meta = colMeta[c];
        if (!meta) continue;
        const paused = wallHovered && cfg.pauseOnHover;
        const factor = paused || hoveredCol === c ? 0 : 1;
        const target = baseVelocities[c] * factor;

        const ease = 1 - Math.exp(-dt / (target === 0 ? 0.16 : 0.28));
        velocities[c] += (target - velocities[c]) * ease;
        let next = offsets[c] + velocities[c] * dt;
        next = ((next % meta.copyHeight) + meta.copyHeight) % meta.copyHeight;
        offsets[c] = next;

        tracks[c].style.transform = `translate3d(0, ${-next}px, 0)`;
      }
    } else {
      for (let c = 0; c < tracks.length; c++) {
        const meta = colMeta[c];
        if (meta) tracks[c].style.transform = `translate3d(0, ${-offsets[c]}px, 0)`;
      }
    }

    requestAnimationFrame(step);
  }

  requestAnimationFrame(step);
}

document.addEventListener("DOMContentLoaded", () => {
  // ---------- 3D carousel (Gallery page) ----------
  const container = document.querySelector(".carousel-container");
  if (container) {
    const items = container.querySelectorAll("video, img");
    const total = items.length;
    items.forEach((item, i) => {
      const angle = (360 / total) * i;
      item.style.transform = `rotateY(${angle}deg) translateZ(300px)`;
    });
  }

  // ---------- Scroll-reveal for grids (Memories / Reasons pages) ----------
  const revealTargets = document.querySelectorAll(".memories-grid figure, .story-line");
  revealTargets.forEach((el) => el.classList.add("reveal"));

  if ("IntersectionObserver" in window && revealTargets.length) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1 }
    );
    revealTargets.forEach((el) => observer.observe(el));
  } else {
    revealTargets.forEach((el) => el.classList.add("is-visible"));
  }

  // ---------- Drift wall (Memories page) ----------
  const driftWallEl = document.getElementById("memories-wall");
  if (driftWallEl) {
    const images = (driftWallEl.dataset.images || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    if (images.length) {
      const tileWidth = 230;
      const gap = 0;
      // The plane is scaled up and rotated (scale 1.18, turn -9deg), which
      // exposes extra width at the edges — pad the column count generously
      // so the wall still fully covers the screen after that transform,
      // then cycle through the photos to fill every column.
      const wallWidth = driftWallEl.getBoundingClientRect().width || window.innerWidth;
      const columns = Math.max(
        images.length,
        Math.ceil((wallWidth * 1.6) / (tileWidth + gap)) + 4
      );

      initDriftWall(driftWallEl, {
        items: images.map((src, i) => ({ image: src, title: `Memory ${i + 1}` })),
        columns: columns,
        tileWidth: tileWidth,
        tileHeight: 170,
        gap: gap,
        tilt: 28,
        turn: -9,
        perspective: 600,
        depth: 150,
        speed: 28,
        direction: "up",
        variance: 0.4,
        parallax: 0.7,
        lift: 44,
        fade: 0.1,
        dim: 0.45,
        overlayColor: "#060010",
        radius: 7,
        roll: 5,
        pauseOnHover: true
      });
    }
  }
});