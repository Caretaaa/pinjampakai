use axum::{
    extract::{Extension, Path, State},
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
    services::{auth::User, requests},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/items/{id}/requests",
            post(create).route_layer(middleware::from_fn(require_auth)),
        )
        .route(
            "/requests/mine",
            get(mine).route_layer(middleware::from_fn(require_auth)),
        )
        .route(
            "/requests/incoming",
            get(incoming).route_layer(middleware::from_fn(require_auth)),
        )
        .route(
            "/requests/{id}/approve",
            post(approve).route_layer(middleware::from_fn(require_auth)),
        )
        .route(
            "/requests/{id}/reject",
            post(reject).route_layer(middleware::from_fn(require_auth)),
        )
        .route(
            "/requests/{id}/cancel",
            post(cancel).route_layer(middleware::from_fn(require_auth)),
        )
        .route(
            "/requests/{id}/confirm",
            post(confirm).route_layer(middleware::from_fn(require_auth)),
        )
        .route(
            "/queue/mine",
            get(queue_mine).route_layer(middleware::from_fn(require_auth)),
        )
        .route("/queue/item/{item_id}", get(queue_item))
        .route(
            "/loans/{id}/return",
            post(return_loan).route_layer(middleware::from_fn(require_auth)),
        )
        .route(
            "/loans/{id}",
            get(loan).route_layer(middleware::from_fn(require_auth)),
        )
}
fn pool(state: &AppState) -> Result<&PgPool, AppError> {
    state.pool.as_ref().ok_or_else(unavailable_pool)
}
fn user(user: Option<User>) -> Result<User, AppError> {
    user.ok_or_else(|| AppError::unauthorized("Silakan masuk untuk melanjutkan."))
}

async fn create(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Extension(viewer): Extension<Option<User>>,
    Json(payload): Json<Value>,
) -> Result<(axum::http::StatusCode, Json<Value>), AppError> {
    let request = requests::create(pool(&state)?, &user(viewer)?, &id, &payload).await?;
    Ok((
        axum::http::StatusCode::CREATED,
        Json(json!({"request":request})),
    ))
}
async fn mine(
    State(state): State<AppState>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let user = user(viewer)?;
    Ok(Json(
        json!({"requests":requests::list_requests(pool(&state)?,&user.id,false).await?}),
    ))
}
async fn incoming(
    State(state): State<AppState>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let user = user(viewer)?;
    Ok(Json(
        json!({"requests":requests::list_requests(pool(&state)?,&user.id,true).await?}),
    ))
}
async fn approve(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let loan_id = requests::approve(pool(&state)?, &user(viewer)?, &id).await?;
    Ok(Json(json!({"ok":true,"loan_id":loan_id})))
}
async fn reject(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Extension(viewer): Extension<Option<User>>,
    payload: Option<Json<Value>>,
) -> Result<Json<Value>, AppError> {
    let request = requests::reject(
        pool(&state)?,
        &user(viewer)?,
        &id,
        &payload.map(|v| v.0).unwrap_or_else(|| json!({})),
    )
    .await?;
    Ok(Json(json!({"request":request})))
}
async fn cancel(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let request = requests::cancel(pool(&state)?, &user(viewer)?, &id).await?;
    Ok(Json(json!({"request":request})))
}
async fn confirm(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(
        requests::confirm_next(pool(&state)?, &user(viewer)?, &id).await?,
    ))
}
async fn queue_mine(
    State(state): State<AppState>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let user = user(viewer)?;
    Ok(Json(
        json!({"queue":requests::my_queue(pool(&state)?,&user.id).await?}),
    ))
}
async fn queue_item(
    State(state): State<AppState>,
    Path(item_id): Path<String>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    crate::routes::catalog::item_queue(State(state), Path(item_id), Extension(viewer)).await
}
async fn return_loan(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(
        requests::return_loan(pool(&state)?, &user(viewer)?, &id).await?,
    ))
}
async fn loan(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Extension(viewer): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let user = user(viewer)?;
    Ok(Json(
        json!({"loan":requests::loan_detail(pool(&state)?,&id,&user).await?}),
    ))
}
