"""Simulated INR credits only. All mutations run under store.tx's write lock."""

import hashlib
from fastapi import APIRouter, Depends, HTTPException, Header
from pydantic import BaseModel, Field
from .store import tx, get, put, listing, iso, now, demo
from .security import passenger

router = APIRouter(prefix="/wallet")


class Credit(BaseModel):
    rupees: int = Field(strict=True, ge=1, le=5000)


def balance(db, user):
    return get(db, "balance", user, user, False) or 0


def change(db, user, amount, kind, ref):
    if not demo:
        raise HTTPException(403, "Demo wallet disabled")
    key = hashlib.sha256(f"{user}|{kind}|{ref}".encode()).hexdigest()
    old = get(db, "wallet_entry", key, user, False)
    if old:
        if old["paise"] != amount:
            raise HTTPException(409, "Amount changed on retry")
        return old
    value = balance(db, user) + amount
    if value < 0:
        raise HTTPException(409, "Insufficient demo balance. Add money in My tickets.")
    put(db, "balance", user, user, value)
    return put(
        db,
        "wallet_entry",
        key,
        user,
        dict(
            kind=kind,
            paise=amount,
            balance=value,
            at=iso(now()),
            reference=ref if kind != "Top-up" else "",
        ),
    )


@router.get("")
def read_wallet(user=Depends(passenger)):
    with tx() as db:
        return dict(
            balance=balance(db, user),
            entries=listing(db, "wallet_entry", user, 30),
            enabled=demo,
        )


@router.post("/top-up")
def credit(
    body: Credit,
    idempotency_key: str = Header(min_length=8, max_length=100),
    user=Depends(passenger),
):
    with tx() as db:
        return change(db, user, body.rupees * 100, "Top-up", idempotency_key)
