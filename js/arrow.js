/*
 * Runtime arrow.
 *
 * States:
 *   idle    - resting on the board, owns its body cells
 *   queued  - player tapped it while an arrow that is already leaving (flying
 *             or itself queued) was in the way; it waits and launches
 *             automatically once the path is clear (no life lost)
 *   flying  - sliding out along its motion path (snake-style: head leads,
 *             tail follows). It owns every path cell until the tail passes it,
 *             which both frees cells behind and reserves cells ahead.
 *   bumping - blocked feedback: nudges towards the obstacle, turns red, returns
 *   gone    - completely outside the board, removed from the grid
 */
(function (root) {
  'use strict';
  var MO = root.MazeOut = root.MazeOut || {};
  var Core = MO.Core;

  var SPEED = 15;          // cells per second (frame-rate independent)
  var BUMP_TIME = 0.42;    // seconds

  class Arrow {
    constructor(def, index) {
      this.id = def.id;
      this.index = index;
      this.cells = def.cells;
      this.exitCells = def.exitCells;
      this.dir = def.dir;
      this.motion = def.motion;
      this.colorIndex = def.color != null ? def.color : index;
      this.pathCells = def.cells.concat(def.exitCells);
      this.speed = SPEED;
      this.reset();
    }

    reset() {
      this.state = 'idle';
      this.progress = 0;
      this.firstOwned = 0;
      this.bumpT = 0;
      this.bumpDuration = BUMP_TIME;
      this.flashT = 0;
      this.hintT = 0;
    }

    /** True when every cell in front of the head is empty. */
    isFree(occ, cols) {
      for (var i = 0; i < this.exitCells.length; i++) {
        var c = this.exitCells[i];
        if (occ[c.y * cols + c.x] != null) return false;
      }
      return true;
    }

    /**
     * Look at the cells ahead and classify what is in the way.
     * `stationary` is an arrow resting on the board (real obstacle -> penalty).
     * `moving` is an arrow that is already leaving (flying, or queued behind a
     * flying arrow). It will vacate the cell, so the polite response is to
     * queue behind it instead of taking a life.
     */
    inspect(occ, cols, byId) {
      var firstCell = null, stationary = null, moving = null;
      for (var i = 0; i < this.exitCells.length; i++) {
        var c = this.exitCells[i];
        var id = occ[c.y * cols + c.x];
        if (id == null || id === this.id) continue;
        if (!firstCell) firstCell = c;
        var other = byId.get(id);
        if (other && (other.state === 'flying' || other.state === 'queued')) {
          if (!moving) moving = other;
        } else if (!stationary) {
          stationary = other;
        }
      }
      return { firstCell: firstCell, stationary: stationary, moving: moving };
    }

    startFlying(game) {
      this.state = 'flying';
      this.progress = 0;
      this.firstOwned = 0;
      this.bumpT = 0;
      // Reserve the exit corridor immediately so no other arrow can cut in.
      for (var i = 0; i < this.exitCells.length; i++) {
        var c = this.exitCells[i];
        var k = c.y * game.cols + c.x;
        if (game.occ[k] == null) game.occ[k] = this.id;
      }
    }

    /**
     * Advance animation. Returns true on the frame the arrow becomes "gone".
     * Cell j of pathCells (tail = 0) is released once the tail has travelled
     * past j + 0.5 cells, so occupancy always matches the drawn body.
     */
    update(dt, game) {
      var finished = false;
      var cols = game.cols, occ = game.occ;
      if (this.state === 'flying') {
        this.progress += this.speed * dt;
        var pc = this.pathCells;
        while (this.firstOwned < pc.length && this.firstOwned + 0.5 < this.progress) {
          var c = pc[this.firstOwned];
          var k = c.y * cols + c.x;
          if (occ[k] === this.id) occ[k] = null;
          this.firstOwned++;
        }
        if (this.progress >= this.motion.total) {
          this.progress = this.motion.total;
          for (var i = this.firstOwned; i < pc.length; i++) {
            var cc = pc[i];
            var kk = cc.y * cols + cc.x;
            if (occ[kk] === this.id) occ[kk] = null;
          }
          this.firstOwned = pc.length;
          this.state = 'gone';
          finished = true;
        }
      } else if (this.state === 'bumping') {
        this.bumpT += dt;
        if (this.bumpT >= this.bumpDuration) {
          this.bumpT = 0;
          this.state = 'idle';
        }
      }
      if (this.flashT > 0) this.flashT = Math.max(0, this.flashT - dt);
      if (this.hintT > 0) this.hintT = Math.max(0, this.hintT - dt);
      return finished;
    }

    /** Visual forward nudge in cells while bumping (0 otherwise). */
    bumpOffset() {
      if (this.state !== 'bumping') return 0;
      var t = Math.min(1, this.bumpT / this.bumpDuration);
      return Math.sin(Math.PI * Math.pow(t, 0.8)) * 0.12;
    }

    /** Head position + tangent along the smooth motion path. */
    headSample() {
      return Core.sampleSmooth(this.motion.path, this.progress + this.motion.bodyLength);
    }

    /** Dense polyline of the body (tail -> head) in cell units. */
    bodyPolyline() {
      return Core.subPolyline(this.motion.path, this.progress, this.progress + this.motion.bodyLength);
    }
  }

  Arrow.SPEED = SPEED;
  MO.Arrow = Arrow;
})(typeof window !== 'undefined' ? window : this);
