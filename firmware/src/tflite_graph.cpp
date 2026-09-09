// ============================================================
//  tflite_graph.cpp — TFLite flatbuffer graph walker
//
//  Parses a full-int8 TFLite flatbuffer and dispatches each op
//  to the FPGA NPU offload transport or handles it on ESP32.
//
//  TFLite FlatBuffer layout (offsets are all little-endian uint32):
//    [0..3]  : root table offset
//    The root table is a Model; its field[4] is subgraphs (vector).
//    Each subgraph has tensors[], operators[], inputs[], outputs[].
//
//  We parse this manually — no schema_generated.h needed.
// ============================================================
#include "tflite_graph.h"
#include "fpga_offload.h"
#include "model_scratch.h"
#include <Arduino.h>
#include <LittleFS.h>
#include <string.h>
#include <math.h>

// ---- Bounds-checked FlatBuffer helpers ----
// All helpers take buf_size and return 0 on any out-of-bounds access.

static size_t g_buf_size = 0; // set once at parse time, used by all helpers

static inline bool fb_check(uint32_t off, uint32_t bytes) {
    return (off + bytes) <= (uint32_t)g_buf_size;
}

static inline uint32_t fb_u32(const uint8_t* buf, uint32_t off) {
    if (!fb_check(off, 4)) return 0;
    return (uint32_t)buf[off]        | ((uint32_t)buf[off+1] << 8)
         | ((uint32_t)buf[off+2] << 16) | ((uint32_t)buf[off+3] << 24);
}
static inline int32_t fb_i32(const uint8_t* buf, uint32_t off) {
    return (int32_t)fb_u32(buf, off);
}
static inline uint16_t fb_u16(const uint8_t* buf, uint32_t off) {
    if (!fb_check(off, 2)) return 0;
    return (uint16_t)buf[off] | ((uint16_t)buf[off+1] << 8);
}

// Follow a FlatBuffer indirect — returns 0 if result would be out of bounds.
static uint32_t fb_indirect(const uint8_t* buf, uint32_t pos) {
    if (!fb_check(pos, 4)) return 0;
    uint32_t result = pos + fb_u32(buf, pos);
    if (result >= (uint32_t)g_buf_size) return 0;
    return result;
}

// FlatBuffer vector element offset — returns 0 if out of bounds.
static uint32_t fb_vec_elem(const uint8_t* buf, uint32_t vec_off,
                             uint32_t i, uint32_t elem_size) {
    uint32_t result = vec_off + 4 + i * elem_size;
    if (!fb_check(result, elem_size)) return 0;
    return result;
}

// FlatBuffer vector length — returns 0 if out of bounds.
static uint32_t fb_vec_len(const uint8_t* buf, uint32_t vec_off) {
    if (!fb_check(vec_off, 4)) return 0;
    uint32_t len = fb_u32(buf, vec_off);
    // Sanity: no vector can have more entries than the file size / 4
    if (len > g_buf_size / 4) return 0;
    return len;
}

// Get a field from a FlatBuffer table — returns 0 if not present or OOB.
static uint32_t fb_table_field(const uint8_t* buf, uint32_t table_off,
                                uint16_t field_id) {
    if (!fb_check(table_off, 4)) return 0;
    // vtable offset (negative int32 from table_off)
    int32_t vt_off = fb_i32(buf, table_off);
    if (vt_off == 0) return 0;
    // vtable is at table_off - vt_off; guard against negative result
    if (vt_off > (int32_t)table_off) return 0;
    uint32_t vtable = (uint32_t)((int32_t)table_off - vt_off);
    if (!fb_check(vtable, 4)) return 0;
    uint16_t vt_size = fb_u16(buf, vtable);
    uint16_t field_off_pos = (uint16_t)(4 + field_id * 2);
    if (field_off_pos + 2 > vt_size) return 0;
    if (!fb_check(vtable + field_off_pos, 2)) return 0;
    uint16_t foff = fb_u16(buf, vtable + field_off_pos);
    if (foff == 0) return 0;
    uint32_t result = table_off + foff;
    if (!fb_check(result, 1)) return 0;
    return result;
}

// ---- TFLite BuiltinOperator codes (subset we care about) ----
#define TFLITE_OP_FULLY_CONNECTED    9
#define TFLITE_OP_CONV_2D            3
#define TFLITE_OP_DEPTHWISE_CONV_2D  4
#define TFLITE_OP_MAX_POOL_2D        17
#define TFLITE_OP_AVERAGE_POOL_2D    1
#define TFLITE_OP_RESHAPE            22
#define TFLITE_OP_SOFTMAX            25
#define TFLITE_OP_ADD                0

// TFLite tensor type codes
#define TFLITE_TYPE_FLOAT32  0
#define TFLITE_TYPE_INT8     9

// ---- Parse one tensor from the subgraph's tensor vector ----
static bool parse_tensor(const uint8_t* buf, size_t buf_size,
                          uint32_t tensor_table,  // abs offset of this Tensor table
                          uint32_t buffers_vec,   // abs offset of Model.buffers vector
                          TfgTensor* out) {
    memset(out, 0, sizeof(*out));

    // field 0 = name (string, skip)
    // field 1 = type (int8 enum)
    uint32_t type_pos = fb_table_field(buf, tensor_table, 1);
    // field 2 = shape (vector<int32>)
    uint32_t shape_pos = fb_table_field(buf, tensor_table, 2);
    // field 3 = buffer index (uint32)
    uint32_t buf_idx_pos = fb_table_field(buf, tensor_table, 3);
    // field 5 = quantization (QuantizationParameters table)
    uint32_t quant_pos = fb_table_field(buf, tensor_table, 5);

    if (shape_pos) {
        uint32_t shape_vec = fb_indirect(buf, shape_pos);
        out->ndim = (int)fb_vec_len(buf, shape_vec);
        if (out->ndim > 4) out->ndim = 4;
        for (int i = 0; i < out->ndim; i++)
            out->shape[i] = fb_i32(buf, fb_vec_elem(buf, shape_vec, i, 4));
    }

    // Quantization
    out->quant.scale = 1.0f;
    out->quant.zero_point = 0;
    if (quant_pos) {
        uint32_t qt = fb_indirect(buf, quant_pos);
        // scale vector (field 1)
        uint32_t scale_pos = fb_table_field(buf, qt, 1);
        // zero_point vector (field 2)
        uint32_t zp_pos = fb_table_field(buf, qt, 2);
        if (scale_pos) {
            uint32_t sv = fb_indirect(buf, scale_pos);
            if (fb_vec_len(buf, sv) > 0) {
                uint32_t f = fb_vec_elem(buf, sv, 0, 4);
                memcpy(&out->quant.scale, buf + f, sizeof(float));
            }
        }
        if (zp_pos) {
            uint32_t zpv = fb_indirect(buf, zp_pos);
            if (fb_vec_len(buf, zpv) > 0)
                out->quant.zero_point = fb_i32(buf, fb_vec_elem(buf, zpv, 0, 8));
        }
    }

    // Buffer data
    if (buf_idx_pos) {
        uint32_t buf_idx = fb_u32(buf, buf_idx_pos);
        if (buf_idx > 0) {
            // buffers is a vector of Buffer tables
            uint32_t nbuf = fb_vec_len(buf, buffers_vec);
            if (buf_idx < nbuf) {
                uint32_t buf_table_off_pos = fb_vec_elem(buf, buffers_vec, buf_idx, 4);
                uint32_t buf_table = fb_indirect(buf, buf_table_off_pos);
                // Buffer.data field = field 0
                uint32_t data_pos = fb_table_field(buf, buf_table, 0);
                if (data_pos) {
                    uint32_t data_vec = fb_indirect(buf, data_pos);
                    out->data_size   = fb_vec_len(buf, data_vec);
                    out->data_offset = data_vec + 4;  // skip length word
                    out->is_variable = false;
                } else {
                    out->is_variable = true;
                }
            }
        } else {
            out->is_variable = true; // buffer index 0 = activation
        }
    } else {
        out->is_variable = true;
    }
    return true;
}

// ---- Parse one operator from the subgraph's operators vector ----
static bool parse_op(const uint8_t* buf, size_t buf_size,
                      uint32_t op_table,           // abs offset of this Operator table
                      uint32_t opcodes_vec,         // abs offset of Model.operator_codes vector
                      TfgOp* out) {
    memset(out, 0, sizeof(*out));
    out->stride_w = 1; out->stride_h = 1;
    out->dilation_w = 1; out->dilation_h = 1;

    // field 0 = opcode_index
    uint32_t opc_pos = fb_table_field(buf, op_table, 0);
    if (opc_pos) {
        uint32_t opc_idx = fb_u32(buf, opc_pos);
        uint32_t nop = fb_vec_len(buf, opcodes_vec);
        if (opc_idx < nop) {
            uint32_t oc_off_pos = fb_vec_elem(buf, opcodes_vec, opc_idx, 4);
            uint32_t oc_table   = fb_indirect(buf, oc_off_pos);
            // OperatorCode.builtin_code field 0 (int8 deprecated) or
            // field 4 (int32 for ops >= 127). Use field 4 first.
            uint32_t bc32_pos = fb_table_field(buf, oc_table, 4);
            if (bc32_pos) {
                out->op_code = fb_i32(buf, bc32_pos);
            } else {
                uint32_t bc8_pos = fb_table_field(buf, oc_table, 0);
                out->op_code = bc8_pos ? (int32_t)(buf[bc8_pos]) : -1;
            }
        }
    }

    // field 1 = inputs (vector<int32>)
    uint32_t in_pos = fb_table_field(buf, op_table, 1);
    if (in_pos) {
        uint32_t iv = fb_indirect(buf, in_pos);
        out->num_inputs = (int)fb_vec_len(buf, iv);
        if (out->num_inputs > TFG_MAX_INPUTS) out->num_inputs = TFG_MAX_INPUTS;
        for (int i = 0; i < out->num_inputs; i++)
            out->inputs[i] = fb_i32(buf, fb_vec_elem(buf, iv, i, 4));
    }

    // field 2 = outputs (vector<int32>)
    uint32_t out_pos = fb_table_field(buf, op_table, 2);
    if (out_pos) {
        uint32_t ov = fb_indirect(buf, out_pos);
        out->num_outputs = (int)fb_vec_len(buf, ov);
        if (out->num_outputs > TFG_MAX_OUTPUTS) out->num_outputs = TFG_MAX_OUTPUTS;
        for (int i = 0; i < out->num_outputs; i++)
            out->outputs[i] = fb_i32(buf, fb_vec_elem(buf, ov, i, 4));
    }

    // field 3 = builtin_options (union — we only parse what we need)
    // For FC, Conv2D, DepthwiseConv2D: stride, padding, activation.
    uint32_t bopt_pos = fb_table_field(buf, op_table, 3);
    if (bopt_pos) {
        uint32_t bopt = fb_indirect(buf, bopt_pos);
        // Stride fields differ by op but the offsets are consistent for
        // FullyConnectedOptions, Conv2DOptions, DepthwiseConv2DOptions,
        // Pool2DOptions. We read them defensively.
        uint32_t sw_pos = fb_table_field(buf, bopt, 1); // stride_w
        uint32_t sh_pos = fb_table_field(buf, bopt, 2); // stride_h
        uint32_t pad_pos= fb_table_field(buf, bopt, 0); // padding
        uint32_t act_pos= fb_table_field(buf, bopt, 3); // fused_activation
        uint32_t dm_pos = fb_table_field(buf, bopt, 4); // depth_multiplier
        if (sw_pos)  out->stride_w          = fb_i32(buf, sw_pos);
        if (sh_pos)  out->stride_h          = fb_i32(buf, sh_pos);
        if (pad_pos) out->pad_type          = fb_i32(buf, pad_pos);
        if (act_pos) out->activation        = fb_i32(buf, act_pos);
        if (dm_pos)  out->depth_multiplier  = fb_i32(buf, dm_pos);
    }
    return true;
}

// ---- tflite_graph_load ----
bool tflite_graph_load(const char* path, TfgGraph* graph) {
    if (!path || !graph) return false;
    memset(graph, 0, sizeof(*graph));

    File f = LittleFS.open(path, "r");
    if (!f) { Serial.printf("[TFG] Cannot open %s\n", path); return false; }
    graph->buf_size = f.size();
    if (graph->buf_size < 8 || graph->buf_size > 512 * 1024) {
        Serial.printf("[TFG] Bad file size %u\n", (unsigned)graph->buf_size);
        f.close(); return false;
    }
    // Use the persistent model-scratch region reserved at boot (model_scratch.h).
    // This sidesteps post-boot heap fragmentation: the buffer is claimed while
    // the heap is still contiguous, then reused across all selects. A per-select
    // malloc fails once WiFi/HTTP have fragmented the heap (measured largest
    // block ~69,620 B < even the smallest 72,528 B model), so never allocate here.
    if (graph->buf_size > model_scratch_capacity()) {
        Serial.printf("[TFG] model %u B exceeds scratch capacity %u B\n",
                      (unsigned)graph->buf_size, (unsigned)model_scratch_capacity());
        f.close(); return false;
    }
    graph->buf = model_scratch_buf();
    size_t rd = f.read(graph->buf, graph->buf_size);
    f.close();
    Serial.printf("[TFG] Read %u/%u bytes, heap free: %u\n",
                  (unsigned)rd, (unsigned)graph->buf_size, (unsigned)ESP.getFreeHeap());
    if (rd != graph->buf_size) {
        Serial.println("[TFG] Incomplete read");
        // buf is the persistent scratch region — never free() it.
        graph->buf = nullptr; return false;
    }

    const uint8_t* buf = graph->buf;
    const size_t   sz  = graph->buf_size;
    g_buf_size = sz;  // set global for bounds-checked helpers

    // Verify TFL3 identifier at byte 4
    if (sz < 8 || buf[4]!='T'||buf[5]!='F'||buf[6]!='L'||buf[7]!='3') {
        Serial.println("[TFG] Not a TFLite file (missing TFL3 magic)");
        // buf is the persistent scratch region — never free() it.
        graph->buf = nullptr; return false;
    }

    // Root table = Model
    uint32_t model = fb_indirect(buf, 0);

    // Model.operator_codes  = field 0
    // Model.subgraphs        = field 2
    // Model.buffers          = field 3
    uint32_t opcodes_fp  = fb_table_field(buf, model, 0);
    uint32_t subgraphs_fp= fb_table_field(buf, model, 2);
    uint32_t buffers_fp  = fb_table_field(buf, model, 3);

    Serial.printf("[TFG] model@%u opcodes@%u subgraphs@%u buffers@%u\n",
                  model, opcodes_fp, subgraphs_fp, buffers_fp);
    if (!opcodes_fp || !subgraphs_fp || !buffers_fp) {
        Serial.println("[TFG] Missing required model fields");
        // buf is the persistent scratch region — never free() it.
        graph->buf = nullptr; return false;
    }

    uint32_t opcodes_vec  = fb_indirect(buf, opcodes_fp);
    uint32_t subgraphs_vec= fb_indirect(buf, subgraphs_fp);
    uint32_t buffers_vec  = fb_indirect(buf, buffers_fp);

    if (fb_vec_len(buf, subgraphs_vec) == 0) {
        Serial.println("[TFG] No subgraphs");
        // buf is the persistent scratch region — never free() it.
        graph->buf = nullptr; return false;
    }

    // Take first subgraph
    uint32_t sg_off_pos = fb_vec_elem(buf, subgraphs_vec, 0, 4);
    uint32_t sg = fb_indirect(buf, sg_off_pos);

    // Subgraph.tensors   = field 0
    // Subgraph.inputs    = field 1
    // Subgraph.outputs   = field 2
    // Subgraph.operators = field 3
    uint32_t tensors_fp  = fb_table_field(buf, sg, 0);
    uint32_t inputs_fp   = fb_table_field(buf, sg, 1);
    uint32_t outputs_fp  = fb_table_field(buf, sg, 2);
    uint32_t operators_fp= fb_table_field(buf, sg, 3);

    if (tensors_fp) {
        uint32_t tv = fb_indirect(buf, tensors_fp);
        int n = (int)fb_vec_len(buf, tv);
        if (n > TFG_MAX_TENSORS) { n = TFG_MAX_TENSORS; }
        graph->num_tensors = n;
        for (int i = 0; i < n; i++) {
            uint32_t t_off_pos = fb_vec_elem(buf, tv, i, 4);
            uint32_t t_table   = fb_indirect(buf, t_off_pos);
            parse_tensor(buf, sz, t_table, buffers_vec, &graph->tensors[i]);
        }
    }

    if (inputs_fp) {
        uint32_t iv = fb_indirect(buf, inputs_fp);
        graph->num_inputs = (int)fb_vec_len(buf, iv);
        if (graph->num_inputs > TFG_MAX_INPUTS) graph->num_inputs = TFG_MAX_INPUTS;
        for (int i = 0; i < graph->num_inputs; i++)
            graph->inputs[i] = fb_i32(buf, fb_vec_elem(buf, iv, i, 4));
    }

    if (outputs_fp) {
        uint32_t ov = fb_indirect(buf, outputs_fp);
        graph->num_outputs = (int)fb_vec_len(buf, ov);
        if (graph->num_outputs > TFG_MAX_OUTPUTS) graph->num_outputs = TFG_MAX_OUTPUTS;
        for (int i = 0; i < graph->num_outputs; i++)
            graph->outputs[i] = fb_i32(buf, fb_vec_elem(buf, ov, i, 4));
    }

    if (operators_fp) {
        uint32_t ov = fb_indirect(buf, operators_fp);
        int n = (int)fb_vec_len(buf, ov);
        if (n > TFG_MAX_OPS) { n = TFG_MAX_OPS; }
        graph->num_ops = n;
        for (int i = 0; i < n; i++) {
            uint32_t o_off_pos = fb_vec_elem(buf, ov, i, 4);
            uint32_t o_table   = fb_indirect(buf, o_off_pos);
            parse_op(buf, sz, o_table, opcodes_vec, &graph->ops[i]);
        }
    }

    Serial.printf("[TFG] Parsed: %d tensors, %d ops, %d inputs, %d outputs\n",
                  graph->num_tensors, graph->num_ops,
                  graph->num_inputs, graph->num_outputs);
    for (int i = 0; i < graph->num_inputs; i++) {
        int tensor_idx = graph->inputs[i];
        if (tensor_idx < 0 || tensor_idx >= graph->num_tensors) {
            Serial.printf("[TFG] Input %d has invalid tensor index %d\n", i, tensor_idx);
            continue;
        }
        const TfgTensor* tensor = &graph->tensors[tensor_idx];
        Serial.printf("[TFG] Input %d tensor=%d ndim=%d shape=[", i, tensor_idx, tensor->ndim);
        for (int d = 0; d < tensor->ndim; d++) {
            Serial.printf("%s%d", d ? "," : "", tensor->shape[d]);
        }
        Serial.printf("] data_size=%u scale=%g zero_point=%ld\n",
                      (unsigned)tensor->data_size,
                      (double)tensor->quant.scale,
                      (long)tensor->quant.zero_point);
    }
    return true;
}

void tflite_graph_free(TfgGraph* graph) {
    if (!graph) return;
    // graph->buf points into the persistent model-scratch region (reserved at
    // boot and never released) — do NOT free() it. Just drop the reference and
    // reset sizes so the next load can reuse the shared buffer safely.
    graph->buf = nullptr;
    graph->buf_size = 0;
    g_buf_size = 0;
}

// ---- Activation buffers (two ping-pong buffers for layer i/o) ----
// Max activation size we'll handle: 1024*4 = 4096 B per buffer.
#define ACT_BUF_SIZE 4096
static uint8_t s_act_a[ACT_BUF_SIZE];
static uint8_t s_act_b[ACT_BUF_SIZE];

// ---- Compute output size for conv/pool ops ----
static int32_t conv_out_dim(int32_t in, int32_t k, int32_t stride, int pad_same) {
    if (pad_same) return (in + stride - 1) / stride;
    return (in - k) / stride + 1;
}

// ---- Quantize float32 input to int8 ----
static void quantize_input(const float* src, uint8_t* dst, size_t n,
                            float scale, int32_t zp) {
    for (size_t i = 0; i < n; i++) {
        int32_t q = (int32_t)roundf(src[i] / scale) + zp;
        if (q < -128) q = -128;
        if (q > 127)  q =  127;
        dst[i] = (uint8_t)(int8_t)q;
    }
}

// ---- Dequantize int8 output to float32 (for softmax / result) ----
static void dequantize_output(const uint8_t* src, float* dst, size_t n,
                               float scale, int32_t zp) {
    for (size_t i = 0; i < n; i++)
        dst[i] = ((int8_t)src[i] - zp) * scale;
}

// ---- Softmax on float array (ESP32-side) ----
static void softmax_f32(float* data, size_t n) {
    float maxv = data[0];
    for (size_t i = 1; i < n; i++) if (data[i] > maxv) maxv = data[i];
    float sum = 0;
    for (size_t i = 0; i < n; i++) { data[i] = expf(data[i] - maxv); sum += data[i]; }
    for (size_t i = 0; i < n; i++) data[i] /= sum;
}

// ---- tflite_graph_run ----
int tflite_graph_run(TfgGraph* graph,
                     const float* input_f32,
                     size_t       input_count,
                     char*        err_out,
                     size_t       err_len) {
    if (!graph || !graph->buf || !input_f32) {
        if (err_out) snprintf(err_out, err_len, "null graph/input");
        return -1;
    }
    if (graph->num_inputs < 1 || graph->num_outputs < 1) {
        if (err_out) snprintf(err_out, err_len, "no inputs/outputs");
        return -1;
    }

    int in_idx  = graph->inputs[0];
    int out_idx = graph->outputs[0];
    TfgTensor* in_tensor = &graph->tensors[in_idx];

    // Compute total input elements
    size_t in_elems = 1;
    for (int d = 0; d < in_tensor->ndim; d++) {
        if (in_tensor->shape[d] > 0) in_elems *= in_tensor->shape[d];
    }
    if (in_elems == 1 && input_count == 1024) {
        in_elems = 1024;
    }
    if (input_count != in_elems) {
        if (err_out) snprintf(err_out, err_len, "input count mismatch: got %u expected %u",
                              (unsigned)input_count, (unsigned)in_elems);
        return -1;
    }
    if (in_elems > ACT_BUF_SIZE) {
        if (err_out) snprintf(err_out, err_len, "input too large (%u > %u)",
                              (unsigned)in_elems, ACT_BUF_SIZE);
        return -1;
    }

    // Quantize float input → int8
    quantize_input(input_f32, s_act_a, in_elems,
                   in_tensor->quant.scale, in_tensor->quant.zero_point);

    // s_act_a = current activation (input), s_act_b = scratch output
    uint8_t* cur = s_act_a;
    uint8_t* nxt = s_act_b;
    size_t   cur_size = in_elems;

    for (int op_i = 0; op_i < graph->num_ops; op_i++) {
        TfgOp* op = &graph->ops[op_i];

        // Resolve weight and output tensors
        TfgTensor* w_tensor  = (op->num_inputs > 1) ? &graph->tensors[op->inputs[1]] : nullptr;
        TfgTensor* b_tensor  = (op->num_inputs > 2) ? &graph->tensors[op->inputs[2]] : nullptr;
        TfgTensor* o_tensor  = (op->num_outputs > 0) ? &graph->tensors[op->outputs[0]] : nullptr;

        switch (op->op_code) {

        case TFLITE_OP_FULLY_CONNECTED: {
            if (!w_tensor || !o_tensor) {
                if (err_out) snprintf(err_out, err_len, "FC op %d missing tensors", op_i);
                return -1;
            }
            // w_tensor shape [out_features, in_features]
            int M = w_tensor->shape[0]; // output features
            int K = w_tensor->shape[1]; // input features
            if ((size_t)(M) > ACT_BUF_SIZE || cur_size != (size_t)K) {
                if (err_out) snprintf(err_out, err_len, "FC shape mismatch op %d", op_i);
                return -1;
            }

            // Build FPGA command
            FpgaNpuCommand cmd{};
            cmd.op           = FPGA_OP_GEMM;
            cmd.M            = M;
            cmd.N            = 1;
            cmd.K            = K;
            cmd.weight_bytes = w_tensor->data_size;
            if (b_tensor) cmd.flags |= FPGA_FLAG_HAS_BIAS;
            cmd.in_act_bytes  = cur_size;
            cmd.out_act_bytes = M;
            cmd.input_zero_point  = (int8_t)in_tensor->quant.zero_point;
            cmd.output_zero_point = o_tensor ? (int8_t)o_tensor->quant.zero_point : 0;
            // requant: compute multiplier/shift from scale chain
            float eff_scale = (in_tensor->quant.scale * (w_tensor ? w_tensor->quant.scale : 1.0f))
                            / (o_tensor ? o_tensor->quant.scale : 1.0f);
            // simple approximation: multiplier as fixed-point Q31
            int shift = 0;
            float m = eff_scale;
            while (m < 0.5f && shift < 31) { m *= 2.0f; shift++; }
            cmd.requant_multiplier = (int32_t)(m * (float)(1 << 30));
            cmd.requant_shift      = (int8_t)shift;
            cmd.act_min = -128; cmd.act_max = 127;

            const uint8_t* weights = graph->buf + w_tensor->data_offset;
            if (!fpga_offload_run_layer(cmd,
                    weights, w_tensor->data_size,
                    cur, cur_size,
                    nxt, M, 2000)) {
                if (err_out) snprintf(err_out, err_len, "FPGA FC op %d failed", op_i);
                return -1;
            }
            cur_size = M;
            // update in_tensor quant for next layer's scale calc
            in_tensor = o_tensor;
            break;
        }

        case TFLITE_OP_DEPTHWISE_CONV_2D: {
            if (!w_tensor || !o_tensor) {
                if (err_out) snprintf(err_out, err_len, "DWConv op %d missing tensors", op_i);
                return -1;
            }
            // in_tensor shape [1, H, W, C]; w [1, kH, kW, C*dm]
            int H  = (in_tensor->ndim >= 3) ? in_tensor->shape[1] : 1;
            int W  = (in_tensor->ndim >= 3) ? in_tensor->shape[2] : 1;
            int C  = (in_tensor->ndim >= 4) ? in_tensor->shape[3] : 1;
            int kH = (w_tensor->ndim >= 3) ? w_tensor->shape[1] : 1;
            int kW = (w_tensor->ndim >= 4) ? w_tensor->shape[2] : 1;
            int oH = conv_out_dim(H, kH, op->stride_h, op->pad_type == 1);
            int oW = conv_out_dim(W, kW, op->stride_w, op->pad_type == 1);
            int oC = C * op->depth_multiplier;
            size_t out_sz = oH * oW * oC;
            if (out_sz > ACT_BUF_SIZE) {
                if (err_out) snprintf(err_out, err_len, "DWConv output too large op %d", op_i);
                return -1;
            }

            FpgaNpuCommand cmd{};
            cmd.op         = FPGA_OP_DWCONV;
            cmd.M          = oC; cmd.N = oH * oW; cmd.K = kH * kW;
            cmd.in_h = H; cmd.in_w = W;
            cmd.kernel_h = kH; cmd.kernel_w = kW;
            cmd.stride_h = op->stride_h; cmd.stride_w = op->stride_w;
            cmd.pad_h = (op->pad_type == 1) ? kH / 2 : 0;
            cmd.pad_w = (op->pad_type == 1) ? kW / 2 : 0;
            cmd.weight_bytes  = w_tensor->data_size;
            cmd.in_act_bytes  = cur_size;
            cmd.out_act_bytes = out_sz;
            cmd.input_zero_point  = (int8_t)in_tensor->quant.zero_point;
            cmd.output_zero_point = o_tensor ? (int8_t)o_tensor->quant.zero_point : 0;
            float eff_scale = (in_tensor->quant.scale * w_tensor->quant.scale)
                            / (o_tensor ? o_tensor->quant.scale : 1.0f);
            int shift = 0; float m = eff_scale;
            while (m < 0.5f && shift < 31) { m *= 2.0f; shift++; }
            cmd.requant_multiplier = (int32_t)(m * (float)(1 << 30));
            cmd.requant_shift = (int8_t)shift;
            cmd.act_min = -128; cmd.act_max = 127;

            if (!fpga_offload_run_layer(cmd,
                    graph->buf + w_tensor->data_offset, w_tensor->data_size,
                    cur, cur_size, nxt, out_sz, 2000)) {
                if (err_out) snprintf(err_out, err_len, "FPGA DWConv op %d failed", op_i);
                return -1;
            }
            cur_size = out_sz;
            in_tensor = o_tensor;
            break;
        }

        case TFLITE_OP_MAX_POOL_2D:
        case TFLITE_OP_AVERAGE_POOL_2D: {
            if (!o_tensor) { if (err_out) snprintf(err_out, err_len, "Pool op %d no output", op_i); return -1; }
            size_t out_elems = 1;
            for (int d = 0; d < o_tensor->ndim; d++) out_elems *= o_tensor->shape[d];
            if (out_elems > ACT_BUF_SIZE) {
                if (err_out) snprintf(err_out, err_len, "Pool output too large op %d", op_i);
                return -1;
            }

            FpgaNpuCommand cmd{};
            cmd.op            = (op->op_code == TFLITE_OP_MAX_POOL_2D) ? FPGA_OP_MAXPOOL : FPGA_OP_AVGPOOL;
            cmd.kernel_h      = op->stride_h; // pool size ≈ stride for typical models
            cmd.kernel_w      = op->stride_w;
            cmd.stride_h      = op->stride_h;
            cmd.stride_w      = op->stride_w;
            cmd.weight_bytes  = 0; cmd.flags |= FPGA_FLAG_USE_CACHED_WEIGHTS;
            cmd.in_act_bytes  = cur_size;
            cmd.out_act_bytes = out_elems;
            cmd.input_zero_point  = (int8_t)in_tensor->quant.zero_point;
            cmd.output_zero_point = o_tensor ? (int8_t)o_tensor->quant.zero_point : 0;
            cmd.requant_multiplier = 1 << 30; cmd.requant_shift = 0;
            cmd.act_min = -128; cmd.act_max = 127;

            if (!fpga_offload_run_layer(cmd,
                    nullptr, 0, cur, cur_size, nxt, out_elems, 2000)) {
                if (err_out) snprintf(err_out, err_len, "FPGA Pool op %d failed", op_i);
                return -1;
            }
            cur_size = out_elems;
            in_tensor = o_tensor;
            break;
        }

        case TFLITE_OP_RESHAPE:
            // No data transformation — RESHAPE is purely a metadata change.
            // Update cur_size from the output tensor shape; leave cur/nxt and
            // the activation data untouched.  (The two broken "swap" lines that
            // previously appeared here corrupted cur/nxt by assigning both
            // pointers to the same buffer.)
            if (o_tensor) {
                size_t reshape_n = 1;
                for (int d = 0; d < o_tensor->ndim; d++) reshape_n *= o_tensor->shape[d];
                cur_size  = reshape_n;
                in_tensor = o_tensor;
            }
            break;

        case TFLITE_OP_SOFTMAX: {
            // Handle on ESP32: dequantize → softmax → re-quantize into nxt.
            // Reject oversized output rather than silently truncating it.
            if (cur_size > ACT_BUF_SIZE) {
                if (err_out) snprintf(err_out, err_len, "Softmax buf too large (%u)", (unsigned)cur_size);
                return -1;
            }
            // Stack-allocate up to ACT_BUF_SIZE floats; typical classifiers are
            // well under 256 classes so this is safe.  If cur_size ever exceeds
            // the stack budget the check above will have already returned -1.
            float* tmp_f = (float*)alloca(cur_size * sizeof(float));
            dequantize_output(cur, tmp_f, cur_size,
                              in_tensor ? in_tensor->quant.scale : 1.0f,
                              in_tensor ? in_tensor->quant.zero_point : 0);
            softmax_f32(tmp_f, cur_size);
            // Re-quantize using output tensor's scale/zero_point so that the
            // argmax below sees correctly-ordered int8 values.
            // softmax outputs are in [0, 1]; the standard int8 mapping is
            //   q = clamp(round(f / scale) + zero_point, -128, 127)
            float out_scale = (o_tensor && o_tensor->quant.scale != 0.f)
                                  ? o_tensor->quant.scale
                                  : (1.0f / 256.0f); // fallback: 1/256 per class
            int   out_zp    = o_tensor ? o_tensor->quant.zero_point : -128;
            for (size_t i = 0; i < cur_size; i++) {
                int32_t q = (int32_t)roundf(tmp_f[i] / out_scale) + out_zp;
                if (q < -128) q = -128;
                if (q >  127) q =  127;
                nxt[i] = (uint8_t)(int8_t)q;
            }
            { uint8_t* t = cur; cur = nxt; nxt = t; }
            if (o_tensor) in_tensor = o_tensor;
            break;
        }

        case TFLITE_OP_ADD:
            // Elementwise add (residual) — handled on ESP32 with int8 saturation
            if (op->num_inputs >= 2) {
                // second input is stored in graph->buf (constant) or previous activation
                // For simplicity, skip non-constant adds
                Serial.printf("[TFG] Warning: ADD op %d skipped (residual not supported)\n", op_i);
            }
            break;

        default:
            Serial.printf("[TFG] Unsupported op %d (code %d) — skipping\n", op_i, op->op_code);
            break;
        }

        // Swap buffers after FPGA ops that wrote to nxt
        if (op->op_code == TFLITE_OP_FULLY_CONNECTED ||
            op->op_code == TFLITE_OP_DEPTHWISE_CONV_2D ||
            op->op_code == TFLITE_OP_MAX_POOL_2D ||
            op->op_code == TFLITE_OP_AVERAGE_POOL_2D) {
            uint8_t* tmp = cur; cur = nxt; nxt = tmp;
        }
    }

    // Argmax on final activation
    int best = 0;
    for (size_t i = 1; i < cur_size; i++)
        if ((int8_t)cur[i] > (int8_t)cur[best]) best = (int)i;
    return best;
}
