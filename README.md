<div align="center">
  <img src="assets/logo.svg" alt="localai-unlimited-svg" width="120" />
</div>

# localai-unlimited-svg

[English](README.en.md) | 简体中文

让 [Unlimited-SVG](https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF) 在 [LocalAI](https://github.com/mudler/LocalAI) 里直接可用的正式项目：打通推理引擎、模型注册表、UI 插件三层扩展点，提供现成的 GitHub Release 二进制与注册表 URL，无需本地编译。模型、后端、插件三套注册表各自生成国内版（ModelScope / 南大 ghcr / gh-proxy，中文注释）与国外版（Hugging Face / ghcr.io / GitHub，英文注释）两份，不混在一起；插件「初始化」页有「使用国内版源」勾选框可切换。

## 能做什么

在 LocalAI 的「图片转 SVG」插件里上传图片，调用 Unlimited-SVG 生成 SVG：

- 调采样参数、同一张图反复试验、一次批量跑多张；
- 流式预览、生成回放、原图与 SVG 对比、源码查看、下载与历史归档（刷新不丢）；
- 插件内置「初始化」页，一键注册推理引擎与模型索引，不必手工改配置。

## 快速开始

1. **装插件**：从 [GitHub Release](https://github.com/shijianjs/localai-unlimited-svg/releases/latest) 下载预编译的 `image-to-svg-0.1.2-linux-amd64.zip`，在 LocalAI「附加组件 → 从文件安装」上传；或把插件注册表 URL
   `https://gh-proxy.com/https://github.com/shijianjs/localai-unlimited-svg/releases/latest/download/addons-index-cn.yaml`
   （国外用 `addons-index-intl.yaml`）注册为 addon library source 后从目录一键安装。
2. **初始化**：打开 [http://localhost:6547/app/addons/image-to-svg/convert](http://localhost:6547/app/addons/image-to-svg/convert)，切到「初始化」标签页，确认「使用国内版源」勾选状态后点「一键初始化」，然后重启 LocalAI。
3. **装引擎并生成**：在「后端 → 可用」安装 `unlimited-svg-cuda12`（NVIDIA）或 `unlimited-svg-cpu`（国内版镜像走南大 `ghcr.nju.edu.cn`，国外版走 `ghcr.io`），回到插件选 `unlimited-svg-q5_k_m` 即可生成。

完整步骤、国内/国际地址切换与命令行安装见[用户文档](https://shijianjs.github.io/localai-unlimited-svg/docs/user-guide/installation)。

## 文档

- [用户文档](https://shijianjs.github.io/localai-unlimited-svg/docs/intro) — 安装、使用与初始化
- [开发指南](https://shijianjs.github.io/localai-unlimited-svg/docs/development/quick-start) — 三层架构、补丁原理、构建与发版、验证记录
- 仓库内资料：[docs/registry.md](docs/registry.md)、[docs/addon.md](docs/addon.md)、[docs/verification.md](docs/verification.md)

## 相关链接

- 国内索引项目：[localai-cn-sources](https://github.com/shijianjs/localai-cn-sources)
- 模型仓：[Xylolabs/Unlimited-SVG-GGUF](https://www.modelscope.cn/models/Xylolabs/Unlimited-SVG-GGUF)
- 本地 demo（已跑通 patched llama-server）：`S:\workspace\software\unlimited-svg-local`

## License

MIT
