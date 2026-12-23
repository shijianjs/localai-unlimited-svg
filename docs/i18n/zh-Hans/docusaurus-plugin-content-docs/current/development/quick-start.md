---
sidebar_position: 1
title: 快速开始
---

# 快速开始（贡献者）

仓库按三层扩展点划分，外加生成脚本与验证记录：

```
backend/    patched llama.cpp gRPC server：Dockerfile、CUDA 变体、补丁、构建脚本
models/     模型注册表生成脚本 + gallery/library YAML 索引
backends/   后端注册表生成脚本 + gallery/library YAML 索引
addons/     「图片转 SVG」插件：manifest、Go idle 可执行文件、TypeScript UI、打包脚本
scripts/    apply_sources、install_addon、package_addon、generate_addon_index、verify_e2e
tests/      生成注册表的 Python 单元测试
docs/       本站点，以及仓库内的 addon.md / registry.md / verification.md
```

## 校验注册表

```bash
python models/generate.py      # 默认 --region both -> models/dist/{cn,intl}/
python backends/generate.py    # -> backends/dist/{cn,intl}/
python -m unittest discover -s tests -v
```

## 构建插件 UI

```bash
cd addons/image-to-svg/ui
npm ci
npm run typecheck
npm run build
```

`build.mjs` 用 esbuild 打包 `index.ts`，把组件 `.css` 以文本内联，并拒绝任何 `import react` 或 `require()` 的 bundle。React 只出现在 `createAddon` 挂载桥接处。

## 本地打包与安装

```bash
bash scripts/build_addon.sh
python scripts/install_addon.py --url http://localhost:6547
# 打开 http://localhost:6547/app/addons/image-to-svg/convert
```

## 端到端验证

```bash
PYTHONPATH=/path/to/unlimited-svg-local \
  python scripts/verify_e2e.py \
  --url http://localhost:6547 \
  --image /path/to/input.png \
  --out output.svg
```

分层边界见[三层架构](./architecture.md)，已验证的结论见[验证记录](./verification.md)。
