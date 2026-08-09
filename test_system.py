#!/usr/bin/env python3
"""Quick test script for NeuralEdge system"""
import sys
import requests
import struct
import numpy as np
from pathlib import Path

def test_esp32_status(ip):
    print(f"\n[1] Testing ESP32 connection at {ip}...")
    try:
        response = requests.get(f"http://{ip}/status", timeout=5)
        if response.status_code == 200:
            status = response.json()
            print(f"✓ ESP32 connected!")
            print(f"  Free heap: {status.get('free_heap', 'N/A')} bytes")
            print(f"  Backend: {status.get('backend', 'N/A')}")
            print(f"  Model loaded: {status.get('model_loaded', False)}")
            return True
    except Exception as e:
        print(f"✗ Connection failed: {e}")
        return False

def test_inference(ip):
    print(f"\n[2] Testing inference...")
    try:
        test_input = np.random.rand(784).astype(np.float32)
        payload = struct.pack(f"{len(test_input)}f", *test_input)
        
        response = requests.post(
            f"http://{ip}/infer",
            data=payload,
            headers={'Content-Type': 'application/octet-stream'},
            timeout=10
        )
        
        if response.status_code == 200:
            result = response.json()
            print(f"✓ Inference successful!")
            print(f"  Predicted class: {result.get('class', 'N/A')}")
            print(f"  Confidence: {result.get('confidence', 0):.2%}")
            print(f"  Inference time: {result.get('inference_ms', 'N/A')} ms")
            return True
        else:
            print(f"✗ Inference failed: {response.status_code}")
            return False
    except Exception as e:
        print(f"✗ Inference failed: {e}")
        return False

if __name__ == "__main__":
    print("=" * 60)
    print("NeuralEdge System Test")
    print("=" * 60)
    
    if len(sys.argv) < 2:
        print("\nUsage: python test_system.py <ESP32_IP>")
        print("Example: python test_system.py 10.26.250.44")
        sys.exit(1)
    
    esp32_ip = sys.argv[1]
    
    if test_esp32_status(esp32_ip) and test_inference(esp32_ip):
        print("\n" + "=" * 60)
        print("✓ All tests passed!")
        print("=" * 60)
    else:
        sys.exit(1)
