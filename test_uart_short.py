"""
Direct UART2 loopback test via a custom HTTP endpoint.
Sends 1 byte via UART2 TX and reads it back on UART2 RX.
GPIO25 must be shorted to GPIO26 on the ESP32.
"""
import urllib.request, json, numpy as np

ESP32 = "http://10.26.250.44"

# Upload descriptor with input_size=1 so ESP32 sends exactly 1 byte
desc = b'{"backend":"fpga","name":"short-test","input_size":1,"input_scale":1.0,"input_zero_point":0,"num_classes":2,"labels":["a","b"]}'
req = urllib.request.Request(ESP32 + "/upload", data=desc,
      headers={"Content-Type": "application/json"}, method="POST")
r = json.loads(urllib.request.urlopen(req).read())
print("Descriptor:", r["message"])

# Send 1 float (value=200.0 → quantized to byte 200)
pixels = np.array([200.0], dtype=np.float32)
req = urllib.request.Request(ESP32 + "/infer", data=pixels.tobytes(),
      headers={"Content-Type": "application/octet-stream"}, method="POST")
try:
    r = json.loads(urllib.request.urlopen(req, timeout=5).read())
    print("Response:", r)
    if r.get("ok"):
        print(f"UART2 loopback OK — got class={r['class_id']}")
    else:
        print(f"FAILED: {r.get('message')}")
except urllib.error.HTTPError as e:
    r = json.loads(e.read())
    print(f"FAILED: {r.get('message')}")
except Exception as e:
    print(f"ERROR: {e}")
