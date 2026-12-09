use axum::{
    extract::{Extension, Path, Query, State},
    middleware,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::Value;
use sqlx::PgPool;

use crate::{
    app::AppState,
    error::AppError,
    middleware::auth::{require_auth, unavailable_pool},
    services::{account, auth::User},
};

#[derive(Deserialize)]
struct Limit {
    limit: Option<i64>,
}
#[derive(Deserialize)]
struct HistoryFilter {
    filter: Option<String>,
}
fn pool(state: &AppState) -> Result<&PgPool, AppError> {
    state.pool.as_ref().ok_or_else(unavailable_pool)
}
fn user(user: Option<User>) -> Result<User, AppError> {
    user.ok_or_else(|| AppError::unauthorized("Silakan masuk untuk melanjutkan."))
}
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/notifications", get(notifications))
        .route("/notifications/unread-count", get(unread))
        .route("/notifications/read-all", post(read_all))
        .route("/notifications/{id}/read", post(read_one))
        .route("/contacts", get(contacts))
        .route("/contacts/{id}/respond", post(respond))
        .route("/inbox", get(inbox))
        .route("/inbox/{request_id}", get(conversation).post(send))
        .route("/reports", post(report))
        .route("/dashboard/summary", get(summary))
        .route("/dashboard/owner", get(owner))
        .route("/dashboard/borrower", get(borrower))
        .route("/dashboard/deadlines", get(deadlines))
        .route("/history", get(history))
        .route("/undo", get(undo_state).post(undo))
        .route_layer(middleware::from_fn(require_auth))
}
async fn notifications(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
    Query(q): Query<Limit>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(
        account::notifications(pool(&s)?, &user(u)?, q.limit).await?,
    ))
}
async fn unread(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    let v = account::notifications(pool(&s)?, &user(u)?, Some(1)).await?;
    Ok(Json(serde_json::json!({"unread":v["unread"]})))
}
async fn read_all(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(
        account::read_notification(pool(&s)?, &user(u)?, None).await?,
    ))
}
async fn read_one(
    State(s): State<AppState>,
    Path(id): Path<String>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(
        account::read_notification(pool(&s)?, &user(u)?, Some(&id)).await?,
    ))
}
async fn contacts(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(account::contacts(pool(&s)?, &user(u)?).await?))
}
async fn respond(
    State(s): State<AppState>,
    Path(id): Path<String>,
    Extension(u): Extension<Option<User>>,
    Json(v): Json<Value>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(
        account::respond_contact(
            pool(&s)?,
            &user(u)?,
            &id,
            v["status"].as_str().unwrap_or_default(),
        )
        .await?,
    ))
}
async fn inbox(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(account::inbox(pool(&s)?, &user(u)?).await?))
}
async fn conversation(
    State(s): State<AppState>,
    Path(id): Path<String>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(
        account::conversation(pool(&s)?, &user(u)?, &id, None).await?,
    ))
}
async fn send(
    State(s): State<AppState>,
    Path(id): Path<String>,
    Extension(u): Extension<Option<User>>,
    Json(v): Json<Value>,
) -> Result<(axum::http::StatusCode, Json<Value>), AppError> {
    Ok((
        axum::http::StatusCode::CREATED,
        Json(account::conversation(pool(&s)?, &user(u)?, &id, v["body"].as_str()).await?),
    ))
}
async fn report(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
    Json(v): Json<Value>,
) -> Result<(axum::http::StatusCode, Json<Value>), AppError> {
    Ok((
        axum::http::StatusCode::CREATED,
        Json(account::report(pool(&s)?, &user(u)?, &v).await?),
    ))
}
async fn summary(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(
        account::dashboard_summary(pool(&s)?, &user(u)?).await?,
    ))
}
async fn owner(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(
        account::dashboard_panel(pool(&s)?, &user(u)?, true).await?,
    ))
}
async fn borrower(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(
        account::dashboard_panel(pool(&s)?, &user(u)?, false).await?,
    ))
}
async fn deadlines(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(account::deadlines(pool(&s)?, &user(u)?).await?))
}
async fn history(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
    Query(q): Query<HistoryFilter>,
) -> Result<Json<Value>, AppError> {
    let filter = q.filter.unwrap_or_else(|| "all".into());
    let allowed = [
        "all",
        "completed",
        "active",
        "cancelled",
        "late",
        "rejected",
    ];
    let filter = if allowed.contains(&filter.as_str()) {
        filter
    } else {
        "all".into()
    };
    Ok(Json(account::history(pool(&s)?, &user(u)?, &filter).await?))
}
async fn undo_state(State(s): State<AppState>) -> Result<Json<Value>, AppError> {
    Ok(Json(crate::services::undo::state(pool(&s)?).await?))
}
async fn undo(
    State(s): State<AppState>,
    Extension(u): Extension<Option<User>>,
) -> Result<Json<Value>, AppError> {
    Ok(Json(
        crate::services::undo::apply(pool(&s)?, &user(u)?).await?,
    ))
}
