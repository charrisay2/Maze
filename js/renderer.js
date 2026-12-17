/*
 * Canvas renderer. Draws the board panel, grid dots, arrows (rounded body +
 * soft arrowhead) and lightweight particle / ring effects.
 * All gameplay coordinates are in cell units; this class maps them to pixels.
 */
(function (root) {
  "use strict";
  var MO = (root.MazeOut = root.MazeOut || {});
  var Core = MO.Core;

  var PALETTE = [
    "#4F8EF7",
    "#FF7A6B",
    "#3DBE8B",
    "#F5B942",
    "#9B7EDE",
    "#2FB8C6",
    "#F27FA5",
    "#F2994A",
    "#5C6BC0",
    "#8BC34A",
  ];
  var PALETTE_RGB = PALETTE.map(hexToRgb);
  var RED = [229, 72, 77];

  // Arrow proportions, in cells. BODY_W is also used by nothing else; the
  // geometry of the motion path lives in Core (radius 0.3).
  var BODY_W = 0.34;
  var HEAD_W = 0.66;
  var HEAD_L = 0.58;
  var OUTLINE = 0.045;

  function hexToRgb(hex) {
    var h = hex.replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mixRgb(a, b, t) {
    t = Math.max(0, Math.min(1, t));
    return [
      Math.round(a[0] + (b[0] - a[0]) * t),
      Math.round(a[1] + (b[1] - a[1]) * t),
      Math.round(a[2] + (b[2] - a[2]) * t),
    ];
  }
  function rgb(c, a) {
    if (a == null) return "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")";
    return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")";
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.dpr = 1;
      this.w = 0;
      this.h = 0;
      this.cols = 0;
      this.rows = 0;
      this.cell = 40;
      this.ox = 0;
      this.oy = 0;
      this.particles = [];
      this.rings = [];
      this.shake = 0;
      this.time = 0;
      var self = this;
      this._onResize = function () {
        self.resize();
      };
      root.addEventListener("resize", this._onResize);
      if (root.ResizeObserver) {
        this._ro = new ResizeObserver(function () {
          self.resize();
        });
        this._ro.observe(canvas);
      }
    }

    setLevel(level) {
      this.cols = level.cols;
      this.rows = level.rows;
      this.particles = [];
      this.rings = [];
      this.shake = 0;
      this.layout();
    }

    resize() {
      var rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var dpr = Math.min(root.devicePixelRatio || 1, 2.5);
      this.dpr = dpr;
      this.w = rect.width;
      this.h = rect.height;
      var pw = Math.round(rect.width * dpr);
      var ph = Math.round(rect.height * dpr);
      if (this.canvas.width !== pw || this.canvas.height !== ph) {
        this.canvas.width = pw;
        this.canvas.height = ph;
      }
      this.layout();
    }

    layout() {
      if (!this.cols || !this.rows || !this.w || !this.h) return;
      var padX = 13,
        padY = 13;
      var cell = Math.min(
        (this.w - padX * 2) / this.cols,
        (this.h - padY * 2) / this.rows,
      );
      cell = Math.max(10, Math.floor(cell * 2) / 2);
      this.cell = cell;
      this.ox = (this.w - cell * this.cols) / 2;
      this.oy = (this.h - cell * this.rows) / 2;
    }

    toCell(clientX, clientY) {
      var rect = this.canvas.getBoundingClientRect();
      var px = clientX - rect.left;
      var py = clientY - rect.top;
      var cx = (px - this.ox) / this.cell;
      var cy = (py - this.oy) / this.cell;
      if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return null;
      return { x: Math.floor(cx), y: Math.floor(cy) };
    }

    roundRect(ctx, x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    /* ---------------- effects ---------------- */

    addShake(amount) {
      this.shake = Math.max(this.shake, amount);
    }

    addRing(cell, color, maxR) {
      this.rings.push({
        x: cell.x + 0.5,
        y: cell.y + 0.5,
        t: 0,
        dur: 0.45,
        color: color || RED,
        maxR: maxR || 0.8,
      });
    }

    spawnLaunch(arrow) {
      var hs = arrow.headSample();
      var base =
        PALETTE[
          ((arrow.colorIndex % PALETTE.length) + PALETTE.length) %
            PALETTE.length
        ];
      var dirAngle = Math.atan2(hs.ty, hs.tx);
      for (var i = 0; i < 7; i++) {
        var ang = dirAngle + (Math.random() - 0.5) * 1.9;
        var sp = 1.4 + Math.random() * 2.4;
        this.particles.push({
          x: hs.x,
          y: hs.y,
          vx: Math.cos(ang) * sp,
          vy: Math.sin(ang) * sp,
          life: 0.3 + Math.random() * 0.2,
          max: 0.5,
          size: 0.045 + Math.random() * 0.05,
          color: base,
          drag: 2.6,
        });
      }
    }

    celebrate() {
      for (var i = 0; i < 90; i++) {
        this.particles.push({
          x: Math.random() * (this.cols + 2) - 1,
          y: -0.4 - Math.random() * 2.2,
          vx: (Math.random() - 0.5) * 3.2,
          vy: 1.6 + Math.random() * 3.6,
          life: 1.5 + Math.random() * 1.3,
          max: 2.8,
          size: 0.055 + Math.random() * 0.075,
          color: PALETTE[i % PALETTE.length],
          drag: 0.35,
          gravity: 2.6,
          confetti: true,
          rot: Math.random() * 6.28,
          spin: (Math.random() - 0.5) * 9,
        });
      }
    }

    updateEffects(dt) {
      var i, p;
      for (i = this.particles.length - 1; i >= 0; i--) {
        p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          this.particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.gravity) p.vy += p.gravity * dt;
        var drag = Math.exp(-(p.drag || 0) * dt);
        p.vx *= drag;
        p.vy *= drag;
        if (p.spin) p.rot += p.spin * dt;
      }
      for (i = this.rings.length - 1; i >= 0; i--) {
        this.rings[i].t += dt;
        if (this.rings[i].t >= this.rings[i].dur) this.rings.splice(i, 1);
      }
    }

    /* ---------------- drawing ---------------- */

    render(game, dt) {
      var ctx = this.ctx;
      if (!this.w || !this.h) return;
      this.time += dt;
      this.updateEffects(dt);

      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, this.w, this.h);
      if (!this.cols || !this.rows) return;

      ctx.save();
      if (this.shake > 0.1) {
        ctx.translate(
          (Math.random() - 0.5) * this.shake,
          (Math.random() - 0.5) * this.shake,
        );
        this.shake = Math.max(0, this.shake - dt * 34);
      }

      this.drawBoard(ctx);
      if (game) {
        for (var i = 0; i < game.arrows.length; i++) {
          var a = game.arrows[i];
          if (a.state !== "gone") this.drawArrow(ctx, a);
        }
      }
      this.drawRings(ctx);
      this.drawParticles(ctx);
      ctx.restore();
    }

    drawBoard(ctx) {
      var cell = this.cell,
        ox = this.ox,
        oy = this.oy;
      var bw = this.cols * cell,
        bh = this.rows * cell;
      var pad = Math.max(6, Math.round(cell * 0.13));

      ctx.save();
      ctx.shadowColor = "rgba(43, 49, 66, 0.12)";
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 8;
      this.roundRect(
        ctx,
        ox - pad,
        oy - pad,
        bw + pad * 2,
        bh + pad * 2,
        Math.max(16, cell * 0.34),
      );
      ctx.fillStyle = "#FFFDF8";
      ctx.fill();
      ctx.restore();

      this.roundRect(
        ctx,
        ox - pad,
        oy - pad,
        bw + pad * 2,
        bh + pad * 2,
        Math.max(16, cell * 0.34),
      );
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#ECE3D4";
      ctx.stroke();

      // Grid dots: a calm hint of the underlying grid.
      var dotR = Math.max(1.2, cell * 0.032);
      ctx.fillStyle = "rgba(43, 49, 66, 0.085)";
      for (var gy = 0; gy < this.rows; gy++) {
        for (var gx = 0; gx < this.cols; gx++) {
          ctx.beginPath();
          ctx.arc(
            ox + (gx + 0.5) * cell,
            oy + (gy + 0.5) * cell,
            dotR,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      }
    }

    drawArrow(ctx, a) {
      var cell = this.cell;
      var base =
        PALETTE_RGB[
          ((a.colorIndex % PALETTE_RGB.length) + PALETTE_RGB.length) %
            PALETTE_RGB.length
        ];

      // Red tint: full while bumping (fading back at the very end), pulsing
      // when this arrow is the obstacle that just blocked another one.
      var red = 0;
      if (a.state === "bumping") {
        red = Math.min(1, (a.bumpDuration - a.bumpT) / 0.08);
      }
      if (a.flashT > 0) {
        var f = Math.sin(Math.min(1, a.flashT / 0.55) * Math.PI);
        red = Math.max(red, f * 0.9);
      }
      var col = mixRgb(base, RED, red);
      var fill = rgb(col);

      var dir = Core.DIRS[a.dir];
      var bump = a.bumpOffset();
      ctx.save();
      ctx.translate(
        this.ox + dir.x * bump * cell,
        this.oy + dir.y * bump * cell,
      );

      // Hint glow
      var glow = 0;
      if (a.hintT > 0) {
        var fade = Math.min(1, a.hintT / 0.35);
        glow = fade * (0.62 + 0.38 * Math.sin(this.time * 7));
      }
      if (glow > 0) {
        ctx.shadowColor =
          "rgba(79, 142, 247, " + (0.85 * glow).toFixed(3) + ")";
        ctx.shadowBlur = cell * 0.62 * (0.7 + 0.3 * Math.sin(this.time * 7));
      }

      // Body: thick rounded stroke, white outline first for a crisp edge.
      var pts = a.bodyPolyline();
      if (pts.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(pts[0].x * cell, pts[0].y * cell);
        for (var i = 1; i < pts.length; i++)
          ctx.lineTo(pts[i].x * cell, pts[i].y * cell);
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.strokeStyle = "#FFFDF8";
        ctx.lineWidth = (BODY_W + OUTLINE * 2) * cell;
        ctx.stroke();
        ctx.strokeStyle = fill;
        ctx.lineWidth = BODY_W * cell;
        ctx.stroke();
      }

      // Arrowhead: soft triangle centred on the head sample.
      var hs = a.headSample();
      var hx = hs.x * cell,
        hy = hs.y * cell;
      var tx = hs.tx,
        ty = hs.ty;
      var nx = -ty,
        ny = tx;
      var tipX = hx + tx * HEAD_L * 0.55 * cell,
        tipY = hy + ty * HEAD_L * 0.55 * cell;
      var baseX = hx - tx * HEAD_L * 0.45 * cell,
        baseY = hy - ty * HEAD_L * 0.45 * cell;
      var half = HEAD_W * 0.5 * cell;
      var lX = baseX + nx * half,
        lY = baseY + ny * half;
      var rX = baseX - nx * half,
        rY = baseY - ny * half;
      var roundPx = cell * 0.12;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(lX, lY);
      ctx.lineTo(rX, rY);
      ctx.closePath();
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#FFFDF8";
      ctx.lineWidth = roundPx + OUTLINE * 2 * cell;
      ctx.stroke();
      ctx.fillStyle = fill;
      ctx.strokeStyle = fill;
      ctx.lineWidth = roundPx;
      ctx.fill();
      ctx.stroke();

      // Waiting indicator for queued arrows.
      if (a.state === "queued") {
        var pr = cell * (0.54 + 0.07 * Math.sin(this.time * 9));
        ctx.beginPath();
        ctx.arc(hx, hy, pr, 0, Math.PI * 2);
        ctx.strokeStyle = rgb(col, 0.55);
        ctx.lineWidth = Math.max(2, cell * 0.045);
        ctx.stroke();
      }

      ctx.restore();
    }

    drawRings(ctx) {
      var cell = this.cell,
        ox = this.ox,
        oy = this.oy;
      for (var i = 0; i < this.rings.length; i++) {
        var r = this.rings[i];
        var e = Math.min(1, r.t / r.dur);
        var ease = 1 - Math.pow(1 - e, 3);
        var radius = (0.18 + (r.maxR - 0.18) * ease) * cell;
        ctx.beginPath();
        ctx.arc(ox + r.x * cell, oy + r.y * cell, radius, 0, Math.PI * 2);
        ctx.strokeStyle = rgb(r.color, (1 - e) * 0.9);
        ctx.lineWidth = Math.max(2, cell * 0.07 * (1 - e * 0.6));
        ctx.stroke();
      }
    }

    drawParticles(ctx) {
      var cell = this.cell,
        ox = this.ox,
        oy = this.oy;
      for (var i = 0; i < this.particles.length; i++) {
        var p = this.particles[i];
        var k = Math.max(0, Math.min(1, p.life / p.max));
        var px = ox + p.x * cell,
          py = oy + p.y * cell;
        ctx.globalAlpha = Math.min(1, k * 1.8);
        if (p.confetti) {
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          var w = p.size * cell * 1.5,
            h = p.size * cell * 0.85;
          ctx.fillRect(-w / 2, -h / 2, w, h);
          ctx.restore();
        } else {
          ctx.beginPath();
          ctx.arc(px, py, p.size * cell * (0.45 + 0.55 * k), 0, Math.PI * 2);
          ctx.fillStyle = p.color;
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  Renderer.PALETTE = PALETTE;
  MO.Renderer = Renderer;
})(typeof window !== "undefined" ? window : this);
