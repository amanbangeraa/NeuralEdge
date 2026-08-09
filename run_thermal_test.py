import struct, requests
import numpy as np
from PIL import Image

IP = '10.26.250.44'

# Auto-detect IP (STA or AP fallback)
import requests as _req
for _candidate in ['10.26.250.44', '192.168.4.1']:
    try:
        if _req.get(f'http://{_candidate}/status', timeout=3).status_code == 200:
            IP = _candidate
            break
    except Exception:
        pass
print(f'Using ESP32 at {IP}')

# Thermal images in the project root
# 190001-190004 are human-present frames, test_no_human is background
images = [
    ('190001.jpg',      'human (expected)'),
    ('190002.jpg',      'human (expected)'),
    ('190003.jpg',      'human (expected)'),
    ('190004.jpg',      'human (expected)'),
    ('test_no_human.jpg','no-human (expected)'),
]

print('=== NeuralEdge FPGA Thermal Human Detection ===')
print('Weights: thermal MLP 1024->64->32->2')
print()
print(f"{'Image':<22}  {'Expected':<20}  {'Prediction':>12}  {'Correct':>8}  {'Latency':>10}")
print('-' * 80)

correct = 0
for fname, expected in images:
    try:
        img = Image.open(fname).convert('L').resize((32, 32))
        pixels = np.array(img, dtype=np.float32).flatten() / 255.0  # 1024 floats
        data = struct.pack('1024f', *pixels.tolist())
        r = requests.post(f'http://{IP}/infer', data=data, timeout=10)
        j = r.json()
        cid   = j['class_id']
        label = j['label']
        lat   = j['latency_us']
        # labels: 0=no-human, 1=human
        exp_class = 1 if 'human (expected)' == expected else 0
        ok = '✓' if cid == exp_class else '✗'
        if cid == exp_class:
            correct += 1
        print(f"{fname:<22}  {expected:<20}  {label:>12}  {ok:>8}  {lat:>7} us")
    except Exception as e:
        print(f"{fname:<22}  ERROR: {e}")

print('-' * 80)
print(f'Accuracy: {correct}/{len(images)} = {correct*100//len(images)}%')
print()
print('class 0 = no-human  |  class 1 = human')
