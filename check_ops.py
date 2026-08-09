"""Check operator codes in the model"""
import struct, tensorflow as tf

MODEL = 'model_thermal_int8.tflite'
with open(MODEL, 'rb') as f:
    buf = bytearray(f.read())

BUF_SIZE = len(buf)
def fb_check(off, size): return 0 <= off and (off + size) <= BUF_SIZE
def fb_u32(off): return struct.unpack_from('<I', buf, off)[0] if fb_check(off,4) else 0
def fb_i32(off): return struct.unpack_from('<i', buf, off)[0] if fb_check(off,4) else 0
def fb_u16(off): return struct.unpack_from('<H', buf, off)[0] if fb_check(off,2) else 0
def fb_indirect(pos):
    if not fb_check(pos,4): return 0
    r = pos + fb_u32(pos)
    return r if 0 < r < BUF_SIZE else 0
def fb_vec_len(v): return fb_u32(v) if fb_check(v,4) else 0
def fb_vec_elem(v, i, s=4): return v + 4 + i * s
def fb_table_field(t, fid):
    if not fb_check(t, 4): return 0
    r = fb_i32(t)
    if r == 0 or r > int(t): return 0
    vt = t - r
    if not fb_check(vt, 4): return 0
    sz = fb_u16(vt)
    pos = 4 + fid * 2
    if pos + 2 > sz: return 0
    foff = fb_u16(vt + pos)
    return (t + foff) if foff else 0

model = fb_indirect(0)
opcodes_fp = fb_table_field(model, 0)
subgraphs_fp = fb_table_field(model, 2)
opcodes_vec = fb_indirect(opcodes_fp)
subgraphs_vec = fb_indirect(subgraphs_fp)
sg = fb_indirect(fb_vec_elem(subgraphs_vec, 0, 4))

n_opcodes = fb_vec_len(opcodes_vec)
print(f"num operator_codes: {n_opcodes}")

# Print all operator codes in model
for i in range(n_opcodes):
    oc_off_pos = fb_vec_elem(opcodes_vec, i, 4)
    oc = fb_indirect(oc_off_pos)
    
    vt = oc - fb_i32(oc)
    vt_size = fb_u16(vt)
    n_fields = (vt_size - 4) // 2
    
    print(f"\nOperatorCode[{i}] table at {oc}, vtable_size={vt_size}, n_fields={n_fields}")
    for fid in range(n_fields):
        fp = fb_table_field(oc, fid)
        if fp:
            val = fb_u32(fp)
            ival = fb_i32(fp)
            print(f"  field {fid}: uint={val}, int={ival}")

# Get operators in subgraph
ops_fp = fb_table_field(sg, 3)
ops_vec = fb_indirect(ops_fp)
n_ops = fb_vec_len(ops_vec)
print(f"\nnum ops in subgraph: {n_ops}")

for i in range(n_ops):
    op_off_pos = fb_vec_elem(ops_vec, i, 4)
    op_t = fb_indirect(op_off_pos)
    opc_idx_fp = fb_table_field(op_t, 0)
    opc_idx = fb_u32(opc_idx_fp) if opc_idx_fp else 0
    print(f"  op[{i}]: opcode_index={opc_idx}")

print("\n--- TFLite Python API ---")
interp = tf.lite.Interpreter(MODEL)
interp.allocate_tensors()
for op in interp._get_ops_details():
    print(f"  op_index={op['index']}, op_name={op['op_name']}")
