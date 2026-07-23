class NeuralEdgeError(RuntimeError):
    """Raised when a NeuralEdge device request fails."""


class DeviceRequestError(NeuralEdgeError):
    """Raised when the device returns a non-success response."""

    def __init__(self, status_code, payload):
        self.status_code = status_code
        self.payload = payload
        message = payload.get("message") if isinstance(payload, dict) else str(payload)
        super().__init__(f"NeuralEdge request failed ({status_code}): {message}")
