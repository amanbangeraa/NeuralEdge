"""NeuralEdge Python SDK client.

This client targets the versioned `/api/v1` firmware API. It intentionally
keeps application inputs generic: callers pass tensor bytes or float lists, not
camera/image-specific objects.
"""

from __future__ import annotations

import struct
from pathlib import Path
from typing import Iterable, Optional, Union

from .errors import DeviceRequestError, NeuralEdgeError

BytesLike = Union[bytes, bytearray, memoryview]


class NeuralEdge:
    """Client for a NeuralEdge Runtime Manager device."""

    def __init__(self, host: str, timeout: float = 10.0):
        self.host = host.replace("http://", "").rstrip("/")
        self.timeout = timeout
        self.base_url = f"http://{self.host}/api/v1"
        self._session = None

    def _requests(self):
        try:
            import requests
        except ImportError as exc:
            raise NeuralEdgeError("Install requests: pip install requests") from exc
        return requests

    @property
    def session(self):
        if self._session is None:
            self._session = self._requests().Session()
        return self._session

    def _request(self, method: str, path: str, **kwargs):
        requests = self._requests()
        url = f"{self.base_url}{path}"
        kwargs.setdefault("timeout", self.timeout)
        try:
            response = self.session.request(method, url, **kwargs)
        except requests.Timeout as exc:
            raise NeuralEdgeError(f"Request timed out: {method} {url}") from exc
        except requests.ConnectionError as exc:
            raise NeuralEdgeError(f"Connection failed: {method} {url}") from exc
        try:
            payload = response.json()
        except Exception:
            payload = {"message": response.text}
        if response.status_code >= 400 or (isinstance(payload, dict) and payload.get("ok") is False):
            raise DeviceRequestError(response.status_code, payload)
        return payload

    def connect(self):
        return self._request("POST", "/session/connect")

    def disconnect(self):
        payload = self._request("POST", "/session/disconnect")
        if self._session is not None:
            self._session.close()
            self._session = None
        return payload

    def listModels(self):
        return self._request("GET", "/models").get("models", [])

    def installModel(self, path: Union[str, Path], model_type: Optional[str] = None,
                     model_id: Optional[str] = None,
                     labels: Optional[Union[str, Path]] = None):
        """Install a model artifact.

        For .tflite files, posts to /upload with optional catalog fields:
          model_id — catalog id to store the model under (defaults to
                     "default-tflite" legacy behavior when omitted).
          labels   — path to a labels text file, or a newline/comma-separated
                     string of label names.

        For descriptor JSON, posts the raw JSON body to /upload (legacy path;
        model_id and labels are embedded in the descriptor itself).
        """
        model_path = Path(path)
        if not model_path.exists():
            raise FileNotFoundError(model_path)

        requests = self._requests()
        upload_url = f"http://{self.host}/upload"
        inferred = model_type or ("descriptor" if model_path.suffix == ".json" else "tflite")
        if inferred == "descriptor":
            response = self.session.post(
                upload_url,
                data=model_path.read_text(),
                headers={"Content-Type": "application/json"},
                timeout=self.timeout,
            )
        else:
            # Resolve labels text
            labels_text: Optional[str] = None
            if labels is not None:
                lp = Path(str(labels))
                if lp.exists():
                    labels_text = lp.read_text()
                else:
                    # Treat as raw string (newline or comma separated)
                    labels_text = str(labels).replace(",", "\n")

            fields: dict = {}
            if model_id:
                fields["model_id"] = (None, model_id)
            if labels_text:
                fields["labels"] = (None, labels_text)

            with model_path.open("rb") as fh:
                files = {"model": (model_path.name, fh, "application/octet-stream")}
                files.update(fields)
                response = self.session.post(
                    upload_url,
                    files=files,
                    timeout=self.timeout,
                )
        try:
            payload = response.json()
        except Exception:
            payload = {"message": response.text}
        if response.status_code >= 400 or payload.get("ok") is False:
            raise DeviceRequestError(response.status_code, payload)
        return payload

    def selectModel(self, model_id: str):
        """Activate a catalog model by id (POST /api/v1/models/select)."""
        return self._request("POST", "/models/select", data={"model_id": model_id})

    def removeModel(self, model_id: Optional[str] = None):
        """Delete a catalog model.

        With model_id: DELETE /api/v1/models/<id>  (catalog-aware, per debug.md §6).
        Without:       DELETE /api/v1/models        (legacy active-model delete).
        """
        if model_id:
            return self._request("DELETE", f"/models/{model_id}")
        return self._request("DELETE", "/models")

    def loadModel(self, model_id: str = "default-tflite"):
        """Load/select an installed model by its catalog id.

        Prefers POST /api/v1/models/select (catalog-aware, persists active id)
        and falls back to /api/v1/runtime/load for backward compatibility.
        """
        try:
            return self.selectModel(model_id)
        except Exception:
            return self._request("POST", "/runtime/load", data={"model_id": model_id})

    def run(self, tensor: Union[BytesLike, Iterable[float]], dtype: str = "float32", shape=None):
        """Run inference with a generic tensor payload.

        For Phase 2 firmware, the binary body is passed to the existing runtime.
        Float iterables are packed as little-endian float32 for compatibility.
        """
        if isinstance(tensor, (bytes, bytearray, memoryview)):
            body = bytes(tensor)
        else:
            values = [float(v) for v in tensor]
            body = struct.pack(f"{len(values)}f", *values)
            dtype = "float32"

        headers = {
            "Content-Type": "application/octet-stream",
            "X-NeuralEdge-DType": dtype,
        }
        if shape is not None:
            headers["X-NeuralEdge-Shape"] = ",".join(str(int(v)) for v in shape)
        return self._request("POST", "/runtime/run", data=body, headers=headers)

    def profile(self):
        return self._request("GET", "/runtime/profile")

    def deviceInfo(self):
        return self._request("GET", "/device/info")

    def health(self):
        return self._request("GET", "/device/health")
