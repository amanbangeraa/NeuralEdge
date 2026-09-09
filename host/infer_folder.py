"""
host/infer_folder.py — Run FPGA inference on images via ESP32 Wi-Fi.
Usage:
    python host/infer_folder.py --folder path/to/imgs  # runs all images in a folder
    python host/infer_folder.py --image path/to/img    # runs a single image
"""
import argparse, json, os, urllib.error, urllib.request
import numpy as np, cv2

ESP32 = "http://neuraledge.local"

def preprocess(path):
    frame = cv2.imread(path)
    if frame is None:
        return None
    h, w = frame.shape[:2]
    side = int(min(h, w) * 0.6)
    y0, x0 = (h - side) // 2, (w - side) // 2
    gray = cv2.cvtColor(frame[y0:y0+side, x0:x0+side], cv2.COLOR_BGR2GRAY)
    return cv2.resize(gray, (32, 32)).flatten().astype(np.float32) / 255.0

def infer(img_path, esp32_url):
    pixels = preprocess(img_path)
    if pixels is None:
        return None
    req = urllib.request.Request(
        esp32_url.rstrip("/") + "/infer",
        data=pixels.tobytes(),
        headers={"Content-Type": "application/octet-stream"},
        method="POST"
    )
    try:
        return json.loads(urllib.request.urlopen(req, timeout=5).read())
    except urllib.error.HTTPError as e:
        return json.loads(e.read())

def print_result(fname, r):
    if r is None:
        print(f"  {fname:30s} -> ERROR: could not read image")
    elif r["ok"]:
        ms = r["latency_us"] / 1000
        label = r["label"].upper()
        print(f"  {fname:30s} -> {label:15s} (latency={ms:.1f}ms)")
    else:
        print(f"  {fname:30s} -> FAILED: {r['message']}")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--folder", default=None, help="Folder of images")
    ap.add_argument("--image",  default=None, help="Single image path")
    ap.add_argument("--ip", default=ESP32.removeprefix("http://"),
                    help="ESP32 bridge IP address or hostname")
    args = ap.parse_args()
    esp32_url = args.ip if "://" in args.ip else f"http://{args.ip}"

    exts = {".jpg", ".jpeg", ".png", ".bmp"}

    if args.image:
        files = [args.image]
    elif args.folder:
        files = sorted([
            os.path.join(args.folder, f)
            for f in os.listdir(args.folder)
            if os.path.splitext(f)[1].lower() in exts
        ])
        print(f"Found {len(files)} images in {args.folder}\n")
    else:
        files = ["assets/sample_images/images.jpg"]

    human = no_human = errors = 0
    for path in files:
        r = infer(path, esp32_url)
        print_result(os.path.basename(path), r)
        if r and r["ok"]:
            if r["class_id"] == 1: human += 1
            else: no_human += 1
        else:
            errors += 1

    if len(files) > 1:
        print(f"\nResults: {human} human  |  {no_human} no_human  |  {errors} errors")

if __name__ == "__main__":
    main()
