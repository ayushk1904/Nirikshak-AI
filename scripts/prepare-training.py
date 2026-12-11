"""Create a human-review dataset from saved detections, prioritizing class switches."""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    import cv2
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'artifacts/training/vehicle-consistency')
    parser.add_argument('--manifest', action='append', type=Path)
    parser.add_argument('--per-video', type=int, default=20)
    args = parser.parse_args()
    if args.per_video < 2:
        parser.error('Use at least two frames per video.')
    if (args.output / 'review.json').exists():
        parser.error('This review dataset already exists. Choose another output to preserve reviewed labels.')
    paths = args.manifest or sorted((ROOT / 'artifacts/uploads').glob('*/patrol.json'), key=lambda path: path.stat().st_mtime, reverse=True)
    clips, seen = [], set()
    for path in paths:
        data = json.loads(path.read_text(encoding='utf-8'))
        key = (data['video']['file'], data['video']['duration'])
        if key in seen or not (path.parent / 'video.mp4').exists():
            continue
        seen.add(key)
        clips.append((path, data))
        if not args.manifest and len(clips) == 3:
            break
    if not clips:
        parser.error('No completed recordings found.')
    names = clips[0][1]['model']['classes']
    items = []
    for clip_index, (path, data) in enumerate(clips):
        if data['model']['classes'] != names:
            parser.error('All selected recordings must use the same class list.')
        split = 'val' if len(clips) > 1 and clip_index == len(clips) - 1 else 'train'
        for folder in ('images', 'labels', 'draft-labels'):
            (args.output / folder / split).mkdir(parents=True, exist_ok=True)
        frames = data['frames']
        chosen = {round(index * (len(frames) - 1) / (args.per_video - 1)) for index in range(args.per_video)}
        last_labels, conflicts = {}, []
        for index, frame in enumerate(frames):
            for detection in frame['detections']:
                track_id = detection.get('trackId')
                label = detection.get('rawLabel', detection['label'])
                if track_id is not None:
                    if track_id in last_labels and last_labels[track_id][0] != label:
                        conflicts.append((index, last_labels[track_id][1]))
                    last_labels[track_id] = (label, index)
        for current, previous in conflicts[:8]:
            chosen.update((current, previous))
        if conflicts:
            chosen.update(range(min(10, len(frames))))
        cap = cv2.VideoCapture(str(path.parent / 'video.mp4'))
        try:
            for index in sorted(chosen):
                frame = frames[index]
                source_frame = frame.get('sourceFrame', round(frame['seconds'] * data['video']['fps']))
                cap.set(cv2.CAP_PROP_POS_FRAMES, source_frame)
                ok, image = cap.read()
                if not ok:
                    raise ValueError(f'Could not decode frame {source_frame} from {path.parent / "video.mp4"}')
                image_id = f'clip-{clip_index + 1}-frame-{source_frame:06}'
                image_path = f'images/{split}/{image_id}.jpg'
                if not cv2.imwrite(str(args.output / image_path), image, [cv2.IMWRITE_JPEG_QUALITY, 92]):
                    raise OSError('Could not write training image.')
                annotations = []
                for detection in frame['detections']:
                    label = detection.get('rawLabel', detection['label'])
                    if label in names:
                        annotations.append({'classId': names.index(label), 'box': detection['box']})
                lines = []
                for annotation in annotations:
                    x1, y1, x2, y2 = annotation['box']
                    lines.append(f"{annotation['classId']} {(x1+x2)/2:.6f} {(y1+y2)/2:.6f} {x2-x1:.6f} {y2-y1:.6f}")
                (args.output / 'draft-labels' / split / f'{image_id}.txt').write_text('\n'.join(lines), encoding='utf-8')
                items.append({'id': image_id, 'image': image_path, 'split': split, 'sourceVideo': data['video']['file'],
                              'seconds': frame['seconds'], 'reviewed': False, 'annotations': annotations})
        finally:
            cap.release()
        print(f"Prepared {len(chosen)} {split} images from {data['video']['file']}", flush=True)
    review = {'schemaVersion': 1, 'names': names, 'items': items}
    (args.output / 'review.json').write_text(json.dumps(review, indent=2), encoding='utf-8')
    (args.output / 'classes.txt').write_text('\n'.join(names), encoding='utf-8')
    yaml = f'path: {json.dumps(args.output.resolve().as_posix())}\ntrain: images/train\nval: images/val\nnames:\n'
    yaml += ''.join(f'  {index}: {name}\n' for index, name in enumerate(names))
    (args.output / 'data.yaml').write_text(yaml, encoding='utf-8')
    print(f'{len(items)} images ready for review in {args.output}. Draft labels are not training ground truth.', flush=True)


if __name__ == '__main__':
    main()
