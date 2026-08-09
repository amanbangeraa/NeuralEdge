"""Find correct SubGraph field indices"""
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
def fb_vec_len(v): return fb_u32(v) if fb_check(v,4) and fb_u32(v) < BUF_SIZE//4 else 0
def fb_vec_elem(v, i, s=4): return v + 4 + i * s
def fb_table_field(t, fid):
    if not fb_check(t, 4): return 0
    r = fb_i32(t)
    if r <= 0 or r > int(t): return 0
    vt = t - r
    if not fb_check(vt, 4): return 0
    sz = fb_u16(vt)
    pos = 4 + fid * 2
    if pos + 2 > sz: return 0
    foff = fb_u16(vt + pos)
    return (t + foff) if foff else 0

model = fb_indirect(0)

# Print Model vtable
vt = model - fb_i32(model)
vt_size = fb_u16(vt)
n_fields = (vt_size - 4) // 2
print(f"Model vtable fields: {n_fields}")
for fid in range(n_fields):
    fp = fb_table_field(model, fid)
    if fp:
        v = fb_indirect(fp)
        n = fb_vec_len(v)
        print(f"  field {fid}: abs_pos={fp} -> vec_len={n}")

# Try correct fields: op_codes=1, subgraphs=2, buffers=4
print("\nChecking Model fields:")
for fid, name in [(0,'version'), (1,'operator_codes'), (2,'subgraphs'), (3,'description'), (4,'buffers')]:
    fp = fb_table_field(model, fid)
    if fp:
        v = fb_indirect(fp)
        n = fb_vec_len(v)
        print(f"  Model.{name} (field {fid}): n={n}")

# Navigate to subgraph using corrected fields
sg_fp = fb_table_field(model, 2)  # subgraphs
sg_vec = fb_indirect(sg_fp)
sg = fb_indirect(fb_vec_elem(sg_vec, 0, 4))
print(f"\nSubGraph[0] at: {sg}")

vt = sg - fb_i32(sg)
vt_size = fb_u16(vt)
n_fields = (vt_size - 4) // 2
print(f"SubGraph vtable fields: {n_fields}")

for fid in range(n_fields):
    fp = fb_table_field(sg, fid)
    if fp:
        v = fb_indirect(fp)
        n = fb_vec_len(v)
        print(f"  field {fid}: abs_pos={fp} -> vec_len={n}")

# Get operator codes from field 1
opcodes_fp = fb_table_field(model, 1)
opcodes_vec = fb_indirect(opcodes_fp)
n_opc = fb_vec_len(opcodes_vec)
print(f"\nnum operator_codes: {n_opc}")

for i in range(n_opc):
    oc_pos = fb_vec_elem(opcodes_vec, i, 4)
    oc = fb_indirect(oc_pos)
    if not oc: continue
    vt = oc - fb_i32(oc)
    if not fb_check(vt, 4): continue
    vt_size = fb_u16(vt)
    n_fields = (vt_size - 4) // 2
    print(f"OperatorCode[{i}]: vtable_size={vt_size}, n_fields={n_fields}")
    for fid in range(n_fields):
        fp = fb_table_field(oc, fid)
        if fp:
            val = fb_u32(fp)
            print(f"  field {fid}: value={val}")
