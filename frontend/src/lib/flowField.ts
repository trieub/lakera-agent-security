import { allocateParticles, curveAt, flowLayout, type Curve, type FlowLayout } from './flowGeometry';

/** Canvas particle field of the control-flow stage. Deliberately sparse: evenly spaced dots travelling on the connector
 * lines (one brighter lead per line), a few brief star glints, and three ordered dot rings outside the gauge that echo its verdict arcs. Nothing crosses the gauge, and
 * comets or ripples appear only when a result lands. Purely decorative (the same numbers are in the DOM). One
 * animation loop, paused when off-screen or hidden; a single still frame under prefers-reduced-motion. */

type FlowFieldState = {
  sources: string[];
  outcomes: { tone: string; value: number }[];
  active: boolean;
  done: boolean;
};

type StreamDot = { lane: number; t: number; lead: boolean };
type Comet = { curve: Curve; tone: string; t: number };
type Wave = { radius: number; tone: string; strength: number };

const RING_DOTS = 80;
const RINGS = [
  { radius: 99, size: 2.5, alpha: 0.85 },
  { radius: 106, size: 2.1, alpha: 0.5 },
  { radius: 113, size: 1.7, alpha: 0.26 },
];
const SOURCE_DOTS = 4;
const OUTCOME_BUDGET = 16;
const STREAM_SPEED = 0.11;
const STREAM_SIZE = 3;
/** Length of the light streak behind a lead dot, as a share of its line, and how many segments draw its taper. */
const STREAK = 0.26;
const STREAK_STEPS = 26;
/** Sparkle budget: each slot lights one ring dot for GLINT_LIFE out of every GLINT_EVERY seconds, so 2-3 show at once. */
const GLINT_SLOTS = 6;
const GLINT_EVERY = 3.6;
const GLINT_LIFE = 1.5;
/** The canvas bleeds past the stage so glow at the ports is never cut; mirrors poc-flow.css. */
const BLEED = 16;
const SPRITE = 32;
/** Seconds of entrance, and the shortest gap between frames (ms) once nothing is running. */
const INTRO = 0.9;
const CALM_FRAME = 31;
const TONES: Record<string, string> = {
  brand: '--brand-primary',
  pass: '--tone-pass',
  review: '--tone-review',
  fail: '--tone-fail',
  bypassed: '--tone-bypassed',
};

const fract = (value: number) => value - Math.floor(value);
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const easeOut = (value: number) => 1 - (1 - value) ** 4;

export function createFlowField(stage: HTMLElement, canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { update: () => {}, destroy: () => {} };

  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  let state: FlowFieldState | null = null;
  let layout: FlowLayout | null = null;
  let width = 0;
  let height = 0;
  let sprites: Record<string, HTMLCanvasElement> = {};
  let stars: Record<string, HTMLCanvasElement> = {};
  let colors: Record<string, string> = {};
  let dark = false;
  let frame = 0;
  let last = 0;
  let onScreen = true;
  let intro = 0;
  let energy = 0;
  let clock = 0;
  let focus: string | null = null;
  const fade = new Map<string, number>();
  let comets: Comet[] = [];
  let waves: Wave[] = [];
  let outDots: StreamDot[] = [];

  let inDots: StreamDot[] = [];
  const makeDots = (counts: number[]): StreamDot[] =>
    counts.flatMap((count, lane) =>
      Array.from({ length: count }, (_, index) => ({
        lane,
        t: fract(index / count + lane * 0.23),
        lead: index === 0,
      }))
    );

  /** Four-point glint: two thin tapered rays and a small hot core. */
  const drawStar = (color: string) => {
    const star = document.createElement('canvas');
    star.width = star.height = SPRITE * 2;
    const paint = star.getContext('2d');
    if (!paint) return star;
    paint.translate(SPRITE, SPRITE);
    const ray = (length: number, waist: number) => {
      paint.beginPath();
      for (let point = 0; point < 4; point++) {
        const angle = (point * Math.PI) / 2;
        paint.lineTo(Math.cos(angle) * length, Math.sin(angle) * length);
        paint.lineTo(Math.cos(angle + Math.PI / 4) * waist, Math.sin(angle + Math.PI / 4) * waist);
      }
      paint.closePath();
      paint.fill();
    };
    paint.fillStyle = color;
    paint.shadowColor = color;
    paint.shadowBlur = 7;
    ray(SPRITE * 0.84, SPRITE * 0.1);
    paint.shadowBlur = 0;
    paint.fillStyle = 'rgba(255,255,255,0.92)';
    ray(SPRITE * (dark ? 0.6 : 0.34), SPRITE * 0.07);
    return star;
  };

  const readTheme = () => {
    dark = document.documentElement.dataset.theme === 'dark';
    const probe = document.createElement('i');
    stage.append(probe);
    sprites = {};
    stars = {};
    colors = {};
    for (const [tone, token] of Object.entries(TONES)) {
      probe.style.color = `var(${token})`;
      const color = getComputedStyle(probe).color;
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = SPRITE * 2;
      const paint = sprite.getContext('2d');
      if (!paint) continue;
      const glow = paint.createRadialGradient(SPRITE, SPRITE, 0, SPRITE, SPRITE, SPRITE);
      glow.addColorStop(0, 'rgba(0,0,0,1)');
      glow.addColorStop(0.3, 'rgba(0,0,0,0.95)');
      glow.addColorStop(0.42, 'rgba(0,0,0,0.16)');
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      paint.fillStyle = color;
      paint.fillRect(0, 0, SPRITE * 2, SPRITE * 2);
      paint.globalCompositeOperation = 'destination-in';
      paint.fillStyle = glow;
      paint.fillRect(0, 0, SPRITE * 2, SPRITE * 2);
      if (dark) {
        const hot = paint.createRadialGradient(SPRITE, SPRITE, 0, SPRITE, SPRITE, SPRITE * 0.3);
        hot.addColorStop(0, 'rgba(255,255,255,0.85)');
        hot.addColorStop(1, 'rgba(255,255,255,0)');
        paint.globalCompositeOperation = 'source-over';
        paint.fillStyle = hot;
        paint.fillRect(0, 0, SPRITE * 2, SPRITE * 2);
      }
      sprites[tone] = sprite;
      stars[tone] = drawStar(color);
      colors[tone] = color;
    }
    probe.remove();
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    width = rect.width - BLEED * 2;
    height = rect.height;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, BLEED * ratio, 0);
    relayout();
  };
  // Below 1100px the rails stack under the gauge (see poc-flow.css): the rings stay, the streams have nowhere to go.
  const relayout = () => {
    const stacked = window.matchMedia('(max-width: 1100px)').matches;
    layout = state && width && !stacked ? flowLayout(width, state.sources.length, state.outcomes.length) : null;
  };

  const dot = (tone: string, x: number, y: number, size: number, alpha: number) => {
    if (alpha <= 0.01 || !sprites[tone]) return;
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(sprites[tone], x - size, y - size, size * 2, size * 2);
  };
  const glint = (tone: string, x: number, y: number, size: number, alpha: number) => {
    if (alpha <= 0.01 || !stars[tone]) return;
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(stars[tone], x - size, y - size, size * 2, size * 2);
  };
  const laneAlpha = (id: string, dt: number) => {
    const target = focus && focus !== id ? 0.15 : 1;
    const now = fade.get(id) ?? 1;
    const next = now + (target - now) * Math.min(1, dt * 9);
    fade.set(id, next);
    return next;
  };

  /** Verdict tone next to the gauge arc at this turn (0 = top, clockwise); null where nothing has run yet. */
  const toneAt = (turn: number) => {
    const total = state?.outcomes.reduce((sum, { value }) => sum + value, 0) ?? 0;
    let left = turn * total;
    for (const { tone, value } of state?.outcomes ?? []) {
      if (tone === 'idle' || !total) continue;
      left -= value;
      if (left < 0) return tone;
    }
    return null;
  };

  const drawRings = (arrive: number) => {
    const scale = Math.min(1, height / 246);
    RINGS.forEach((ring, ringIndex) => {
      for (let index = 0; index < RING_DOTS; index++) {
        const turn = fract((index + (ringIndex % 2) / 2) / RING_DOTS + clock * 0.006);
        const angle = (turn - 0.25) * Math.PI * 2;
        const radius = ring.radius + (1 - arrive) * 14 * (ringIndex + 1);
        let crest = 0;
        let crestTone = 'brand';
        for (const wave of waves) {
          const pull = Math.exp(-(((ring.radius - wave.radius) / 6) ** 2)) * wave.strength;
          if (pull > crest) {
            crest = pull;
            crestTone = wave.tone;
          }
        }
        const tone = toneAt(turn);
        dot(
          crest > 0.35 ? crestTone : (tone ?? 'brand'),
          width / 2 + Math.cos(angle) * radius * scale,
          height / 2 + Math.sin(angle) * radius * scale,
          ring.size * scale * (1 + crest * 0.5),
          (ring.alpha * (tone ? 1 : 0.6) + crest * 0.5) * arrive
        );
      }
    });
  };

  /** Light running along a line: widest and brightest at the head, thinning to nothing behind it. */
  const streak = (at: (t: number) => { x: number; y: number }, head: number, tone: string, alpha: number) => {
    if (alpha <= 0.01) return;
    ctx.strokeStyle = colors[tone];
    let from = at(clamp01(head));
    for (let part = 1; part <= STREAK_STEPS; part++) {
      const t = head - (part / STREAK_STEPS) * STREAK;
      if (t < 0) break;
      const to = at(Math.min(1, t));
      const left = 1 - part / STREAK_STEPS;
      ctx.globalAlpha = alpha * left ** 1.7;
      ctx.lineWidth = 0.5 + left * 1.3;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      from = to;
    }
  };

  const drawGlints = (arrive: number) => {
    if (still.matches) return;
    const scale = Math.min(1, height / 246);
    for (let slot = 0; slot < GLINT_SLOTS; slot++) {
      const time = intro / GLINT_EVERY + slot / GLINT_SLOTS;
      const life = (fract(time) * GLINT_EVERY) / GLINT_LIFE;
      if (life >= 1) continue;
      // Golden-ratio hop: consecutive glints land far apart, always exactly on a dot.
      const pick = fract((Math.floor(time) * GLINT_SLOTS + slot) * 0.61803398875);
      const ringIndex = slot % 2;
      const turn = fract((Math.floor(pick * RING_DOTS) + ringIndex / 2) / RING_DOTS + clock * 0.006);
      const angle = (turn - 0.25) * Math.PI * 2;
      const radius = RINGS[ringIndex].radius * scale;
      const swell = Math.sin(Math.PI * life) ** 2;
      const x = width / 2 + Math.cos(angle) * radius;
      const y = height / 2 + Math.sin(angle) * radius;
      const tone = toneAt(turn) ?? 'brand';
      dot(tone, x, y, 6 * scale * swell, swell * 0.4 * arrive);
      glint(tone, x, y, (2.5 + swell * 3.5) * scale, swell * arrive);
    }
  };

  const drawStreams = (dt: number, arrive: number) => {
    if (!layout || !state) return;
    const { sources, outcomes } = state;
    const lanes = layout;
    const travel = STREAM_SPEED * (1 + energy * 1.4) * dt;
    const inFade = sources.map((id) => laneAlpha(id, dt));
    const outFade = outcomes.map(({ tone }) => laneAlpha(tone, dt));
    const flow = (dots: StreamDot[], curves: Curve[], tone: (lane: number) => string, alpha: number[]) => {
      for (const item of dots) {
        item.t = fract(item.t + travel);
        const at = curveAt(curves[item.lane], item.t);
        const ends = clamp01(item.t * 8) * clamp01((1 - item.t) * 8);
        const strength = ends * alpha[item.lane] * arrive;
        if (item.lead) {
          streak((t) => curveAt(curves[item.lane], t), item.t, tone(item.lane), strength * 0.85);
          const twinkle = still.matches ? 0 : 0.55 + 0.45 * Math.sin(intro * 3 + item.lane * 1.9);
          glint(tone(item.lane), at.x, at.y, 3.5 + twinkle * 2, strength * twinkle);
        }
        dot(
          tone(item.lane),
          at.x,
          at.y,
          item.lead ? STREAM_SIZE * 1.35 : STREAM_SIZE,
          strength * (item.lead ? 1 : 0.7)
        );
      }
    };
    flow(inDots, lanes.sources, () => 'brand', inFade);
    flow(outDots, lanes.outcomes, (lane) => outcomes[lane].tone, outFade);
    comets = comets.filter((comet) => {
      comet.t += dt * 0.85;
      // Verdict comets first cross the trunk, then take their own branch.
      const at = (t: number) =>
        t < 0.3
          ? { x: lanes.outX + (lanes.hubX - lanes.outX) * (t / 0.3), y: lanes.mid }
          : curveAt(comet.curve, (t - 0.3) / 0.7);
      streak(at, comet.t, comet.tone, 1);
      if (comet.t <= 1) {
        const head = at(comet.t);
        dot(comet.tone, head.x, head.y, 5, 1);
        glint(comet.tone, head.x, head.y, 6, 0.9);
      }
      return comet.t < 1 + STREAK;
    });
  };

  const render = (dt: number) => {
    const arrive = still.matches ? 1 : easeOut(clamp01(intro / INTRO));
    ctx.clearRect(-BLEED, 0, width + BLEED * 2, height);
    drawStreams(dt, arrive);
    drawRings(arrive);
    drawGlints(arrive);
  };

  const step = (now: number) => {
    frame = 0;
    // Idle dots drift under 1px per frame: 30fps looks the same and halves the cost. Full rate for the intro and for runs.
    const calm = intro > INTRO && !state?.active && energy < 0.02 && !comets.length && !waves.length;
    if (calm && last && now - last < CALM_FRAME) {
      schedule();
      return;
    }
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    intro += dt;
    energy += ((state?.active ? 1 : 0) - energy) * Math.min(1, dt * 2.6);
    clock += dt * (1 + energy);
    for (const wave of waves) {
      wave.radius += dt * 34;
      wave.strength *= 1 - dt * 0.6;
    }
    waves = waves.filter((wave) => wave.radius < 130);
    render(dt);
    schedule();
  };
  const schedule = () => {
    if (frame || !state) return;
    if (still.matches) {
      render(0);
      return;
    }
    if (onScreen && !document.hidden) frame = requestAnimationFrame(step);
  };
  const restart = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
    schedule();
  };

  const update = (next: FlowFieldState) => {
    const before = state;
    state = next;
    const recorded = next.outcomes.map(({ tone, value }) => (tone === 'idle' ? 0 : value));
    if (!before || before.sources.length !== next.sources.length) {
      inDots = makeDots(next.sources.map(() => SOURCE_DOTS));
    }
    if (!before || next.outcomes.some(({ value }, index) => value !== before.outcomes[index]?.value)) {
      outDots = makeDots(allocateParticles(recorded, OUTCOME_BUDGET, 2));
    }
    relayout();
    // Only a live run fires verdict comets; restoring results or switching mode is not traffic.
    if (before && !still.matches && (before.active || next.active)) {
      next.outcomes.forEach(({ tone, value }, index) => {
        if (tone === 'idle' || value <= (before.outcomes[index]?.value ?? 0)) return;
        waves.push({ radius: 88, tone, strength: 0.7 });
        if (layout) comets.push({ curve: layout.outcomes[index], tone, t: 0 });
      });
    }
    if (before && next.done && !before.done) {
      const tone = next.outcomes[recorded.indexOf(Math.max(...recorded))]?.tone ?? 'brand';
      waves.push({ radius: 84, tone, strength: 1.2 });
    }
    waves = waves.slice(-3);
    comets = comets.slice(-6);
    schedule();
  };

  const onMove = (event: PointerEvent) => {
    focus = (event.target as Element | null)?.closest?.<HTMLElement>('li[data-flow]')?.dataset.flow ?? null;
  };
  const onLeave = () => {
    focus = null;
  };
  const retheme = () => {
    readTheme();
    schedule();
  };
  const resizer = new ResizeObserver(() => {
    resize();
    schedule();
  });
  const viewer = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (onScreen) restart();
    else cancelAnimationFrame(frame);
    if (!onScreen) frame = 0;
  });
  const themer = new MutationObserver(retheme);
  const themeAttributes = { attributes: true, attributeFilter: ['class', 'data-theme', 'data-brand'] };

  readTheme();
  resize();
  resizer.observe(canvas);
  viewer.observe(stage);
  themer.observe(document.documentElement, themeAttributes);
  themer.observe(document.body, themeAttributes);
  const branded = stage.closest('[data-brand]');
  if (branded) themer.observe(branded, themeAttributes);
  stage.addEventListener('pointermove', onMove, { passive: true });
  stage.addEventListener('pointerleave', onLeave);
  document.addEventListener('visibilitychange', restart);
  still.addEventListener('change', restart);

  return {
    update,
    destroy: () => {
      cancelAnimationFrame(frame);
      resizer.disconnect();
      viewer.disconnect();
      themer.disconnect();
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', restart);
      still.removeEventListener('change', restart);
      state = null;
    },
  };
}
