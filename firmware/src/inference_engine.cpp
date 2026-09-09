// ============================================================
//  NeuralEdge ESP32 — inference_engine.cpp
//  Backend-agnostic inference facade.
//
//  Routes inference to the backend selected at runtime:
//    • FPGA   — Basys3 MLP accelerator over UART2 (legacy descriptor path)
//    • FPGA offload — runtime soft-NPU transport over UART2 + SPI
//    • TFLite — TensorFlow Lite Micro (when ESP32_ENABLE_TFLITE)
//
//  The HTTP layer only ever calls the facade functions declared in
//  inference_engine.h; it never touches a backend directly. Adding
//  a new backend (e.g. runtime-weight FPGA) means implementing the
//  same load/run/ready/info/reset contract here, with no HTTP changes.
// ============================================================

#include "inference_engine.h"
#include "config.h"
#include "fpga_offload.h"
#include "tflite_graph.h"
#include "model_descriptor.h"
#include "model_scratch.h"

#include <Arduino.h>
#include <LittleFS.h>

namespace {
    InferenceBackendId s_active = BACKEND_NONE;
    char s_model_info[256] = "No model loaded";

    // ---- FPGA backend state ----
    ModelDescriptor s_descriptor;          // parsed descriptor
    bool            s_descriptor_ready = false;

    void build_fpga_info() {
        if (!s_descriptor_ready) {
            snprintf(s_model_info, sizeof(s_model_info), "No model loaded");
            return;
        }
        descriptor_info_string(&s_descriptor, s_model_info, sizeof(s_model_info));
    }
}

// ============================================================
//  TFLite Micro backend (compiled in only when requested)
// ============================================================
#ifdef ESP32_ENABLE_TFLITE

#include "tensorflow/lite/micro/micro_interpreter.h"
#include "tensorflow/lite/micro/micro_mutable_op_resolver.h"
#include "tensorflow/lite/micro/micro_error_reporter.h"
#include "tensorflow/lite/schema/schema_generated.h"

namespace tflite_backend {
    // Tensor arena — heap-allocated at init time (PSRAM if available).
    static uint8_t* s_tensor_arena = nullptr;

    // Model flatbuffer held in heap (loaded from LittleFS)
    static uint8_t* s_model_buf   = nullptr;
    static size_t   s_model_size  = 0;
    static bool     s_model_ready = false;

    static tflite::MicroErrorReporter  s_error_reporter;
    static const tflite::Model*        s_model     = nullptr;
    static tflite::MicroInterpreter*   s_interp    = nullptr;

    using Resolver = tflite::MicroMutableOpResolver<16>;
    static Resolver s_resolver;

    static char s_tflite_info[256] = "No model loaded";

    // Lazy tensor-arena allocator. The arena is only needed when the TFLite
    // backend is actually selected (load), so it must not be allocated eagerly
    // at boot — on no-PSRAM boards an eager 48 KB arena fragments the heap and
    // blocks the NPU-offload model buffer allocation.
    static bool ensure_arena() {
        if (s_tensor_arena) return true;
        s_tensor_arena = static_cast<uint8_t*>(ps_malloc(TENSOR_ARENA_SIZE));
        if (!s_tensor_arena) {
            s_tensor_arena = static_cast<uint8_t*>(malloc(TENSOR_ARENA_SIZE));
        }
        if (!s_tensor_arena) {
            Serial.printf("[TFLITE] OOM — cannot allocate %u B arena\n",
                          (unsigned)TENSOR_ARENA_SIZE);
            return false;
        }
        memset(s_tensor_arena, 0, TENSOR_ARENA_SIZE);
        return true;
    }

    // Forward declaration for reset() used in load()
    void reset();

    static void build_tflite_info() {
        if (!s_interp) { snprintf(s_tflite_info, sizeof(s_tflite_info),
                                  "No model loaded"); return; }
        TfLiteTensor* in  = s_interp->input(0);
        TfLiteTensor* out = s_interp->output(0);

        char in_shape[64]  = "";
        char out_shape[64] = "";
        for (int i = 0; i < in->dims->size; i++) {
            char tmp[16];
            snprintf(tmp, sizeof(tmp), "%s%d", (i ? "x" : ""), in->dims->data[i]);
            strncat(in_shape, tmp, sizeof(in_shape) - strlen(in_shape) - 1);
        }
        for (int i = 0; i < out->dims->size; i++) {
            char tmp[16];
            snprintf(tmp, sizeof(tmp), "%s%d", (i ? "x" : ""), out->dims->data[i]);
            strncat(out_shape, tmp, sizeof(out_shape) - strlen(out_shape) - 1);
        }
        const char* dtype = "other";
        if (in->type == kTfLiteFloat32) dtype = "float32";
        else if (in->type == kTfLiteInt8) dtype = "int8";
        else if (in->type == kTfLiteUInt8) dtype = "uint8";
        snprintf(s_tflite_info, sizeof(s_tflite_info),
                 "input: [%s] output: [%s] dtype: %s size: %u B",
                 in_shape, out_shape, dtype, (unsigned)s_model_size);
    }

    void init() {
        // The tensor arena is now allocated lazily in load() (see ensure_arena)
        // so it is not held eagerly at boot — on no-PSRAM boards a 48 KB arena
        // allocated up front fragments the heap and blocks the NPU-offload model
        // buffer allocation. init() only registers the op resolver.
        s_resolver.AddFullyConnected();
        s_resolver.AddConv2D();
        s_resolver.AddDepthwiseConv2D();
        s_resolver.AddMaxPool2D();
        s_resolver.AddAveragePool2D();
        s_resolver.AddReshape();
        s_resolver.AddSoftmax();
        s_resolver.AddRelu();
        s_resolver.AddRelu6();
        s_resolver.AddAdd();
        s_resolver.AddMul();
        s_resolver.AddPad();
        s_resolver.AddQuantize();
        s_resolver.AddDequantize();
        s_resolver.AddLogistic();
        Serial.println("[TFLITE] Op resolver initialised");
    }

    bool load(const char* path) {
        reset();
        File f = LittleFS.open(path, "r");
        if (!f) { Serial.printf("[TFLITE] Cannot open %s\n", path); return false; }

        s_model_size = f.size();
        if (s_model_size == 0 || s_model_size > MODEL_MAX_BYTES) {
            Serial.printf("[TFLITE] size %u invalid (max %u)\n",
                          (unsigned)s_model_size, (unsigned)MODEL_MAX_BYTES);
            f.close(); return false;
        }
        // Use the persistent model-scratch region (reserved at boot before heap
        // fragmentation — see model_scratch.h) instead of a per-select malloc:
        // on no-PSRAM boards the fragmented heap can no longer provide a
        // contiguous buffer >= the model size once WiFi/HTTP are up.
        if (s_model_size > model_scratch_capacity()) {
            Serial.printf("[TFLITE] model %u B exceeds scratch capacity %u B\n",
                          (unsigned)s_model_size, (unsigned)model_scratch_capacity());
            f.close(); return false;
        }
        s_model_buf = model_scratch_buf();

        size_t rd = f.read(s_model_buf, s_model_size);
        f.close();
        // s_model_buf is the persistent scratch region — never free() it, just
        // release the reference on failure.
        if (rd != s_model_size) { s_model_buf=nullptr; return false; }

        s_model = tflite::GetModel(s_model_buf);
        if (s_model->version() != TFLITE_SCHEMA_VERSION) {
            Serial.printf("[TFLITE] schema mismatch\n");
            s_model_buf=nullptr; return false;
        }
        // Allocate the tensor arena only now, once we are committed to the
        // TFLite backend, so we don't fragment the heap for the NPU-offload path.
        if (!ensure_arena()) {
            s_model_buf=nullptr;
            return false;
        }
        s_interp = new tflite::MicroInterpreter(
            s_model, s_resolver, s_tensor_arena, TENSOR_ARENA_SIZE, &s_error_reporter);
        if (s_interp->AllocateTensors() != kTfLiteOk) {
            Serial.println("[TFLITE] AllocateTensors failed");
            delete s_interp; s_interp=nullptr; s_model_buf=nullptr;
            return false;
        }
        s_model_ready = true;
        build_tflite_info();
        Serial.printf("[TFLITE] Loaded: %s\n", s_tflite_info);
        return true;
    }

    InferenceResult run(const uint8_t* input_data, size_t input_len) {
        InferenceResult res{};
        if (!s_model_ready || !s_interp) {
            snprintf(res.error_msg, sizeof(res.error_msg), "No TFLite model loaded");
            return res;
        }
        TfLiteTensor* input_tensor = s_interp->input(0);
        size_t expected = input_tensor->bytes;
        if (input_len != expected) {
            snprintf(res.error_msg, sizeof(res.error_msg),
                     "Input size mismatch: got %u expected %u",
                     (unsigned)input_len, (unsigned)expected);
            return res;
        }
        memcpy(input_tensor->data.raw, input_data, input_len);

        uint32_t t0 = micros();
        if (s_interp->Invoke() != kTfLiteOk) {
            snprintf(res.error_msg, sizeof(res.error_msg), "Invoke failed");
            return res;
        }
        res.latency_us = micros() - t0;

        TfLiteTensor* output_tensor = s_interp->output(0);
        size_t n = 1;
        for (int i = 0; i < output_tensor->dims->size; i++)
            n *= output_tensor->dims->data[i];

        static float s_out_buf[1024];
        if (n > 1024) n = 1024;
        if (output_tensor->type == kTfLiteFloat32) {
            memcpy(s_out_buf, output_tensor->data.f, n * sizeof(float));
        } else if (output_tensor->type == kTfLiteInt8) {
            float scale = output_tensor->params.scale;
            int32_t zp  = output_tensor->params.zero_point;
            for (size_t i = 0; i < n; i++)
                s_out_buf[i] = (output_tensor->data.int8[i] - zp) * scale;
        } else if (output_tensor->type == kTfLiteUInt8) {
            float scale = output_tensor->params.scale;
            int32_t zp  = output_tensor->params.zero_point;
            for (size_t i = 0; i < n; i++)
                s_out_buf[i] = (output_tensor->data.uint8[i] - zp) * scale;
        } else {
            snprintf(res.error_msg, sizeof(res.error_msg),
                     "Unsupported output dtype %d", output_tensor->type);
            return res;
        }
        int best = 0;
        for (size_t i = 1; i < n; i++)
            if (s_out_buf[i] > s_out_buf[best]) best = (int)i;

        res.ok = true;
        res.class_id   = best;
        res.confidence = s_out_buf[best];
        res.raw_outputs = s_out_buf;
        res.num_outputs = n;
        return res;
    }

    bool ready() { return s_model_ready; }
    const char* info() { return s_tflite_info; }

    void reset() {
        s_model_ready = false;
        if (s_interp) { delete s_interp; s_interp = nullptr; }
        // s_model_buf points into the persistent model-scratch region — it is
        // never freed here (see model_scratch.h); just release the reference.
        s_model_buf = nullptr;
        // Free the tensor arena too so a later NPU-offload selection gets the
        // heap back (the arena is lazily reallocated in load() if needed).
        if (s_tensor_arena) { free(s_tensor_arena); s_tensor_arena = nullptr; }
        s_model = nullptr;
        snprintf(s_tflite_info, sizeof(s_tflite_info), "No model loaded");
    }
} // namespace tflite_backend
#endif // ESP32_ENABLE_TFLITE

// ============================================================
//  FPGA offload backend (runtime TFLite graph → FPGA NPU)
// ============================================================
namespace fpga_offload_backend {
    static TfgGraph s_graph{};
    static bool     s_loaded = false;
    static char     s_info[256] = "No model loaded";

    void init() {
        fpga_offload_init();
    }

    bool load(const char* path) {
        if (s_loaded) {
            tflite_graph_free(&s_graph);
            s_loaded = false;
        }
        snprintf(s_info, sizeof(s_info), "No model loaded");
        // Use link_ready() (retries SPI init) rather than ready() (cached
        // boot-time flag) so a transient early-boot SPI race doesn't
        // permanently skip the NPU offload path.
        if (!fpga_offload_link_ready()) {
            Serial.println("[FPGA-OFL] FPGA link not ready");
            return false;
        }

        if (!tflite_graph_load(path, &s_graph)) {
            // tflite_graph_load may have allocated graph.buf before failing;
            // free it so the TFLite fallback (inference_engine_load) gets the
            // heap back — otherwise the buffer is leaked on every failed
            // offload attempt and starves the fallback path.
            tflite_graph_free(&s_graph);
            Serial.println("[FPGA-OFL] Graph parse failed");
            return false;
        }

        s_loaded = true;
        snprintf(s_info, sizeof(s_info),
                 "NPU offload | ops=%d | tensors=%d | io=%d/%d",
                 s_graph.num_ops, s_graph.num_tensors,
                 s_graph.num_inputs, s_graph.num_outputs);
        Serial.printf("[FPGA-OFL] Loaded: %s\n", s_info);
        return true;
    }

    InferenceResult run(const uint8_t* input_data, size_t input_len) {
        InferenceResult res{};
        if (!s_loaded) {
            snprintf(res.error_msg, sizeof(res.error_msg), "No NPU model loaded");
            return res;
        }
        if (!fpga_offload_link_ready()) {
            snprintf(res.error_msg, sizeof(res.error_msg), "FPGA unavailable");
            return res;
        }

        // input_data is float32 from the HTTP layer
        size_t in_count = input_len / sizeof(float);
        const float* in_f32 = (const float*)input_data;

        uint32_t t0 = micros();
        int cls = tflite_graph_run(&s_graph, in_f32, in_count,
                                   res.error_msg, sizeof(res.error_msg));
        res.latency_us = micros() - t0;

        if (cls < 0) {
            res.ok = false;
            return res;
        }
        res.ok        = true;
        res.class_id  = cls;
        res.confidence = 0.0f; // FPGA path doesn't return probabilities
        snprintf(res.label, sizeof(res.label), "%d", cls);
        return res;
    }

    bool ready() { return s_loaded && fpga_offload_link_ready(); }
    const char* info() { return s_info; }

    void reset() {
        if (s_loaded) {
            tflite_graph_free(&s_graph);
            s_loaded = false;
        }
        snprintf(s_info, sizeof(s_info), "No model loaded");
    }
} // namespace fpga_offload_backend

// ============================================================
//  FPGA legacy descriptor backend
//  Now routes through the SPI offload path instead of UART.
//  Sends a single GEMM command with the descriptor's input vector,
//  then reads back the 1-byte class index via FPGA_OP_ARGMAX.
// ============================================================
namespace fpga_backend {
    void init() {
        fpga_offload_init();
    }

    bool load_descriptor() {
        if (!descriptor_load(&s_descriptor)) {
            s_descriptor_ready = false;
            return false;
        }
        s_descriptor_ready = true;
        build_fpga_info();
        Serial.printf("[FPGA] descriptor loaded: %s\n", s_model_info);
        return true;
    }

    bool save_descriptor(const char* json, size_t len) {
        if (!descriptor_save_raw(json, len)) return false;
        return load_descriptor();
    }

    InferenceResult run(const uint8_t* input_data, size_t input_len) {
        InferenceResult res{};
        if (!s_descriptor_ready) {
            snprintf(res.error_msg, sizeof(res.error_msg), "No FPGA descriptor loaded");
            return res;
        }
        if (!fpga_offload_ready()) {
            snprintf(res.error_msg, sizeof(res.error_msg), "FPGA SPI not ready");
            return res;
        }

        size_t n = s_descriptor.input_size;
        if (input_len != n * sizeof(float)) {
            snprintf(res.error_msg, sizeof(res.error_msg),
                     "Input size mismatch: got %u expected %u floats",
                     (unsigned)(input_len / sizeof(float)), (unsigned)n);
            return res;
        }

        // Quantize float32 inputs to uint8
        const float* floats = (const float*)input_data;
        uint8_t* bytes = (uint8_t*)malloc(n);
        if (!bytes) {
            snprintf(res.error_msg, sizeof(res.error_msg), "OOM quantizing input");
            return res;
        }
        for (size_t i = 0; i < n; i++)
            bytes[i] = descriptor_quantize(&s_descriptor, floats[i]);

        // Send as raw input stream (weights baked in FPGA bitstream),
        // read back 1-byte class result via ARGMAX op.
        FpgaNpuCommand cmd{};
        cmd.op           = FPGA_OP_GEMM;
        cmd.flags        = FPGA_FLAG_USE_CACHED_WEIGHTS | FPGA_FLAG_STREAM_INPUT | FPGA_FLAG_STREAM_OUTPUT;
        cmd.M            = s_descriptor.num_classes;
        cmd.N            = 1;
        cmd.K            = (uint32_t)n;
        cmd.in_act_bytes = (uint32_t)n;
        cmd.out_act_bytes= s_descriptor.num_classes;

        uint8_t out_classes = (uint8_t)s_descriptor.num_classes;
        uint8_t* out_buf = (uint8_t*)malloc(out_classes);
        if (!out_buf) {
            free(bytes);
            snprintf(res.error_msg, sizeof(res.error_msg), "OOM output buffer");
            return res;
        }

        uint32_t t0 = micros();
        bool ok = fpga_offload_run_layer(cmd,
                                         nullptr, 0,
                                         bytes,   n,
                                         out_buf, out_classes,
                                         FPGA_RESPONSE_TIMEOUT_MS);
        free(bytes);
        res.latency_us = micros() - t0;

        if (!ok) {
            free(out_buf);
            snprintf(res.error_msg, sizeof(res.error_msg), "FPGA inference failed");
            return res;
        }

        uint8_t class_id = 0;
        for (uint8_t i = 1; i < out_classes; i++) {
            if (out_buf[i] > out_buf[class_id]) class_id = i;
        }
        free(out_buf);

        res.ok          = true;
        res.class_id    = class_id;
        res.confidence  = 0.0f;
        res.raw_outputs = nullptr;
        res.num_outputs = 0;
        strncpy(res.label, descriptor_label(&s_descriptor, class_id),
                sizeof(res.label) - 1);
        return res;
    }

    bool ready() { return s_descriptor_ready && fpga_offload_ready(); }
    const char* info() { return s_model_info; }

    void reset() {
        s_descriptor_ready = false;
        build_fpga_info();
    }
} // namespace fpga_backend

// ============================================================
//  Facade — called by http_server.cpp and main.cpp
// ============================================================
void inference_engine_init() {
    fpga_backend::init();
    fpga_offload_backend::init();
#ifdef ESP32_ENABLE_TFLITE
    tflite_backend::init();
#endif
}

// ---- TFLite / NPU offload load ----
bool inference_engine_load(const char* path) {
    // Free all existing backends first to maximise available heap
    fpga_backend::reset();
    fpga_offload_backend::reset();
#ifdef ESP32_ENABLE_TFLITE
    tflite_backend::reset();
#endif
    s_active = BACKEND_NONE;

    // If FPGA link is up, prefer the NPU offload backend. link_ready()
    // retries SPI init instead of trusting the cached boot-time flag, so
    // a transient early-boot SPI race can't permanently skip offload and
    // starve the heap with a TFLite fallback malloc.
    if (fpga_offload_link_ready()) {
        if (fpga_offload_backend::load(path)) {
            fpga_backend::reset();
#ifdef ESP32_ENABLE_TFLITE
            tflite_backend::reset();
#endif
            s_active = BACKEND_FPGA_OFFLOAD;
            strncpy(s_model_info, fpga_offload_backend::info(),
                    sizeof(s_model_info) - 1);
            return true;
        }
        Serial.println("[INF] NPU offload load failed, trying TFLite fallback");
    }

#ifdef ESP32_ENABLE_TFLITE
    if (tflite_backend::load(path)) {
        fpga_backend::reset();
        fpga_offload_backend::reset();
        s_active = BACKEND_TFLITE;
        strncpy(s_model_info, tflite_backend::info(), sizeof(s_model_info) - 1);
        return true;
    }
    return false;
#else
    (void)path;
    Serial.println("[INF] TFLite backend not compiled in");
    return false;
#endif
}

// ---- FPGA descriptor load ----
bool inference_engine_load_descriptor() {
    if (fpga_backend::load_descriptor()) {
#ifdef ESP32_ENABLE_TFLITE
        tflite_backend::reset();
#endif
        s_active = BACKEND_FPGA;
        strncpy(s_model_info, fpga_backend::info(), sizeof(s_model_info) - 1);
        return true;
    }
    return false;
}

bool inference_engine_save_descriptor(const char* json, size_t len) {
    if (fpga_backend::save_descriptor(json, len)) {
#ifdef ESP32_ENABLE_TFLITE
        tflite_backend::reset();
#endif
        s_active = BACKEND_FPGA;
        strncpy(s_model_info, fpga_backend::info(), sizeof(s_model_info) - 1);
        return true;
    }
    return false;
}

// ---- Run via active backend ----
InferenceResult inference_engine_run(const uint8_t* input_data,
                                      size_t         input_len) {
    switch (s_active) {
        case BACKEND_FPGA:          return fpga_backend::run(input_data, input_len);
        case BACKEND_FPGA_OFFLOAD:  return fpga_offload_backend::run(input_data, input_len);
#ifdef ESP32_ENABLE_TFLITE
        case BACKEND_TFLITE:        return tflite_backend::run(input_data, input_len);
#endif
        default: {
            InferenceResult res{};
            snprintf(res.error_msg, sizeof(res.error_msg), "No model loaded");
            return res;
        }
    }
}

bool inference_engine_ready() {
    switch (s_active) {
        case BACKEND_FPGA:          return fpga_backend::ready();
        case BACKEND_FPGA_OFFLOAD:  return fpga_offload_backend::ready();
#ifdef ESP32_ENABLE_TFLITE
        case BACKEND_TFLITE:        return tflite_backend::ready();
#endif
        default: return false;
    }
}

InferenceBackendId inference_engine_active_backend() { return s_active; }

const char* inference_engine_backend_name() {
    switch (s_active) {
        case BACKEND_FPGA:          return "fpga";
        case BACKEND_FPGA_OFFLOAD:  return "fpga_offload";
        case BACKEND_TFLITE:        return "tflite";
        default:                    return "none";
    }
}

const char* inference_engine_model_info() { return s_model_info; }

bool inference_engine_fpga_link_ready() {
    return fpga_offload_link_ready();
}

void inference_engine_reset() {
    fpga_backend::reset();
    fpga_offload_backend::reset();
#ifdef ESP32_ENABLE_TFLITE
    tflite_backend::reset();
#endif
    s_active = BACKEND_NONE;
    snprintf(s_model_info, sizeof(s_model_info), "No model loaded");
}
