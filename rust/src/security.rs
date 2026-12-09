use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use axum::{
    body::Body,
    extract::{ConnectInfo, Request, State},
    http::{header, HeaderValue, Method, StatusCode, Uri},
    middleware::Next,
    response::{IntoResponse, Response},
};

use crate::error::AppError;

const AUTH_RATE_WINDOW: Duration = Duration::from_secs(10 * 60);
const SECURITY_HEADERS: [(&str, &str); 5] = [
    ("x-content-type-options", "nosniff"),
    ("x-frame-options", "DENY"),
    ("referrer-policy", "strict-origin-when-cross-origin"),
    ("permissions-policy", "geolocation=(), microphone=(), camera=()"),
    ("content-security-policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"),
];

#[derive(Clone, Default)]
pub struct AuthRateLimiter {
    buckets: Arc<Mutex<HashMap<String, Bucket>>>,
}

#[derive(Clone)]
struct Bucket {
    count: u32,
    reset_at: Instant,
}

pub async fn security_headers(request: Request<Body>, next: Next) -> Response {
    let mut response = next.run(request).await;
    for (name, value) in SECURITY_HEADERS {
        if let (Ok(name), Ok(value)) = (
            name.parse::<axum::http::HeaderName>(),
            HeaderValue::from_str(value),
        ) {
            response.headers_mut().insert(name, value);
        }
    }
    response
}

pub async fn same_origin_only(request: Request<Body>, next: Next) -> Response {
    let path = request.uri().path();
    if !(path == "/api" || path.starts_with("/api/"))
        || matches!(
            *request.method(),
            Method::GET | Method::HEAD | Method::OPTIONS
        )
        || path == "/api/midtrans/notification"
    {
        return next.run(request).await;
    }

    let Some(origin) = request.headers().get(header::ORIGIN) else {
        return next.run(request).await;
    };
    let host = request
        .headers()
        .get(header::HOST)
        .and_then(|value| value.to_str().ok());
    let origin_host = origin
        .to_str()
        .ok()
        .and_then(|raw| raw.parse::<Uri>().ok())
        .filter(|uri| matches!(uri.scheme_str(), Some("http" | "https")))
        .and_then(|uri| {
            uri.authority()
                .map(|authority| authority.as_str().to_owned())
        });
    match (origin_host, host) {
        (Some(origin_host), Some(host)) if origin_host.eq_ignore_ascii_case(host) => {
            next.run(request).await
        }
        (None, _) => AppError::forbidden("Origin request tidak valid.").into_response(),
        _ => AppError::forbidden("Origin request tidak diizinkan.").into_response(),
    }
}

pub async fn auth_rate_limit(
    State(limiter): State<AuthRateLimiter>,
    request: Request<Body>,
    next: Next,
) -> Response {
    let Some(maximum) = auth_maximum(request.method(), request.uri().path()) else {
        return next.run(request).await;
    };
    let key = client_ip(&request);
    let now = Instant::now();
    let limited = {
        let mut buckets = match limiter.buckets.lock() {
            Ok(value) => value,
            Err(poisoned) => poisoned.into_inner(),
        };
        let bucket = buckets.entry(key).or_insert_with(|| Bucket {
            count: 0,
            reset_at: now + AUTH_RATE_WINDOW,
        });
        if bucket.reset_at <= now {
            bucket.count = 0;
            bucket.reset_at = now + AUTH_RATE_WINDOW;
        }
        bucket.count = bucket.count.saturating_add(1);
        bucket.count > maximum
    };
    if limited {
        return AppError::new(
            StatusCode::TOO_MANY_REQUESTS,
            "RATE_LIMITED",
            "Terlalu banyak percobaan. Coba lagi beberapa menit lagi.",
        )
        .into_response();
    }
    next.run(request).await
}

fn auth_maximum(method: &Method, path: &str) -> Option<u32> {
    if method != Method::POST {
        return None;
    }
    match path {
        "/api/auth/register" => Some(20),
        "/api/auth/login" => Some(30),
        "/api/auth/forgot-password" | "/api/auth/reset-password" => Some(10),
        _ => None,
    }
}

fn client_ip(request: &Request<Body>) -> String {
    if let Some(value) = request
        .headers()
        .get("x-forwarded-for")
        .and_then(|value| value.to_str().ok())
    {
        if let Some(address) = value
            .split(',')
            .next_back()
            .map(str::trim)
            .filter(|part| !part.is_empty())
        {
            return address.to_owned();
        }
    }
    request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ConnectInfo(address)| address.ip().to_string())
        .unwrap_or_else(|| "unknown".to_owned())
}
