---
sidebar_position: 5
title: 验证记录
---

# 验证要点

完整的逐条记录见仓库内的 `docs/verification.md`。以下 milestone 都是真实端到端跑通的。

## 推理与预处理

- **浏览器预处理 == Pillow**：`max diff 0`，0 个差异像素。
- **真实推理**（输入图 → patched gRPC 后端 → SVG）：HTTP 200，57 569 字符 SVG / 53.9 s（GPU），显存 9 066 MiB。
- **GGML_NATIVE=OFF**：二分确认 CI GPU 镜像 EOF 根因是 `-march=native` 编出的 `libggml-cpu.so` 在别的 CPU 上 SIGILL；修复后 CI run `51069658743` 全绿、E2E 通过。
- **CPU/GPU OCI 镜像**以 flat `run.sh` 布局安装进 `/backends` 并出现在「已安装」；需去掉 `EXTERNAL_GRPC_BACKENDS`，否则会盖掉已安装后端。

## UI

- 单 shadow root 原生保留模式 DOM + `adoptedStyleSheets`，`<ish-*>` 语义标签，`<iconify-icon>` 图标，primary 按钮用 `--dk-on-accent`；
- 详情弹窗 1280×824，关闭按钮右上角（距右 18 px），对比两栏 592×592，`Escape` 关闭；
- 卡片操作行单行不换行：首个带文字主按钮 + 其余纯图标带 `title`/`aria-label`；
- 空态按钮图标继承 `--dk-on-accent`，只有独立插画用 `--dk-muted`；
- 全程中英双语，区域地址自动切换，「初始化」页可注册模型/后端源。

## 测试

```bash
python -m unittest discover -s tests -v   # 11 项注册表测试 OK
cd addons/image-to-svg/ui && npm run typecheck && npm run build
```

详细记录见 `docs/verification.md` 与 `docs/addon.md`。
