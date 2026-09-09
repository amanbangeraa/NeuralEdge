// ============================================================
//  NeuralEdge ESP32 — http_server.cpp
//  AsyncWebServer with REST endpoints + HTML dashboard.
// ============================================================

#include "http_server.h"
#include "config.h"
#include "model_descriptor.h"
#include "ne_api/sdk_api.h"
#include "ne_device/device_status.h"
#include "ne_device/model_store.h"
#include "ne_runtime/runtime_manager.h"

#include <Arduino.h>
#include <LittleFS.h>
#include <ESPAsyncWebServer.h>   // me-no-dev/ESPAsyncWebServer
#include <ArduinoJson.h>         // bblanchon/ArduinoJson v7

static AsyncWebServer server(HTTP_PORT);

// -----------------------------------------------------------
// Embedded HTML dashboard (stored in flash via PROGMEM)
// -----------------------------------------------------------
static const char DASHBOARD_HTML[] PROGMEM = R"rawhtml(
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>NeuralEdge Dashboard</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: system-ui, sans-serif; background: #0f1117; color: #e2e8f0; padding: 24px; }
  h1  { font-size: 1.4rem; font-weight: 600; margin-bottom: 4px; color: #7dd3fc; }
  p.sub { font-size: .85rem; color: #64748b; margin-bottom: 24px; }
  .card { background: #1e2433; border: 1px solid #2d3748; border-radius: 10px;
          padding: 20px; margin-bottom: 16px; }
  .card h2 { font-size: .95rem; font-weight: 600; margin-bottom: 12px; color: #94a3b8; }
  button { background: #3b82f6; color: #fff; border: none; border-radius: 6px;
           padding: 8px 18px; cursor: pointer; font-size: .88rem; }
  button:hover { background: #2563eb; }
  button.danger { background: #ef4444; }
  button.danger:hover { background: #dc2626; }
  button.secondary { background: #475569; }
  button.secondary:hover { background: #334155; }
  input[type=file], input[type=text] { color: #94a3b8; font-size: .88rem;
    background: #111827; border: 1px solid #374151; border-radius: 6px;
    padding: 6px 10px; }
  input[type=text] { width: 100%; margin-bottom: 6px; }
  textarea { width: 100%; background: #111827; border: 1px solid #374151;
             border-radius: 6px; color: #86efac; font-family: monospace;
             font-size: .8rem; padding: 10px; resize: vertical; }
  #status-dot { display: inline-block; width: 10px; height: 10px;
                border-radius: 50%; margin-right: 6px; background: #64748b; }
  #status-dot.ready { background: #22c55e; }
  .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
  .model-list { margin-top: 8px; }
  .model-item { display: flex; align-items: center; gap: 8px; padding: 8px 10px;
                background: #111827; border-radius: 6px; margin-bottom: 6px;
                border: 1px solid #2d3748; }
  .model-item.active { border-color: #22c55e; }
  .model-id { font-family: monospace; font-size: .82rem; color: #7dd3fc; flex: 1; }
  .model-size { font-size: .78rem; color: #64748b; min-width: 64px; text-align: right; }
  .active-badge { background: #166534; color: #86efac; border-radius: 4px;
                  padding: 2px 8px; font-size: .72rem; }
  label { font-size: .82rem; color: #94a3b8; display: block; margin-bottom: 4px; }
</style>
</head>
<body>
<h1>⚡ NeuralEdge ESP32</h1>
<p class="sub">On-device ML inference firmware</p>

<div class="card">
  <h2>Device status</h2>
  <p><span id="status-dot"></span><span id="status-text">Checking…</span></p>
  <p id="model-info" style="margin-top:8px;font-size:.82rem;color:#64748b"></p>
  <p id="active-id" style="margin-top:4px;font-size:.78rem;color:#475569"></p>
</div>

<div class="card">
  <h2>Model catalog <span id="model-count" style="color:#475569;font-weight:400"></span></h2>
  <div class="model-list" id="model-list"><p style="color:#475569;font-size:.82rem">Loading…</p></div>
  <div class="row" style="margin-top:10px">
    <button class="secondary" onclick="fetchCatalog()">Refresh</button>
  </div>
</div>

<div class="card">
  <h2>Upload model</h2>
  <p style="font-size:.78rem;color:#64748b;margin-bottom:8px">
    FPGA backend: POST a descriptor JSON (application/json) to /upload.<br>
    TFLite backend: upload a .tflite file below.
  </p>
  <label for="model-id-input">Model ID (optional — leave blank for legacy default-tflite)</label>
  <input type="text" id="model-id-input" placeholder="e.g. iris-species">
  <label for="labels-input">Labels (optional — one per line)</label>
  <textarea id="labels-input" rows="3" placeholder="setosa&#10;versicolor&#10;virginica"></textarea>
  <div class="row" style="margin-top:8px">
    <input type="file" id="model-file" accept=".tflite">
    <button onclick="uploadModel()">Upload .tflite</button>
  </div>
  <div id="upload-result" style="margin-top:10px;font-size:.82rem;color:#86efac"></div>
</div>

<div class="card">
  <h2>Run inference</h2>
  <p style="font-size:.82rem;color:#64748b;margin-bottom:8px">
    Paste comma-separated float values matching the model's input shape.
  </p>
  <textarea id="infer-input" rows="3"
    placeholder="e.g. 0.1, 0.5, 0.2, 0.8, ..."></textarea>
  <div class="row" style="margin-top:10px">
    <button onclick="runInference()">Infer</button>
    <button class="danger" onclick="deleteModel()">Delete active model</button>
  </div>
  <textarea id="infer-output" rows="6" style="margin-top:12px"
    placeholder="Result will appear here…" readonly></textarea>
</div>

<script>
async function fetchStatus() {
  try {
    const r = await fetch('/status');
    const j = await r.json();
    const dot  = document.getElementById('status-dot');
    const txt  = document.getElementById('status-text');
    const info = document.getElementById('model-info');
    const aid  = document.getElementById('active-id');
    if (j.model_ready) {
      dot.className = 'ready';
      const backend = j.active_backend || '?';
      const fpga = (j.fpga_link === true) ? ' | FPGA link: up' : '';
      txt.textContent = 'Model ready (' + backend + ' backend)';
      info.textContent = (j.model_info || '') + fpga;
    } else {
      dot.className = '';
      txt.textContent = 'No model loaded';
      info.textContent = '';
    }
    const mid = j.active_model_id;
    aid.textContent = mid ? ('Active model: ' + mid + ' | Catalog: ' + (j.model_count || 0) + ' model(s)') : '';
  } catch(e) { console.error(e); }
}

async function fetchCatalog() {
  try {
    const r = await fetch('/models');
    const j = await r.json();
    const list = document.getElementById('model-list');
    const cnt  = document.getElementById('model-count');
    const models = j.models || [];
    cnt.textContent = '(' + models.length + ')';
    if (models.length === 0) {
      list.innerHTML = '<p style="color:#475569;font-size:.82rem">No models stored.</p>';
      return;
    }
    const activeId = j.active_model_id || '';
    list.innerHTML = models.map(m => {
      const isActive = m.id === activeId;
      const badge = isActive ? '<span class="active-badge">active</span>' : '';
      const sz = m.size ? (m.size > 1024 ? (m.size/1024).toFixed(1)+' KB' : m.size+' B') : '—';
      const lbls = (m.labels && m.labels.length) ? m.labels.slice(0,5).join(', ')+(m.labels.length>5?'…':'') : '';
      return `<div class="model-item${isActive?' active':''}">
        <span class="model-id">${m.id}</span>
        ${badge}
        <span class="model-size">${sz}</span>
        <button class="secondary" style="padding:4px 10px;font-size:.78rem" onclick="selectModel('${m.id}')">Select</button>
        <button class="danger" style="padding:4px 10px;font-size:.78rem" onclick="deleteModelById('${m.id}')">Delete</button>
      </div>`;
    }).join('');
  } catch(e) { console.error(e); }
}

async function selectModel(id) {
  try {
    const fd = new FormData();
    fd.append('model_id', id);
    const r = await fetch('/models/select', { method: 'POST', body: fd });
    const j = await r.json();
    document.getElementById('upload-result').textContent =
      j.ok ? ('Selected: ' + id) : ('Select failed: ' + (j.message || ''));
    document.getElementById('upload-result').style.color = j.ok ? '#86efac' : '#f87171';
    fetchStatus(); fetchCatalog();
  } catch(e) { document.getElementById('upload-result').textContent = e.toString(); }
}

async function deleteModelById(id) {
  if (!confirm('Delete model ' + id + '?')) return;
  try {
    const r = await fetch('/models/' + id, { method: 'DELETE' });
    const j = await r.json();
    document.getElementById('upload-result').textContent =
      j.ok ? ('Deleted: ' + id) : ('Delete failed: ' + (j.message || ''));
    document.getElementById('upload-result').style.color = j.ok ? '#86efac' : '#f87171';
    fetchStatus(); fetchCatalog();
  } catch(e) { document.getElementById('upload-result').textContent = e.toString(); }
}

async function uploadModel() {
  const f = document.getElementById('model-file').files[0];
  if (!f) return alert('Select a .tflite file first');
  const modelId = document.getElementById('model-id-input').value.trim();
  const labels  = document.getElementById('labels-input').value.trim();
  const fd = new FormData();
  fd.append('model', f, f.name);
  if (modelId) fd.append('model_id', modelId);
  if (labels)  fd.append('labels', labels);
  const el = document.getElementById('upload-result');
  el.textContent = 'Uploading…';
  try {
    const r  = await fetch('/upload', { method: 'POST', body: fd });
    const j  = await r.json();
    el.textContent = j.message || (j.ok ? 'Done' : 'Error');
    el.style.color = j.ok ? '#86efac' : '#f87171';
    fetchStatus(); fetchCatalog();
  } catch(e) { el.textContent = e.toString(); }
}

async function runInference() {
  const raw = document.getElementById('infer-input').value.trim();
  const out = document.getElementById('infer-output');
  if (!raw) { out.value = 'Paste input values above.'; return; }
  const vals = raw.split(',').map(v => parseFloat(v.trim()));
  if (vals.some(isNaN)) { out.value = 'Invalid numbers in input.'; return; }
  const buf = new Float32Array(vals).buffer;
  out.value = 'Running…';
  try {
    const r = await fetch('/infer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: buf
    });
    const j = await r.json();
    out.value = JSON.stringify(j, null, 2);
  } catch(e) { out.value = e.toString(); }
}

async function deleteModel() {
  if (!confirm('Delete the active model?')) return;
  const r = await fetch('/model', { method: 'DELETE' });
  const j = await r.json();
  document.getElementById('upload-result').textContent = j.message;
  fetchStatus(); fetchCatalog();
}

fetchStatus();
fetchCatalog();
setInterval(fetchStatus, 5000);
setInterval(fetchCatalog, 10000);
</script>
</body>
</html>
)rawhtml";

// -----------------------------------------------------------
// Helpers
// -----------------------------------------------------------
static void sendJson(AsyncWebServerRequest* req, int code,
                     const char* body) {
    req->send(code, "application/json", body);
}

// -----------------------------------------------------------
// GET /
// -----------------------------------------------------------
static void handle_root(AsyncWebServerRequest* req) {
    req->send_P(200, "text/html", DASHBOARD_HTML);
}

// -----------------------------------------------------------
// GET /status
// -----------------------------------------------------------
static void handle_status(AsyncWebServerRequest* req) {
    DeviceStatusSnapshot status{};
    device_status_read(&status);

    char active_id[MODEL_ID_MAX_LEN] = "";
    runtime_manager_active_model_id(active_id, sizeof(active_id));

    // Heap-backed: ModelCatalog is ~4.4 KB; the async-handler task stack is
    // only 8 KB.
    ModelCatalog* cat = (ModelCatalog*)malloc(sizeof(ModelCatalog));
    uint16_t model_count = 0;
    if (cat) {
        if (model_store_catalog_load(cat)) model_count = cat->count;
        free(cat);
    }

    StaticJsonDocument<512> doc;
    doc["ok"]             = status.ok;
    doc["model_ready"]    = status.model_ready;
    doc["model_info"]     = status.model_info;
    doc["active_backend"] = status.active_backend;
    doc["fpga_link"]      = status.fpga_link;
    doc["free_heap"]      = (int)status.free_heap;
    doc["uptime_s"]       = (int)status.uptime_s;
    // T5-FW catalog metadata
    doc["active_model_id"] = active_id[0] ? active_id : nullptr;
    doc["model_count"]     = (int)model_count;

    char buf[512];
    serializeJson(doc, buf);
    sendJson(req, 200, buf);
}

// -----------------------------------------------------------
// DELETE /model
// -----------------------------------------------------------
static void handle_delete_model(AsyncWebServerRequest* req) {
    runtime_manager_remove_active_model();
    sendJson(req, 200, R"({"ok":true,"message":"Model deleted"})");
}

// -----------------------------------------------------------
// POST /upload  — multipart .tflite upload  (T5-FW catalog-aware)
// -----------------------------------------------------------
// Accepts optional multipart fields:
//   model_id — catalog id; defaults to MODEL_STORE_LEGACY_ID (legacy path)
//   labels   — newline-separated label strings stored as catalog sidecar
//
// When model_id is omitted or equals MODEL_STORE_LEGACY_ID the file is
// written to MODEL_PATH (/model.tflite) for backward compatibility and
// also upserted into the catalog as "default-tflite".
//
// Storage limits are enforced by model_store_import_file(); the handler
// streams multipart chunks directly into a LittleFS temp file so a multi-MB
// model never has to fit in RAM (the esp32dev has ~90 KB free heap and no
// PSRAM). On completion the temp file is adopted into the catalog.

#define UPLOAD_TMP_PATH "/models/upload.tmp"

static File         s_upload_file;           // LittleFS handle during stream
static size_t       s_upload_len    = 0;
static char         s_upload_id[MODEL_ID_MAX_LEN] = "";
static char         s_upload_labels[512]          = "";  // raw label text from form
static bool         s_upload_labels_set           = false;
static bool         s_upload_active  = false;  // multipart file stream in progress
static bool         s_upload_failed  = false;  // stream aborted; request handler reports it
static char         s_upload_err[96] = "";     // deferred error body for failed streams

static void handle_upload_file(AsyncWebServerRequest* req,
                                const String& filename,
                                size_t index,
                                uint8_t* data,
                                size_t len,
                                bool final) {
    (void)filename;
    if (index == 0) {
        Serial.printf("[HTTP] Upload start: %s\n", filename.c_str());
        s_upload_len = 0;
        s_upload_labels_set = false;
        s_upload_labels[0] = '\0';
        s_upload_id[0] = '\0';
        s_upload_failed = false;
        s_upload_err[0] = '\0';
        s_upload_active = true;

        // Best-effort capture of model_id/labels here. The final request
        // handler (handle_upload) re-reads them after the ENTIRE multipart
        // body is parsed, because SDK/dashboard clients place these fields
        // AFTER the file part — they are not available yet at index==0.
        if (req->hasParam("model_id", true)) {
            const String& mid = req->getParam("model_id", true)->value();
            strncpy(s_upload_id, mid.c_str(), MODEL_ID_MAX_LEN - 1);
            s_upload_id[MODEL_ID_MAX_LEN - 1] = '\0';
        }
        if (req->hasParam("labels", true)) {
            const String& lbl = req->getParam("labels", true)->value();
            strncpy(s_upload_labels, lbl.c_str(), sizeof(s_upload_labels) - 1);
            s_upload_labels[sizeof(s_upload_labels) - 1] = '\0';
            s_upload_labels_set = true;
        }

        // Open the temp file for streaming (LittleFS dir must exist).
        if (!LittleFS.exists(MODEL_DIR) && !LittleFS.mkdir(MODEL_DIR)) {
            Serial.println("[HTTP] upload: mkdir /models failed");
            s_upload_failed = true;
            strncpy(s_upload_err,
                    R"({"ok":false,"message":"Storage not ready"})",
                    sizeof(s_upload_err) - 1);
            return;
        }
        s_upload_file = LittleFS.open(UPLOAD_TMP_PATH, "w");
        if (!s_upload_file) {
            Serial.println("[HTTP] upload: open temp file failed");
            s_upload_failed = true;
            strncpy(s_upload_err,
                    R"({"ok":false,"message":"Storage not ready"})",
                    sizeof(s_upload_err) - 1);
            return;
        }
    }

    // Stream this chunk to disk.
    if (s_upload_file && data && len > 0) {
        if (s_upload_file.write(data, len) != len) {
            Serial.println("[HTTP] upload: short write");
            s_upload_file.close();
            s_upload_file = File();
            LittleFS.remove(UPLOAD_TMP_PATH);
            s_upload_failed = true;
            strncpy(s_upload_err,
                    R"({"ok":false,"message":"Write failed"})",
                    sizeof(s_upload_err) - 1);
            return;
        }
        s_upload_len += len;
    }

    if (final) {
        if (s_upload_file) {
            s_upload_file.close();
            s_upload_file = File();
        }
        // Response is deferred to handle_upload (the final request handler),
        // which runs after the entire multipart body — including any
        // model_id/labels fields placed after the file part — has been parsed.
    }
}

// File-scope buffer for accumulating the descriptor JSON body across
// onRequestBody callbacks. Requests are processed sequentially on the
// async event loop, so a single static buffer is safe.
static char   g_descriptor_buf[DESCRIPTOR_MAX_BYTES + 1];
static size_t g_descriptor_len = 0;

static void handle_upload(AsyncWebServerRequest* req) {
    // JSON descriptor uploads: body accumulated by handle_descriptor_body.
    if (req->contentType().equalsIgnoreCase("application/json")) {
        g_descriptor_buf[g_descriptor_len] = '\0';

        if (g_descriptor_len == 0 ||
            g_descriptor_len > DESCRIPTOR_MAX_BYTES) {
            sendJson(req, 400,
                     R"({"ok":false,"message":"Descriptor size out of range"})");
            return;
        }

        bool ok = runtime_manager_install_descriptor(g_descriptor_buf,
                                                     g_descriptor_len);
        if (ok) {
            StaticJsonDocument<256> doc;
            doc["ok"]         = true;
            doc["message"]    = "FPGA descriptor loaded";
            doc["backend"]    = "fpga";
            doc["model_info"] = runtime_manager_model_info();
            char buf[256];
            serializeJson(doc, buf);
            sendJson(req, 200, buf);
        } else {
            sendJson(req, 422,
                     R"JSON({"ok":false,"message":"Invalid descriptor — check JSON schema (name, input_size, input_scale, input_zero_point, num_classes, labels)"})JSON");
        }
        return;
    }

    // Multipart .tflite uploads: the file was streamed to UPLOAD_TMP_PATH.
    // The response is sent HERE (the final request handler), which runs after
    // the entire multipart body — including model_id/labels fields that may
    // follow the file part — has been parsed.
    if (s_upload_failed) {
        s_upload_failed = false;
        s_upload_active = false;
        sendJson(req, 500, s_upload_err[0] ? s_upload_err
                          : R"({"ok":false,"message":"Upload failed"})");
        return;
    }
    if (!s_upload_active) {
        sendJson(req, 400, R"({"ok":false,"message":"No file received"})");
        return;
    }
    s_upload_active = false;

    // Re-resolve model_id/labels now that all multipart parts are available.
    if (req->hasParam("model_id", true)) {
        const String& mid = req->getParam("model_id", true)->value();
        strncpy(s_upload_id, mid.c_str(), MODEL_ID_MAX_LEN - 1);
        s_upload_id[MODEL_ID_MAX_LEN - 1] = '\0';
    }
    if (req->hasParam("labels", true)) {
        const String& lbl = req->getParam("labels", true)->value();
        strncpy(s_upload_labels, lbl.c_str(), sizeof(s_upload_labels) - 1);
        s_upload_labels[sizeof(s_upload_labels) - 1] = '\0';
        s_upload_labels_set = true;
    }

    const size_t total = s_upload_len;
    Serial.printf("[HTTP] Upload complete: %u bytes, id='%s'\n",
                  (unsigned)total, s_upload_id[0] ? s_upload_id : "(legacy)");

    if (total == 0 || total > MODEL_MAX_BYTES) {
        LittleFS.remove(UPLOAD_TMP_PATH);
        sendJson(req, 400,
                 R"({"ok":false,"message":"File size out of range"})");
        return;
    }

    // Use legacy path when no model_id supplied
    const char* use_id = (s_upload_id[0] != '\0')
                         ? s_upload_id
                         : MODEL_STORE_LEGACY_ID;

    ModelCatalogEntry out_entry{};
    bool saved = model_store_import_file(use_id, UPLOAD_TMP_PATH, total,
                                         &out_entry);
    // import_file renames the temp into place on success; on failure the
    // temp is gone, so only clean up when it still exists.
    if (LittleFS.exists(UPLOAD_TMP_PATH)) LittleFS.remove(UPLOAD_TMP_PATH);

    if (!saved) {
        sendJson(req, 422,
                 R"({"ok":false,"message":"Model save failed — check id, size, and storage budget"})");
        return;
    }

    // Persist optional labels sidecar
    if (s_upload_labels_set && s_upload_labels[0]) {
        model_store_save_labels(use_id, s_upload_labels,
                                strlen(s_upload_labels));
    }

    // Load/select the newly saved model to make it active immediately
    bool loaded = runtime_manager_model_select(use_id);
    if (!loaded && strcmp(use_id, MODEL_STORE_LEGACY_ID) == 0) {
        loaded = runtime_manager_load_model(MODEL_PATH);
    }

    char active_id[MODEL_ID_MAX_LEN] = "";
    runtime_manager_active_model_id(active_id, sizeof(active_id));

    StaticJsonDocument<384> doc;
    doc["ok"]              = true;
    doc["message"]         = loaded ? "Model loaded successfully" : "Model saved (load pending)";
    doc["model_id"]        = use_id;
    doc["active_model_id"] = active_id[0] ? active_id : nullptr;
    doc["model_info"]      = runtime_manager_model_info();
    doc["backend"]         = runtime_manager_backend_name();
    doc["size_bytes"]      = (int)total;

    char buf[384];
    serializeJson(doc, buf);
    sendJson(req, 200, buf);
}

// -----------------------------------------------------------
// POST /infer  — raw binary tensor body
//
//   • TFLite backend: passes bytes straight to the model. For the face
//     workflow this is a raw uint8 RGB tensor: 96 * 96 * 3 = 27648 B.
//   • FPGA backend: still accepts descriptor-defined float32 input and
//     quantizes each value to uint8 before streaming to the FPGA.
//
// Same ESPAsyncWebServer lifecycle pattern as /upload: the body
// handler accumulates chunks; the final handler (handle_infer)
// runs inference and sends the response.
// -----------------------------------------------------------

#define INFER_BODY_MAX_BYTES SDK_RUN_BODY_MAX_BYTES

static uint8_t g_infer_buf[INFER_BODY_MAX_BYTES];
static size_t  g_infer_len = 0;

// Body handler: accumulates chunks into g_infer_buf.
static void handle_infer_body(AsyncWebServerRequest* req,
                               uint8_t* data,
                               size_t len,
                               size_t index,
                               size_t total) {
    (void)req; (void)total;
    if (index == 0)
        g_infer_len = 0;
    if (g_infer_len + len > INFER_BODY_MAX_BYTES)
        return;  // too large; handle_infer will reject
    memcpy(g_infer_buf + g_infer_len, data, len);
    g_infer_len += len;
}

// Final handler: runs inference on the accumulated body and sends
// the response.
static void handle_infer(AsyncWebServerRequest* req) {
    if (g_infer_len == 0 || g_infer_len > INFER_BODY_MAX_BYTES) {
        sendJson(req, 400,
                 R"({"ok":false,"message":"Input size out of range"})");
        return;
    }

    if (!runtime_manager_ready()) {
        const char* backend = runtime_manager_backend_name();
        const bool fpga_unavailable =
            strcmp(backend, "fpga") == 0 ||
            strcmp(backend, "fpga_offload") == 0;
        sendJson(req, 503,
                 fpga_unavailable
                     ? R"({"ok":false,"message":"FPGA unavailable"})"
                     : R"({"ok":false,"message":"No model loaded"})");
        return;
    }

    RuntimeRunRequest run_req{g_infer_buf, g_infer_len};
    InferenceResult r = runtime_manager_run(&run_req);

    StaticJsonDocument<512> doc;
    doc["ok"]         = r.ok;
    doc["latency_us"] = (int)r.latency_us;
    doc["backend"]    = runtime_manager_backend_name();

    if (r.ok) {
        doc["class_id"]   = r.class_id;
        doc["label"]      = r.label;
        // confidence/raw_outputs are only populated by the TFLite
        // backend; the FPGA backend returns a bare class index.
        if (r.num_outputs > 0) {
            doc["confidence"] = r.confidence;
            JsonArray arr = doc.createNestedArray("raw_outputs");
            for (size_t i = 0; i < r.num_outputs && i < 64; i++)
                arr.add(r.raw_outputs[i]);
        }

        // Also mirror successful inference responses to serial so Studio's
        // Model Console can display HTTP-triggered inference output.
        Serial.printf("[NE:INFER] ok=1 label=\"%s\" class_id=%d confidence=%.6f latency_us=%u backend=%s\n",
                      r.label,
                      r.class_id,
                      r.confidence,
                      (unsigned)r.latency_us,
                      runtime_manager_backend_name());
    } else {
        doc["message"] = r.error_msg;
        Serial.printf("[NE:INFER] ok=0 message=\"%s\" latency_us=%u backend=%s\n",
                      r.error_msg,
                      (unsigned)r.latency_us,
                      runtime_manager_backend_name());
    }

    char buf[512];
    serializeJson(doc, buf);
    sendJson(req, r.ok ? 200 : 400, buf);
}

// -----------------------------------------------------------
// POST /upload  (descriptor JSON variant)
//
// When the request body is application/json, we treat it as an
// FPGA model descriptor: parse + persist it to LittleFS and
// activate the FPGA backend. This is the "load your model" path
// for the FPGA accelerator (weights stay baked in the bitstream;
// the descriptor only carries input/quantization/label metadata).
//
// IMPORTANT (ESPAsyncWebServer lifecycle): the response MUST be
// sent from the final handler (handle_upload), NOT from the
// onRequestBody callback. If onRequestBody sends a response, the
// final handler still runs afterward; if it returns without
// sending one, ESPAsyncWebServer emits "501 Handler did not
// handle the request", clobbering the earlier response. So we
// accumulate the body here and defer the response to handle_upload.
// -----------------------------------------------------------

// Called from onRequestBody for each chunk of a JSON descriptor upload.
// Accumulates into g_descriptor_buf; the response is sent later by
// handle_upload (the final handler).
static void handle_descriptor_body(AsyncWebServerRequest* req,
                                    uint8_t* data,
                                    size_t len,
                                    size_t index,
                                    size_t total) {
    (void)req; (void)total;
    // Reset accumulator on the first chunk of a new request.
    if (index == 0)
        g_descriptor_len = 0;

    // Bounds check: if the body exceeds our buffer, stop accumulating.
    // handle_upload will see g_descriptor_len != total and reject.
    if (g_descriptor_len + len > DESCRIPTOR_MAX_BYTES)
        return;

    memcpy(g_descriptor_buf + g_descriptor_len, data, len);
    g_descriptor_len += len;
}

// -----------------------------------------------------------
// GET /models  — catalog listing (T5-FW)
// -----------------------------------------------------------
static void handle_get_models(AsyncWebServerRequest* req) {
    // Heap-backed: 8 entries * ~550 B = 4.4 KB on an 8 KB handler stack.
    ModelCatalogEntry* entries = (ModelCatalogEntry*)malloc(
        MODEL_CATALOG_MAX_MODELS * sizeof(ModelCatalogEntry));
    if (!entries) {
        sendJson(req, 500, R"({"ok":false,"message":"OOM listing models"})");
        return;
    }
    size_t count = runtime_manager_models_list(entries, MODEL_CATALOG_MAX_MODELS);

    char active_id[MODEL_ID_MAX_LEN] = "";
    runtime_manager_active_model_id(active_id, sizeof(active_id));

    JsonDocument doc;
    doc["ok"]              = true;
    doc["count"]           = (int)count;
    doc["active_model_id"] = active_id[0] ? active_id : nullptr;
    JsonArray arr = doc["models"].to<JsonArray>();
    for (size_t i = 0; i < count; ++i) {
        const ModelCatalogEntry& e = entries[i];
        JsonObject m = arr.add<JsonObject>();
        m["id"]     = e.id;
        m["name"]   = e.name;
        m["file"]   = e.file;
        m["size"]   = (int)e.size;
        m["loaded"] = (active_id[0] && strcmp(active_id, e.id) == 0 &&
                       runtime_manager_ready());
        JsonArray lbls = m["labels"].to<JsonArray>();
        for (uint16_t j = 0; j < e.num_labels; ++j) lbls.add(e.labels[j]);
    }

    char buf[1536];
    serializeJson(doc, buf, sizeof(buf));
    free(entries);
    sendJson(req, 200, buf);
}

// -----------------------------------------------------------
// POST /models/select  — select an active catalog model (T5-FW)
// -----------------------------------------------------------
static char   s_http_select_buf[MODEL_ID_MAX_LEN + 64];
static size_t s_http_select_len = 0;

static void handle_select_body_http(AsyncWebServerRequest* req,
                                     uint8_t* data,
                                     size_t len,
                                     size_t index,
                                     size_t /*total*/) {
    (void)req;
    if (index == 0) s_http_select_len = 0;
    const size_t cap = sizeof(s_http_select_buf) - 1;
    if (s_http_select_len + len > cap) return;
    memcpy(s_http_select_buf + s_http_select_len, data, len);
    s_http_select_len += len;
    s_http_select_buf[s_http_select_len] = '\0';
}

static void handle_post_models_select(AsyncWebServerRequest* req) {
    const char* model_id = nullptr;
    String mid_str;

    if (req->hasParam("model_id", true)) {
        mid_str = req->getParam("model_id", true)->value();
        model_id = mid_str.c_str();
    } else if (req->hasParam("model_id")) {
        mid_str = req->getParam("model_id")->value();
        model_id = mid_str.c_str();
    } else if (s_http_select_len > 0) {
        // Try JSON body
        JsonDocument jbody;
        if (!deserializeJson(jbody, s_http_select_buf, s_http_select_len)) {
            const char* jid = jbody["model_id"] | "";
            if (jid && jid[0]) { mid_str = jid; model_id = mid_str.c_str(); }
        }
    }

    if (!model_id || model_id[0] == '\0') {
        sendJson(req, 400, R"({"ok":false,"message":"model_id required"})");
        return;
    }

    bool ok = runtime_manager_model_select(model_id);
    char active_id[MODEL_ID_MAX_LEN] = "";
    runtime_manager_active_model_id(active_id, sizeof(active_id));

    JsonDocument doc;
    doc["ok"]              = ok;
    doc["model_id"]        = model_id;
    doc["active_model_id"] = active_id[0] ? active_id : nullptr;
    doc["backend"]         = runtime_manager_backend_name();
    doc["model_info"]      = runtime_manager_model_info();
    if (!ok) doc["message"] = "Model not found or load failed";
    char buf[256];
    serializeJson(doc, buf);
    sendJson(req, ok ? 200 : 422, buf);
}

// -----------------------------------------------------------
// DELETE /models/<id>  — remove a catalog model by id (T5-FW)
// -----------------------------------------------------------
static void handle_delete_model_by_id(AsyncWebServerRequest* req) {
    const String& id_str = req->pathArg(0);
    const char* model_id = id_str.c_str();

    if (!model_id || model_id[0] == '\0') {
        sendJson(req, 400, R"({"ok":false,"message":"model_id required in path"})");
        return;
    }

    // If the model to delete is currently active, reset runtime first
    char active_id[MODEL_ID_MAX_LEN] = "";
    runtime_manager_active_model_id(active_id, sizeof(active_id));
    if (active_id[0] && strcmp(active_id, model_id) == 0) {
        runtime_manager_remove_active_model();
    }

    bool ok = model_store_remove(model_id);
    if (!ok) {
        sendJson(req, 404, R"({"ok":false,"message":"Model not found"})");
        return;
    }

    JsonDocument doc;
    doc["ok"]       = true;
    doc["message"]  = "Model deleted";
    doc["model_id"] = model_id;
    char buf[128];
    serializeJson(doc, buf);
    sendJson(req, 200, buf);
}

// -----------------------------------------------------------
void http_server_start() {
    server.on("/",       HTTP_GET,    handle_root);
    server.on("/status", HTTP_GET,    handle_status);
    server.on("/model",  HTTP_DELETE, handle_delete_model);

    // T5-FW catalog routes
    server.on("/models",        HTTP_GET,    handle_get_models);
    server.on("/models/select", HTTP_POST,
              handle_post_models_select, nullptr, handle_select_body_http);
    server.on("^\\/models\\/(.+)$", HTTP_DELETE, handle_delete_model_by_id);

    // Upload endpoint: pass the request handler, file (multipart) handler,
    // AND the body handler. The body handler fires for non-multipart
    // bodies (e.g. application/json descriptor uploads); the file handler
    // fires for multipart .tflite uploads. The request handler (final
    // handler) sends the response in both cases.
    server.on("/upload", HTTP_POST,
              handle_upload,            // final handler — sends response
              handle_upload_file,       // multipart upload handler
              handle_descriptor_body);   // raw body handler (JSON descriptor)

    // Inference endpoint: same pattern as /upload — register a final
    // handler (sends response) and a body handler (accumulates input).
    server.on("/infer", HTTP_POST,
              handle_infer,             // final handler — runs inference, sends response
              nullptr,                  // no multipart upload handler
              handle_infer_body);       // raw body handler (float32 input)

    sdk_api_register_routes(server);

    // 404
    server.onNotFound([](AsyncWebServerRequest* req) {
        sendJson(req, 404, R"({"ok":false,"message":"Not found"})");
    });

    server.begin();
}
