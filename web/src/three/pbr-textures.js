import * as THREE from 'three';

const cache = new Map();

function cachedCanvasTexture(key, width, height, drawFn, { srgb = false, repeat = [1, 1] } = {}) {
  if (typeof document === 'undefined') return null;
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return null;
  drawFn(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  cache.set(key, tex);
  return tex;
}

/**
 * Diagonal woven nylon paracord micro-bump texture for sleeved PSU cables & AIO tubes.
 */
export function getBraidedSleeveBump(repeatU = 18, repeatV = 3) {
  return cachedCanvasTexture(
    `braid:${repeatU}:${repeatV}`,
    128,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#707070';
      ctx.fillRect(0, 0, w, h);
      const step = 16;
      for (let y = -h; y < h * 2; y += step) {
        for (let x = -w; x < w * 2; x += step) {
          const even = (((x + y) / step) | 0) % 2 === 0;
          ctx.fillStyle = even ? '#c8c8c8' : '#3d3d3d';
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + step * 0.78, y + step * 0.22);
          ctx.lineTo(x + step, y + step);
          ctx.lineTo(x + step * 0.22, y + step * 0.78);
          ctx.closePath();
          ctx.fill();
        }
      }
    },
    { srgb: false, repeat: [repeatU, repeatV] },
  );
}

/**
 * Subtle brushed-metal directional roughness/bump map for CPU IHS, screws, and brackets.
 */
export function getBrushedMetalBump(repeatU = 2, repeatV = 2) {
  return cachedCanvasTexture(
    `brushed:${repeatU}:${repeatV}`,
    128,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y++) {
        const shade = 112 + ((y * 37 + (y % 5) * 19) % 34);
        ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
        ctx.fillRect(0, y, w, 1);
      }
    },
    { srgb: false, repeat: [repeatU, repeatV] },
  );
}

/**
 * Fine matte fiberglass/rubber grain map for ESD bench mat & untextured PCB surfaces.
 */
export function getEsdMatTextures() {
  const map = cachedCanvasTexture(
    'esd:color',
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = '#252930';
      ctx.fillRect(0, 0, w, h);
      // Subtle matte rubber speckle
      for (let i = 0; i < 4200; i++) {
        const x = (i * 197) % w;
        const y = (i * 353 + ((i / 17) | 0) * 11) % h;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.04)';
        ctx.fillRect(x, y, 2, 2);
      }
      // Precision technical anti-static workbench grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.085)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= w; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, h);
        ctx.stroke();
      }
      for (let y = 0; y <= h; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(w, y + 0.5);
        ctx.stroke();
      }
      // Subtle outer framing line
      ctx.strokeStyle = 'rgba(180, 195, 212, 0.14)';
      ctx.lineWidth = 2;
      ctx.strokeRect(14, 14, w - 28, h - 28);
    },
    { srgb: true, repeat: [1, 1] },
  );
  const bumpMap = cachedCanvasTexture(
    'esd:bump',
    128,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 2400; i++) {
        const x = (i * 89) % w;
        const y = (i * 131 + ((i / 13) | 0) * 7) % h;
        const v = 110 + ((i * 29) % 36);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(x, y, 2, 2);
      }
    },
    { srgb: false, repeat: [6, 6] },
  );
  return { map, bumpMap };
}
