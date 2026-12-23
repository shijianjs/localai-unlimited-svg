---
sidebar_position: 1
slug: /intro
title: 简介
---

# 这是什么？

它让 [Unlimited-SVG](https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF) 作为一等公民在 [LocalAI](https://github.com/mudler/LocalAI) 里可用：不离开 LocalAI 界面、不用自己编译，上传图片即可拿到 SVG。

Unlimited-SVG 是一个基于修改版 `llama.cpp` 的图片转 SVG 模型。上游 LocalAI 无法加载它的 `unlimitedsvg` projector，因此本项目提供打过补丁的推理引擎、按 LocalAI 注册表格式声明模型，并加了一个「图片转 SVG」UI 插件把三者串起来。

## 三层

| 层 | 本仓库产物 | LocalAI 里的用法 |
| --- | --- | --- |
| 推理引擎 | CPU / CUDA 12 两个 OCI 镜像里的 patched `grpc-server` | 在「后端 → 可用」安装，或通过 `EXTERNAL_GRPC_BACKENDS` 挂载 |
| 模型注册表 | 官方全部 5 档量化（外加 BF16 投影变体）的 gallery + library 双格式索引，分 cn/intl 两版 | 注册为 library source（插件「初始化」页一键完成） |
| UI 插件 | `image-to-svg` 插件（原生保留模式、中英双语） | 安装 Release zip，或注册 `addons-index-cn/intl.yaml` |

## 能做什么

- 上传一张或多张图片，调 temperature / top_p / top_k / max_tokens，同一张图反复试验或批量生成；
- SVG 边生成边流式预览，并可回放绘制过程；
- 详情弹窗四个 tab：预览、对比（原图 vs SVG）、源码、回放；
- IndexedDB 持久化历史，刷新不丢，也不会被「批量生成」重跑；
- 插件「初始化」页按当前区域一键注册引擎与模型索引（中国大陆 / 国际）；
- 中英双语，中文默认走国内可达镜像。

## 接下来

- [安装](./installation.md) — 装插件、初始化注册表、安装后端；
- [使用插件](./using.md) — 工作区、参数、流式、回放与历史；
- [实践经验](./practices.md) — 局部截图粘贴返工、多轮对比、在 Inkscape 里精修 SVG；
- [开发指南](../development/quick-start.md) — 架构、补丁原理、构建与发版。
