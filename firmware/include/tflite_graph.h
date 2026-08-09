#pragma once
// ============================================================
//  tflite_graph.h — Minimal TFLite flatbuffer graph walker
//
//  Parses a full-int8 TFLite flatbuffer directly from flash
//  (LittleFS) without copying it to RAM. Walks each operator,
//  extracts weights/biases and quant params, and dispatches to
//  the FPGA offload transport layer-by-layer.
//
//  Supported ops (offloaded to FPGA):
//    FULLY_CONNECTED  → OP_GEMM
//    CONV_2D          → ESP32-side im2col → OP_GEMM
//    DEPTHWISE_CONV_2D→ OP_DWCONV
//    MAX_POOL_2D      → OP_MAXPOOL
//    AVERAGE_POOL_2D  → OP_AVGPOOL
//
//  Handled on ESP32 (no FPGA):
//    RESHAPE, SOFTMAX, ADD (elementwise, residual connections)
//
//  Unsupported ops cause the load to fail with a clear error.
// ============================================================
#include <stdint.h>
#include <stddef.h>
#include <stdbool.h>

// Max tensors / operators in a single subgraph
#define TFG_MAX_TENSORS   128
#define TFG_MAX_OPS       64
#define TFG_MAX_INPUTS    4
#define TFG_MAX_OUTPUTS   4

// Quantization params for one tensor
struct TfgQuantParams {
    float   scale;
    int32_t zero_point;
};

// Descriptor of one tensor in the graph
struct TfgTensor {
    int32_t  shape[4];    // [batch, h, w, c] or [batch, size] – up to 4 dims
    int      ndim;        // number of valid dims
    uint32_t data_offset; // byte offset of data in flatbuffer (0 = variable)
    uint32_t data_size;   // byte size of data buffer
    TfgQuantParams quant;
    // Per-channel quantization (for weight tensors); scale_vec_offset points
    // to the raw float32 vector inside the flatbuffer (scale_vec_len entries).
    // When scale_vec_len > 1, per-channel scales are used.
    uint32_t scale_vec_offset; // flatbuffer offset of first float in scale vector
    uint32_t scale_vec_len;    // number of per-channel scale entries (0 = not present)
    bool     is_variable; // true for activation tensors (no static data)
};

// One parsed operator in the graph
struct TfgOp {
    int32_t op_code;         // TFLite BuiltinOperator value
    int32_t inputs[TFG_MAX_INPUTS];
    int     num_inputs;
    int32_t outputs[TFG_MAX_OUTPUTS];
    int     num_outputs;
    // Builtin options (only fields used by this project)
    int32_t stride_w, stride_h;
    int32_t dilation_w, dilation_h;
    int32_t pad_type;         // 0=VALID, 1=SAME
    int32_t depth_multiplier; // DepthwiseConv2D only
    int32_t activation;       // fused activation: 0=none,1=relu,2=relu_n1_1,3=relu6
};

// Full graph context loaded from one TFLite flatbuffer
struct TfgGraph {
    TfgTensor tensors[TFG_MAX_TENSORS];
    int       num_tensors;
    TfgOp     ops[TFG_MAX_OPS];
    int       num_ops;
    int32_t   inputs[TFG_MAX_INPUTS];
    int       num_inputs;
    int32_t   outputs[TFG_MAX_OUTPUTS];
    int       num_outputs;

    // Raw flatbuffer bytes (file-backed, kept open for weight reads)
    uint8_t*  buf;
    size_t    buf_size;
};

// Load and parse a TFLite flatbuffer from LittleFS path.
// Allocates graph->buf; call tflite_graph_free() when done.
// Returns true on success; prints error on failure.
bool tflite_graph_load(const char* path, TfgGraph* graph);

// Free resources allocated by tflite_graph_load.
void tflite_graph_free(TfgGraph* graph);

// Run full inference: walks all ops, dispatches each to FPGA or
// handles on ESP32, returns argmax class index.
// input_f32: float32 array of graph input_tensor->data_size/4 values.
// Returns class index (>=0) or -1 on error.
int tflite_graph_run(TfgGraph* graph,
                     const float* input_f32,
                     size_t       input_count,
                     char*        err_out,
                     size_t       err_len);
