"""
Carefully parse the TFLite flatbuffer manually to find correct field indices.
This mirrors what the firmware does.
"""
import struct

MODEL = 'model_thermal_int8.tflite'

with open(MODEL, 'rb') as f:
    buf = bytearray(f.read())

BUF_SIZE = len(buf)

def fb_check(off, size):
    return (off + size) <= BUF_SIZE

def fb_u32(off):
    if not fb_check(off, 4): return 0
    return struct.unpack_from('<I', buf, off)[0]

def fb_i32(off):
    return struct.unpack_from('<i', buf, off)[0] if fb_check(off, 4) else 0

def fb_u16(off):
    if not fb_check(off, 2): return 0
    return struct.unpack_from('<H', buf, off)[0]

def fb_indirect(pos):
    """Follow a relative offset at pos"""
    if not fb_check(pos, 4): return 0
    result = pos + fb_u32(pos)
    if result >= BUF_SIZE: return 0
    return result

def fb_vec_len(vec_off):
    if not fb_check(vec_off, 4): return 0
    n = fb_u32(vec_off)
    if n > BUF_SIZE // 4: return 0
    return n

def fb_vec_elem(vec_off, i, elem_size=4):
    result = vec_off + 4 + i * elem_size
    if not fb_check(result, elem_size): return 0
    return result

def fb_table_field(table_off, field_id):
    if not fb_check(table_off, 4): return 0
    vt_off_rel = fb_i32(table_off)
    if vt_off_rel == 0: return 0
    if vt_off_rel > table_off: return 0
    vtable = table_off - vt_off_rel
    if not fb_check(vtable, 4): return 0
    vt_size = fb_u16(vtable)
    field_off_pos = 4 + field_id * 2
    if field_off_pos + 2 > vt_size: return 0
    if not fb_check(vtable + field_off_pos, 2): return 0
    foff = fb_u16(vtable + field_off_pos)
    if foff == 0: return 0
    result = table_off + foff
    if not fb_check(result, 1): return 0
    return result

# ROOT
model = fb_indirect(0)
print(f"Model table: {model}")

# Model fields
opcodes_fp  = fb_table_field(model, 0)
subgraphs_fp = fb_table_field(model, 2)
buffers_fp  = fb_table_field(model, 3)
print(f"opcodes@{opcodes_fp} subgraphs@{subgraphs_fp} buffers@{buffers_fp}")

opcodes_vec  = fb_indirect(opcodes_fp)
subgraphs_vec = fb_indirect(subgraphs_fp)
buffers_vec  = fb_indirect(buffers_fp)

# Subgraph
sg_off_pos = fb_vec_elem(subgraphs_vec, 0, 4)
sg = fb_indirect(sg_off_pos)
print(f"Subgraph[0] table: {sg}")

# SubGraph fields 0-5
for fid in range(6):
    fp = fb_table_field(sg, fid)
    if fp:
        vec = fb_indirect(fp)
        n = fb_vec_len(vec)
        print(f"  SubGraph field {fid}: fp={fp}, vec={vec}, n={n}")

tensors_fp   = fb_table_field(sg, 0)
inputs_fp    = fb_table_field(sg, 1)
outputs_fp   = fb_table_field(sg, 2)
operators_fp = fb_table_field(sg, 3)

tensors_vec = fb_indirect(tensors_fp)
inputs_vec  = fb_indirect(inputs_fp)
n_tensors = fb_vec_len(tensors_vec)
n_inputs  = fb_vec_len(inputs_vec)
print(f"\ntensors: {n_tensors}, inputs: {n_inputs}")

# Input tensor index
in_idx = fb_i32(fb_vec_elem(inputs_vec, 0, 4))
print(f"Input tensor[0] index: {in_idx}")

# Get tensor table
t_off_pos = fb_vec_elem(tensors_vec, in_idx, 4)
t = fb_indirect(t_off_pos)
print(f"Input tensor table: {t}")

# Print all vtable fields of this tensor
vt_off_rel = fb_i32(t)
vtable = t - vt_off_rel
vt_size = fb_u16(vtable)
n_fields = (vt_size - 4) // 2
print(f"\nTensor vtable: vtable={vtable}, size={vt_size}, n_fields={n_fields}")

for fid in range(n_fields):
    foff = fb_u16(vtable + 4 + fid * 2)
    if foff:
        abs_pos = t + foff
        # Try reading as vector
        vec_pos = fb_indirect(abs_pos)
        if vec_pos:
            vlen = fb_vec_len(vec_pos)
            if 1 <= vlen <= 8:
                vals = [fb_i32(fb_vec_elem(vec_pos, d, 4)) for d in range(min(vlen, 8))]
                if all(-1 <= v <= 65536 for v in vals):
                    print(f"  field {fid}: abs_pos={abs_pos} -> VECTOR len={vlen} vals={vals}")
                    continue
        # Try as uint32
        val = fb_u32(abs_pos)
        print(f"  field {fid}: abs_pos={abs_pos} -> scalar={val}")
    else:
        print(f"  field {fid}: (not present)")
