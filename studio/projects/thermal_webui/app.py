import re
import struct
import time
import cv2
import numpy as np
import requests
from flask import Flask, render_template_string, request, jsonify

app = Flask(__name__)

# Thermal model patch size expected by FPGA (32x32 = 1024 floats)
PATCH_SIZE = 32
INPUT_SIZE = PATCH_SIZE * PATCH_SIZE
LABELS = {0: "NO HUMAN DETECTED", 1: "HUMAN DETECTED"}

HTML_TEMPLATE = """
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>NeuralEdge Thermal FPGA Inference</title>
    <style>
        :root {
            --bg-color: #0f172a;
            --card-bg: #1e293b;
            --accent: #6366f1;
            --accent-hover: #4f46e5;
            --text-main: #f8fafc;
            --text-muted: #94a3b8;
            --success: #22c55e;
            --danger: #ef4444;
            --border: #334155;
        }

        body {
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
            background-color: var(--bg-color);
            color: var(--text-main);
            margin: 0;
            padding: 2rem;
            display: flex;
            justify-content: center;
            align-items: center;
            min-height: 100vh;
        }

        .container {
            width: 100%;
            max-width: 900px;
            background: var(--card-bg);
            border-radius: 16px;
            padding: 2rem;
            box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5);
            border: 1px solid var(--border);
        }

        h1 {
            font-size: 1.8rem;
            margin-top: 0;
            color: var(--text-main);
            display: flex;
            align-items: center;
            gap: 0.75rem;
        }

        .subtitle {
            color: var(--text-muted);
            font-size: 0.95rem;
            margin-bottom: 2rem;
        }

        .config-bar {
            display: flex;
            gap: 1rem;
            margin-bottom: 1.5rem;
            background: rgba(15, 23, 42, 0.6);
            padding: 1rem;
            border-radius: 8px;
            border: 1px solid var(--border);
        }

        .config-bar input {
            flex: 1;
            background: var(--bg-color);
            border: 1px solid var(--border);
            color: var(--text-main);
            padding: 0.6rem 1rem;
            border-radius: 6px;
            font-size: 0.95rem;
        }

        .grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 1.5rem;
        }

        .drop-zone {
            border: 2px dashed var(--border);
            border-radius: 12px;
            padding: 2rem;
            text-align: center;
            cursor: pointer;
            transition: all 0.2s ease;
            background: rgba(15, 23, 42, 0.4);
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            min-height: 250px;
        }

        .drop-zone:hover, .drop-zone.dragover {
            border-color: var(--accent);
            background: rgba(99, 102, 241, 0.05);
        }

        .drop-zone input {
            display: none;
        }

        .preview-container {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            min-height: 250px;
            background: rgba(15, 23, 42, 0.4);
            border-radius: 12px;
            border: 1px solid var(--border);
            padding: 1rem;
        }

        .preview-img {
            max-width: 100%;
            max-height: 200px;
            border-radius: 8px;
            display: none;
            box-shadow: 0 4px 6px -1px rgba(0,0,0,0.3);
        }

        .btn {
            background: var(--accent);
            color: white;
            border: none;
            padding: 0.75rem 1.5rem;
            border-radius: 8px;
            font-weight: 600;
            cursor: pointer;
            transition: background 0.2s ease;
            width: 100%;
            margin-top: 1rem;
            font-size: 1rem;
        }

        .btn:hover {
            background: var(--accent-hover);
        }

        .btn:disabled {
            background: var(--border);
            cursor: not-allowed;
        }

        .result-box {
            margin-top: 1.5rem;
            padding: 1.25rem;
            border-radius: 10px;
            background: rgba(15, 23, 42, 0.8);
            border: 1px solid var(--border);
            display: none;
        }

        .result-header {
            font-size: 1.25rem;
            font-weight: 700;
            margin-bottom: 0.5rem;
            display: flex;
            align-items: center;
            justify-content: space-between;
        }

        .tag {
            padding: 0.35rem 0.8rem;
            border-radius: 20px;
            font-size: 0.85rem;
            font-weight: 700;
            text-transform: uppercase;
        }

        .tag-human {
            background: rgba(239, 68, 68, 0.2);
            color: var(--danger);
            border: 1px solid var(--danger);
        }

        .tag-nohuman {
            background: rgba(34, 197, 94, 0.2);
            color: var(--success);
            border: 1px solid var(--success);
        }

        .metric {
            display: flex;
            justify-content: space-between;
            font-size: 0.9rem;
            color: var(--text-muted);
            margin-top: 0.4rem;
        }
    </style>
</head>
<body>

<div class="container">
    <h1>⚡ NeuralEdge Thermal Inference Studio</h1>
    <div class="subtitle">Hardware FPGA offload via ESP32 API Endpoint</div>

    <div class="config-bar">
        <label style="align-self: center; font-weight: 600;">ESP32 Bridge:</label>
        <input type="text" id="esp32Ip" value="neuraledge.local" placeholder="e.g. neuraledge.local or 192.168.1.6">
    </div>

    <div class="grid">
        <div class="drop-zone" id="dropZone" onclick="document.getElementById('fileInput').click()">
            <svg width="48" height="48" fill="none" stroke="currentColor" viewBox="0 0 24 24" style="color: var(--text-muted); margin-bottom: 1rem;">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"></path>
            </svg>
            <div style="font-weight: 600;">Click or Drag Thermal Image Here</div>
            <div style="font-size: 0.85rem; color: var(--text-muted); margin-top: 0.25rem;">Supports JPG, PNG, BMP</div>
            <input type="file" id="fileInput" accept="image/*">
        </div>

        <div class="preview-container">
            <img id="previewImg" class="preview-img" alt="Thermal Preview">
            <div id="previewPlaceholder" style="color: var(--text-muted); font-size: 0.9rem;">No image selected</div>
        </div>
    </div>

    <button class="btn" id="inferBtn" disabled onclick="runInference()">Run FPGA Inference</button>

    <div class="result-box" id="resultBox">
        <div class="result-header">
            <span>Inference Result</span>
            <span class="tag" id="resultTag">--</span>
        </div>
        <div class="metric"><span>Backend Mode:</span> <strong id="resBackend">--</strong></div>
        <div class="metric"><span>Class ID:</span> <strong id="resClassId">--</strong></div>
        <div class="metric"><span>Hardware Latency:</span> <strong id="resLatency">--</strong></div>
        <div class="metric"><span>Total Web Server Roundtrip:</span> <strong id="resRoundtrip">--</strong></div>
    </div>
</div>

<script>
    const dropZone = document.getElementById('dropZone');
    const fileInput = document.getElementById('fileInput');
    const previewImg = document.getElementById('previewImg');
    const previewPlaceholder = document.getElementById('previewPlaceholder');
    const inferBtn = document.getElementById('inferBtn');
    const resultBox = document.getElementById('resultBox');

    let selectedFile = null;

    fileInput.addEventListener('change', (e) => handleFile(e.target.files[0]));

    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('dragover');
    });

    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));

    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        if (e.dataTransfer.files.length) {
            handleFile(e.dataTransfer.files[0]);
        }
    });

    function handleFile(file) {
        if (!file || !file.type.startsWith('image/')) return;
        selectedFile = file;
        
        const reader = new FileReader();
        reader.onload = (e) => {
            previewImg.src = e.target.result;
            previewImg.style.display = 'block';
            previewPlaceholder.style.display = 'none';
            inferBtn.disabled = false;
        };
        reader.readAsDataURL(file);
    }

    async function runInference() {
        if (!selectedFile) return;

        const esp32Ip = document.getElementById('esp32Ip').value.trim();
        if (!esp32Ip) {
            alert('Enter the ESP32 hostname or IP address.');
            return;
        }

        inferBtn.disabled = true;
        inferBtn.innerText = 'Processing & Communicating with FPGA...';
        resultBox.style.display = 'none';

        const formData = new FormData();
        formData.append('image', selectedFile);
        formData.append('ip', esp32Ip);

        const startTime = performance.now();

        try {
            const resp = await fetch('/api/infer', {
                method: 'POST',
                body: formData
            });

            const endTime = performance.now();
            const totalMs = (endTime - startTime).toFixed(1);

            const data = await resp.json();

            if (data.ok) {
                document.getElementById('resBackend').innerText = data.backend || 'FPGA NPU';
                document.getElementById('resClassId').innerText = data.class_id;
                document.getElementById('resLatency').innerText = `${data.latency_us} µs (${(data.latency_us/1000).toFixed(2)} ms)`;
                document.getElementById('resRoundtrip').innerText = `${totalMs} ms`;

                const tag = document.getElementById('resultTag');
                if (data.class_id === 1) {
                    tag.innerText = 'HUMAN DETECTED';
                    tag.className = 'tag tag-human';
                } else {
                    tag.innerText = 'NO HUMAN DETECTED';
                    tag.className = 'tag tag-nohuman';
                }

                resultBox.style.display = 'block';
            } else {
                alert(`Inference failed: ${data.message}`);
            }
        } catch (err) {
            alert(`Network or Server error: ${err.message}`);
        } finally {
            inferBtn.disabled = false;
            inferBtn.innerText = 'Run FPGA Inference';
        }
    }
</script>

</body>
</html>
"""

def preprocess_thermal_image(image_bytes: bytes) -> list:
    """
    Decodes uploaded image, crops square, resizes to 32x32, normalizes [0, 1] float32 array.
    Returns 1024 float list matching NeuralEdge ESP32/FPGA input format.
    """
    nparr = np.frombuffer(image_bytes, np.uint8)
    frame = cv2.imdecode(nparr, cv2.IMREAD_UNCHANGED)
    if frame is None:
        raise ValueError("Could not decode thermal image format")

    # Crop square center
    h, w = frame.shape[:2]
    side = int(min(h, w) * 0.6)
    y0 = (h - side) // 2
    x0 = (w - side) // 2
    crop = frame[y0:y0+side, x0:x0+side]

    # Convert to grayscale if RGB/BGR
    if len(crop.shape) == 3:
        gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    else:
        gray = crop

    # Resize to 32x32 patch
    resized = cv2.resize(gray, (PATCH_SIZE, PATCH_SIZE), interpolation=cv2.INTER_AREA)

    # Normalize pixels to float32 range [0.0, 1.0]
    normalized = resized.flatten().astype(np.float32) / 255.0
    return normalized.tolist()

@app.route("/")
def index():
    return render_template_string(HTML_TEMPLATE)


def normalize_esp32_host(value: str) -> str:
    """Normalize an IP/hostname supplied by the UI into a safe HTTP target."""
    host = value.strip()
    host = re.sub(r"^https?://", "", host, flags=re.IGNORECASE)
    host = host.split("/", 1)[0].strip()
    if not host or any(ch.isspace() for ch in host):
        raise ValueError("ESP32 bridge must be a hostname or IP address")
    return host


@app.route("/api/infer", methods=["POST"])
def infer_endpoint():
    if "image" not in request.files or "ip" not in request.form:
        return jsonify({"ok": False, "message": "Missing image file or ESP32 hostname/IP address"}), 400

    image_file = request.files["image"]
    try:
        esp32_host = normalize_esp32_host(request.form["ip"])

        # Check the device before doing image inference work or sending the tensor.
        requests.get(f"http://{esp32_host}/status", timeout=3.0)

        float_values = preprocess_thermal_image(image_file.read())
        buf = struct.pack(f"{len(float_values)}f", *float_values)

        url = f"http://{esp32_host}/infer"
        resp = requests.post(
            url,
            data=buf,
            headers={"Content-Type": "application/octet-stream"},
            timeout=15.0
        )

        if resp.status_code != 200:
            return jsonify({
                "ok": False,
                "message": f"ESP32 returned HTTP {resp.status_code} from /infer: {resp.text[:300]}"
            }), 502

        try:
            data = resp.json()
        except ValueError:
            return jsonify({
                "ok": False,
                "message": "ESP32 returned a non-JSON response from /infer",
                "detail": resp.text[:300],
            }), 502
        return jsonify(data)

    except requests.exceptions.ConnectionError as e:
        return jsonify({
            "ok": False,
            "message": (
                f"ESP32 bridge '{locals().get('esp32_host', 'unknown')}' is unreachable. "
                "Verify the ESP32 serial log IP, connect both devices to the same Wi-Fi, "
                "or use http://neuraledge.local if mDNS is available."
            ),
            "detail": str(e),
        }), 502
    except requests.exceptions.Timeout:
        return jsonify({
            "ok": False,
            "message": (
                f"ESP32 bridge '{locals().get('esp32_host', 'unknown')}' timed out. "
                "The device may be offline, on another network, or blocked by Wi-Fi client isolation."
            ),
        }), 504
    except ValueError as e:
        return jsonify({"ok": False, "message": str(e)}), 400
    except Exception as e:
        return jsonify({"ok": False, "message": str(e)}), 500

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
