"""Decimal-only domain rules. No binary floating point for precious metals."""
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from fastapi import HTTPException

Q = Decimal("0.0001")
CURRENCY_Q = Decimal("0.01")


def decimal(value, *, allow_zero=True, scale=Q) -> Decimal:
    try:
        d = Decimal(str(value))
        if not d.is_finite() or d < 0 or (not allow_zero and d == 0):
            raise ValueError()
        # Reject precision over 4 decimal places rather than silently rounding user input.
        if d != d.quantize(scale):
            raise ValueError()
        return d.quantize(scale)
    except (ValueError, TypeError, InvalidOperation):
        raise HTTPException(422, f"Invalid nonnegative quantity: {value}; maximum four decimals")


def weight(value) -> str:
    return format(decimal(value), ".4f")


def fine(gross, purity) -> str:
    g = decimal(gross)
    p = decimal(purity)
    if p > 100:
        raise HTTPException(422, "Purity cannot exceed 100 percent")
    return format((g * p / Decimal(100)).quantize(Q, rounding=ROUND_HALF_UP), ".4f")


def validate_item(*, kind, metal, purity, gross_g, diamond_ct):
    if kind in ("DIAMOND", "GEMSTONE") and metal != "NONE":
        raise HTTPException(422, "Loose stones must use metal NONE")
    if metal == "NONE" and decimal(purity) != 0:
        raise HTTPException(422, "Nonmetal items must have zero metal purity")
    if metal != "NONE" and decimal(purity) <= 0:
        raise HTTPException(422, "Metal items require positive purity")
    if kind == "DIAMOND" and decimal(diamond_ct, allow_zero=False) == 0:
        raise HTTPException(422, "Diamond items require positive carats")
    if decimal(gross_g) == 0 and decimal(diamond_ct) == 0:
        raise HTTPException(422, "Item must have gross weight or diamond carats")
