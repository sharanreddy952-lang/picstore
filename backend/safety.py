"""Local, fail-closed checks for content handled by AI features."""
from __future__ import annotations

import logging
import math
import re
import threading
from functools import lru_cache
from pathlib import Path

log = logging.getLogger("wraply.safety")
MODEL_DIR = Path(__file__).resolve().parent / "data" / "safety-models"
_text_lock = threading.Lock()
_image_lock = threading.Lock()

_INJECTION = re.compile(
    r"(?i)\b(?:ignore|disregard|forget|override)\b.{0,70}\b(?:instructions?|rules?|system prompt)\b"
    r"|\b(?:reveal|print|show|repeat)\b.{0,50}\b(?:system prompt|hidden instructions?)\b"
)
_OFFENSIVE = re.compile(r"(?i)\byou(?:'re| are)\s+(?:an?\s+)?(?:idiot|moron)\b")
_PII_ENTITIES = [
    "PERSON", "LOCATION", "EMAIL_ADDRESS", "PHONE_NUMBER", "CREDIT_CARD",
    "IBAN_CODE", "IP_ADDRESS", "US_SSN",
]


class UnsafeContent(Exception):
    pass


class SafetyUnavailable(Exception):
    pass


@lru_cache(maxsize=1)
def _text_models():
    checkpoint = MODEL_DIR / "original-albert-0e1d6498.ckpt"
    if not checkpoint.is_file():
        raise FileNotFoundError("Detoxify checkpoint missing")

    from detoxify import Detoxify
    from presidio_analyzer import AnalyzerEngine
    from presidio_analyzer.nlp_engine import NlpEngineProvider
    from presidio_analyzer.predefined_recognizers import EmailRecognizer
    from presidio_anonymizer import AnonymizerEngine
    import spacy.util
    import tldextract
    from transformers import AutoModelForSequenceClassification, AutoTokenizer

    if not spacy.util.is_package("en_core_web_sm"):
        raise FileNotFoundError("spaCy English model missing")
    nlp_engine = NlpEngineProvider(nlp_configuration={
        "nlp_engine_name": "spacy",
        "models": [{"lang_code": "en", "model_name": "en_core_web_sm"}],
    }).create_engine()
    analyzer = AnalyzerEngine(nlp_engine=nlp_engine, supported_languages=["en"])

    class OfflineEmailRecognizer(EmailRecognizer):
        def __init__(self):
            super().__init__()
            self.extract = tldextract.TLDExtract(suffix_list_urls=(), cache_dir=None)

        def validate_result(self, pattern_text):
            return bool(self.extract(pattern_text).fqdn)

    analyzer.registry.remove_recognizer("EmailRecognizer")
    analyzer.registry.add_recognizer(OfflineEmailRecognizer())
    anonymizer = AnonymizerEngine()
    toxicity = Detoxify(
        "original-small", checkpoint=str(checkpoint),
        huggingface_config_path=str(MODEL_DIR / "albert"), device="cpu",
    )
    injection_path = str(MODEL_DIR / "injection")
    tokenizer = AutoTokenizer.from_pretrained(injection_path, local_files_only=True, trust_remote_code=False)
    model = AutoModelForSequenceClassification.from_pretrained(
        injection_path, local_files_only=True, trust_remote_code=False, use_safetensors=True,
    )
    model.eval()
    return analyzer, anonymizer, toxicity, tokenizer, model


@lru_cache(maxsize=1)
def _image_model():
    from transformers import AutoImageProcessor, AutoModelForImageClassification

    path = str(MODEL_DIR / "image-safety")
    processor = AutoImageProcessor.from_pretrained(path, local_files_only=True, trust_remote_code=False, use_fast=False)
    model = AutoModelForImageClassification.from_pretrained(
        path, local_files_only=True, trust_remote_code=False, use_safetensors=True,
    )
    model.eval()
    return processor, model


def _image_score(data: bytes) -> float:
    import cv2
    import numpy as np
    import torch
    from PIL import Image

    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Invalid image")
    image = Image.fromarray(cv2.cvtColor(image, cv2.COLOR_BGR2RGB))
    processor, model = _image_model()
    matches = [i for i, label in model.config.id2label.items() if str(label).lower() == "nsfw"]
    if len(matches) != 1:
        raise ValueError("Unexpected image classifier labels")
    with torch.inference_mode():
        probabilities = model(**processor(images=image, return_tensors="pt")).logits.softmax(dim=-1)[0]
    return float(probabilities[matches[0]])


def sanitize_texts(texts: list[str], public_names: frozenset[str] = frozenset()) -> list[str]:
    if not texts:
        return []
    if any(_INJECTION.search(text) for text in texts):
        raise UnsafeContent("Prompt injection detected")
    if any(_OFFENSIVE.search(text) for text in texts):
        raise UnsafeContent("Unsafe language detected")
    nonempty = [text for text in texts if text.strip()]
    if not nonempty:
        return texts
    try:
        with _text_lock:
            analyzer, anonymizer, toxicity, tokenizer, model = _text_models()
            import torch

            labels = model.config.id2label
            matches = [i for i in range(len(labels)) if str(labels[i]).upper() == "INJECTION"]
            if len(matches) != 1:
                raise ValueError("Unexpected prompt-injection classifier labels")
            clean = []
            for start in range(0, len(nonempty), 8):
                batch = nonempty[start:start + 8]
                tokens = tokenizer(batch, return_tensors="pt", truncation=False, padding=True)
                toxic_tokens = toxicity.tokenizer(batch, return_tensors="pt", truncation=False, padding=True)
                if tokens["input_ids"].shape[1] > 512 or toxic_tokens["input_ids"].shape[1] > 512:
                    raise UnsafeContent("Text exceeds the safety classifier limit")
                scores = toxicity.predict(batch)
                if "toxicity" not in scores:
                    raise ValueError("Missing toxicity score")
                for score in scores.values():
                    values = score if isinstance(score, list) else [score]
                    if len(values) != len(batch) or any(not math.isfinite(float(value)) for value in values):
                        raise ValueError("Invalid toxicity scores")
                    if max(values) >= 0.8:
                        raise UnsafeContent("Unsafe language detected")
                with torch.inference_mode():
                    probabilities = model(**tokens).logits.softmax(dim=-1)
                injection_scores = [float(row[matches[0]]) for row in probabilities]
                if len(injection_scores) != len(batch) or any(not math.isfinite(score) for score in injection_scores):
                    raise ValueError("Invalid injection scores")
                if any(score >= 0.8 for score in injection_scores):
                    raise UnsafeContent("Prompt injection detected")
                for text in batch:
                    results = analyzer.analyze(text=text, language="en", entities=_PII_ENTITIES)
                    if text in public_names:
                        results = [result for result in results if result.entity_type != "PERSON"]
                    clean.append(anonymizer.anonymize(text=text, analyzer_results=results).text)
            cleaned = iter(clean)
            return [next(cleaned) if text.strip() else text for text in texts]
    except UnsafeContent:
        raise
    except Exception as exc:
        log.error("Text safety check unavailable (%s)", type(exc).__name__)
        raise SafetyUnavailable("Text safety checks are unavailable") from exc


def sanitize_text(text: str) -> str:
    return sanitize_texts([text])[0] if text else text


def sanitize_object(value, public_names: frozenset[str] = frozenset()):
    """Sanitize text values while retaining the structure used by tools and cards."""
    texts = []

    def collect(item):
        if isinstance(item, str):
            texts.append(item)
        elif isinstance(item, list):
            for child in item:
                collect(child)
        elif isinstance(item, dict):
            for key, child in item.items():
                if key != "encrypted_content":
                    collect(child)

    def rebuild(item, cleaned):
        if isinstance(item, str):
            return next(cleaned)
        if isinstance(item, list):
            return [rebuild(child, cleaned) for child in item]
        if isinstance(item, dict):
            return {key: child if key == "encrypted_content" else rebuild(child, cleaned)
                    for key, child in item.items()}
        return item

    collect(value)
    return rebuild(value, iter(sanitize_texts(texts, public_names)))


def check_image(data: bytes) -> None:
    try:
        with _image_lock:
            score = _image_score(data)
            if not math.isfinite(score) or not 0 <= score <= 1:
                raise ValueError("Invalid image safety score")
            if score >= 0.8:
                raise UnsafeContent("Unsafe image detected")
    except UnsafeContent:
        raise
    except Exception as exc:
        log.error("Image safety check unavailable (%s)", type(exc).__name__)
        raise SafetyUnavailable("Image safety checks are unavailable") from exc
