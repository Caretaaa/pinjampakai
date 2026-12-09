use chrono::{SecondsFormat, Utc};
use jsonwebtoken::{decode, encode, Algorithm, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sqlx::{FromRow, PgPool, Row};

use crate::{
    error::AppError,
    services::{
        audit::{record_audit, AuditEntry},
        notifications::{notify, Notification},
    },
    utils::{
        ids::{new_id, random_hex},
        validate,
    },
};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct AuthClaims {
    pub sub: String,
    pub role: String,
    pub name: String,
    pub iat: u64,
    pub exp: u64,
}

#[derive(Clone, Debug, FromRow)]
pub struct User {
    pub id: String,
    pub name: String,
    pub email: String,
    pub password_hash: String,
    pub role: String,
    pub block_id: Option<String>,
    pub phone: Option<String>,
    pub bio: Option<String>,
    pub avatar_url: Option<String>,
    pub rating: f64,
    pub review_count: i32,
    pub status: String,
    pub created_at: String,
    pub block_name: Option<String>,
}

pub fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}
pub async fn find_user_by_id(pool: &PgPool, id: &str) -> Result<Option<User>, AppError> {
    Ok(
        sqlx::query_as::<_, User>("SELECT u.id,u.name,u.email,u.password_hash,u.role,u.block_id,u.phone,u.bio,u.avatar_url,u.rating,u.review_count,u.status,u.created_at,b.name AS block_name FROM users u LEFT JOIN blocks b ON b.id=u.block_id WHERE u.id=$1")
            .bind(id)
            .fetch_optional(pool)
            .await?,
    )
}
pub async fn find_user_by_email(pool: &PgPool, email: &str) -> Result<Option<User>, AppError> {
    Ok(
        sqlx::query_as::<_, User>("SELECT u.id,u.name,u.email,u.password_hash,u.role,u.block_id,u.phone,u.bio,u.avatar_url,u.rating,u.review_count,u.status,u.created_at,b.name AS block_name FROM users u LEFT JOIN blocks b ON b.id=u.block_id WHERE lower(u.email)=lower($1)")
            .bind(email)
            .fetch_optional(pool)
            .await?,
    )
}

pub fn sign_token(
    sub: &str,
    role: &str,
    name: &str,
    secret: &str,
    expires_in: &str,
) -> Result<String, AppError> {
    let now = Utc::now().timestamp().max(0) as u64;
    let lifetime = expires_in_seconds(expires_in).ok_or_else(AppError::internal)?;
    let claims = AuthClaims {
        sub: sub.to_owned(),
        role: role.to_owned(),
        name: name.to_owned(),
        iat: now,
        exp: now.saturating_add(lifetime),
    };
    encode(
        &Header::new(Algorithm::HS256),
        &claims,
        &EncodingKey::from_secret(secret.as_bytes()).map_err(|error| {
            tracing::error!(%error,"JWT key creation failed");
            AppError::internal()
        })?,
    )
    .map_err(|error| {
        tracing::error!(%error,"JWT signing failed");
        AppError::internal()
    })
}
pub fn verify_token(token: &str, secret: &str) -> Result<AuthClaims, jsonwebtoken::errors::Error> {
    let mut validation = Validation::new(Algorithm::HS256);
    validation.leeway = 0;
    validation.validate_aud = false;
    let key = DecodingKey::from_secret(secret.as_bytes())?;
    decode::<AuthClaims>(token, &key, &validation).map(|data| data.claims)
}
fn expires_in_seconds(value: &str) -> Option<u64> {
    let value = value.trim();
    if let Ok(seconds) = value.parse::<u64>() {
        return Some(seconds / 1000);
    }
    let split = value.find(|c: char| !c.is_ascii_digit())?;
    let number = value[..split].parse::<u64>().ok()?;
    let unit = value[split..].trim().to_ascii_lowercase();
    let multiplier = match unit.as_str() {
        "ms" | "msec" | "msecs" | "millisecond" | "milliseconds" => return Some(number / 1000),
        "s" | "sec" | "secs" | "second" | "seconds" => 1,
        "m" | "min" | "mins" | "minute" | "minutes" => 60,
        "h" | "hr" | "hrs" | "hour" | "hours" => 3600,
        "d" | "day" | "days" => 86400,
        "w" | "week" | "weeks" => 604800,
        "y" | "year" | "years" => 31536000,
        _ => return None,
    };
    number.checked_mul(multiplier)
}

pub fn private_view(user: &User) -> Value {
    json!({"id":user.id,"name":user.name,"avatar_url":user.avatar_url,"rating":user.rating,"review_count":user.review_count,"block_id":user.block_id,"block_name":user.block_name,"email":user.email,"phone":user.phone,"role":user.role,"status":user.status,"bio":user.bio.as_deref().unwrap_or(""),"created_at":user.created_at})
}

pub async fn register(
    pool: &PgPool,
    secret: &str,
    expires_in: &str,
    admin_code: &str,
    payload: &Value,
) -> Result<(User, String), AppError> {
    let name = validate::text(payload.get("name"), "Nama", 2, 60, true)?;
    let email = validate::email(payload.get("email"))?;
    let password = validate::password(payload.get("password"))?;
    let block_id = validate::text(payload.get("block_id"), "Blok", 1, 40, true)?;
    let block_exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM blocks WHERE id=$1)")
        .bind(&block_id)
        .fetch_one(pool)
        .await?;
    if !block_exists {
        return Err(AppError::validation(
            "Blok komunitas tidak ditemukan.",
            json!({"field":"block_id"}),
        ));
    }
    let wants_admin = payload.get("role").and_then(Value::as_str) == Some("admin");
    if wants_admin && payload.get("admin_code").and_then(Value::as_str) != Some(admin_code) {
        return Err(AppError::validation(
            "Kode admin komunitas salah.",
            json!({"field":"admin_code"}),
        ));
    }
    if find_user_by_email(pool, &email).await?.is_some() {
        return Err(AppError::conflict(
            "Email sudah terdaftar. Coba masuk atau gunakan email lain.",
        ));
    }
    let id = new_id("usr")?;
    let password_hash = bcrypt::hash(password, 10).map_err(|error| {
        tracing::error!(%error,"Password hashing failed");
        AppError::internal()
    })?;
    let created_at = now_iso();
    let role = if wants_admin { "admin" } else { "warga" };
    let mut tx = pool.begin().await?;
    sqlx::query("INSERT INTO users (id,name,email,password_hash,role,block_id,phone,bio,avatar_url,rating,review_count,status,created_at) VALUES ($1,$2,$3,$4,$5,$6,NULL,'',NULL,5,0,'active',$7)")
        .bind(&id).bind(&name).bind(&email).bind(&password_hash).bind(role).bind(&block_id).bind(created_at).execute(&mut *tx).await?;
    notify(
        &mut *tx,
        Notification {
            user_id: &id,
            kind: "welcome",
            title: "Selamat datang di PinjamPakai",
            body:
                "Lengkapi profil dan pasang barang pertamamu untuk mulai berbagi dengan tetangga.",
            link: Some("#/pasang-barang"),
        },
    )
    .await?;
    record_audit(
        &mut *tx,
        AuditEntry {
            actor_id: Some(&id),
            action: "user.register",
            entity_type: "user",
            entity_id: Some(&id),
            description: &format!(
                "{name} mendaftar sebagai {}",
                if wants_admin {
                    "admin komunitas"
                } else {
                    "warga"
                }
            ),
            metadata: json!({}),
        },
    )
    .await?;
    tx.commit().await?;
    let user = find_user_by_id(pool, &id)
        .await?
        .ok_or_else(AppError::internal)?;
    let token = sign_token(&user.id, &user.role, &user.name, secret, expires_in)?;
    Ok((user, token))
}

pub async fn login(
    pool: &PgPool,
    secret: &str,
    expires_in: &str,
    payload: &Value,
) -> Result<(User, String), AppError> {
    let email = validate::email(payload.get("email"))?;
    let password = payload
        .get("password")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .unwrap_or("");
    let user = find_user_by_email(pool, &email).await?;
    let valid = if let Some(user) = &user {
        bcrypt::verify(password, &user.password_hash).unwrap_or(false)
    } else {
        false
    };
    let Some(user) = user.filter(|_| valid) else {
        return Err(AppError::new(
            axum::http::StatusCode::UNAUTHORIZED,
            "INVALID_CREDENTIALS",
            "Email atau kata sandi salah.",
        ));
    };
    if user.status != "active" {
        return Err(AppError::forbidden(
            "Akun kamu sedang dinonaktifkan. Hubungi admin komunitas.",
        ));
    }
    let token = sign_token(&user.id, &user.role, &user.name, secret, expires_in)?;
    Ok((user, token))
}

pub async fn update_profile(
    pool: &PgPool,
    user_id: &str,
    payload: &Value,
) -> Result<User, AppError> {
    let current = find_user_by_id(pool, user_id)
        .await?
        .ok_or_else(|| AppError::not_found("Pengguna tidak ditemukan."))?;
    let name = if payload.get("name").is_some() {
        validate::text(payload.get("name"), "Nama", 2, 60, true)?
    } else {
        current.name.clone()
    };
    let bio = if payload.get("bio").is_some() {
        validate::text(payload.get("bio"), "Bio", 0, 240, false)?
    } else {
        current.bio.clone().unwrap_or_default()
    };
    let mut block_id = current.block_id.clone();
    if let Some(value) = payload.get("block_id") {
        if value.as_str() != current.block_id.as_deref() {
            let candidate = value.as_str().unwrap_or_default();
            let found: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM blocks WHERE id=$1)")
                .bind(candidate)
                .fetch_one(pool)
                .await?;
            if !found {
                return Err(AppError::validation(
                    "Blok tidak ditemukan.",
                    json!({"field":"block_id"}),
                ));
            }
            block_id = Some(candidate.to_owned());
        }
    }
    let mut phone = current.phone.clone();
    if payload.get("phone").is_some() {
        let cleaned = validate::text(payload.get("phone"), "Nomor telepon", 0, 24, false)?;
        if !cleaned.is_empty()
            && (cleaned.chars().count() < 6
                || !cleaned
                    .chars()
                    .all(|c| c.is_ascii_digit() || matches!(c, '+' | '-' | ' ' | '(' | ')')))
        {
            return Err(AppError::validation(
                "Nomor telepon tidak valid.",
                json!({"field":"phone"}),
            ));
        }
        phone = if cleaned.is_empty() {
            None
        } else {
            Some(cleaned)
        };
    }
    sqlx::query("UPDATE users SET name=$1,bio=$2,block_id=$3,phone=$4 WHERE id=$5")
        .bind(name)
        .bind(bio)
        .bind(block_id)
        .bind(phone)
        .bind(user_id)
        .execute(pool)
        .await?;
    find_user_by_id(pool, user_id)
        .await?
        .ok_or_else(AppError::internal)
}

pub async fn list_blocks(pool: &PgPool) -> Result<Vec<Value>, AppError> {
    let rows=sqlx::query("SELECT b.*,COUNT(u.id)::int AS member_count FROM blocks b LEFT JOIN users u ON u.block_id=b.id AND u.status='active' GROUP BY b.id ORDER BY b.name").fetch_all(pool).await?;
    rows.iter().map(|row|Ok(json!({"id":row.try_get::<String,_>("id")?,"name":row.try_get::<String,_>("name")?,"rt":row.try_get::<Option<String>,_>("rt")?,"rw":row.try_get::<Option<String>,_>("rw")?,"community":row.try_get::<Option<String>,_>("community")?,"description":row.try_get::<Option<String>,_>("description")?,"created_at":row.try_get::<String,_>("created_at")?,"member_count":row.try_get::<i32,_>("member_count")?}))).collect()
}

pub async fn request_password_reset(
    pool: &PgPool,
    env: &str,
    demo_mode: bool,
    payload: &Value,
) -> Result<Value, AppError> {
    let email = validate::email(payload.get("email"))?;
    let generic = json!({"message":"Jika email terdaftar, kode pengaturan ulang telah dibuat.","dev_token":null});
    let Some(user) = find_user_by_email(pool, &email).await? else {
        return Ok(generic);
    };
    if user.status != "active" {
        return Ok(generic);
    }
    let raw = random_hex(12, true)?;
    let hash = hex_sha256(&raw);
    let expires =
        (Utc::now() + chrono::Duration::minutes(30)).to_rfc3339_opts(SecondsFormat::Millis, true);
    sqlx::query("INSERT INTO password_resets (id,user_id,token_hash,expires_at,used,created_at) VALUES ($1,$2,$3,$4,FALSE,$5)")
        .bind(new_id("rst")?).bind(&user.id).bind(hash).bind(expires).bind(now_iso()).execute(pool).await?;
    record_audit(
        pool,
        AuditEntry {
            actor_id: Some(&user.id),
            action: "password.reset_request",
            entity_type: "user",
            entity_id: Some(&user.id),
            description: &format!("{} meminta kode pengaturan ulang kata sandi", user.name),
            metadata: json!({}),
        },
    )
    .await?;
    notify(
        pool,
        Notification {
            user_id: &user.id,
            kind: "info",
            title: "Permintaan atur ulang kata sandi",
            body: "Kode reset berlaku 30 menit. Abaikan bila kamu tidak memintanya.",
            link: Some("#/masuk"),
        },
    )
    .await?;
    if env != "production" && demo_mode {
        Ok(
            json!({"message":"Kode reset berhasil dibuat. Masukkan kode di bawah untuk mengatur ulang kata sandi.","dev_token":raw}),
        )
    } else {
        Ok(generic)
    }
}

pub async fn reset_password(pool: &PgPool, payload: &Value) -> Result<Value, AppError> {
    let token = validate::text(payload.get("token"), "Kode reset", 6, 64, true)?
        .trim()
        .to_ascii_uppercase();
    let password = validate::password(payload.get("password"))?;
    let row=sqlx::query("SELECT id,user_id,expires_at FROM password_resets WHERE token_hash=$1 AND used=FALSE ORDER BY created_at DESC LIMIT 1").bind(hex_sha256(&token)).fetch_optional(pool).await?;
    let Some(row) = row else {
        return Err(AppError::validation(
            "Kode reset tidak valid atau sudah dipakai.",
            json!({"field":"token"}),
        ));
    };
    let expires_at: String = row.try_get("expires_at")?;
    if expires_at < now_iso() {
        return Err(AppError::validation(
            "Kode reset sudah kedaluwarsa. Minta kode baru.",
            json!({"field":"token"}),
        ));
    }
    let id: String = row.try_get("id")?;
    let user_id: String = row.try_get("user_id")?;
    let password_hash = bcrypt::hash(password, 10).map_err(|error| {
        tracing::error!(%error,"Password hashing failed");
        AppError::internal()
    })?;
    let mut tx = pool.begin().await?;
    sqlx::query("UPDATE users SET password_hash=$1 WHERE id=$2")
        .bind(password_hash)
        .bind(&user_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE password_resets SET used=TRUE WHERE id=$1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    record_audit(
        &mut *tx,
        AuditEntry {
            actor_id: Some(&user_id),
            action: "password.reset",
            entity_type: "user",
            entity_id: Some(&user_id),
            description: "Kata sandi diatur ulang memakai kode reset",
            metadata: json!({}),
        },
    )
    .await?;
    tx.commit().await?;
    Ok(json!({"message":"Kata sandi berhasil diatur ulang. Silakan masuk dengan kata sandi baru."}))
}

pub fn hex_sha256(value: &str) -> String {
    Sha256::digest(value.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}
