"""Shared, incremental video detection for uploads and the offline analyzer."""
from collections import Counter
from datetime import datetime, timezone
import hashlib
import os
from pathlib import Path
import shutil
import time

ROOT = Path(__file__).resolve().parent.parent
os.environ.setdefault('YOLO_CONFIG_DIR', str(ROOT / 'artifacts' / 'ultralytics'))


def timestamp(seconds):
    millis = round(seconds * 1000)
    hours, millis = divmod(millis, 3600000)
    minutes, millis = divmod(millis, 60000)
    seconds, millis = divmod(millis, 1000)
    return f'{hours:02}:{minutes:02}:{seconds:02}.{millis:03}'


def analyze(video_path, model_path, output, asset_base, emit=lambda event: None, name=None, image_size=960, confidence=0.25, sample_fps=None, device=None, cached_model=None, preparation=None):
    started = time.perf_counter()
    import cv2
    import torch
    from ultralytics import YOLO
    from ultralytics.utils import YAML
    from repeated_objects import AppearanceGallery
    from track_classes import TrackClasses

    video_path, model_path, output = Path(video_path), Path(model_path), Path(output)
    cap = cv2.VideoCapture(str(video_path))
    decoder = None
    if not cap.isOpened():
        raise ValueError('This MP4 could not be decoded. Try exporting it with an H.264 video codec.')
    try:
        selected_device = device or ('0' if torch.cuda.is_available() else 'cpu')
        accelerated = str(selected_device) != 'cpu' and torch.cuda.is_available()
        # More CPU threads can make a nano model slower and starve video decoding.
        torch.set_num_threads(min(4, os.cpu_count() or 1))
        cv2.setNumThreads(2)
        if accelerated:
            # Exhaustive autotuning adds a long first-frame delay on this GPU.
            torch.backends.cudnn.benchmark = False
        fps = cap.get(cv2.CAP_PROP_FPS)
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        width, height = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        if fps <= 0 or total_frames <= 0 or width <= 0 or height <= 0:
            raise ValueError('The video has no usable frames or frame rate.')
        emit({'type': 'loading', 'message': 'Loading the detection model…'})
        model = cached_model if cached_model is not None else YOLO(str(model_path))
        if model.task != 'detect':
            raise ValueError('The configured weights must be an object detection model.')
        if model.predictor:
            for tracker in getattr(model.predictor, 'trackers', []):
                tracker.reset()
        if sample_fps is not None and sample_fps <= 0:
            raise ValueError('Sample frame rate must be positive.')
        stride = max(1, round(fps / sample_fps)) if sample_fps else 1
        images = output / 'frames'
        images.mkdir(parents=True, exist_ok=True)
        tracker_path = output / 'tracker.yaml'
        tracker_config = YAML.load(ROOT / 'scripts' / 'drone-tracker.yaml')
        tracker_config.update(track_high_thresh=confidence, new_track_thresh=confidence,
                              track_low_thresh=min(confidence, 0.1))
        YAML.save(tracker_path, tracker_config)
        # ndarray inputs carry no source FPS; set it before each tracking update.
        previous_fps_callback = getattr(model, '_nirikshak_fps_callback', None)
        if previous_fps_callback in model.callbacks.get('on_predict_start', []):
            model.callbacks['on_predict_start'].remove(previous_fps_callback)
        model._nirikshak_fps_callback = lambda predictor: setattr(predictor.dataset, 'fps', fps)
        model.add_callback('on_predict_start', model._nirikshak_fps_callback)
        gallery = AppearanceGallery()
        track_classes = TrackClasses()
        scale = min(1.0, image_size / max(width, height))
        working_size = (max(1, round(width * scale)), max(1, round(height * scale)))
        if accelerated and os.environ.get('NIRIKSHAK_GPU_DECODE', '1') != '0':
            try:
                from gpu_decoder import GPUDecoder
                decoder = GPUDecoder(video_path, working_size, selected_device, output / 'decoder.log')
            except (ImportError, OSError, RuntimeError, ValueError):
                # Unsupported codecs/builds still use the complete CPU decode path.
                decoder = None
        if video_path.resolve() != (output / 'video.mp4').resolve():
            shutil.copy2(video_path, output / 'video.mp4')
        payload = {
            'schemaVersion': 1, 'id': 'drone', 'name': name or video_path.name,
            'generatedAt': datetime.now(timezone.utc).isoformat(),
            'model': {'file': model_path.name, 'sha256': hashlib.sha256(model_path.read_bytes()).hexdigest(), 'classes': list(model.names.values()), 'imageSize': image_size, 'confidenceThreshold': confidence},
            'video': {'file': name or video_path.name, 'url': f'{asset_base}/video.mp4', 'fps': fps, 'width': width, 'height': height, 'frameCount': total_frames, 'duration': total_frames / fps},
            'sampleInterval': stride / fps,
            'tracking': {'method': 'botsort', 'reidentification': True, 'scope': 'video', 'processedFps': fps,
                         'recoveryConfidence': min(confidence, 0.1), 'repeatAbsenceSeconds': 1.0,
                         'appearanceMatchThreshold': 0.97, 'classConsistency': 'weighted-track-consensus'},
            'runtime': {'device': selected_device, 'accelerated': accelerated,
                        'workingWidth': working_size[0], 'workingHeight': working_size[1],
                        'decoder': 'nvdec' if decoder else 'opencv'},
            'frames': [],
        }
        if preparation:
            payload['preparation'] = preparation
        emit({'type': 'metadata', 'manifest': payload})
        frame_index = 0
        first_frame_seconds = None
        while True:
            ok, image = decoder.read() if decoder else cap.read()
            if not ok:
                break
            # YOLO already reduces the frame to imgsz. Resize once before both
            # tracking and inference so optical flow does not scan full 4K frames.
            if (image.shape[1], image.shape[0]) != working_size:
                image = cv2.resize(image, working_size, interpolation=cv2.INTER_LINEAR)
            # Feed every decoded frame to the same tracker, even for sparse exports.
            # Low-score observations can recover an existing track without starting a new one.
            options = {'imgsz': image_size, 'conf': min(confidence, 0.1), 'verbose': False,
                       'persist': True, 'tracker': str(tracker_path),
                       'device': selected_device, 'quantize': 16 if accelerated else 32}
            result = model.track(image, **options)[0]
            if result.boxes.is_track:
                for track_id, class_id, score in zip(result.boxes.id.cpu().tolist(), result.boxes.cls.cpu().tolist(), result.boxes.conf.cpu().tolist()):
                    track_classes.observe(int(track_id), int(class_id), score)
            seconds = frame_index / fps
            active_tracks = {int(track.track_id): track for track in model.predictor.trackers[0].tracked_stracks}
            identities = gallery.update([
                {'trackId': track_id, 'classId': track_classes.label(track_id, int(track.cls)), 'feature': getattr(track, 'smooth_feat', None)}
                for track_id, track in active_tracks.items() if track.is_activated
            ], seconds)
            if frame_index % stride == 0:
                detections = []
                ids = result.boxes.id.cpu().tolist() if result.boxes.is_track else [None] * len(result.boxes)
                for box, score, class_id, track_id in zip(result.boxes.xyxyn.cpu().tolist(), result.boxes.conf.cpu().tolist(), result.boxes.cls.cpu().tolist(), ids):
                    # Unconfirmed detections still obey the user's confidence threshold.
                    if track_id is None and score < confidence:
                        continue
                    detection = {'classId': int(class_id), 'label': model.names[int(class_id)], 'confidence': round(score, 5), 'box': [round(max(0, min(1, value)), 6) for value in box]}
                    if track_id is not None:
                        detection['trackId'] = int(track_id)
                        detection.update(identities.get(int(track_id), {'objectId': int(track_id), 'possibleRepeat': False}))
                        if int(track_id) in track_classes.tracks:
                            class_id, score, classification = track_classes.classification(int(track_id))
                            detection.update(rawClassId=detection['classId'], rawLabel=detection['label'], rawConfidence=detection['confidence'],
                                             classId=class_id, label=model.names[class_id], confidence=score, classification=classification)
                    detections.append(detection)
                sample_id = len(payload['frames']) + 1
                filename = f'frame-{sample_id:06}.jpg'
                if not cv2.imwrite(str(images / filename), image, [cv2.IMWRITE_JPEG_QUALITY, 80]):
                    raise RuntimeError('An analyzed image could not be saved. Check available disk space.')
                sample = {'id': sample_id, 'sourceFrame': frame_index, 'seconds': seconds, 'time': timestamp(seconds), 'image': f'{asset_base}/frames/{filename}', 'detections': detections}
                payload['frames'].append(sample)
                elapsed = time.perf_counter() - started
                if first_frame_seconds is None:
                    first_frame_seconds = elapsed
                rate = frame_index / max(0.001, elapsed - first_frame_seconds) if frame_index >= 10 else None
                emit({'type': 'sample', 'frame': sample, 'progress': min(0.99, (frame_index + stride) / total_frames),
                      'processingFps': rate, 'etaSeconds': (total_frames - frame_index - 1) / rate if rate else None})
            frame_index += 1
        if not payload['frames']:
            raise ValueError('No video frames could be analyzed.')
        if frame_index < total_frames:
            raise ValueError(f'Video decoding stopped early ({frame_index} of {total_frames} frames). Try a different MP4 export.')
        payload['video']['frameCount'] = frame_index
        payload['video']['duration'] = frame_index / fps
        payload['summary'] = {'sampledFrames': len(payload['frames']), 'detectionCount': sum(len(frame['detections']) for frame in payload['frames']), 'classCounts': dict(Counter(d['label'] for frame in payload['frames'] for d in frame['detections']))}
        payload['summary']['repeatedObjects'] = [
            {**item, 'label': model.names[item['classId']]} for item in gallery.repeated_objects()
        ]
        elapsed = time.perf_counter() - started
        payload['summary']['performance'] = {**payload['runtime'], 'elapsedSeconds': elapsed,
                                              'processedFps': frame_index / elapsed, 'firstFrameSeconds': first_frame_seconds}
        temporary = output / 'patrol.json.tmp'
        import json
        temporary.write_text(json.dumps(payload, separators=(',', ':')), encoding='utf-8')
        temporary.replace(output / 'patrol.json')
        emit({'type': 'complete', 'summary': payload['summary'], 'video': payload['video']})
        return payload
    finally:
        if decoder:
            decoder.close()
        cap.release()
