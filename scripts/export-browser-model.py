"""Export one dynamic detector, specialized to a fixed shape for each WebGPU session."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import re


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--model', required=True)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    model_path = Path(args.model).resolve()
    digest = hashlib.sha256(model_path.read_bytes()).hexdigest()
    output = root / 'public' / 'browser-model'
    output.mkdir(parents=True, exist_ok=True)
    manifest_file = output / 'manifest.json'
    if manifest_file.is_file():
        manifest = json.loads(manifest_file.read_text())
        cached = output / manifest.get('model', {}).get('file', 'missing.onnx')
        if manifest.get('sourceSha256') == digest and manifest.get('exportVersion') == 3 and cached.is_file() and hashlib.sha256(cached.read_bytes()).hexdigest() == manifest['model']['sha256']:
            print('Browser model exports are current.')
            return
    import torch
    import onnx
    from ultralytics import YOLO
    torch.set_num_threads(4)
    staging = root / 'artifacts' / 'browser-export'
    staging.mkdir(parents=True, exist_ok=True)
    shutil.copy2(model_path, staging / 'detector.pt')
    model = YOLO(str(staging / 'detector.pt'))
    exported = Path(model.export(format='onnx', imgsz=[960, 544], opset=17, simplify=False, dynamic=True,
                                 batch=4, device='cpu', quantize=32, nms=False))
    graph = onnx.load(str(exported))
    onnx.checker.check_model(graph)
    if graph.graph.output[0].type.tensor_type.shape.dim[1].dim_value != len(model.names) + 4:
        raise RuntimeError('Browser analysis requires the raw YOLO class-score detection head used by this project.')
    graph_digest = hashlib.sha256(exported.read_bytes()).hexdigest()
    name = f'detector-{graph_digest[:12]}.onnx'
    shutil.copy2(exported, output / name)
    # This is a generated-only folder. Retire only exports bearing our naming
    # pattern so previous orientations do not bloat the deployment package.
    for previous in output.glob('detector-*.onnx'):
        if previous.name != name and re.fullmatch(r'detector-(?:(?:portrait|landscape|square)-)?[a-f0-9]{12}\.onnx', previous.name):
            previous.unlink()
    manifest = {'exportVersion': 3, 'sourceSha256': digest, 'sourceFile': model_path.name, 'confidenceThreshold': 0.25,
                'model': {'file': name, 'sha256': graph_digest, 'classes': list(model.names.values()), 'strides': [8, 16, 32]}}
    manifest_file.write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    print('Browser models prepared:', manifest_file)


if __name__ == '__main__':
    main()
