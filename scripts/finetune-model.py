"""Validate a reviewed dataset, evaluate the current weights, and fine-tune skyPeak."""
import argparse
import json
import math
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
os.environ.setdefault('YOLO_CONFIG_DIR', str(ROOT / 'artifacts/ultralytics'))


def validate_dataset(root):
    review = json.loads((root / 'review.json').read_text(encoding='utf-8'))
    remaining = sum(not item['reviewed'] for item in review['items'])
    if remaining:
        raise ValueError(f'{remaining} images still need human review. Open the training-label review page and save each corrected image.')
    for split in ('train', 'val'):
        if not any(item['split'] == split for item in review['items']):
            raise ValueError(f'The {split} split is empty. Use separate source videos for training and validation.')
    sources = {split: {item['sourceVideo'] for item in review['items'] if item['split'] == split} for split in ('train', 'val')}
    if sources['train'] & sources['val']:
        raise ValueError('Training and validation must use different source videos.')
    for item in review['items']:
        label_path = root / 'labels' / item['split'] / f"{item['id']}.txt"
        if not (root / item['image']).is_file() or not label_path.is_file():
            raise ValueError(f"Missing reviewed image or labels: {item['id']}")
        for line in label_path.read_text(encoding='utf-8').splitlines():
            values = [float(value) for value in line.split()]
            if len(values) != 5 or not all(math.isfinite(value) for value in values):
                raise ValueError(f'Invalid YOLO label: {label_path}')
            class_id, x, y, width, height = values
            if not class_id.is_integer() or not 0 <= class_id < len(review['names']) or not 0 < width <= 1 or not 0 < height <= 1 or not 0 <= x <= 1 or not 0 <= y <= 1 or x-width/2 < -1e-5 or x+width/2 > 1.00001 or y-height/2 < -1e-5 or y+height/2 > 1.00001:
                raise ValueError(f'Invalid class or box coordinates: {label_path}')
    for split in ('train', 'val'):
        present = {int(line.split()[0]) for item in review['items'] if item['split'] == split
                   for line in (root / 'labels' / split / f"{item['id']}.txt").read_text(encoding='utf-8').splitlines()}
        for name in ('car', 'truck'):
            if name in review['names'] and review['names'].index(name) not in present:
                raise ValueError(f'The {split} split has no reviewed {name} examples. Add correctly labeled examples before training.')
    return review


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dataset', type=Path, default=ROOT / 'artifacts/training/vehicle-consistency')
    parser.add_argument('--model', type=Path, default=ROOT / 'models/skyPeak-11n_best (1).pt')
    parser.add_argument('--device', help='GPU index, or explicitly cpu for slow CPU training')
    parser.add_argument('--epochs', type=int, default=40)
    parser.add_argument('--batch', type=int, default=4)
    parser.add_argument('--imgsz', type=int, default=960)
    parser.add_argument('--dry-run', action='store_true', help='Only validate the reviewed dataset')
    args = parser.parse_args()
    if min(args.epochs, args.batch, args.imgsz) <= 0:
        parser.error('epochs, batch and imgsz must be positive.')
    try:
        review = validate_dataset(args.dataset.resolve())
    except (ValueError, OSError) as error:
        parser.error(str(error))
    if args.dry_run:
        print(f"Validated {len(review['items'])} reviewed images with disjoint training/validation videos.")
        return
    import torch
    from ultralytics import YOLO
    if args.device is None and not torch.cuda.is_available():
        parser.error('CUDA is unavailable. Install CUDA-enabled PyTorch for your GPU, train on another GPU, or explicitly use --device cpu.')
    device = args.device or '0'
    model = YOLO(str(args.model))
    if list(model.names.values()) != review['names']:
        parser.error('The reviewed class names/order must match the existing model.')
    options = {'data': str(args.dataset.resolve() / 'data.yaml'), 'imgsz': args.imgsz, 'device': device,
               'project': str(ROOT / 'artifacts/training-runs')}
    print('Evaluating original weights on the held-out validation video.', flush=True)
    model.val(**options, name='baseline')
    model.train(**options, epochs=args.epochs, batch=args.batch, optimizer='AdamW', lr0=0.0001,
                freeze=10, warmup_epochs=1, patience=10, workers=0, seed=42,
                name='skypeak-finetune', close_mosaic=5)
    best = Path(model.trainer.best)
    print('Evaluating fine-tuned weights on the same held-out validation video.', flush=True)
    YOLO(str(best)).val(**options, name='finetuned-validation')
    print(f'Candidate weights: {best}. Compare car/truck metrics and confusion matrices before selecting these weights for the app.', flush=True)


if __name__ == '__main__':
    main()
