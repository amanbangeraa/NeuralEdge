# NeuralEdge — Consolidated Debug / Engineering Notes

> This file replaces the previous per-topic READMEs and status/plan markdown docs
> (project README, execution/linux progress notes, model-catalog implementation
> status, multi-model NPU stage-1 plan, placement debug report, etc.). It is the
> single entry point for architecture, implementation status, remaining gaps, and
> the verification/test plan.

---

## 1. High-Level Architecture

NeuralEdge is an **embedded edge-AI stack** with three compute targets and four
client surfaces:

```
┌──────────────────────────────────────────────────────────────────────────┐
│ CLIENT SURFACES                                                          │
│  • HTTP dashboard  — firmware/src/http_server.cpp serves DASHBOARD_HTML  │
│  • host/host.py    — CLI: train/export/upload/infer/verify/models/select │
│  • sdk/python/neuraledge + cli.py — python package + CLI (REST wrapper)  │
│  • studio (Vite React + Express)  — IDE surface w/ toolchain mgmt        │
└──────────────────────────────────────────────────────────────────────────┘
                                   │  REST / SPI
┌──────────────────────────────────────────────────────────────────────────┐
│ ESP32 FIRMWARE  (platformio env: esp32dev / esp32cam_ai_thinker / s3)   │
│                                                                          │
│  http_server.cpp  →  sdk_api.cpp / dashboard / legacy endpoints          │
│        │                                                                 │
│  inference_engine (facade, backend-agnostic)                             │
│        ├── TFLite Micro backend      (tflite_graph.cpp, .tflite on FS)   │
│        ├── FPGA legacy descriptor    (model_descriptor.cpp, /model.json) │
│        └── FPGA-offload runtime NPU  (fpga_offload.cpp, tflite graph)    │
│        │                                                                 │
│  runtime_manager (catalog-aware: list/select/active/labels, T6 remap)    │
│        │                                                                 │
│  model_store   (LittleFS multi-model catalog: /models/catalog.json)      │
│        │                                                                 │
│  fpga_spi / fpga_transport  →  Basys3 soft-NPU over full-duplex SPI      │
└──────────────────────────────────────────────────────────────────────────┘
                                   │  SPI  (MOSI/MISO/SCK/CS on PMOD JA)
┌──────────────────────────────────────────────────────────────────────────┐
│ FPGA (Basys3 xc7a35t)  — rtl/top_npu.v                                  │
│   spi_transport → cmd_parser → sequencer → npu_core (GEMM/DWCONV/POOL)  │
│   Built by syn/build_npu.tcl → build_npu/top_npu.bit                     │
└──────────────────────────────────────────────────────────────────────────┘
```

**Backend selection** (runtime, per [`inference_engine.h`](firmware/include/inference_engine.h:1)):
| Loader | Backend | Notes |
|---|---|---|
| `inference_engine_load_descriptor()` | FPGA legacy | Baked-weight descriptor JSON (`/model.json`) |
| `inference_engine_load(path)` | TFLite | `.tflite` from LittleFS; needs `ESP32_ENABLE_TFLITE` |
| `inference_engine_load(path)` via offload | FPGA-offload | tflite graph pushed to soft-NPU when SPI link present |

---

## 2. Data Flow

### 2.1 TFLite multi-model catalog flow (model-select)

```
host.py upload --model-id iris --labels models/iris-species.labels.txt
  └─ POST /upload  multipart(model_id, labels, model)
       handle_upload_file streams chunks → /models/upload.tmp   (heap-safe)
       handle_upload (final) calls model_store_import_file(id,tmp,…)
          → moves to /models/<id>.tflite, writes /models/<id>.labels.txt
          → upserts catalog.json entry  {id,name,file,labels[],size}

host.py select --model-id iris
  └─ POST /models/select  form(model_id)
       handle_post_models_select → runtime_manager_model_select(id)
          → model_store_catalog_find → inference_engine_load(e->file)
          → model_store_set_active(id)   (persist catalog "active")
          → mirror labels + active id in runtime_manager RAM
          → model_registry_add(id, loaded=true)

host.py models
  └─ GET /models
       handle_get_models → runtime_manager_models_list() → JSON {models[], active_model_id}

host.py verify --model-id iris
  └─ (optionally selects first) POST /models/select, then POST /infer

DELETE /models/<id>
  └─ handle_delete_model_by_id → model_store_remove(id)   (drops file+labels+entry)
DELETE /model  (legacy, unchanged)
  └─ handle_delete_model → runtime_manager_remove_active_model()
       removes /model.tflite + /model.json; keeps face labels /labels.txt
```

### 2.2 Boot restore order (T7, [`main.cpp`](firmware/src/main.cpp:319))

```
runtime_manager_init()  → seed_registry_from_catalog()   (mirror catalog in RAM registry)
  a) active_model_id exists      → runtime_manager_model_select(active_id)   [catalog-first]
  b) else descriptor_exists()    → runtime_manager_load_descriptor()          [legacy FPGA]
  c) else /model.tflite exists   → runtime_manager_load_model(MODEL_PATH)     [legacy bare]
Face-label path (load_face_labels/face_label_for on /labels.txt) is independent — untouched.
```

### 2.3 Infer + label remap (T6)

```
POST /infer  raw float32 LE bytes
  handle_infer → runtime_manager_run(req)
       r = inference_engine_run(...)          # backend result (class_id, ok, label…)
       if r.ok and catalog labels loaded:
           r.label = runtime_manager_model_label_for(r.class_id)
       # sentinel "?" kept from backend label when class_id out of range
```

---

## 3. Implementation Status by Stage

### T2/T3 — TFLite Micro backend + FPGA/UART descriptors
| Area | Status | Evidence |
|---|---|---|
| TFLite Micro inference engine (int8) | ✅ Implemented | [`tflite_graph.cpp`](firmware/src/tflite_graph.cpp:1), `tflite_backend` namespace in [`inference_engine.cpp`](firmware/src/inference_engine.cpp:43) |
| Tensor arena 48 KB `esp32dev`, heap-backed loader | ✅ | platformio flag `-DTENSOR_ARENA_SIZE=49152` |
| Descriptor loader / FPGA legacy | ✅ | [`model_descriptor.cpp`](firmware/src/model_descriptor.cpp:1), `descriptor_info_string` |
| TFLite loading only when `ESP32_ENABLE_TFLITE` | ✅ | `#if defined` guard |

### T4 — Full-SPI soft-NPU
| Area | Status | Evidence |
|---|---|---|
| Full-duplex SPI transport replacing UART | ✅ | [`spi_transport.v`](rtl/spi/spi_transport.v:1) |
| 64-byte command parser (GEMM/DWCONV/MAXPOOL/AVGPOOL ops) | ✅ | [`cmd_parser.v`](rtl/npu/cmd_parser.v:1) |
| NPU core shared BRAMs; weight streaming on MOSI | ✅ | [`npu_core.v`](rtl/npu/npu_core.v:1) |
| Top integration (JA1-4 MOSI/MISO/SCK/CS) | ✅ | [`top_npu.v`](rtl/top_npu.v:19) |
| Vivado build → bitstream | ✅ | `build_npu/top_npu.bit` (Sep 1) + `syn/build_npu.tcl` |
| nextpnr-xilinx placement experiments | 🔶 Investigated | [`plans/nextpnr…`](plans/) removed; see `toolchain/nextpnr-xilinx/` + `.frm/.json` logs in `build_npu/` |

### T5 — Catalog-aware firmware (model_store + HTTP + dashboard + SDK API)
| Item | Status | Evidence |
|---|---|---|
| `model_store` LittleFS catalog `/models/catalog.json` | ✅ | [`model_store.h`](firmware/include/ne_device/model_store.h:8), [`model_store.cpp`](firmware/src/device/model_store.cpp:1) |
| Save/import/remove/exists/list/set-active/active-id | ✅ | All `model_store_*` fns implemented |
| Upload accepts `model_id` + `labels`; persists via store; selects on success | ✅ | [`http_server.cpp`](firmware/src/http_server.cpp:315) streaming handler; final selects model |
| Legacy `POST /upload` without id → `default-tflite` | ✅ | `MODEL_STORE_LEGACY_ID`, synth-legacy entry |
| `GET /models` catalog list | ✅ | [`http_server.cpp`](firmware/src/http_server.cpp:683) `handle_get_models` |
| `POST /models/select` | ✅ | `handle_post_models_select` line 740 |
| `DELETE /models/<id>` regex route | ✅ | line 783 `handle_delete_model_by_id`; `ASYNCWEBSERVER_REGEX` flag |
| Legacy `DELETE /model` kept | ✅ | line 309 `handle_delete_model` |
| `/status` exposes `active_model_id` + `model_count` | ✅ | line 298-299 |
| Dashboard list/select/delete controls + named upload `model_id` field | ✅ | DASHBOARD_HTML: `fetchCatalog`, `selectModel`, `deleteModelById`, `uploadModel` (modelId append) |
| SDK-API `handle_models` from model_store catalog | ✅ | [`sdk_api.cpp`](firmware/src/api/sdk_api.cpp:81) |
| SDK-API catalog-aware load + delete honoring `model_id` | ✅ | sdk_api.cpp lines 187-262 |

### T6 — Runtime label remap for FPGA offload + descriptor paths
| Item | Status | Evidence |
|---|---|---|
| `runtime_manager_run` remaps `r.label` via `runtime_manager_model_label_for` | ✅ | [`runtime_manager.cpp`](firmware/src/runtime/runtime_manager.cpp:65-90) — applies to any backend (FPGA-offload and descriptor) when catalog labels exist; backend label preserved when none |

### T7 — Catalog-first boot restore
| Item | Status | Evidence |
|---|---|---|
| Catalog active-id restore first, then descriptor, then legacy `/model.tflite` | ✅ | [`main.cpp`](firmware/src/main.cpp:316-370) |
| Face-label path untouched | ✅ | `load_face_labels`/`face_label_for` on `LABELS_PATH` unchanged |

### T8 — Host + SDK tooling
| Item | Status | Evidence |
|---|---|---|
| host.py `upload --model-id` + `--labels` | ✅ | [`host.py`](host/host.py:743-752) |
| host.py `models` list | ✅ | `cmd_models` line 347 |
| host.py `select --model-id` | ✅ | `cmd_select` line 380 |
| host.py `verify --model-id` (select-before-verify) | ✅ | `cmd_verify` lines 555-573 |
| SDK client `installModel(model_id, labels)` | ✅ | [`client.py`](sdk/python/neuraledge/client.py:66) |
| SDK client `selectModel` | ✅ | `selectModel` line 127 |
| SDK `cli.py` `install`/`select` with `--model-id` | ✅ | [`cli.py`](sdk/python/cli.py:77-90) |

### T9/T10 — Studio tooling + dashboard surface (see Studio §5)
Studio is scaffolded (Express + Vite React + WebSocket manager, toolchain providers for
PlatformIO/Yosys/Vivado/etc.) with `/api/models` and `/api/devices` route stubs and a
zustand store with model CRUD state. **Not yet wired to a live device or firmware upload.**

### T11 — Docs
Original per-topic README/status/plan docs removed in favour of **this** file — docs
consolidation is the *mechanism* chosen for T11. (Original docs replaced; a re-write
of the REST API + backend flow for model-select now lives in §3/§6 of this file.)

### T12 — Constraint
Empty-body firmware patch T12 stays **separate and unmodified** (not part of this tree).

---

## 4. Gaps / What Is Not Yet Done

**Firmware (T5-T7 surface complete, but these remain open):**
1. **No automated unit tests** for `model_store.cpp` (validation, budget, catalog
   upsert/remove/active) — currently only exercised live-on-device.
2. **No test harness for `runtime_manager_model_select` failure paths** (backend load
   failure leaves active id unpersisted but engine may stay loaded — recovery is
   caller-managed).
3. **Multipart upload failure mid-stream** → temp file cleanup is partially deferred to
   caller; verify no orphan `/models/upload.tmp` remains on HTTP abort.
4. **`GET /models` serialization of full labels** is size-bounded — labels are truncated
   at `MODEL_STORE_LABEL_LEN`; dashboard truncation matches, but no test asserts it.
5. **Boot restore of a *named* catalog model that fails to load** falls back to
   descriptor/legacy paths, but the *catalog active id is not cleared* — next boot
   retries the same bad id (acceptable, but note: upload/select overrides it).

**SDK / host:**
6. `host.py verify --model-id` only selects via HTTP when the id is given; verify does
   not *restore* active id afterwards (leaves device selected — intended).
7. SDK `cli.py remove` defaults to the active model unless `--model-id` is given; the
   `DELETE /models/<id>` path is used only when id provided — confirm legacy
   `removeModel()` (no id) still hits `DELETE /model`.
8. No SDK `listModels`/`selectModel` **mocks/tests** against a fake HTTP server.

**RTL / FPGA:**
9. Soft-NPU `requant` and per-op golden vectors need a regression bench (only
   hardware/bitstream smoke tests so far).
10. nextpnr-xilinx path is exploratory; Vivado (`syn/build_npu.tcl`) is the shipping
    build. The `.frm/.fasm/.json` artifacts in `build_npu/` are debug leftovers.

**Studio:**
11. `/api/models` + `/api/devices/network/upload-model` are stub routes — no firmware
    HTTP integration, no model-select UI, no boot-restore validation.
12. No dashboard (browser) e2e against a flashed device.

**Docs/verification:**
13. No single "how to flash + verify" runbook (was scattered across removed docs).
14. `Gate-auth` T9/T10 (flash + live full-SPI multi-model e2e incl. reboot restore;
    iris & MNIST export verification on TF host) has **no recorded green run** in-tree.

---

## 5. Studio (T9/T10) status detail

| Component | Status |
|---|---|
| Express backend `server.ts`, WS manager, health/toolchains | ✅ scaffold |
| `/api/models` routes: GET /, GET /:id, POST /import, /:id/compile, /:id/optimize, /:id/benchmark, /:id/deploy, DELETE /:id | ✅ scaffold (no device) |
| `/api/devices` routes: GET /, /ports, /boards, /connect, /network/connect, /network/status, /network/upload-model, /disconnect, /restart, /serial/send, /mock | ✅ scaffold |
| Frontend zustand store: `models[]`, CRUD reducers | ✅ |
| Frontend model list/select/delete UI bound to device | 🔶 Not wired (store state only) |
| Toolchains: Provider base + 12 providers (Clang/CMake/ESP-IDF/GCC/Git/Ninja/Node/OpenOCD/PIO/Python/Rust/Vivado/Yosys) | ✅ scaffold |

---

## 6. REST API Reference (canonical, model-select flow)

| Method & Path | Purpose | Request | Response highlights |
|---|---|---|---|
| `GET /` | Dashboard HTML | — | `DASHBOARD_HTML` |
| `GET /status` | Status | — | `ok, model_ready, model_info, active_backend, fpga_link, free_heap, uptime_s, active_model_id, model_count` |
| `POST /upload` | Upload `.tflite` (multipart) **or** descriptor JSON | multipart `model_id?`, `labels?`, `model`; or raw `application/json` descriptor | `{ok, message, model_id, model_info}` |
| `GET /models` | Catalog list | — | `{models:[{id,name,file,labels[],size}], active_model_id}` |
| `POST /models/select` | Activate catalog model | form/JSON `model_id` | `{ok, model_id, backend, model_info}` |
| `DELETE /models/<id>` | Remove catalog model | — | `{ok, message}` |
| `DELETE /model` | **Legacy** delete (active artifacts) | — | `{ok, message:"Model deleted"}` |
| `POST /infer` | Raw float32 LE tensor infer | raw body | `{ok, class, label, confidence, latency_us, backend, raw_outputs?}` |
| `GET /api/v1/models` | SDK catalog list | — | `{models[], active_model_id}` (+ descriptor fields when present) |
| `POST /api/v1/models/select` | SDK select | JSON `{model_id}` | `{ok, model_id, backend, model_info, active_model_id}` |
| `DELETE /api/v1/models/<id>` | SDK delete | — | `{ok, message}` |

Storage layout on LittleFS:

```
/models/catalog.json         {active, models[{id,name,file,labels[],size}]}
/models/<id>.tflite          per-model int8 artifact
/models/<id>.labels.txt      per-model labels sidecar
/model.tflite                LEGACY alias (catalog id = default-tflite)
/model.json                  LEGACY descriptor (unchanged)
```

---

## 7. Test Plan

### 7.1 Unit / logic (host, no hardware)
- `model_store`: id validation (reject `..`, `/`, empty, >MAX), budget check, upsert,
  remove-clears-active, catalog save/load round-trip, legacy-id synth entry.
- `runtime_manager` label remap: in-range class→label, out-of-range → keep backend
  label (sentinel `?` not written over a valid backend label), no-labels → pass-through.
- host/SDK against a **fake HTTP server** (no ESP32): installModel multipart fields,
  listModels parsing, selectModel body, delete honors id vs legacy.

### 7.2 Static checks
- `pio run -e esp32dev` must pass (**Gate**). Run with `-d firmware`.
- RTL: `iverilog` compile of `top_npu` + bench (optional if Vivado present).
- TS: `npm run typecheck` in `studio/`.

### 7.3 Live HTTP (flashed device, no FPGA needed)
1. `host.py upload --ip <IP> --model-path models/model_mlp_int8.tflite` → 200, id returned.
2. `host.py upload --ip <IP> --model-path models/iris… --model-id iris --labels models/iris-species.labels.txt`.
3. `host.py models --ip <IP>` → shows both entries; active marker on latest.
4. `host.py select --ip <IP> --model-id iris` → active backend = tflite.
5. `host.py verify --ip <IP> --model-path … --model-id iris` → top-1 class matches TF.
6. `curl -X DELETE http://<IP>/models/iris` → gone from catalog; file removed.
7. Legacy: `curl -X DELETE http://<IP>/model` still 200; upload *without* id still lands
   under `default-tflite` and `/model.tflite`.
8. `GET /status` shows `active_model_id` + `model_count` reflect select/delete.

### 7.4 Hardware e2e (Gate-auth: T9 flash + T10 full-SPI multi-model)
- Program `build_npu/top_npu.bit` to Basys3 (PMOD JA ↔ ESP32 SPI).
- Flash ESP32 `esp32dev` firmware; check serial boot restore log lines:
  `[RTM] registry seeded: N model(s)`, `[INF] Restoring catalog model '<id>'`.
- **Reboot restore**: select iris → reboot → confirm `active_model_id=iris` in `/status`
  and serial shows catalog restore (not legacy fallback).
- Full-SPI multi-model: upload 2+ models, select A → infer → select B → infer; confirm
  label remap (T6) changes per active model; FPGA-offload descriptor path still labels
  correctly.
- MNIST export verification on a TensorFlow-capable host: `host.py export --model cnn
  --quantize` then `verify` top-1 within tolerance.

### 7.5 Studio
- `GET /api/health`, toolchains list non-empty.
- Mock device (`POST /api/devices/mock`) → models route returns fixtures (until device
  wiring lands).

---

## 8. Build / Flash Quick Reference

```
# Firmware (Gate)
pio run -e esp32dev            # (in firmware/)

# FPGA bitstream (Vivado)
vivado -mode batch -source syn/build_npu.tcl     # → build_npu/top_npu.bit

# Host CLI
python host/host.py upload   --ip <IP> --model-path models/model_mlp_int8.tflite --model-id mlp
python host/host.py models   --ip <IP>
python host/host.py select   --ip <IP> --model-id iris
python host/host.py verify   --ip <IP> --model-path models/model_mlp_int8.tflite

# SDK
python sdk/python/cli.py --ip <IP> models
python sdk/python/cli.py --ip <IP> install models/model_mlp_int8.tflite --model-id mlp
python sdk/python/cli.py --ip <IP> select --model-id mlp
```

PlatformIO envs: `esp32dev` (TFLite, no PSRAM, 48 KB arena), `esp32cam_ai_thinker`
(camera + face path), `esp32s3_cam`.
