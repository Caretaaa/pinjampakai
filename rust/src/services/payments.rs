use std::{
    io::Write,
    process::{Command, Stdio},
};

use serde_json::{json, Value};
use sha2::{Digest, Sha512};
use sqlx::{PgPool, Row};

use crate::{
    config::Config,
    error::AppError,
    services::notifications::{notify, Notification},
    utils::ids::new_id,
};

const DAY_MS: i64 = 86_400_000;
fn now() -> String {
    crate::services::auth::now_iso()
}
fn as_payment(row: &sqlx::postgres::PgRow) -> Value {
    json!({"id":row.get::<String,_>("id"),"request_id":row.get::<String,_>("request_id"),"order_id":row.get::<String,_>("order_id"),"amount":row.get::<i32,_>("amount"),"currency":row.get::<String,_>("currency"),"status":row.get::<String,_>("status"),"redirect_url":row.get::<Option<String>,_>("redirect_url"),"created_at":row.get::<String,_>("created_at"),"updated_at":row.get::<String,_>("updated_at"),"paid_at":row.get::<Option<String>,_>("paid_at")})
}

fn base(config: &Config) -> String {
    if !config.midtrans_base_url.trim().is_empty() {
        return config.midtrans_base_url.trim_end_matches('/').to_owned();
    }
    if config.midtrans_env.eq_ignore_ascii_case("sandbox") {
        "https://app.sandbox.midtrans.com".to_owned()
    } else {
        "https://app.midtrans.com".to_owned()
    }
}
fn core_base(config: &Config) -> String {
    if !config.midtrans_base_url.trim().is_empty() {
        return config.midtrans_base_url.trim_end_matches('/').to_owned();
    }
    if config.midtrans_env.eq_ignore_ascii_case("sandbox") {
        "https://api.sandbox.midtrans.com".to_owned()
    } else {
        "https://api.midtrans.com".to_owned()
    }
}
fn curl_quote(value: &str) -> String {
    format!(
        "\"{}\"",
        value
            .replace('\\', "\\\\")
            .replace('"', "\\\"")
            .replace('\n', "\\n")
    )
}
async fn http_json(
    config: &Config,
    url: String,
    method: &str,
    payload: Option<Value>,
) -> Result<(u16, Value), AppError> {
    if config.midtrans_server_key.is_empty() {
        return Err(AppError::new(
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            "MIDTRANS_NOT_CONFIGURED",
            "Pembayaran online belum dikonfigurasi.",
        ));
    }
    let key = config.midtrans_server_key.clone();
    let data = payload.map(|p| p.to_string());
    let method = method.to_owned();
    let response = tokio::task::spawn_blocking(move || {
        let mut cmd = Command::new("curl");
        cmd.args([
            "--silent",
            "--show-error",
            "--max-time",
            "15",
            "--config",
            "-",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
        let mut child = cmd.spawn()?;
        let mut conf = format!(
            "url = {}\nrequest = {}\nuser = {}\nheader = {}\nwrite-out = {}\n",
            curl_quote(&url),
            curl_quote(&method),
            curl_quote(&format!("{key}:")),
            curl_quote("Accept: application/json"),
            curl_quote("\\n__PINJAMPAKAI_STATUS__:%{http_code}")
        );
        if data.is_some() {
            conf.push_str(&format!(
                "header = {}\ndata = {}\n",
                curl_quote("Content-Type: application/json"),
                curl_quote(data.as_deref().unwrap_or_default())
            ));
        }
        child
            .stdin
            .take()
            .ok_or_else(|| std::io::Error::other("curl stdin unavailable"))?
            .write_all(conf.as_bytes())?;
        child.wait_with_output()
    })
    .await
    .map_err(|error| {
        tracing::error!(%error,"Midtrans HTTP task failed");
        AppError::internal()
    })?
    .map_err(|error| {
        tracing::error!(%error,"Midtrans HTTP client failed");
        AppError::new(
            axum::http::StatusCode::BAD_GATEWAY,
            "MIDTRANS_UNAVAILABLE",
            "Tidak dapat menghubungi Midtrans.",
        )
    })?;
    let stdout = String::from_utf8_lossy(&response.stdout);
    let Some((body, status)) = stdout.rsplit_once("\n__PINJAMPAKAI_STATUS__:") else {
        return Err(AppError::new(
            axum::http::StatusCode::BAD_GATEWAY,
            "MIDTRANS_UNAVAILABLE",
            "Respons Midtrans tidak valid.",
        ));
    };
    let code = status.trim().parse::<u16>().unwrap_or(0);
    let value = serde_json::from_str(body).unwrap_or_else(|_| json!({}));
    Ok((code, value))
}

fn safe_base(config: &Config) -> Result<String, AppError> {
    if config.app_base_url.is_empty() {
        if config.node_env == "production" {
            return Err(AppError::new(
                axum::http::StatusCode::INTERNAL_SERVER_ERROR,
                "APP_BASE_URL_REQUIRED",
                "Atur APP_BASE_URL sebelum menerima pembayaran produksi.",
            ));
        }
        return Ok(format!("http://localhost:{}", config.port));
    }
    let raw = config.app_base_url.trim_end_matches('/');
    if !(raw.starts_with("https://") || raw.starts_with("http://")) || raw.contains('@') {
        return Err(AppError::new(
            axum::http::StatusCode::INTERNAL_SERVER_ERROR,
            "INVALID_APP_URL",
            "APP_BASE_URL harus berupa URL HTTP(S) yang valid.",
        ));
    }
    Ok(raw.to_owned())
}

fn encode(value: &str) -> String {
    value
        .bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}

pub async fn start(
    pool: &PgPool,
    config: &Config,
    actor_id: &str,
    request_id: &str,
) -> Result<Value, AppError> {
    let mut tx = pool.begin().await?;
    let row=sqlx::query("SELECT r.id,r.status,r.borrower_id,r.item_id,r.loan_id,i.name item_name,i.fee,bu.name borrower_name,bu.email borrower_email,bu.phone borrower_phone FROM borrow_requests r JOIN items i ON i.id=r.item_id JOIN users bu ON bu.id=r.borrower_id WHERE r.id=$1 FOR UPDATE OF r")
        .bind(request_id).fetch_optional(&mut *tx).await?.ok_or_else(||AppError::not_found("Pesanan tidak ditemukan."))?;
    let borrower: String = row.get("borrower_id");
    if borrower != actor_id {
        return Err(AppError::forbidden("Pembayaran ini bukan milik akunmu."));
    }
    if row.get::<String, _>("status") != "approved"
        || row.get::<Option<String>, _>("loan_id").is_none()
    {
        return Err(AppError::conflict("Pembayaran tersedia setelah pemilik menyetujui permintaan dan barang siap diserahterimakan."));
    }
    let amount: i32 = row.get("fee");
    if amount <= 0 {
        return Err(AppError::conflict(
            "Pesanan ini tidak memiliki biaya online. Atur deposit langsung dengan pemilik.",
        ));
    }
    let cutoff = (chrono::Utc::now() - chrono::Duration::milliseconds(DAY_MS)).to_rfc3339();
    sqlx::query("UPDATE payment_transactions SET status='expire',updated_at=$1 WHERE request_id=$2 AND status IN ('created','pending') AND created_at<$3")
        .bind(now()).bind(request_id).bind(cutoff).execute(&mut *tx).await?;
    let existing=sqlx::query("SELECT * FROM payment_transactions WHERE request_id=$1 AND status IN ('created','pending') ORDER BY created_at DESC LIMIT 1").bind(request_id).fetch_optional(&mut *tx).await?;
    if let Some(existing) = existing {
        let result = if let Some(url) = existing.get::<Option<String>, _>("redirect_url") {
            json!({"payment":as_payment(&existing),"redirect_url":url})
        } else {
            Value::Null
        };
        tx.commit().await?;
        if result.is_null() {
            return Err(AppError::conflict(
                "Halaman pembayaran sedang disiapkan. Coba lagi dalam beberapa detik.",
            ));
        }
        return Ok(result);
    }
    let id = new_id("pay")?;
    let created = now();
    let order_id = format!("PP-{request_id}-{}", chrono::Utc::now().timestamp_millis());
    sqlx::query("INSERT INTO payment_transactions(id,request_id,order_id,provider,amount,currency,status,created_at,updated_at) VALUES($1,$2,$3,'midtrans',$4,'IDR','created',$5,$5)")
        .bind(&id).bind(request_id).bind(&order_id).bind(amount).bind(&created).execute(&mut *tx).await?;
    let item_name: String = row.get("item_name");
    let borrower_name: String = row.get("borrower_name");
    let borrower_email: String = row.get("borrower_email");
    let borrower_phone: Option<String> = row.get("borrower_phone");
    tx.commit().await?;
    let base_url = safe_base(config)?;
    let finish = format!(
        "{base_url}/#/permintaan-saya?midtrans_order_id={}",
        encode(&order_id)
    );
    let payload = json!({"transaction_details":{"order_id":order_id,"gross_amount":amount},"item_details":[{"id":format!("fee-{request_id}"),"price":amount,"quantity":1,"name":format!("Biaya pemeliharaan {item_name}").chars().take(50).collect::<String>()}],"customer_details":{"first_name":borrower_name.chars().take(50).collect::<String>(),"email":borrower_email,"phone":borrower_phone},"callbacks":{"finish":finish}});
    let snap = match http_json(
        config,
        format!("{}/snap/v1/transactions", base(config)),
        "POST",
        Some(payload),
    )
    .await
    {
        Ok((status, result))
            if (200..300).contains(&status) && result["redirect_url"].as_str().is_some() =>
        {
            result
        }
        _ => {
            sqlx::query(
                "UPDATE payment_transactions SET status='failure',updated_at=$1 WHERE id=$2",
            )
            .bind(now())
            .bind(&id)
            .execute(pool)
            .await?;
            return Err(AppError::new(
                axum::http::StatusCode::BAD_GATEWAY,
                "MIDTRANS_CHECKOUT_FAILED",
                "Midtrans belum dapat membuat halaman pembayaran. Coba lagi sebentar.",
            ));
        }
    };
    let updated=sqlx::query("UPDATE payment_transactions SET status='pending',snap_token=$1,redirect_url=$2,updated_at=$3 WHERE id=$4 RETURNING *")
        .bind(snap["token"].as_str()).bind(snap["redirect_url"].as_str()).bind(now()).bind(id).fetch_one(pool).await?;
    Ok(json!({"payment":as_payment(&updated),"redirect_url":snap["redirect_url"]}))
}

fn status(payload: &Value) -> String {
    let s = payload["transaction_status"]
        .as_str()
        .unwrap_or_default()
        .to_ascii_lowercase();
    let fraud = payload["fraud_status"]
        .as_str()
        .unwrap_or_default()
        .to_ascii_lowercase();
    if (s == "capture" && fraud == "challenge") || s == "authorize" {
        return "challenge".into();
    }
    if [
        "pending",
        "settlement",
        "capture",
        "deny",
        "cancel",
        "expire",
        "refund",
        "partial_refund",
        "chargeback",
    ]
    .contains(&s.as_str())
    {
        s
    } else {
        "failure".into()
    }
}
fn paid(status: &str, fraud: &str) -> bool {
    status == "settlement" || (status == "capture" && fraud.eq_ignore_ascii_case("accept"))
}
fn signature(order: &str, code: &str, amount: &str, key: &str) -> String {
    Sha512::digest(format!("{order}{code}{amount}{key}").as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
fn constant_eq(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.bytes().zip(b.bytes()) {
        diff |= x ^ y
    }
    diff == 0
}

async fn save_provider(
    pool: &PgPool,
    payment: &sqlx::postgres::PgRow,
    payload: &Value,
) -> Result<Option<Value>, AppError> {
    let reported = status(payload);
    let fraud = payload["fraud_status"].as_str().unwrap_or_default();
    let successful =
        payload["status_code"].as_str().unwrap_or_default() == "200" && paid(&reported, fraud);
    let next = if ["settlement", "capture"].contains(&reported.as_str()) && !successful {
        "challenge".to_owned()
    } else {
        reported
    };
    if let Some(amount) = payload["gross_amount"]
        .as_str()
        .and_then(|s| s.parse::<f64>().ok())
        .filter(|n| n.is_finite())
    {
        if amount.round() as i64 != payment.get::<i32, _>("amount") as i64 {
            return Err(AppError::conflict(
                "Nominal pembayaran Midtrans tidak cocok dengan pesanan.",
            ));
        }
    }
    let payment_id: String = payment.get("id");
    let current = sqlx::query("SELECT * FROM payment_transactions WHERE id=$1")
        .bind(&payment_id)
        .fetch_optional(pool)
        .await?;
    let Some(current) = current else {
        return Ok(None);
    };
    let old: String = current.get("status");
    let terminal = |s: &str| {
        [
            "settlement",
            "capture",
            "refund",
            "partial_refund",
            "chargeback",
        ]
        .contains(&s)
    };
    let next_status = if terminal(&old) && !terminal(&next) {
        old
    } else {
        next
    };
    let paid_at: Option<String> = if paid(&next_status, fraud) {
        current
            .get::<Option<String>, _>("paid_at")
            .or_else(|| Some(now()))
    } else {
        current.get("paid_at")
    };
    let updated=sqlx::query("UPDATE payment_transactions SET status=$1,provider_transaction_id=COALESCE($2,provider_transaction_id),payment_type=COALESCE($3,payment_type),provider_status_code=COALESCE($4,provider_status_code),paid_at=$5,updated_at=$6 WHERE id=$7 RETURNING *")
        .bind(&next_status).bind(payload["transaction_id"].as_str()).bind(payload["payment_type"].as_str()).bind(payload["status_code"].as_str()).bind(&paid_at).bind(now()).bind(&payment_id).fetch_one(pool).await?;
    if paid(&next_status, fraud) {
        let request_id: String = updated.get("request_id");
        let mut tx = pool.begin().await?;
        let ready=sqlx::query("UPDATE borrow_requests SET handover_status='ready_for_pickup',handover_ready_at=$1 WHERE id=$2 AND handover_status<>'ready_for_pickup' RETURNING id,item_id,borrower_id,owner_id")
            .bind(paid_at.clone().unwrap_or_else(now)).bind(&request_id).fetch_optional(&mut *tx).await?;
        if let Some(ready) = ready {
            let item_id: String = ready.get("item_id");
            let item_name: String = sqlx::query_scalar("SELECT name FROM items WHERE id=$1")
                .bind(&item_id)
                .fetch_one(&mut *tx)
                .await?;
            let borrower: String = ready.get("borrower_id");
            let owner: String = ready.get("owner_id");
            notify(&mut *tx,Notification{user_id:&borrower,kind:"approval",title:"Pembayaran berhasil · siap diambil",body:&format!("Pembayaran diterima. {item_name} siap diambil; alamat dan Google Maps tersedia di halaman pesanan."),link:Some("#/permintaan-saya")}).await?;
            notify(
                &mut *tx,
                Notification {
                    user_id: &owner,
                    kind: "approval",
                    title: "Pesanan siap diserahterimakan",
                    body: &format!("{item_name} siap diambil oleh penyewa."),
                    link: Some("#/dashboard?panel=pinjaman"),
                },
            )
            .await?;
        }
        tx.commit().await?;
    }
    Ok(Some(as_payment(&updated)))
}

pub async fn request_payment(
    pool: &PgPool,
    config: &Config,
    actor_id: &str,
    request_id: &str,
) -> Result<Value, AppError> {
    let request = sqlx::query("SELECT borrower_id FROM borrow_requests WHERE id=$1")
        .bind(request_id)
        .fetch_optional(pool)
        .await?
        .ok_or_else(|| AppError::not_found("Pesanan tidak ditemukan."))?;
    if request.get::<String, _>("borrower_id") != actor_id {
        return Err(AppError::forbidden("Pembayaran ini bukan milik akunmu."));
    }
    let payment = sqlx::query(
        "SELECT * FROM payment_transactions WHERE request_id=$1 ORDER BY created_at DESC LIMIT 1",
    )
    .bind(request_id)
    .fetch_optional(pool)
    .await?;
    let Some(payment) = payment else {
        return Ok(json!({"payment":null}));
    };
    Ok(json!({"payment":refresh(pool,config,&payment).await?}))
}

pub async fn refresh_order(
    pool: &PgPool,
    config: &Config,
    actor_id: &str,
    order: &str,
) -> Result<Value, AppError> {
    let payment=sqlx::query("SELECT p.*,r.borrower_id FROM payment_transactions p JOIN borrow_requests r ON r.id=p.request_id WHERE p.order_id=$1").bind(order).fetch_optional(pool).await?.ok_or_else(||AppError::not_found("Transaksi pembayaran tidak ditemukan."))?;
    if payment.get::<String, _>("borrower_id") != actor_id {
        return Err(AppError::forbidden(
            "Transaksi pembayaran ini bukan milik akunmu.",
        ));
    }
    Ok(json!({"payment":refresh(pool,config,&payment).await?}))
}

async fn refresh(
    pool: &PgPool,
    config: &Config,
    payment: &sqlx::postgres::PgRow,
) -> Result<Value, AppError> {
    let state: String = payment.get("status");
    if config.midtrans_server_key.is_empty() || !["created", "pending"].contains(&state.as_str()) {
        return Ok(as_payment(payment));
    }
    let order: String = payment.get("order_id");
    let (code, payload) = http_json(
        config,
        format!("{}/v2/{}/status", core_base(config), encode(&order)),
        "GET",
        None,
    )
    .await?;
    if code == 404 || !(200..300).contains(&code) {
        return Ok(as_payment(payment));
    }
    Ok(save_provider(pool, payment, &payload)
        .await?
        .unwrap_or_else(|| as_payment(payment)))
}

pub async fn webhook(pool: &PgPool, config: &Config, payload: &Value) -> Result<Value, AppError> {
    if config.midtrans_server_key.is_empty() {
        return Err(AppError::new(
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            "MIDTRANS_NOT_CONFIGURED",
            "Notifikasi Midtrans belum dikonfigurasi.",
        ));
    }
    let order = payload["order_id"].as_str().unwrap_or_default();
    let code = payload["status_code"].as_str().unwrap_or_default();
    let amount = payload["gross_amount"].as_str().unwrap_or_default();
    let supplied = payload["signature_key"]
        .as_str()
        .unwrap_or_default()
        .to_ascii_lowercase();
    if order.is_empty() || code.is_empty() || amount.is_empty() || supplied.is_empty() {
        return Err(AppError::bad_request(
            "Notifikasi pembayaran tidak lengkap.",
        ));
    }
    if !constant_eq(
        &signature(order, code, amount, &config.midtrans_server_key),
        &supplied,
    ) {
        return Err(AppError::forbidden(
            "Tanda tangan notifikasi Midtrans tidak valid.",
        ));
    }
    let Some(payment) = sqlx::query("SELECT * FROM payment_transactions WHERE order_id=$1")
        .bind(order)
        .fetch_optional(pool)
        .await?
    else {
        return Ok(json!({"ok":true,"ignored":true}));
    };
    if amount
        .parse::<f64>()
        .ok()
        .is_none_or(|n| n.round() as i64 != payment.get::<i32, _>("amount") as i64)
    {
        return Err(AppError::conflict(
            "Nominal notifikasi tidak cocok dengan transaksi.",
        ));
    }
    save_provider(pool, &payment, payload).await?;
    Ok(json!({"ok":true}))
}
