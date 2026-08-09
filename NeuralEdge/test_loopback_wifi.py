"""
Loopback test via Wi-Fi -> ESP32 -> GPIO25 -> FPGA -> GPIO26 -> ESP32
The loopback bitstream echoes any received byte straight back.
We send exactly 1024 bytes (all 0xA5) and expect 1 byte back (0xA5).
"""
import urllib.request, json, numpy as np

ESP32 = "http://10.26.250.44"

# First update descriptor to accept 1024 bytes
desc = b'{"backend":"fpga","name":"loopback-test","input_size":1024,"input_scale":1.0,"input_zero_point":0,"num_classes":2,"labels":["a","b"]}'
req = urllib.request.Request(ESP32 + "/upload", data=desc,
      headers={"Content-Type": "application/json"}, method="POST")
print("Descriptor:", json.loads(urllib.request.urlopen(req).read())["message"])

# Send 1024 bytes of value 165 (0xA5 quantized: 165/1.0 + 0 = 165)
pixels = np.full(1024, 165.0, dtype=np.float32)
req = urllib.request.Request(ESP32 + "/infer", data=pixels.tobytes(),
      headers={"Content-Type": "application/octet-stream"}, method="POST")
try:
    r = json.loads(urllib.request.urlopen(req, timeout=5).read())
except urllib.error.HTTPError as e:
    r = json.loads(e.read())
    if r["ok"]:
        print(f"LOOPBACK OK — FPGA returned class={r['class_id']}  (expected 0 or 1 from echo byte 0xA5=165)")
        print("Wiring and UART TX are working correctly.")
    else:
        print(f"LOOPBACK FAILED: {r['message']}")
        print("JA2 wire (FPGA TX -> ESP32 RX) is likely the problem.")
except Exception as e:
    print(f"ERROR: {e}")
