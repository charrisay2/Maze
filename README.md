# Maze Out — Giải phóng mũi tên

## Cấu trúc mã nguồn

```
index.html               giao diện và các lớp phủ (popup)
css/style.css            phong cách casual puzzle, khung dọc 9:16
js/core.js               kiểm tra level, đồ thị phụ thuộc, hình học đường trượt (thuần logic)
js/arrow.js              trạng thái mũi tên: idle / queued / flying / bumping / gone
js/game.js               luật chơi, mạng, đồng hồ, gợi ý, thắng/thua
js/renderer.js           vẽ bàn chơi, mũi tên, hạt, vòng va chạm (Canvas)
js/app.js                màn hình, HUD, popup, input, lưu tiến trình, âm thanh
js/level-repository.js   đọc levels/level-NN.json (dự phòng bundle khi mở file://)
levels/level-01..05.json dữ liệu 5 màn
levels/bundle.js         bản gộp dự phòng cho file:// (tự sinh)
tools/verify-levels.mjs  kiểm chứng mọi màn
tools/build-bundle.mjs   sinh lại bundle
```

**Điều khiển:** chạm vào bất kỳ ô nào của mũi tên để chọn; `Esc` tạm dừng hoặc đóng popup. Mũi tên bị chặn bởi một mũi tên đang bay sẽ tự xếp hàng và đi tiếp, không mất mạng.
