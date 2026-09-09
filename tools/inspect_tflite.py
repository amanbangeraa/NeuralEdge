#!/usr/bin/env python3
"""
tools/inspect_tflite.py — dependency-free pure-Python TFLite flatbuffer inspector.

Verifies a .tflite artifact against the ESP32 dispatcher's capabilities by
mirroring the exact parse semantics of firmware/src/tflite_graph.cpp:

  * TFL3 magic at bytes 4..7, root Model table via fb_indirect(buf, 0)
  * Empirically verified MODERN schema (probe_tflite.py, this repo's files):
      - Model: version=0 (u32 scalar), operator_codes=1, subgraphs=2,
        description=3, buffers=4, metadata=6, signature_defs=7
      - First subgraph only: tensors=0, inputs=1, outputs=2, operators=3
      - Tensor: shape=0 (i32 vec), type=1 (int8 byte), buffer=2 (u32 SCALAR,
        NOT a vector), name=3, quantization=4 (scale=2 float32 stride 4;
        zero_point=3 int64 stride 8 read as int32 — firmware quirk)
      - Buffer: data field 0; data_size = vec length, data_offset = vec+4;
        buffer 0 or missing data -> activation variable
      - OperatorCode: builtin_code field 3 (i32) first, else field 0 (int8)
      - Operator: opcode_index=0 (u32 scalar), inputs=1, outputs=2
  * LEGACY fallback ids (firmware/src/tflite_graph.cpp reference):
      - Model: opcodes=0 buffers=3; Tensor: shape=2 buffer=3 quant=5
        (quant scale=1 zero_point=2); OperatorCode builtin_code field 4

Prints op sequence, tensor shapes, per-tensor quant scale/zero-point,
per-layer weight byte sizes, and input/output byte counts, then FLAGS any
op the dispatcher cannot run and any budget overflow:
    - file size        > 512 KB   (tflite_graph_load cap)
    - input            > 1024 float32 (4096 B = ACT_BUF_SIZE)
    - activation layer > 4096 B   (ACT_BUF_SIZE)
    - layer weights    > 128 KB
    - softmax classes  > 64       (tmp_f[64] hard cap)

Usage:
    python3 tools/inspect_tflite.py models/*.tflite

Exit status 0 when no flags raised, 1 when any flag is raised.
"""

import struct
import sys

# ---------------------------------------------------------------------------
# Budgets (mirror firmware/src/tflite_graph.cpp and plans/multi_model_npu_stage1.md)
# ---------------------------------------------------------------------------
MAX_FILE_SIZE = 512 * 1024
ACT_BUF_SIZE = 4096                 # activation ping-pong buffers
MAX_INPUT_BYTES = ACT_BUF_SIZE      # input <= 1024 float32
MAX_LAYER_WEIGHTS = 128 * 1024
MAX_SOFTMAX_CLASSES = 64            # float tmp_f[64]

# BuiltinOperator codes the dispatcher can execute.
#   ADD (0) and any unknown code are SKIPPED-with-warning on the ESP32.
OP_NAMES = {
    0: "ADD",
    1: "AVERAGE_POOL_2D",
    3: "CONV_2D",
    4: "DEPTHWISE_CONV_2D",
    9: "FULLY_CONNECTED",
    17: "MAX_POOL_2D",
    22: "RESHAPE",
    25: "SOFTMAX",
}
RUNNABLE_OPS = frozenset([1, 3, 4, 9, 17, 22, 25])
SKIPPED_WARNING_OPS = frozenset([0])

TENSOR_TYPE_NAMES = {0: "FLOAT32", 9: "INT8"}
ELEM_BYTES = {0: 4, 9: 1}           # bytes per element; unknown -> 4 (conservative)


# ---------------------------------------------------------------------------
# Bounds-checked little-endian readers (mirror fb_u32/fb_i32/fb_u16/fb_i8)
# ---------------------------------------------------------------------------
class Reader:
    def __init__(self, buf):
        self.buf = buf
        self.size = len(buf)

    def _in(self, off, size):
        return off is not None and 0 <= off and off + size <= self.size

    def u32(self, off):
        return struct.unpack_from("<I", self.buf, off)[0] if self._in(off, 4) else None

    def i32(self, off):
        return struct.unpack_from("<i", self.buf, off)[0] if self._in(off, 4) else None

    def u16(self, off):
        return struct.unpack_from("<H", self.buf, off)[0] if self._in(off, 2) else None

    def i8(self, off):
        return struct.unpack_from("<b", self.buf, off)[0] if self._in(off, 1) else None

    def u8(self, off):
        return self.buf[off] if self._in(off, 1) else None

    def f32(self, off):
        return struct.unpack_from("<f", self.buf, off)[0] if self._in(off, 4) else None

    def magic(self):
        return self.buf[4:8] if self.size >= 8 else b""


def fb_indirect(r, pos):
    """pos + u32@pos, result must be < buf_size (mirror firmware)."""
    v = r.u32(pos)
    if v is None:
        return None
    res = pos + v
    if res >= r.size:
        return None
    return res


def fb_vec_len(r, vec_off):
    return r.u32(vec_off)


def fb_vec_elem(r, vec_off, idx, stride):
    n = fb_vec_len(r, vec_off)
    if n is None or idx >= n:
        return None
    return vec_off + 4 + idx * stride


def fb_table_field(r, table_off, field_id):
    """vtable walk; returns None on absent/OOB (mirror firmware)."""
    vt_off = r.i32(table_off)
    if vt_off is None or vt_off == 0:
        return None
    vtable = table_off - vt_off
    vt_size = r.u16(vtable)
    if vt_size is None:
        return None
    fpos = vtable + 4 + field_id * 2
    if fpos + 2 > vtable + vt_size:
        return None
    foff = r.u16(fpos)
    if foff is None or foff == 0:
        return None
    res = table_off + foff
    if res >= r.size:
        return None
    return res


# ---------------------------------------------------------------------------
# Schema object parsers (mirror firmware parse_tensor / parse_op / opcodes)
# ---------------------------------------------------------------------------
def parse_opcode(r, oc_off):
    # builtin_code: MODERN field 3 (i32), legacy field 4 (i32), else field 0 (int8)
    for fid in (3, 4):
        f = fb_table_field(r, oc_off, fid)
        if f is not None:
            v = r.i32(f)
            if v is not None:
                return v
    f0 = fb_table_field(r, oc_off, 0)
    if f0 is not None:
        v = r.i8(f0)
        if v is not None:
            return v
    return -1


def parse_tensor(r, t_off):
    # t_off must be the ABSOLUTE offset of the Tensor table (already indirected)
    #
    # MODERN layout (empirically verified on this repo's real .tflite files):
    #   shape=0 (i32 vec), type=1 (int8 byte), buffer=2 (u32 SCALAR),
    #   name=3, quantization=4 (scale=2 float32, zero_point=3 int64)
    # LEGACY layout fallback (firmware/src/tflite_graph.cpp reference):
    #   name=0, type=1, shape=2, buffer=3, quant=5 (scale=1, zero_point=2)

    def _read_shape_vec(field_id):
        """Shape from field `field_id`; None if absent / not a sane vector.
        The 1..8 rank guard is what kills the historical hang: reading a
        scalar (e.g. modern buffer index) as a vector yields a garbage vlen."""
        pos = fb_table_field(r, t_off, field_id)
        if pos is None:
            return None
        vec = fb_indirect(r, pos)
        if vec is None:
            return None
        n = fb_vec_len(r, vec)
        if n is None or n < 1 or n > 8:
            return None
        out = []
        for i in range(n):
            e = fb_vec_elem(r, vec, i, 4)
            v = r.i32(e)
            out.append(v if v is not None else 0)
        return out

    type_off = fb_table_field(r, t_off, 1)
    dtype = r.u8(type_off) if type_off is not None else None

    # Try MODERN shape first (field 0); only if absent/invalid fall back to
    # the legacy shape position (field 2) for files the firmware would parse.
    shape = _read_shape_vec(0)
    modern = shape is not None
    if not modern:
        shape = _read_shape_vec(2)
    shape = shape if shape is not None else []

    if modern:
        buf_off = fb_table_field(r, t_off, 2)   # u32 SCALAR, read directly
        quant_pos = fb_table_field(r, t_off, 4)
        qt_scale_fid, qt_zp_fid = 2, 3
    else:
        buf_off = fb_table_field(r, t_off, 3)
        quant_pos = fb_table_field(r, t_off, 5)
        qt_scale_fid, qt_zp_fid = 1, 2

    buf_idx = 0
    if buf_off is not None:
        v = r.u32(buf_off)
        buf_idx = v if v is not None else 0

    scale, zpt = 1.0, 0
    if quant_pos is not None:
        qt = fb_indirect(r, quant_pos)
        if qt is not None:
            scale_pos = fb_table_field(r, qt, qt_scale_fid)
            if scale_pos is not None:
                sv = fb_indirect(r, scale_pos)
                if sv is not None:
                    n = fb_vec_len(r, sv)
                    if n is not None and n > 0:
                        e = fb_vec_elem(r, sv, 0, 4)  # float32 vec, stride 4
                        f = r.f32(e)
                        scale = f if f is not None else 1.0
            zp_pos = fb_table_field(r, qt, qt_zp_fid)
            if zp_pos is not None:
                zpv = fb_indirect(r, zp_pos)
                if zpv is not None:
                    n = fb_vec_len(r, zpv)
                    if n is not None and n > 0:
                        # int64 vec: element stride 8, value read as int32 (firmware quirk)
                        e = fb_vec_elem(r, zpv, 0, 8)
                        z = r.i32(e)
                        zpt = z if z is not None else 0

    return {
        "dtype": dtype,
        "shape": shape,
        "buf_idx": buf_idx,
        "scale": scale,
        "zero_point": zpt,
    }


def buffer_data_size(r, b_off):
    """b_off = ABSOLUTE offset of the Buffer table (already indirected).
    Return (data_size_bytes, data_offset) or (0, None) if no data -> variable."""
    data_pos = fb_table_field(r, b_off, 0)
    if data_pos is None:
        return 0, None
    data_vec = fb_indirect(r, data_pos)
    if data_vec is None:
        return 0, None
    n = fb_vec_len(r, data_vec)
    if n is None:
        return 0, None
    return n, data_vec + 4


def parse_op(r, op_off, opcodes):
    # op_off must be the ABSOLUTE offset of the Operator table (already indirected)
    opcode_off = fb_table_field(r, op_off, 0)
    inputs_pos = fb_table_field(r, op_off, 1)
    outputs_pos = fb_table_field(r, op_off, 2)

    opcode_idx = 0
    if opcode_off is not None:
        v = r.u32(opcode_off)
        opcode_idx = v if v is not None else 0
    code = opcodes[opcode_idx] if 0 <= opcode_idx < len(opcodes) else -1

    def vec_i32(field_pos):
        out = []
        if field_pos is not None:
            vec_off = fb_indirect(r, field_pos)
            if vec_off is not None:
                n = fb_vec_len(r, vec_off)
                if n is not None:
                    for i in range(n):
                        e = fb_vec_elem(r, vec_off, i, 4)
                        v = r.i32(e)
                        out.append(v if v is not None else -1)
        return out

    return {
        "code": code,
        "inputs": vec_i32(inputs_pos),
        "outputs": vec_i32(outputs_pos),
    }


def prod(shape):
    n = 1
    for s in shape:
        n *= s
    return n


def elem_bytes(dtype):
    return ELEM_BYTES.get(dtype, 4)


def tensor_bytes(t):
    return prod(t["shape"]) * elem_bytes(t["dtype"])


# ---------------------------------------------------------------------------
# Whole-file inspection
# ---------------------------------------------------------------------------
def inspect(path):
    with open(path, "rb") as f:
        buf = f.read()
    r = Reader(buf)
    flags = []
    lines = []

    lines.append("")
    lines.append("== %s ==" % path)
    lines.append("  file size: %d bytes (budget %d %s)" % (
        r.size, MAX_FILE_SIZE,
        "OK" if r.size <= MAX_FILE_SIZE else "OVERFLOW"))
    if r.size < 8:
        flags.append("file too small to be a TFLite flatbuffer (< 8 bytes)")
        return lines, flags
    if r.magic() != b"TFL3":
        flags.append("bad magic at bytes 4..7: %r (expected 'TFL3')" % r.magic())
        return lines, flags
    if r.size > MAX_FILE_SIZE:
        flags.append("file size %d > %d (tflite_graph_load cap)" % (r.size, MAX_FILE_SIZE))

    root = fb_indirect(r, 0)
    if root is None:
        flags.append("root Model table unreachable (fb_indirect(buf,0) failed)")
        return lines, flags

    # Empirically verified MODERN field ids (probe_tflite.py on this repo's
    # real .tflite files): version=0 (u32 scalar), operator_codes=1,
    # subgraphs=2, description=3, buffers=4, metadata=6, signature_defs=7
    # Legacy fallback ids (firmware/src/tflite_graph.cpp reference):
    #   operator_codes=0, subgraphs=2 (coincides), buffers=3
    # Probe each vector field by looking for a sane element count.
    def _model_vec(field_ids):
        for fid in field_ids:
            fp = fb_table_field(r, root, fid)
            if fp is None:
                continue
            v = fb_indirect(r, fp)
            if v is None:
                continue
            n = fb_vec_len(r, v)
            if n is not None and n >= 1 and n <= 1024:
                return v, fid
        return None, None

    opcodes_off, oc_fid = _model_vec([1, 0])
    subgraphs_off, sg_fid = _model_vec([2, 6])
    buffers_off, buf_fid = _model_vec([4, 3])
    if (opcodes_off is None or subgraphs_off is None or buffers_off is None
            or oc_fid is None or sg_fid is None or buf_fid is None):
        flags.append("Model table missing operator_codes/subgraphs/buffers "
                     "(probed fields oc=%s sg=%s buf=%s)" % (oc_fid, sg_fid, buf_fid))
        return lines, flags
    lines.append("  model field ids: operator_codes=%d subgraphs=%d buffers=%d (%s)" % (
        oc_fid, sg_fid, buf_fid,
        "legacy" if oc_fid == 0 else "modern TF"))

    # operator codes
    opcodes = []
    n_oc = fb_vec_len(r, opcodes_off)
    if n_oc is not None:
        for i in range(n_oc):
            ep = fb_vec_elem(r, opcodes_off, i, 4)
            e = fb_indirect(r, ep) if ep is not None else None  # table-vector elem = uoffset
            opcodes.append(parse_opcode(r, e) if e is not None else -1)
    lines.append("  operator codes: %s" % (
        ", ".join("%d=%s" % (c, OP_NAMES.get(c, "?%d" % c)) for c in opcodes) or "none"))

    # buffers (constant weight storage)
    buffer_sizes = []  # bytes per buffer index, 0 = activation
    n_buf = fb_vec_len(r, buffers_off)
    if n_buf is not None:
        for i in range(n_buf):
            ep = fb_vec_elem(r, buffers_off, i, 4)
            e = fb_indirect(r, ep) if ep is not None else None  # Buffer table uoffset
            sz, _ = buffer_data_size(r, e) if e is not None else (0, None)
            buffer_sizes.append(sz)
    const_bufs = [(i, s) for i, s in enumerate(buffer_sizes) if s > 0]
    lines.append("  buffers: %d (const w/ data: %s)" % (
        n_buf if n_buf is not None else 0,
        ", ".join("b%d=%dB" % (i, s) for i, s in const_bufs) or "none"))

    # first subgraph only (mirror firmware)
    n_sub = fb_vec_len(r, subgraphs_off)
    lines.append("  subgraphs: %d (inspecting first only)" % (n_sub if n_sub is not None else 0))
    sg0_pos = fb_vec_elem(r, subgraphs_off, 0, 4)
    sg0 = fb_indirect(r, sg0_pos) if sg0_pos is not None else None
    if sg0 is None:
        flags.append("no subgraphs")
        return lines, flags

    tensors_pos = fb_table_field(r, sg0, 0)
    inputs_pos = fb_table_field(r, sg0, 1)
    outputs_pos = fb_table_field(r, sg0, 2)
    operators_pos = fb_table_field(r, sg0, 3)
    if tensors_pos is None or operators_pos is None:
        flags.append("subgraph missing tensors/operators")
        return lines, flags
    # vector-typed subgraph fields -> uoffset -> fb_indirect
    tensors_off = fb_indirect(r, tensors_pos)
    inputs_off = fb_indirect(r, inputs_pos)
    outputs_off = fb_indirect(r, outputs_pos)
    operators_off = fb_indirect(r, operators_pos)
    if tensors_off is None or operators_off is None:
        flags.append("subgraph tensor/operator vectors unreachable (fb_indirect failed)")
        return lines, flags

    # tensors
    tensors = []
    n_ten = fb_vec_len(r, tensors_off)
    if n_ten is None:
        flags.append("bad tensor vector")
        return lines, flags
    for i in range(n_ten):
        ep = fb_vec_elem(r, tensors_off, i, 4)
        e = fb_indirect(r, ep) if ep is not None else None  # Tensor table uoffset
        tensors.append(parse_tensor(r, e) if e is not None else None)

    # subgraph inputs / outputs
    def vec_idx(vec_off):
        out = []
        if vec_off is not None:
            n = fb_vec_len(r, vec_off)
            if n is not None:
                for i in range(n):
                    e = fb_vec_elem(r, vec_off, i, 4)
                    v = r.i32(e)
                    out.append(v if v is not None else -1)
        return out

    sub_inputs = vec_idx(inputs_off)
    sub_outputs = vec_idx(outputs_off)

    lines.append("  inputs: %s" % sub_inputs)
    lines.append("  outputs: %s" % sub_outputs)

    # tensor table
    lines.append("  tensors (idx: dtype shape buf data_bytes scale zpt):")
    for i, t in enumerate(tensors):
        if t is None:
            lines.append("    %3d: <unparsable>" % i)
            continue
        tname = TENSOR_TYPE_NAMES.get(t["dtype"], "type%d" % (t["dtype"] if t["dtype"] is not None else -1))
        bsz = buffer_sizes[t["buf_idx"]] if 0 <= t["buf_idx"] < len(buffer_sizes) else 0
        lines.append("    %3d: %-8s %-18s b%-3d %6dB  scale=%-12g zp=%d" % (
            i, tname, str(t["shape"]), t["buf_idx"], bsz, t["scale"], t["zero_point"]))

    # operators
    ops = []
    n_op = fb_vec_len(r, operators_off)
    if n_op is None:
        flags.append("bad operator vector")
        return lines, flags
    for i in range(n_op):
        ep = fb_vec_elem(r, operators_off, i, 4)
        e = fb_indirect(r, ep) if ep is not None else None  # Operator table uoffset
        ops.append(parse_op(r, e, opcodes) if e is not None else None)

    # per-op report with tensor shapes, weight bytes, activation bytes
    lines.append("  ops (%d):" % n_op)
    peak_activation = 0
    for i, op in enumerate(ops):
        if op is None:
            lines.append("    op %2d: <unparsable>" % i)
            flags.append("op %d unparsable" % i)
            continue
        name = OP_NAMES.get(op["code"], "UNKNOWN(%d)" % op["code"])
        ins = ", ".join("t%d" % t for t in op["inputs"]) or "none"
        outs = ", ".join("t%d" % t for t in op["outputs"]) or "none"
        wbytes = 0
        for t_idx in op["inputs"]:
            if 0 <= t_idx < len(tensors) and tensors[t_idx] is not None:
                bsz = buffer_sizes[tensors[t_idx]["buf_idx"]] if 0 <= tensors[t_idx]["buf_idx"] < len(buffer_sizes) else 0
                wbytes += bsz
        actbytes = 0
        for t_idx in op["inputs"] + op["outputs"]:
            if 0 <= t_idx < len(tensors) and tensors[t_idx] is not None:
                bsz = buffer_sizes[tensors[t_idx]["buf_idx"]] if 0 <= tensors[t_idx]["buf_idx"] < len(buffer_sizes) else 0
                if bsz == 0:  # activation tensor
                    actbytes += tensor_bytes(tensors[t_idx])
        peak_activation = max(peak_activation, actbytes)
        lines.append("    op %2d: %-18s in[%s] out[%s] weights=%dB act=%dB" % (
            i, name, ins, outs, wbytes, actbytes))
        if op["code"] not in RUNNABLE_OPS:
            if op["code"] in SKIPPED_WARNING_OPS:
                lines.append("      !! ADD (code 0) is SKIPPED-with-warning by the dispatcher")
                flags.append("op %d: ADD is skipped-with-warning on the ESP32 (no-op)" % i)
            else:
                lines.append("      !! opcode %d (%s) is NOT runnable by the dispatcher" % (op["code"], name))
                flags.append("op %d: unsupported opcode %d" % (i, op["code"]))
        if op["code"] == 9:  # FULLY_CONNECTED
            # weights tensor shape [M out_features, K in_features]
            for t_idx in op["inputs"]:
                if 0 <= t_idx < len(tensors) and tensors[t_idx] is not None:
                    t = tensors[t_idx]
                    if buffer_sizes[t["buf_idx"]] if 0 <= t["buf_idx"] < len(buffer_sizes) else 0:
                        if len(t["shape"]) >= 2:
                            lines.append("      FC weights t%d shape %s (M=%d out, K=%d in)" % (
                                t_idx, t["shape"], t["shape"][0], t["shape"][1]))
        if op["code"] == 25:  # SOFTMAX
            for t_idx in op["inputs"]:
                if 0 <= t_idx < len(tensors) and tensors[t_idx] is not None:
                    n_classes = prod(tensors[t_idx]["shape"])
                    if n_classes > MAX_SOFTMAX_CLASSES:
                        lines.append("      !! softmax input %d classes > %d (tmp_f[%d] hard cap)" % (
                            n_classes, MAX_SOFTMAX_CLASSES, MAX_SOFTMAX_CLASSES))
                        flags.append("softmax classes %d > %d" % (n_classes, MAX_SOFTMAX_CLASSES))
        if wbytes > MAX_LAYER_WEIGHTS:
            lines.append("      !! layer weights %d B > %d B budget" % (wbytes, MAX_LAYER_WEIGHTS))
            flags.append("op %d weights %d > %d" % (i, wbytes, MAX_LAYER_WEIGHTS))

    # input / output byte counts + budget checks
    for t_idx in sub_inputs:
        if 0 <= t_idx < len(tensors) and tensors[t_idx] is not None:
            b = tensor_bytes(tensors[t_idx])
            lines.append("  input t%d byte count: %d (budget %d %s)" % (
                t_idx, b, MAX_INPUT_BYTES, "OK" if b <= MAX_INPUT_BYTES else "OVERFLOW"))
            if b > MAX_INPUT_BYTES:
                flags.append("input %d B > %d (ACT_BUF_SIZE)" % (b, MAX_INPUT_BYTES))
    for t_idx in sub_outputs:
        if 0 <= t_idx < len(tensors) and tensors[t_idx] is not None:
            b = tensor_bytes(tensors[t_idx])
            lines.append("  output t%d byte count: %d" % (t_idx, b))
    if peak_activation > ACT_BUF_SIZE:
        lines.append("  !! peak layer activation %d B > %d (ACT_BUF_SIZE)" % (peak_activation, ACT_BUF_SIZE))
        flags.append("peak activation %d B > %d" % (peak_activation, ACT_BUF_SIZE))
    else:
        lines.append("  peak layer activation: %d B (budget %d OK)" % (peak_activation, ACT_BUF_SIZE))

    return lines, flags


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------
def main(argv):
    if not argv:
        print(__doc__)
        return 0
    any_flags = False
    for path in argv:
        try:
            lines, flags = inspect(path)
        except OSError as e:
            print("== %s ==\n  !! cannot open: %s" % (path, e))
            any_flags = True
            continue
        except Exception as e:  # noqa: BLE001 — report and continue
            print("== %s ==\n  !! inspection failed: %r" % (path, e))
            any_flags = True
            continue
        for ln in lines:
            print(ln)
        if flags:
            print("  FLAGS (%d):" % len(flags))
            for fl in flags:
                print("    !! %s" % fl)
            any_flags = True
        else:
            print("  verdict: PASS — all ops runnable, all budgets OK")
    return 1 if any_flags else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
