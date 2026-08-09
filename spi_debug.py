"""
spi_debug.py - Isolate exactly which phase fails and what bytes are exchanged.
Run after reprogramming FPGA.
"""
import requests, struct, numpy as np, time
from PIL import Image

IP = '10.26.250.44'

def req(method, path, **kw):
    fn = requests.get if method == 'GET' else requests.post
    return fn(f'http://{IP}{path}', timeout=15, **kw)

# Step 1: Fresh FPGA ping
print("1. PING:", req('GET', '/ping_fpga').json()['message'])

# Step 2: Upload model (forces FPGA RESET)
with open('model_thermal_int8.tflite', 'rb') as f:
    r = req('POST', '/upload', files={'file': ('m.tflite', f, 'application/octet-stream')})
print("2. Upload:", r.json()['message'])

# Step 3: Another PING to confirm FPGA still alive after RESET
print("3. PING after reset:", req('GET', '/ping_fpga').json()['message'])

# Step 4: Run inference and capture exact error message + latency
print("\n4. Running inference...")
img = Image.open('190001.jpg').convert('L').resize((32, 32))
pixels = np.array(img, dtype=np.float32).flatten() / 255.0
data = struct.pack('1024f', *pixels.tolist())

for attempt in range(3):
    r = req('POST', '/infer', data=data)
    j = r.json()
    print(f"   Attempt {attempt+1}: {j.get('message','?')} | latency={j.get('latency_us',0)} us | ok={j.get('ok')}")
    
    # PING after each attempt - tells us if FPGA is still alive
    ping = req('GET', '/ping_fpga').json()
    print(f"   PING after: {ping['message']}")
    
    if j.get('ok'):
        print(f"   SUCCESS! class={j['class_id']} label={j['label']}")
        break
    
    time.sleep(0.5)

# Step 5: Check LED state description
print("\n5. Check Basys3 LEDs now:")
print("   LED[4:1] = sequencer state (binary, state 7=COMPUTE stuck)")
print("   LED[0]   = busy")
print("   LED[7]   = spi_done")
print("   LED[8]   = core_done")
