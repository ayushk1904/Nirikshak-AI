"""Decode and resize video with NVIDIA hardware, with an OpenCV fallback upstream."""
from pathlib import Path
import subprocess


class GPUDecoder:
    def __init__(self, source, size, device, log_path):
        import imageio_ffmpeg
        self.width, self.height = size
        if self.width % 2 or self.height % 2:
            raise ValueError('Hardware decode requires even frame dimensions.')
        self.log_path = Path(log_path)
        self.log = self.log_path.open('wb')
        index = str(device).split(':')[-1].split(',')[0]
        if index == 'cuda':
            index = '0'
        command = [imageio_ffmpeg.get_ffmpeg_exe(), '-hide_banner', '-loglevel', 'error',
                   '-hwaccel', 'cuda', '-hwaccel_device', index, '-hwaccel_output_format', 'cuda',
                   '-i', str(source), '-vf', f'scale_cuda={self.width}:{self.height}:format=nv12,hwdownload,format=nv12',
                   '-an', '-sn', '-fps_mode', 'passthrough', '-pix_fmt', 'bgr24', '-f', 'rawvideo', 'pipe:1']
        try:
            self.process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=self.log,
                                            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
            self.first = self._read()
            if self.first is None:
                self.close()
                raise RuntimeError(self.log_path.read_text(errors='replace')[-500:] or 'Hardware decoder produced no frames.')
        except Exception:
            if hasattr(self, 'process') and self.process.poll() is None:
                self.process.terminate()
                self.process.wait(timeout=5)
            self.log.close()
            raise

    def _read(self):
        import numpy as np
        expected = self.width * self.height * 3
        data = self.process.stdout.read(expected)
        if not data:
            return None
        if len(data) != expected:
            raise ValueError('Hardware decoder stopped in the middle of a frame.')
        return np.frombuffer(data, dtype=np.uint8).reshape((self.height, self.width, 3))

    def read(self):
        if self.first is not None:
            image, self.first = self.first, None
        else:
            image = self._read()
        return image is not None, image

    def close(self):
        self.process.stdout.close()
        if self.process.poll() is None:
            self.process.terminate()
        try:
            self.process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.process.kill()
            self.process.wait()
        self.log.close()
