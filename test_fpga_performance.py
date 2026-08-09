#!/usr/bin/env python3
"""Test FPGA offloading performance"""
import requests
import numpy as np
import time

ESP32_IP = "http://10.26.250.44"

def run_inference_test(num_runs=10):
    """Run multiple inferences and measure performance"""
    print(f"Testing FPGA offloading with {num_runs} inferences...")
    print("-" * 60)
    
    # Generate random 32x32 thermal image data (1024 floats)
    data = np.random.rand(1024).astype(np.float32).tobytes()
    
    latencies = []
    round_trips = []
    
    for i in range(num_runs):
        start = time.time()
        resp = requests.post(
            f"{ESP32_IP}/infer",
            data=data,
            headers={'Content-Type': 'application/octet-stream'},
            timeout=5
        )
        end = time.time()
        
        if resp.status_code == 200:
            result = resp.json()
            if result.get('ok'):
                fpga_latency = result.get('latency_us', 0) / 1000  # Convert to ms
                round_trip = (end - start) * 1000  # Convert to ms
                
                latencies.append(fpga_latency)
                round_trips.append(round_trip)
                
                print(f"Run {i+1}: class={result.get('class_id')}, "
                      f"FPGA={fpga_latency:.2f}ms, Total={round_trip:.2f}ms, "
                      f"Backend={result.get('backend')}")
            else:
                print(f"Run {i+1}: FAILED - {result.get('message')}")
        else:
            print(f"Run {i+1}: HTTP {resp.status_code}")
    
    if latencies:
        print("-" * 60)
        print(f"FPGA Computation Time:")
        print(f"  Average: {sum(latencies)/len(latencies):.2f} ms")
        print(f"  Min: {min(latencies):.2f} ms")
        print(f"  Max: {max(latencies):.2f} ms")
        print()
        print(f"Total Round-Trip (includes WiFi):")
        print(f"  Average: {sum(round_trips)/len(round_trips):.2f} ms")
        print(f"  Min: {min(round_trips):.2f} ms")
        print(f"  Max: {max(round_trips):.2f} ms")
        print()
        print(f"Network Overhead: {(sum(round_trips)/len(round_trips) - sum(latencies)/len(latencies)):.2f} ms")
    else:
        print("No successful inferences!")

if __name__ == "__main__":
    # Check status first
    try:
        resp = requests.get(f"{ESP32_IP}/status", timeout=5)
        status = resp.json()
        print(f"ESP32 Status:")
        print(f"  Backend: {status.get('active_backend')}")
        print(f"  Model: {status.get('model_info')}")
        print(f"  FPGA Link: {status.get('fpga_link')}")
        print()
    except Exception as e:
        print(f"Failed to get status: {e}")
        exit(1)
    
    run_inference_test(20)
