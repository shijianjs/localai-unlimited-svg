# 注册表层：模型与后端索引

这一层验证 LocalAI 的「模型资源库 / 后端资源库」扩展点：不修改 LocalAI 源码，只生成它能读取的索引，再通过 `/api/library/sources` 注册。

## 生成

```bash
python models/generate.py
python backends/generate.py
python -m unittest discover -s tests -v
```

产物：

```text
models/dist/gallery.yaml       # gallery 格式，3 条量化模型
models/dist/library.yaml       # library 格式，3 条量化模型
backends/dist/gallery.yaml     # meta + concrete 两条后端
backends/dist/library.yaml     # 同上的 library 格式
```

### 模型条目要点

- `config_file` / `configFile` 必须是 **YAML 映射**，不是转义字符串。LocalAI 的 `GalleryModel.ConfigFile` 是 `map[string]any`，字符串会让整份源无法解析。
- `backend: unlimited-svg` 指向本项目的引擎别名。
- `options: ["use_jinja:true"]` 对应本地 demo 的 `--jinja`，让 GGUF 内的 `deepseek-ocr` chat template 生效。
- `template.use_tokenizer_template: true` 同样关键。缺了它时 LocalAI 用自己的默认模板，不插入 `<image>` 媒体标记，后端会在 `mtmd_tokenize` 阶段报 `number of media markers in text (0) does not match number of bitmaps (1)`。
- 两份 GGUF 都走 ModelScope `resolve/master`，sha256 固定。

### 后端条目要点

gallery 分两条：

1. `unlimited-svg`：meta backend，只有 `capabilities.default = unlimited-svg-cpu`，供模型配置里的别名解析。
2. `unlimited-svg-cpu`：实际 OCI 镜像。

library 用 `catalog.Release` 形状表达同样的两条。CPU 镜像没有 digest，标 `mutable: true`。

默认镜像 `ghcr.io/shijianjs/localai-unlimited-svg:latest-cpu-amd64` 是占位符，本探索项目尚未发布镜像。要指向自己构建的镜像：

```bash
python backends/generate.py --image ghcr.io/<you>/<repo>:latest-cpu-amd64
```

## 挂载到 LocalAI

```bash
# gallery 格式（v5.2.x 默认）
python scripts/apply_sources.py --url http://localhost:6547

# library 格式（master 构建）
python scripts/apply_sources.py --url http://localhost:6547 --format library

# 只挂模型源：引擎用 EXTERNAL_GRPC_BACKENDS 直接挂载时使用
python scripts/apply_sources.py --url http://localhost:6547 --no-backends

# 本地文件调试
python -m http.server 8765
python scripts/apply_sources.py --base-url http://host.docker.internal:8765 --dry-run
```

脚本只会新增/启用 `unlimited-svg-*` 源，不会禁用官方源；切换到另一种格式时会禁用上一次自己加的源，避免同名模型重复。

默认 `--base-url` 走 `https://gh-proxy.com/https://raw.githubusercontent.com/shijianjs/localai-unlimited-svg/main`：
国内直连 `raw.githubusercontent.com` 常失败，经 gh-proxy 代理后 LocalAI 能稳定拉到 `gallery.yaml`。
需要直连或换节点时用 `--base-url` 覆盖。

应用后**必须重启 LocalAI**：model/backend gallery 列表在启动时采集，运行时 API 改源不会重建当前 gallery 服务。重启后检查：

```text
GET /models/galleries
GET /models/available
GET /backends/available
GET /api/library/sources
```

注意：模型源可加载不等于模型可运行。真正跑通还需要 patched gRPC 后端已经挂载——要么安装 OCI 镜像，要么启动时传：

```bash
local-ai --external-grpc-backends "unlimited-svg:/path/to/grpc-server"
```

第二种方式下不要注册 backend gallery，使用 `--no-backends`。
