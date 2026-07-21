import urllib.request, json, numpy as np, cv2

ESP32 = "http://10.26.250.44"

def preprocess(path):
    frame = cv2.imread(path)
    h, w = frame.shape[:2]
    side = int(min(h, w) * 0.6)
    y0, x0 = (h-side)//2, (w-side)//2
    gray = cv2.cvtColor(frame[y0:y0+side, x0:x0+side], cv2.COLOR_BGR2GRAY)
    return cv2.resize(gray, (32, 32)).flatten().astype(np.float32) / 255.0

def infer(img_path):
    pixels = preprocess(img_path)
    req = urllib.request.Request(
        ESP32 + "/infer",
        data=pixels.tobytes(),
        headers={"Content-Type": "application/octet-stream"},
        method="POST"
    )
    try:
        return json.loads(urllib.request.urlopen(req, timeout=5).read())
    except urllib.error.HTTPError as e:
        return json.loads(e.read())

for img in ["images.jpg", "test_no_human.jpg"]:
    r = infer(img)
    if r["ok"]:
        ms = r["latency_us"] / 1000
        print(f"{img:25s} -> class={r['class_id']}  label={r['label']}  latency={ms:.1f}ms")
    else:
        print(f"{img:25s} -> FAILED: {r['message']}")
