"""Review proposed boxes locally and save explicitly approved YOLO labels."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
from pathlib import Path
import threading
from urllib.parse import urlparse, parse_qs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dataset', type=Path, default=Path(__file__).resolve().parents[1] / 'artifacts/training/vehicle-consistency')
    parser.add_argument('--port', type=int, default=5174)
    args = parser.parse_args()
    root = args.dataset.resolve()
    review_path = root / 'review.json'
    review = json.loads(review_path.read_text(encoding='utf-8'))
    items = {item['id']: item for item in review['items']}
    lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        def respond(self, status, data, content_type='application/json'):
            body = json.dumps(data).encode() if content_type == 'application/json' else data
            self.send_response(status)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            url = urlparse(self.path)
            if url.path == '/':
                self.respond(200, Path(__file__).with_name('training-review.html').read_bytes(), 'text/html; charset=utf-8')
            elif url.path == '/manifest':
                self.respond(200, review)
            elif url.path == '/image':
                item = items.get(parse_qs(url.query).get('id', [''])[0])
                image_path = (root / item['image']).resolve() if item else None
                if not image_path or not image_path.is_relative_to(root) or not image_path.is_file():
                    self.respond(404, {'error': 'Image not found.'})
                else:
                    self.respond(200, image_path.read_bytes(), 'image/jpeg')
            else:
                self.respond(404, {'error': 'Not found.'})

        def do_POST(self):
            host = self.headers.get('Host', '')
            if self.path != '/labels' or self.headers.get('Origin') not in (None, f'http://{host}') or host not in (f'localhost:{args.port}', f'127.0.0.1:{args.port}'):
                self.respond(403, {'error': 'Use the local review page.'})
                return
            try:
                length = int(self.headers.get('Content-Length', 0))
                if self.headers.get('Content-Type') != 'application/json' or not 0 < length < 2_000_000:
                    raise ValueError('Invalid review request.')
                data = json.loads(self.rfile.read(length))
                item = items[data['id']]
                annotations = data['annotations']
                if not isinstance(annotations, list):
                    raise ValueError('Invalid annotations.')
                lines = []
                for annotation in annotations:
                    class_id, box = annotation['classId'], annotation['box']
                    if type(class_id) is not int or not 0 <= class_id < len(review['names']) or len(box) != 4 or not all(type(value) in (float, int) and math.isfinite(value) and 0 <= value <= 1 for value in box):
                        raise ValueError('Invalid class or box.')
                    x1, y1, x2, y2 = box
                    if x1 >= x2 or y1 >= y2:
                        raise ValueError('Boxes must have positive width and height.')
                    lines.append(f'{class_id} {(x1+x2)/2:.6f} {(y1+y2)/2:.6f} {x2-x1:.6f} {y2-y1:.6f}')
                with lock:
                    label_path = root / 'labels' / item['split'] / f"{item['id']}.txt"
                    label_path.parent.mkdir(parents=True, exist_ok=True)
                    label_path.write_text('\n'.join(lines), encoding='utf-8')
                    item.update(annotations=annotations, reviewed=True)
                    temporary = review_path.with_suffix('.tmp')
                    temporary.write_text(json.dumps(review, indent=2), encoding='utf-8')
                    temporary.replace(review_path)
                self.respond(200, {'saved': True})
            except (ValueError, KeyError, TypeError) as error:
                self.respond(400, {'error': str(error)})

        def log_message(self, *args):
            pass

    print(f'Training-label review: http://localhost:{args.port}', flush=True)
    ThreadingHTTPServer(('127.0.0.1', args.port), Handler).serve_forever()


if __name__ == '__main__':
    main()
