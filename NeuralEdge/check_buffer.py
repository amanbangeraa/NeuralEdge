"""Find Buffer.data field index"""
import struct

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

# Navigate to buffers
model = fb_indirect(0)
buffers_fp = fb_table_field(model, 3)
buffers_vec = fb_indirect(buffers_fp)
n_bufs = fb_vec_len(buffers_vec)
print(f"num buffers: {n_bufs}")

# Check non-empty buffers
for bi in range(n_bufs):
    bt_pos = fb_vec_elem(buffers_vec, bi, 4)
    if not fb_check(bt_pos, 4): continue
    ref = fb_u32(bt_pos)
    if ref == 0: continue
    bt = bt_pos + ref
    if not fb_check(bt, 4): continue
    r = fb_i32(bt)
    if r == 0 or r > int(bt): continue
    vt = bt - r
    if not fb_check(vt, 4): continue
    vt_size = fb_u16(vt)
    n_fields = (vt_size - 4) // 2
    
    for fid in range(n_fields):
        fp = fb_table_field(bt, fid)
        if not fp: continue
        v = fb_indirect(fp)
        if not v: continue
        n = fb_vec_len(v)
        if n > 100:
            print(f"buffer[{bi}] field {fid}: {n} bytes of data")
            print(f"  first bytes: {list(buf[v+4:v+12])}")
            break
