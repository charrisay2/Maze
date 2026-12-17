/*
 * Maze Out - core logic (pure JavaScript, no DOM).
 * Loaded as a classic script in the browser (window.MazeOut.Core) and as a
 * CommonJS module by the Node tools (validator / level generator).
 *
 * Coordinate system: cell (x, y), x grows to the right, y grows downwards.
 * An arrow path is an array of cells ordered from tail to head. The direction
 * of the head is the direction of the last segment (previous cell -> head).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.MazeOut = root.MazeOut || {};
    root.MazeOut.Core = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var DIRS = {
    up: { x: 0, y: -1 },
    right: { x: 1, y: 0 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
  };
  var DIR_NAMES = ["up", "right", "down", "left"];

  function key(x, y) {
    return x + "," + y;
  }
  function inBounds(x, y, cols, rows) {
    return x >= 0 && y >= 0 && x < cols && y < rows;
  }

  function dirFromDelta(dx, dy) {
    for (var i = 0; i < DIR_NAMES.length; i++) {
      var d = DIRS[DIR_NAMES[i]];
      if (d.x === dx && d.y === dy) return DIR_NAMES[i];
    }
    return null;
  }

  /** Number of single-cell steps from the head cell to a centre one cell
   *  outside the board, moving in `dir`. 1 means the head is on the border
   *  and points straight out. */
  function stepsToExit(x, y, dir, cols, rows) {
    var d = DIRS[dir];
    var steps = 1;
    var cx = x + d.x,
      cy = y + d.y;
    while (inBounds(cx, cy, cols, rows)) {
      steps++;
      cx += d.x;
      cy += d.y;
    }
    return steps;
  }

  /** Cells strictly in front of the head until the board edge. */
  function computeExitCells(head, dir, cols, rows) {
    var d = DIRS[dir];
    var cells = [];
    var x = head.x + d.x,
      y = head.y + d.y;
    while (inBounds(x, y, cols, rows)) {
      cells.push({ x: x, y: y });
      x += d.x;
      y += d.y;
    }
    return cells;
  }

  /* ------------------------------------------------------------------ */
  /* Smooth path geometry                                               */
  /* ------------------------------------------------------------------ */

  /**
   * Build a densely sampled polyline where every 90-degree corner of the raw
   * path is replaced by a quadratic Bezier fillet (control point = corner).
   * Returns { pts, cum, length } with cum[i] = arc length up to pts[i].
   */
  function buildSmoothPath(rawPoints, radius) {
    var pts = [];
    function push(p) {
      var last = pts[pts.length - 1];
      if (
        !last ||
        Math.abs(last.x - p.x) > 1e-7 ||
        Math.abs(last.y - p.y) > 1e-7
      ) {
        pts.push({ x: p.x, y: p.y });
      }
    }
    push(rawPoints[0]);
    for (var i = 1; i < rawPoints.length - 1; i++) {
      var p0 = rawPoints[i - 1],
        p1 = rawPoints[i],
        p2 = rawPoints[i + 1];
      var inDx = p1.x - p0.x,
        inDy = p1.y - p0.y;
      var outDx = p2.x - p1.x,
        outDy = p2.y - p1.y;
      var lenIn = Math.hypot(inDx, inDy),
        lenOut = Math.hypot(outDx, outDy);
      if (lenIn < 1e-9 || lenOut < 1e-9) continue;
      var ux = inDx / lenIn,
        uy = inDy / lenIn;
      var vx = outDx / lenOut,
        vy = outDy / lenOut;
      // collinear -> no corner
      if (Math.abs(ux - vx) < 1e-6 && Math.abs(uy - vy) < 1e-6) {
        push(p1);
        continue;
      }
      var r = Math.min(radius, lenIn / 2, lenOut / 2);
      var ax = p1.x - ux * r,
        ay = p1.y - uy * r;
      var bx = p1.x + vx * r,
        by = p1.y + vy * r;
      push({ x: ax, y: ay });
      var N = 6;
      for (var k = 1; k <= N; k++) {
        var t = k / N,
          mt = 1 - t;
        push({
          x: mt * mt * ax + 2 * mt * t * p1.x + t * t * bx,
          y: mt * mt * ay + 2 * mt * t * p1.y + t * t * by,
        });
      }
    }
    push(rawPoints[rawPoints.length - 1]);

    var cum = [0];
    for (var j = 1; j < pts.length; j++) {
      cum.push(
        cum[j - 1] +
          Math.hypot(pts[j].x - pts[j - 1].x, pts[j].y - pts[j - 1].y),
      );
    }
    return { pts: pts, cum: cum, length: cum[cum.length - 1] };
  }

  function _segTangent(path, i) {
    var a = path.pts[i],
      b = path.pts[i + 1];
    var dx = b.x - a.x,
      dy = b.y - a.y;
    var len = Math.hypot(dx, dy);
    if (len < 1e-9) return null;
    return { x: dx / len, y: dy / len };
  }

  /** Position + unit tangent at arc-length s along a smooth path. */
  function sampleSmooth(path, s) {
    var pts = path.pts,
      cum = path.cum,
      n = pts.length;
    var last = n - 1;
    if (s <= 0) {
      var t0 = _segTangent(path, 0) || { x: 1, y: 0 };
      return { x: pts[0].x, y: pts[0].y, tx: t0.x, ty: t0.y };
    }
    if (s >= path.length) {
      var t1 = _segTangent(path, last - 1) || { x: 1, y: 0 };
      return { x: pts[last].x, y: pts[last].y, tx: t1.x, ty: t1.y };
    }
    var lo = 0,
      hi = last;
    while (hi - lo > 1) {
      var mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    var segLen = cum[hi] - cum[lo];
    var f = segLen > 1e-9 ? (s - cum[lo]) / segLen : 0;
    var a = pts[lo],
      b = pts[hi];
    var tx = segLen > 1e-9 ? (b.x - a.x) / segLen : 1;
    var ty = segLen > 1e-9 ? (b.y - a.y) / segLen : 0;
    return {
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
      tx: tx,
      ty: ty,
    };
  }

  /** Portion of a smooth path between arc-lengths s0 and s1. */
  function subPolyline(path, s0, s1) {
    var out = [];
    if (s1 <= s0) return out;
    s0 = Math.max(0, s0);
    s1 = Math.min(path.length, s1);
    if (s1 <= s0) return out;
    var a = sampleSmooth(path, s0);
    out.push({ x: a.x, y: a.y });
    var pts = path.pts,
      cum = path.cum;
    for (var i = 1; i < pts.length - 1; i++) {
      if (cum[i] > s0 + 1e-6 && cum[i] < s1 - 1e-6)
        out.push({ x: pts[i].x, y: pts[i].y });
    }
    var b = sampleSmooth(path, s1);
    out.push({ x: b.x, y: b.y });
    return out;
  }

  /**
   * Motion data for one arrow.
   *  - path: smooth path from the tail centre, through the body, through the
   *    exit corridor and far outside the board.
   *  - bodyLength: arc length from tail centre to head centre (constant).
   *  - exitS: arc length at which the tail centre leaves the board.
   *  - total: progress value at which the arrow is completely outside.
   * progress is measured as the distance travelled by the TAIL along the path.
   */
  function buildArrowMotion(cells, dir, cols, rows, radius) {
    var R = radius == null ? 0.3 : radius;
    var n = cells.length;
    var d = DIRS[dir];
    var head = cells[n - 1];
    var steps = stepsToExit(head.x, head.y, dir, cols, rows);
    var rawBody = cells.map(function (c) {
      return { x: c.x + 0.5, y: c.y + 0.5 };
    });
    var rawExit = rawBody.slice();
    for (var k = 1; k <= steps; k++) {
      rawExit.push({ x: head.x + 0.5 + d.x * k, y: head.y + 0.5 + d.y * k });
    }
    var rawFull = rawExit.slice();
    var extra = n + 6;
    for (var k2 = steps + 1; k2 <= steps + extra; k2++) {
      rawFull.push({ x: head.x + 0.5 + d.x * k2, y: head.y + 0.5 + d.y * k2 });
    }
    var bodyLength = buildSmoothPath(rawBody, R).length;
    var exitS = buildSmoothPath(rawExit, R).length;
    var path = buildSmoothPath(rawFull, R);
    var margin = 0.12;
    return {
      path: path,
      bodyLength: bodyLength,
      exitS: exitS,
      total: exitS + margin,
      steps: steps,
      exitCells: computeExitCells(head, dir, cols, rows),
    };
  }

  /* ------------------------------------------------------------------ */
  /* Level analysis / solver                                            */
  /* ------------------------------------------------------------------ */

  function defaultId(i) {
    return i < 26 ? String.fromCharCode(65 + i) : "A" + i;
  }

  function topologicalOrder(arrows) {
    var done = {};
    var order = [];
    while (order.length < arrows.length) {
      var pick = null;
      for (var i = 0; i < arrows.length; i++) {
        var a = arrows[i];
        if (done[a.id]) continue;
        var ok = true;
        for (var j = 0; j < a.blockers.length; j++) {
          if (!done[a.blockers[j]]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          pick = a;
          break;
        }
      }
      if (!pick) return null;
      done[pick.id] = true;
      order.push(pick.id);
    }
    return order;
  }

  /** Number of valid removal orders (topological orders). -1 if too large. */
  function countOrders(arrows) {
    var n = arrows.length;
    if (n > 16) return -1;
    var idx = {};
    arrows.forEach(function (a, i) {
      idx[a.id] = i;
    });
    var bm = arrows.map(function (a) {
      var m = 0;
      a.blockers.forEach(function (b) {
        m |= 1 << idx[b];
      });
      return m;
    });
    var size = 1 << n;
    var dp = new Float64Array(size);
    dp[0] = 1;
    for (var mask = 0; mask < size; mask++) {
      var v = dp[mask];
      if (v === 0) continue;
      for (var i = 0; i < n; i++) {
        if (mask & (1 << i)) continue;
        if ((bm[i] & ~mask) === 0) dp[mask | (1 << i)] += v;
      }
    }
    return dp[size - 1];
  }

  /** Simulate a removal order against the real occupancy (safety net). */
  function verifySolution(level, order) {
    if (!Array.isArray(order) || order.length !== level.arrows.length)
      return false;
    var byId = {};
    level.arrows.forEach(function (a) {
      byId[a.id] = a;
    });
    var removed = {};
    var occ = {};
    level.arrows.forEach(function (a) {
      a.cells.forEach(function (c) {
        occ[key(c.x, c.y)] = a.id;
      });
    });
    for (var i = 0; i < order.length; i++) {
      var a = byId[order[i]];
      if (!a || removed[a.id]) return false;
      for (var j = 0; j < a.exitCells.length; j++) {
        var c = a.exitCells[j];
        var o = occ[key(c.x, c.y)];
        if (o && o !== a.id) return false;
      }
      a.cells.forEach(function (c) {
        if (occ[key(c.x, c.y)] === a.id) delete occ[key(c.x, c.y)];
      });
      removed[a.id] = true;
    }
    return true;
  }

  /**
   * Validate + normalise raw JSON level data.
   * Returns { ok, errors, warnings, level }.
   */
  function analyzeLevel(raw, index) {
    var errors = [];
    var warnings = [];
    var num = index == null ? 1 : index;
    var level = {
      index: num,
      id: raw && raw.id != null ? String(raw.id) : String(num),
      name: raw && raw.name ? String(raw.name) : "Màn " + num,
      subtitle: raw && raw.subtitle ? String(raw.subtitle) : "",
      tip: raw && raw.tip ? String(raw.tip) : "",
      cols: 0,
      rows: 0,
      time: 90,
      lives: 3,
      paletteShift: 0,
      arrows: [],
      solutionOrder: [],
      solvable: false,
      stats: null,
    };
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      errors.push("Dữ liệu màn không phải là object JSON");
      return { ok: false, errors: errors, warnings: warnings, level: level };
    }
    var cols = Number(raw.cols),
      rows = Number(raw.rows);
    if (
      !Number.isInteger(cols) ||
      !Number.isInteger(rows) ||
      cols < 3 ||
      rows < 3 ||
      cols > 12 ||
      rows > 12
    ) {
      errors.push("cols/rows phải là số nguyên trong khoảng 3..12");
    }
    level.cols = cols;
    level.rows = rows;
    if (raw.time != null) {
      if (Number.isFinite(Number(raw.time)) && Number(raw.time) > 0)
        level.time = Number(raw.time);
      else errors.push("time phải là số dương");
    }
    if (raw.lives != null) {
      if (Number.isInteger(raw.lives) && raw.lives > 0 && raw.lives <= 9)
        level.lives = raw.lives;
      else errors.push("lives phải là số nguyên 1..9");
    }
    if (Number.isInteger(raw.paletteShift))
      level.paletteShift = raw.paletteShift;
    if (!Array.isArray(raw.arrows) || raw.arrows.length === 0) {
      errors.push("arrows phải là mảng không rỗng");
      return { ok: false, errors: errors, warnings: warnings, level: level };
    }
    if (raw.arrows.length > 24) errors.push("Tối đa 24 mũi tên mỗi màn");

    var owner = {};
    var ids = {};
    var arrows = [];
    var bad = false;

    raw.arrows.forEach(function (ra, i) {
      var id = ra && ra.id != null ? String(ra.id) : defaultId(i);
      if (ids[id]) {
        errors.push('Trùng id mũi tên "' + id + '"');
        bad = true;
      }
      ids[id] = true;
      if (!ra || !Array.isArray(ra.path) || ra.path.length < 2) {
        errors.push("Mũi tên " + id + ": path cần ít nhất 2 ô");
        bad = true;
        return;
      }
      var cells = [];
      var self = {};
      ra.path.forEach(function (pt, k) {
        if (!Array.isArray(pt) || pt.length < 2) {
          errors.push("Mũi tên " + id + ": toạ độ ô phải có dạng [x, y]");
          bad = true;
          return;
        }
        var x = Number(pt[0]),
          y = Number(pt[1]);
        if (
          !Number.isInteger(x) ||
          !Number.isInteger(y) ||
          !inBounds(x, y, cols, rows)
        ) {
          errors.push(
            "Mũi tên " +
              id +
              ": ô [" +
              pt +
              "] nằm ngoài bàn hoặc không phải số nguyên",
          );
          bad = true;
          return;
        }
        if (k > 0) {
          var p = cells[cells.length - 1];
          if (!p || Math.abs(p.x - x) + Math.abs(p.y - y) !== 1) {
            errors.push(
              "Mũi tên " + id + ": các ô liên tiếp phải kề nhau (4 hướng)",
            );
            bad = true;
          }
        }
        var kk = key(x, y);
        if (self[kk]) {
          errors.push(
            "Mũi tên " + id + ": path tự cắt tại ô (" + x + "," + y + ")",
          );
          bad = true;
        } else if (owner[kk] != null) {
          errors.push(
            "Ô (" +
              x +
              "," +
              y +
              ") bị chiếm bởi cả " +
              owner[kk] +
              " và " +
              id,
          );
          bad = true;
        }
        self[kk] = true;
        owner[kk] = id;
        cells.push({ x: x, y: y });
      });
      if (cells.length >= 2) {
        arrows.push({
          id: id,
          cells: cells,
          exitCells: [],
          dir: null,
          length: cells.length,
          corners: 0,
          blockers: [],
          color: Number.isInteger(ra.color) ? ra.color : null,
        });
      }
    });

    if (bad)
      return { ok: false, errors: errors, warnings: warnings, level: level };

    // Second pass: head direction, exit cells, blockers, corner counts.
    arrows.forEach(function (a) {
      var n = a.cells.length;
      var head = a.cells[n - 1],
        prev = a.cells[n - 2];
      a.dir = dirFromDelta(head.x - prev.x, head.y - prev.y);
      a.exitCells = computeExitCells(head, a.dir, cols, rows);
      var selfSet = {};
      a.cells.forEach(function (c) {
        selfSet[key(c.x, c.y)] = true;
      });
      var selfHit = a.exitCells.some(function (c) {
        return selfSet[key(c.x, c.y)];
      });
      if (selfHit)
        errors.push(
          "Mũi tên " + a.id + ": đầu mũi tên hướng vào chính thân nó",
        );
      var bl = [];
      a.exitCells.forEach(function (c) {
        var o = owner[key(c.x, c.y)];
        if (o && o !== a.id && bl.indexOf(o) === -1) bl.push(o);
      });
      a.blockers = bl;
      var corners = 0;
      for (var k = 2; k < n; k++) {
        var d1 = dirFromDelta(
          a.cells[k - 1].x - a.cells[k - 2].x,
          a.cells[k - 1].y - a.cells[k - 2].y,
        );
        var d2 = dirFromDelta(
          a.cells[k].x - a.cells[k - 1].x,
          a.cells[k].y - a.cells[k - 1].y,
        );
        if (d1 !== d2) corners++;
      }
      a.corners = corners;
      a.motion = buildArrowMotion(a.cells, a.dir, cols, rows);
    });

    if (errors.length)
      return { ok: false, errors: errors, warnings: warnings, level: level };

    var order = topologicalOrder(arrows);
    var solvable = !!order && verifySolution({ arrows: arrows }, order);
    if (!order)
      errors.push("Không có thứ tự giải hợp lệ: đồ thị phụ thuộc bị vòng lặp");
    else if (!solvable)
      errors.push("Lỗi nội bộ: thứ tự giải tìm được không mô phỏng đúng");

    var byId = {};
    arrows.forEach(function (a) {
      byId[a.id] = a;
    });
    var depth = {},
      maxDepth = 0,
      totalCorners = 0,
      totalCells = 0,
      edges = 0,
      bent = 0;
    arrows.forEach(function (a) {
      totalCorners += a.corners;
      if (a.corners > 0) bent++;
      totalCells += a.cells.length;
      edges += a.blockers.length;
    });
    if (order) {
      order.forEach(function (id) {
        var a = byId[id],
          d = 1;
        a.blockers.forEach(function (b) {
          d = Math.max(d, (depth[b] || 0) + 1);
        });
        depth[id] = d;
        if (d > maxDepth) maxDepth = d;
      });
    }
    var freeAtStart = arrows.filter(function (a) {
      return a.blockers.length === 0;
    }).length;

    level.arrows = arrows;
    level.solutionOrder = order || [];
    level.solvable = solvable;
    level.stats = {
      arrowCount: arrows.length,
      boardCells: cols * rows,
      arrowCells: totalCells,
      fillRatio: cols * rows > 0 ? totalCells / (cols * rows) : 0,
      totalCorners: totalCorners,
      bentArrows: bent,
      maxCorners: arrows.reduce(function (m, a) {
        return Math.max(m, a.corners);
      }, 0),
      edges: edges,
      maxDepth: maxDepth,
      freeAtStart: freeAtStart,
      solutionCount: order ? countOrders(arrows) : 0,
      totalLength: arrows.reduce(function (s, a) {
        return s + (a.length - 1);
      }, 0),
    };

    if (order) {
      arrows.forEach(function (a) {
        if (a.blockers.length === 0 && freeAtStart > 2) {
          warnings.push("Mũi tên " + a.id + " không bị chặn (khá dễ)");
        }
      });
    }

    return {
      ok: errors.length === 0,
      errors: errors,
      warnings: warnings,
      level: level,
    };
  }

  /** ASCII preview of a normalised level (for tools / debugging). */
  function renderAscii(level) {
    var grid = [];
    for (var y = 0; y < level.rows; y++) {
      var row = [];
      for (var x = 0; x < level.cols; x++) row.push(".");
      grid.push(row);
    }
    level.arrows.forEach(function (a) {
      a.cells.forEach(function (c) {
        var ch = a.id.length === 1 ? a.id : a.id[0];
        grid[c.y][c.x] = ch;
      });
    });
    return grid
      .map(function (r) {
        return r.join(" ");
      })
      .join("\n");
  }

  return {
    DIRS: DIRS,
    DIR_NAMES: DIR_NAMES,
    key: key,
    inBounds: inBounds,
    dirFromDelta: dirFromDelta,
    stepsToExit: stepsToExit,
    computeExitCells: computeExitCells,
    buildSmoothPath: buildSmoothPath,
    sampleSmooth: sampleSmooth,
    subPolyline: subPolyline,
    buildArrowMotion: buildArrowMotion,
    topologicalOrder: topologicalOrder,
    countOrders: countOrders,
    verifySolution: verifySolution,
    analyzeLevel: analyzeLevel,
    renderAscii: renderAscii,
  };
});
