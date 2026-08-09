"""Print the exact FPGA command bytes that would be sent for layer 1"""
import struct, numpy as np

# Read the model
with open('model_thermal_int8.tflite', 'rb') as f:
    buf = bytearray(f.read())

def u32(off): return struct.unpack_from('<I', buf, off)[0]
def i32(off): return struct.unpack_from('<i', buf, off)[0]
def u16(off): return struct.unpack_from('<H', buf, off)[0]

def fb_indirect(pos): return pos + i32(pos)
def fb_vec_len(vec_off): return u32(vec_off)
def fb_vec_elem(vec_off, idx, esz=4): return vec_off + 4 + idx * esz
def fb_table_field(table_off, fid):
    vt_off = table_off - i32(table_off)
    vt_size = u16(vt_off)
    fp = vt_off + 4 + fid * 2
    if fp + 2 > vt_off + vt_size: return 0
    foff = u16(fp)
    return (table_off + foff) if foff else 0

# Navigate to first FC layer tensors
root = u32(0)
sg_fp = fb_indirect(fb_table_field(root, 2))
sg0 = fb_indirect(fb_vec_elem(sg_fp, 0))
tensors_vec = fb_indirect(fb_table_field(sg0, 0))
ops_vec = fb_indirect(fb_table_field(sg0, 3))
buffers_vec = fb_indirect(fb_table_field(root, 4))

def get_tensor(idx):
    t = fb_indirect(fb_vec_elem(tensors_vec, idx))
    # shape
    sp = fb_table_field(t, 0)
    sv = fb_indirect(sp) if sp else 0
    ndim = fb_vec_len(sv) if sv else 0
    shape = [i32(fb_vec_elem(sv, i)) for i in range(ndim)]
    # quant
    qp = fb_table_field(t, 4)
    scale, zp = 1.0, 0
    if qp:
        qt = fb_indirect(qp)
        sp2 = fb_table_field(qt, 2)
        if sp2:
            sv2 = fb_indirect(sp2)
            if fb_vec_len(sv2) > 0:
                scale = struct.unpack_from('<f', buf, sv2+4)[0]
        zp_pos = fb_table_field(qt, 3)
        if zp_pos:
            zpv = fb_indirect(zp_pos)
            if fb_vec_len(zpv) > 0:
                zp = struct.unpack_from('<q', buf, zpv+4)[0]
    # data
    bi_pos = fb_table_field(t, 2)
    data_size, data_off = 0, 0
    if bi_pos:
        bi = u32(bi_pos)
        if bi > 0:
            bt_off = fb_indirect(fb_vec_elem(buffers_vec, bi))
            dp = fb_table_field(bt_off, 0)
            if dp:
                dv = fb_indirect(dp)
                data_size = fb_vec_len(dv)
                data_off = dv + 4
    return shape, scale, int(zp), data_size, data_off

# Get op 0 (first FC)
op0 = fb_indirect(fb_vec_elem(ops_vec, 0))
in_pos = fb_table_field(op0, 1)
if in_pos:
    iv = fb_indirect(in_pos)
    inputs = [i32(fb_vec_elem(iv, i)) for i in range(fb_vec_len(iv))]
out_pos = fb_table_field(op0, 2)
if out_pos:
    ov = fb_indirect(out_pos)
    outputs = [i32(fb_vec_elem(ov, i)) for i in range(fb_vec_len(ov))]

print(f"Op 0 inputs:  {inputs}")
print(f"Op 0 outputs: {outputs}")

in_shape, in_scale, in_zp, _, _ = get_tensor(inputs[0])
w_shape, w_scale, w_zp, w_size, w_off = get_tensor(inputs[1])
b_shape, b_scale, b_zp, b_size, b_off = get_tensor(inputs[2]) if len(inputs) > 2 else ([], 1.0, 0, 0, 0)
o_shape, o_scale, o_zp, _, _ = get_tensor(outputs[0])

print(f"\nInput  tensor: shape={in_shape} scale={in_scale:.6f} zp={in_zp}")
print(f"Weight tensor: shape={w_shape} scale={w_scale:.6f} zp={w_zp} data_size={w_size}")
print(f"Bias   tensor: shape={b_shape} data_size={b_size}")
print(f"Output tensor: shape={o_shape} scale={o_scale:.6f} zp={o_zp}")

M = w_shape[0]
K = w_shape[1]
print(f"\nGEMM: M={M} K={K} N=1")
print(f"weight_bytes = {w_size} + {b_size} (biases) = {w_size + b_size}")

# Compute requant params exactly as firmware does
eff_scale = (in_scale * w_scale) / o_scale
print(f"\neff_scale = {in_scale} * {w_scale} / {o_scale} = {eff_scale}")

shift = 0
m = eff_scale
if m > 0:
    while m < 0.5 and shift < 31:
        m *= 2.0; shift += 1
    while m >= 1.0:
        m /= 2.0; shift -= 1

multiplier = int(round(m * (1 << 30)))
print(f"requant_multiplier = {multiplier} (0x{multiplier & 0xFFFFFFFF:08X})")
print(f"requant_shift      = {shift}")
print(f"m before rounding  = {m:.6f}")

# Check for problematic values
print(f"\nact_min = -128 (0x80 = {(-128) & 0xFF})")
print(f"act_max =  127 (0x7F = {127})")
print(f"input_zp  = {in_zp}")
print(f"output_zp = {o_zp}")

# Build the actual 64-byte command packet
import struct as st
pkt = bytearray(64)
pkt[0] = 0xA5  # magic
pkt[1] = 0x01  # version
pkt[2] = 0x01  # GEMM
pkt[3] = 0x02 | 0x04 | 0x10  # STREAM_IN | STREAM_OUT | HAS_BIAS

def put32(p, off, v): st.pack_into('<I', p, off, v & 0xFFFFFFFF)
put32(pkt, 4,  M)
put32(pkt, 8,  1)   # N=1
put32(pkt, 12, K)
# in_h, in_w, kernel_h, kernel_w, stride_h, stride_w = 0
put32(pkt, 40, w_size + b_size)  # weight_bytes
put32(pkt, 44, K)                # in_act_bytes
put32(pkt, 48, M)                # out_act_bytes
pkt[52] = in_zp & 0xFF
pkt[53] = o_zp & 0xFF
put32(pkt, 54, multiplier & 0xFFFFFFFF)
pkt[58] = shift & 0xFF
pkt[59] = (-128) & 0xFF  # act_min
pkt[60] = 127             # act_max
pkt[61] = 0               # pad_h
pkt[62] = 0               # pad_w
# checksum
cs = 0
for i in range(63): cs ^= pkt[i]
pkt[63] = cs

print(f"\n64-byte command packet (hex):")
print(' '.join(f'{b:02X}' for b in pkt))
print(f"\nChecksum: 0x{cs:02X}")
