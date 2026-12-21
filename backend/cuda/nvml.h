/* Minimal NVML declarations for llama.cpp's bf16 brand detection.
 *
 * The LocalAI CUDA image ships libnvidia-ml.so.1 but not the development
 * header. ggml-cuda.cu only needs these few symbols to decide whether to
 * prefer FP32 accumulation on certain RTX/Quadro cards. Declaring them here
 * keeps the dynamic-detection code intact; if libnvidia-ml.so.1 is absent at
 * runtime, nvml_initialized simply becomes false and the default path is used.
 */
#ifndef USVG_NVML_STUB_H
#define USVG_NVML_STUB_H

#ifdef __cplusplus
extern "C" {
#endif

typedef int nvmlReturn_t;
typedef void *nvmlDevice_t;

typedef enum nvmlBrandType_enum {
    NVML_BRAND_UNKNOWN = 0,
    NVML_BRAND_QUADRO = 1,
    NVML_BRAND_QUADRO_RTX = 2,
    NVML_BRAND_NVIDIA_RTX = 3,
} nvmlBrandType_t;

#define NVML_SUCCESS 0

nvmlReturn_t nvmlInit_v2(void);
nvmlReturn_t nvmlShutdown(void);
nvmlReturn_t nvmlDeviceGetHandleByPciBusId_v2(const char *pciBusId, nvmlDevice_t *device);
nvmlReturn_t nvmlDeviceGetBrand(nvmlDevice_t device, nvmlBrandType_t *type);

#ifdef __cplusplus
}
#endif

#endif
