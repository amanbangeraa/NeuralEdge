#!/usr/bin/env python3
"""
Validate a Series7 .bit file produced by xc7frames2bit by walking the Xilinx
configuration packet stream.

Authoritative bit layout (from prjxray sources):
  - toolchain/prjxray/lib/xilinx/configuration_packet.cc   (parser)
  - toolchain/prjxray/lib/xilinx/bitstream_writer.cc       (writer)

  TYPE1 header (32-bit, big-endian in file):
      bits 31..29  header_type (1 = TYPE1)
      bits 28..27  opcode     (0=NOP, 1=READ, 2=WRITE)
      bits 26..13  register address
      bits 10..0   word count (data words follow)
  TYPE2 header:
      bits 31..29  header_type (2 = TYPE2)
      bits 28..27  opcode
      bits 26..0   word count (data words follow)
      register address is INHERITED from the preceding TYPE1 packet.

The FDRI register is address 0x02 (0x04 is CMD). xc7frames2bit emits an empty
TYPE1 FDRI write followed by a TYPE2 FDRI write whose payload covers the FULL
part frame map (frames missing from the .frm are zero-filled by addMissingFrames
in toolchain/prjxray/lib/include/prjxray/xilinx/frames.h). Each frame is
ArchType::words_per_frame = 101 words. Additionally,
createType2ConfigurationPacketData (configuration.h) inserts a 2-frame zero
separator (202 words) at every block_type/is_bottom_half_rows/row boundary plus
an unconditional 2-frame trailing separator, so:

    frames_total = FDRI_T2_word_count // 101   (must divide evenly)
                 = M + 2*S + 2   (M walked addresses, S region switches)

Usage:
    python3 tools/validate_bit_packets.py build_npu/top_npu.bit
"""

import struct
import sys

# Xilinx Series7 configuration register addresses (see prjxray xilinx/config.h)
REG_NAMES = {
    0x00: "CRC",
    0x01: "FAR",
    0x02: "FDRI",
    0x03: "FDRO",
    0x04: "CMD",
    0x05: "CTL0",
    0x06: "MASK",
    0x07: "STAT",
    0x08: "LOUT",
    0x09: "COR0",
    0x0a: "MFWR",
    0x0b: "CBC",
    0x0c: "IDCODE",
    0x0d: "AXSS",
    0x0e: "COR1",
    0x0f: "WBSTAR",
    0x10: "TIMER",
    0x11: "REBOOT",
    0x12: "BOOST",
    0x13: "SEC",
    0x14: "BSPI",
    0x15: "BSPI",
    0x16: "FUSE",
    0x17: "VAL",
    0x18: "MASK2",
    0x19: "CTL1",
    0x1a: "CSM",
    0x1b: "SPK",
    0x1c: "SSM",
    0x1d: "PSS",
    0x1e: "EPC",
    0x1f: "CFG",
}

SYNC_WORD = 0xAA995566
WORDS_PER_FRAME = 101  # Series7 FRAME_WORD_COUNT (prjxray/bitstream.py)


def parse_bit(path):
    with open(path, "rb") as f:
        data = f.read()
    # .bit header: 'a' design, 'b' part, 'c' date, 'd' time, 'e' data length,
    # then a pad byte. Find the sync word.
    sync = data.find(struct.pack(">I", SYNC_WORD))
    if sync < 0:
        print("ERROR: sync word 0xAA995566 not found in .bit file")
        sys.exit(1)
    print(f"sync word 0x{SYNC_WORD:08X} at byte offset {sync} (0x{sync:x})")
    body = data[sync + 4:]
    # Words are big-endian 32-bit.
    nwords = len(body) // 4
    words = struct.unpack(">%dI" % nwords, body[: nwords * 4])
    print(f"packet body: {nwords} words ({nwords * 4} bytes)")
    return words


def walk(words):
    """Walk the packet stream, returning packet summaries."""
    packets = []
    idx = 0
    last_addr = None  # TYPE2 inherits address from preceding TYPE1
    while idx < len(words):
        hdr = words[idx]
        ptype = (hdr >> 29) & 0x7
        opcode = (hdr >> 27) & 0x3
        if ptype == 1:
            addr = (hdr >> 13) & 0x3FFF
            wc = hdr & 0x7FF
            data = words[idx + 1: idx + 1 + wc]
            if idx + 1 + wc > len(words):
                print(f"ERROR: TYPE1 packet at word {idx} overruns body "
                      f"(wc={wc})")
                sys.exit(1)
            packets.append(("T1", opcode, addr, wc))
            last_addr = addr
            idx += 1 + wc
        elif ptype == 2:
            wc = hdr & 0x3FFFFFF
            data = words[idx + 1: idx + 1 + wc]
            if idx + 1 + wc > len(words):
                print(f"ERROR: TYPE2 packet at word {idx} overruns body "
                      f"(wc={wc})")
                sys.exit(1)
            packets.append(("T2", opcode, last_addr, wc))
            idx += 1 + wc
        else:
            print(f"ERROR: unknown header type {ptype} at word {idx} "
                  f"(hdr=0x{hdr:08X})")
            sys.exit(1)
    return packets


def summarize(packets):
    print()
    print(f"total packets parsed: {len(packets)}")
    print(f"{'#':>4} {'type':>4} {'op':>4} {'addr':>6} {'reg':>8} {'wc':>9}")
    for i, (ptype, opcode, addr, wc) in enumerate(packets):
        reg = REG_NAMES.get(addr, "?")
        print(f"{i:>4} {ptype:>4} {opcode:>4} 0x{addr:04X} {reg:>8} {wc:>9}")
    return packets


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else "build_npu/top_npu.bit"
    words = parse_bit(path)
    packets = walk(words)
    summarize(packets)

    # ---- FDRI analysis --------------------------------------------------
    fdri_t2 = [(i, wc) for i, (ptype, op, addr, wc) in enumerate(packets)
               if ptype == "T2" and addr == 0x02]
    fdri_total = sum(wc for _, wc in fdri_t2)
    print()
    print(f"FDRI (0x02) TYPE2 writes: {len(fdri_t2)}")
    for i, wc in fdri_t2:
        print(f"  packet #{i}: {wc} words")
    print(f"FDRI TYPE2 payload total: {fdri_total} words")

    if fdri_total:
        frames_total = fdri_total // WORDS_PER_FRAME
        rem = fdri_total % WORDS_PER_FRAME
        print(f"frames represented: {fdri_total} / {WORDS_PER_FRAME} "
              f"= {frames_total} (remainder {rem})")
        if rem != 0:
            print("WARNING: FDRI word count NOT divisible by "
                  f"{WORDS_PER_FRAME} -- frame boundary mismatch")
        else:
            print(f"OK: FDRI word count is divisible by {WORDS_PER_FRAME}")
        # Compare against .frm record count (parsed if available).
        import os
        frm_path = "build_npu/top_npu_heap_postfix.frm"
        if os.path.exists(frm_path):
            n_records = 0
            with open(frm_path) as f:
                for line in f:
                    if line.strip():
                        n_records += 1
            print(f".frm frame records: {n_records}")
            print(f"zero-filled by addMissingFrames: "
                  f"{frames_total - n_records} (of {frames_total})")
    else:
        print("ERROR: no FDRI TYPE2 writes found -- bitstream has no frame data")

    # ---- size bookkeeping -------------------------------------------------
    body_words = len(words)
    print()
    print(f"body words: {body_words}")
    print(f"body bytes: {body_words * 4}  (matches .bit data length field "
          "if packet stream is the whole payload)")


if __name__ == "__main__":
    main()
