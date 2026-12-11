"""Gradio/ZeroGPU gateway for the existing Nirikshak dashboard and Node API."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

import gradio as gr
import httpx
import spaces
from fastapi import Request
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.background import BackgroundTask

# This file is copied to the Space root by prepare-space.mjs.
ROOT = Path(__file__).resolve().parent
if not (ROOT / 'scripts').is_dir():
    ROOT = ROOT.parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))


def create_app(root, model, gpu=spaces.GPU, backend='http://127.0.0.1:5173'):
    storage = Path(os.environ.get('NIRIKSHAK_STORAGE', root / 'artifacts' / 'uploads')).resolve()
    app = gr.Server()

    def gpu_duration(job_id: str):
        if not re.fullmatch(r'[a-f0-9-]{36}', job_id):
            raise gr.Error('Invalid video session.')
        output = storage / job_id
        if not (output / 'job.json').is_file() or (output / 'cancelled').exists():
            raise gr.Error('Upload a new video before requesting analysis.')
        import cv2
        from cloud_duration import estimate_gpu_seconds
        capture = cv2.VideoCapture(str(output / 'video.mp4'))
        try:
            return estimate_gpu_seconds(capture.get(cv2.CAP_PROP_FRAME_COUNT))
        finally:
            capture.release()

    @app.api(name='analyze', concurrency_limit=1)
    @gpu(duration=gpu_duration)
    def analyze_job(job_id: str) -> str:
        """Analyze an uploaded recording using the visitor's ZeroGPU quota."""
        if not re.fullmatch(r'[a-f0-9-]{36}', job_id):
            raise gr.Error('Invalid video session.')
        output = storage / job_id
        config_file = output / 'job.json'
        if not config_file.is_file() or (output / 'cancelled').exists():
            raise gr.Error('Upload a new video before requesting analysis.')
        # A session can be dispatched only once, even if its URL is reopened.
        try:
            with (output / 'dispatched').open('x'):
                pass
        except FileExistsError:
            raise gr.Error('This recording has already been submitted.') from None

        def emit(event):
            if (output / 'cancelled').exists():
                raise RuntimeError('Analysis cancelled.')
            with (output / 'events.jsonl').open('a', encoding='utf-8') as stream:
                stream.write(json.dumps(event, separators=(',', ':')) + '\n')

        try:
            from inference_engine import analyze
            config = json.loads(config_file.read_text(encoding='utf-8'))
            # The paths come from the local upload API, never from API arguments.
            analyze(config['video'], config['model'], config['output'], config['assetBase'],
                    emit=emit, name=config['name'], cached_model=model, preparation=config.get('preparation'))
        except Exception as error:
            if not (output / 'cancelled').exists():
                emit({'type': 'error', 'message': str(error) or 'Cloud analysis failed.'})
            raise gr.Error(str(error) or 'Cloud analysis failed.') from error
        finally:
            # Write the terminator even after cancellation.
            with (output / 'events.jsonl').open('a', encoding='utf-8') as stream:
                stream.write('{"type":"job-end"}\n')
        return job_id

    async def proxy(request: Request):
        # Keep the public Host header so the Node API's origin checks still work
        # behind Hugging Face's HTTPS proxy. Never buffer a full MP4 in RAM.
        excluded = {'connection', 'transfer-encoding', 'keep-alive'}
        headers = {key: value for key, value in request.headers.items() if key not in excluded}
        client = httpx.AsyncClient(trust_env=False, timeout=httpx.Timeout(600, connect=10))
        target = backend + request.url.path
        if request.url.query:
            target += '?' + request.url.query
        try:
            upstream = await client.send(client.build_request(request.method, target,
                                          headers=headers, content=request.stream()), stream=True)
        except httpx.HTTPError:
            await client.aclose()
            return JSONResponse({'error': 'The analysis service is starting. Please retry.'}, status_code=503)

        async def close():
            await upstream.aclose()
            await client.aclose()

        return StreamingResponse(upstream.aiter_raw(), status_code=upstream.status_code,
                                 headers={key: value for key, value in upstream.headers.items()
                                          if key not in excluded}, background=BackgroundTask(close))

    # Explicit routes leave Gradio's config, queue, auth and API routes intact.
    app.add_api_route('/', proxy, methods=['GET', 'HEAD'])
    app.add_api_route('/index.html', proxy, methods=['GET', 'HEAD'])
    for prefix in ('src', 'public'):
        app.add_api_route('/' + prefix + '/{asset:path}', proxy, methods=['GET', 'HEAD'])
    app.add_api_route('/api/{endpoint:path}', proxy, methods=['GET', 'HEAD', 'POST', 'PUT', 'OPTIONS'])
    return app


def main():
    # GPU allocation belongs to the decorated Python process. FFmpeg subprocesses
    # do not inherit ZeroGPU's CUDA context, so decode on the CPU in this runtime.
    os.environ['NIRIKSHAK_GPU_DECODE'] = '0'
    from ultralytics import YOLO
    import torch
    import cv2
    import numpy as np

    weights = Path(os.environ.get('NIRIKSHAK_MODEL', ROOT / 'models' / 'model.pt')).resolve()
    if not weights.is_file():
        raise RuntimeError('Model weights are missing. Run npm run prepare:space before deploying.')
    model = YOLO(str(weights))
    # Import and prepare tracking on CPU before spending a visitor's GPU quota.
    # Moving the model afterward resets its CPU predictor.
    torch.set_num_threads(min(4, os.cpu_count() or 1))
    cv2.setNumThreads(2)
    model.track(np.zeros((540, 960, 3), dtype=np.uint8), device='cpu', imgsz=960,
                tracker=str(ROOT / 'scripts' / 'drone-tracker.yaml'), verbose=False)
    # ZeroGPU emulates CUDA outside the callback and materializes it on request.
    if torch.cuda.is_available():
        model.to('cuda')
    environment = {**os.environ, 'HOST': '127.0.0.1', 'PORT': '5173',
                   'NIRIKSHAK_RUNTIME': 'zerogpu', 'NIRIKSHAK_MODEL': str(weights)}
    node = subprocess.Popen(['node', 'scripts/serve.mjs'], cwd=ROOT, env=environment)
    try:
        with httpx.Client(trust_env=False) as client:
            for _ in range(100):
                if node.poll() is not None:
                    raise RuntimeError('The dashboard API could not start.')
                try:
                    if client.get('http://127.0.0.1:5173/api/health').status_code == 200:
                        break
                except httpx.HTTPError:
                    pass
                time.sleep(0.1)
            else:
                raise RuntimeError('The dashboard API did not become ready.')
        app = create_app(ROOT, model)
        app.launch(server_name='0.0.0.0', server_port=int(os.environ.get('PORT', 7860)),
                   show_error=True, ssr_mode=False, blocked_paths=[str(ROOT / 'models'), str(ROOT / '.git')])
    finally:
        node.terminate()
        try:
            node.wait(timeout=10)
        except subprocess.TimeoutExpired:
            node.kill()


if __name__ == '__main__':
    main()
