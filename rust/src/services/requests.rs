use chrono::{NaiveDate, SecondsFormat, Utc};
use serde_json::{json, Value};
use sqlx::{postgres::PgRow, AssertSqlSafe, PgPool, Postgres, Row, Transaction};

use crate::{
    error::AppError,
    services::{
        audit::{push_action, record_audit, AuditEntry},
        auth::User,
        notifications::{notify, Notification},
    },
    utils::{ids::new_id, validate},
};

fn now() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}
fn today() -> String {
    Utc::now().format("%Y-%m-%d").to_string()
}
fn date(value: &str, field: &str) -> Result<NaiveDate, AppError> {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").map_err(|_| {
        AppError::validation(
            format!("{field} harus berformat YYYY-MM-DD."),
            json!({"field":field}),
        )
    })
}
fn diff_days(a: &str, b: &str) -> i64 {
    date(b, "Tanggal")
        .unwrap_or_default()
        .signed_duration_since(date(a, "Tanggal").unwrap_or_default())
        .num_days()
}

const SELECT_REQUEST:&str="SELECT r.*,i.name item_name,i.photos item_photos,i.deposit item_deposit,i.fee item_fee,i.pickup_address item_pickup_address,i.maps_url item_maps_url,i.whatsapp_enabled item_whatsapp_enabled,i.max_days item_max_days,ib.name item_block_name,bu.name borrower_name,bu.avatar_url borrower_avatar,bu.rating borrower_rating,bu.review_count borrower_reviews,bu.block_id borrower_block_id,bb.name borrower_block,ou.name owner_name,ou.avatar_url owner_avatar,ou.phone owner_phone,ou.rating owner_rating,ou.review_count owner_reviews,ou.block_id owner_block_id,ob.name owner_block,q.id queue_id,q.position queue_position,q.status queue_status,l.id loan_ref,l.status loan_status,l.end_date loan_end_date,l.returned_at loan_returned_at,l.late_days loan_late_days,p.id payment_ref,p.order_id payment_order_id,p.amount payment_amount,p.status payment_status,p.paid_at payment_paid_at FROM borrow_requests r JOIN items i ON i.id=r.item_id JOIN users bu ON bu.id=r.borrower_id JOIN users ou ON ou.id=r.owner_id LEFT JOIN blocks ib ON ib.id=i.block_id LEFT JOIN blocks bb ON bb.id=bu.block_id LEFT JOIN blocks ob ON ob.id=ou.block_id LEFT JOIN queue_entries q ON q.request_id=r.id AND q.status IN ('waiting','next','ready') LEFT JOIN loans l ON l.id=r.loan_id LEFT JOIN payment_transactions p ON p.id=(SELECT p2.id FROM payment_transactions p2 WHERE p2.request_id=r.id ORDER BY p2.created_at DESC LIMIT 1)";

fn public_user(
    id: String,
    name: String,
    avatar: Option<String>,
    rating: f64,
    reviews: i32,
    block_id: Option<String>,
    block_name: Option<String>,
) -> Value {
    json!({"id":id,"name":name,"avatar_url":avatar,"rating":rating,"review_count":reviews,"block_id":block_id,"block_name":block_name})
}
fn map_request(row: &PgRow, include_location: bool) -> Value {
    let fee: i32 = row.get("item_fee");
    let payment_status: Option<String> = row.get("payment_status");
    let payment_paid = matches!(payment_status.as_deref(), Some("settlement" | "capture"));
    let status: String = row.get("status");
    let handover: String = row.get("handover_status");
    let pickup_ready = include_location
        && status == "approved"
        && handover == "ready_for_pickup"
        && (fee <= 0 || payment_paid);
    let address: Option<String> = row.get("item_pickup_address");
    let maps: Option<String> = row.get("item_maps_url");
    let owner_phone: Option<String> = row.get("owner_phone");
    let whatsapp_enabled: bool = row.get("item_whatsapp_enabled");
    let owner_name: String = row.get("owner_name");
    let borrower_name: String = row.get("borrower_name");
    let item_name: String = row.get("item_name");
    let whatsapp = if pickup_ready && whatsapp_enabled {
        owner_phone.filter(|p|p.chars().filter(char::is_ascii_digit).count()>=8).map(|phone|{let digits:String=phone.chars().filter(char::is_ascii_digit).collect();format!("https://wa.me/{digits}?text={}",url_encode(&format!("Halo {owner_name}, saya {borrower_name}. Pembayaran sewa {item_name} berhasil. Mari atur waktu pengambilan barang.")))}).map(Value::String).unwrap_or(Value::Null)
    } else {
        Value::Null
    };
    let photos: Value = row.get("item_photos");
    let queue_id: Option<String> = row.get("queue_id");
    let loan_ref: Option<String> = row.get("loan_ref");
    let payment_ref: Option<String> = row.get("payment_ref");
    let loan_status: Option<String> = row.get("loan_status");
    let loan_end: Option<String> = row.get("loan_end_date");
    json!({
        "id":row.get::<String,_>("id"),"status":status,"start_date":row.get::<String,_>("start_date"),"end_date":row.get::<String,_>("end_date"),
        "note":row.get::<Option<String>,_>("note").unwrap_or_default(),"rejection_reason":row.get::<Option<String>,_>("rejection_reason").unwrap_or_default(),
        "requested_at":row.get::<String,_>("requested_at"),"decided_at":row.get::<Option<String>,_>("decided_at"),"ready_at":row.get::<Option<String>,_>("ready_at"),"handover_status":handover,
        "pickup_location":if pickup_ready&&address.is_some()&&maps.is_some(){json!({"address":address,"maps_url":maps})}else{Value::Null},
        "item":{"id":row.get::<String,_>("item_id"),"name":item_name,"photos":photos,"deposit":row.get::<i32,_>("item_deposit"),"fee":fee,"max_days":row.get::<i32,_>("item_max_days"),"pickup_location_configured":address.is_some()&&maps.is_some(),"whatsapp_url":whatsapp,"block_name":row.get::<Option<String>,_>("item_block_name")},
        "payment":if let Some(id)=payment_ref{json!({"id":id,"order_id":row.get::<String,_>("payment_order_id"),"amount":row.get::<i32,_>("payment_amount"),"status":payment_status,"paid_at":row.get::<Option<String>,_>("payment_paid_at"),"paid":payment_paid})}else{Value::Null},
        "borrower":public_user(row.get("borrower_id"),borrower_name,row.get("borrower_avatar"),row.get("borrower_rating"),row.get("borrower_reviews"),row.get("borrower_block_id"),row.get("borrower_block")),
        "owner":public_user(row.get("owner_id"),owner_name,row.get("owner_avatar"),row.get("owner_rating"),row.get("owner_reviews"),row.get("owner_block_id"),row.get("owner_block")),
        "queue":if let Some(id)=queue_id{json!({"id":id,"position":row.get::<i32,_>("queue_position"),"status":row.get::<String,_>("queue_status")})}else{Value::Null},
        "loan":if let Some(id)=loan_ref{json!({"id":id,"status":loan_status,"end_date":loan_end,"returned_at":row.get::<Option<String>,_>("loan_returned_at"),"late_days":row.get::<i32,_>("loan_late_days")})}else{Value::Null},
        "estimated_available":if loan_status.as_deref()==Some("active"){loan_end}else if row.try_get::<Option<String>,_>("queue_status").ok().flatten().as_deref()==Some("ready"){Some(today())}else{None}
    })
}

fn url_encode(value: &str) -> String {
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
async fn request_by_id(pool: &PgPool, id: &str, location: bool) -> Result<Value, AppError> {
    let sql = format!("{SELECT_REQUEST} WHERE r.id=$1");
    let row = sqlx::query(AssertSqlSafe(sql.as_str()))
        .bind(id)
        .fetch_optional(pool)
        .await?
        .ok_or_else(|| AppError::not_found("Permintaan tidak ditemukan."))?;
    Ok(map_request(&row, location))
}

async fn sync_queue(
    tx: &mut Transaction<'_, Postgres>,
    item_id: &str,
) -> Result<Vec<Value>, AppError> {
    let entries=sqlx::query("SELECT * FROM queue_entries WHERE item_id=$1 AND status IN ('waiting','next','ready') ORDER BY position,joined_at FOR UPDATE").bind(item_id).fetch_all(&mut **tx).await?;
    if entries.is_empty() {
        return Ok(Vec::new());
    }
    let active: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM loans WHERE item_id=$1 AND status='active')",
    )
    .bind(item_id)
    .fetch_one(&mut **tx)
    .await?;
    let mut result = Vec::new();
    for (index, row) in entries.iter().enumerate() {
        let entry_id: String = row.get("id");
        let user_id: String = row.get("user_id");
        let request_id: String = row.get("request_id");
        let old_status: String = row.get("status");
        let status = if index == 0 {
            if active {
                "next"
            } else {
                "ready"
            }
        } else {
            "waiting"
        };
        if row.get::<i32, _>("position") != (index + 1) as i32 || old_status != status {
            sqlx::query("UPDATE queue_entries SET position=$1,status=$2 WHERE id=$3")
                .bind((index + 1) as i32)
                .bind(status)
                .bind(&entry_id)
                .execute(&mut **tx)
                .await?;
        }
        let request =
            sqlx::query("SELECT status,ready_at FROM borrow_requests WHERE id=$1 FOR UPDATE")
                .bind(&request_id)
                .fetch_optional(&mut **tx)
                .await?;
        let next_request_status = if status == "ready" { "ready" } else { "queued" };
        if let Some(request) = request {
            let old: String = request.get("status");
            let ready_at: Option<String> = request.get("ready_at");
            if old != next_request_status {
                let new_ready = if status == "ready" {
                    Some(now())
                } else {
                    ready_at
                };
                sqlx::query("UPDATE borrow_requests SET status=$1,ready_at=$2 WHERE id=$3")
                    .bind(next_request_status)
                    .bind(new_ready)
                    .bind(&request_id)
                    .execute(&mut **tx)
                    .await?;
                if status == "ready" && old != "ready" {
                    notify(&mut **tx,Notification{user_id:&user_id,kind:"queue",title:"Giliranmu sudah tiba",body:"Barang sudah dikembalikan. Pemilik akan mengonfirmasi serah terima berikutnya.",link:Some("#/antrean")}).await?;
                }
            }
        }
        result.push(json!({"id":entry_id,"item_id":item_id,"request_id":request_id,"user_id":user_id,"position":index+1,"status":status,"joined_at":row.get::<String,_>("joined_at")}));
    }
    Ok(result)
}

async fn lock_item(tx: &mut Transaction<'_, Postgres>, id: &str) -> Result<PgRow, AppError> {
    sqlx::query("SELECT * FROM items WHERE id=$1 FOR UPDATE")
        .bind(id)
        .fetch_optional(&mut **tx)
        .await?
        .ok_or_else(|| AppError::not_found("Barang tidak ditemukan."))
}

pub async fn create(
    pool: &PgPool,
    borrower: &User,
    item_id: &str,
    payload: &Value,
) -> Result<Value, AppError> {
    let start = validate::text(payload.get("start_date"), "Tanggal mulai", 10, 10, true)?;
    let end = validate::text(payload.get("end_date"), "Tanggal selesai", 10, 10, true)?;
    let start_date = date(&start, "Tanggal mulai")?;
    let end_date = date(&end, "Tanggal selesai")?;
    if start < today() {
        return Err(AppError::validation(
            "Tanggal mulai tidak boleh di masa lalu.",
            json!({"field":"start_date"}),
        ));
    }
    if end_date < start_date {
        return Err(AppError::validation(
            "Tanggal selesai harus setelah tanggal mulai.",
            json!({"field":"end_date"}),
        ));
    }
    let note = validate::text(payload.get("note"), "Catatan", 0, 500, false)?;
    let mut tx = pool.begin().await?;
    let item = lock_item(&mut tx, item_id).await?;
    if item.get::<String, _>("moderation_status") == "deleted" {
        return Err(AppError::not_found("Barang tidak ditemukan."));
    }
    if item.get::<String, _>("moderation_status") != "active" {
        return Err(AppError::conflict(
            "Barang belum diverifikasi admin sehingga belum dapat dipinjam.",
        ));
    }
    let owner: String = item.get("owner_id");
    let item_name: String = item.get("name");
    let max_days: i32 = item.get("max_days");
    if owner == borrower.id {
        return Err(AppError::validation(
            "Kamu tidak dapat meminjam barang milik sendiri.",
            json!({}),
        ));
    }
    let duration = end_date.signed_duration_since(start_date).num_days() + 1;
    if duration > max_days as i64 {
        return Err(AppError::validation(
            format!("Durasi maksimal peminjaman barang ini {max_days} hari."),
            json!({"field":"end_date","max_days":max_days}),
        ));
    }
    if item.get::<String, _>("availability") == "inactive" {
        return Err(AppError::conflict("Barang sedang tidak aktif."));
    }
    let duplicate:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM borrow_requests WHERE item_id=$1 AND borrower_id=$2 AND status IN ('pending','queued','ready','approved'))").bind(item_id).bind(&borrower.id).fetch_one(&mut *tx).await?;
    if duplicate {
        return Err(AppError::conflict(
            "Kamu sudah memiliki permintaan aktif untuk barang ini.",
        ));
    }
    let active: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM loans WHERE item_id=$1 AND status='active')",
    )
    .bind(item_id)
    .fetch_one(&mut *tx)
    .await?;
    let queue:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM queue_entries WHERE item_id=$1 AND status IN ('waiting','next','ready'))").bind(item_id).fetch_one(&mut *tx).await?;
    let must_queue = active || queue;
    let id = new_id("req")?;
    let created = now();
    sqlx::query("INSERT INTO borrow_requests(id,item_id,borrower_id,owner_id,start_date,end_date,status,note,rejection_reason,requested_at,decided_at,ready_at,loan_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'',$9,NULL,NULL,NULL)")
        .bind(&id).bind(item_id).bind(&borrower.id).bind(&owner).bind(&start).bind(&end).bind(if must_queue{"queued"}else{"pending"}).bind(&note).bind(&created).execute(&mut *tx).await?;
    if must_queue {
        let max:i32=sqlx::query_scalar("SELECT COALESCE(MAX(position),0)::int FROM queue_entries WHERE item_id=$1 AND status IN ('waiting','next','ready')").bind(item_id).fetch_one(&mut *tx).await?;
        sqlx::query("INSERT INTO queue_entries(id,item_id,request_id,user_id,position,status,joined_at) VALUES($1,$2,$3,$4,$5,'waiting',$6)").bind(new_id("que")?).bind(item_id).bind(&id).bind(&borrower.id).bind(max+1).bind(&created).execute(&mut *tx).await?;
    }
    notify(
        &mut *tx,
        Notification {
            user_id: &owner,
            kind: "request",
            title: &format!("Permintaan baru: {item_name}"),
            body: &format!("{} mengajukan peminjaman {duration} hari.", borrower.name),
            link: Some("#/dashboard?panel=masuk"),
        },
    )
    .await?;
    record_audit(
        &mut *tx,
        AuditEntry {
            actor_id: Some(&borrower.id),
            action: if must_queue {
                "request.queue"
            } else {
                "request.create"
            },
            entity_type: "request",
            entity_id: Some(&id),
            description: &format!("{} mengajukan peminjaman \"{item_name}\"", borrower.name),
            metadata: json!({"itemId":item_id,"startDate":start,"endDate":end,"queued":must_queue}),
        },
    )
    .await?;
    if must_queue {
        let synced = sync_queue(&mut tx, item_id).await?;
        let own = synced.iter().find(|entry| entry["request_id"] == id);
        notify(
            &mut *tx,
            Notification {
                user_id: &borrower.id,
                kind: "queue",
                title: &format!("Masuk antrean: {item_name}"),
                body: &format!(
                    "Posisi antreanmu {}. Kami kabari saat giliran tiba.",
                    own.map(|e| e["position"].to_string())
                        .unwrap_or_else(|| "1".into())
                ),
                link: Some("#/antrean"),
            },
        )
        .await?;
    }
    tx.commit().await?;
    request_by_id(pool, &id, false).await
}

pub async fn approve(pool: &PgPool, actor: &User, request_id: &str) -> Result<String, AppError> {
    let mut tx = pool.begin().await?;
    let initial = sqlx::query("SELECT item_id FROM borrow_requests WHERE id=$1")
        .bind(request_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| AppError::not_found("Permintaan tidak ditemukan."))?;
    let item_id: String = initial.get("item_id");
    let item = lock_item(&mut tx, &item_id).await?;
    let request = sqlx::query("SELECT * FROM borrow_requests WHERE id=$1 FOR UPDATE")
        .bind(request_id)
        .fetch_one(&mut *tx)
        .await?;
    let owner: String = request.get("owner_id");
    let status: String = request.get("status");
    if owner != actor.id && actor.role != "admin" {
        return Err(AppError::forbidden(
            "Hanya pemilik barang yang dapat menyetujui permintaan ini.",
        ));
    }
    if status == "ready" {
        return Err(AppError::conflict(
            "Permintaan ini sudah siap. Gunakan tombol konfirmasi serah terima.",
        ));
    }
    if status != "pending" {
        return Err(AppError::conflict(
            "Permintaan ini sudah tidak menunggu persetujuan.",
        ));
    }
    if item.get::<Option<String>, _>("pickup_address").is_none()
        || item.get::<Option<String>, _>("maps_url").is_none()
    {
        return Err(AppError::conflict(
            "Lengkapi alamat dan tautan Google Maps pada barang sebelum menyetujui pesanan.",
        ));
    }
    if item.get::<String, _>("availability") != "available" {
        return Err(AppError::conflict("Barang sedang dipinjam. Konfirmasi pengembalian atau peminjam berikutnya terlebih dahulu."));
    }
    let open: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM loans WHERE item_id=$1 AND status='active')",
    )
    .bind(&item_id)
    .fetch_one(&mut *tx)
    .await?;
    if open {
        return Err(AppError::conflict("Barang masih memiliki pinjaman aktif."));
    }
    let queued:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM queue_entries WHERE item_id=$1 AND status IN ('waiting','next','ready'))").bind(&item_id).fetch_one(&mut *tx).await?;
    if queued {
        return Err(AppError::conflict(
            "Ada antrean aktif. Selesaikan antrean sesuai urutan FIFO.",
        ));
    }
    let id = new_id("ln")?;
    let created = now();
    let borrower: String = request.get("borrower_id");
    let start: String = request.get("start_date");
    let end: String = request.get("end_date");
    let item_name: String = item.get("name");
    let fee: i32 = item.get("fee");
    sqlx::query("INSERT INTO loans(id,item_id,owner_id,borrower_id,request_id,start_date,end_date,returned_at,status,late_days,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,NULL,'active',0,$8)").bind(&id).bind(&item_id).bind(&owner).bind(&borrower).bind(request_id).bind(&start).bind(&end).bind(&created).execute(&mut *tx).await?;
    sqlx::query("UPDATE items SET availability='borrowed',borrow_count=borrow_count+1 WHERE id=$1")
        .bind(&item_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE borrow_requests SET status='approved',decided_at=$1,loan_id=$2,handover_status=$3,handover_ready_at=$4 WHERE id=$5").bind(&created).bind(&id).bind(if fee>0{"awaiting_payment"}else{"ready_for_pickup"}).bind(if fee>0{None::<String>}else{Some(created.clone())}).bind(request_id).execute(&mut *tx).await?;
    notify(&mut *tx,Notification{user_id:&borrower,kind:"approval",title:&format!("Peminjaman disetujui: {item_name}"),body:if fee>0{"Permintaanmu disetujui. Halaman pesanan akan membuka pembayaran Midtrans secara otomatis."}else{"Permintaan disetujui. Pesanan siap diambil; alamat dan peta tersedia di halaman pesanan."},link:Some("#/permintaan-saya")}).await?;
    record_audit(
        &mut *tx,
        AuditEntry {
            actor_id: Some(&actor.id),
            action: "request.approve",
            entity_type: "request",
            entity_id: Some(request_id),
            description: &format!("{} menyetujui peminjaman \"{item_name}\"", actor.name),
            metadata: json!({"itemId":item_id,"borrowerId":borrower,"loanId":id}),
        },
    )
    .await?;
    push_action(
        &mut *tx,
        &actor.id,
        "request.approve",
        &format!("Menyetujui peminjaman \"{item_name}\""),
        json!({"requestId":request_id,"loanId":id}),
        false,
    )
    .await?;
    tx.commit().await?;
    Ok(id)
}

pub async fn reject(
    pool: &PgPool,
    actor: &User,
    request_id: &str,
    payload: &Value,
) -> Result<Value, AppError> {
    let reason = validate::text(payload.get("reason"), "Alasan penolakan", 3, 300, false)?;
    let mut tx = pool.begin().await?;
    let initial = sqlx::query("SELECT item_id FROM borrow_requests WHERE id=$1")
        .bind(request_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| AppError::not_found("Permintaan tidak ditemukan."))?;
    let item_id: String = initial.get("item_id");
    lock_item(&mut tx, &item_id).await?;
    let request = sqlx::query("SELECT * FROM borrow_requests WHERE id=$1 FOR UPDATE")
        .bind(request_id)
        .fetch_one(&mut *tx)
        .await?;
    let owner: String = request.get("owner_id");
    let borrower: String = request.get("borrower_id");
    let status: String = request.get("status");
    if owner != actor.id && actor.role != "admin" {
        return Err(AppError::forbidden(
            "Hanya pemilik barang yang dapat menolak permintaan ini.",
        ));
    }
    if !["pending", "queued", "ready"].contains(&status.as_str()) {
        return Err(AppError::conflict("Permintaan ini sudah diproses."));
    }
    let name: String = sqlx::query_scalar("SELECT name FROM items WHERE id=$1")
        .bind(&item_id)
        .fetch_one(&mut *tx)
        .await?;
    sqlx::query("UPDATE queue_entries SET status='cancelled' WHERE request_id=$1")
        .bind(request_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE borrow_requests SET status='rejected',rejection_reason=$1,decided_at=$2 WHERE id=$3").bind(if reason.is_empty(){"Tidak disebutkan"}else{&reason}).bind(now()).bind(request_id).execute(&mut *tx).await?;
    sync_queue(&mut tx, &item_id).await?;
    notify(
        &mut *tx,
        Notification {
            user_id: &borrower,
            kind: "rejection",
            title: &format!("Permintaan ditolak: {name}"),
            body: if reason.is_empty() {
                "Pemilik belum dapat menyetujui permintaan ini."
            } else {
                &reason
            },
            link: Some("#/permintaan-saya"),
        },
    )
    .await?;
    record_audit(
        &mut *tx,
        AuditEntry {
            actor_id: Some(&actor.id),
            action: "request.reject",
            entity_type: "request",
            entity_id: Some(request_id),
            description: &format!("{} menolak permintaan \"{name}\"", actor.name),
            metadata: json!({"reason":reason}),
        },
    )
    .await?;
    tx.commit().await?;
    request_by_id(pool, request_id, false).await
}

pub async fn cancel(pool: &PgPool, actor: &User, request_id: &str) -> Result<Value, AppError> {
    let mut tx = pool.begin().await?;
    let initial = sqlx::query("SELECT item_id FROM borrow_requests WHERE id=$1")
        .bind(request_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| AppError::not_found("Permintaan tidak ditemukan."))?;
    let item_id: String = initial.get("item_id");
    lock_item(&mut tx, &item_id).await?;
    let request = sqlx::query("SELECT * FROM borrow_requests WHERE id=$1 FOR UPDATE")
        .bind(request_id)
        .fetch_one(&mut *tx)
        .await?;
    let borrower: String = request.get("borrower_id");
    let owner: String = request.get("owner_id");
    let status: String = request.get("status");
    if borrower != actor.id && actor.role != "admin" {
        return Err(AppError::forbidden(
            "Hanya pemohon yang dapat membatalkan permintaan ini.",
        ));
    }
    if !["pending", "queued", "ready"].contains(&status.as_str()) {
        return Err(AppError::conflict(
            "Permintaan yang sudah disetujui tidak dapat dibatalkan langsung. Hubungi pemilik.",
        ));
    }
    let name: String = sqlx::query_scalar("SELECT name FROM items WHERE id=$1")
        .bind(&item_id)
        .fetch_one(&mut *tx)
        .await?;
    sqlx::query("UPDATE queue_entries SET status='cancelled' WHERE request_id=$1")
        .bind(request_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE borrow_requests SET status='cancelled',decided_at=$1 WHERE id=$2")
        .bind(now())
        .bind(request_id)
        .execute(&mut *tx)
        .await?;
    sync_queue(&mut tx, &item_id).await?;
    notify(
        &mut *tx,
        Notification {
            user_id: &owner,
            kind: "info",
            title: &format!("Permintaan dibatalkan: {name}"),
            body: &format!("{} membatalkan permintaannya.", actor.name),
            link: Some("#/dashboard?panel=masuk"),
        },
    )
    .await?;
    record_audit(
        &mut *tx,
        AuditEntry {
            actor_id: Some(&actor.id),
            action: "request.cancel",
            entity_type: "request",
            entity_id: Some(request_id),
            description: &format!("{} membatalkan permintaan \"{name}\"", actor.name),
            metadata: json!({}),
        },
    )
    .await?;
    tx.commit().await?;
    request_by_id(pool, request_id, false).await
}

pub async fn return_loan(pool: &PgPool, actor: &User, loan_id: &str) -> Result<Value, AppError> {
    let mut tx = pool.begin().await?;
    let initial = sqlx::query("SELECT item_id FROM loans WHERE id=$1")
        .bind(loan_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| AppError::not_found("Pinjaman tidak ditemukan."))?;
    let item_id: String = initial.get("item_id");
    lock_item(&mut tx, &item_id).await?;
    let loan = sqlx::query("SELECT * FROM loans WHERE id=$1 FOR UPDATE")
        .bind(loan_id)
        .fetch_one(&mut *tx)
        .await?;
    let owner: String = loan.get("owner_id");
    let borrower: String = loan.get("borrower_id");
    let status: String = loan.get("status");
    if owner != actor.id && borrower != actor.id && actor.role != "admin" {
        return Err(AppError::forbidden(
            "Hanya pihak peminjaman atau admin yang dapat mengonfirmasi pengembalian.",
        ));
    }
    if status != "active" {
        return Err(AppError::conflict("Pinjaman ini sudah dikembalikan."));
    }
    let end: String = loan.get("end_date");
    let late = diff_days(&end, &today()).max(0);
    let returned = now();
    sqlx::query("UPDATE loans SET status='returned',returned_at=$1,late_days=$2 WHERE id=$3")
        .bind(&returned)
        .bind(late as i32)
        .bind(loan_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE items SET availability='available' WHERE id=$1")
        .bind(&item_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE borrow_requests SET status='completed',decided_at=COALESCE(decided_at,$1) WHERE loan_id=$2").bind(&returned).bind(loan_id).execute(&mut *tx).await?;
    let synced = sync_queue(&mut tx, &item_id).await?;
    let ready = synced
        .iter()
        .find(|entry| entry["status"] == "ready")
        .map(|entry| entry["request_id"].clone());
    let item_name: String = sqlx::query_scalar("SELECT name FROM items WHERE id=$1")
        .bind(&item_id)
        .fetch_one(&mut *tx)
        .await?;
    let owner_body = if late > 0 {
        format!("Dikembalikan terlambat {late} hari.")
    } else {
        "Barang sudah kembali. Terima kasih sudah berbagi.".to_owned()
    };
    let borrower_body = if late > 0 {
        format!("Tercatat terlambat {late} hari.")
    } else {
        "Terima kasih telah mengembalikan tepat waktu.".to_owned()
    };
    notify(
        &mut *tx,
        Notification {
            user_id: &owner,
            kind: "return",
            title: &format!("Barang dikembalikan: {item_name}"),
            body: &owner_body,
            link: Some("#/dashboard?panel=pinjaman"),
        },
    )
    .await?;
    notify(
        &mut *tx,
        Notification {
            user_id: &borrower,
            kind: "return",
            title: &format!("Pengembalian dicatat: {item_name}"),
            body: &borrower_body,
            link: Some("#/riwayat"),
        },
    )
    .await?;
    record_audit(
        &mut *tx,
        AuditEntry {
            actor_id: Some(&actor.id),
            action: "loan.return",
            entity_type: "loan",
            entity_id: Some(loan_id),
            description: &format!("{} mencatat pengembalian \"{item_name}\"", actor.name),
            metadata: json!({"lateDays":late,"readyFor":ready}),
        },
    )
    .await?;
    let returned_loan = sqlx::query("SELECT to_jsonb(l) loan FROM loans l WHERE id=$1")
        .bind(loan_id)
        .fetch_one(&mut *tx)
        .await?
        .get::<Value, _>("loan");
    tx.commit().await?;
    Ok(
        json!({"loan":returned_loan,"queue_promoted":ready.is_some(),"next_request_id":ready,"item_id":item_id,"late_days":late}),
    )
}

pub async fn confirm_next(
    pool: &PgPool,
    actor: &User,
    request_id: &str,
) -> Result<Value, AppError> {
    let mut tx = pool.begin().await?;
    let initial = sqlx::query("SELECT item_id FROM borrow_requests WHERE id=$1")
        .bind(request_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| AppError::not_found("Permintaan tidak ditemukan."))?;
    let item_id: String = initial.get("item_id");
    let item = lock_item(&mut tx, &item_id).await?;
    let request = sqlx::query("SELECT * FROM borrow_requests WHERE id=$1 FOR UPDATE")
        .bind(request_id)
        .fetch_one(&mut *tx)
        .await?;
    let owner: String = request.get("owner_id");
    let borrower: String = request.get("borrower_id");
    let status: String = request.get("status");
    if owner != actor.id && actor.role != "admin" {
        return Err(AppError::forbidden(
            "Hanya pemilik barang yang dapat mengonfirmasi serah terima.",
        ));
    }
    if status != "ready" {
        return Err(AppError::conflict(
            "Peminjam ini belum siap menerima barang.",
        ));
    }
    if item.get::<Option<String>, _>("pickup_address").is_none()
        || item.get::<Option<String>, _>("maps_url").is_none()
    {
        return Err(AppError::conflict(
            "Lengkapi alamat dan tautan Google Maps pada barang sebelum mengonfirmasi antrean.",
        ));
    }
    let active: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM loans WHERE item_id=$1 AND status='active')",
    )
    .bind(&item_id)
    .fetch_one(&mut *tx)
    .await?;
    if active {
        return Err(AppError::conflict("Barang masih dipinjam."));
    }
    let entry = sqlx::query(
        "SELECT * FROM queue_entries WHERE request_id=$1 AND status='ready' LIMIT 1 FOR UPDATE",
    )
    .bind(request_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::conflict("Entri antrean tidak ditemukan atau sudah diproses."))?;
    let entry_id: String = entry.get("id");
    let name: String = item.get("name");
    let fee: i32 = item.get("fee");
    let start: String = request.get("start_date");
    let end: String = request.get("end_date");
    let duration = (diff_days(&start, &end) + 1).max(1);
    let today = today();
    let end_date = (date(&today, "Tanggal")? + chrono::Duration::days(duration - 1))
        .format("%Y-%m-%d")
        .to_string();
    let created = now();
    let loan_id = new_id("ln")?;
    sqlx::query("INSERT INTO loans(id,item_id,owner_id,borrower_id,request_id,start_date,end_date,returned_at,status,late_days,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,NULL,'active',0,$8)")
        .bind(&loan_id).bind(&item_id).bind(&owner).bind(&borrower).bind(request_id).bind(&today).bind(&end_date).bind(&created).execute(&mut *tx).await?;
    sqlx::query("UPDATE items SET availability='borrowed',borrow_count=borrow_count+1 WHERE id=$1")
        .bind(&item_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE borrow_requests SET status='approved',decided_at=$1,loan_id=$2,ready_at=NULL,handover_status=$3,handover_ready_at=$4 WHERE id=$5")
        .bind(&created).bind(&loan_id).bind(if fee>0{"awaiting_payment"}else{"ready_for_pickup"}).bind(if fee>0{None::<String>}else{Some(created.clone())}).bind(request_id).execute(&mut *tx).await?;
    sqlx::query("UPDATE queue_entries SET status='converted' WHERE id=$1")
        .bind(&entry_id)
        .execute(&mut *tx)
        .await?;
    sync_queue(&mut tx, &item_id).await?;
    notify(&mut *tx,Notification{user_id:&borrower,kind:"approval",title:&format!("Siap dipinjam: {name}"),body:if fee>0{"Giliranmu disetujui. Halaman pesanan akan membuka pembayaran Midtrans secara otomatis."}else{"Giliranmu disetujui dan siap diambil. Alamat dan peta tersedia di halaman pesanan."},link:Some("#/permintaan-saya")}).await?;
    record_audit(
        &mut *tx,
        AuditEntry {
            actor_id: Some(&actor.id),
            action: "queue.confirm_next",
            entity_type: "request",
            entity_id: Some(request_id),
            description: &format!(
                "{} mengonfirmasi serah terima \"{name}\" ke antrean berikutnya",
                actor.name
            ),
            metadata: json!({"loanId":loan_id,"queueId":entry_id}),
        },
    )
    .await?;
    tx.commit().await?;
    Ok(json!({"loan_id":loan_id,"request":request_by_id(pool,request_id,false).await?}))
}

pub async fn list_requests(
    pool: &PgPool,
    user_id: &str,
    incoming: bool,
) -> Result<Vec<Value>, AppError> {
    let filter = if incoming {
        "r.owner_id=$1 AND r.status<>'cancelled'"
    } else {
        "r.borrower_id=$1"
    };
    let order = if incoming {
        "CASE r.status WHEN 'ready' THEN 0 WHEN 'pending' THEN 1 WHEN 'queued' THEN 2 ELSE 3 END"
    } else {
        "CASE r.status WHEN 'ready' THEN 0 WHEN 'pending' THEN 1 WHEN 'queued' THEN 2 WHEN 'approved' THEN 3 ELSE 4 END"
    };
    let sql = format!("{SELECT_REQUEST} WHERE {filter} ORDER BY {order},r.requested_at DESC");
    let rows = sqlx::query(AssertSqlSafe(sql.as_str()))
        .bind(user_id)
        .fetch_all(pool)
        .await?;
    Ok(rows.iter().map(|row| map_request(row, !incoming)).collect())
}

pub async fn my_queue(pool: &PgPool, user_id: &str) -> Result<Vec<Value>, AppError> {
    let rows=sqlx::query("SELECT q.*,i.name item_name,i.photos item_photos,i.availability,i.max_days,b.name block_name,r.start_date,r.end_date FROM queue_entries q JOIN borrow_requests r ON r.id=q.request_id JOIN items i ON i.id=q.item_id LEFT JOIN blocks b ON b.id=i.block_id WHERE q.user_id=$1 AND q.status IN ('waiting','next','ready') ORDER BY CASE q.status WHEN 'ready' THEN 0 WHEN 'next' THEN 1 ELSE 2 END,q.position")
        .bind(user_id).fetch_all(pool).await?;
    Ok(rows.iter().map(|r|json!({"id":r.get::<String,_>("id"),"position":r.get::<i32,_>("position"),"status":r.get::<String,_>("status"),"joined_at":r.get::<String,_>("joined_at"),"start_date":r.get::<String,_>("start_date"),"end_date":r.get::<String,_>("end_date"),"request_id":r.get::<String,_>("request_id"),"item":{"id":r.get::<String,_>("item_id"),"name":r.get::<String,_>("item_name"),"photos":r.get::<Value,_>("item_photos"),"availability":r.get::<String,_>("availability"),"block_name":r.get::<Option<String>,_>("block_name")}})).collect())
}

pub async fn loan_detail(pool: &PgPool, id: &str, viewer: &User) -> Result<Value, AppError> {
    let row=sqlx::query("SELECT to_jsonb(l)||jsonb_build_object('item_name',i.name,'owner_name',ou.name,'borrower_name',bu.name) loan FROM loans l JOIN items i ON i.id=l.item_id JOIN users ou ON ou.id=l.owner_id JOIN users bu ON bu.id=l.borrower_id WHERE l.id=$1")
        .bind(id).fetch_optional(pool).await?.ok_or_else(||AppError::not_found("Pinjaman tidak ditemukan."))?;
    let loan: Value = row.get("loan");
    if loan["owner_id"] != viewer.id && loan["borrower_id"] != viewer.id && viewer.role != "admin" {
        return Err(AppError::forbidden(
            "Kamu tidak memiliki akses ke transaksi ini.",
        ));
    }
    let mut result = loan;
    result["is_overdue"] = json!(
        result["status"] == "active"
            && result["end_date"].as_str().unwrap_or_default() < today().as_str()
    );
    Ok(result)
}
