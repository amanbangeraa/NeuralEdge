"""Find quantization field in tensor table"""
import struct

MODEL = 'model_thermal_int8.tflite'
with open(MODEL, 'rb') as f:
    buf = bytearray(f.read())

BUF_SIZE = len(buf)

def fb_check(off, size): return (off + size) <= BUF_SIZE
def fb_u32(off): return struct.unpack_from('<I', buf, off)[0] if fb_check(off,4) else 0
def fb_i32(off): return struct.unpack_from('<i', buf, off)[0] if fb_check(off,4) else 0
def fb_u16(off): return struct.unpack_from('<H', buf, off)[0] if fb_check(off,2) else 0
def fb_f32(off): return struct.unpack_from('<f', buf, off)[0] if fb_check(off,4) else 0
def fb_indirect(pos): 
    if not fb_check(pos,4): return 0
    r = pos + fb_u32(pos)
    return r if r < BUF_SIZE else 0

def fb_vec_len(v): return fb_u32(v) if fb_check(v,4) else 0
def fb_vec_elem(v, i, s=4): return v + 4 + i * s

def fb_table_field(t, fid):
    if not fb_check(t, 4): return 0
    r = fb_i32(t)
    if r == 0 or r > t: return 0
    vt = t - r
    sz = fb_u16(vt)
    pos = 4 + fid * 2
    if pos + 2 > sz: return 0
    foff = fb_u16(vt + pos)
    return (t + foff) if foff else 0

# Navigate to input tensor
model = fb_indirect(0)
sg_fp = fb_table_field(model, 2)
sg_vec = fb_indirect(sg_fp)
sg = fb_indirect(fb_vec_elem(sg_vec, 0, 4))
tensors_fp = fb_table_field(sg, 0)
tensors_vec = fb_indirect(tensors_fp)
inputs_fp = fb_table_field(sg, 1)
inputs_vec = fb_indirect(inputs_fp)
in_idx = fb_i32(fb_vec_elem(inputs_vec, 0, 4))
t = fb_indirect(fb_vec_elem(tensors_vec, in_idx, 4))

# Get vtable
vt = t - fb_i32(t)
vt_size = fb_u16(vt)
n_fields = (vt_size - 4) // 2
print(f"Tensor table fields: {n_fields}")

# For each field that's a table (could be quantization)
for fid in range(n_fields):
    fp = fb_table_field(t, fid)
    if fp == 0:
        continue
    # Try to read as table (has vtable)
    qp = fb_indirect(fp)
    if qp == 0:
        continue
    # Check if this looks like a quantization params table
    # (has scale and zero_point vectors)
    for sub_fid in range(6):
        sfp = fb_table_field(qp, sub_fid)
        if sfp:
            sv = fb_indirect(sfp)
            if sv and 1 <= fb_vec_len(sv) <= 256:
                if sub_fid <= 2:  # scale or zero_point or min/max
                    n = fb_vec_len(sv)
                    vals = [fb_f32(fb_vec_elem(sv, j, 4)) for j in range(min(n, 4))]
                    print(f"  field {fid} sub_field {sub_fid}: n={n} vals={vals[:4]}")
