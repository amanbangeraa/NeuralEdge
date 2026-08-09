"""Find exact field indices for scale and zero_point in QuantizationParameters"""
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
sg_vec = fb_indirect(fb_table_field(model, 2))
sg = fb_indirect(fb_vec_elem(sg_vec, 0, 4))
tensors_vec = fb_indirect(fb_table_field(sg, 0))
inputs_vec  = fb_indirect(fb_table_field(sg, 1))
in_idx = fb_i32(fb_vec_elem(inputs_vec, 0, 4))
t = fb_indirect(fb_vec_elem(tensors_vec, in_idx, 4))

# Get quantization table (field 4)
qt_fp = fb_table_field(t, 4)
qt = fb_indirect(qt_fp)
print(f"QuantizationParameters table at: {qt}")

vt = qt - fb_i32(qt)
vt_size = fb_u16(vt)
n_fields = (vt_size - 4) // 2
print(f"QuantizationParameters fields: {n_fields}")

for fid in range(n_fields):
    fp = fb_table_field(qt, fid)
    if fp == 0:
        print(f"  field {fid}: (not present)")
        continue
    # Try as float vector
    v = fb_indirect(fp)
    n = fb_vec_len(v)
    if 1 <= n <= 256:
        # float values
        fvals = [fb_f32(fb_vec_elem(v, j, 4)) for j in range(min(n, 4))]
        # int64 values
        ivals = [struct.unpack_from('<q', buf, fb_vec_elem(v, j, 8))[0] for j in range(min(n, 4))] if fb_check(v+4, n*8) else []
        print(f"  field {fid}: fp={fp}, vec={v}, n={n}")
        print(f"    as float32: {fvals}")
        if ivals: print(f"    as int64:   {ivals}")
    else:
        val = fb_u32(fp)
        print(f"  field {fid}: scalar={val}")
