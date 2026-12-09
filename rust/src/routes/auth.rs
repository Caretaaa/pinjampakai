use axum::{
    body::Bytes,
    extract::{Extension, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    middleware,
    routing::{get, patch, post},
    Json, Router,
};
use serde_json::{json, Value};
use sqlx::{PgPool, Row};

use crate::{
    app::AppState,
    error::AppError,
    middleware::auth::unavailable_pool,
    services::auth::{self, User},
};

const SESSION_MAX_AGE_MS: u64 = 7 * 24 * 60 * 60 * 1000;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/register", post(register))
        .route("/login", post(login))
        .route("/forgot-password", post(forgot_password))
        .route("/reset-password", post(reset_password))
        .route("/logout", post(logout))
        .route(
            "/me",
            get(me).merge(
                patch(update_me).layer(middleware::from_fn(crate::middleware::auth::require_auth)),
            ),
        )
        .route("/demo-accounts", get(demo_accounts))
}

fn pool(state: &AppState) -> Result<&PgPool, AppError> {
    state.pool.as_ref().ok_or_else(unavailable_pool)
}
fn body(headers: &HeaderMap, bytes: &[u8]) -> Result<Value, AppError> {
    if bytes.is_empty() {
        return Ok(json!({}));
    }
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .split(';')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    if content_type == "application/json" || content_type.ends_with("+json") {
        let value: Value = serde_json::from_slice(bytes)
            .map_err(|_| AppError::bad_request("Body JSON tidak valid."))?;
        return Ok(if value.is_object() { value } else { json!({}) });
    }
    if content_type == "application/x-www-form-urlencoded" {
        let decoded = String::from_utf8_lossy(bytes);
        let mut payload = serde_json::Map::new();
        for pair in decoded.split('&').filter(|pair| !pair.is_empty()) {
            let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
            payload.insert(form_component(key), Value::String(form_component(value)));
        }
        return Ok(Value::Object(payload));
    }
    Ok(json!({}))
}

fn form_component(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'+' => {
                decoded.push(b' ');
                index += 1;
            }
            b'%' if index + 2 < bytes.len() => {
                let hex = |byte: u8| match byte {
                    b'0'..=b'9' => Some(byte - b'0'),
                    b'a'..=b'f' => Some(byte - b'a' + 10),
                    b'A'..=b'F' => Some(byte - b'A' + 10),
                    _ => None,
                };
                if let (Some(a), Some(b)) = (hex(bytes[index + 1]), hex(bytes[index + 2])) {
                    decoded.push((a << 4) | b);
                    index += 3;
                } else {
                    decoded.push(bytes[index]);
                    index += 1;
                }
            }
            byte => {
                decoded.push(byte);
                index += 1;
            }
        }
    }
    String::from_utf8_lossy(&decoded).into_owned()
}
fn session(user: &User, token: String) -> Value {
    json!({"user":auth::private_view(user),"token":token,"expires_in":SESSION_MAX_AGE_MS})
}

async fn register(
    State(state): State<AppState>,
    headers: HeaderMap,
    bytes: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload = body(&headers, &bytes)?;
    let (user, token) = auth::register(
        pool(&state)?,
        &state.config.jwt_secret,
        &state.config.jwt_expires_in,
        &state.config.admin_registration_code,
        &payload,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(session(&user, token))))
}
async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    bytes: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload = body(&headers, &bytes)?;
    let (user, token) = auth::login(
        pool(&state)?,
        &state.config.jwt_secret,
        &state.config.jwt_expires_in,
        &payload,
    )
    .await?;
    Ok(Json(session(&user, token)))
}
async fn forgot_password(
    State(state): State<AppState>,
    headers: HeaderMap,
    bytes: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload = body(&headers, &bytes)?;
    Ok(Json(
        auth::request_password_reset(
            pool(&state)?,
            &state.config.node_env,
            state.config.demo_mode,
            &payload,
        )
        .await?,
    ))
}
async fn reset_password(
    State(state): State<AppState>,
    headers: HeaderMap,
    bytes: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload = body(&headers, &bytes)?;
    Ok(Json(auth::reset_password(pool(&state)?, &payload).await?))
}
async fn logout(
    State(state): State<AppState>,
) -> Result<
    (
        StatusCode,
        [(header::HeaderName, HeaderValue); 1],
        Json<Value>,
    ),
    AppError,
> {
    let secure = if state.config.node_env == "production" {
        "; Secure"
    } else {
        ""
    };
    let cookie = HeaderValue::from_str(&format!(
        "pp_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{secure}"
    ))
    .map_err(|_| AppError::internal())?;
    Ok((
        StatusCode::OK,
        [(header::SET_COOKIE, cookie)],
        Json(json!({"ok":true})),
    ))
}
async fn me(
    State(state): State<AppState>,
    Extension(user): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let pool = pool(&state)?;
    let blocks = auth::list_blocks(pool).await?;
    let settings = sqlx::query(
        "SELECT key,value FROM settings WHERE key IN ('community_name','city','address')",
    )
    .fetch_all(pool)
    .await?;
    let mut community = serde_json::Map::new();
    for row in settings {
        let key: String = row.try_get("key")?;
        let value: Value = row.try_get("value")?;
        community.insert(
            match key.as_str() {
                "community_name" => "name",
                "city" => "city",
                "address" => "address",
                _ => continue,
            }
            .to_owned(),
            value,
        );
    }
    let unread = if let Some(user) = &user {
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM notifications WHERE user_id=$1 AND is_read=FALSE",
        )
        .bind(&user.id)
        .fetch_one(pool)
        .await?
    } else {
        0
    };
    Ok(Json(
        json!({"user":user.as_ref().map(auth::private_view),"blocks":blocks,"unread_notifications":unread,"community":community}),
    ))
}
async fn update_me(
    State(state): State<AppState>,
    Extension(user): Extension<Option<User>>,
    headers: HeaderMap,
    bytes: Bytes,
) -> Result<Json<Value>, AppError> {
    let user = user.ok_or_else(|| AppError::unauthorized("Silakan masuk untuk melanjutkan."))?;
    let updated = auth::update_profile(pool(&state)?, &user.id, &body(&headers, &bytes)?).await?;
    Ok(Json(json!({"user":auth::private_view(&updated)})))
}
async fn demo_accounts(State(state): State<AppState>) -> Result<Json<Value>, AppError> {
    if !state.config.demo_mode {
        return Ok(Json(json!({"accounts":[]})));
    }
    let rows=sqlx::query("SELECT name,email,role FROM users WHERE email IN ('ratna@warga.id','agus@warga.id','admin@pinjampakai.id') ORDER BY role").fetch_all(pool(&state)?).await?;
    let accounts:Result<Vec<Value>,sqlx::Error>=rows.iter().map(|row|Ok(json!({"name":row.try_get::<String,_>("name")?,"email":row.try_get::<String,_>("email")?,"role":row.try_get::<String,_>("role")?}))).collect();
    Ok(Json(json!({"password":"demo1234","accounts":accounts?})))
}
