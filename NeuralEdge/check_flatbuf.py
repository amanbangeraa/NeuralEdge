"""
Analyze TFLite flatbuffer to find correct field indices for tensor shape parsing.
Compare with TF Lite Python API to verify.
"""
import struct, tensorflow as tf

MODEL = 'model_thermal_int8.tflite'

with open(MODEL, 'rb') as f:
    buf = bytearray(f.read())

def u32(off): return struct.unpack_from('<I', buf, off)[0]
def i32(off): return struct.unpack_from('<i', buf, off)[0]
def u16(off): return struct.unpack_from('<H', buf, off)[0]

def fb_indirect(pos):
    """Read relative offset and return absolute position"""
    return pos + i32(pos)

def fb_vec_len(vec_off):
    return u32(vec_off)

def fb_vec_elem(vec_off, idx, elem_size=4):
    return vec_off + 4 + idx * elem_size

def fb_table_field(table_off, field_id):
    """Get absolute position of a field value in a flatbuffer table"""
    vt_off = table_off - i32(table_off)
    vt_size = u16(vt_off)
    field_offset_pos = vt_off + 4 + field_id * 2
    if field_offset_pos >= vt_off + vt_size:
        return 0
    field_offset = u16(field_offset_pos)
    if field_offset == 0:
        return 0
    return table_off + field_offset

# --- Model root ---
root_off = 4 + u32(0)  # root_off is offset from start, table is at start+4+root_off
# Actually: root_off = first 4 bytes, table starts at byte 4, add root_off to get table
# The standard flatbuffer: first 4 bytes = offset to root table FROM BYTE 0
root_table = u32(0)  # offset from start of buffer
print(f"Root table offset: {root_table}")

# Model: field 2 = subgraphs
sg_fp = fb_table_field(root_table, 2)
print(f"subgraphs field pos: {sg_fp}")
if sg_fp == 0:
    print("ERROR: subgraphs field not found!")
    exit(1)
sg_vec = fb_indirect(sg_fp)
n_sg = fb_vec_len(sg_vec)
print(f"num subgraphs: {n_sg}")

# First subgraph
sg0_off_pos = fb_vec_elem(sg_vec, 0, 4)
sg0 = fb_indirect(sg0_off_pos)
print(f"subgraph[0] table at: {sg0}")

# SubGraph field 0 = tensors
tensors_fp = fb_table_field(sg0, 0)
tensors_vec = fb_indirect(tensors_fp)
n_tensors = fb_vec_len(tensors_vec)
print(f"num tensors: {n_tensors}")

# SubGraph field 4 = inputs
inputs_fp = fb_table_field(sg0, 4)
inputs_vec = fb_indirect(inputs_fp)
n_inputs = fb_vec_len(inputs_vec)
print(f"num inputs: {n_inputs}")

# Check input tensor 0
in_tensor_idx = i32(fb_vec_elem(inputs_vec, 0, 4))
print(f"\nInput tensor index: {in_tensor_idx}")

t_off_pos = fb_vec_elem(tensors_vec, in_tensor_idx, 4)
t = fb_indirect(t_off_pos)
print(f"Tensor table at: {t}")

# Print vtable
vt_off = t - i32(t)
vt_size = u16(vt_off)
n_fields = (vt_size - 4) // 2
print(f"Tensor vtable: size={vt_size}, n_fields={n_fields}")

for fid in range(n_fields):
    fp = vt_off + 4 + fid * 2
    foff = u16(fp)
    if foff != 0:
        abs_pos = t + foff
        print(f"  field {fid}: at abs_pos={abs_pos}")
    else:
        print(f"  field {fid}: (not present)")

# Try to read shape at each field
print("\nSearching for shape vector in each field:")
for fid in range(n_fields):
    fp = fb_table_field(t, fid)
    if fp == 0:
        continue
    try:
        vec_off = fb_indirect(fp)
        if vec_off < 0 or vec_off >= len(buf) - 4:
            continue
        n = fb_vec_len(vec_off)
        if 1 <= n <= 8:
            vals = []
            valid = True
            for d in range(n):
                ep = fb_vec_elem(vec_off, d, 4)
                if ep + 4 > len(buf):
                    valid = False
                    break
                v = i32(ep)
                if v < -1 or v > 65536:
                    valid = False
                    break
                vals.append(v)
            if valid:
                print(f"  field {fid}: possible shape = {vals}")
    except:
        pass

# Compare with TFLite Python API
print("\n--- TFLite Python API ---")
interp = tf.lite.Interpreter(MODEL)
interp.allocate_tensors()
inp = interp.get_input_details()[0]
print(f"Input tensor index: {inp['index']}")
print(f"Input shape: {inp['shape']}")
print(f"Input dtype: {inp['dtype']}")
print(f"Input quant: scale={inp['quantization'][0]}, zp={inp['quantization'][1]}")
