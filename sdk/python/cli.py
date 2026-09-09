#!/usr/bin/env python3
"""Command-line wrapper for the NeuralEdge Python SDK."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from neuraledge import NeuralEdge


def _print(payload):
    print(json.dumps(payload, indent=2))


def _parse_floats(text: str):
    return [float(v.strip()) for v in text.replace("\n", ",").split(",") if v.strip()]


def cmd_connect(args):
    _print(NeuralEdge(args.ip, timeout=args.timeout).connect())


def cmd_info(args):
    _print(NeuralEdge(args.ip, timeout=args.timeout).deviceInfo())


def cmd_health(args):
    _print(NeuralEdge(args.ip, timeout=args.timeout).health())


def cmd_models(args):
    _print({"models": NeuralEdge(args.ip, timeout=args.timeout).listModels()})


def cmd_install(args):
    _print(NeuralEdge(args.ip, timeout=args.timeout).installModel(
        args.path, args.type, model_id=args.model_id, labels=args.labels))


def cmd_select(args):
    _print(NeuralEdge(args.ip, timeout=args.timeout).selectModel(args.model_id))


def cmd_remove(args):
    _print(NeuralEdge(args.ip, timeout=args.timeout).removeModel(args.model_id))


def cmd_load(args):
    _print(NeuralEdge(args.ip, timeout=args.timeout).loadModel(args.model_id))


def cmd_run(args):
    if args.input_file:
        values = _parse_floats(Path(args.input_file).read_text())
    else:
        values = _parse_floats(args.input)
    _print(NeuralEdge(args.ip, timeout=args.timeout).run(values, dtype="float32"))


def cmd_profile(args):
    _print(NeuralEdge(args.ip, timeout=args.timeout).profile())


def main():
    parser = argparse.ArgumentParser(prog="neuraledge", description="NeuralEdge SDK CLI")
    parser.add_argument("--ip", required=True, help="NeuralEdge device IP address")
    parser.add_argument("--timeout", type=float, default=10.0, help="HTTP timeout in seconds")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("connect", help="Open a stateless SDK session").set_defaults(func=cmd_connect)
    sub.add_parser("info", help="Show device information").set_defaults(func=cmd_info)
    sub.add_parser("health", help="Show device health").set_defaults(func=cmd_health)
    sub.add_parser("models", help="List installed models").set_defaults(func=cmd_models)

    p = sub.add_parser("install", help="Install a .tflite model or descriptor JSON")
    p.add_argument("path")
    p.add_argument("--type", choices=["tflite", "descriptor"], default=None)
    p.add_argument("--model-id", default=None, dest="model_id",
                   help="Catalog id to store model under (default: legacy default-tflite)")
    p.add_argument("--labels", default=None,
                   help="Labels file path or comma-separated label string")
    p.set_defaults(func=cmd_install)

    p = sub.add_parser("select", help="Activate an installed catalog model")
    p.add_argument("--model-id", required=True, dest="model_id",
                   help="Catalog model id to activate")
    p.set_defaults(func=cmd_select)

    p = sub.add_parser("remove", help="Remove active model artifacts")
    p.add_argument("--model-id", default=None)
    p.set_defaults(func=cmd_remove)

    p = sub.add_parser("load", help="Load an installed model")
    p.add_argument("--model-id", default="default-tflite")
    p.set_defaults(func=cmd_load)

    p = sub.add_parser("run", help="Run generic float32 tensor inference")
    p.add_argument("--input", default=None, help="Comma-separated float32 values")
    p.add_argument("--input-file", default=None, help="File containing comma/newline-separated float32 values")
    p.set_defaults(func=cmd_run)

    sub.add_parser("profile", help="Show runtime profile information").set_defaults(func=cmd_profile)

    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
