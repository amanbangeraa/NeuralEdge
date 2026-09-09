#!/usr/bin/env bash
# ==============================================================================
# NeuralEdge Open Xilinx Build Script for SPI Architecture (top_npu)
# Target: Digilent Basys 3 (Xilinx Artix-7 XC7A35T-1CPG236C)
# Subsystem: SPI Transport + NPU Core Pipeline
# ==============================================================================

set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD_DIR="${PROJECT_ROOT}/build_npu"
RTL_DIR="${PROJECT_ROOT}/rtl"
SYN_DIR="${PROJECT_ROOT}/syn"
TOOLCHAIN_DIR="${PROJECT_ROOT}/toolchain"

PART_NAME="xc7a35tcpg236-1"
NEXTPNR="${TOOLCHAIN_DIR}/nextpnr-xilinx-build/nextpnr-xilinx"
CHIPDB="${TOOLCHAIN_DIR}/nextpnr-xilinx-build/${PART_NAME}.bin"
FASM2FRAMES="${TOOLCHAIN_DIR}/prjxray/utils/fasm2frames.py"
XRAY_DB="${TOOLCHAIN_DIR}/prjxray-db/artix7"
XC7FRAMES2BIT="${TOOLCHAIN_DIR}/prjxray-build/xc7frames2bit"

RTL_SOURCES=(
  "${RTL_DIR}/top_npu.v"
  "${RTL_DIR}/spi/spi_transport.v"
  "${RTL_DIR}/npu/cmd_parser.v"
  "${RTL_DIR}/npu/sequencer.v"
  "${RTL_DIR}/npu/npu_core.v"
  "${RTL_DIR}/npu/requant.v"
)

for required_command in yosys python3; do
  if ! command -v "${required_command}" >/dev/null 2>&1; then
    echo "[!] Missing required open-flow command: ${required_command}" >&2
    exit 1
  fi
done

for required_file in \
  "${CHIPDB}" \
  "${FASM2FRAMES}" \
  "${XRAY_DB}/${PART_NAME}/part.yaml"; do
  if [[ ! -f "${required_file}" ]]; then
    echo "[!] Missing required open-flow file: ${required_file}" >&2
    exit 1
  fi
done

for required_executable in "${NEXTPNR}" "${XC7FRAMES2BIT}"; do
  if [[ ! -x "${required_executable}" ]]; then
    echo "[!] Missing required open-flow executable: ${required_executable}" >&2
    exit 1
  fi
done

if [[ " ${RTL_SOURCES[*]} " == *"${RTL_DIR}/spi/spi_slave.v"* ]]; then
  echo "[!] Refusing to build with legacy receive-only SPI source spi_slave.v" >&2
  exit 1
fi

mkdir -p "${BUILD_DIR}"

echo "======================================================================"
echo "[1/4] Synthesizing RTL with Yosys (Xilinx 7-Series target)..."
echo "======================================================================"
yosys -p "synth_xilinx -flatten -abc9 -nobram -arch xc7 -top top_npu; write_json ${BUILD_DIR}/top_npu_synth.json" \
  "${RTL_SOURCES[@]}"

echo "======================================================================"
echo "[2/4] Place & Route with nextpnr-xilinx for ${PART_NAME}..."
echo "======================================================================"
"${NEXTPNR}" \
  --chipdb "${CHIPDB}" \
  --xdc "${SYN_DIR}/basys3_npu.xdc" \
  --json "${BUILD_DIR}/top_npu_synth.json" \
  --write "${BUILD_DIR}/top_npu_routed.json" \
  --fasm "${BUILD_DIR}/top_npu.fasm"

echo "======================================================================"
echo "[3/4] Converting FASM to Frame Format..."
echo "======================================================================"
python3 "${FASM2FRAMES}" \
  --part "${PART_NAME}" \
  --db-root "${XRAY_DB}" \
  "${BUILD_DIR}/top_npu.fasm" > "${BUILD_DIR}/top_npu.frames"

echo "======================================================================"
echo "[4/4] Assembly Bitstream Generation..."
echo "======================================================================"
"${XC7FRAMES2BIT}" \
  --part_file "${XRAY_DB}/${PART_NAME}/part.yaml" \
  --part_name "${PART_NAME}" \
  --frm_file "${BUILD_DIR}/top_npu.frames" \
  --output_file "${BUILD_DIR}/top_npu.bit"
echo "[+] SUCCESS: Bitstream generated at ${BUILD_DIR}/top_npu.bit"
