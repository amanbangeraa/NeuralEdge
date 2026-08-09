import requests, struct, numpy as np, json
from PIL import Image

ip = '10.26.250.44'

# Re-upload to force FPGA RESET+PING with new firmware
print('Uploading model...')
with open('model_thermal_int8.tflite','rb') as f:
    r = requests.post(f'http://{ip}/upload',
        files={'file':('model.tflite',f,'application/octet-stream')}, timeout=30)
print('Upload:', r.json().get('message'))
print('Backend:', r.json().get('model_info'))
print()

images = [
    ('190001.jpg',       'human',    1),
    ('190002.jpg',       'human',    1),
    ('190003.jpg',       'human',    1),
    ('190004.jpg',       'human',    1),
    ('test_no_human.jpg','no-human', 0),
]

print(f"{'Image':<22} {'Expected':<12} {'Got':<12} {'OK':>4} {'Latency':>10}")
print('-'*65)
correct = 0
for fname, expected, exp_class in images:
    try:
        img = Image.open(fname).convert('L').resize((32,32))
        pixels = np.array(img, dtype=np.float32).flatten() / 255.0
        data = struct.pack('1024f', *pixels.tolist())
        r = requests.post(f'http://{ip}/infer', data=data, timeout=20)
        j = r.json()
        if not j.get('ok'):
            print(f"{fname:<22} {expected:<12} ERROR: {j.get('message','?')}")
            continue
        cid   = j['class_id']
        label = j['label']
        lat   = j['latency_us']
        ok = 'OK' if cid == exp_class else 'WRONG'
        if cid == exp_class:
            correct += 1
        print(f"{fname:<22} {expected:<12} {label:<12} {ok:>6} {lat:>8} us")
    except Exception as e:
        print(f"{fname:<22} ERROR: {e}")

print('-'*65)
print(f'Accuracy: {correct}/5 = {correct*20}%')
