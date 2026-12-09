use std::{io, str::FromStr, time::Duration};

use sqlx::{
    migrate::MigrateError,
    postgres::{PgConnectOptions, PgPoolOptions, PgSslMode},
    PgPool,
};

use crate::config::Config;

pub static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!("./migrations");

pub fn connection_options(config: &Config) -> Result<PgConnectOptions, sqlx::Error> {
    if config.database_url.trim().is_empty() {
        return Err(sqlx::Error::Configuration(Box::new(io::Error::new(
            io::ErrorKind::InvalidInput,
            "DATABASE_URL wajib diisi; Rust membutuhkan server PostgreSQL.",
        ))));
    }

    let options = PgConnectOptions::from_str(&config.database_url)?;
    let local_development_without_tls =
        config.node_env != "production" && is_local_plaintext_url(&config.database_url);
    let options = if local_development_without_tls {
        options
    } else {
        options.ssl_mode(PgSslMode::VerifyFull)
    };
    Ok(options)
}

fn is_local_plaintext_url(url: &str) -> bool {
    let Some((_, query)) = url.split_once('?') else {
        return false;
    };
    let disables_tls = query.split('&').any(|parameter| {
        let Some((key, value)) = parameter.split_once('=') else {
            return false;
        };
        key.eq_ignore_ascii_case("sslmode") && value.eq_ignore_ascii_case("disable")
    });
    let Some((_, after_scheme)) = url.split_once("://") else {
        return false;
    };
    let authority = after_scheme
        .split(['/', '?'])
        .next()
        .unwrap_or_default()
        .rsplit('@')
        .next()
        .unwrap_or_default();
    let host = if authority.starts_with('[') {
        authority
            .strip_prefix('[')
            .and_then(|host| host.split(']').next())
            .unwrap_or_default()
    } else {
        authority.split(':').next().unwrap_or_default()
    };
    disables_tls && (host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1" || host == "::1")
}

pub async fn connect(config: &Config) -> Result<PgPool, sqlx::Error> {
    let options = connection_options(config)?;
    PgPoolOptions::new()
        .max_connections(config.pg_pool_max)
        .acquire_timeout(Duration::from_secs(20))
        .idle_timeout(Duration::from_secs(60))
        .connect_with(options)
        .await
}

pub async fn migrate(pool: &PgPool) -> Result<(), MigrateError> {
    MIGRATOR.run(pool).await
}

/// Apply migrations, seed an empty database, and restore missing catalog categories.
pub async fn initialize(pool: &PgPool) -> Result<bool, Box<dyn std::error::Error + Send + Sync>> {
    migrate(pool).await?;
    let user_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
        .fetch_one(pool)
        .await?;
    let seeded = if user_count == 0 {
        crate::seed::seed_demo(pool, false).await?;
        true
    } else {
        false
    };
    crate::seed::ensure_catalog_categories(pool).await?;
    Ok(seeded)
}
