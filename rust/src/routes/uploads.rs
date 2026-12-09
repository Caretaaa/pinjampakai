use axum::{
    body::{to_bytes, Body},
    extract::{Extension, Path, Request, State},
    http::StatusCode,
    middleware,
    routing::{get, post},
    Json, Router,
};
use serde_json::{json, Value};
use sqlx::PgPool;

use crate::{
    app::AppState,
    error::AppError,
    middleware::auth::{require_auth, unavailable_pool},
    services::{
        audit::{record_audit, AuditEntry},
        auth::User,
        storage,
    },
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/photos",
            post(upload)
                .route_layer(middleware::from_fn(require_auth))
                .layer(axum::extract::DefaultBodyLimit::max(32 * 1024 * 1024)),
        )
        .route("/storage/{*key}", get(read_storage))
}
fn pool(state: &AppState) -> Result<&PgPool, AppError> {
    state.pool.as_ref().ok_or_else(unavailable_pool)
}

async fn upload(
    State(state): State<AppState>,
    Extension(user): Extension<Option<User>>,
    request: Request<Body>,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let user = user.ok_or_else(|| AppError::unauthorized("Silakan masuk untuk melanjutkan."))?;
    let content_type = storage::multipart_headers(request.headers())?;
    let max_bytes = state
        .config
        .max_upload_bytes
        .saturating_mul(state.config.max_photos_per_item)
        .saturating_add(1024 * 1024);
    let body = to_bytes(request.into_body(), max_bytes)
        .await
        .map_err(|_| {
            AppError::validation("Ukuran unggahan terlalu besar.", json!({"field":"photos"}))
        })?;
    let files = storage::parse_multipart(
        &content_type,
        &body,
        state.config.max_upload_bytes,
        state.config.max_photos_per_item,
    )?;
    let urls = storage::save_local(files, &state.config).await?;
    record_audit(
        pool(&state)?,
        AuditEntry {
            actor_id: Some(&user.id),
            action: "upload.photos",
            entity_type: "upload",
            entity_id: urls.first().and_then(|url| url.rsplit('/').next()),
            description: &format!("{} mengunggah {} foto barang", user.name, urls.len()),
            metadata: json!({}),
        },
    )
    .await?;
    Ok((StatusCode::CREATED, Json(json!({"urls":urls}))))
}

async fn read_storage(
    State(state): State<AppState>,
    Path(key): Path<String>,
) -> Result<axum::response::Response, AppError> {
    let Some((bytes, mime)) = storage::read_local(&key, &state.config).await? else {
        return Err(AppError::not_found("Foto tidak ditemukan."));
    };
    Ok(storage::storage_response(bytes, mime))
}
