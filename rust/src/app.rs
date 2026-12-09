use axum::{
    body::Body,
    extract::{Request, State},
    http::{header, Method, StatusCode},
    middleware,
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use chrono::{SecondsFormat, Utc};
use serde::Serialize;
use tower::ServiceExt;
use tower_http::{
    services::{ServeDir, ServeFile},
    trace::TraceLayer,
};

use crate::{
    config::{project_root, Config},
    error::AppError,
    middleware::auth::{attach_user, AuthContext},
    routes,
    security::{auth_rate_limit, same_origin_only, security_headers, AuthRateLimiter},
};
use sqlx::PgPool;

#[derive(Serialize)]
struct HealthResponse {
    ok: bool,
    app: &'static str,
    time: String,
}

#[derive(Clone)]
pub struct AppState {
    pub config: Config,
    pub pool: Option<PgPool>,
}

#[cfg(test)]
pub fn create_app(config: Config) -> Router {
    create_app_inner(config, None)
}

pub fn create_app_with_pool(config: Config, pool: PgPool) -> Router {
    create_app_inner(config, Some(pool))
}

fn create_app_inner(config: Config, pool: Option<PgPool>) -> Router {
    let app_state = AppState {
        config: config.clone(),
        pool: pool.clone(),
    };
    let upload_service = tower::ServiceBuilder::new()
        .layer(middleware::from_fn(upload_cache_control))
        .service(ServeDir::new(config.upload_dir).append_index_html_on_directories(false));
    Router::new()
        .route("/api/health", get(health))
        .nest("/api/auth", routes::auth::router())
        .nest(
            "/api/admin",
            routes::admin::router().merge(routes::admin_extra::router()),
        )
        .nest(
            "/api",
            routes::catalog::router()
                .merge(routes::items::router())
                .merge(routes::uploads::router())
                .merge(routes::transactions::router())
                .merge(routes::payments::router())
                .merge(routes::me::router()),
        )
        .nest(
            "/api/midtrans/notification",
            routes::payments::notification_router(),
        )
        .nest_service("/uploads", upload_service)
        .fallback(static_fallback)
        .with_state(app_state.clone())
        .layer(axum::extract::DefaultBodyLimit::max(1024 * 1024))
        .layer(middleware::from_fn_with_state(
            AuthRateLimiter::default(),
            auth_rate_limit,
        ))
        .layer(middleware::from_fn(same_origin_only))
        .layer(middleware::from_fn_with_state(
            AuthContext {
                pool,
                jwt_secret: config.jwt_secret,
            },
            attach_user,
        ))
        .layer(TraceLayer::new_for_http())
        .layer(middleware::from_fn(security_headers))
}

async fn health() -> Json<HealthResponse> {
    Json(HealthResponse {
        ok: true,
        app: "PinjamPakai",
        time: Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true),
    })
}

async fn upload_cache_control(request: Request<Body>, next: middleware::Next) -> Response {
    let mut response = next.run(request).await;
    if response.status().is_success() {
        response.headers_mut().insert(
            header::CACHE_CONTROL,
            header::HeaderValue::from_static("public, max-age=604800, immutable"),
        );
    }
    response
}

async fn static_fallback(State(_state): State<AppState>, request: Request<Body>) -> Response {
    let method = request.method().clone();
    let uri = request.uri().clone();
    let headers = request.headers().clone();
    let path = uri.path().to_owned();
    if path == "/api" || path.starts_with("/api/") {
        return api_not_found();
    }
    if !matches!(method, Method::GET | Method::HEAD) {
        return StatusCode::NOT_FOUND.into_response();
    }

    let static_service =
        ServeDir::new(project_root().join("public")).append_index_html_on_directories(false);
    let static_response = match static_service.oneshot(request).await {
        Ok(response) => response.map(Body::new),
        Err(never) => match never {},
    };
    if static_response.status() != StatusCode::NOT_FOUND {
        return set_index_cache_policy(static_response, &path);
    }
    if path.contains('.') {
        return static_response;
    }

    let index_uri = match "/index.html".parse::<axum::http::Uri>() {
        Ok(uri) => uri,
        Err(_) => return StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    };
    let request_for_index = match Request::builder()
        .method(method)
        .uri(index_uri)
        .body(Body::empty())
    {
        Ok(mut request) => {
            *request.headers_mut() = headers;
            request
        }
        Err(_) => return StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    };
    let response = match ServeFile::new(project_root().join("public").join("index.html"))
        .oneshot(request_for_index)
        .await
    {
        Ok(response) => response.map(Body::new),
        Err(never) => match never {},
    };
    set_index_cache_policy(response, "/index.html")
}

fn set_index_cache_policy(mut response: Response, path: &str) -> Response {
    if path == "/index.html" && response.status().is_success() {
        response.headers_mut().insert(
            header::CACHE_CONTROL,
            header::HeaderValue::from_static("no-cache"),
        );
    }
    response
}

fn api_not_found() -> Response {
    AppError::not_found("Endpoint API tidak ditemukan.").into_response()
}
