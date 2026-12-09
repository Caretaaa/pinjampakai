mod app;
mod config;
mod database;
mod error;
mod middleware;
mod routes;
mod security;
mod seed;
mod services;
#[allow(dead_code)]
mod structures;
mod utils;

#[cfg(test)]
mod auth_tests;
#[cfg(test)]
mod structures_tests;
#[cfg(test)]
mod tests;

use std::{error::Error, future::IntoFuture, net::SocketAddr, time::Duration};

use tokio::{net::TcpListener, sync::oneshot, time::timeout};
use tracing_subscriber::EnvFilter;

use app::create_app_with_pool;
use config::Config;

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error + Send + Sync>> {
    let config = Config::from_env();
    config.validate()?;
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .try_init();
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    if !arguments.is_empty() {
        return run_command(&config, &arguments).await;
    }

    let pool = database::connect(&config).await?;
    let seeded = database::initialize(&pool).await?;
    let port = config.port;
    let listener = TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port))).await?;
    tracing::info!(port, seeded, "PinjamPakai Rust server listening");
    let (shutdown_tx, shutdown_rx) = oneshot::channel();
    let server = axum::serve(
        listener,
        create_app_with_pool(config, pool.clone())
            .into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(async move {
        let _ = shutdown_rx.await;
    })
    .into_future();
    tokio::pin!(server);

    tokio::select! {
        result = &mut server => result?,
        _ = shutdown_signal() => {
            let _ = shutdown_tx.send(());
            match timeout(Duration::from_secs(8), &mut server).await {
                Ok(result) => result?,
                Err(_) => {
                    tracing::error!("Graceful shutdown timed out after 8 seconds");
                    std::process::exit(1);
                }
            }
        }
    }
    pool.close().await;
    Ok(())
}

async fn run_command(
    config: &Config,
    arguments: &[String],
) -> Result<(), Box<dyn Error + Send + Sync>> {
    let reset = match arguments {
        [command] if command == "seed" => false,
        [command, flag] if command == "seed" && flag == "--reset" => true,
        _ => return Err("Perintah yang didukung: pinjampakai [seed [--reset]]".into()),
    };
    let pool = database::connect(config).await?;
    database::migrate(&pool).await?;
    let summary = seed::seed_demo(&pool, reset).await?;
    println!(
        "Database PostgreSQL berhasil diisi: {} pengguna, {} barang.",
        summary.users, summary.items
    );
    pool.close().await;
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        if let Err(error) = tokio::signal::ctrl_c().await {
            tracing::error!(%error, "Failed to listen for Ctrl+C");
        }
    };

    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut signal) => {
                signal.recv().await;
            }
            Err(error) => tracing::error!(%error, "Failed to listen for SIGTERM"),
        }
    };

    #[cfg(windows)]
    let terminate = async {
        match tokio::signal::windows::ctrl_break() {
            Ok(mut signal) => {
                signal.recv().await;
            }
            Err(error) => tracing::error!(%error, "Failed to listen for Ctrl+Break"),
        }
    };

    tokio::select! {
        _ = ctrl_c => tracing::info!("Shutdown signal received"),
        _ = terminate => tracing::info!("Termination signal received"),
    }
}
