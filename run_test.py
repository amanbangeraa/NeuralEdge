import struct, requests

IP = '10.26.250.44'

print('=== NeuralEdge FPGA Thermal MLP Test ===')
print('Architecture: 1024-in -> 64 -> 32 -> 2-class (human/no-human)')
print()

tests = [
    ('All zeros (empty scene)',     [0.0]  * 1024),
    ('All max (saturated)',         [1.0]  * 1024),
    ('Half brightness',             [0.5]  * 1024),
    ('Hot center (human-like)',     [0.0]*400 + [1.0]*224 + [0.0]*400),
    ('Alternating pattern',         [float(i % 2) for i in range(1024)]),
    ('Low noise floor',             [0.05] * 1024),
    ('High noise',                  [0.9]  * 1024),
]

print(f"{'Test':<30}  {'Class':>6}  {'Label':>12}  {'Latency':>10}")
print('-' * 65)

for name, pixels in tests:
    data = struct.pack('1024f', *pixels)
    r = requests.post(f'http://{IP}/infer', data=data, timeout=10)
    j = r.json()
    cid   = j['class_id']
    label = j['label']
    lat   = j['latency_us']
    print(f"{name:<30}  {cid:>6}  {label:>12}  {lat:>7} us")

print()
print('class_id 0 = no-human  |  class_id 1 = human')
