use axum::{
    extract::{Extension, Path, State},
    http::StatusCode,
    middleware,
    routing::{get, patch, post},
    Json, Router,
};
use serde_json::{json, Value};
use sqlx::PgPool;

use crate::{
    app::AppState,
    error::AppError,
    middleware::auth::{require_auth, unavailable_pool},
    services::{auth::User, contact, items},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/items",
            post(create).route_layer(middleware::from_fn(require_auth)),
        )
        .route(
            "/items/mine",
            get(mine).route_layer(middleware::from_fn(require_auth)),
        )
        .route(
            "/items/{id}",
            patch(update)
                .delete(remove)
                .route_layer(middleware::from_fn(require_auth)),
        )
        .route(
            "/items/{id}/contact",
            post(request_contact).route_layer(middleware::from_fn(require_auth)),
        )
}
fn pool(state: &AppState) -> Result<&PgPool, AppError> {
    state.pool.as_ref().ok_or_else(unavailable_pool)
}
fn actor(user: Option<User>) -> Result<User, AppError> {
    user.ok_or_else(|| AppError::unauthorized("Silakan masuk untuk melanjutkan."))
}

async fn create(
    State(state): State<AppState>,
    Extension(user): Extension<Option<User>>,
    Json(payload): Json<Value>,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let owner = actor(user)?;
    let id = items::create(pool(&state)?, &owner, &payload).await?;
    let Json(result) =
        crate::routes::catalog::item_detail(State(state), Path(id), Extension(Some(owner))).await?;
    Ok((StatusCode::CREATED, Json(result)))
}
async fn update(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Extension(user): Extension<Option<User>>,
    Json(payload): Json<Value>,
) -> Result<Json<Value>, AppError> {
    let actor = actor(user)?;
    items::update(pool(&state)?, &id, &actor, &payload).await?;
    crate::routes::catalog::item_detail(State(state), Path(id), Extension(Some(actor))).await
}
async fn remove(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Extension(user): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    items::delete(pool(&state)?, &id, &actor(user)?).await?;
    Ok(Json(json!({"ok":true})))
}
async fn mine(
    State(state): State<AppState>,
    Extension(user): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let user = actor(user)?;
    Ok(Json(
        json!({"items":items::list_mine(pool(&state)?,&user.id).await?}),
    ))
}
async fn request_contact(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Extension(user): Extension<Option<User>>,
    Json(payload): Json<Value>,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let result = contact::request(pool(&state)?, &actor(user)?, &id, &payload).await?;
    Ok((StatusCode::CREATED, Json(result)))
}
