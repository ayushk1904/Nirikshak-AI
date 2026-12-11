"""Generate real, timestamped YOLO detections for the static patrol dashboard."""
import argparse
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
os.environ.setdefault('YOLO_CONFIG_DIR', str(ROOT / 'artifacts' / 'ultralytics'))


def choose_file(value, folder, extension):
    if value:
        path = Path(value)
        if not path.is_absolute():
            path = ROOT / path
        if not path.is_file():
            raise ValueError(f'File does not exist: {path}')
        return path
    candidates = sorted((ROOT / folder).glob(f'*{extension}'))
    if len(candidates) != 1:
        raise ValueError(f'Expected one {extension} file in {folder}/; use --{ "model" if folder == "models" else "video" } to choose a file.')
    return candidates[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model', help='Weights file; defaults to the only .pt in models/')
    parser.add_argument('--video', help='Video file; defaults to the only .mp4 in videos/')
    parser.add_argument('--imgsz', type=int, default=960)
    parser.add_argument('--confidence', type=float, default=0.25)
    parser.add_argument('--sample-fps', type=float, help='Saved samples per second; by default save every frame. Tracking always processes every frame.')
    parser.add_argument('--device', help='Ultralytics device, e.g. cpu or 0; defaults to automatic selection')
    args = parser.parse_args()
    if (args.sample_fps is not None and args.sample_fps <= 0) or args.imgsz <= 0 or not 0 < args.confidence <= 1:
        parser.error('sample-fps and imgsz must be positive; confidence must be in (0, 1].')
    try:
        model_path = choose_file(args.model, 'models', '.pt')
        video_path = choose_file(args.video, 'videos', '.mp4')
    except ValueError as error:
        parser.error(str(error))
    from inference_engine import analyze

    def report(event):
        if event['type'] == 'sample':
            sample = event['frame']
            print(f"  {sample['time']}: {len(sample['detections'])} detections", flush=True)

    payload = analyze(video_path, model_path, ROOT / 'public' / 'inference', './public/inference', emit=report, name='Drone sample', image_size=args.imgsz, confidence=args.confidence, sample_fps=args.sample_fps, device=args.device)
    print(f"Ready: {len(payload['frames'])} sampled frames. Start the dashboard with npm start.", flush=True)


if __name__ == '__main__':
    main()
