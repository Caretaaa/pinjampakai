use axum::{
    extract::{Extension, Path, State},
    middleware,
    routing::{get, post},
    Json, Router,
};
use serde_json::Value;
use sqlx::PgPool;

use crate::{
    app::AppState,
    error::AppError,
    middleware::auth::{require_auth, unavailable_pool},
    services::{auth::User, payments},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/requests/{id}/payment",
            post(start)
                .route_layer(middleware::from_fn(require_auth))
                .get(get_payment)
                .route_layer(middleware::from_fn(require_auth)),
        )
        .route(
            "/payments/order/{order_id}",
            get(order).route_layer(middleware::from_fn(require_auth)),
        )
}
pub fn notification_router() -> Router<AppState> {
    Router::new().route("/", post(notification))
}
fn pool(state: &AppState) -> Result<&PgPool, AppError> {
    state.pool.as_ref().ok_or_else(unavailable_pool)
}
fn user(user: Option<User>) -> Result<User, AppError> {
    user.ok_or_else(|| AppError::unauthorized("Silakan masuk untuk melanjutkan."))
}

async fn start(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<(axum::http::StatusCode, Json<Value>), AppError> {
    let result = payments::start(pool(&state)?, &state.config, &user(viewer)?.id, &id).await?;
    Ok((axum::http::StatusCode::CREATED, Json(result)))
}
async fn get_payment(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(
        payments::request_payment(pool(&state)?, &state.config, &user(viewer)?.id, &id).await?,
    ))
}
async fn order(
    State(state): State<AppState>,
    Path(order_id): Path<String>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(
        payments::refresh_order(pool(&state)?, &state.config, &user(viewer)?.id, &order_id).await?,
    ))
}
async fn notification(
    State(state): State<AppState>,
    Json(payload): Json<Value>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(
        payments::webhook(pool(&state)?, &state.config, &payload).await?,
    ))
}
