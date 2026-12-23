"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { KeyScene } from "@/lib/key3d";

/** Every key gets its own cut, worked out from its fingerprint, so two keys can be told apart at a glance. Same rule as the homepage. */
export function cutsOf(seed: string): number[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return Array.from({ length: 7 }, () => { h = Math.imul(h ^ (h >>> 15), 2246822507) ^ (h >>> 13); return ((h >>> 0) % 5) / 4; });
}
export function KeyGlyph({ seed, hang }: { seed: string; hang?: boolean }) {
  const teeth = cutsOf(seed).map((v, i) => { const x = 14 + i * 10.6, y = (37 - v * 14).toFixed(1); return `L${(x + 1.27).toFixed(1)} ${y}L${(x + 6.57).toFixed(1)} ${y}`; }).join("");
  const d = `M92 13L16 13L4 23${teeth}L92 37L92 43L99 43L99 41Q102 48 112 48L128 48Q142 48 142 34L142 16Q142 2 128 2L112 2Q102 2 99 9L99 7L92 7ZM132 19a6 6 0 1 1 0 12a6 6 0 1 1 0-12Z`;
  return hang
    ? <svg className="glyph" viewBox="0 0 50 146" aria-hidden="true"><path transform="translate(50 146) rotate(-90) translate(2 -50)" fill="currentColor" fillRule="evenodd" d={d} /></svg>
    : <svg className="glyph" viewBox="0 0 146 50" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d={d} /></svg>;
}

const HOT = [255, 75, 31];
const PTS = [[-2.3, .05], [-2, .27], [-2, -.3], [-1.2, -.32], [.52, .72], [.52, -.72], [1.9, .74], [1.9, -.74], [2.22, .45], [2.22, -.45]];
const ease = (t: number) => (t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches; };

/** A colour field with the key itself, drawn live: orange while something is exposed, grey once it is safe. A new fingerprint re-cuts the teeth. */
export function KeyField({ seed, tail, hot, turn = 0, children }: { seed: string; tail: string; hot: boolean; turn?: number; children: ReactNode }) {
  const box = useRef<HTMLElement>(null), slot = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null);
  const go = useRef<((seed: string, tail: string, hot: boolean) => void) | null>(null);
  const first = useRef({ seed, tail, hot, turn });

  useEffect(() => {
    const canvas = cv.current!, el = box.current!, hole = slot.current!;
    const scene = KeyScene(canvas);
    if (!scene) { el.dataset.flat = "1"; return; }
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let mix = first.current.hot ? 0 : 1, goal = mix, target = cutsOf(first.current.seed), from = { m: mix, c: [...target] }, start = 0, raf = 0, seen = true, slow = 0, last = 0;
    const ptr = [0, 0], aim = [0, 0];
    const S = { field: HOT, cuts: [...target], rot: [0, 0, 0], pos: [0, 0], scale: 1, shadow: .27, night: 0, base: [-.2, -.28, .1], spin: 0 };
    const lay = () => {
      const b = canvas.getBoundingClientRect(), r = hole.getBoundingClientRect(), h = b.height || 1, u = 2 / h, a = b.width / h;
      const W = r.width * u, H = r.height * u, cx = (r.left - b.left + r.width / 2) * u - a, cy = 1 - (r.top - b.top + r.height / 2) * u, ry = -.28;
      let best = { s: 0, r: 0, x: 0, y: 0 };
      for (let q = .05; q <= .85; q += .02) {
        const c = Math.cos(q), n = Math.sin(q), P = PTS.map(([x, y]) => { const X = x * Math.cos(ry); return [X * c - y * n, X * n + y * c]; });
        const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), l = Math.min(...xs), R = Math.max(...xs), d = Math.min(...ys), t = Math.max(...ys), s = Math.min(W / (R - l), H / (t - d)) * .93;
        if (s > best.s) best = { s, r: q, x: (l + R) / 2, y: (d + t) / 2 };
      }
      S.scale = best.s; S.pos = [cx - best.x * best.s, cy - best.y * best.s]; S.base = [-.2, ry, best.r];
    };
    const frame = (t: number) => {
      raf = 0; let busy = false;
      if (start) {
        const e = Math.min(1, (t - start) / 1500); busy = e < 1;
        mix = from.m + (goal - from.m) * ease(Math.min(1, e * 1.25));
        target.forEach((v, i) => { const q = ease(Math.max(0, Math.min(1, (e - .12 - i * .075) / .38))); S.cuts[i] = from.c[i] + (v - from.c[i]) * q; });
        S.spin = Math.PI * 2 * ease(e); if (!busy) { start = 0; S.spin = 0; }
      }
      const safe = isDark() ? [42, 45, 41] : [214, 217, 211];
      S.field = HOT.map((v, i) => v + (safe[i] - v) * mix); S.night = isDark() ? mix : 0;
      const f = S.field.map(Math.round), dim = f[0] * .3 + f[1] * .59 + f[2] * .11 < 90;
      el.style.background = `rgb(${f})`; el.style.color = dim ? "#f3f4f0" : "#121311"; el.style.setProperty("--fg", dim ? "#f3f4f0" : "#121311"); el.style.setProperty("--fgbg", dim ? "#121311" : "#fff");
      for (const i of [0, 1]) aim[i] += (ptr[i] - aim[i]) * .07;
      S.rot = [S.base[0] + aim[1] * .12 + S.spin, S.base[1] + aim[0] * .24, S.base[2]]; S.shadow = .27 + S.night * .24;
      scene.draw(S);
      if (last && busy) { slow = t - last > 42 ? slow + 1 : 0; if (slow > 5) { scene.lower(); slow = 0; } }
      last = busy ? t : 0;
      const moving = Math.abs(ptr[0] - aim[0]) + Math.abs(ptr[1] - aim[1]) > .004;
      if (!busy && !moving && scene.full()) scene.draw(S);
      if (busy || moving) kick();
    };
    const kick = () => { if (!raf && seen) raf = requestAnimationFrame(frame); };
    let tailNow = first.current.tail;
    scene.engrave(tailNow); scene.size(); lay(); kick();
    document.fonts?.ready.then(() => { scene.engrave(tailNow); kick(); });
    go.current = (sd, tl, ht) => {
      goal = ht ? 0 : 1; from = { m: mix, c: [...S.cuts] }; target = cutsOf(sd); tailNow = tl;
      if (calm) { mix = goal; S.cuts = [...target]; scene.engrave(tl); } else { start = performance.now(); setTimeout(() => { scene.engrave(tl); kick(); }, 560); }
      kick();
    };
    const ro = new ResizeObserver(() => { scene.size(); lay(); kick(); }); ro.observe(canvas);
    const io = new IntersectionObserver((e) => { seen = e[0].isIntersecting; kick(); }); io.observe(el);
    const mo = new MutationObserver(kick); mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const move = (e: PointerEvent) => { if (calm || e.pointerType !== "mouse") return; const r = el.getBoundingClientRect(); ptr[0] = ((e.clientX - r.left) / r.width) * 2 - 1; ptr[1] = ((e.clientY - r.top) / r.height) * 2 - 1; kick(); };
    const leave = () => { ptr[0] = ptr[1] = 0; kick(); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerleave", leave);
    return () => { cancelAnimationFrame(raf); seen = false; go.current = null; ro.disconnect(); io.disconnect(); mo.disconnect(); el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); };
  }, []);

  useEffect(() => {
    const f = first.current;
    if (f.seed === seed && f.tail === tail && f.hot === hot && f.turn === turn) return;
    first.current = { seed, tail, hot, turn }; go.current?.(seed, tail, hot);
  }, [seed, tail, hot, turn]);

  return (
    <section ref={box} className={`kf ${hot ? "hot" : "safe"}`}>
      <canvas ref={cv} aria-hidden="true" />
      <div className="kf-copy">{children}</div>
      <div ref={slot} className="kf-key"><KeyGlyph seed={seed} /></div>
    </section>
  );
}
