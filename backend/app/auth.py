import hashlib
import secrets
from datetime import datetime, timedelta

from fastapi import Depends, Header, HTTPException
from sqlalchemy.orm import Session

from .database import get_db
from .models import AccessToken, User


def hash_password(plain_password: str) -> str:
    return hashlib.sha256(plain_password.encode("utf-8")).hexdigest()


def verify_password(plain_password: str, password_hash: str) -> bool:
    return hash_password(plain_password) == password_hash


def create_access_token(
    db: Session,
    user_id: int,
    expires_in_hours: int = 24,
) -> AccessToken:
    token_value = secrets.token_urlsafe(32)
    token = AccessToken(
        token=token_value,
        user_id=user_id,
        expires_at=datetime.utcnow() + timedelta(hours=expires_in_hours),
    )
    db.add(token)
    db.commit()
    db.refresh(token)
    return token


def get_current_user(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> User:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="未登录或登录已过期")

    token_value = authorization.replace("Bearer ", "", 1).strip()
    token = (
        db.query(AccessToken)
        .filter(
            AccessToken.token == token_value,
            AccessToken.expires_at > datetime.utcnow(),
        )
        .first()
    )
    if not token:
        raise HTTPException(status_code=401, detail="登录已失效，请重新登录")

    user = db.get(User, token.user_id)
    if not user:
        raise HTTPException(status_code=401, detail="用户不存在")
    return user
