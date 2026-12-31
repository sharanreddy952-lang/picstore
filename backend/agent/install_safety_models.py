"""Download the pinned public models needed by the local safety checks."""
from pathlib import Path

from huggingface_hub import snapshot_download
from torch.hub import download_url_to_file


ROOT = Path(__file__).resolve().parents[1] / "data" / "safety-models"


def main():
    ROOT.mkdir(parents=True, exist_ok=True)
    snapshot_download(
        "protectai/deberta-v3-base-prompt-injection-v2",
        revision="90c9989b1a342275dd0d1a95aad283c04e075671",
        local_dir=ROOT / "injection",
        allow_patterns=["*.json", "*.safetensors", "*.model", "*.txt"],
        ignore_patterns=["onnx/*"],
    )
    snapshot_download(
        "albert/albert-base-v2",
        revision="8e2f239c5f8a2c0f253781ca60135db913e5c80c",
        local_dir=ROOT / "albert",
        allow_patterns=["*.json", "*.model", "*.txt"],
    )
    snapshot_download(
        "Falconsai/nsfw_image_detection",
        revision="96cb0d0342c7afb80cab76ecc58b265fa44da256",
        local_dir=ROOT / "image-safety",
        allow_patterns=["*.json", "*.safetensors"],
    )
    # GitHub's release does not publish a digest; pin the downloaded release artifact.
    download_url_to_file(
        "https://github.com/unitaryai/detoxify/releases/download/v0.1.2/original-albert-0e1d6498.ckpt",
        str(ROOT / "original-albert-0e1d6498.ckpt"),
        hash_prefix="c853aed2fb4de6cba1617a0ec2c9c04b881b5220b2da39eee7d24e5a4277c68f",
    )


if __name__ == "__main__":
    main()
