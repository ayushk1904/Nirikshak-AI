"""Publish only the prepared Space package using the user's local HF login."""
import argparse
from pathlib import Path
import ssl

import httpx
from huggingface_hub import HfApi, get_token, set_client_factory


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--repo', default='ayushk1904/nirikshak-ai')
    parser.add_argument('--check', action='store_true', help='Validate account and hardware without uploading')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    folder = root / 'artifacts' / 'huggingface-upload'
    expected = {'app.py', 'application.zip', 'README.md', 'requirements.txt',
                'requirements-inference.txt', 'packages.txt'}
    if not folder.is_dir() or {p.name for p in folder.iterdir()} != expected:
        raise SystemExit('Run npm run prepare:space to prepare the six deployment files first.')
    if not get_token():
        raise SystemExit('Sign in first: python -c "from huggingface_hub import login; login()"')
    # Use OS-trusted roots, including managed Windows certificate authorities.
    set_client_factory(lambda: httpx.Client(verify=ssl.create_default_context(),
                                            follow_redirects=True, timeout=60))
    api = HfApi()
    account = api.whoami()['name']
    if args.repo.split('/')[0] != account:
        raise SystemExit(f'Signed in as {account}; select a Space owned by that account.')
    runtime = api.get_space_runtime(args.repo)
    hardware = getattr(runtime.requested_hardware, 'value', runtime.requested_hardware)
    if hardware not in ('zero-a10g', 'zero-gpu', 'zero'):
        raise SystemExit('The target Space must already use free ZeroGPU hardware. No paid hardware will be provisioned.')
    print(f'Account: {account}; Space: {args.repo}; hardware: {hardware}')
    if args.check:
        print('Deployment package and account verified. No files uploaded.')
        return
    result = api.upload_folder(repo_id=args.repo, repo_type='space', folder_path=str(folder),
                               allow_patterns=sorted(expected),
                               commit_message='Deploy Nirikshak dashboard and model with ZeroGPU')
    print(f'Published commit: {result.oid}')
    print(f'Space: https://huggingface.co/spaces/{args.repo}')
    print('A successful upload starts a build; verify the running app before sharing it.')


if __name__ == '__main__':
    main()
