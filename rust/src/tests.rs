use crate::{
    app::create_app,
    config::Config,
    security::{auth_rate_limit, AuthRateLimiter},
};
use axum::{
    body::{to_bytes, Body},
    http::{header, Request, StatusCode},
    middleware,
    response::IntoResponse,
    routing::post,
    Router,
};
use serde_json::{json, Value};
use tower::ServiceExt;

#[test]
fn baseline_migration_is_idempotent_and_keeps_recovery_updates() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("migrations")
        .join("0001_baseline.sql");
    let migration = std::fs::read_to_string(path).expect("baseline migration exists");

    assert_eq!(migration.matches("CREATE TABLE IF NOT EXISTS").count(), 17);
    assert!(migration.contains("ALTER TABLE items ADD COLUMN IF NOT EXISTS pickup_address"));
    assert!(
        migration.contains("ALTER TABLE borrow_requests ADD COLUMN IF NOT EXISTS handover_status")
    );
    assert!(migration.contains(
        "UPDATE notifications SET link = REPLACE(link, 'panel=incoming', 'panel=masuk')"
    ));
    assert!(migration.contains(
        "UPDATE notifications SET link = REPLACE(link, 'panel=owner', 'panel=pinjaman')"
    ));
    assert!(migration.contains("UPDATE borrow_requests AS r"));
    assert!(migration.contains("r.status = 'approved' AND r.handover_status = 'pending'"));
    assert!(!migration.to_ascii_uppercase().contains("DROP TABLE"));
    assert!(!migration.to_ascii_uppercase().contains("DELETE FROM"));
}

#[test]
fn item_photo_validation_accepts_only_upload_paths_and_absolute_http_urls() {
    for url in [
        "/uploads/a.webp",
        "/assets/default.svg",
        "/api/uploads/storage/uploads/key.jpg",
        "https://cdn.example.test/photo.png",
        "http://localhost/photo.png",
    ] {
        assert!(crate::utils::validate::photo_url(url).is_ok(), "{url}");
    }
    for url in [
        "",
        "javascript:alert(1)",
        "//example.test/photo.png",
        "relative.jpg",
        "data:image/png;base64,AA",
    ] {
        assert!(crate::utils::validate::photo_url(url).is_err(), "{url}");
    }
}

#[test]
fn item_integer_validation_accepts_numeric_strings_and_enforces_bounds() {
    use serde_json::json;
    assert_eq!(
        crate::utils::validate::integer(Some(&json!("14")), "Deposit", 0, 100, true, 0).unwrap(),
        14
    );
    assert!(
        crate::utils::validate::integer(Some(&json!(14.5)), "Deposit", 0, 100, true, 0).is_err()
    );
    assert!(
        crate::utils::validate::integer(Some(&json!(101)), "Deposit", 0, 100, true, 0).is_err()
    );
}

#[test]
fn multipart_upload_parser_checks_fields_formats_sizes_and_file_count() {
    let body=b"--xyz\r\nContent-Disposition: form-data; name=\"photos\"; filename=\"a.PNG\"\r\nContent-Type: image/png\r\n\r\nPNGDATA\r\n--xyz--\r\n";
    let files =
        crate::services::storage::parse_multipart("multipart/form-data; boundary=xyz", body, 32, 6)
            .unwrap();
    assert_eq!(files.len(), 1);
    assert_eq!(files[0].mime, "image/png");
    assert_eq!(files[0].bytes, b"PNGDATA");
    assert!(crate::services::storage::parse_multipart(
        "multipart/form-data; boundary=xyz",
        body,
        3,
        6
    )
    .is_err());
    let bad = String::from_utf8_lossy(body)
        .replace("image/png", "image/gif")
        .into_bytes();
    assert!(crate::services::storage::parse_multipart(
        "multipart/form-data; boundary=xyz",
        &bad,
        32,
        6
    )
    .is_err());
}

#[test]
fn production_database_connections_override_unverified_tls_modes() {
    let mut config = Config::test_defaults();
    config.node_env = "production".to_owned();
    config.database_url =
        "postgres://user:pass@db.example.test/pinjampakai?sslmode=disable".to_owned();
    let options = crate::database::connection_options(&config).expect("valid connection URL");

    assert!(format!("{options:?}").contains("VerifyFull"));

    config.node_env = "development".to_owned();
    config.database_url =
        "postgres://user:pass@db.example.test/pinjampakai?sslmode=require".to_owned();
    let hosted_options =
        crate::database::connection_options(&config).expect("valid hosted connection URL");
    assert!(format!("{hosted_options:?}").contains("VerifyFull"));

    config.database_url = "postgres://user:pass@localhost/pinjampakai?sslmode=disable".to_owned();
    let local_options =
        crate::database::connection_options(&config).expect("valid local connection URL");
    assert!(format!("{local_options:?}").contains("Disable"));

    config.database_url = "postgres://user:pass@[::1]:5432/pinjampakai?sslmode=disable".to_owned();
    let ipv6_options =
        crate::database::connection_options(&config).expect("valid IPv6 loopback URL");
    assert!(format!("{ipv6_options:?}").contains("Disable"));
}

async fn call(app: Router, request: Request<Body>) -> (StatusCode, header::HeaderMap, Vec<u8>) {
    let response = app.oneshot(request).await.expect("router response");
    let status = response.status();
    let headers = response.headers().clone();
    let body = to_bytes(response.into_body(), 2 * 1024 * 1024)
        .await
        .expect("response body")
        .to_vec();
    (status, headers, body)
}

#[tokio::test]
async fn health_returns_node_compatible_payload_and_security_headers() {
    let (status, headers, body) = call(
        create_app(Config::test_defaults()),
        Request::builder()
            .uri("/api/health")
            .body(Body::empty())
            .expect("request"),
    )
    .await;

    assert_eq!(status, StatusCode::OK);
    let payload: Value = serde_json::from_slice(&body).expect("valid health JSON");
    assert_eq!(payload["ok"], true);
    assert_eq!(payload["app"], "PinjamPakai");
    assert!(payload["time"].as_str().is_some());
    assert_eq!(headers["x-content-type-options"], "nosniff");
    assert_eq!(headers["x-frame-options"], "DENY");
    assert_eq!(
        headers["referrer-policy"],
        "strict-origin-when-cross-origin"
    );
    assert_eq!(
        headers["permissions-policy"],
        "geolocation=(), microphone=(), camera=()"
    );
    assert_eq!(
        headers["content-security-policy"],
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
    );
    assert!(!headers.contains_key("x-powered-by"));
}

#[tokio::test]
async fn unknown_api_path_returns_the_exact_json_not_found_contract() {
    let (status, _, body) = call(
        create_app(Config::test_defaults()),
        Request::builder()
            .uri("/api/not-a-route")
            .body(Body::empty())
            .expect("request"),
    )
    .await;

    assert_eq!(status, StatusCode::NOT_FOUND);
    let payload: Value = serde_json::from_slice(&body).expect("valid error JSON");
    assert_eq!(
        payload,
        json!({"error":{"code":"NOT_FOUND","message":"Endpoint API tidak ditemukan."}})
    );
}

#[tokio::test]
async fn auth_middleware_treats_invalid_bearer_as_guest_and_logout_clears_cookie() {
    let app = create_app(Config::test_defaults());
    let (status, _, body) = call(
        app.clone(),
        Request::builder()
            .method("PATCH")
            .uri("/api/auth/me")
            .header(header::AUTHORIZATION, "Bearer invalid.token.value")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"name":"Updated Name"}"#))
            .expect("request"),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(
        serde_json::from_slice::<Value>(&body).unwrap(),
        json!({"error":{"code":"UNAUTHORIZED","message":"Silakan masuk untuk melanjutkan."}})
    );

    let (status, headers, body) = call(
        app,
        Request::builder()
            .method("POST")
            .uri("/api/auth/logout")
            .body(Body::empty())
            .expect("request"),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        headers[header::SET_COOKIE],
        "pp_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"
    );
    assert_eq!(
        serde_json::from_slice::<Value>(&body).unwrap(),
        json!({"ok":true})
    );
}

#[tokio::test]
async fn auth_routes_map_malformed_json_to_node_compatible_error() {
    let (status, _, body) = call(
        create_app(Config::test_defaults()),
        Request::builder()
            .method("POST")
            .uri("/api/auth/login")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from("{"))
            .expect("request"),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(
        serde_json::from_slice::<Value>(&body).unwrap(),
        json!({"error":{"code":"BAD_REQUEST","message":"Body JSON tidak valid."}})
    );
}

#[tokio::test]
async fn spa_path_serves_index_but_missing_asset_stays_not_found() {
    let app = create_app(Config::test_defaults());
    let (spa_status, _, spa_body) = call(
        app.clone(),
        Request::builder()
            .uri("/dashboard")
            .body(Body::empty())
            .expect("request"),
    )
    .await;
    let (index_status, index_headers, _) = call(
        app.clone(),
        Request::builder()
            .uri("/index.html")
            .body(Body::empty())
            .expect("request"),
    )
    .await;
    let (asset_status, _, _) = call(
        app,
        Request::builder()
            .uri("/assets/not-present.svg")
            .body(Body::empty())
            .expect("request"),
    )
    .await;

    assert_eq!(spa_status, StatusCode::OK);
    assert!(String::from_utf8_lossy(&spa_body).contains("<!DOCTYPE html"));
    assert_eq!(index_status, StatusCode::OK);
    assert_eq!(index_headers[header::CACHE_CONTROL], "no-cache");
    assert_eq!(asset_status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn uploads_are_served_with_week_long_immutable_cache_policy() {
    let upload_dir =
        std::env::temp_dir().join(format!("pinjampakai-uploads-{}", std::process::id()));
    std::fs::create_dir_all(&upload_dir).expect("create temporary upload directory");
    std::fs::write(upload_dir.join("phase-one.txt"), "upload fixture").expect("write fixture");
    let mut config = Config::test_defaults();
    config.upload_dir = upload_dir.clone();

    let (status, headers, body) = call(
        create_app(config),
        Request::builder()
            .uri("/uploads/phase-one.txt")
            .body(Body::empty())
            .expect("request"),
    )
    .await;

    std::fs::remove_dir_all(upload_dir).expect("remove temporary upload directory");
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, b"upload fixture");
    assert_eq!(
        headers[header::CACHE_CONTROL],
        "public, max-age=604800, immutable"
    );
}

#[tokio::test]
async fn same_origin_allows_matching_or_missing_origin_and_rejects_foreign_origin() {
    let app = create_app(Config::test_defaults());
    let matching = Request::builder()
        .method("POST")
        .uri("/api/not-a-route")
        .header(header::HOST, "community.test:3000")
        .header(header::ORIGIN, "http://community.test:3000")
        .body(Body::empty())
        .expect("request");
    let (matching_status, _, _) = call(app.clone(), matching).await;

    let missing = Request::builder()
        .method("POST")
        .uri("/api/not-a-route")
        .header(header::HOST, "community.test:3000")
        .body(Body::empty())
        .expect("request");
    let (missing_status, _, _) = call(app.clone(), missing).await;

    let foreign = Request::builder()
        .method("POST")
        .uri("/api/not-a-route")
        .header(header::HOST, "community.test:3000")
        .header(header::ORIGIN, "https://attacker.test")
        .body(Body::empty())
        .expect("request");
    let (foreign_status, _, foreign_body) = call(app.clone(), foreign).await;

    let malformed = Request::builder()
        .method("POST")
        .uri("/api/not-a-route")
        .header(header::HOST, "community.test:3000")
        .header(header::ORIGIN, "not-an-origin")
        .body(Body::empty())
        .expect("request");
    let (malformed_status, _, malformed_body) = call(app, malformed).await;

    assert_eq!(matching_status, StatusCode::NOT_FOUND);
    assert_eq!(missing_status, StatusCode::NOT_FOUND);
    assert_eq!(foreign_status, StatusCode::FORBIDDEN);
    assert_eq!(
        serde_json::from_slice::<Value>(&foreign_body).expect("forbidden JSON")["error"]["message"],
        "Origin request tidak diizinkan."
    );
    assert_eq!(malformed_status, StatusCode::FORBIDDEN);
    assert_eq!(
        serde_json::from_slice::<Value>(&malformed_body).expect("forbidden JSON")["error"]
            ["message"],
        "Origin request tidak valid."
    );
}

async fn ok() -> impl IntoResponse {
    StatusCode::OK
}

#[tokio::test]
async fn auth_rate_limit_uses_one_ip_bucket_across_auth_routes() {
    let limiter = AuthRateLimiter::default();
    let app = Router::new()
        .route("/api/auth/login", post(ok))
        .route("/api/auth/register", post(ok))
        .layer(middleware::from_fn_with_state(limiter, auth_rate_limit));

    for _ in 0..20 {
        let request = Request::builder()
            .method("POST")
            .uri("/api/auth/login")
            .header(header::HOST, "community.test")
            .body(Body::empty())
            .expect("request");
        assert_eq!(call(app.clone(), request).await.0, StatusCode::OK);
    }
    let cross_route = Request::builder()
        .method("POST")
        .uri("/api/auth/register")
        .header(header::HOST, "community.test")
        .body(Body::empty())
        .expect("request");
    let cross_route_status = call(app, cross_route).await.0;

    assert_eq!(cross_route_status, StatusCode::TOO_MANY_REQUESTS);
}

#[cfg(test)]
mod postgres_tests {
    use crate::{app::create_app_with_pool, config::Config, database, seed};
    use axum::{
        body::Body,
        http::{header, Request, StatusCode},
    };
    use bcrypt::verify;
    use serde_json::Value;
    use sqlx::{
        postgres::{PgConnectOptions, PgPoolOptions},
        AssertSqlSafe, PgPool, Row,
    };
    use std::{
        str::FromStr,
        sync::atomic::{AtomicUsize, Ordering},
    };

    static NEXT_SCHEMA: AtomicUsize = AtomicUsize::new(0);

    async fn temporary_schema() -> (PgPool, PgPool, String) {
        let url = std::env::var("TEST_DATABASE_URL")
            .expect("set TEST_DATABASE_URL to a disposable PostgreSQL database");
        let admin = PgPoolOptions::new()
            .max_connections(1)
            .connect(&url)
            .await
            .expect("connect to disposable PostgreSQL database");
        let schema = format!(
            "pp_phase2_{}_{}",
            std::process::id(),
            NEXT_SCHEMA.fetch_add(1, Ordering::Relaxed)
        );
        // The identifier is built only from a fixed prefix and numeric process/test ids.
        sqlx::query(AssertSqlSafe(format!("CREATE SCHEMA {schema}")))
            .execute(&admin)
            .await
            .expect("create isolated test schema");
        let options = PgConnectOptions::from_str(&url)
            .expect("parse TEST_DATABASE_URL")
            .options([("search_path", schema.as_str())]);
        let pool = PgPoolOptions::new()
            .max_connections(2)
            .connect_with(options)
            .await
            .expect("connect to isolated test schema");
        (pool, admin, schema)
    }

    async fn drop_schema(pool: PgPool, admin: PgPool, schema: &str) {
        pool.close().await;
        sqlx::query(AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
            .execute(&admin)
            .await
            .expect("drop isolated test schema");
        admin.close().await;
    }

    #[tokio::test]
    #[ignore = "requires TEST_DATABASE_URL pointing at a disposable PostgreSQL database"]
    async fn migrations_preserve_node_data_recover_legacy_fields_and_are_repeatable() {
        let (pool, admin, schema) = temporary_schema().await;
        sqlx::raw_sql(include_str!("../../server/db/schema.sql"))
            .execute(&pool)
            .await
            .expect("create existing Node schema");
        sqlx::query("INSERT INTO blocks (id, name, created_at) VALUES ('legacy_block', 'Blok lama', '2025-01-01T00:00:00.000Z')")
            .execute(&pool).await.expect("insert existing block");
        sqlx::query("INSERT INTO users (id, name, email, password_hash, block_id, created_at) VALUES ('legacy_user', 'Warga lama', 'legacy@warga.id', 'not-a-login-hash', 'legacy_block', '2025-01-01T00:00:00.000Z')")
            .execute(&pool).await.expect("insert existing user");
        sqlx::query("INSERT INTO categories (id, name, slug) VALUES ('legacy_category', 'Kategori lama', 'kategori-lama')")
            .execute(&pool).await.expect("insert existing category");
        sqlx::query("INSERT INTO items (id, owner_id, category_id, name, condition, block_id, created_at) VALUES ('legacy_item', 'legacy_user', 'legacy_category', 'Barang lama', 'Baik', 'legacy_block', '2025-01-01T00:00:00.000Z')")
            .execute(&pool).await.expect("insert existing item");
        sqlx::query("INSERT INTO notifications (id, user_id, title, link, created_at) VALUES ('legacy_incoming', 'legacy_user', 'Pesan', '/#/dashboard?panel=incoming', '2025-01-01T00:00:00.000Z'), ('legacy_owner', 'legacy_user', 'Pesan', '/#/dashboard?panel=owner', '2025-01-01T00:00:00.000Z')")
            .execute(&pool).await.expect("insert legacy notification links");
        sqlx::query("INSERT INTO borrow_requests (id, item_id, borrower_id, owner_id, start_date, end_date, status, requested_at, handover_status) VALUES ('legacy_request', 'legacy_item', 'legacy_user', 'legacy_user', '2025-01-02', '2025-01-03', 'approved', '2025-01-01T00:00:00.000Z', 'pending')")
            .execute(&pool).await.expect("insert approved legacy request");

        database::migrate(&pool)
            .await
            .expect("run SQLx baseline migration");
        database::migrate(&pool)
            .await
            .expect("run migrations a second time");
        database::initialize(&pool)
            .await
            .expect("initialize existing database");

        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM users WHERE id = 'legacy_user'")
                .fetch_one(&pool)
                .await
                .unwrap(),
            1
        );
        assert_eq!(
            sqlx::query_scalar::<_, String>(
                "SELECT link FROM notifications WHERE id = 'legacy_incoming'"
            )
            .fetch_one(&pool)
            .await
            .unwrap(),
            "/#/dashboard?panel=masuk"
        );
        assert_eq!(
            sqlx::query_scalar::<_, String>(
                "SELECT link FROM notifications WHERE id = 'legacy_owner'"
            )
            .fetch_one(&pool)
            .await
            .unwrap(),
            "/#/dashboard?panel=pinjaman"
        );
        assert_eq!(
            sqlx::query_scalar::<_, String>(
                "SELECT handover_status FROM borrow_requests WHERE id = 'legacy_request'"
            )
            .fetch_one(&pool)
            .await
            .unwrap(),
            "ready_for_pickup"
        );
        assert!(
            seed::seed_demo(&pool, false).await.is_err(),
            "seed without --reset must preserve populated databases"
        );
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM users")
                .fetch_one(&pool)
                .await
                .unwrap(),
            1
        );

        let summary = seed::seed_demo(&pool, true)
            .await
            .expect("reset and seed demo transactionally");
        assert_eq!(summary.users, 19);
        assert_eq!(summary.items, 21);
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM categories")
                .fetch_one(&pool)
                .await
                .unwrap(),
            29
        );
        let password_hash = sqlx::query_scalar::<_, String>(
            "SELECT password_hash FROM users WHERE email = 'ratna@warga.id'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert!(verify("demo1234", &password_hash).expect("valid bcrypt hash"));

        drop_schema(pool, admin, &schema).await;
    }

    #[tokio::test]
    #[ignore = "requires TEST_DATABASE_URL pointing at a disposable PostgreSQL database"]
    async fn startup_migrates_and_seeds_an_empty_database_once() {
        let (pool, admin, schema) = temporary_schema().await;
        let seeded = database::initialize(&pool)
            .await
            .expect("initialize empty database");
        assert!(seeded);
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM users")
                .fetch_one(&pool)
                .await
                .unwrap(),
            19
        );
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM items")
                .fetch_one(&pool)
                .await
                .unwrap(),
            21
        );
        let seeded_again = database::initialize(&pool)
            .await
            .expect("initialize seeded database again");
        assert!(!seeded_again);
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM users")
                .fetch_one(&pool)
                .await
                .unwrap(),
            19
        );
        drop_schema(pool, admin, &schema).await;
    }

    #[tokio::test]
    #[ignore = "requires TEST_DATABASE_URL pointing at a disposable PostgreSQL database"]
    async fn catalog_routes_return_node_shapes_and_keep_private_item_fields_hidden() {
        let (pool, admin, schema) = temporary_schema().await;
        database::initialize(&pool)
            .await
            .expect("initialize catalog fixture");
        let app = create_app_with_pool(Config::test_defaults(), pool.clone());

        let request = Request::builder()
            .uri("/api/categories")
            .body(Body::empty())
            .expect("categories request");
        let (status, _, body) = super::call(app.clone(), request).await;
        assert_eq!(status, StatusCode::OK);
        let categories: Value = serde_json::from_slice(&body).expect("categories JSON");
        assert!(categories["categories"].is_array());
        assert!(categories["flat"].is_array());

        for path in [
            "/api/blocks",
            "/api/community",
            "/api/nearby",
            "/api/structures",
        ] {
            let request = Request::builder()
                .uri(path)
                .body(Body::empty())
                .expect("catalog request");
            let (status, _, body) = super::call(app.clone(), request).await;
            assert_eq!(
                status,
                StatusCode::OK,
                "{path}: {}",
                String::from_utf8_lossy(&body)
            );
            assert!(
                serde_json::from_slice::<Value>(&body).is_ok(),
                "{path} must return JSON"
            );
        }

        let request = Request::builder()
            .uri("/api/items?limit=2")
            .body(Body::empty())
            .expect("items request");
        let (status, _, body) = super::call(app.clone(), request).await;
        assert_eq!(status, StatusCode::OK);
        let listing: Value = serde_json::from_slice(&body).expect("items JSON");
        assert_eq!(listing["items"].as_array().unwrap().len(), 2);
        assert_eq!(listing["limit"], 2);
        let item = &listing["items"][0];
        assert!(item["owner"].is_object());
        assert!(item["category"].is_object());
        assert!(item.get("owner_id").is_none());
        assert!(item.get("pickup_address").is_none());

        let request = Request::builder()
            .uri("/api/items/itm_bor")
            .body(Body::empty())
            .expect("item detail request");
        let (status, _, body) = super::call(app.clone(), request).await;
        assert_eq!(status, StatusCode::OK);
        let detail: Value = serde_json::from_slice(&body).expect("item detail JSON");
        assert!(
            detail["item"]["active_loan"].is_object() || detail["item"]["active_loan"].is_null()
        );
        assert!(detail["item"]["similar"].is_array());

        let request = Request::builder()
            .uri("/api/items/itm_bor/queue")
            .body(Body::empty())
            .expect("item queue request");
        let (status, _, body) = super::call(app, request).await;
        assert_eq!(status, StatusCode::OK);
        let queue: Value = serde_json::from_slice(&body).expect("item queue JSON");
        assert_eq!(queue["item"]["id"], "itm_bor");
        assert!(queue["entries"].is_array());
        drop_schema(pool, admin, &schema).await;
    }

    #[tokio::test]
    #[ignore = "requires TEST_DATABASE_URL pointing at a disposable PostgreSQL database"]
    async fn item_create_update_delete_validate_and_record_side_effects() {
        use serde_json::json;
        let (pool, admin, schema) = temporary_schema().await;
        database::initialize(&pool)
            .await
            .expect("initialize item fixture");
        let user = crate::services::auth::find_user_by_email(&pool, "ratna@warga.id")
            .await
            .unwrap()
            .expect("seed owner");
        let token = crate::services::auth::sign_token(
            &user.id,
            &user.role,
            &user.name,
            "pinjampakai-dev-secret-change-me",
            "7d",
        )
        .unwrap();
        let category:String=sqlx::query_scalar("SELECT c.id FROM categories c WHERE NOT EXISTS(SELECT 1 FROM categories child WHERE child.parent_id=c.id) ORDER BY c.id LIMIT 1")
            .fetch_one(&pool).await.unwrap();
        let app = create_app_with_pool(Config::test_defaults(), pool.clone());
        let payload = json!({"name":"Bor mini portabel","description":"Barang uji fase enam dengan deskripsi valid.","category_id":category,"condition":"Baik","block_id":user.block_id,"pickup_address":"Alamat pengambilan uji","maps_url":"https://maps.google.com/?q=Bandung","photos":["https://cdn.example.test/bor.jpg"],"max_days":7,"deposit":0,"fee":0,"available_now":true});
        let request = Request::builder()
            .method("POST")
            .uri("/api/items")
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::AUTHORIZATION, format!("Bearer {token}"))
            .body(Body::from(payload.to_string()))
            .unwrap();
        let (status, _, body) = super::call(app.clone(), request).await;
        assert_eq!(
            status,
            StatusCode::CREATED,
            "{}",
            String::from_utf8_lossy(&body)
        );
        let created: Value = serde_json::from_slice(&body).unwrap();
        let id = created["item"]["id"].as_str().unwrap();

        let request = Request::builder()
            .method("PATCH")
            .uri(format!("/api/items/{id}"))
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::AUTHORIZATION, format!("Bearer {token}"))
            .body(Body::from(
                json!({"name":"Bor mini portabel baru","available_now":false}).to_string(),
            ))
            .unwrap();
        let (status, _, body) = super::call(app.clone(), request).await;
        assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
        assert_eq!(
            serde_json::from_slice::<Value>(&body).unwrap()["item"]["availability"],
            "inactive"
        );

        let request = Request::builder()
            .method("DELETE")
            .uri(format!("/api/items/{id}"))
            .header(header::AUTHORIZATION, format!("Bearer {token}"))
            .body(Body::empty())
            .unwrap();
        let (status, _, body) = super::call(app, request).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(serde_json::from_slice::<Value>(&body).unwrap()["ok"], true);
        let audit: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM audit_logs WHERE entity_type='item' AND entity_id=$1",
        )
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
        let actions: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM actions WHERE payload->>'itemId'=$1")
                .bind(id)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(audit, 3);
        assert_eq!(actions, 3);
        drop_schema(pool, admin, &schema).await;
    }

    #[tokio::test]
    #[ignore = "requires TEST_DATABASE_URL pointing at a disposable PostgreSQL database"]
    async fn concurrent_approvals_create_one_active_loan_and_queue_positions_repair_fifo() {
        let (pool, admin, schema) = temporary_schema().await;
        database::initialize(&pool)
            .await
            .expect("initialize request fixture");
        let item=sqlx::query("SELECT i.id,i.owner_id FROM items i WHERE i.availability='available' AND i.moderation_status='active' AND i.pickup_address IS NOT NULL AND i.maps_url IS NOT NULL AND NOT EXISTS(SELECT 1 FROM loans l WHERE l.item_id=i.id AND l.status='active') AND NOT EXISTS(SELECT 1 FROM queue_entries q WHERE q.item_id=i.id AND q.status IN ('waiting','next','ready')) ORDER BY i.id LIMIT 1")
            .fetch_one(&pool).await.unwrap();
        let item_id: String = item.get("id");
        let owner_id: String = item.get("owner_id");
        let owner = crate::services::auth::find_user_by_id(&pool, &owner_id)
            .await
            .unwrap()
            .unwrap();
        let borrowers = sqlx::query("SELECT id FROM users WHERE id<>$1 ORDER BY id LIMIT 3")
            .bind(&owner_id)
            .fetch_all(&pool)
            .await
            .unwrap();
        let user_ids = borrowers
            .iter()
            .map(|r| r.get::<String, _>("id"))
            .collect::<Vec<_>>();
        let requests = ["req_concurrent_a", "req_concurrent_b"];
        for (index, request_id) in requests.iter().enumerate() {
            sqlx::query("INSERT INTO borrow_requests(id,item_id,borrower_id,owner_id,start_date,end_date,status,note,rejection_reason,requested_at) VALUES($1,$2,$3,$4,'2026-12-08','2026-12-10','pending','','','2026-12-07T00:00:00.000Z')")
                .bind(request_id).bind(&item_id).bind(&user_ids[index]).bind(&owner_id).execute(&pool).await.unwrap();
        }
        let (first, second) = tokio::join!(
            crate::services::requests::approve(&pool, &owner, requests[0]),
            crate::services::requests::approve(&pool, &owner, requests[1])
        );
        assert_ne!(
            first.is_ok(),
            second.is_ok(),
            "exactly one approval must win"
        );
        let active: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM loans WHERE item_id=$1 AND status='active'")
                .bind(&item_id)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(active, 1);

        let (winner_loan, loser_index) = if let Ok(id) = first {
            (id, 1)
        } else {
            (second.unwrap(), 0)
        };
        let queued_id = "req_fifo_next";
        sqlx::query("UPDATE borrow_requests SET status='queued' WHERE id=$1")
            .bind(requests[loser_index])
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO queue_entries(id,item_id,request_id,user_id,position,status,joined_at) VALUES('que_fifo_a',$1,$2,$3,1,'waiting','2026-12-07T00:00:00.000Z')")
            .bind(&item_id).bind(requests[loser_index]).bind(&user_ids[loser_index]).execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO borrow_requests(id,item_id,borrower_id,owner_id,start_date,end_date,status,note,rejection_reason,requested_at) VALUES($1,$2,$3,$4,'2026-12-08','2026-12-09','queued','','','2026-12-07T00:01:00.000Z')")
            .bind(queued_id).bind(&item_id).bind(&user_ids[2]).bind(&owner_id).execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO queue_entries(id,item_id,request_id,user_id,position,status,joined_at) VALUES('que_fifo_b',$1,$2,$3,2,'waiting','2026-12-07T00:01:00.000Z')")
            .bind(&item_id).bind(queued_id).bind(&user_ids[2]).execute(&pool).await.unwrap();
        crate::services::requests::cancel(
            &pool,
            &crate::services::auth::find_user_by_id(&pool, &user_ids[loser_index])
                .await
                .unwrap()
                .unwrap(),
            requests[loser_index],
        )
        .await
        .unwrap();
        let position: i32 =
            sqlx::query_scalar("SELECT position FROM queue_entries WHERE id='que_fifo_b'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(
            position, 1,
            "cancelling a queue head repairs the remaining position"
        );
        crate::services::requests::return_loan(&pool, &owner, &winner_loan)
            .await
            .unwrap();
        let status: String =
            sqlx::query_scalar("SELECT status FROM queue_entries WHERE id='que_fifo_b'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(status, "ready", "the FIFO head is promoted after return");
        drop_schema(pool, admin, &schema).await;
    }

    #[tokio::test]
    #[ignore = "requires TEST_DATABASE_URL pointing at a disposable PostgreSQL database"]
    async fn request_api_runs_pending_approval_loan_and_return_lifecycle() {
        let (pool, admin, schema) = temporary_schema().await;
        database::initialize(&pool)
            .await
            .expect("initialize request API fixture");
        let pair=sqlx::query("SELECT i.id,i.owner_id,u.id borrower_id FROM items i JOIN users u ON u.id<>i.owner_id AND u.status='active' WHERE i.max_days>=2 AND i.availability='available' AND i.moderation_status='active' AND i.pickup_address IS NOT NULL AND i.maps_url IS NOT NULL AND NOT EXISTS(SELECT 1 FROM loans l WHERE l.item_id=i.id AND l.status='active') AND NOT EXISTS(SELECT 1 FROM queue_entries q WHERE q.item_id=i.id AND q.status IN ('waiting','next','ready')) AND NOT EXISTS(SELECT 1 FROM borrow_requests r WHERE r.item_id=i.id AND r.borrower_id=u.id AND r.status IN ('pending','queued','ready','approved')) ORDER BY i.id,u.id LIMIT 1")
            .fetch_one(&pool).await.unwrap();
        let item_id: String = pair.get("id");
        let owner_id: String = pair.get("owner_id");
        let borrower_id: String = pair.get("borrower_id");
        let owner = crate::services::auth::find_user_by_id(&pool, &owner_id)
            .await
            .unwrap()
            .unwrap();
        let borrower = crate::services::auth::find_user_by_id(&pool, &borrower_id)
            .await
            .unwrap()
            .unwrap();
        let secret = "pinjampakai-dev-secret-change-me";
        let owner_token =
            crate::services::auth::sign_token(&owner.id, &owner.role, &owner.name, secret, "7d")
                .unwrap();
        let borrower_token = crate::services::auth::sign_token(
            &borrower.id,
            &borrower.role,
            &borrower.name,
            secret,
            "7d",
        )
        .unwrap();
        let app = create_app_with_pool(Config::test_defaults(), pool.clone());
        let start = (chrono::Utc::now().date_naive() + chrono::Duration::days(1))
            .format("%Y-%m-%d")
            .to_string();
        let end = (chrono::Utc::now().date_naive() + chrono::Duration::days(2))
            .format("%Y-%m-%d")
            .to_string();
        let request = Request::builder()
            .method("POST")
            .uri(format!("/api/items/{item_id}/requests"))
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::AUTHORIZATION, format!("Bearer {borrower_token}"))
            .body(Body::from(
                serde_json::json!({"start_date":start,"end_date":end,"note":"Mohon dipinjam"})
                    .to_string(),
            ))
            .unwrap();
        let (status, _, body) = super::call(app.clone(), request).await;
        assert_eq!(
            status,
            StatusCode::CREATED,
            "{}",
            String::from_utf8_lossy(&body)
        );
        let created: Value = serde_json::from_slice(&body).unwrap();
        let request_id = created["request"]["id"].as_str().unwrap();
        assert_eq!(created["request"]["status"], "pending");
        let request = Request::builder()
            .method("POST")
            .uri(format!("/api/requests/{request_id}/approve"))
            .header(header::AUTHORIZATION, format!("Bearer {owner_token}"))
            .body(Body::empty())
            .unwrap();
        let (status, _, body) = super::call(app.clone(), request).await;
        assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
        let loan_id = serde_json::from_slice::<Value>(&body).unwrap()["loan_id"]
            .as_str()
            .unwrap()
            .to_owned();
        let request = Request::builder()
            .uri(format!("/api/loans/{loan_id}"))
            .header(header::AUTHORIZATION, format!("Bearer {borrower_token}"))
            .body(Body::empty())
            .unwrap();
        let (status, _, body) = super::call(app.clone(), request).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            serde_json::from_slice::<Value>(&body).unwrap()["loan"]["status"],
            "active"
        );
        let request = Request::builder()
            .method("POST")
            .uri(format!("/api/loans/{loan_id}/return"))
            .header(header::AUTHORIZATION, format!("Bearer {borrower_token}"))
            .body(Body::empty())
            .unwrap();
        let (status, _, body) = super::call(app, request).await;
        assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
        assert_eq!(
            serde_json::from_slice::<Value>(&body).unwrap()["loan"]["status"],
            "returned"
        );
        drop_schema(pool, admin, &schema).await;
    }

    #[tokio::test]
    #[ignore = "requires TEST_DATABASE_URL pointing at a disposable PostgreSQL database"]
    async fn auth_routes_register_login_update_profile_reset_once_and_attach_only_active_users() {
        let (pool, admin, schema) = temporary_schema().await;
        database::initialize(&pool)
            .await
            .expect("seed isolated auth database");
        let app = create_app_with_pool(Config::test_defaults(), pool.clone());

        let register = Request::builder().method("POST").uri("/api/auth/register")
            .header(header::CONTENT_TYPE,"application/json")
            .body(Body::from(r#"{"name":"Warga Tes","email":"auth-phase4@warga.id","password":"rahasia123","block_id":"blk_c"}"#)).expect("request");
        let (status, _, body) = super::call(app.clone(), register).await;
        assert_eq!(status, StatusCode::CREATED);
        let registered: Value = serde_json::from_slice(&body).expect("register payload");
        let user_id = registered["user"]["id"]
            .as_str()
            .expect("user id")
            .to_owned();
        let token = registered["token"]
            .as_str()
            .expect("session token")
            .to_owned();
        assert_eq!(registered["user"]["email"], "auth-phase4@warga.id");
        assert_eq!(registered["expires_in"], 604800000_u64);

        let profile = Request::builder()
            .method("PATCH")
            .uri("/api/auth/me")
            .header(header::AUTHORIZATION, format!("Bearer {token}"))
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(
                r#"{"name":"Warga Diperbarui","bio":"Halo","phone":"081234567890"}"#,
            ))
            .expect("request");
        let (status, _, body) = super::call(app.clone(), profile).await;
        assert_eq!(status, StatusCode::OK);
        let profile: Value = serde_json::from_slice(&body).expect("profile payload");
        assert_eq!(profile["user"]["name"], "Warga Diperbarui");
        assert_eq!(profile["user"]["phone"], "081234567890");

        let forgot = Request::builder()
            .method("POST")
            .uri("/api/auth/forgot-password")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"email":"auth-phase4@warga.id"}"#))
            .expect("request");
        let (status, _, body) = super::call(app.clone(), forgot).await;
        assert_eq!(status, StatusCode::OK);
        let reset: Value = serde_json::from_slice(&body).expect("reset payload");
        let reset_token = reset["dev_token"]
            .as_str()
            .expect("development reset token")
            .to_owned();
        assert_eq!(reset_token.len(), 24);
        assert!(reset_token
            .chars()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_lowercase()));
        let stored_hash: String = sqlx::query_scalar(
            "SELECT token_hash FROM password_resets ORDER BY created_at DESC LIMIT 1",
        )
        .fetch_one(&pool)
        .await
        .expect("stored reset hash");
        assert_ne!(stored_hash, reset_token);

        let reset_request = Request::builder()
            .method("POST")
            .uri("/api/auth/reset-password")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(format!(
                r#"{{"token":"{reset_token}","password":"sandi-baru-123"}}"#
            )))
            .expect("request");
        let (status, _, body) = super::call(app.clone(), reset_request).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            serde_json::from_slice::<Value>(&body).unwrap()["message"],
            "Kata sandi berhasil diatur ulang. Silakan masuk dengan kata sandi baru."
        );

        let reused = Request::builder()
            .method("POST")
            .uri("/api/auth/reset-password")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(format!(
                r#"{{"token":"{reset_token}","password":"sandi-baru-123"}}"#
            )))
            .expect("request");
        assert_eq!(
            super::call(app.clone(), reused).await.0,
            StatusCode::UNPROCESSABLE_ENTITY
        );

        let login = Request::builder()
            .method("POST")
            .uri("/api/auth/login")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(
                r#"{"email":"auth-phase4@warga.id","password":"sandi-baru-123"}"#,
            ))
            .expect("request");
        let (status, _, body) = super::call(app.clone(), login).await;
        assert_eq!(status, StatusCode::OK);
        let login: Value = serde_json::from_slice(&body).expect("login payload");
        let new_token = login["token"].as_str().expect("login token");

        sqlx::query("UPDATE users SET status='suspended' WHERE id=$1")
            .bind(&user_id)
            .execute(&pool)
            .await
            .expect("suspend test user");
        let me = Request::builder()
            .uri("/api/auth/me")
            .header(header::AUTHORIZATION, format!("Bearer {new_token}"))
            .body(Body::empty())
            .expect("request");
        let (status, _, body) = super::call(app.clone(), me).await;
        assert_eq!(status, StatusCode::OK);
        assert!(serde_json::from_slice::<Value>(&body).unwrap()["user"].is_null());

        let effects:(i64,i64)=sqlx::query_as("SELECT (SELECT COUNT(*) FROM notifications WHERE user_id=$1),(SELECT COUNT(*) FROM audit_logs WHERE actor_id=$1)").bind(&user_id).fetch_one(&pool).await.expect("auth audit and notifications");
        assert_eq!(effects.0, 2);
        assert_eq!(effects.1, 3);
        let used: bool = sqlx::query_scalar(
            "SELECT used FROM password_resets WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1",
        )
        .bind(&user_id)
        .fetch_one(&pool)
        .await
        .expect("reset token used state");
        assert!(used);
        drop_schema(pool, admin, &schema).await;
    }
}
