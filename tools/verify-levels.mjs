/*
 * Validator: checks every levels/level-NN.json file.
 * Usage: node tools/verify-levels.mjs
 * Exit code 1 if any level is invalid or unsolvable.
 */
import Core from "../js/core.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "levels");
const files = fs
  .readdirSync(dir)
  .filter((f) => /^level-\d+\.json$/.test(f))
  .sort();
let failed = 0;
if (!files.length) {
  console.error("No level files found in", dir);
  process.exit(1);
}
for (const f of files) {
  const num = Number(f.match(/level-(\d+)\.json/)[1]);
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  } catch (e) {
    console.error(`✗ ${f}: JSON lỗi: ${e.message}`);
    failed++;
    continue;
  }
  const res = Core.analyzeLevel(raw, num);
  const L = res.level,
    st = L.stats;
  if (!res.ok) {
    console.error(`✗ ${f}: ${res.errors.join("; ")}`);
    failed++;
    continue;
  }
  console.log(
    `✓ ${f} — "${L.name}" ${L.cols}×${L.rows}, ${st.arrowCount} mũi tên, ${st.arrowCells}/${st.boardCells} ô (${Math.round(st.fillRatio * 100)}%), ${st.totalCorners} góc, ${st.bentArrows} mũi tên gấp khúc, ${st.edges} quan hệ chặn, độ sâu ${st.maxDepth}, ${st.freeAtStart} mũi tên thoát ngay, ${st.solutionCount} thứ tự giải, thời gian ${L.time}s`,
  );
  console.log("  thứ tự giải mẫu: " + L.solutionOrder.join(" → "));
  console.log(
    Core.renderAscii(L)
      .split("\n")
      .map((l) => "  " + l)
      .join("\n"),
  );
  res.warnings.forEach((w) => console.log("  ! " + w));
}
if (failed) {
  console.error(`\n${failed} màn KHÔNG hợp lệ`);
  process.exit(1);
}
console.log(
  `\nTất cả ${files.length} màn đều hợp lệ và có ít nhất một thứ tự giải.`,
);
