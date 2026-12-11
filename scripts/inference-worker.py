"""Run videos while keeping the GPU/model warm between independent sessions."""
import contextlib
import json
from pathlib import Path
import sys

event_stream = sys.stdout


def emit(event):
    print(json.dumps(event, separators=(',', ':')), file=event_stream, flush=True)


def run(config_file, cached_model=None):
    config = json.loads(Path(config_file).read_text(encoding='utf-8'))
    from inference_engine import analyze
    return analyze(config['video'], config['model'], config['output'], config['assetBase'],
                   emit=emit, name=config['name'], cached_model=cached_model, preparation=config.get('preparation'))


def serve(model_path):
    import os
    import cv2
    import numpy as np
    import torch
    from ultralytics import YOLO
    torch.set_num_threads(min(4, os.cpu_count() or 1))
    cv2.setNumThreads(2)
    torch.backends.cudnn.benchmark = False
    cuda = torch.cuda.is_available()
    model = YOLO(model_path)
    options = {'persist': True, 'tracker': str(Path(__file__).with_name('drone-tracker.yaml')),
               'device': '0' if cuda else 'cpu', 'quantize': 16 if cuda else 32, 'imgsz': 960, 'verbose': False}
    # Pay imports, device initialization and kernel warmup once before an upload.
    for shape in ((960, 540, 3), (540, 960, 3)):
        model.track(np.zeros(shape, dtype=np.uint8), **options)
    emit({'type': 'ready', 'accelerated': cuda})
    for line in sys.stdin:
        try:
            command = json.loads(line)
            run(command['configFile'], model)
        except Exception as error:
            emit({'type': 'error', 'message': str(error) or 'Video analysis failed.'})
        finally:
            emit({'type': 'job-end'})


try:
    with contextlib.redirect_stdout(sys.stderr):
        if sys.argv[1] == '--serve':
            serve(sys.argv[2])
        else:
            run(sys.argv[1])
except ImportError:
    emit({'type': 'error', 'message': 'Inference dependencies are missing. Install them with python -m pip install -r requirements-inference.txt, then try again.'})
    sys.exit(1)
except Exception as error:
    emit({'type': 'error', 'message': str(error) or 'Video analysis failed.'})
    sys.exit(1)
