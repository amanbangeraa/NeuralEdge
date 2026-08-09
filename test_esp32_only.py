#!/usr/bin/env python3
"""
Test ESP32 without FPGA connected
Tests WiFi, HTTP server, model loading, but not actual inference
"""
import requests
import sys

def test_esp32_basics(ip):
    """Test ESP32 basic functionality without FPGA"""
    print("=" * 60)
    print("ESP32-Only Test (No FPGA Required)")
    print("=" * 60)
    
    # Test 1: WiFi connectivity
    print("\n[1] Testing WiFi/HTTP connectivity...")
    try:
        resp = requests.get(f"http://{ip}/status", timeout=5)
        if resp.status_code == 200:
            print("✓ ESP32 HTTP server accessible")
            status = resp.json()
            print(f"  Free heap: {status.get('free_heap')} bytes")
            print(f"  Uptime: {status.get('uptime_s')} seconds")
            print(f"  Model ready: {status.get('model_ready')}")
            print(f"  Backend: {status.get('active_backend')}")
            fpga_link = status.get('fpga_link', False)
            if fpga_link:
                print("  ⚠️  FPGA link detected (unexpected without FPGA)")
            else:
                print("  ℹ️  No FPGA link (expected without FPGA)")
        else:
            print(f"✗ HTTP error: {resp.status_code}")
            return False
    except Exception as e:
        print(f"✗ Connection failed: {e}")
        print("  Make sure ESP32 is powered and connected to WiFi")
        return False
    
    # Test 2: Model file system
    print("\n[2] Testing model file system...")
    try:
        # The status endpoint should show if a model is loaded
        if status.get('model_ready'):
            print(f"✓ Model loaded: {status.get('model_info')}")
        else:
            print("ℹ️  No model loaded (can upload via /upload endpoint)")
    except Exception as e:
        print(f"⚠️  Could not check model status: {e}")
    
    # Test 3: Try uploading a test model (won't run inference)
    print("\n[3] Testing model upload...")
    try:
        import os
        model_path = "model_thermal_int8.tflite"
        if os.path.exists(model_path):
            with open(model_path, 'rb') as f:
                model_data = f.read()
            print(f"  Model file: {model_path} ({len(model_data)} bytes)")
            
            upload_choice = input("  Upload model to ESP32? (y/n): ").strip().lower()
            if upload_choice == 'y':
                resp = requests.post(
                    f"http://{ip}/upload",
                    files={'file': ('model.tflite', model_data, 'application/octet-stream')},
                    timeout=30
                )
                if resp.status_code == 200:
                    result = resp.json()
                    print(f"  ✓ Model uploaded: {result.get('status')}")
                else:
                    print(f"  ✗ Upload failed: {resp.status_code}")
        else:
            print(f"  ℹ️  Model file not found: {model_path}")
    except Exception as e:
        print(f"  ⚠️  Upload test failed: {e}")
    
    # Test 4: Inference attempt (will fail without FPGA, but shows firmware behavior)
    print("\n[4] Testing inference endpoint (will fail without FPGA)...")
    try:
        import numpy as np
        import struct
        # Send random 1024 float32 values
        test_data = np.random.rand(1024).astype(np.float32).tobytes()
        
        resp = requests.post(
            f"http://{ip}/infer",
            data=test_data,
            headers={'Content-Type': 'application/octet-stream'},
            timeout=10
        )
        
        if resp.status_code == 200:
            result = resp.json()
            if result.get('ok'):
                print("  ⚠️  Inference succeeded (unexpected without FPGA!)")
                print(f"     class_id={result.get('class_id')}, latency={result.get('latency_us')}us")
            else:
                print(f"  ✓ Inference failed as expected: {result.get('message')}")
                if 'timeout' in result.get('message', '').lower():
                    print("     This confirms FPGA is not connected")
        elif resp.status_code == 400:
            result = resp.json()
            print(f"  ✓ Bad request (expected): {result.get('message')}")
        else:
            print(f"  ℹ️  HTTP {resp.status_code}: {resp.text[:100]}")
    except requests.Timeout:
        print("  ✓ Timeout (expected - FPGA not responding)")
    except Exception as e:
        print(f"  ℹ️  Inference test: {e}")
    
    print("\n" + "=" * 60)
    print("ESP32 Basic Tests Complete")
    print("=" * 60)
    print("\nSummary:")
    print("✓ ESP32 is functional and accessible")
    print("ℹ️  FPGA tests will be available when hardware is connected")
    print("\nNext steps:")
    print("1. Connect ESP32 GPIO pins to FPGA per WIRING_GUIDE.md")
    print("2. Program FPGA with NPU bitstream")
    print("3. Run: python test_fpga_performance.py")
    
    return True

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python test_esp32_only.py <ESP32_IP>")
        print("\nThis test checks ESP32 functionality WITHOUT requiring FPGA")
        print("Example: python test_esp32_only.py 192.168.1.100")
        sys.exit(1)
    
    esp32_ip = sys.argv[1]
    test_esp32_basics(esp32_ip)
