from fastapi import APIRouter, HTTPException, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, EmailStr, Field, field_validator
from pwdlib import PasswordHash
from database import get_connection
from datetime import datetime, timedelta, timezone
from dotenv import load_dotenv
import jwt
import os

load_dotenv()

router = APIRouter()
password_hash = PasswordHash.recommended()
security = HTTPBearer()

SECRET_KEY = os.getenv("JWT_SECRET")
ALGORITHM = "HS256"

# The six airlines in our dataset (the manager picks one at registration)
AIRLINES = ["AirAsia", "Air_India", "GO_FIRST", "Indigo", "SpiceJet", "Vistara"]


class UserRegister(BaseModel):
    name: str
    email: EmailStr
    password: str = Field(min_length=8)
    airline: str   # NEW: "my flight" chosen at registration

    @field_validator("airline")
    @classmethod
    def check_airline(cls, value):
        if value not in AIRLINES:
            raise ValueError(f"Airline must be one of {AIRLINES}")
        return value


class UserLogin(BaseModel):
    email: EmailStr
    password: str


@router.post("/register")
def register_user(user: UserRegister):
    conn = get_connection()
    cursor = conn.cursor(dictionary=True)

    try:
        cursor.execute(
            "SELECT user_id FROM users WHERE email = %s",
            (user.email,)
        )

        if cursor.fetchone():
            raise HTTPException(
                status_code=400,
                detail="Email already registered"
            )

        hashed_password = password_hash.hash(user.password)

        cursor.execute(
            """
            INSERT INTO users (name, email, password_hash, airline)
            VALUES (%s, %s, %s, %s)
            """,
            (user.name, user.email, hashed_password, user.airline)
        )

        conn.commit()

        return {"message": "Registration successful"}

    finally:
        cursor.close()
        conn.close()


@router.post("/login")
def login_user(user: UserLogin):
    if not SECRET_KEY:
        raise HTTPException(
            status_code=500,
            detail="JWT secret is not configured"
        )

    conn = get_connection()
    cursor = conn.cursor(dictionary=True)

    try:
        cursor.execute(
            "SELECT * FROM users WHERE email = %s",
            (user.email,)
        )

        db_user = cursor.fetchone()

        if not db_user:
            raise HTTPException(
                status_code=401,
                detail="Invalid email or password"
            )

        if not password_hash.verify(
            user.password,
            db_user["password_hash"]
        ):
            raise HTTPException(
                status_code=401,
                detail="Invalid email or password"
            )

        token_data = {
            "sub": str(db_user["user_id"]),
            "role": db_user["role"],
            "exp": datetime.now(timezone.utc) + timedelta(hours=8)
        }

        token = jwt.encode(
            token_data,
            SECRET_KEY,
            algorithm=ALGORITHM
        )

        return {
            "access_token": token,
            "token_type": "bearer",
            "name": db_user["name"],
            "role": db_user["role"],
            "airline": db_user["airline"]
        }

    finally:
        cursor.close()
        conn.close()


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security)
):
    if not SECRET_KEY:
        raise HTTPException(
            status_code=500,
            detail="JWT secret is not configured"
        )

    token = credentials.credentials

    try:
        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM]
        )

        user_id = int(payload["sub"])

    except (jwt.InvalidTokenError, KeyError, ValueError):
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired token"
        )

    conn = get_connection()
    cursor = conn.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT user_id, name, email, role, airline
            FROM users
            WHERE user_id = %s
            """,
            (user_id,)
        )

        user = cursor.fetchone()

        if not user:
            raise HTTPException(
                status_code=401,
                detail="User not found"
            )

        return user

    finally:
        cursor.close()
        conn.close()


@router.get("/me")
def get_my_details(
    current_user: dict = Depends(get_current_user)
):
    return current_user