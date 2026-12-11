import importlib.util
import json
from pathlib import Path
from contextlib import contextmanager
import shutil
import uuid
import unittest

TEST_ROOT = Path(__file__).resolve().parents[1] / 'artifacts/test-datasets'
TEST_ROOT.mkdir(parents=True, exist_ok=True)


@contextmanager
def dataset_directory():
    root = TEST_ROOT / f'fixture-{uuid.uuid4()}'
    root.mkdir()
    try:
        yield root
    finally:
        target = root.resolve()
        if target.parent != TEST_ROOT.resolve() or not target.name.startswith('fixture-'):
            raise ValueError('Unexpected fixture cleanup path')
        shutil.rmtree(target)

spec = importlib.util.spec_from_file_location('finetune_model', Path(__file__).resolve().parents[1] / 'scripts/finetune-model.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class DatasetValidationTest(unittest.TestCase):
    def fixture(self, root, reviewed=True, same_video=False):
        items = []
        for split in ('train', 'val'):
            (root / 'images' / split).mkdir(parents=True)
            (root / 'labels' / split).mkdir(parents=True)
            (root / 'images' / split / 'sample.jpg').write_bytes(b'fixture')
            (root / 'labels' / split / 'sample.txt').write_text('0 0.5 0.5 0.2 0.2')
            items.append({'id': 'sample', 'image': f'images/{split}/sample.jpg', 'split': split, 'sourceVideo': 'same' if same_video else split, 'reviewed': reviewed})
        (root / 'review.json').write_text(json.dumps({'names': ['car'], 'items': items}))

    def test_unreviewed_predictions_cannot_start_training(self):
        with dataset_directory() as directory:
            root = Path(directory)
            self.fixture(root, reviewed=False)
            with self.assertRaisesRegex(ValueError, 'human review'):
                module.validate_dataset(root)

    def test_adjacent_frames_of_the_same_source_cannot_leak_between_train_and_val(self):
        with dataset_directory() as directory:
            root = Path(directory)
            self.fixture(root, same_video=True)
            with self.assertRaisesRegex(ValueError, 'different source videos'):
                module.validate_dataset(root)

    def test_approved_valid_labels_pass_but_invalid_class_ids_do_not(self):
        with dataset_directory() as directory:
            root = Path(directory)
            self.fixture(root)
            self.assertEqual(len(module.validate_dataset(root)['items']), 2)
            (root / 'labels/train/sample.txt').write_text('4 0.5 0.5 0.2 0.2')
            with self.assertRaisesRegex(ValueError, 'Invalid class'):
                module.validate_dataset(root)


if __name__ == '__main__':
    unittest.main()
