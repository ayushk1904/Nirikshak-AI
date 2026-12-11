"""Reserve ZeroGPU time based on the actual uploaded frame count."""
import math


def estimate_gpu_seconds(frame_count):
    # A conservative 15 fps budget plus allocation/initialization headroom.
    # Keep the existing two-minute ceiling for long or unknown-length inputs.
    if not isinstance(frame_count, (int, float)) or not math.isfinite(frame_count) or frame_count <= 0:
        return 120
    return min(120, max(20, math.ceil(15 + frame_count / 15)))
