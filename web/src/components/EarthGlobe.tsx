import { useEffect, useRef } from 'react';

/**
 * Monochrome Earth, rendered as a stippled engraving in black, white and grey.
 *
 * Continents are coarse polygons in degrees. At mount they are filled by rejection
 * sampling to produce an ink-stipple texture, and their edges are traced at higher density
 * so coastlines read crisply. Each frame projects the points orthographically, keeps the
 * front hemisphere, and shades them by a fixed light direction so the sphere has volume.
 *
 * Dots are drawn as 1-2px rects grouped into a few brightness buckets, which keeps the
 * fill-style changes per frame in the dozens rather than the thousands.
 */

/** [lon, lat] in degrees, closed rings. */
const CONTINENTS: Array<Array<[number, number]>> = [
  // Africa
  [[-17, 14], [-16, 21], [-5, 36], [10, 37], [25, 32], [34, 30], [43, 12], [51, 12],
   [41, -1], [40, -15], [35, -24], [25, -34], [18, -34], [12, -18], [9, 4], [-8, 5], [-13, 10]],
  // Europe
  [[-10, 36], [-9, 44], [-2, 49], [5, 53], [10, 58], [5, 62], [14, 66], [24, 71],
   [30, 62], [28, 56], [30, 46], [20, 40], [23, 37], [14, 38], [12, 45], [3, 42], [-2, 37]],
  // Asia
  [[30, 46], [50, 45], [60, 55], [75, 70], [100, 78], [130, 73], [160, 70], [170, 60],
   [140, 46], [127, 38], [122, 30], [110, 20], [100, 13], [98, 8], [103, 1], [95, 5],
   [92, 21], [80, 8], [72, 20], [62, 25], [57, 37], [45, 40], [40, 44]],
  // North America
  [[-168, 65], [-160, 71], [-130, 70], [-95, 72], [-80, 73], [-65, 60], [-55, 47],
   [-70, 42], [-75, 35], [-81, 25], [-97, 26], [-105, 30], [-117, 32], [-124, 40],
   [-130, 55], [-150, 60]],
  // South America
  [[-81, 0], [-75, 10], [-60, 10], [-50, 0], [-35, -5], [-38, -15], [-48, -25],
   [-58, -35], [-65, -42], [-71, -52], [-75, -45], [-71, -30], [-70, -18], [-78, -5]],
  // Australia
  [[113, -22], [129, -12], [142, -11], [146, -19], [153, -28], [150, -37], [140, -38],
   [129, -32], [115, -34]],
  // Greenland
  [[-55, 60], [-45, 60], [-20, 70], [-20, 80], [-40, 83], [-60, 78], [-58, 68]],
  // Madagascar
  [[43, -12], [50, -15], [47, -25], [44, -20]],
  // British Isles
  [[-10, 51], [1, 52], [-1, 58], [-8, 57], [-10, 51]],
  // Japan
  [[130, 31], [141, 41], [145, 44], [140, 36], [135, 33]],
  // Maritime South-East Asia
  [[95, 5], [119, 5], [117, -4], [100, -6]],
  // New Zealand
  [[173, -35], [178, -38], [174, -46], [167, -46], [170, -40]],
];

/** Parallel-market and global FX hubs, labelled on the globe. */
const HUBS: Array<{ name: string; lon: number; lat: number }> = [
  { name: 'Algiers', lon: 3.1, lat: 36.8 },
  { name: 'Paris', lon: 2.4, lat: 48.9 },
  { name: 'London', lon: -0.1, lat: 51.5 },
  { name: 'Zurich', lon: 8.5, lat: 47.4 },
  { name: 'New York', lon: -74.0, lat: 40.7 },
  { name: 'Dubai', lon: 55.3, lat: 25.3 },
  { name: 'Istanbul', lon: 29.0, lat: 41.0 },
  { name: 'Tokyo', lon: 139.7, lat: 35.7 },
];

const RAD = Math.PI / 180;

interface Dot { lon: number; lat: number; size: number; ink: number; }

function pointInRing(lon: number, lat: number, ring: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Stipple a ring: scattered interior dots plus a denser traced coastline. */
function stipple(ring: Array<[number, number]>): Dot[] {
  const lons = ring.map(p => p[0]);
  const lats = ring.map(p => p[1]);
  const minLon = Math.min(...lons), maxLon = Math.max(...lons);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats);
  const spanLon = maxLon - minLon, spanLat = maxLat - minLat;

  const dots: Dot[] = [];
  const target = Math.round(spanLon * spanLat * 0.1);
  let attempts = 0;
  while (dots.length < target && attempts < target * 12) {
    attempts++;
    const lon = minLon + Math.random() * spanLon;
    const lat = minLat + Math.random() * spanLat;
    if (!pointInRing(lon, lat, ring)) continue;
    dots.push({ lon, lat, size: Math.random() < 0.18 ? 1.5 : 1, ink: 0.35 + Math.random() * 0.4 });
  }

  // Trace the coastline so edges stay legible when the interior is sparse.
  for (let i = 0; i < ring.length; i++) {
    const [aLon, aLat] = ring[i];
    const [bLon, bLat] = ring[(i + 1) % ring.length];
    const steps = Math.max(2, Math.round(Math.hypot(bLon - aLon, bLat - aLat) / 1.1));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      dots.push({
        lon: aLon + (bLon - aLon) * t + (Math.random() - 0.5) * 0.7,
        lat: aLat + (bLat - aLat) * t + (Math.random() - 0.5) * 0.7,
        size: 1.3,
        ink: 0.85 + Math.random() * 0.15,
      });
    }
  }
  return dots;
}

export default function EarthGlobe() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dots: Dot[] = CONTINENTS.flatMap(stipple);

    let frame = 0;
    let rotation = -0.4;
    let dragging = false;
    let dragStartX = 0;
    let dragStartRotation = 0;
    let width = 0;
    let height = 0;

    function resize(): void {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (rect.width <= 0 || rect.height <= 0) return; // not laid out yet
      width = rect.width;
      height = rect.height;
      const w = Math.round(width * dpr);
      const h = Math.round(height * dpr);
      // Reassigning canvas.width clears the bitmap, so skip it when nothing changed.
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function draw(ts: number): void {
      const g = ctx!;
      const cx = width / 2;
      const cy = height / 2;
      const R = Math.min(width, height) * 0.44;
      if (!dragging) rotation += 0.0022;

      g.clearRect(0, 0, width, height);
      if (R <= 0) { frame = requestAnimationFrame(draw); return; }

      // Grey atmospheric haze.
      const haze = g.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 1.3);
      haze.addColorStop(0, 'rgba(255,255,255,0.10)');
      haze.addColorStop(0.45, 'rgba(170,170,170,0.04)');
      haze.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = haze;
      g.beginPath();
      g.arc(cx, cy, R * 1.3, 0, Math.PI * 2);
      g.fill();

      // Sphere body, lit from the upper left.
      const body = g.createRadialGradient(cx - R * 0.4, cy - R * 0.4, R * 0.05, cx, cy, R);
      body.addColorStop(0, '#242424');
      body.addColorStop(0.55, '#101010');
      body.addColorStop(1, '#030303');
      g.fillStyle = body;
      g.beginPath();
      g.arc(cx, cy, R, 0, Math.PI * 2);
      g.fill();

      g.save();
      g.beginPath();
      g.arc(cx, cy, R - 0.5, 0, Math.PI * 2);
      g.clip();

      // Graticule: parallels as flattened ellipses, meridians swinging with the rotation.
      g.strokeStyle = 'rgba(255,255,255,0.055)';
      g.lineWidth = 0.7;
      for (let lat = -60; lat <= 60; lat += 20) {
        const phi = lat * RAD;
        g.beginPath();
        g.ellipse(cx, cy - Math.sin(phi) * R, Math.cos(phi) * R, Math.cos(phi) * R * 0.26, 0, 0, Math.PI * 2);
        g.stroke();
      }
      for (let i = 0; i < 12; i++) {
        const lon = rotation + (i * Math.PI) / 12;
        g.beginPath();
        g.ellipse(cx, cy, Math.abs(Math.cos(lon)) * R, R, 0, 0, Math.PI * 2);
        g.stroke();
      }

      // Landmass stipple, bucketed by brightness to limit fillStyle churn.
      const BUCKETS = 7;
      const buckets: Array<Array<[number, number, number]>> = Array.from({ length: BUCKETS }, () => []);
      for (const d of dots) {
        const lon = d.lon * RAD + rotation;
        const cosLon = Math.cos(lon);
        if (cosLon <= 0.02) continue; // back hemisphere
        const lat = d.lat * RAD;
        const cosLat = Math.cos(lat);
        const x = cx + R * cosLat * Math.sin(lon);
        const y = cy - R * Math.sin(lat);
        // Lambert-style shading against a fixed upper-left light.
        const light = Math.max(0, (-0.55 * (x - cx) / R) + (-0.55 * (y - cy) / R) + 0.72 * cosLon);
        const ink = d.ink * (0.14 + 0.86 * Math.min(1, light * 1.25));
        const b = Math.min(BUCKETS - 1, Math.max(0, Math.round(ink * (BUCKETS - 1))));
        buckets[b].push([x, y, d.size]);
      }
      for (let b = 0; b < BUCKETS; b++) {
        if (buckets[b].length === 0) continue;
        g.fillStyle = `rgba(255,255,255,${(0.1 + (b / (BUCKETS - 1)) * 0.9).toFixed(3)})`;
        for (const [x, y, s] of buckets[b]) g.fillRect(x - s / 2, y - s / 2, s, s);
      }

      // Hub markers and the arcs between them.
      const visible: Array<{ name: string; x: number; y: number; depth: number }> = [];
      for (const h of HUBS) {
        const lon = h.lon * RAD + rotation;
        const cosLon = Math.cos(lon);
        if (cosLon <= 0.12) continue;
        const lat = h.lat * RAD;
        visible.push({
          name: h.name,
          x: cx + R * Math.cos(lat) * Math.sin(lon),
          y: cy - R * Math.sin(lat),
          depth: cosLon,
        });
      }

      g.lineWidth = 0.9;
      g.setLineDash([3, 5]);
      g.lineDashOffset = -(ts * 0.02) % 8;
      for (let i = 0; i < visible.length; i++) {
        for (let j = i + 1; j < visible.length; j++) {
          const a = visible[i], b = visible[j];
          const d = Math.hypot(b.x - a.x, b.y - a.y);
          if (d > R * 1.5) continue;
          const lift = Math.min(40, d * 0.22);
          g.strokeStyle = `rgba(255,255,255,${(0.3 * Math.min(a.depth, b.depth)).toFixed(3)})`;
          g.beginPath();
          g.moveTo(a.x, a.y);
          g.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 - lift, b.x, b.y);
          g.stroke();
        }
      }
      g.setLineDash([]);

      const pulse = 1 + Math.sin(ts * 0.0035) * 0.35;
      g.font = '9px "Space Mono", ui-monospace, monospace';
      for (const v of visible) {
        g.strokeStyle = `rgba(255,255,255,${(0.45 * v.depth).toFixed(3)})`;
        g.lineWidth = 1;
        g.beginPath();
        g.arc(v.x, v.y, 4.5 * pulse, 0, Math.PI * 2);
        g.stroke();
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(v.x, v.y, 2.2, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = `rgba(255,255,255,${(0.8 * v.depth).toFixed(3)})`;
        g.fillText(v.name.toUpperCase(), v.x + 7, v.y - 5);
      }

      g.restore();

      // Crisp terminator rim over the top of everything.
      g.strokeStyle = 'rgba(255,255,255,0.4)';
      g.lineWidth = 1.1;
      g.beginPath();
      g.arc(cx, cy, R, 0, Math.PI * 2);
      g.stroke();

      frame = requestAnimationFrame(draw);
    }

    const onDown = (x: number) => { dragging = true; dragStartX = x; dragStartRotation = rotation; };
    const onMove = (x: number) => { if (dragging) rotation = dragStartRotation + (x - dragStartX) * 0.006; };
    const onUp = () => { dragging = false; };

    const mouseDown = (e: MouseEvent) => onDown(e.clientX);
    const mouseMove = (e: MouseEvent) => onMove(e.clientX);
    const touchStart = (e: TouchEvent) => { if (e.touches[0]) onDown(e.touches[0].clientX); };
    const touchMove = (e: TouchEvent) => { if (e.touches[0]) onMove(e.touches[0].clientX); };

    resize();
    // The hero box settles after mount (fonts load, the grid resolves), and that fires no
    // window resize. Watching only the window left the bitmap at its first-measured aspect
    // while CSS stretched it to the final box, which is what turned the sphere into an egg.
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    window.addEventListener('resize', resize);
    canvas.addEventListener('mousedown', mouseDown);
    window.addEventListener('mousemove', mouseMove);
    window.addEventListener('mouseup', onUp);
    canvas.addEventListener('touchstart', touchStart, { passive: true });
    window.addEventListener('touchmove', touchMove, { passive: true });
    window.addEventListener('touchend', onUp);
    frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('mousedown', mouseDown);
      window.removeEventListener('mousemove', mouseMove);
      window.removeEventListener('mouseup', onUp);
      canvas.removeEventListener('touchstart', touchStart);
      window.removeEventListener('touchmove', touchMove);
      window.removeEventListener('touchend', onUp);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Rotating monochrome globe showing the currency desks Zizz quotes"
      style={{ width: '100%', height: '100%', display: 'block', cursor: 'grab', touchAction: 'pan-y' }}
    />
  );
}
