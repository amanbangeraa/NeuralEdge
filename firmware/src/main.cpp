// ============================================================
//  NeuralEdge ESP32 — Face Recognition Runtime
//  Boot: mount LittleFS, connect Wi-Fi, restore model, start HTTP
//        server, then run camera captures through runtime_manager.
// ============================================================

#include <Arduino.h>
#include <WiFi.h>
#include <ESPmDNS.h>
#include <LittleFS.h>
#include "esp_camera.h"

#include "config.h"
#include "http_server.h"
#include "ne_runtime/runtime_manager.h"
#include "model_descriptor.h"
#include "model_scratch.h"

#ifndef FACE_IMG_W
#define FACE_IMG_W 96
#endif

#ifndef FACE_IMG_H
#define FACE_IMG_H 96
#endif

#ifndef FACE_CONF_THRESHOLD
#define FACE_CONF_THRESHOLD 0.70f
#endif

#ifndef FACE_INFER_INTERVAL_MS
#define FACE_INFER_INTERVAL_MS 1500
#endif

#ifndef FACE_MAX_LABELS
#define FACE_MAX_LABELS 32
#endif

#ifndef FACE_LABEL_LEN
#define FACE_LABEL_LEN 24
#endif

#if defined(CAMERA_MODEL_AI_THINKER)
#define PWDN_GPIO_NUM     32
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27
#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5
#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22
#elif defined(CAMERA_MODEL_ESP32S3)
#define PWDN_GPIO_NUM     -1
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM     15
#define SIOD_GPIO_NUM      4
#define SIOC_GPIO_NUM      5
#define Y2_GPIO_NUM       11
#define Y3_GPIO_NUM        9
#define Y4_GPIO_NUM        8
#define Y5_GPIO_NUM       10
#define Y6_GPIO_NUM       12
#define Y7_GPIO_NUM       18
#define Y8_GPIO_NUM       17
#define Y9_GPIO_NUM       16
#define VSYNC_GPIO_NUM     6
#define HREF_GPIO_NUM      7
#define PCLK_GPIO_NUM     13
#else
#warning "No CAMERA_MODEL_* build flag selected; camera inference will be disabled."
#endif

static uint8_t* s_face_input = nullptr;
static char s_labels[FACE_MAX_LABELS][FACE_LABEL_LEN];
static int s_label_count = 0;
static bool s_camera_ready = false;
static uint32_t s_last_infer_ms = 0;

// -----------------------------------------------------------
// Wi-Fi connection helper
// -----------------------------------------------------------
static bool wifi_connect() {
    // Retry up to 3 times before falling back to AP mode.
    // Each attempt uses a fresh begin() call which avoids the
    // "Set status to INIT" mid-connect reset seen with a single long wait.
    for (int attempt = 1; attempt <= 3; attempt++) {
        Serial.printf("[WiFi] Connecting to %s (attempt %d/3)", WIFI_SSID, attempt);
        WiFi.disconnect(true);
        delay(100);
        WiFi.mode(WIFI_STA);
        WiFi.setHostname(MDNS_HOSTNAME);
        WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

        uint32_t t0 = millis();
        while (WiFi.status() != WL_CONNECTED) {
            if (millis() - t0 > WIFI_TIMEOUT_MS) {
                Serial.printf("\n[WiFi] Attempt %d timed out\n", attempt);
                break;
            }
            delay(500);
            Serial.print(".");
        }

        if (WiFi.status() == WL_CONNECTED) {
            Serial.printf("\n[WiFi] Connected — IP: %s  free_heap: %u B\n",
                          WiFi.localIP().toString().c_str(),
                          (unsigned)ESP.getFreeHeap());
            if (MDNS.begin(MDNS_HOSTNAME)) {
                MDNS.addService("http", "tcp", HTTP_PORT);
                Serial.printf("[mDNS] Device available at http://%s.local/\n", MDNS_HOSTNAME);
            } else {
                Serial.println("[mDNS] Startup failed — use the printed IP address");
            }
            return true;
        }
    }

    // All attempts failed — start fallback AP
    Serial.println("[WiFi] All attempts failed — starting AP mode");
    WiFi.disconnect(true);
    WiFi.mode(WIFI_AP);
    if (!WiFi.softAP(AP_SSID, AP_PASSWORD)) {
        Serial.println("[WiFi] FATAL: fallback AP could not be started");
        return false;
    }
    Serial.printf("[WiFi] AP ready — connect to '%s', then use http://%s/\n",
                  AP_SSID,
                  WiFi.softAPIP().toString().c_str());
    return false;
}

static bool camera_init_face() {
#if defined(CAMERA_MODEL_AI_THINKER) || defined(CAMERA_MODEL_ESP32S3)
    camera_config_t config{};
    config.ledc_channel = LEDC_CHANNEL_0;
    config.ledc_timer = LEDC_TIMER_0;
    config.pin_d0 = Y2_GPIO_NUM;
    config.pin_d1 = Y3_GPIO_NUM;
    config.pin_d2 = Y4_GPIO_NUM;
    config.pin_d3 = Y5_GPIO_NUM;
    config.pin_d4 = Y6_GPIO_NUM;
    config.pin_d5 = Y7_GPIO_NUM;
    config.pin_d6 = Y8_GPIO_NUM;
    config.pin_d7 = Y9_GPIO_NUM;
    config.pin_xclk = XCLK_GPIO_NUM;
    config.pin_pclk = PCLK_GPIO_NUM;
    config.pin_vsync = VSYNC_GPIO_NUM;
    config.pin_href = HREF_GPIO_NUM;
    config.pin_sccb_sda = SIOD_GPIO_NUM;
    config.pin_sccb_scl = SIOC_GPIO_NUM;
    config.pin_pwdn = PWDN_GPIO_NUM;
    config.pin_reset = RESET_GPIO_NUM;
    config.xclk_freq_hz = 20000000;
    config.pixel_format = PIXFORMAT_RGB565;
    config.frame_size = FRAMESIZE_QQVGA;  // 160 x 120, resized to FACE_IMG_W/H
    config.jpeg_quality = 12;
    config.fb_count = psramFound() ? 2 : 1;
    config.fb_location = psramFound() ? CAMERA_FB_IN_PSRAM : CAMERA_FB_IN_DRAM;
    config.grab_mode = CAMERA_GRAB_LATEST;

    esp_err_t err = esp_camera_init(&config);
    if (err != ESP_OK) {
        Serial.printf("[CAM] Init failed: 0x%x\n", err);
        return false;
    }

    s_face_input = static_cast<uint8_t*>(malloc(FACE_IMG_W * FACE_IMG_H * 3));
    if (!s_face_input) {
        Serial.println("[CAM] Input buffer allocation failed");
        esp_camera_deinit();
        return false;
    }

    sensor_t* sensor = esp_camera_sensor_get();
    if (sensor) {
        sensor->set_brightness(sensor, 0);
        sensor->set_contrast(sensor, 1);
        sensor->set_saturation(sensor, 0);
        sensor->set_framesize(sensor, FRAMESIZE_QQVGA);
    }

    Serial.println("[CAM] Camera ready (RGB565 QQVGA -> RGB888 96x96)");
    return true;
#else
    Serial.println("[CAM] Disabled. Build with CAMERA_MODEL_AI_THINKER or CAMERA_MODEL_ESP32S3.");
    return false;
#endif
}

static void trim_line(char* s) {
    size_t n = strlen(s);
    while (n > 0 && (s[n - 1] == '\n' || s[n - 1] == '\r' || s[n - 1] == ' ' || s[n - 1] == '\t')) {
        s[--n] = '\0';
    }
    char* p = s;
    while (*p == ' ' || *p == '\t') p++;
    if (p != s) memmove(s, p, strlen(p) + 1);
}

static bool load_face_labels() {
    s_label_count = 0;
    File f = LittleFS.open(LABELS_PATH, "r");
    if (!f) {
        Serial.printf("[LABELS] %s missing; class_id will be printed without names\n", LABELS_PATH);
        return false;
    }

    while (f.available() && s_label_count < FACE_MAX_LABELS) {
        String line = f.readStringUntil('\n');
        line.trim();
        if (line.length() == 0) continue;
        line.toCharArray(s_labels[s_label_count], FACE_LABEL_LEN);
        s_labels[s_label_count][FACE_LABEL_LEN - 1] = '\0';
        trim_line(s_labels[s_label_count]);
        if (strlen(s_labels[s_label_count]) > 0) s_label_count++;
    }
    f.close();

    Serial.printf("[LABELS] Loaded %d labels from %s\n", s_label_count, LABELS_PATH);
    return s_label_count > 0;
}

static const char* face_label_for(int class_id) {
    if (class_id >= 0 && class_id < s_label_count) return s_labels[class_id];
    return "unknown";
}

static inline void rgb565_to_rgb888(uint16_t px, uint8_t& r, uint8_t& g, uint8_t& b) {
    r = (uint8_t)(((px >> 11) & 0x1F) * 255 / 31);
    g = (uint8_t)(((px >> 5) & 0x3F) * 255 / 63);
    b = (uint8_t)((px & 0x1F) * 255 / 31);
}

static bool capture_face_input() {
    if (!s_camera_ready || !s_face_input) return false;

    camera_fb_t* fb = esp_camera_fb_get();
    if (!fb) {
        Serial.println("[CAM] Capture failed");
        return false;
    }

    bool ok = (fb->format == PIXFORMAT_RGB565 && fb->buf && fb->len >= (size_t)(fb->width * fb->height * 2));
    if (!ok) {
        Serial.printf("[CAM] Unexpected frame format=%d len=%u size=%ux%u\n",
                      fb->format, (unsigned)fb->len, fb->width, fb->height);
        esp_camera_fb_return(fb);
        return false;
    }

    const uint16_t* src = reinterpret_cast<const uint16_t*>(fb->buf);
    for (int y = 0; y < FACE_IMG_H; y++) {
        int sy = (y * fb->height) / FACE_IMG_H;
        for (int x = 0; x < FACE_IMG_W; x++) {
            int sx = (x * fb->width) / FACE_IMG_W;
            uint16_t px = src[sy * fb->width + sx];
            size_t dst = (size_t)(y * FACE_IMG_W + x) * 3;
            rgb565_to_rgb888(px, s_face_input[dst], s_face_input[dst + 1], s_face_input[dst + 2]);
        }
    }

    esp_camera_fb_return(fb);
    return true;
}

static void run_face_inference_once() {
    if (!runtime_manager_ready()) return;
    if (!capture_face_input()) return;

    RuntimeRunRequest req{s_face_input, (size_t)(FACE_IMG_W * FACE_IMG_H * 3)};
    InferenceResult r = runtime_manager_run(&req);
    if (!r.ok) {
        Serial.printf("[FACE] inference_failed message=\"%s\" backend=%s\n",
                      r.error_msg, runtime_manager_backend_name());
        return;
    }

    const char* label = face_label_for(r.class_id);
    const char* decision = (r.confidence >= FACE_CONF_THRESHOLD) ? label : "unknown";
    Serial.printf("[FACE] class_id=%d label=\"%s\" decision=\"%s\" confidence=%.3f latency_us=%u backend=%s\n",
                  r.class_id,
                  label,
                  decision,
                  r.confidence,
                  (unsigned)r.latency_us,
                  runtime_manager_backend_name());
}

// -----------------------------------------------------------
void setup() {
    Serial.begin(SERIAL_BAUD);
    delay(200);
    Serial.println("\n=== NeuralEdge ESP32 Face Recognition Firmware ===");

    // 1. Reserve the persistent model/graph scratch buffer FIRST, before
    // LittleFS/WiFi/HTTP allocate. Once the stack is up, the largest
    // contiguous free block drops to ~69 KB — below even the smallest model
    // (72,528 B) — so a per-select malloc can never succeed. Even
    // LittleFS.begin() fragments the heap enough to block a fixed 128 KB
    // reservation (measured: 214,856 B free but < 131,072 B contiguous), so
    // model_scratch_init() takes the largest available block itself. Fatal
    // if it can't even hold the largest catalog model: nothing can load.
    if (!model_scratch_init()) {
        Serial.println("[SYS] FATAL: model scratch reservation failed, halting");
        while (true) delay(1000);
    }

    // 2. File system
    if (!LittleFS.begin(true /*format on fail*/)) {
        Serial.println("[FS] FATAL: LittleFS mount failed");
        while (true) delay(1000);
    }
    Serial.println("[FS] LittleFS mounted");

    // 3. Wi-Fi (falls back to AP if credentials missing / timeout)
    const bool station_connected = wifi_connect();

    // 3. Camera and label metadata for the face-recognition loop.
    s_camera_ready = camera_init_face();
    load_face_labels();

    // 4. Inference engine — initialise all backends, then try to restore
    //    whatever was previously saved.
    //
    //    Priority order (T7 catalog-first boot):
    //      a) Catalog active id    — newest, fully-named multi-model entry
    //      b) FPGA descriptor      — legacy descriptor path (/model.json)
    //      c) Legacy /model.tflite — bare TFLite file without a catalog id
    //
    //    A failed catalog load must leave the device available for upload.
    //    An invalid/missing active id must not prevent legacy fallback.
    //    The face-label path (load_face_labels / face_label_for) is
    //    independent and must not be changed.
    runtime_manager_init();
    {
        bool model_restored = false;

        // (a) Try catalog-first restore
        char active_id[MODEL_ID_MAX_LEN] = "";
        if (runtime_manager_active_model_id(active_id, sizeof(active_id)) &&
            active_id[0] != '\0') {
            Serial.printf("[INF] Restoring catalog model '%s'\n", active_id);
            if (runtime_manager_model_select(active_id)) {
                Serial.println("[INF] Catalog model ready");
                model_restored = true;
            } else {
                Serial.println("[INF] Catalog restore failed — trying legacy fallback");
            }
        }

        // (b) FPGA descriptor fallback
        if (!model_restored && descriptor_exists()) {
            Serial.printf("[INF] Restoring FPGA descriptor from %s\n", DESCRIPTOR_PATH);
            if (runtime_manager_load_descriptor()) {
                Serial.println("[INF] FPGA model ready");
                model_restored = true;
            } else {
                Serial.println("[INF] Saved descriptor failed to load — awaiting upload");
            }
        }

        // (c) Legacy /model.tflite fallback
        if (!model_restored && LittleFS.exists(MODEL_PATH)) {
            Serial.printf("[INF] Restoring saved TFLite model from %s\n", MODEL_PATH);
            if (runtime_manager_load_model(MODEL_PATH)) {
                Serial.println("[INF] Model ready");
                model_restored = true;
            } else {
                Serial.println("[INF] Saved model failed to load — will await new upload");
            }
        }

        if (!model_restored) {
            Serial.println("[INF] No saved model — awaiting upload");
        }
    }

    // 5. HTTP server
    Serial.printf("[SYS] Free heap before HTTP init: %u B\n", (unsigned)ESP.getFreeHeap());
    http_server_start();
    const IPAddress server_ip = station_connected ? WiFi.localIP() : WiFi.softAPIP();
    Serial.printf("[HTTP] Server ready: http://%s/\n", server_ip.toString().c_str());
    if (station_connected) {
        Serial.printf("[HTTP] Stable hostname: http://%s.local/\n", MDNS_HOSTNAME);
    }
    Serial.println("=================================");
}

void loop() {
    // HTTP server is handled via AsyncWebServer callbacks. The camera loop
    // opportunistically runs only when a runtime model is ready.
    const uint32_t now = millis();
    if (s_camera_ready && runtime_manager_ready() && (now - s_last_infer_ms) >= FACE_INFER_INTERVAL_MS) {
        s_last_infer_ms = now;
        run_face_inference_once();
    }
    delay(10);
}
