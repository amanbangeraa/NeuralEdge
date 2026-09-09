#!/usr/bin/env python3
"""
Simulate the exact prjxray Series7 GetNextFrameAddress walk over part.yaml and
reconcile the FDRI frame count in a produced .bit file.

Authoritative sources (mirrored verbatim in this script's logic):
  - toolchain/prjxray/lib/include/prjxray/xilinx/frames.h            (addMissingFrames)
  - toolchain/prjxray/lib/include/prjxray/xilinx/configuration.h     (createType2ConfigurationPacketData)
  - toolchain/prjxray/lib/xilinx/xc7series/{part,global_clock_region,
    configuration_row,configuration_bus,configuration_column}.cc
  - toolchain/prjxray/lib/xilinx/xc7series/frame_address.cc          (bit layout)

FrameAddress bit layout (frame_address.cc):
  bits 25..23  block_type   (CLB_IO_CLK=0x0, BLOCK_RAM=0x1, CFG_CLB=0x2)
  bit  22      is_bottom_half_rows
  bits 21..17  row
  bits 16..7   column
  bits 6..0    minor

addMissingFrames walks every valid address starting at FrameAddress(0) via
Part::GetNextFrameAddress, zero-filling any address absent from the .frm.

createType2ConfigurationPacketData then emits, for every frame in map order
(ascending address), its 101 words, plus a 2-frame (202-word) zero separator
whenever the *next* valid address differs in (block_type, bottom, row), plus an
unconditional 2-frame trailing separator. Therefore:

    FDRI_words = 101 * (N_walk + 2*S_boundaries + 2)

where N_walk = sum of all part.yaml frame_counts and S_boundaries is the number
of (block_type/bottom/row) region transitions in the walk.

Usage:
    python3 tools/simulate_frame_walk.py \
        toolchain/prjxray-db/artix7/xc7a35tcpg236-1/part.yaml \
        build_npu/top_npu_heap_postfix.frm
"""

import re
import sys

import yaml

WORDS_PER_FRAME = 101
CLB_IO_CLK = 0
BLOCK_RAM = 1
CFG_CLB = 2
BLOCK_NAMES = {CLB_IO_CLK: "CLB_IO_CLK", BLOCK_RAM: "BLOCK_RAM", CFG_CLB: "CFG_CLB"}


def load_part(path):
    """Load part.yaml, stripping prjxray custom YAML tags that break PyYAML."""
    with open(path) as f:
        txt = f.read()
    txt = re.sub(r"!\s*<\s*[^>]+\s*>", "", txt)
    data = yaml.safe_load(txt)
    part = {}
    for region_name in ("top", "bottom"):
        region = data["global_clock_regions"][region_name]
        rows = {}
        for row_key, row_node in region["rows"].items():
            row = int(row_key)
            buses = {}
            for bus_name, bus_node in row_node["configuration_buses"].items():
                cols = {}
                for col_key, col_node in bus_node["configuration_columns"].items():
                    cols[int(col_key)] = col_node["frame_count"]
                buses[bus_name] = cols
            rows[row] = buses
        part[region_name] = rows
    return part


class FrameAddress:
    """Struct-equivalent of xc7series::FrameAddress."""

    __slots__ = ("block_type", "bottom", "row", "column", "minor")

    def __init__(self, block_type, bottom, row, column, minor):
        self.block_type = block_type
        self.bottom = bottom
        self.row = row
        self.column = column
        self.minor = minor

    def to_u32(self):
        addr = 0
        addr |= (self.block_type & 0x7) << 23
        addr |= (1 if self.bottom else 0) << 22
        addr |= (self.row & 0x1F) << 17
        addr |= (self.column & 0x3FF) << 7
        addr |= self.minor & 0x7F
        return addr

    def key(self):
        return self.to_u32()

    def __hash__(self):
        return hash(self.key())

    def __eq__(self, other):
        return self.key() == other.key()

    def __repr__(self):
        return ("%s %s Row=%d Col=%d Minor=%d 0x%08X" % (
            BLOCK_NAMES.get(self.block_type, "?"),
            "BOTTOM" if self.bottom else "TOP",
            self.row, self.column, self.minor, self.to_u32()))


def is_valid(part, addr):
    rows = part["bottom" if addr.bottom else "top"]
    if addr.row not in rows:
        return False
    buses = rows[addr.row]
    for bus_name in ("CLB_IO_CLK", "BLOCK_RAM"):
        btype = CLB_IO_CLK if bus_name == "CLB_IO_CLK" else BLOCK_RAM
        if btype != addr.block_type:
            continue
        if bus_name not in buses:
            return False
        if addr.column not in buses[bus_name]:
            return False
        return addr.minor < buses[bus_name][addr.column]
    return False


def column_next(part, addr):
    rows = part["bottom" if addr.bottom else "top"]
    buses = rows[addr.row]
    bus_name = "CLB_IO_CLK" if addr.block_type == CLB_IO_CLK else "BLOCK_RAM"
    bus = buses[bus_name]
    fcount = bus[addr.column]
    if addr.minor + 1 < fcount:
        return FrameAddress(addr.block_type, addr.bottom, addr.row,
                            addr.column, addr.minor + 1)
    # column exhausted -> next column
    cols = sorted(bus.keys())
    pos = cols.index(addr.column)
    for ncol in cols[pos + 1:]:
        cand = FrameAddress(addr.block_type, addr.bottom, addr.row, ncol, 0)
        if is_valid(part, cand):
            return cand
    return None


def bus_next(part, addr):
    rows = part["bottom" if addr.bottom else "top"]
    buses = rows[addr.row]
    bus_name = "CLB_IO_CLK" if addr.block_type == CLB_IO_CLK else "BLOCK_RAM"
    if bus_name not in buses:
        return None
    return column_next(part, addr)


def row_next(part, addr):
    rows = part["bottom" if addr.bottom else "top"]
    if addr.row not in rows:
        return None
    n = bus_next(part, addr)
    if n:
        return n
    return None


def region_next(part, addr):
    rows = part["bottom" if addr.bottom else "top"]
    n = row_next(part, addr)
    if n:
        return n
    row_keys = sorted(rows.keys())
    pos = row_keys.index(addr.row)
    for nrow in row_keys[pos + 1:]:
        cand = FrameAddress(addr.block_type, addr.bottom, nrow, 0, 0)
        if is_valid(part, cand):
            return cand
    return None


def part_next(part, addr):
    """Exact mirror of Part::GetNextFrameAddress (part.cc)."""
    n = region_next(part, addr)
    if n:
        return n

    # top region exhausted -> bottom region, same block type
    if not addr.bottom:
        cand = FrameAddress(addr.block_type, True, 0, 0, 0)
        if is_valid(part, cand):
            return cand

    # block types are next numerically
    if addr.block_type < BLOCK_RAM:
        cand = FrameAddress(BLOCK_RAM, False, 0, 0, 0)
        if is_valid(part, cand):
            return cand

    if addr.block_type < CFG_CLB:
        cand = FrameAddress(CFG_CLB, False, 0, 0, 0)
        if is_valid(part, cand):
            return cand

    return None


def walk(part):
    visited = []
    addr = FrameAddress(0, False, 0, 0, 0)  # FrameAddress(0)
    while addr is not None:
        visited.append(addr)
        addr = part_next(part, addr)
    return visited


def region_switch_count(part, visited):
    """Count (block_type, bottom, row) transitions, as in configuration.h."""
    switches = 0
    for i, cur in enumerate(visited):
        nxt = part_next(part, cur)
        if nxt is None:
            continue
        if (nxt.block_type != cur.block_type or
                nxt.bottom != cur.bottom or
                nxt.row != cur.row):
            switches += 1
    return switches


def load_frm_addrs(path):
    addrs = set()
    with open(path) as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            addr_str = line.split()[0]
            addrs.add(int(addr_str, 16))
    return addrs


def main():
    part_path = sys.argv[1] if len(sys.argv) > 1 else (
        "toolchain/prjxray-db/artix7/xc7a35tcpg236-1/part.yaml")
    frm_path = sys.argv[2] if len(sys.argv) > 2 else (
        "build_npu/top_npu_heap_postfix.frm")

    part = load_part(part_path)
    visited = walk(part)
    visited_keys = [a.key() for a in visited]

    # ---- region totals ------------------------------------------------
    totals = {}
    for a in visited:
        key = ("%s/%s/row%d" % (BLOCK_NAMES[a.block_type],
                                "BOTTOM" if a.bottom else "TOP", a.row))
        totals[key] = totals.get(key, 0) + 1
    print("=== GetNextFrameAddress walk ===")
    print("walked addresses (N_walk): %d" % len(visited))
    clb = sum(1 for a in visited if a.block_type == CLB_IO_CLK)
    bram = sum(1 for a in visited if a.block_type == BLOCK_RAM)
    print("  CLB_IO_CLK: %d   BLOCK_RAM: %d" % (clb, bram))
    top = sum(1 for a in visited if not a.bottom)
    bottom = sum(1 for a in visited if a.bottom)
    print("  top: %d   bottom: %d" % (top, bottom))
    for key in sorted(totals):
        print("  %-28s %4d" % (key, totals[key]))

    # ---- separator / FDRI math ---------------------------------------
    switches = region_switch_count(part, visited)
    print()
    print("=== createType2ConfigurationPacketData padding ===")
    print("(block_type, bottom, row) region switches: %d" % switches)
    print("boundary zero-separator frames: %d (2 per switch)"
          % (2 * switches))
    print("trailing zero-separator frames: 2")
    total_fdri = len(visited) + 2 * switches + 2
    print("FDRI frame total = %d + %d + 2 = %d"
          % (len(visited), 2 * switches, total_fdri))
    print("FDRI words = %d * %d = %d"
          % (total_fdri, WORDS_PER_FRAME, total_fdri * WORDS_PER_FRAME))

    # ---- .frm reconciliation ------------------------------------------
    frm_addrs = load_frm_addrs(frm_path)
    frm_in_walk = frm_addrs.intersection(set(visited_keys))
    frm_outside_walk = frm_addrs - set(visited_keys)
    zero_filled = len(visited_keys) - len(frm_in_walk)
    print()
    print("=== .frm reconciliation ===")
    print(".frm records:               %d" % len(frm_addrs))
    print(".frm records inside walk:   %d" % len(frm_in_walk))
    print(".frm records outside walk:  %d" % len(frm_outside_walk))
    for a in sorted(frm_outside_walk):
        print("  OUTSIDE WALK 0x%08X" % a)
    print("zero-filled by addMissingFrames: %d (of %d walked)"
          % (zero_filled, len(visited_keys)))
    print("checksum: %d + %d (walk fill) + %d (seps) = %d"
          % (len(frm_in_walk), zero_filled, 2 * switches + 2,
             len(frm_in_walk) + zero_filled + 2 * switches + 2))

    # ---- assertions ----------------------------------------------------
    ok = True
    if frm_outside_walk:
        print()
        print("WARNING: %d .frm records NOT visited by the walk -- "
              "these pass through addMissingFrames into FDRI." %
              len(frm_outside_walk))
        ok = False
    expected_words = total_fdri * WORDS_PER_FRAME
    print()
    print("Expected FDRI words: %d" % expected_words)
    print("(validator reported 547,420)")


if __name__ == "__main__":
    main()
