#!/usr/bin/env python3
"""Scan serial ports for readable text (ESP32 firmware console at 115200)."""
import glob
import serial
import time

ports = sorted(glob.glob("/dev/ttyUSB*") + glob.glob("/dev/ttyACM*"))
if not ports:
    print("no serial ports found")
    raise SystemExit(1)

for p in ports:
    try:
        s = serial.Serial(p, 115200, timeout=0.3)
    except Exception as e:
        print(f"{p}: ERR {e}")
        continue
    s.reset_input_buffer()
    t0 = time.time()
    buf = b""
    while time.time() - t0 < 3:
        d = s.read(8192)
        if d:
            buf += d
    s.close()
    if not buf:
        print(f"{p}: 0B (silent)")
        continue
    txt = buf.decode("utf-8", "replace")
    printable = sum(1 for c in txt if c.isprintable() or c in "\r\n") / max(len(txt), 1)
    print(f"{p}: {len(buf)}B printable={printable:.0%}")
    print(f"   sample: {txt[:160]!r}")
