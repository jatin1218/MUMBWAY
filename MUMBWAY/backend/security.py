from .store import env, local, home, demo, uid, now
from fastapi import Header, HTTPException
import httpx, logging
from uuid import UUID
import jwt, secrets, hashlib, json
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives import serialization as ser

supabase = (env("SUPABASE_URL") or "").rstrip("/")
issuer = supabase + "/auth/v1"
jwks = (
    jwt.PyJWKClient(
        env("SUPABASE_JWT_JWKS_URL") or issuer + "/.well-known/jwks.json", timeout=5
    )
    if supabase
    else None
)


def secret(name, generate):
    value = env(name)
    if value:
        return value.replace("\\n", "\n").encode()
    path = home / name
    if not path.exists():
        tmp = home / uid()
        tmp.touch(mode=0o600)
        tmp.write_bytes(generate())
        try:
            path.hardlink_to(tmp)
        except FileExistsError:
            pass
        finally:
            tmp.unlink()
    return path.read_bytes()


key = ser.load_pem_private_key(
    secret(
        "TICKET_SIGNING_PRIVATE_KEY",
        lambda: ec.generate_private_key(ec.SECP256R1()).private_bytes(
            ser.Encoding.PEM, ser.PrivateFormat.PKCS8, ser.NoEncryption()
        ),
    ),
    None,
)
if not isinstance(key.curve, ec.SECP256R1):
    raise ValueError("Expected P-256")
public = json.loads(jwt.algorithms.ECAlgorithm.to_jwk(key.public_key()))
kid = hashlib.sha256(public["x"].encode()).hexdigest()[:16]
keys = [dict(public, kid=kid, alg="ES256", use="sig")] + json.loads(
    env("PREVIOUS_PUBLIC_KEYS") or "[]"
)
sessionkey = (
    secret("LOCAL_SESSION_SECRET", lambda: secrets.token_bytes(32))
    if not jwks
    else None
)


def guest():
    if jwks or not local or not demo:
        raise HTTPException(403, "Guest sessions disabled")
    u = uid()
    return dict(
        id=u,
        token=jwt.encode(
            dict(sub=u, exp=now() + 2592000, iss="local-demo", aud="passenger"),
            sessionkey,
            algorithm="HS256",
        ),
    )


def verify_online(token):
    """Only trust the user returned by this project's Auth service."""
    public_key = env("SUPABASE_PUBLISHABLE_KEY")
    if not public_key or not issuer.startswith("https://"):
        raise HTTPException(503, "Check SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY")
    try:
        response = httpx.get(
            issuer + "/user",
            headers={"apikey": public_key, "Authorization": "Bearer " + token},
            timeout=6,
            follow_redirects=False,
        )
        if response.status_code in (400, 401, 403):
            raise HTTPException(
                401,
                "Supabase rejected this session. Sign in again and check the project URL and publishable key.",
            )
        response.raise_for_status()
        user = response.json()
        if not isinstance(user, dict) or user.get("aud") != "authenticated":
            raise HTTPException(401, "Expected an authenticated Supabase user")
        return str(UUID(str(user.get("id"))))
    except (httpx.HTTPError, ValueError) as exc:
        logging.warning("Supabase user verification failed: %s", type(exc).__name__)
        raise HTTPException(
            503,
            "Cannot verify session with Supabase. Check connectivity and project settings.",
        ) from None


def passenger(authorization: str = Header("")):
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "Sign in required")
    token = authorization[7:]
    try:
        if jwks:
            alg = jwt.get_unverified_header(token).get("alg")
            if alg == "HS256":
                return verify_online(token)
            if alg not in ("ES256", "RS256"):
                raise HTTPException(401, "Unsupported login signing algorithm")
            try:
                signing = jwks.get_signing_key_from_jwt(token).key
            except (jwt.PyJWKClientError, jwt.PyJWKSetError, ValueError) as exc:
                logging.warning(
                    "JWKS lookup failed (%s). Checking with Supabase Auth.",
                    type(exc).__name__,
                )
                return verify_online(token)
            claims = jwt.decode(
                token,
                signing,
                algorithms=["ES256", "RS256"],
                issuer=issuer,
                audience="authenticated",
                options={"require": ["exp", "sub"]},
            )
        elif local and demo:
            claims = jwt.decode(
                token,
                sessionkey,
                algorithms=["HS256"],
                issuer="local-demo",
                audience="passenger",
                options={"require": ["exp", "sub"]},
            )
        else:
            raise HTTPException(401)
        return claims["sub"]
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "Session expired. Sign in again.")
    except jwt.ImmatureSignatureError:
        raise HTTPException(401, "Token not valid yet. Sync your computer clock.")
    except jwt.InvalidIssuerError:
        raise HTTPException(401, "Token issuer mismatch. Check SUPABASE_URL.")
    except jwt.PyJWTError as exc:
        logging.warning("Session validation failed: %s", type(exc).__name__)
        raise HTTPException(
            401, "Invalid session. Check Supabase signing settings and sign in again."
        )


def operator(x_operator_key: str = Header("")):
    if (
        not demo
        or not env("OPERATOR_KEY")
        or not secrets.compare_digest(x_operator_key, env("OPERATOR_KEY"))
    ):
        raise HTTPException(403)
