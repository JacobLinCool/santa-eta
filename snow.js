'use strict';
{
  const canvas = document.getElementById('snow'), ctx = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let w = 0, h = 0, flakes = [], frame = 0, last = 0;

  const make = y => {
    const r = 1.2 + Math.random() ** 2 * 3.2;
    return { x: Math.random() * w, y, r, fall: 14 + r * 11, sway: 6 + Math.random() * 14, phase: Math.random() * 7,
      turn: Math.random() * 7, star: r > 2.6 && Math.random() < 0.6 };
  };
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = innerWidth; h = innerHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    flakes = Array.from({ length: Math.min(140, Math.round(w * h / 7000)) }, () => make(Math.random() * h));
  }
  function draw(t) {
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = ctx.strokeStyle = '#fff';
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.3;
    flakes.forEach((f, i) => {
      f.y += f.fall * dt;
      f.phase += dt * 0.8;
      if (f.y > h + 10) f = flakes[i] = make(-10);
      const x = f.x + Math.sin(f.phase) * f.sway;
      ctx.globalAlpha = 0.35 + f.r * 0.12;
      ctx.beginPath();
      if (f.star) {
        for (let k = 0; k < 3; k++) {
          const a = f.turn + f.phase * 0.4 + k * Math.PI / 3, dx = Math.cos(a) * f.r * 1.7, dy = Math.sin(a) * f.r * 1.7;
          ctx.moveTo(x - dx, f.y - dy);
          ctx.lineTo(x + dx, f.y + dy);
        }
        ctx.stroke();
      } else {
        ctx.arc(x, f.y, f.r, 0, 7);
        ctx.fill();
      }
    });
    frame = requestAnimationFrame(draw); // the browser pauses this in background tabs
  }
  function start() {
    cancelAnimationFrame(frame);
    ctx.clearRect(0, 0, w, h);
    if (!still.matches) frame = requestAnimationFrame(t => { last = t; draw(t); });
  }
  addEventListener('resize', resize);
  still.addEventListener('change', start);
  resize();
  start();
}
