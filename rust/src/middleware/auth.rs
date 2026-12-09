use axum::{
    body::Body,
    extract::{Request, State},
    http::StatusCode,
    middleware::Next,
    response::{IntoResponse, Response},
};
use sqlx::PgPool;

use crate::{
    error::AppError,
    services::auth::{find_user_by_id, verify_token, User},
};

#[derive(Clone)]
pub struct AuthContext {
    pub pool: Option<PgPool>,
    pub jwt_secret: String,
}

pub async fn attach_user(
    State(context): State<AuthContext>,
    mut request: Request<Body>,
    next: Next,
) -> Response {
    let token = request
        .headers()
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .unwrap_or_default()
        .strip_prefix("Bearer ")
        .map(str::trim)
        .filter(|token| !token.is_empty());
    let user: Option<User> = if let (Some(token), Some(pool)) = (token, context.pool.as_ref()) {
        match verify_token(token, &context.jwt_secret) {
            Ok(claims) => match find_user_by_id(pool, &claims.sub).await {
                Ok(Some(user)) if user.status == "active" => Some(user),
                Ok(_) => None,
                Err(error) => return error.into_response(),
            },
            Err(_) => None,
        }
    } else {
        None
    };
    request.extensions_mut().insert(user);
    next.run(request).await
}

pub async fn require_auth(request: Request<Body>, next: Next) -> Response {
    if request
        .extensions()
        .get::<Option<User>>()
        .and_then(Option::as_ref)
        .is_none()
    {
        return AppError::unauthorized("Silakan masuk untuk melanjutkan.").into_response();
    }
    next.run(request).await
}

#[allow(dead_code)]
pub async fn require_admin(request: Request<Body>, next: Next) -> Response {
    let Some(user) = request
        .extensions()
        .get::<Option<User>>()
        .and_then(Option::as_ref)
    else {
        return AppError::unauthorized("Silakan masuk sebagai admin.").into_response();
    };
    if user.role != "admin" {
        return AppError::forbidden("Halaman ini hanya untuk admin komunitas.").into_response();
    }
    next.run(request).await
}

pub fn unavailable_pool() -> AppError {
    AppError::new(
        StatusCode::SERVICE_UNAVAILABLE,
        "INTERNAL_ERROR",
        "Database PostgreSQL tidak tersedia.",
    )
}
