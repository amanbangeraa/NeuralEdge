#!/usr/bin/env python3
"""
tools/probe_tflite.py — flatbuffer vtable/field dumper for TFLite model files.

Pure-Python, dependency-free. Walks the same paths as inspect_tflite.py but
prints RAW vtable field maps for each table kind so the true schema field IDs
can be confirmed empirically (Model / SubGraph / Tensor / OperatorCode /
Operator / Buffer) instead of guessed.

Usage:
    python3 -u tools/probe_tflite.py models/model_mlp_int8.tflite
"""
import struct
import sys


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

    def f32(self, off):
        return struct.unpack_from("<f", self.buf, off)[0] if self._in(off, 4) else None

    def cstr(self, off):
        # FlatBuffer string: [u32 len][bytes][0]; returns content w/o the 4-byte len
        if not self._in(off, 4):
            return None
        n = self.u32(off)
        if n is None or n > 4096:
            return None
        start = off + 4
        if not self._in(start, n + 1):
            return None
        try:
            return self.buf[start:start + n].decode("utf-8", "replace")
        except Exception:
            return None


def fb_indirect(r, pos):
    v = r.u32(pos)
    if v is None:
        return None
    res = pos + v
    if res >= r.size:
        return None
    return res


def fb_vec_len(r, vec_off):
    return r.u32(vec_off)


def fb_vec_elem(r, vec_off, idx, stride=4):
    n = fb_vec_len(r, vec_off)
    if n is None or idx >= n:
        return None
    return vec_off + 4 + idx * stride


def table_fields(r, table_off, max_slots=16):
    """Return list of (field_id, field_pos, raw_u32) present in a table."""
    vt_off = r.i32(table_off)
    if vt_off is None or vt_off == 0:
        return []
    vtable = table_off - vt_off
    vt_size = r.u16(vtable)
    if vt_size is None:
        return []
    slots = (vt_size - 4) // 2
    out = []
    for fid in range(min(slots, max_slots)):
        fpos = vtable + 4 + fid * 2
        if fpos + 2 > vtable + vt_size:
            break
        foff = r.u16(fpos)
        if foff is None or foff == 0:
            continue
        pos = table_off + foff
        if pos >= r.size:
            continue
        out.append((fid, pos, r.u32(pos)))
    return out


def fmt_raw(raw):
    return str(raw) if raw is not None else "None"


def vec_desc(r, field_pos, max_elems=12):
    """Describe field as indirect vector, else as string, else ''."""
    v = fb_indirect(r, field_pos)
    n = fb_vec_len(r, v) if v is not None else None
    if n is not None and n <= 1 << 20:
        vals = []
        for k in range(min(n, max_elems)):
            ev = fb_vec_elem(r, v, k, 4)
            vals.append(r.i32(ev))
        return "  <- indirect vlen=%d elems=%s" % (n, vals)
    s = r.cstr(field_pos)
    if s is not None:
        return "  <- string %r" % s[:60]
    return ""


def quant_tables(r, label, t_off, quant_fid):
    """Tensor.quantization is a table-typed field -> uoffset -> table.
    Dump QuantizationParameters field IDs + vectors to find scale/zp."""
    qf = [f for f in table_fields(r, t_off) if f[0] == quant_fid]
    if not qf:
        print("    [%s has no quantization field f%d]" % (label, quant_fid))
        return
    qt = fb_indirect(r, qf[0][1])
    if qt is None:
        print("    [%s quant table unreachable]" % label)
        return
    print("    %s QuantizationParameters @ %d vtable fields:" % (label, qt))
    for fid, pos, raw in table_fields(r, qt):
        extra = ""
        v = fb_indirect(r, pos)
        n = fb_vec_len(r, v) if v is not None else None
        if n is not None and n <= 65536 and n >= 1:
            if fid in (0, 1):  # min/max -> float32 vec
                vals = []
                for k in range(min(n, 4)):
                    ev = fb_vec_elem(r, v, k, 4)
                    vals.append(r.f32(ev))
                extra = "  <- float[%d] %s" % (n, vals)
            else:
                vals = []
                for k in range(min(n, 4)):
                    ev = fb_vec_elem(r, v, k, 4)
                    vals.append(r.u32(ev))
                extra = "  <- vec[%d] %s" % (n, vals)
        else:
            s = r.cstr(pos)
            if s is not None:
                extra = "  <- string %r" % s[:40]
        print("      f%-2d pos=%-7d raw=%-12s%s" % (fid, pos, fmt_raw(raw), extra))


def probe(path):
    with open(path, "rb") as f:
        buf = f.read()
    r = Reader(buf)
    print("== %s ==" % path)
    print("  size %d magic %r" % (r.size, buf[4:8] if r.size >= 8 else b""))

    root = fb_indirect(r, 0)
    if root is None:
        print("  !! root unreachable")
        return
    print("  root Model @ %d" % root)
    fields = table_fields(r, root)
    print("  Model vtable fields (fid: pos raw_u32):")
    for fid, pos, raw in fields:
        extra = vec_desc(r, pos)
        print("    f%-2d pos=%-7d raw=%-12s%s" % (fid, pos, fmt_raw(raw), extra))

    # --- Model subgraphs at field 2 (stable across schemas) ---
    sg_field = [f for f in fields if f[0] == 2]
    if not sg_field:
        print("  !! Model has no subgraphs field 2")
        return
    sg_vec = fb_indirect(r, sg_field[0][1])
    if sg_vec is None:
        print("  !! subgraphs vec unreachable")
        return
    n_sg = fb_vec_len(r, sg_vec)
    print("  subgraphs vlen=%d" % n_sg)
    if n_sg is None or n_sg < 1:
        return
    sg0_pos = fb_vec_elem(r, sg_vec, 0)
    sg0 = fb_indirect(r, sg0_pos) if sg0_pos is not None else None
    if sg0 is None:
        print("  !! sg0 unreachable")
        return
    print("  SubGraph @ %d vtable fields:" % sg0)
    sg_fields = table_fields(r, sg0)
    vecs = {}
    for fid, pos, raw in sg_fields:
        v = fb_indirect(r, pos)
        n = fb_vec_len(r, v) if v is not None else None
        extra = ""
        if n is not None and n <= 65536:
            extra = "  <- indirect vlen=%d" % n
            vecs[fid] = v
        print("    f%-2d pos=%-7d raw=%-12s%s" % (fid, pos, fmt_raw(raw), extra))

    tensors_off = vecs.get(0)
    inputs_off = vecs.get(1)
    outputs_off = vecs.get(2)
    ops_off = vecs.get(3)

    # --- Tensor tables ---
    if tensors_off is not None:
        n_ten = fb_vec_len(r, tensors_off)
        print("  tensors vlen=%d" % n_ten)
        shown = 0
        for i in range(min(n_ten or 0, 40)):
            ep = fb_vec_elem(r, tensors_off, i)
            e = fb_indirect(r, ep) if ep is not None else None
            if e is None:
                continue
            print("    Tensor[%d] @ %d vtable fields:" % (i, e))
            for fid, pos, raw in table_fields(r, e):
                extra = vec_desc(r, pos)
                if fid == 1 and raw is not None and raw <= 0xFF:
                    extra += "  <- type byte 0x%02x (%s)" % (
                        raw & 0xFF, {0: "FLOAT32", 9: "INT8"}.get(raw & 0xFF, "?"))
                print("      f%-2d pos=%-7d raw=%-12s%s" % (fid, pos, fmt_raw(raw), extra))
            quant_tables(r, "Tensor[%d]" % i, e, 4)
            shown += 1
            if shown >= 3:
                break
    else:
        print("  !! no tensors vec found in SubGraph fields")

    # --- OperatorCode tables via candidate Model fields (modern f1 first) ---
    for cand in (1, 0, 5):
        match = [f for f in fields if f[0] == cand]
        if not match:
            continue
        v = fb_indirect(r, match[0][1])
        n = fb_vec_len(r, v) if v is not None else None
        if n is None or not (0 < n <= 64):
            continue
        print("  Model f%d (candidate operator_codes): vlen=%d" % (cand, n))
        for i in range(min(n, 6)):
            ep = fb_vec_elem(r, v, i)
            e = fb_indirect(r, ep) if ep is not None else None
            if e is None:
                continue
            tfs = table_fields(r, e)
            print("  OperatorCode[%d] @ %d vtable fields:" % (i, e))
            if not tfs:
                print("      (empty vtable — 0 fields present)")
            for fid, pos, raw in tfs:
                extra = ""
                if fid == 0 and raw is not None and raw <= 0xFF:
                    extra = "  <- builtin_code int8=%d" % (raw & 0xFF)
                print("      f%-2d pos=%-7d raw=%-12s%s" % (fid, pos, fmt_raw(raw), extra))
        break

    # --- Operator tables ---
    if ops_off is not None:
        n_op = fb_vec_len(r, ops_off)
        print("  operators vlen=%d" % n_op)
        for i in range(min(n_op or 0, 8)):
            ep = fb_vec_elem(r, ops_off, i)
            e = fb_indirect(r, ep) if ep is not None else None
            if e is None:
                continue
            print("  Operator[%d] @ %d vtable fields:" % (i, e))
            for fid, pos, raw in table_fields(r, e):
                extra = vec_desc(r, pos)
                print("      f%-2d pos=%-7d raw=%-12s%s" % (fid, pos, fmt_raw(raw), extra))

    # --- Buffer tables via Model candidate fields (modern f4, legacy f3) ---
    for cand in (4, 3):
        match = [f for f in fields if f[0] == cand]
        if not match:
            continue
        v = fb_indirect(r, match[0][1])
        n = fb_vec_len(r, v) if v is not None else None
        if n is None or not (0 < n <= 256):
            continue
        print("  Model f%d (candidate buffers): vlen=%d" % (cand, n))
        for i in range(min(n, 3)):
            ep = fb_vec_elem(r, v, i)
            e = fb_indirect(r, ep) if ep is not None else None
            if e is None:
                continue
            print("  Buffer[%d] @ %d vtable fields:" % (i, e))
            for fid, pos, raw in table_fields(r, e):
                extra = ""
                vv = fb_indirect(r, pos)
                nn = fb_vec_len(r, vv) if vv is not None else None
                if nn is not None and nn <= 1 << 20:
                    extra = "  <- data vec vlen=%d bytes" % nn
                print("      f%-2d pos=%-7d raw=%-12s%s" % (fid, pos, fmt_raw(raw), extra))
        break


def main(argv):
    if not argv:
        print(__doc__)
        return 0
    for p in argv:
        try:
            probe(p)
        except Exception as e:  # noqa: BLE001
            print("  !! probe failed for %s: %r" % (p, e))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
