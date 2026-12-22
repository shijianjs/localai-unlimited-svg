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
backends/dist/gallery.yaml     # meta + CPU + CUDA 12 三条后端
backends/dist/library.yaml     # 同上的 library 格式
```

### 模型条目要点

- `config_file` / `configFile` 必须是 **YAML 映射**，不是转义字符串。LocalAI 的 `GalleryModel.ConfigFile` 是 `map[string]any`，字符串会让整份源无法解析。
- `backend: unlimited-svg` 指向本项目的引擎别名。
- `options: ["use_jinja:true"]` 对应本地 demo 的 `--jinja`，让 GGUF 内的 `deepseek-ocr` chat template 生效。
- `template.use_tokenizer_template: true` 同样关键。缺了它时 LocalAI 用自己的默认模板，不插入 `<image>` 媒体标记，后端会在 `mtmd_tokenize` 阶段报 `number of media markers in text (0) does not match number of bitmaps (1)`。
- 两份 GGUF 都走 ModelScope `resolve/master`，sha256 固定。

### 后端条目要点

gallery 分三条，和官方 `llama-cpp` 的结构一致（meta + 按 capability 分流的 concrete）：

1. `unlimited-svg`：meta backend，没有 `uri`，用 `capabilities` 把宿主能力映射到具体镜像：
   `default → unlimited-svg-cpu`、`nvidia / nvidia-cuda-12 → unlimited-svg-cuda12`。
   `alias: unlimited-svg` 让两条 concrete 归到同一别名下，模型配置里的 `backend: unlimited-svg` 才能解析。
2. `unlimited-svg-cpu`：CPU concrete，`uri: oci://ghcr.nju.edu.cn/shijianjs/localai-unlimited-svg:latest-cpu`。
   标签里**不能出现 `amd`**（哪怕是 `amd64`）——LocalAI 的 `IsBackendCompatible` 对 `name + uri`
   做子串匹配，`amd` 会把 CPU 镜像误判成 AMD/ROCm 专用而在 NVIDIA/普通宿主上被过滤掉。
3. `unlimited-svg-cuda12`：CUDA 12 concrete，`uri: oci://ghcr.nju.edu.cn/shijianjs/localai-unlimited-svg:latest-gpu-nvidia-cuda-12`，
   tags 带 `gpu / CUDA / nvidia`，这样 `IsBackendCompatible` 只在 NVIDIA 宿主上展示它。

两条 concrete 都带 `mirrors: [oci://ghcr.io/shijianjs/localai-unlimited-svg:...]`。主 URI 用南京大学
ghcr 镜像 `ghcr.nju.edu.cn`：LocalAI 是在自己的容器内拉镜像的，实测容器内 `ghcr.io` 不通、宿主机直连
CDN 也只有 ~7.6 KB/s，而 `ghcr.nju.edu.cn` 完整缓存同一 manifest/digest、无需 token、3–6 MB/s 且容器内
可达；`ghcr.io` 作为回退 mirror 保留。

library 用 `catalog.Release` 形状表达同样的三条。两条 concrete 都没有 digest，标 `mutable: true`；
`backendTagPattern` 要求 `uri`/`artifact` 用 `:latest-*` 标签，LocalAI 才会当作 release channel 读取。

默认镜像由 `.github/workflows/backend.yml` 在打 `v*` tag（或手动触发）时构建并推送到 ghcr.io，
因此注册 backend 源后别人也能从后端列表直接安装，不必本地编译。要指向自己构建的镜像：

```bash
python backends/generate.py \
  --cpu-image ghcr.nju.edu.cn/<you>/<repo>:latest-cpu \
  --gpu-image ghcr.nju.edu.cn/<you>/<repo>:latest-gpu-nvidia-cuda-12 \
  --cpu-mirror ghcr.io/<you>/<repo>:latest-cpu \
  --gpu-mirror ghcr.io/<you>/<repo>:latest-gpu-nvidia-cuda-12
# --image 仍是 --cpu-image 的别名，向后兼容
```

## 后端镜像布局（能被「已安装」列表安装的关键）

LocalAI 安装 OCI 后端时不是 `docker run` 镜像，而是把**镜像根文件系统解压到 `/backends/<name>/`**，
然后校验 `/backends/<name>/run.sh` 存在，并用 `run.sh --addr <addr>` 启动 gRPC server。所以镜像根必须
就是一个 flat 的后端目录：

```text
/run.sh             # exec "$DIR/grpc-server.bin" "$@", LD_LIBRARY_PATH="$DIR"
/grpc-server.bin    # patched llama.cpp gRPC server
/lib*.so*           # llama/ggml/mtmd + grpc/protobuf/absl + (GPU) libcudart/libcublas/libcublasLt
```

- `build-grpc-server.sh` 在编译后用 `ldd` 递归收集所有非 glibc 核心依赖（`libc/libm/libpthread/libdl/
  librt/ld-linux/libstdc++/libgcc_s/libresolv/libnsl` 由 LocalAI 宿主容器提供，不打包），
  GPU 版会从 `/usr/local/cuda/targets/x86_64-linux/lib` 收进三个 CUDA 运行库。
- `backend/Dockerfile`、`backend/Dockerfile.gpu.ci`、`backend/Dockerfile.gpu` 最终阶段都用 `FROM scratch`，
  把 `dist/` 平铺 COPY 到 `/` 并放 `run.sh`，`ENTRYPOINT ["/run.sh"]`。
- 之前镜像只有 `/grpc-server` + `/opt/unlimited-svg/`（标准容器布局），后端安装会报
  `not a valid backend: run file not found "/backends/.../run.sh"`，不会出现在「已安装」列表。
- 在 UI 的「后端 → 可用」里安装 `unlimited-svg-cuda12` / `unlimited-svg-cpu`，或直接调
  `POST /api/backends/install/unlimited-svg-cuda12`；安装后「已安装」列表会出现 `unlimited-svg`（meta）
  与对应 concrete，`GET /backends` 的 `RunFile` 指向 `/backends/<name>/run.sh`。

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

注意：模型源可加载不等于模型可运行。真正跑通有两条路：

1. **从后端列表安装 OCI 镜像**（推荐，别人也能直接用）：在 UI「后端 → 可用」点安装，或
   `POST /api/backends/install/unlimited-svg-cuda12`。镜像来自 `ghcr.nju.edu.cn`（`ghcr.io` 作 mirror）。
2. **本地挂载 patched gRPC server**：启动时传
   `--external-grpc-backends "unlimited-svg:/path/to/grpc-server"`。

`EXTERNAL_GRPC_BACKENDS` 在模型加载时优先于 gallery URI，所以本地挂载 patched server 时仍可注册
backend 源让列表显示本引擎（不会覆盖本地挂载），也可用 `--no-backends` 完全不注册。
若想验证「已安装」列表里的 OCI 后端真正生效，需要移除 `EXTERNAL_GRPC_BACKENDS` 并重启。
