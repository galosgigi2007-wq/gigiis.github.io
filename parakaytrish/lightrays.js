// Vanilla-JS port of "LightRays" (React Bits, LightRays JS+CSS variant).
// Original: https://reactbits.dev/components/light-rays
// Ported since this project has no React/build step — same WebGL shader,
// mouse-follow smoothing, and intersection-based start-up as the source.
// The React version imports "ogl" from npm; here it's loaded straight
// from a CDN as an ES module (see the <script type="module"> tag in the
// HTML files) since there's no bundler in this project.
//
// NOTE: type="module" scripts are fetched under CORS rules. If this page
// is opened directly as a file (file:///...) instead of through a local
// or real web server, Chrome/Edge will block that fetch and this whole
// file will fail to run — with only a red error in the browser console
// to show for it. Serving the folder (e.g. `npx serve`, VS Code's "Live
// Server", or real hosting) fixes it. The try/catch below at least turns
// that failure into a clear console message instead of a silent one.
let Renderer, Program, Triangle, Mesh;

const DEFAULT_COLOR = "#ffffff";

function hexToRgb(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return m
    ? [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255]
    : [1, 1, 1];
}

function getAnchorAndDir(origin, w, h) {
  const outside = 0.2;
  switch (origin) {
    case "top-left":
      return { anchor: [0, -outside * h], dir: [0, 1] };
    case "top-right":
      return { anchor: [w, -outside * h], dir: [0, 1] };
    case "left":
      return { anchor: [-outside * w, 0.5 * h], dir: [1, 0] };
    case "right":
      return { anchor: [(1 + outside) * w, 0.5 * h], dir: [-1, 0] };
    case "bottom-left":
      return { anchor: [0, (1 + outside) * h], dir: [0, -1] };
    case "bottom-center":
      return { anchor: [0.5 * w, (1 + outside) * h], dir: [0, -1] };
    case "bottom-right":
      return { anchor: [w, (1 + outside) * h], dir: [0, -1] };
    default: // "top-center"
      return { anchor: [0.5 * w, -outside * h], dir: [0, 1] };
  }
}

const VERT = `
attribute vec2 position;
varying vec2 vUv;
void main() {
  vUv = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}`;

const FRAG = `precision highp float;

uniform float iTime;
uniform vec2  iResolution;

uniform vec2  rayPos;
uniform vec2  rayDir;
uniform vec3  raysColor;
uniform float raysSpeed;
uniform float lightSpread;
uniform float rayLength;
uniform float pulsating;
uniform float fadeDistance;
uniform float saturation;
uniform vec2  mousePos;
uniform float mouseInfluence;
uniform float noiseAmount;
uniform float distortion;

varying vec2 vUv;

float noise(vec2 st) {
  return fract(sin(dot(st.xy, vec2(12.9898,78.233))) * 43758.5453123);
}

float rayStrength(vec2 raySource, vec2 rayRefDirection, vec2 coord,
                  float seedA, float seedB, float speed) {
  vec2 sourceToCoord = coord - raySource;
  vec2 dirNorm = normalize(sourceToCoord);
  float cosAngle = dot(dirNorm, rayRefDirection);

  float distortedAngle = cosAngle + distortion * sin(iTime * 2.0 + length(sourceToCoord) * 0.01) * 0.2;

  float spreadFactor = pow(max(distortedAngle, 0.0), 1.0 / max(lightSpread, 0.001));

  float distance = length(sourceToCoord);
  float maxDistance = iResolution.x * rayLength;
  float lengthFalloff = clamp((maxDistance - distance) / maxDistance, 0.0, 1.0);

  float fadeFalloff = clamp((iResolution.x * fadeDistance - distance) / (iResolution.x * fadeDistance), 0.5, 1.0);
  float pulse = pulsating > 0.5 ? (0.8 + 0.2 * sin(iTime * speed * 3.0)) : 1.0;

  float baseStrength = clamp(
    (0.45 + 0.15 * sin(distortedAngle * seedA + iTime * speed)) +
    (0.3 + 0.2 * cos(-distortedAngle * seedB + iTime * speed)),
    0.0, 1.0
  );

  return baseStrength * lengthFalloff * fadeFalloff * spreadFactor * pulse;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 coord = vec2(fragCoord.x, iResolution.y - fragCoord.y);

  vec2 finalRayDir = rayDir;
  if (mouseInfluence > 0.0) {
    vec2 mouseScreenPos = mousePos * iResolution.xy;
    vec2 mouseDirection = normalize(mouseScreenPos - rayPos);
    finalRayDir = normalize(mix(rayDir, mouseDirection, mouseInfluence));
  }

  vec4 rays1 = vec4(1.0) *
               rayStrength(rayPos, finalRayDir, coord, 36.2214, 21.11349,
                           1.5 * raysSpeed);
  vec4 rays2 = vec4(1.0) *
               rayStrength(rayPos, finalRayDir, coord, 22.3991, 18.0234,
                           1.1 * raysSpeed);

  fragColor = rays1 * 0.5 + rays2 * 0.4;

  if (noiseAmount > 0.0) {
    float n = noise(coord * 0.01 + iTime * 0.1);
    fragColor.rgb *= (1.0 - noiseAmount + noiseAmount * n);
  }

  float brightness = 1.0 - (coord.y / iResolution.y);
  fragColor.x *= 0.1 + brightness * 0.8;
  fragColor.y *= 0.3 + brightness * 0.6;
  fragColor.z *= 0.5 + brightness * 0.5;

  if (saturation != 1.0) {
    float gray = dot(fragColor.rgb, vec3(0.299, 0.587, 0.114));
    fragColor.rgb = mix(vec3(gray), fragColor.rgb, saturation);
  }

  fragColor.rgb *= raysColor;
}

void main() {
  vec4 color;
  mainImage(color, gl_FragCoord.xy);
  gl_FragColor  = color;
}`;

export function initLightRays(container, options) {
  if (!container) return;

  const cfg = Object.assign(
    {
      raysOrigin: "top-center",
      raysColor: DEFAULT_COLOR,
      raysSpeed: 1,
      lightSpread: 1,
      rayLength: 2,
      pulsating: false,
      fadeDistance: 1.0,
      saturation: 1.0,
      followMouse: true,
      mouseInfluence: 0.1,
      noiseAmount: 0.0,
      distortion: 0.0
    },
    options
  );

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const mouse = { x: 0.5, y: 0.5 };
  const smoothMouse = { x: 0.5, y: 0.5 };
  let renderer = null;
  let mesh = null;
  let uniforms = null;
  let animId = null;
  let started = false;

  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries[0];
      if (entry.isIntersecting && !started) {
        started = true;
        start();
      }
    },
    { threshold: 0.1 }
  );
  observer.observe(container);

  function start() {
    if (!Renderer) return; // ogl failed to load — bail quietly, error already logged

    renderer = new Renderer({ dpr: Math.min(window.devicePixelRatio, 2), alpha: true });
    const gl = renderer.gl;
    gl.canvas.style.width = "100%";
    gl.canvas.style.height = "100%";

    while (container.firstChild) container.removeChild(container.firstChild);
    container.appendChild(gl.canvas);

    uniforms = {
      iTime: { value: 0 },
      iResolution: { value: [1, 1] },
      rayPos: { value: [0, 0] },
      rayDir: { value: [0, 1] },
      raysColor: { value: hexToRgb(cfg.raysColor) },
      raysSpeed: { value: cfg.raysSpeed },
      lightSpread: { value: cfg.lightSpread },
      rayLength: { value: cfg.rayLength },
      pulsating: { value: cfg.pulsating ? 1.0 : 0.0 },
      fadeDistance: { value: cfg.fadeDistance },
      saturation: { value: cfg.saturation },
      mousePos: { value: [0.5, 0.5] },
      mouseInfluence: { value: cfg.mouseInfluence },
      noiseAmount: { value: cfg.noiseAmount },
      distortion: { value: cfg.distortion }
    };

    const geometry = new Triangle(gl);
    const program = new Program(gl, { vertex: VERT, fragment: FRAG, uniforms });
    mesh = new Mesh(gl, { geometry, program });

    function updatePlacement() {
      if (!container || !renderer) return;
      renderer.dpr = Math.min(window.devicePixelRatio, 2);
      const { clientWidth: wCSS, clientHeight: hCSS } = container;
      renderer.setSize(wCSS, hCSS);
      const dpr = renderer.dpr;
      const w = wCSS * dpr;
      const h = hCSS * dpr;
      uniforms.iResolution.value = [w, h];
      const { anchor, dir } = getAnchorAndDir(cfg.raysOrigin, w, h);
      uniforms.rayPos.value = anchor;
      uniforms.rayDir.value = dir;
    }

    function loop(t) {
      if (!renderer || !uniforms || !mesh) return;
      uniforms.iTime.value = t * 0.001;

      if (cfg.followMouse && cfg.mouseInfluence > 0 && !reduceMotion) {
        const smoothing = 0.92;
        smoothMouse.x = smoothMouse.x * smoothing + mouse.x * (1 - smoothing);
        smoothMouse.y = smoothMouse.y * smoothing + mouse.y * (1 - smoothing);
        uniforms.mousePos.value = [smoothMouse.x, smoothMouse.y];
      }

      try {
        renderer.render({ scene: mesh });
        if (!reduceMotion) animId = requestAnimationFrame(loop);
      } catch (err) {
        console.warn("LightRays WebGL rendering error:", err);
      }
    }

    window.addEventListener("resize", updatePlacement);
    updatePlacement();
    animId = requestAnimationFrame(loop);
    if (reduceMotion) cancelAnimationFrame(animId);

    if (cfg.followMouse) {
      window.addEventListener("pointermove", (e) => {
        const rect = container.getBoundingClientRect();
        mouse.x = (e.clientX - rect.left) / rect.width;
        mouse.y = (e.clientY - rect.top) / rect.height;
      });
    }
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  const el = document.getElementById("light-rays");
  if (!el) return;

  try {
    const ogl = await import("https://esm.sh/ogl@1.0.11");
    Renderer = ogl.Renderer;
    Program = ogl.Program;
    Triangle = ogl.Triangle;
    Mesh = ogl.Mesh;
  } catch (err) {
    console.error(
      "LightRays: failed to load the 'ogl' WebGL library from the CDN. " +
        "If you're opening this HTML file directly (file:///...), that's " +
        "almost certainly why — browsers block ES module imports over " +
        "the file:// protocol. Serve this folder through a local server " +
        "(e.g. `npx serve`, VS Code's 'Live Server' extension) or real " +
        "web hosting and it should load fine. Original error:",
      err
    );
    return;
  }

  initLightRays(el, {
    raysOrigin: "top-center",
    raysColor: "#8ce8a6",
    raysSpeed: 1.1,
    lightSpread: 0.7,
    rayLength: 1.3,
    pulsating: false,
    fadeDistance: 1.1,
    saturation: 1.0,
    followMouse: true,
    mouseInfluence: 0.12,
    noiseAmount: 0.08,
    distortion: 0.04
  });
});