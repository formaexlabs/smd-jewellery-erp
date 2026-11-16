"""Untrusted, operator-confirmed serial-scale readings.

Hardware is not an accounting authority: captures never rewrite stock weight. A user
must review the reading against the uniquely tagged piece before posting a record.
"""
from __future__ import annotations
import re
from decimal import Decimal, InvalidOperation
from pydantic import BaseModel, Field, field_validator

TAG_RE = re.compile(r'^[A-Z0-9._/-]{3,80}$')
# Common ASCII serial formats: ST,GS,+0005.250 g; S S 5.250 g; WT: 5.250g.
# Reject ambiguous frames with more than one weight or without grams.
WEIGHT_RE = re.compile(r'(?<![\d.])([+-]?(?:\d{1,9}(?:\.\d{1,4})?|\.\d{1,4}))\s*(g|gram|grams|kg)\b', re.I)


def normalize_tag(value: str) -> str:
    tag = value.strip().upper()
    if tag.startswith('SMD-STOCK:'):
        tag = tag[len('SMD-STOCK:'):].strip()
    if not TAG_RE.fullmatch(tag):
        raise ValueError('Invalid or unrecognised stock barcode format')
    return tag


def parse_scale_frame(raw: str) -> tuple[str, str]:
    """Return decimal grams and stability evidence; never infer a missing unit."""
    if not raw or len(raw) > 160 or any(ord(c) < 32 and c not in '\t\r\n' for c in raw):
        raise ValueError('Invalid scale frame')
    reading = raw.strip()
    matches = list(WEIGHT_RE.finditer(reading))
    if len(matches) != 1:
        raise ValueError('Expected one decimal weight with explicit g or kg unit')
    m = matches[0]
    prefix = reading[:m.start()]
    suffix = reading[m.end():]
    # Disallow extra numeric payloads (including within the protocol prefix).
    if re.search(r'\d', prefix + suffix):
        raise ValueError('Ambiguous reading: multiple numbers in scale frame')
    try:
        value = Decimal(m.group(1)) * (1000 if m.group(2).lower() == 'kg' else 1)
    except InvalidOperation as exc:
        raise ValueError('Scale weight is invalid') from exc
    if not value.is_finite() or value <= 0 or value > 1_000_000:
        raise ValueError('Scale weight must be positive and reasonable')
    if value.as_tuple().exponent < -4:
        raise ValueError('Scale resolution exceeds four decimal grams')
    stable = bool(re.search(r'\bST\b|\bSTABLE\b', prefix, re.I) or re.match(r'^S\s+S\b', prefix, re.I))
    unstable = bool(re.search(r'\bUS\b|\bUNSTABLE\b', prefix, re.I))
    return f'{value:.4f}', 'UNSTABLE' if unstable else ('STABLE' if stable else 'UNVERIFIED')


class ScaleFramePreview(BaseModel):
    raw_frame: str = Field(min_length=1, max_length=160)


class WeighingCapture(BaseModel):
    tag: str = Field(min_length=3, max_length=96)
    raw_frame: str = Field(min_length=1, max_length=160)
    device_label: str = Field(default='Operator-selected scale', min_length=1, max_length=80)
    tolerance_g: Decimal = Field(default=Decimal('0.0200'), ge=Decimal('0'), le=Decimal('1'))

    @field_validator('tag')
    @classmethod
    def tag_normalize(cls, value):
        return normalize_tag(value)

    @field_validator('device_label')
    @classmethod
    def label_safe(cls, value):
        cleaned = value.strip()
        if not cleaned or any(ord(c) < 32 for c in cleaned):
            raise ValueError('Device label contains invalid characters')
        return cleaned
