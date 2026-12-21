# 验证记录

## 补丁可移植性（2026-12-21）

**方法**：下载 llama.cpp `ce94c09`（模型要求）与 `467be7e`（LocalAI pin）的源码 tarball，用 GNU `patch --dry-run` 测试模型仓提供的 `llama.cpp-unlimited-svg.patch`。

| 目标 | 结果 |
| --- | --- |
| `ce94c09`（原始基线） | 8 个文件全部干净命中 |
| `467be7e`（LocalAI pin）默认 fuzz | 7 个文件带 offset/fuzz 命中；`mtmd-model.cpp` hunk #2 失败 |
| `467be7e` 加 `--fuzz=3` | 表面全中，**语义错误**：hunk #2 落进 `CHATTERBOX` 音频分支 |

第二条是危险假阳性：patch 看似成功，但代码落在错误的 projector 分支，能编译却不起作用。

**结论**：补丁可移植，但必须手工适配 `mtmd-model.cpp`。

**适配**：`backend/patches/` 拆成两个文件：
- `0200-...clean.patch`：原补丁的 7 个干净文件
- `0201-...localai-pin.patch`：手工适配的 `mtmd-model.cpp`，两个 hunk：
  1. projector 别名 `unlimitedsvg → deepseekocr`
  2. 在 `DEEPSEEKOCR` 分支读 `KEY_PREPROC_IMAGE_SIZE` 并设置 `warmup_image_size`

**验证**：两个补丁顺序套用到干净的 `467be7e` 后：
- `proj_type == "unlimitedsvg"` 出现在 151 行（正确）
- `image_size` 读取出现在 1309 行，属于 `DEEPSEEKOCR` 分支（正确）
- `CHATTERBOX` 分支保持原样（无污染）

## 其他已验证事实

- LocalAI 自带 69 个 llama.cpp 补丁中，只有 `0115-sophon.patch` 碰 mtmd 目录，与本补丁不冲突。
- LocalAI 的 `grpc-server.cpp` 支持 `mmproj` 请求字段和 `use_jinja`，理论上能承载图生 SVG 的调用形态。
- 本地 demo 的 `llama-server` 是 HTTP 服务，不能通过 `EXTERNAL_GRPC_BACKENDS` 挂载；必须编成 gRPC 后端。
- `/v1/images/generations` 的服务端和 Studio UI 都硬编码 PNG，SVG 不能走这条链路；走 `chat/completions` 取文本后端上拼 `data:image/svg+xml` 是可行路径。

## 注册表层（2026-12-21）

- `models/generate.py` 初版把 `config_file` 写成转义字符串，会被 LocalAI 的 `map[string]any` 解析拒绝；已改为 YAML 映射，并补 `options: ["use_jinja:true"]`。
- `backends/generate.py` 生成 meta + concrete 两条后端：meta 只做 `unlimited-svg → unlimited-svg-cpu` 能力映射；concrete 指向 `latest-*` OCI 镜像。library 版本标 `mutable: true`，不伪造 digest。
- `scripts/apply_sources.py --dry-run` 已在本地 `http://localhost:6547` 验证：自动识别为 gallery，计划新增 model/backend 两个源；未实际改动实例。
- `tests/test_registry.py` 7 项结构测试全部通过；尚未做重启后的 gallery 加载验证，因为镜像和 add-on 还没就位。
